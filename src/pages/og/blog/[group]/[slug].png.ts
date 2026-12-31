import type { APIRoute } from "astro";
import type { BlogGroup } from "../../../../types";
import { find_public, load_post_group } from "../../../../utils";
import { item_response, no_card, post_card } from "../../../../lib/og-image";

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
	const group = params.group as BlogGroup;
	const slug = params.slug;
	if (!slug) return no_card(404);
	const found = find_public(await load_post_group(locals, group), (p) => p.slug === slug);
	return await item_response(found, post_card);
};
