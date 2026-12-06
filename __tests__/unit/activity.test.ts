import { describe, it, expect } from "bun:test";
import { ProfileTimelineResponseSchema } from "@devpad/api/schema/media";
import {
	commit_events,
	events_for_repo,
	get_timeline,
	timeline_since,
	to_feed_items,
	type TimelineEvent,
} from "../../src/lib/activity";
import { PROFILE_TIMELINE_RAW, EXPECTED_FEED_ITEMS } from "../fixtures/profile-timeline";
import golden from "../fixtures/get-timeline.golden.json";

const response = ProfileTimelineResponseSchema.parse(PROFILE_TIMELINE_RAW);

// get-timeline.golden.json is get_timeline's output over EXPECTED_FEED_ITEMS (reviewed by hand when regenerated).
const as_json = (events: TimelineEvent[]) => JSON.stringify(events, null, "\t");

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
			category: "GITHUB",
			date: Date.parse("2026-12-05T10:00:00Z"),
			title: "feat: media timeline",
			permalink: `https://github.com/f0rbit/devpad/commit/${"9991".repeat(10)}`,
			sha: "9991".repeat(10),
			project: "devpad",
			owner: "f0rbit",
			pr_commits: 2,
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

describe("get_timeline (golden)", () => {
	const items = EXPECTED_FEED_ITEMS;

	it("groups by project within 3 days", () => {
		expect(as_json(get_timeline(items, true))).toBe(JSON.stringify(golden.grouped, null, "\t"));
	});

	it("passes items through unchanged when not grouping", () => {
		expect(as_json(get_timeline(items, false))).toBe(JSON.stringify(golden.ungrouped, null, "\t"));
	});

	it("groups consecutive merged PRs in one repo with that repo's commits", () => {
		const [first] = get_timeline(to_feed_items(response.data.groups), true);
		expect(first.category).toBe("COMMITS");
		expect(first.title).toBe("4 commits to f0rbit/devpad");
		const commits = first.category === "COMMITS" ? first.commits : [];
		expect(commits.map((c) => c.title)).toEqual([
			"fix: grouping",
			"feat: media timeline",
			"docs: notes",
			"chore: bump",
		]);
		expect(commits.every((c) => c.sha.length > 0 && c.permalink.includes(c.sha))).toBe(true);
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
		const events = events_for_repo(
			get_timeline(to_feed_items(response.data.groups), false),
			"https://github.com/acme/widgets",
		);
		expect(events.map((e) => e.title)).toEqual(["feat: knob", "feat: dial", "feat: widgets v1"]);
	});
});

describe("timeline_since", () => {
	it("is the UTC date 365 days back", () => {
		expect(timeline_since(Date.parse("2026-12-06T23:30:00Z"))).toBe("2025-12-06");
	});
});
