import { beforeEach, afterEach } from "bun:test";
import type { CacheCtx } from "../src/lib/cache";
import type { AppProviders } from "../src/providers/types";
import { in_memory_devpad } from "./providers/devpad-in-memory";
import { in_memory_devto } from "./providers/devto-in-memory";
import { in_memory_media_timeline } from "./providers/media-timeline-in-memory";

type CachedEntry = { body: string; headers: Headers; stored_at: number };

/** Call inside a `describe`: `Date.now` is faked for each of its tests. */
export function use_fake_clock(): { now: () => number; advance: (ms: number) => void } {
	const real_now = Date.now;
	let now_ms = 0;
	beforeEach(() => {
		now_ms = 1_700_000_000_000;
		Date.now = () => now_ms;
	});
	afterEach(() => {
		Date.now = real_now;
	});
	return {
		now: () => now_ms,
		advance: (ms) => {
			now_ms += ms;
		},
	};
}

const key_of = (request: RequestInfo | URL): string => {
	if (typeof request === "string") return request;
	if (request instanceof URL) return request.toString();
	return request.url;
};

const max_age_ms = (headers: Headers): number =>
	Number(/max-age=(\d+)/.exec(headers.get("Cache-Control") ?? "")?.[1] ?? Infinity) * 1000;

/** Entries only expire by their `max-age` when a `clock` is given. */
export function make_fake_cache(clock: () => number = () => 0): Cache {
	const store = new Map<string, CachedEntry>();
	return {
		async match(request: RequestInfo | URL): Promise<Response | undefined> {
			const entry = store.get(key_of(request));
			if (!entry || clock() - entry.stored_at >= max_age_ms(entry.headers)) return undefined;
			return new Response(entry.body, { headers: new Headers(entry.headers) });
		},
		async put(request: RequestInfo | URL, response: Response): Promise<void> {
			const body = await response.text();
			store.set(key_of(request), { body, headers: new Headers(response.headers), stored_at: clock() });
		},
		async delete(request: RequestInfo | URL): Promise<boolean> {
			return store.delete(key_of(request));
		},
	} as unknown as Cache;
}

export function make_fake_ctx(): CacheCtx & { promises: Promise<unknown>[] } {
	const promises: Promise<unknown>[] = [];
	return {
		promises,
		waitUntil(promise) {
			promises.push(promise.catch(() => {}));
		},
	};
}

export function make_fake_providers() {
	return {
		devpad: in_memory_devpad(),
		devto: in_memory_devto(),
		mediaTimeline: in_memory_media_timeline(),
	} satisfies AppProviders;
}
