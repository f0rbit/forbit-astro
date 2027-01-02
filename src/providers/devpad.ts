import { ApiClient, ok, err } from "@devpad/api";
import { isPublished, type Post as DevpadPost } from "@devpad/api/schema/blog";
import type { Result, ProviderError } from "./types";
import { with_timeout, type FetchLike } from "./fetch-timeout";
import { type Project, type Post, PROJECT_VISIBILITY, BLOG_GROUP } from "../types";

export type DevpadProvider = {
	listProjects(): Promise<Result<Project[], ProviderError>>;
	listPosts(): Promise<Result<Post[], ProviderError>>;
};

export type DevpadClientConfig = { base_url: string; api_key: string; fetch_impl?: FetchLike; timeout_ms?: number };

export function make_devpad_client(config: DevpadClientConfig): ApiClient {
	return new ApiClient({
		base_url: config.base_url,
		api_key: config.api_key,
		// @devpad/api types custom_fetch as Bun's `typeof fetch`, which requires a `preconnect` member
		custom_fetch: Object.assign(with_timeout(config.fetch_impl, config.timeout_ms), { preconnect: () => undefined }),
	});
}

// @devpad/api types dates as Date but the client does not parse them, so they arrive as strings.
type WireDate = string | Date;
type WirePost = Pick<DevpadPost, "slug" | "title" | "content" | "description"> & {
	publish_at: WireDate | null;
	created_at: WireDate;
	tags?: string[];
	project_ids?: string[];
};

const iso_date = (date: WireDate): string => (typeof date === "string" ? date : date.toISOString());

export function devpad_post_to_local(post: WirePost): Post {
	return {
		slug: post.slug,
		group: BLOG_GROUP.DEV,
		title: post.title,
		description: post.description ?? post.content.substring(0, 80),
		published: true,
		published_at: iso_date(post.publish_at ?? post.created_at),
		tag_list: post.tags ?? [],
		content: post.content,
		project_ids: post.project_ids ?? [],
	};
}

type PostGate = { archived?: boolean; publish_at?: string | Date | null };

export function is_public_post(post: PostGate): boolean {
	return !post.archived && isPublished({ publish_at: post.publish_at ? new Date(post.publish_at) : null });
}

export function to_provider_error(e: { message: string; code?: string }): ProviderError {
	return { code: e.code ?? "devpad_error", message: e.message };
}

export class HttpDevpadProvider implements DevpadProvider {
	private readonly client: ApiClient;

	constructor(config: DevpadClientConfig) {
		this.client = make_devpad_client(config);
	}

	async listProjects(): Promise<Result<Project[], ProviderError>> {
		const result = await this.client.projects.list({ private: false });
		if (!result.ok) return err(to_provider_error(result.error));
		return ok(result.value.filter((p) => p.visibility == PROJECT_VISIBILITY.PUBLIC));
	}

	async listPosts(): Promise<Result<Post[], ProviderError>> {
		const result = await this.client.blog.posts.list({ status: "published", limit: 100 });
		if (!result.ok) return err(to_provider_error(result.error));
		const posts = result.value.posts.filter(is_public_post).map(devpad_post_to_local);
		const linked = posts.filter((post) => post.project_ids.length > 0).length;
		console.warn(`devpad posts: ${linked.toString()} of ${posts.length.toString()} carry project_ids`);
		return ok(posts);
	}
}
