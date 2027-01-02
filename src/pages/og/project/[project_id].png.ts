import type { APIRoute } from "astro";
import { item_response, no_card, project_card } from "../../../lib/og-image";
import { find_public, load_projects } from "../../../utils";

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
	const project_id = params.project_id;
	if (!project_id) return no_card(404);
	const found = find_public(await load_projects(locals), (p) => p.project_id === project_id);
	return await item_response(found, project_card);
};
