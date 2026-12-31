import { describe, it, expect } from "bun:test";
import { HttpMediaTimelineProvider, TIMELINE_MAX_PAGES } from "../../src/providers/media-timeline";
import { InMemoryMediaTimelineProvider } from "../../src/providers/media-timeline-in-memory";
import type { FetchLike } from "../../src/providers/fetch-timeout";

const SINCE = "2025-12-31";

const page = (next_before: string | null, date: string) => ({
	meta: {
		profile_id: "p",
		profile_slug: "public-timeline",
		profile_name: "public timeline",
		generated_at: "2026-12-31T00:00:00.000Z",
		has_more: next_before !== null,
		next_before,
	},
	data: {
		groups: [
			{
				date,
				items: [
					{
						id: `github:commit:${date}`,
						platform: "github",
						type: "commit",
						timestamp: `${date}T12:00:00Z`,
						title: date,
						url: `https://github.com/f0rbit/devpad/commit/${date}`,
						payload: { type: "commit", sha: date, message: date, repo: "f0rbit/devpad", branch: "main" },
					},
				],
			},
		],
	},
});

// Serves the pages in order, then fails.
async function load(pages: unknown[]) {
	const served = pages.values();
	const fetch_impl: FetchLike = async () => {
		const next = served.next();
		return next.done ? new Response("gone", { status: 500 }) : Response.json(next.value);
	};
	const provider = new HttpMediaTimelineProvider({
		base_url: "https://devpad.test.invalid/api/v1",
		api_key: "test-api-key-long-enough",
		profile: "public-timeline",
		fetch_impl,
	});
	const result = await provider.fetch({ since: SINCE });
	if (!result.ok) return result.error.code;
	const { items, complete, reaches } = result.value;
	return { titles: items.map((item) => item.title), complete, reaches };
}

describe("HttpMediaTimelineProvider window", () => {
	it("is complete and reaches `since` once every page is read", async () => {
		expect(await load([page("2026-06-01", "2026-06-01"), page(null, "2026-05-31")])).toEqual({
			titles: ["2026-06-01", "2026-05-31"],
			complete: true,
			reaches: SINCE,
		});
	});

	it("is complete when the cursor reaches `since`", async () => {
		expect(await load([page(SINCE, SINCE)])).toMatchObject({ complete: true, reaches: SINCE });
	});

	it("is incomplete when a later page fails, reaching the last date read", async () => {
		expect(await load([page("2026-06-01", "2026-06-01")])).toEqual({
			titles: ["2026-06-01"],
			complete: false,
			reaches: "2026-06-01",
		});
	});

	it("is incomplete when the page cap leaves history unread", async () => {
		const dates = ["2026-10-01", "2026-09-01", "2026-08-01", "2026-07-01"];
		expect(await load(dates.map((date) => page(date, date)))).toEqual({
			titles: dates.slice(0, TIMELINE_MAX_PAGES),
			complete: false,
			reaches: "2026-08-01",
		});
	});

	it("is an error, not an empty window, when the first page fails", async () => {
		expect(await load([])).toBeString();
	});
});

describe("InMemoryMediaTimelineProvider", () => {
	it("derives the window from the response it was given", async () => {
		const provider = new InMemoryMediaTimelineProvider();
		provider.response.meta = { ...provider.response.meta, has_more: true, next_before: "2026-06-01" };

		const result = await provider.fetch({ since: SINCE });

		expect(result).toEqual({ ok: true, value: { items: [], complete: false, reaches: "2026-06-01" } });
	});
});
