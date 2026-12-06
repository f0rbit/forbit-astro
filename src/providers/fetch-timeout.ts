import { ok, err } from "@devpad/api";
import type { Result, ProviderError } from "./types";

// Bounds every outbound provider data fetch: a hung upstream (e.g. a dead
// origin answering Cloudflare 522 after ~20s) must not stall SSR renders.
export const FETCH_TIMEOUT_MS = 3000;

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function with_timeout(
	fetch_impl: FetchLike = (input, init) => fetch(input, init),
	timeout_ms: number = FETCH_TIMEOUT_MS,
): FetchLike {
	return (input, init) => fetch_impl(input, { ...init, signal: AbortSignal.timeout(timeout_ms) });
}

function is_timeout(e: unknown): boolean {
	return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
}

function error_message(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

export async function fetch_json_with_timeout<T>(opts: {
	url: string;
	init?: RequestInit;
	source: string;
	fetch_impl?: FetchLike;
	timeout_ms?: number;
}): Promise<Result<T, ProviderError>> {
	const timeout_ms = opts.timeout_ms ?? FETCH_TIMEOUT_MS;
	try {
		const response = await with_timeout(opts.fetch_impl, timeout_ms)(opts.url, opts.init);
		if (!response.ok) {
			return err({ code: "fetch_failed", message: `${opts.source} returned ${response.status.toString()}` });
		}
		return ok((await response.json()) as T);
	} catch (e) {
		const message = is_timeout(e) ? `${opts.source} timed out after ${timeout_ms.toString()}ms` : error_message(e);
		return err({ code: "network_error", message });
	}
}
