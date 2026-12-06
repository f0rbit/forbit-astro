import { describe, it, expect } from "bun:test";
import { HttpPostsFeedProvider } from "../../src/providers/posts-feed";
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

describe("HttpPostsFeedProvider", () => {
	it("returns the parsed timeline on success", async () => {
		const provider = new HttpPostsFeedProvider({
			url: "https://posts.test.invalid/feed",
			fetch_impl: async () => ok_json([{ id: 1 }]),
		});
		const result = await provider.fetchTimeline();
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value).toEqual([{ id: 1 }]);
	});

	it("maps a non-ok response to fetch_failed with the provider's existing message", async () => {
		const provider = new HttpPostsFeedProvider({
			url: "https://posts.test.invalid/feed",
			fetch_impl: async () => new Response("dead origin", { status: 522 }),
		});
		const result = await provider.fetchTimeline();
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("fetch_failed");
			expect(result.error.message).toBe("posts-feed returned 522");
		}
	});

	it("maps a hang to network_error with a timeout message", async () => {
		const provider = new HttpPostsFeedProvider({
			url: "https://posts.test.invalid/feed",
			fetch_impl: hanging_fetch,
			timeout_ms: 10,
		});
		const result = await provider.fetchTimeline();
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe("network_error");
			expect(result.error.message).toBe("posts-feed timed out after 10ms");
		}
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
