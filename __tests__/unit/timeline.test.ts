import { describe, expect, test } from "bun:test";
import { ProfileTimelineResponseSchema } from "@devpad/api/schema/media";
import { commit_events, daily_counts, to_feed_items, to_history } from "../../src/lib/activity";
import { day_groups } from "../../src/lib/timeline";
import { HISTORY_MAX_PAGES, HttpMediaTimelineProvider } from "../../src/providers/media-timeline";
import type { FetchLike } from "../../src/providers/fetch-timeout";
import { PROFILE_TIMELINE_RAW } from "../fixtures/profile-timeline";

const { groups } = ProfileTimelineResponseSchema.parse(PROFILE_TIMELINE_RAW).data;

const post = (id: string, timestamp: string, title: string) => ({
	id,
	platform: "reddit",
	type: "post",
	timestamp,
	title,
	url: `https://reddit.com/${id}`,
	payload: { type: "post", content: title, author_handle: "me" },
});

const page = (date: string, next_before: string | null) => ({
	meta: {
		profile_id: "profile-1",
		profile_slug: "public-timeline",
		profile_name: "public timeline",
		generated_at: "2026-12-06T00:00:00.000Z",
		has_more: next_before !== null,
		next_before,
	},
	data: { groups: [{ date, items: [post(date, `${date}T10:00:00Z`, date)] }] },
});

// Answers the pages in order, then fails.
function provider_over(pages: unknown[], seen: Record<string, string>[] = []) {
	const fetch_impl: FetchLike = async (input) => {
		const url = new URL(input instanceof Request ? input.url : input.toString());
		seen.push(Object.fromEntries(url.searchParams));
		const body = pages.at(seen.length - 1);
		return new Response(JSON.stringify(body ?? { error: "down" }), { status: body ? 200 : 500 });
	};
	return new HttpMediaTimelineProvider({
		base_url: "https://devpad.test.invalid",
		api_key: "test-api-key-long-enough",
		profile: "public-timeline",
		fetch_impl,
	});
}

const titles = async (provider: HttpMediaTimelineProvider) => {
	const result = await provider.history();
	return result.ok ? { ...result.value, others: result.value.others.map((item) => item.title) } : result.error;
};

describe("history", () => {
	test("asks for everything and follows the cursor to the end, past a year", async () => {
		const seen: Record<string, string>[] = [];
		const pages = [
			page("2026-12-01", "2026-12-01"),
			page("2024-05-01", "2024-05-01"),
			page("2022-01-01", "2022-01-01"),
			page("2019-03-01", null),
		];

		expect(await titles(provider_over(pages, seen))).toMatchObject({
			others: ["2026-12-01", "2024-05-01", "2022-01-01", "2019-03-01"],
			complete: true,
			reaches: null,
		});
		expect(seen).toEqual([{}, { before: "2026-12-01" }, { before: "2024-05-01" }, { before: "2022-01-01" }]);
	});

	test("keeps earlier pages when a later one fails, and says how far they reach", async () => {
		expect(await titles(provider_over([page("2026-12-01", "2026-12-01")]))).toMatchObject({
			others: ["2026-12-01"],
			complete: false,
			reaches: "2026-12-01",
		});
	});

	test("stops an endless cursor and reports it incomplete", async () => {
		const seen: Record<string, string>[] = [];
		const endless = Array.from({ length: HISTORY_MAX_PAGES + 5 }, () => page("2026-12-01", "2026-12-01"));

		expect(await titles(provider_over(endless, seen))).toMatchObject({ complete: false });
		expect(seen).toHaveLength(HISTORY_MAX_PAGES);
	});
});

