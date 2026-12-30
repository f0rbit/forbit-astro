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
};

// Without this, a dead upstream would be re-hit on every request; the short
// window keeps degradation visible (the stored error is re-served) while
// stopping the stampede.
const FAILURE_TTL_SECONDS = 60;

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

// `store_failure: false` is for refreshing a stale SUCCESS: a failed refresh must not overwrite good data.
async function refresh_and_store<T>(
	opts: CachedFetchOpts<T>,
	key: Request,
	store_failure: boolean,
): Promise<Result<T, ProviderError>> {
	const result = await opts.fetcher();
	if (!result.ok) {
		if (!store_failure) return result;
		const response = new Response(JSON.stringify(result.error), {
			headers: {
				"Content-Type": "application/json",
				"Cache-Control": `public, max-age=${failure_ttl(opts).toString()}`,
				"X-Cached-At": Date.now().toString(),
				"X-Cache-Failure": "1",
			},
		});
		await opts.cache.put(key, response);
		return result;
	}
	const response = new Response(JSON.stringify(result.value), {
		headers: {
			"Content-Type": "application/json",
			"Cache-Control": `public, max-age=${(opts.ttlSeconds * 2).toString()}`,
			"X-Cached-At": Date.now().toString(),
		},
	});
	await opts.cache.put(key, response);
	return result;
}

async function safe_refresh<T>(opts: CachedFetchOpts<T>, key: Request, store_failure: boolean): Promise<void> {
	try {
		const result = await refresh_and_store(opts, key, store_failure);
		if (!result.ok) {
			console.warn(`[cache] background refresh of ${opts.name} failed:`, result.error.message);
		}
	} catch (e) {
		const message = e instanceof Error ? e.message : String(e);
		console.warn(`[cache] background refresh of ${opts.name} threw:`, message);
	}
}

export async function cached_fetch<T>(opts: CachedFetchOpts<T>): Promise<Result<T, ProviderError>> {
	const key = build_key(opts.name);
	const hit = await opts.cache.match(key);

	if (hit) {
		const cached_at = Number(hit.headers.get("X-Cached-At") ?? 0);
		const age_sec = (Date.now() - cached_at) / 1000;
		const is_failure = hit.headers.get("X-Cache-Failure") === "1";
		const ttl_seconds = is_failure ? failure_ttl(opts) : opts.ttlSeconds;
		const data: unknown = await hit.json();
		const cached: Result<T, ProviderError> = is_failure ? err(parse_provider_error(data)) : ok(data as T);
		if (age_sec > ttl_seconds) {
			opts.ctx.waitUntil(safe_refresh(opts, key, is_failure));
		}
		return cached;
	}

	return await refresh_and_store(opts, key, true);
}
