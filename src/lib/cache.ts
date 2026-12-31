import { ok, err } from "@devpad/api";
import type { Result, ProviderError } from "../providers/types";
import { BUILD_ID } from "./build-sha";

export type CacheCtx = { waitUntil(promise: Promise<unknown>): void };

export type CachedFetchOpts<T> = {
	cache: Cache;
	ctx: CacheCtx;
	name: string;
	ttlSeconds: number;
	fetcher: () => Promise<Result<T, ProviderError>>;
	/** How long a failed fetch is served from cache before retrying. Default 60s. */
	failureTtlSeconds?: number;
	/** Whether a refreshed value may overwrite the stored one. A refusal counts as a failed refresh. */
	replaces?: (next: T, stored: T) => boolean;
};

export type Fetched<T> = { value: T; fetched_at: number };

export const fetched_now = <T>(value: T): Fetched<T> => ({ value, fetched_at: Date.now() });

// Without this, a dead upstream would be re-hit on every request; the short
// window keeps degradation visible (the stored error is re-served) while
// stopping the stampede.
const FAILURE_TTL_SECONDS = 60;

// Successes outlive their TTL by a long way, so an outage can still be served the last good copy.
const KEEP_SECONDS = 24 * 60 * 60;

type Entry = { response: Response; age_seconds: number; fetched_at: number; failed: boolean };

export function cache_url(build_id: string, name: string): string {
	return `https://cache.local/${build_id}/${name}`;
}

function build_key(name: string): Request {
	return new Request(cache_url(BUILD_ID, name));
}

function is_provider_error(data: unknown): data is ProviderError {
	return typeof data === "object" && data !== null && "code" in data && "message" in data;
}

function parse_provider_error(data: unknown): ProviderError {
	return is_provider_error(data) ? data : { code: "cached_failure", message: "cached failure was unreadable" };
}

function failure_ttl(opts: { failureTtlSeconds?: number }): number {
	return opts.failureTtlSeconds ?? FAILURE_TTL_SECONDS;
}

async function read_entry(cache: Cache, key: Request): Promise<Entry | undefined> {
	const response = await cache.match(key);
	if (!response) return undefined;
	const fetched_at = Number(response.headers.get("X-Cached-At") ?? 0);
	const age_seconds = (Date.now() - fetched_at) / 1000;
	return { response, age_seconds, fetched_at, failed: response.headers.get("X-Cache-Failure") === "1" };
}

async function store(
	cache: Cache,
	key: Request,
	body: unknown,
	max_age: number,
	headers: Record<string, string>,
): Promise<void> {
	const response = new Response(JSON.stringify(body), {
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": `public, max-age=${max_age.toString()}`,
			...headers,
		},
	});
	await cache.put(key, response);
}

// `stored` is the success being refreshed, if any: a failed refresh must not overwrite good data.
async function refresh_and_store<T>(
	opts: CachedFetchOpts<T>,
	key: Request,
	stored?: { value: T },
): Promise<Result<Fetched<T>, ProviderError>> {
	const result = await opts.fetcher();
	const fetched_at = Date.now();
	if (result.ok && stored && opts.replaces && !opts.replaces(result.value, stored.value)) {
		return err({ code: "worse_refresh", message: "refresh returned less than the stored copy" });
	}
	if (!result.ok) {
		if (!stored) {
			await store(opts.cache, key, result.error, failure_ttl(opts), {
				"X-Cached-At": fetched_at.toString(),
				"X-Cache-Failure": "1",
			});
		}
		return result;
	}
	const keep = Math.max(KEEP_SECONDS, opts.ttlSeconds * 2);
	await store(opts.cache, key, result.value, keep, { "X-Cached-At": fetched_at.toString() });
	return ok({ value: result.value, fetched_at });
}

// Kept apart from the data, so remembering a failure can't alter or extend the stored copy.
const marker_key = (name: string): Request => build_key(`refresh-failed/${name}`);

async function backing_off<T>(opts: CachedFetchOpts<T>): Promise<boolean> {
	const marker = await read_entry(opts.cache, marker_key(opts.name));
	return marker !== undefined && marker.age_seconds <= failure_ttl(opts);
}

const to_thrown_error = (e: unknown): ProviderError => ({
	code: "refresh_threw",
	message: e instanceof Error ? e.message : String(e),
});

// Never rejects. A failed refresh of a stored copy is remembered, so a dead upstream isn't hit on every view.
async function attempt<T>(
	opts: CachedFetchOpts<T>,
	key: Request,
	stored?: { value: T },
): Promise<Result<Fetched<T>, ProviderError>> {
	const result = await refresh_and_store(opts, key, stored).catch((e: unknown) => err(to_thrown_error(e)));
	if (result.ok) return result;
	console.warn(`[cache] refresh of ${opts.name} failed:`, result.error.message);
	if (!stored) return result;
	const marked = { "X-Cached-At": Date.now().toString() };
	await store(opts.cache, marker_key(opts.name), null, failure_ttl(opts), marked).catch((e: unknown) => {
		console.warn(`[cache] could not back off ${opts.name}:`, to_thrown_error(e).message);
	});
	return result;
}

export async function cached_fetch<T>(opts: CachedFetchOpts<T>): Promise<Result<Fetched<T>, ProviderError>> {
	const key = build_key(opts.name);
	const entry = await read_entry(opts.cache, key);
	if (!entry) return await refresh_and_store(opts, key);

	const data: unknown = await entry.response.json();
	if (entry.failed) {
		if (entry.age_seconds > failure_ttl(opts)) opts.ctx.waitUntil(attempt(opts, key));
		return err(parse_provider_error(data));
	}

	const stored = { value: data as T };
	const cached = ok({ ...stored, fetched_at: entry.fetched_at });
	if (entry.age_seconds <= opts.ttlSeconds || (await backing_off(opts))) return cached;
	if (entry.age_seconds <= opts.ttlSeconds * 2) {
		opts.ctx.waitUntil(attempt(opts, key, stored));
		return cached;
	}

	const fresh = await attempt(opts, key, stored);
	return fresh.ok ? fresh : cached;
}
