import { ok, err } from "@devpad/api";
import type { ProviderError, Result } from "../providers/types";
import type { Post, Project } from "../types";
import { get_cached, load_posts, load_projects, TTL_SECONDS, type AppLocals } from "../utils";
import { cache_control } from "./http";
import { render_markdown } from "./markdown";
import { absolute_links, rss_xml, sitemap_xml } from "./xml";

const SITE = "https://forbit.dev";
const STATIC_PAGES = [SITE, `${SITE}/about`, `${SITE}/blog`, `${SITE}/projects`, `${SITE}/timeline`];

const post_url = (post: Post): string => `${SITE}/blog/${post.group}/${post.slug}`;
const project_url = (project: Project): string => `${SITE}/projects/${project.project_id}`;

const xml_response = (body: string, type: string, s_maxage: number): Response =>
	new Response(body, {
		headers: { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": cache_control(s_maxage) },
	});

// A feed with posts missing reads as posts deleted, so anything less than all of them is an outage.
const unavailable = (): Response =>
	new Response("temporarily unavailable", {
		status: 503,
		headers: { "Cache-Control": cache_control(0, { failed: true }), "Retry-After": "60" },
	});

async function build_rss(locals: AppLocals): Promise<Result<string, ProviderError>> {
	const posts = await load_posts(locals);
	if (!posts.ok) return posts;
	if (!posts.value.complete) return err({ code: "partial_list", message: "a post source failed" });
	// Not through the per-post HTML cache: two subrequests a post would exceed the Workers limit of 50.
	const items = await Promise.all(
		posts.value.value.map(async (post) => {
			const url = post_url(post);
			const { title, published_at, description } = post;
			const html = absolute_links(await render_markdown(post.content), url);
			return { title, url, published_at, description, html };
		}),
	);
	const channel = {
		title: "forbit · writing",
		link: `${SITE}/blog`,
		description: "forbit on software, games & the web.",
		self: `${SITE}/rss.xml`,
	};
	return ok(rss_xml(channel, items));
}

export async function rss_response(locals: AppLocals): Promise<Response> {
	const fetcher = () => build_rss(locals);
	const feed = await get_cached(locals, { name: "rss", ttlSeconds: TTL_SECONDS.blog, fetcher });
	return feed.ok ? xml_response(feed.value.value, "application/rss+xml", TTL_SECONDS.blog) : unavailable();
}

export async function sitemap_response(locals: AppLocals): Promise<Response> {
	const [posts, projects] = await Promise.all([load_posts(locals), load_projects(locals)]);
	if (!posts.ok || !posts.value.complete || !projects.ok) return unavailable();
	const urls = [...STATIC_PAGES, ...posts.value.value.map(post_url), ...projects.value.value.map(project_url)];
	return xml_response(sitemap_xml(urls), "application/xml", 3600);
}
