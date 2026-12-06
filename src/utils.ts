import { ok } from "@devpad/api";
import { type Project, type BlogGroup, BLOG_GROUP, type Post } from "./types";
import { cached_fetch, type CacheCtx } from "./lib/cache";
import type { AppProviders, ProviderError, Result } from "./providers/types";

import { timeline_since, to_feed_items, type FeedItem } from "./lib/activity";

export { format_duration } from "./lib/time";
export { get_timeline } from "./lib/activity";

const DEFAULT_TTL_SECONDS = 10 * 60; // 10 minutes, fallback for any uncategorised cache name

const TTL_SECONDS = {
	projects: 3600,
	"project-html": 3600,
	blog: 1800,
	"blog-html": 1800,
	timeline: 300,
} as const;

export type AppLocals = {
	providers: AppProviders;
	cache: Cache | undefined;
	ctx: CacheCtx;
};

function result_to_array<T>(result: Result<T[], ProviderError>, name: string): T[] {
	if (result.ok) return result.value;
	console.error(`${name}: fetch error`, result.error.message);
	return [];
}

function result_to_value<T>(result: Result<T, ProviderError>, name: string): T | null {
	if (result.ok) return result.value;
	console.error(`${name}: fetch error`, result.error.message);
	return null;
}

async function get_cached<T>(
	locals: AppLocals,
	name: string,
	fetcher: () => Promise<Result<T, ProviderError>>,
	ttl_seconds: number = DEFAULT_TTL_SECONDS,
): Promise<Result<T, ProviderError>> {
	if (!locals.cache) return await fetcher();
	return await cached_fetch({
		cache: locals.cache,
		ctx: locals.ctx,
		name,
		ttlSeconds: ttl_seconds,
		fetcher,
	});
}

export async function get_projects(locals: AppLocals): Promise<Project[]> {
	const result = await get_cached(
		locals,
		"projects",
		() => locals.providers.devpad.listProjects(),
		TTL_SECONDS.projects,
	);
	return result_to_array(result, "PROJECTS");
}

export async function get_blog_posts(locals: AppLocals): Promise<Post[]> {
	const result = await get_cached(
		locals,
		"blog",
		async () => {
			const [devto_result, devpad_result] = await Promise.all([
				locals.providers.devto.listMyArticles(),
				locals.providers.devpad.listPosts(),
			]);
			const devto_posts = devto_result.ok ? devto_result.value : [];
			const devpad_posts = devpad_result.ok ? devpad_result.value : [];
			if (!devto_result.ok) console.error("BLOG: devto fetch error", devto_result.error.message);
			if (!devpad_result.ok) console.error("BLOG: devpad fetch error", devpad_result.error.message);
			const posts = [...devto_posts, ...devpad_posts];
			posts.sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());
			return { ok: true, value: posts };
		},
		TTL_SECONDS.blog,
	);
	return result_to_array(result, "BLOG");
}

export async function fetch_timeline(locals: AppLocals, now_ms: number): Promise<FeedItem[]> {
	const result = await get_cached(
		locals,
		"timeline",
		async () => {
			const response = await locals.providers.mediaTimeline.fetch({ since: timeline_since(now_ms) });
			if (!response.ok) return response;
			return ok(to_feed_items(response.value.data.groups));
		},
		TTL_SECONDS.timeline,
	);
	return result_to_array(result, "TIMELINE");
}

export async function get_project(locals: AppLocals, project_id: string): Promise<Project | null> {
	const cached = await get_cached(
		locals,
		"projects",
		() => locals.providers.devpad.listProjects(),
		TTL_SECONDS.projects,
	);
	if (cached.ok) {
		const found = cached.value.find((p) => p.project_id == project_id);
		if (found) return found;
	}
	const direct = await locals.providers.devpad.getProject(project_id);
	return result_to_value(direct, "FETCH_PROJECT");
}

export async function get_blog_post(locals: AppLocals, group: BlogGroup, slug: string): Promise<Post | null> {
	if (group == BLOG_GROUP.DEVTO) {
		const result = await locals.providers.devto.getArticle(slug);
		return result_to_value(result, "BLOG_POST_DEVTO");
	}
	if (group == BLOG_GROUP.DEV) {
		const result = await locals.providers.devpad.getPost(slug);
		return result_to_value(result, "BLOG_POST_DEV");
	}
	console.error(`Invalid blog group ${group}`);
	return null;
}

export async function get_blog_post_html(
	locals: AppLocals,
	group: BlogGroup,
	slug: string,
	render: () => Promise<string>,
): Promise<string> {
	const result = await get_cached<string>(
		locals,
		`blog-html:${group}:${slug}`,
		async () => ok(await render()),
		TTL_SECONDS["blog-html"],
	);
	return result_to_value(result, "BLOG_POST_HTML") ?? "";
}

export async function get_project_html(
	locals: AppLocals,
	project_id: string,
	render: () => Promise<string>,
): Promise<string> {
	const result = await get_cached<string>(
		locals,
		`project-html:${project_id}`,
		async () => ok(await render()),
		TTL_SECONDS["project-html"],
	);
	return result_to_value(result, "PROJECT_HTML") ?? "";
}
