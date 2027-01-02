import { ok } from "@devpad/api";
import type { Result, ProviderError } from "./types";
import { fetch_json_with_timeout, type FetchLike } from "./fetch-timeout";
import { type Post, BLOG_GROUP } from "../types";

export type DevtoProvider = {
	listMyArticles(): Promise<Result<Post[], ProviderError>>;
};

type DevtoConfig = { apiKey: string; fetch_impl?: FetchLike; timeout_ms?: number };

type DevtoArticle = {
	slug: string;
	title: string;
	description: string;
	url?: string;
	published_at: string;
	tag_list?: string[];
	body_markdown?: string | null;
};

const HOST = "https://dev.to/api/articles";

function devto_headers(api_key: string): RequestInit {
	// dev.to answers 403 to requests with no User-Agent, and Workers `fetch` sends none by default.
	return {
		headers: { "api-key": api_key, accept: "application/vnd.forem.api-v1+json", "user-agent": "blog-reader/1.0" },
	};
}

function devto_article_to_post(article: DevtoArticle): Post {
	return {
		slug: article.slug,
		group: BLOG_GROUP.DEVTO,
		title: article.title,
		description: article.description,
		published: true,
		url: article.url,
		published_at: article.published_at,
		tag_list: article.tag_list ?? [],
		content: article.body_markdown ?? "",
		project_ids: [],
	};
}

export class HttpDevtoProvider implements DevtoProvider {
	constructor(private readonly config: DevtoConfig) {}

	async listMyArticles(): Promise<Result<Post[], ProviderError>> {
		const url = `${HOST}/me`;
		const result = await fetch_json_with_timeout<DevtoArticle[] | null>({
			url,
			init: devto_headers(this.config.apiKey),
			source: `dev.to ${url}`,
			fetch_impl: this.config.fetch_impl,
			timeout_ms: this.config.timeout_ms,
		});
		if (!result.ok) return result;
		return ok((result.value ?? []).map(devto_article_to_post));
	}
}
