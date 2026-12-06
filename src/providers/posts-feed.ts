import type { Result, ProviderError } from "./types";
import { fetch_json_with_timeout, type FetchLike } from "./fetch-timeout";

export type PostsFeedProvider = {
	fetchTimeline(): Promise<Result<unknown[], ProviderError>>;
};

type PostsFeedConfig = { url: string; fetch_impl?: FetchLike; timeout_ms?: number };

export class HttpPostsFeedProvider implements PostsFeedProvider {
	constructor(private readonly config: PostsFeedConfig) {}

	async fetchTimeline(): Promise<Result<unknown[], ProviderError>> {
		return await fetch_json_with_timeout<unknown[]>({
			url: this.config.url,
			source: "posts-feed",
			fetch_impl: this.config.fetch_impl,
			timeout_ms: this.config.timeout_ms,
		});
	}
}
