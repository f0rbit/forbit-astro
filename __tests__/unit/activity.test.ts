import { describe, it, expect } from "bun:test";
import { ProfileTimelineResponseSchema } from "@devpad/api/schema/media";
import {
	commit_events,
	daily_counts,
	day_page,
	events_for_repo,
	latest_active_day,
	latest_by_repo,
	repo_name,
	repo_weeks,
	timeline_since,
	to_feed_items,
	weekly_trace,
	type FeedItem,
} from "../../src/lib/activity";
import { PROFILE_TIMELINE_RAW, EXPECTED_FEED_ITEMS } from "../fixtures/profile-timeline";

const response = ProfileTimelineResponseSchema.parse(PROFILE_TIMELINE_RAW);

describe("to_feed_items", () => {
	it("flattens devpad's groups into forbit's feed shape, newest first", () => {
		expect(to_feed_items(response.data.groups)).toEqual(EXPECTED_FEED_ITEMS);
	});

	it("keeps every commit: group commits plus standalone commits, unique by sha", () => {
		const items = to_feed_items(response.data.groups);
		const commit_shas = new Set(
			response.data.groups
				.flatMap((g) => g.items)
				.flatMap((item) => (item.type === "commit_group" ? item.commits : item.type === "commit" ? [item] : []))
				.flatMap((item) => (item.payload.type === "commit" ? [item.payload.sha] : [])),
		);
		const shas = items.map((i) => i.sha);
		expect(new Set(shas).size).toBe(shas.length);
		expect([...commit_shas].every((s) => shas.includes(s))).toBe(true);
	});

	it("renders a merged PR as its merge commit, like a commit row", () => {
		const row = to_feed_items(response.data.groups).find((i) => i.title === "feat: media timeline");
		expect(row).toEqual({
			date: Date.parse("2026-12-05T10:00:00Z"),
			title: "feat: media timeline",
			permalink: `https://github.com/f0rbit/devpad/commit/${"9991".repeat(10)}`,
			sha: "9991".repeat(10),
			repo: "f0rbit/devpad",
			pr: { number: 10, url: "https://github.com/f0rbit/devpad/pull/10", commits: 2 },
		});
	});

	it("falls back to the PR's last commit when devpad has no merge sha, and drops a PR with no sha", () => {
		const titles = to_feed_items(response.data.groups).map((i) => i.title);
		expect(to_feed_items(response.data.groups).find((i) => i.title === "feat: widgets v1")?.sha).toBe(
			"aaa6".repeat(10),
		);
		expect(titles).not.toContain("chore: ghost");
	});

	it("drops open and closed-unmerged PRs, so a re-opened title shows once", () => {
		const titles = to_feed_items(response.data.groups).map((i) => i.title);
		expect(titles).not.toContain("wip: draft");
		expect(titles.filter((t) => t === "release: multi-source feeds")).toHaveLength(1);
		expect(to_feed_items(response.data.groups).some((i) => i.sha === "aaa4".repeat(10))).toBe(false);
	});

	it("emits commit rows only", () => {
		expect(JSON.stringify(to_feed_items(response.data.groups))).not.toContain("PULL_REQUEST");
	});

	it("drops non-GitHub item types", () => {
		const groups = ProfileTimelineResponseSchema.parse({
			...response,
			data: {
				groups: [
					{
						date: "2026-12-05",
						items: [
							{
								id: "post-1",
								platform: "bluesky",
								type: "post",
								timestamp: "2026-12-05T10:00:00Z",
								title: "hello",
								url: "https://bsky.app/x",
								payload: { type: "post", content: "hello", author_handle: "me" },
							},
						],
					},
				],
			},
		}).data.groups;
		expect(to_feed_items(groups)).toEqual([]);
	});
});

describe("commit_events", () => {
	it("counts a merged PR's own commits (at least one) and never an unmerged PR's", () => {
		const commits = commit_events(to_feed_items(response.data.groups));
		// 7 plain commits + PR #11 (1) + PR #10 (2) + hackertui #18 (no commits -> 1) + widgets #2 (2)
		expect(commits).toHaveLength(13);
		expect(commits.filter((c) => c.title === "feat: media timeline")).toHaveLength(2);
		expect(commits.filter((c) => c.title === "release: multi-source feeds")).toHaveLength(1);
	});
});

