import { describe, it, expect } from "bun:test";
import { ok, err } from "@devpad/api";
import { cached_fetch, cache_url, type CachedFetchOpts } from "../../src/lib/cache";
import { BUILD_ID } from "../../src/lib/build-sha";
import { load_posts } from "../../src/utils";
import { BLOG_GROUP, type Post } from "../../src/types";
import { make_fake_cache, make_fake_ctx, make_fake_providers, use_fake_clock } from "../helpers";
import type { Result, ProviderError } from "../../src/providers/types";

const make_post = (slug: string, group: string): Post => ({
	slug,
	group,
	title: slug,
	description: "",
	published: true,
	published_at: new Date("2024-01-01").toISOString(),
	tag_list: [],
	content: "",
	project_ids: [],
});

// Most cases only care about the value; `fetched_at` has its own tests.
const read = async <T>(opts: CachedFetchOpts<T>): Promise<Result<T, ProviderError>> => {
	const result = await cached_fetch(opts);
	return result.ok ? ok(result.value.value) : result;
};

const make_counting_fetcher = <T>(
	values: T[],
): { fetcher: () => Promise<Result<T, ProviderError>>; calls: () => number } => {
	let i = 0;
	let calls = 0;
	const fetcher = async (): Promise<Result<T, ProviderError>> => {
		calls++;
		const v = values[Math.min(i, values.length - 1)];
		i++;
		return ok(v);
	};
	return { fetcher, calls: () => calls };
};

const scripted_source = (answers: Result<string, ProviderError>[], clock?: () => number) => {
	const cache = make_fake_cache(clock);
	const ctx = make_fake_ctx();
	let calls = 0;
	const fetcher = async () => answers[Math.min(calls++, answers.length - 1)];
	const get = () => cached_fetch({ cache, ctx, name: "old", ttlSeconds: 60, fetcher });
	return { cache, ctx, get, calls: () => calls };
};

describe("cached_fetch past twice the ttl", () => {
	const { now, advance } = use_fake_clock();
	const HOUR = 3600 * 1000;
	const down = err({ code: "down", message: "down" });

	it("waits for the refresh and returns the new value with its time", async () => {
		const { ctx, get } = scripted_source([ok("v1"), ok("v2")]);
		expect((await get()).ok).toBe(true);

		advance(121 * 1000);
		const result = await get();

		expect(result).toEqual(ok({ value: "v2", fetched_at: now() }));
		expect(ctx.promises.length).toBe(0);
	});

	it("falls back to the stored copy, with its original time, when the refresh fails", async () => {
		const { get, calls } = scripted_source([ok("v1"), down]);
		expect((await get()).ok).toBe(true);
		const stored_at = now();

		advance(23 * HOUR);
		expect(await get()).toEqual(ok({ value: "v1", fetched_at: stored_at }));
		expect(calls()).toBe(2);
	});

	it("leaves a dead upstream alone for 60s after a failed refresh, then retries", async () => {
		const { ctx, get, calls } = scripted_source([ok("v1"), down, down, ok("v2")], now);
		expect((await get()).ok).toBe(true);
		const stale = ok({ value: "v1", fetched_at: now() });

		advance(121 * 1000);
		expect(await get()).toEqual(stale);
		advance(59 * 1000);
		expect(await get()).toEqual(stale);
		expect(calls()).toBe(2);

		advance(2 * 1000);
		expect(await get()).toEqual(stale);
		expect(calls()).toBe(3);

		advance(61 * 1000);
		expect(await get()).toEqual(ok({ value: "v2", fetched_at: now() }));
		expect(ctx.promises.length).toBe(0);
	});

	it("backs off after a failed background refresh too", async () => {
		const { ctx, get, calls } = scripted_source([ok("v1"), down], now);
		expect((await get()).ok).toBe(true);

		advance(61 * 1000);
		expect((await get()).ok).toBe(true);
		await Promise.all(ctx.promises);
		advance(30 * 1000);
		expect((await get()).ok).toBe(true);
		advance(40 * 1000);
		expect((await get()).ok).toBe(true);
		await Promise.all(ctx.promises);

		expect(calls()).toBe(3);
		expect(ctx.promises.length).toBe(1);
	});

	it("still drops the stored copy 24 hours after it was read", async () => {
		const { get } = scripted_source([ok("v1"), down], now);
		expect((await get()).ok).toBe(true);
		const stale = ok({ value: "v1", fetched_at: now() });

		advance(24 * HOUR - 1000);
		expect(await get()).toEqual(stale);
		advance(1000);
		expect(await get()).toEqual(down);
	});

	it("keeps successes for 24 hours", async () => {
		const { cache, get } = scripted_source([ok("v1")]);
		expect((await get()).ok).toBe(true);

		const hit = await cache.match(new Request(cache_url(BUILD_ID, "old")));
		expect(hit?.headers.get("Cache-Control")).toBe("public, max-age=86400");
	});

	it("falls back to the stored copy when the refresh throws", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		let calls = 0;
		const fetcher = async (): Promise<Result<string, ProviderError>> =>
			calls++ > 0 ? await Promise.reject(new Error("boom")) : ok("v1");
		const get = () => read({ cache, ctx, name: "throws", ttlSeconds: 60, fetcher });
		expect(await get()).toEqual(ok("v1"));

		advance(121 * 1000);
		expect(await get()).toEqual(ok("v1"));
	});

	it("does not overwrite the stored copy with a value `replaces` refuses", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher } = make_counting_fetcher(["whole-window", "part"]);
		const get = () =>
			read({ cache, ctx, name: "partial", ttlSeconds: 60, fetcher, replaces: (next) => next !== "part" });
		expect(await get()).toEqual(ok("whole-window"));

		advance(61 * 1000);
		expect(await get()).toEqual(ok("whole-window"));
		await Promise.all(ctx.promises);
		advance(121 * 1000);
		expect(await get()).toEqual(ok("whole-window"));
	});
});

