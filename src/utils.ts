import { ok, err } from "@devpad/api";
import {
	BLOG_GROUP,
	type ActivityWindow,
	type BlogGroup,
	type HistoryWindow,
	type Loaded,
	type Post,
	type Project,
} from "./types";
import { cached_fetch, fetched_now, type CacheCtx, type CachedFetchOpts, type Fetched } from "./lib/cache";
import type { AppProviders, ProviderError, Result } from "./providers/types";
import { RELATED, SERIES } from "./assets/series";
import { timeline_since, type FeedItem } from "./lib/activity";

export const TTL_SECONDS = {
	projects: 3600,
	"project-html": 3600,
	blog: 1800,
	"blog-html": 1800,
	timeline: 300,
	history: 900,
} as const;

export type AppLocals = {
	providers: AppProviders;
	cache: Cache | undefined;
	ctx: CacheCtx;
};

/** `reaches` is the oldest UTC day the activity covers. */
export type Activity = Loaded<FeedItem[]> & { reaches: string };

export type History = Loaded<Pick<HistoryWindow, "commits" | "others">> & Pick<HistoryWindow, "reaches">;

export type PostSeries = {
	name: string;
	/** The project's URL name. It may not be public: look it up before linking. */
	project: string;
	/** Which part the post is, counting from 1. */
	number: number;
	/** The public parts in reading order. */
	parts: { number: number; post: Post }[];
};

type Source<T> = Pick<CachedFetchOpts<T>, "name" | "ttlSeconds" | "fetcher" | "replaces">;

export async function get_cached<T>(locals: AppLocals, source: Source<T>): Promise<Result<Fetched<T>, ProviderError>> {
	const result = locals.cache
		? await cached_fetch({ cache: locals.cache, ctx: locals.ctx, ...source })
		: await source.fetcher().then((r) => (r.ok ? ok(fetched_now(r.value)) : r));
	if (!result.ok) console.error(`${source.name}: load failed`, result.error.message);
	return result;
}

async function load_list<T>(locals: AppLocals, source: Source<T[]>): Promise<Result<Loaded<T[]>, ProviderError>> {
	const result = await get_cached(locals, source);
	return result.ok ? ok({ ...result.value, complete: true }) : result;
}

