import type { APIRoute } from "astro";
import type { BlogGroup } from "../../../../types";
import { find_public, load_post_group } from "../../../../utils";
import { og_response, blog_layout, blog_fallback_layout } from "../../../../lib/og-image";

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
	const group = params.group as BlogGroup;
	const slug = params.slug;
	if (!slug) return new Response("Not found", { status: 404 });
	const found = find_public(await load_post_group(locals, group), (p) => p.slug === slug);
	const post = found.ok ? found.value : undefined;
	const element = post ? blog_layout(post) : blog_fallback_layout();
	return await og_response(element, post ? 3600 : 60);
};