describe("cached_fetch SWR semantics", () => {
	const { advance } = use_fake_clock();

	it("fresh hit reuses cache without re-invoking fetcher", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher, calls } = make_counting_fetcher([["a"]]);

		const first = await read({ cache, ctx, name: "fresh", ttlSeconds: 600, fetcher });
		advance(60 * 1000);
		const second = await read({ cache, ctx, name: "fresh", ttlSeconds: 600, fetcher });

		expect(first.ok).toBe(true);
		expect(second.ok).toBe(true);
		if (first.ok && second.ok) {
			expect(first.value).toEqual(["a"]);
			expect(second.value).toEqual(["a"]);
		}
		expect(calls()).toBe(1);
		expect(ctx.promises.length).toBe(0);
	});

	it("empty miss invokes fetcher once, caches the value, and returns ok", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher, calls } = make_counting_fetcher([["only"]]);

		const result = await read({ cache, ctx, name: "miss", ttlSeconds: 600, fetcher });

		expect(result.ok).toBe(true);
		if (result.ok) expect(result.value).toEqual(["only"]);
		expect(calls()).toBe(1);

		const hit = await cache.match(new Request("https://cache.local/dev/miss"));
		expect(hit).toBeDefined();
	});

	it("cache key contains the build id", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher } = make_counting_fetcher([["v1"]]);

		const result = await read({ cache, ctx, name: "keyed", ttlSeconds: 600, fetcher });
		expect(result.ok).toBe(true);

		const hit = await cache.match(new Request(cache_url(BUILD_ID, "keyed")));
		expect(hit).toBeDefined();
	});

	it("different build ids give different keys for the same name", () => {
		expect(cache_url("sha-1", "keyed")).not.toBe(cache_url("sha-2", "keyed"));
	});

	it("cold-fetch failure returns err and is cached briefly", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		let calls = 0;
		const fetcher = async (): Promise<Result<string[], ProviderError>> => {
			calls++;
			return err({ code: "boom", message: "cold fetch failure" });
		};

		const first = await read({ cache, ctx, name: "cold-fail", ttlSeconds: 600, fetcher });

		expect(first.ok).toBe(false);
		if (!first.ok) expect(first.error.code).toBe("boom");

		const second = await read({ cache, ctx, name: "cold-fail", ttlSeconds: 600, fetcher });
		expect(second.ok).toBe(false);
		if (!second.ok) expect(second.error.message).toBe("cold fetch failure");
		expect(calls).toBe(1);

		advance(61 * 1000);
		const third = await read({ cache, ctx, name: "cold-fail", ttlSeconds: 600, fetcher });
		expect(third.ok).toBe(false);
		expect(ctx.promises.length).toBe(1);
		await Promise.all(ctx.promises);
		expect(calls).toBe(2);
	});

	it("failureTtlSeconds overrides the default failure window", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		let calls = 0;
		const fetcher = async (): Promise<Result<string[], ProviderError>> => {
			calls++;
			return err({ code: "boom", message: "failure" });
		};

		const first = await read({
			cache,
			ctx,
			name: "short-fail",
			ttlSeconds: 600,
			fetcher,
			failureTtlSeconds: 30,
		});
		expect(first.ok).toBe(false);

		advance(31 * 1000);
		const second = await read({
			cache,
			ctx,
			name: "short-fail",
			ttlSeconds: 600,
			fetcher,
			failureTtlSeconds: 30,
		});
		expect(second.ok).toBe(false);
		expect(ctx.promises.length).toBe(1);
		await Promise.all(ctx.promises);
		expect(calls).toBe(2);
	});

	it("a failed background refresh keeps the stale success instead of caching the failure", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		let calls = 0;
		const fetcher = async (): Promise<Result<string[], ProviderError>> => {
			calls++;
			if (calls === 1) return ok(["good"]);
			return err({ code: "down", message: "refresh failure" });
		};

		const seeded = await read({ cache, ctx, name: "keep-good", ttlSeconds: 600, fetcher });
		expect(seeded.ok).toBe(true);
		advance(601 * 1000);
		const stale = await read({ cache, ctx, name: "keep-good", ttlSeconds: 600, fetcher });
		expect(stale.ok).toBe(true);
		await Promise.all(ctx.promises);
		expect(calls).toBe(2);

		const after = await read({ cache, ctx, name: "keep-good", ttlSeconds: 600, fetcher });
		expect(after.ok).toBe(true);
		if (after.ok) expect(after.value).toEqual(["good"]);
	});

	it("a recovered fetch overwrites the cached failure", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		let calls = 0;
		const fetcher = async (): Promise<Result<string[], ProviderError>> => {
			calls++;
			if (calls === 1) return err({ code: "down", message: "first failure" });
			return ok(["v2"]);
		};

		const first = await read({ cache, ctx, name: "recovery", ttlSeconds: 600, fetcher });
		expect(first.ok).toBe(false);

		advance(61 * 1000);
		const stale = await read({ cache, ctx, name: "recovery", ttlSeconds: 600, fetcher });
		expect(stale.ok).toBe(false);
		expect(ctx.promises.length).toBe(1);
		await Promise.all(ctx.promises);

		const recovered = await read({ cache, ctx, name: "recovery", ttlSeconds: 600, fetcher });
		expect(recovered.ok).toBe(true);
		if (recovered.ok) expect(recovered.value).toEqual(["v2"]);
	});

	it("stale hit returns stale value, schedules refresh, and a later read sees the new value", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher, calls } = make_counting_fetcher([["v1"], ["v2"]]);

		const first = await read({ cache, ctx, name: "stale", ttlSeconds: 60, fetcher });
		expect(first.ok).toBe(true);
		if (first.ok) expect(first.value).toEqual(["v1"]);

		advance(61 * 1000);
		const second = await read({ cache, ctx, name: "stale", ttlSeconds: 60, fetcher });
		expect(second.ok).toBe(true);
		if (second.ok) expect(second.value).toEqual(["v1"]);
		expect(ctx.promises.length).toBe(1);

		await Promise.all(ctx.promises);

		const third = await read({ cache, ctx, name: "stale", ttlSeconds: 60, fetcher });
		expect(third.ok).toBe(true);
		if (third.ok) expect(third.value).toEqual(["v2"]);
		expect(calls()).toBe(2);
	});

	it("stale-with-failed-refresh leaves the original entry intact", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		let calls = 0;
		const fetcher = async (): Promise<Result<string[], ProviderError>> => {
			calls++;
			if (calls === 1) return ok(["original"]);
			return err({ code: "refresh_failed", message: "background refresh failure" });
		};

		const first = await read({ cache, ctx, name: "stale-fail", ttlSeconds: 60, fetcher });
		expect(first.ok).toBe(true);
		if (first.ok) expect(first.value).toEqual(["original"]);

		advance(61 * 1000);
		const second = await read({ cache, ctx, name: "stale-fail", ttlSeconds: 60, fetcher });
		expect(second.ok).toBe(true);
		if (second.ok) expect(second.value).toEqual(["original"]);
		expect(ctx.promises.length).toBe(1);

		await Promise.all(ctx.promises);

		const third = await read({ cache, ctx, name: "stale-fail", ttlSeconds: 60, fetcher });
		expect(third.ok).toBe(true);
		if (third.ok) expect(third.value).toEqual(["original"]);
	});

	it("ttl boundary: age == ttl is fresh; age == ttl + epsilon is stale", async () => {
		const cache = make_fake_cache();
		const ctx_boundary = make_fake_ctx();
		const { fetcher: fetcher_boundary } = make_counting_fetcher([["v1"], ["v2"]]);

		const seed_boundary = await read({
			cache,
			ctx: ctx_boundary,
			name: "boundary",
			ttlSeconds: 60,
			fetcher: fetcher_boundary,
		});
		expect(seed_boundary.ok).toBe(true);

		advance(60 * 1000);
		const at_boundary = await read({
			cache,
			ctx: ctx_boundary,
			name: "boundary",
			ttlSeconds: 60,
			fetcher: fetcher_boundary,
		});
		expect(at_boundary.ok).toBe(true);
		if (at_boundary.ok) expect(at_boundary.value).toEqual(["v1"]);
		expect(ctx_boundary.promises.length).toBe(0);

		const cache2 = make_fake_cache();
		const ctx_past = make_fake_ctx();
		const { fetcher: fetcher_past } = make_counting_fetcher([["v1"], ["v2"]]);

		const seed_past = await read({
			cache: cache2,
			ctx: ctx_past,
			name: "boundary-past",
			ttlSeconds: 60,
			fetcher: fetcher_past,
		});
		expect(seed_past.ok).toBe(true);

		advance(60 * 1000 + 1);
		const past_boundary = await read({
			cache: cache2,
			ctx: ctx_past,
			name: "boundary-past",
			ttlSeconds: 60,
			fetcher: fetcher_past,
		});
		expect(past_boundary.ok).toBe(true);
		if (past_boundary.ok) expect(past_boundary.value).toEqual(["v1"]);
		expect(ctx_past.promises.length).toBe(1);

		await Promise.all(ctx_past.promises);
	});

	it("exactly one waitUntil is scheduled per single stale read", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher } = make_counting_fetcher([["v1"], ["v2"]]);

		const first_wait = await read({ cache, ctx, name: "one-wait", ttlSeconds: 60, fetcher });
		expect(first_wait.ok).toBe(true);
		expect(ctx.promises.length).toBe(0);

		advance(120 * 1000);
		const second_wait = await read({ cache, ctx, name: "one-wait", ttlSeconds: 60, fetcher });
		expect(second_wait.ok).toBe(true);

		expect(ctx.promises.length).toBe(1);

		await Promise.all(ctx.promises);
	});

	it("different names produce independent cache entries", async () => {
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		const { fetcher: fetcher_a, calls: calls_a } = make_counting_fetcher([["a1"], ["a2"]]);
		const { fetcher: fetcher_b, calls: calls_b } = make_counting_fetcher([["b1"], ["b2"]]);

		const seed_a = await read({ cache, ctx, name: "name-a", ttlSeconds: 60, fetcher: fetcher_a });
		expect(seed_a.ok).toBe(true);
		const seed_b = await read({ cache, ctx, name: "name-b", ttlSeconds: 60, fetcher: fetcher_b });
		expect(seed_b.ok).toBe(true);

		advance(120 * 1000);

		const stale_a = await read({ cache, ctx, name: "name-a", ttlSeconds: 60, fetcher: fetcher_a });
		expect(stale_a.ok).toBe(true);
		if (stale_a.ok) expect(stale_a.value).toEqual(["a1"]);
		expect(ctx.promises.length).toBe(1);

		await Promise.all(ctx.promises);

		const fresh_b = await read({ cache, ctx, name: "name-b", ttlSeconds: 600, fetcher: fetcher_b });
		expect(fresh_b.ok).toBe(true);
		if (fresh_b.ok) expect(fresh_b.value).toEqual(["b1"]);

		expect(calls_a()).toBe(2);
		expect(calls_b()).toBe(1);
	});
});

