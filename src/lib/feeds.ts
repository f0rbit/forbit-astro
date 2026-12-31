import type { Post, Project } from "../types";
import { get_blog_post_html, load_posts, load_projects, type AppLocals } from "../utils";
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

export async function rss_response(locals: AppLocals): Promise<Response> {
	const posts = await load_posts(locals);
	if (!posts.ok || !posts.value.complete) return unavailable();
	const items = await Promise.all(
		posts.value.value.map(async (post) => {
			const html = await get_blog_post_html(locals, post.group, post.slug, () => render_markdown(post.content));
			const url = post_url(post);
			const { title, published_at, description } = post;
			return { title, url, published_at, description, html: absolute_links(html, url) };
		}),
	);
	const channel = {
		title: "forbit.dev · writing",
		link: `${SITE}/blog`,
		description: "Tom Materne on software, games & the web.",
		self: `${SITE}/rss.xml`,
	};
	return xml_response(rss_xml(channel, items), "application/rss+xml", 1800);
}

export async function sitemap_response(locals: AppLocals): Promise<Response> {
	const [posts, projects] = await Promise.all([load_posts(locals), load_projects(locals)]);
	if (!posts.ok || !posts.value.complete || !projects.ok) return unavailable();
	const urls = [...STATIC_PAGES, ...posts.value.value.map(post_url), ...projects.value.value.map(project_url)];
	return xml_response(sitemap_xml(urls), "application/xml", 3600);
}