const newest_first = (posts: Post[]): Post[] =>
	posts.toSorted((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());

export async function load_projects(locals: AppLocals): Promise<Result<Loaded<Project[]>, ProviderError>> {
	return await load_list(locals, {
		name: "projects",
		ttlSeconds: TTL_SECONDS.projects,
		fetcher: () => locals.providers.devpad.listProjects(),
	});
}

type PostSource = { name: string; list: (providers: AppProviders) => Promise<Result<Post[], ProviderError>> };

const POST_SOURCES = new Map<BlogGroup, PostSource>([
	[BLOG_GROUP.DEVTO, { name: "blog:devto", list: (providers) => providers.devto.listMyArticles() }],
	[BLOG_GROUP.DEV, { name: "blog:devpad", list: (providers) => providers.devpad.listPosts() }],
]);

/** One source's posts, so a detail page can tell "no such post" from "its source is down". */
export async function load_post_group(
	locals: AppLocals,
	group: BlogGroup,
): Promise<Result<Loaded<Post[]>, ProviderError>> {
	const source = POST_SOURCES.get(group);
	if (!source) return ok({ ...fetched_now<Post[]>([]), complete: true });
	// Cached per source so one upstream's outage is never stored as a successful, partial list.
	return await load_list(locals, {
		name: source.name,
		ttlSeconds: TTL_SECONDS.blog,
		fetcher: () => source.list(locals.providers),
	});
}

export async function load_posts(locals: AppLocals): Promise<Result<Loaded<Post[]>, ProviderError>> {
	const results = await Promise.all([...POST_SOURCES.keys()].map((group) => load_post_group(locals, group)));
	const loaded = results.flatMap((result) => (result.ok ? [result.value] : []));
	const failed = results.find((result) => !result.ok);
	if (failed && loaded.length === 0) return failed;
	return ok({
		value: newest_first(loaded.flatMap((source) => source.value)),
		complete: !failed,
		fetched_at: Math.min(...loaded.map((source) => source.fetched_at)),
	});
}

// A refresh that lost a later page is a partial failure: keep the whole window we had.
const keeps_whole = (next: { complete: boolean }, stored: { complete: boolean }): boolean =>
	next.complete || !stored.complete;

export async function load_history(locals: AppLocals): Promise<Result<History, ProviderError>> {
	const result = await get_cached<HistoryWindow>(locals, {
		name: "history",
		ttlSeconds: TTL_SECONDS.history,
		fetcher: () => locals.providers.mediaTimeline.history(),
		replaces: keeps_whole,
	});
	if (!result.ok) return result;
	const { value, fetched_at } = result.value;
	const { commits, others, complete, reaches } = value;
	return ok({ value: { commits, others }, complete, reaches, fetched_at });
}

export async function load_activity(locals: AppLocals, now_ms: number): Promise<Result<Activity, ProviderError>> {
	const result = await get_cached<ActivityWindow>(locals, {
		name: "timeline",
		ttlSeconds: TTL_SECONDS.timeline,
		fetcher: () => locals.providers.mediaTimeline.fetch({ since: timeline_since(now_ms) }),
		replaces: keeps_whole,
	});
	if (!result.ok) return result;
	const { value, fetched_at } = result.value;
	return ok({ value: value.items, complete: value.complete, reaches: value.reaches, fetched_at });
}

/** `ok(undefined)` means absent; `err` means the list that would hold the item couldn't load. */
export function find_public<T>(
	loaded: Result<Loaded<T[]>, ProviderError>,
	match: (item: T) => boolean,
): Result<T | undefined, ProviderError> {
	if (!loaded.ok) return loaded;
	const found = loaded.value.value.find(match);
	if (found === undefined && !loaded.value.complete) {
		return err({ code: "partial_list", message: "not found in a partially loaded list" });
	}
	return ok(found);
}

export function posts_for_project(posts: Post[], project: Pick<Project, "id" | "project_id">): Post[] {
	const slugs = new Set(SERIES.filter((series) => series.project === project.project_id).flatMap((s) => s.slugs));
	const authored = (post: Post) =>
		post.group === BLOG_GROUP.DEV && (slugs.has(post.slug) || RELATED[post.slug] === project.project_id);
	return newest_first(posts.filter((post) => post.project_ids.includes(project.id) || authored(post)));
}

/** The public projects a post belongs to: the inverse of `posts_for_project`. */
export function project_for_post(projects: Project[], post: Post): Project[] {
	return projects.filter((project) => posts_for_project([post], project).length > 0);
}

export function series_for_post(posts: Post[], post: Post): PostSeries | undefined {
	if (post.group !== BLOG_GROUP.DEV) return undefined;
	const series = SERIES.find((s) => s.slugs.includes(post.slug));
	if (!series) return undefined;
	const parts = series.slugs.flatMap((slug, index) => {
		const part = posts.find((p) => p.group === BLOG_GROUP.DEV && p.slug === slug);
		return part ? [{ number: index + 1, post: part }] : [];
	});
	return { name: series.name, project: series.project, number: series.slugs.indexOf(post.slug) + 1, parts };
}

/** Rendered markdown, cached as a string. */
export async function cached_html(
	locals: AppLocals,
	kind: "blog-html" | "project-html",
	id: string,
	render: () => Promise<string>,
): Promise<string> {
	const result = await get_cached<string>(locals, {
		name: `${kind}:${id}`,
		ttlSeconds: TTL_SECONDS[kind],
		fetcher: async () => ok(await render()),
	});
	return result.ok ? result.value.value : await render();
}

/** "devpad #7 - Title" is "Title" wherever the series is already named. */
export const series_title = (title: string): string => title.replace(/^.*?#\d+\s*[-–—:·]\s*/, "");
