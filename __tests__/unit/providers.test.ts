import { describe, it, expect } from "bun:test";
import { HttpMediaTimelineProvider, TIMELINE_MAX_PAGES, TIMELINE_PAGE_LIMIT } from "../../src/providers/media-timeline";
import { HttpDevtoProvider } from "../../src/providers/devto";
import { HttpDevpadProvider } from "../../src/providers/devpad";
import { FETCH_TIMEOUT_MS } from "../../src/providers/fetch-timeout";
import type { FetchLike } from "../../src/providers/fetch-timeout";

const ok_json = (value: unknown): Response => new Response(JSON.stringify(value), { status: 200 });

// Rejects with the abort reason, like a real fetch would when its signal fires.
const hanging_fetch: FetchLike = (_input, init) =>
	new Promise<Response>((_resolve, reject) => {
		const signal = init?.signal;
		if (!signal) {
			reject(new Error("test fetch requires a signal"));
			return;
		}
		signal.addEventListener("abort", () => {
			reject(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
		});
	});

type TimelineRequest = { before: string | null; since: string | null; limit: string | null };

const timeline_page = (has_more: boolean, next_before: string | null, date: string) => ({
	meta: {
		profile_id: "p",
		profile_slug: "public-timeline",
		profile_name: "public timeline",
		generated_at: "2026-12-06T00:00:00.000Z",
		has_more,
		next_before,
	},
	data: { groups: [{ date, items: [] }] },
});

function timeline_fetch(pages: unknown[], seen: TimelineRequest[]): FetchLike {
	return async (input) => {
		const url = new URL(input instanceof Request ? input.url : input.toString());
		seen.push({
			before: url.searchParams.get("before"),
			since: url.searchParams.get("since"),
			limit: url.searchParams.get("limit"),
		});
		const page = pages[seen.length - 1];
		return page === undefined ? new Response("gone", { status: 500 }) : ok_json(page);
	};
}

const media_provider = (fetch_impl: FetchLike) =>
	new HttpMediaTimelineProvider({
		base_url: "https://devpad.test.invalid/api/v1",
		api_key: "test-api-key-long-enough",
		profile: "public-timeline",
		fetch_impl,
	});

describe("HttpMediaTimelineProvider", () => {
	it("follows next_before until since is covered and concatenates the groups", async () => {
		const seen: TimelineRequest[] = [];
		const provider = media_provider(
			timeline_fetch(
				[timeline_page(true, "2026-06-01", "2026-12-01"), timeline_page(true, "2025-11-01", "2026-05-31")],
				seen,
			),
		);

		const result = await provider.fetch({ since: "2025-12-06" });

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.data.groups.map((g) => g.date)).toEqual(["2026-12-01", "2026-05-31"]);
		expect(seen).toEqual([
			{ before: null, since: "2025-12-06", limit: String(TIMELINE_PAGE_LIMIT) },
			{ before: "2026-06-01", since: "2025-12-06", limit: String(TIMELINE_PAGE_LIMIT) },
		]);
	});

	it("stops after the page cap even if has_more stays true", async () => {
		const seen: TimelineRequest[] = [];
		const endless = Array.from({ length: 10 }, (_, i) =>
			timeline_page(true, `2026-0${(9 - i).toString()}-01`, "2026-10-01"),
		);
		const provider = media_provider(timeline_fetch(endless, seen));

		const result = await provider.fetch({ since: "2020-01-01" });

		expect(result.ok).toBe(true);
		expect(seen).toHaveLength(TIMELINE_MAX_PAGES);
	});

	it("keeps earlier pages when a later page fails", async () => {
		const seen: TimelineRequest[] = [];
		const provider = media_provider(timeline_fetch([timeline_page(true, "2026-06-01", "2026-12-01")], seen));

		const result = await provider.fetch({ since: "2025-12-06" });

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value.data.groups.map((g) => g.date)).toEqual(["2026-12-01"]);
	});

	it("maps a first-page failure to an error", async () => {
		const provider = media_provider(async () => new Response("nope", { status: 401 }));

		const result = await provider.fetch({ since: "2025-12-06" });

		expect(result.ok).toBe(false);
	});

	it("bounds each page request with the fetch timeout", async () => {
		const provider = new HttpMediaTimelineProvider({
			base_url: "https://devpad.test.invalid/api/v1",
			api_key: "test-api-key-long-enough",
			profile: "public-timeline",
			fetch_impl: hanging_fetch,
			timeout_ms: 10,
		});

		const result = await provider.fetch({ since: "2025-12-06" });

		expect(result.ok).toBe(false);
	});
});

describe("HttpDevtoProvider", () => {
	const provider = new HttpDevtoProvider({ apiKey: "k", fetch_impl: hanging_fetch, timeout_ms: 10 });

	it("maps a hang to network_error with a timeout message", async () => {
		const result = await provider.listMyArticles();
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("network_error");
			expect(result.error.message).toContain("timed out after 10ms");
		}
	});

	it("preserves the existing dev.to error message on non-ok responses", async () => {
		const p = new HttpDevtoProvider({
			apiKey: "k",
			fetch_impl: async () => new Response("nope", { status: 401 }),
		});
		const result = await p.getArticle("slug");
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("fetch_failed");
			expect(result.error.message).toBe("dev.to https://dev.to/api/articles/forbit/slug returned 401");
		}
	});
});

describe("HttpDevpadProvider", () => {
	it("routes requests through the bounded fetch (abort signal present, errors surfaced)", async () => {
		const seen_signals: AbortSignal[] = [];
		const provider = new HttpDevpadProvider({
			base_url: "https://devpad.test.invalid",
			api_key: "test-api-key-long-enough",
			fetch_impl: (input, init) => {
				if (init?.signal) seen_signals.push(init.signal);
				return hanging_fetch(input, init);
			},
			timeout_ms: 10,
		});

		const result = await provider.listProjects();
		expect(result.ok).toBe(false);
		expect(seen_signals.length).toBeGreaterThan(0);
	});
});

describe("fetch timeout constant", () => {
	it("bounds provider fetches at 3s", () => {
		expect(FETCH_TIMEOUT_MS).toBe(3000);
	});
});