describe("events_for_repo", () => {
	it("keeps commits (including merged PRs) whose permalink is inside the repo", () => {
		const events = events_for_repo(to_feed_items(response.data.groups), "https://github.com/acme/widgets");
		expect(events.map((e) => e.title)).toEqual(["feat: knob", "feat: dial", "feat: widgets v1"]);
	});
});

describe("timeline_since", () => {
	it("is the UTC date 365 days back", () => {
		expect(timeline_since(Date.parse("2026-12-06T23:30:00Z"))).toBe("2025-12-06");
	});
});

type RowSpec = { repo?: string; sha?: string; pr_commits?: number };

const row = (iso: string, title: string, { repo = "f0rbit/devpad", sha, pr_commits }: RowSpec = {}): FeedItem => {
	const hash = sha ?? `${iso} ${title}`;
	return {
		date: Date.parse(iso),
		title,
		sha: hash,
		permalink: `https://github.com/${repo}/commit/${hash}`,
		repo,
		...(pr_commits !== undefined && {
			pr: { number: 1, url: `https://github.com/${repo}/pull/1`, commits: pr_commits },
		}),
	};
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

describe("repo_name and events_for_repo", () => {
	it("normalises GitHub URLs to owner/name", () => {
		expect(repo_name("https://github.com/F0rbit/forbit-astro.git")).toBe("f0rbit/forbit-astro");
		expect(repo_name("git@github.com:f0rbit/ui.git")).toBe("f0rbit/ui");
		expect(repo_name("https://github.com/f0rbit/ui/")).toBe("f0rbit/ui");
		expect(repo_name("https://gitlab.com/f0rbit/ui")).toBeNull();
		expect(repo_name("https://github.com/f0rbit")).toBeNull();
	});

	it("does not match a repo that merely shares a prefix", () => {
		const items = [row("2026-12-01T00:00:00Z", "feat: a", { repo: "f0rbit/devpad-old" })];
		expect(events_for_repo(items, "https://github.com/f0rbit/devpad")).toEqual([]);
	});
});

describe("an empty repo", () => {
	const none = events_for_repo(to_feed_items(response.data.groups), "https://github.com/f0rbit/nothing");

	it("has no weeks, days or latest activity, and a flat trace", () => {
		expect(none).toEqual([]);
		expect(daily_counts(none)).toEqual({});
		expect(latest_active_day(none)).toBeNull();
		expect(latest_by_repo(none, "2026-12-30")).toEqual([]);
		expect(repo_weeks(none, "2026-12-30")).toEqual([]);
		expect(weekly_trace(none, "2026-12-30")).toEqual(Array.from({ length: 52 }, () => 0));
	});
});

describe("day_page", () => {
	const tied = Array.from({ length: 30 }, (_, index) =>
		row("2026-12-07T10:00:00Z", "feat: tied", { sha: `sha-${(index + 10).toString()}` }),
	);
	const shuffled = [...tied.slice(17), ...tied.slice(0, 17).toReversed()];

	it("splits tied timestamps over two pages by SHA, each row once", () => {
		const first = day_page(shuffled, "2026-12-07");
		const second = day_page(shuffled, "2026-12-07", 2);
		expect(first?.rows).toHaveLength(25);
		expect(first?.pages).toBe(2);
		expect([...(first?.rows ?? []), ...(second?.rows ?? [])].map((r) => r.sha)).toEqual(tied.map((r) => r.sha));
	});

	it("counts commits in the total and rows in the pages", () => {
		const items = [row("2026-12-07T10:00:00Z", "feat: pr", { pr_commits: 40 })];
		expect(day_page(items, "2026-12-07")).toMatchObject({ total: 40, pages: 1, page: 1 });
	});

	it("shows a zero day as one empty page", () => {
		expect(day_page(tied, "2026-12-25")).toEqual({ day: "2026-12-25", total: 0, page: 1, pages: 1, rows: [] });
	});

	it("is null past the end and for a page that isn't a positive integer", () => {
		expect([3, 0, -1, 1.5, Number.NaN].map((page) => day_page(tied, "2026-12-07", page))).toEqual([
			null,
			null,
			null,
			null,
			null,
		]);
	});
});

const headline = (items: FeedItem[]) => repo_weeks(items, "2026-12-30")[0].headline;

describe("weeks", () => {
	it("keeps a Sunday 23:59 UTC commit in the week that ends that day", () => {
		const items = [row("2026-12-27T23:59:00Z", "feat: late"), row("2026-12-28T00:00:00Z", "feat: early")];
		expect(repo_weeks(items, "2026-12-30").map((w) => [w.start, w.end, w.commits])).toEqual([
			["2026-12-28", "2026-12-30", 1],
			["2026-12-21", "2026-12-27", 1],
		]);
		expect(weekly_trace(items, "2026-12-30").slice(-2)).toEqual([1, 1]);
		expect(daily_counts(items)).toEqual({ "2026-12-27": 1, "2026-12-28": 1 });
	});

	it("keeps a week that crosses New Year together", () => {
		const items = [row("2026-12-31T12:00:00Z", "feat: old year"), row("2027-01-02T12:00:00Z", "fix: new year")];
		const weeks = repo_weeks(items, "2027-01-10");
		expect(weeks).toHaveLength(1);
		expect(weeks[0]).toMatchObject({ start: "2026-12-28", end: "2027-01-03", commits: 2 });
		expect(weekly_trace(items, "2027-01-10").slice(-3)).toEqual([0, 2, 0]);
	});

	it("drops weeks older than the 52 in the trace", () => {
		const items = [row("2025-12-29T00:00:00Z", "feat: out"), row("2026-01-05T00:00:00Z", "feat: first")];
		const trace = weekly_trace(items, "2026-12-30");
		expect(trace[0]).toBe(1);
		expect(sum(trace)).toBe(1);
	});

	it("gives a chores-only week a count and no headline", () => {
		const items = [
			row("2026-12-21T00:00:00Z", "chore: bump"),
			row("2026-12-22T00:00:00Z", "docs: notes"),
			row("2026-12-23T00:00:00Z", "chore: tidy", { pr_commits: 3 }),
			row("2026-12-24T00:00:00Z", "Merge branch 'main' into feat/x"),
		];
		expect(repo_weeks(items, "2026-12-30")[0]).toMatchObject({
			headline: null,
			supporting: [],
			commits: 6,
			breaking: false,
		});
	});

	it("never headlines or supports a week with a revert", () => {
		const items = [
			row("2026-12-23T00:00:00Z", 'Revert "feat!: canvas"'),
			row("2026-12-22T00:00:00Z", 'Revert "fix: tabs"', { pr_commits: 2 }),
			row("2026-12-21T00:00:00Z", "fix: inbox"),
		];
		expect(repo_weeks(items, "2026-12-30")[0]).toMatchObject({
			headline: { text: "inbox" },
			supporting: [],
			commits: 4,
			breaking: false,
		});
	});

	it("headlines release, then merged PR, then feature, then fix", () => {
		const titles = [
			row("2026-12-24T00:00:00Z", "fix: newest"),
			row("2026-12-23T00:00:00Z", "feat: feature"),
			row("2026-12-22T00:00:00Z", "Ship the plugin", { pr_commits: 2 }),
			row("2026-12-21T00:00:00Z", "release: 1.0"),
		];
		expect(titles.map((_, from) => headline(titles.slice(0, titles.length - from))?.kind)).toEqual([
			"release",
			"pr",
			"feature",
			"fix",
		]);
		expect(headline(titles)?.text).toBe("1.0");
	});

	it("headlines a breaking change over an unprefixed PR, with clean text", () => {
		const week = repo_weeks(
			[
				row("2026-12-30T00:00:00Z", "document the light and autotile subpaths and fill the reference TOC (#10)", {
					pr_commits: 1,
				}),
				row("2026-12-29T00:00:00Z", "fix!: turn debug off on deployed pages and release 0.6.0 (#9)"),
			],
			"2026-12-30",
		)[0];
		expect(week.headline?.text).toBe("turn debug off on deployed pages and release 0.6.0");
		expect(week.supporting.map((line) => line.text)).toEqual([
			"document the light and autotile subpaths and fill the reference TOC",
		]);
		expect(week.rows[1].title).toEndWith("(#9)");
	});

	it("prefers feat, then fix, then unprefixed within a rank, before recency", () => {
		const prs = [
			row("2026-12-24T00:00:00Z", "tidy the docs site", { pr_commits: 1 }),
			row("2026-12-23T00:00:00Z", "fix(ui): focus ring", { pr_commits: 1 }),
			row("2026-12-22T00:00:00Z", "feat: palette", { pr_commits: 1 }),
		];
		expect([3, 2].map((count) => headline(prs.slice(0, count))?.text)).toEqual(["palette", "focus ring"]);
		const breaking = [row("2026-12-24T00:00:00Z", "fix!: newer"), row("2026-12-23T00:00:00Z", "feat!: older")];
		expect(headline(breaking)?.text).toBe("older");
		expect(headline([...breaking, row("2026-12-22T00:00:00Z", "release: 2.0")])?.text).toBe("older");
	});

	it("keeps breaking markers and supports the headline with a different kind of change", () => {
		const items = [
			row("2026-12-30T03:00:00Z", "feat!: rebuild the project home"),
			row("2026-12-30T02:00:00Z", "fix!: make task delete work"),
			row("2026-12-30T01:00:00Z", "fix: make the inbox picker work"),
		];
		const week = repo_weeks(items, "2026-12-30")[0];
		expect(week.breaking).toBe(true);
		expect(week.headline).toMatchObject({ text: "rebuild the project home", kind: "feature", breaking: true });
		expect(week.supporting.map((line) => line.text)).toEqual(["make the inbox picker work"]);
	});

	it("marks a breaking chore and keeps the scope", () => {
		const week = repo_weeks([row("2026-12-30T00:00:00Z", "chore(api)!: drop v0")], "2026-12-30")[0];
		expect(week.breaking).toBe(true);
		expect(week.headline).toMatchObject({ text: "drop v0", kind: "feature", scope: "api", breaking: true });
	});
});

describe("latest_by_repo", () => {
	it("orders by latest timestamp, then by name", () => {
		const items = [
			row("2026-12-01T00:00:00Z", "feat: a", { repo: "f0rbit/ui" }),
			row("2026-12-30T00:00:00Z", "chore: b", { repo: "f0rbit/forge" }),
			row("2026-12-01T00:00:00Z", "feat: c", { repo: "acme/arena" }),
			row("2026-11-01T00:00:00Z", "feat: d", { repo: "f0rbit/forge" }),
		];
		const latest = latest_by_repo(items, "2026-12-30");
		expect(latest.map((r) => r.repo)).toEqual(["f0rbit/forge", "acme/arena", "f0rbit/ui"]);
		expect(latest[0].week).toMatchObject({ start: "2026-12-28", headline: null, commits: 1 });
	});
});

describe("totals", () => {
	const items = to_feed_items(response.data.groups);
	const total = commit_events(items).length;
	const counts = daily_counts(items);
	const repos = latest_by_repo(items, "2026-12-30").map((r) => events_for_repo(items, r.repo));

	it("agree across the calendar, day pages, traces and weeks", () => {
		expect(sum(Object.values(counts))).toBe(total);
		expect(sum(Object.keys(counts).map((day) => day_page(items, day)?.total ?? 0))).toBe(total);
		expect(sum(repos.flatMap((rows) => weekly_trace(rows, "2026-12-30")))).toBe(total);
		expect(sum(repos.flatMap((rows) => repo_weeks(rows, "2026-12-30").map((w) => w.commits)))).toBe(total);
	});

	it("counts a merged PR once, at its commit weight, without the merge commit on top", () => {
		expect(counts["2026-12-05"]).toBe(6);
		expect(day_page(items, "2026-12-05")?.rows.filter((r) => r.pr?.number === 10)).toHaveLength(1);
		expect(latest_active_day(items)).toBe("2026-12-05");
	});
});