describe("day_groups", () => {
	const raw = [
		...groups,
		...ProfileTimelineResponseSchema.parse({
			...page("2026-12-05", null),
			data: { groups: [{ date: "2026-12-05", items: [post("p1", "2026-12-05T06:00:00Z", "hello")] }] },
		}).data.groups,
	];
	const { commits, others } = to_history(raw);
	const log = day_groups(commits, others);
	const rows = log.flatMap((group) => group.rows);

	test("makes one group per source per UTC day, newest first", () => {
		expect(log.slice(0, 4).map((g) => `${g.day} ${g.source} ${g.count.toString()} ${g.noun}`)).toEqual([
			"2026-12-05 devpad 5 commit",
			"2026-12-05 pulse 1 commit",
			"2026-12-05 reddit 1 post",
			"2026-12-04 hackertui 2 commit",
		]);
		expect(new Set(log.map((g) => g.key)).size).toBe(log.length);
		expect(log.map((g) => g.day)).toEqual(
			log
				.map((g) => g.day)
				.toSorted()
				.toReversed(),
		);
	});

	test("anchors each day once, on its first group", () => {
		const anchors = log.flatMap((group) => group.anchor ?? []);
		expect(anchors).toEqual([...new Set(log.map((group) => group.day))]);
		expect(log[0].anchor).toBe("2026-12-05");
		expect(log[1].anchor).toBeUndefined();
	});

	test("shows every event exactly once, with merged PRs listing their own commits", () => {
		// The feed, plus a post and a closed PR's commit.
		expect(rows).toHaveLength(to_feed_items(raw).length + 2);
		expect(new Set(rows.map((row) => row.href)).size).toBe(rows.length);
		expect(rows.find((row) => row.title === "feat: media timeline (#10 · 2 commits)")).toMatchObject({
			href: "https://github.com/f0rbit/devpad/pull/10",
			carried: [{ title: "fix: mapper" }, { title: "feat: provider" }],
		});
		expect(rows.filter((row) => row.sha === undefined).map((row) => row.title)).toEqual(["hello"]);
	});

	test("agrees with the calendar and the feed's commit totals", () => {
		const commit_groups = log.filter((group) => group.noun === "commit");
		const by_day = commit_groups.reduce<Record<string, number>>((days, group) => {
			days[group.day] = (days[group.day] ?? 0) + group.count;
			return days;
		}, {});

		expect(by_day).toEqual(daily_counts(commits));
		expect(commit_events(commits)).toHaveLength(commit_events(to_feed_items(raw)).length + 1);
	});
});

const commit_url = (sha: string) => `https://github.com/f0rbit/ui/commit/${sha}`;

describe("unmerged pull requests", () => {
	const pull = (number: number, state: "open" | "closed" | "merged", shas: string[]) => ({
		id: `pr-${number.toString()}`,
		platform: "github",
		type: "pull_request",
		timestamp: `2026-12-0${number.toString()}T10:00:00Z`,
		title: `pr ${number.toString()}`,
		url: `https://github.com/f0rbit/ui/pull/${number.toString()}`,
		payload: {
			type: "pull_request",
			repo: "f0rbit/ui",
			number,
			title: `pr ${number.toString()}`,
			state,
			action: state,
			head_ref: "feat/x",
			base_ref: "main",
			commit_shas: shas,
			commits: shas.map((sha) => ({ sha, message: `work ${sha}\n\nbody`, url: commit_url(sha) })),
		},
	});

	const plain = {
		id: "commit-plain",
		platform: "github",
		type: "commit",
		timestamp: "2026-11-30T10:00:00Z",
		title: "work on main",
		url: commit_url("onmain1"),
		payload: { type: "commit", sha: "onmain1", message: "work on main", repo: "f0rbit/ui", branch: "main" },
	};

	const raw = ProfileTimelineResponseSchema.parse({
		...page("2026-12-04", null),
		data: {
			groups: [
				{
					date: "2026-12-04",
					items: [
						pull(4, "open", ["open001", "shared1", "onmain1"]),
						pull(3, "closed", ["closed1", "open001"]),
						pull(2, "merged", ["shared1", "merged1"]),
						pull(5, "closed", []),
						plain,
					],
				},
			],
		},
	}).data.groups;
	const { commits, others } = to_history(raw);
	const log = day_groups(commits, others);

	test("adds open and closed PRs' commits once each, dated by the PR", () => {
		expect(commits.map((c) => c.sha).toSorted()).toEqual(["closed1", "merged1", "onmain1", "open001"]);
		expect(commits.find((c) => c.sha === "closed1")).toEqual({
			sha: "closed1",
			title: "work closed1",
			permalink: commit_url("closed1"),
			date: Date.parse("2026-12-03T10:00:00Z"),
			repo: "f0rbit/ui",
		});
		expect(commits.find((c) => c.sha === "onmain1")?.title).toBe("work on main");
	});

	test("gives only a PR without commit data a row of its own, uncounted", () => {
		expect(others.map((item) => item.title)).toEqual(["pr 5 (#5 · closed)"]);
	});

	test("keeps the header total, group titles and calendar in step", () => {
		const titled = log.filter((g) => g.noun === "commit").reduce((sum, g) => sum + g.count, 0);
		const drawn = Object.values(daily_counts(commits)).reduce((sum, count) => sum + count, 0);

		// onmain1, open001, closed1, and the merged PR's two.
		expect([commit_events(commits).length, titled, drawn]).toEqual([5, 5, 5]);
	});

	test("leaves the feed the other screens use alone", () => {
		expect(to_feed_items(raw).map((item) => item.sha)).toEqual(["merged1", "onmain1"]);
	});
});
