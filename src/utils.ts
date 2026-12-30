import { ok } from "@devpad/api";
import type { Project, BlogGroup, Post } from "./types";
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
	// Cached per source so one upstream's outage is never stored as a successful, partial list.
	const [devto, devpad] = await Promise.all([
		get_cached(locals, "blog:devto", () => locals.providers.devto.listMyArticles(), TTL_SECONDS.blog),
		get_cached(locals, "blog:devpad", () => locals.providers.devpad.listPosts(), TTL_SECONDS.blog),
	]);
	const posts = [...result_to_array(devto, "BLOG_DEVTO"), ...result_to_array(devpad, "BLOG_DEVPAD")];
	return posts.toSorted((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());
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
	// The public list is the only source: by-name upstream lookups ignore visibility.
	const projects = await get_projects(locals);
	return projects.find((p) => p.project_id === project_id) ?? null;
}

export async function get_blog_post(locals: AppLocals, group: BlogGroup, slug: string): Promise<Post | null> {
	// The public list is the only source: by-slug upstream lookups return drafts and archived posts.
	const posts = await get_blog_posts(locals);
	return posts.find((p) => p.group === group && p.slug === slug) ?? null;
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
