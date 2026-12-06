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

// get-timeline.golden.json was produced by the pre-retype (untyped) get_timeline over EXPECTED_FEED_ITEMS.
// Its group titles hard-coded `f0rbit/`; the one deliberate change is the real owner for org repos.
const with_real_owner = (json: string) => json.replace("2 commits to f0rbit/widgets", "2 commits to acme/widgets");

const as_json = (events: TimelineEvent[]) => JSON.stringify(events, null, "\t");

describe("to_feed_items", () => {
	it("flattens devpad's groups into forbit's feed shape, newest first", () => {
		expect(to_feed_items(response.data.groups)).toEqual(EXPECTED_FEED_ITEMS);
	});

	it("keeps every commit: group commits plus standalone commits", () => {
		const items = to_feed_items(response.data.groups);
		const group_commits = response.data.groups
			.flatMap((g) => g.items)
			.reduce(
				(sum, item) => sum + (item.type === "commit_group" ? item.commits.length : item.type === "commit" ? 1 : 0),
				0,
			);
		expect(items.filter((i) => i.category === "GITHUB")).toHaveLength(group_commits);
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

// The legacy function ran over EXPECTED_FEED_ITEMS; `to_feed_items` is proven equal to it above, so
// devpad response -> to_feed_items -> get_timeline reproduces the legacy output.
describe("get_timeline (golden)", () => {
	const items = EXPECTED_FEED_ITEMS;

	it("groups exactly like the legacy implementation", () => {
		expect(as_json(get_timeline(items, true))).toBe(with_real_owner(JSON.stringify(golden.grouped, null, "\t")));
	});

	it("passes items through unchanged when not grouping", () => {
		expect(as_json(get_timeline(items, false))).toBe(JSON.stringify(golden.ungrouped, null, "\t"));
	});

	it("never merges pull requests into commit groups", () => {
		const prs = get_timeline(items, true).filter((e) => e.category === "PULL_REQUEST");
		expect(prs.map((e) => e.title)).toEqual(["feat: media timeline", "feat: widgets v1"]);
		const grouped_shas = get_timeline(items, true).flatMap((e) => (e.category === "COMMITS" ? e.commits : []));
		expect(grouped_shas.some((c) => c.sha.startsWith("aaaa"))).toBe(false);
	});
});

describe("commit_events", () => {
	it("counts pull-request commits alongside standalone commits", () => {
		const commits = commit_events(to_feed_items(response.data.groups));
		expect(commits).toHaveLength(9);
		expect(commits.filter((c) => c.sha.startsWith("aaaa")).map((c) => c.title)).toEqual([
			"feat: provider",
			"fix: mapper",
		]);
	});
});

describe("events_for_repo", () => {
	it("keeps commits and PRs whose permalink is inside the repo", () => {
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