describe("load_posts caches each source separately", () => {
	const { advance } = use_fake_clock();

	const setup = () => {
		const providers = make_fake_providers();
		providers.devto.articles = [make_post("from-devto", BLOG_GROUP.DEVTO)];
		providers.devpad.posts = [make_post("from-devpad", BLOG_GROUP.DEV)];
		const ctx = make_fake_ctx();
		const locals = { providers, cache: make_fake_cache(), ctx };
		const slugs = async () => {
			const posts = await load_posts(locals);
			await Promise.all(ctx.promises);
			return posts.ok ? posts.value.value.map((p) => p.slug).toSorted() : posts.error.code;
		};
		return { providers, slugs };
	};

	it("keeps devpad posts when devpad fails on refresh", async () => {
		const { providers, slugs } = setup();
		await slugs();
		providers.devpad.failures.add("listPosts");

		advance(1801 * 1000);
		expect(await slugs()).toEqual(["from-devpad", "from-devto"]);
		expect(await slugs()).toEqual(["from-devpad", "from-devto"]);
	});

	it("retries a cold devpad failure after the 60s failure window", async () => {
		const { providers, slugs } = setup();
		providers.devpad.failures.add("listPosts");
		expect(await slugs()).toEqual(["from-devto"]);
		providers.devpad.failures.delete("listPosts");

		advance(59 * 1000);
		expect(await slugs()).toEqual(["from-devto"]);

		// The first read past the window serves the stored failure and refreshes behind it.
		advance(2 * 1000);
		await slugs();
		expect(await slugs()).toEqual(["from-devpad", "from-devto"]);
	});

	it("never hides devpad posts while dev.to keeps failing", async () => {
		const { providers, slugs } = setup();
		providers.devto.failures.add("listMyArticles");
		expect(await slugs()).toEqual(["from-devpad"]);

		advance(61 * 1000);
		expect(await slugs()).toEqual(["from-devpad"]);
		advance(1801 * 1000);
		expect(await slugs()).toEqual(["from-devpad"]);
	});
});
