import type { APIRoute } from "astro";
import { og_response, project_layout, project_fallback_layout } from "../../../lib/og-image";
import { find_public, load_projects } from "../../../utils";

export const prerender = false;

export const GET: APIRoute = async ({ params, locals }) => {
	const project_id = params.project_id;
	if (!project_id) return new Response("Not found", { status: 404 });
	const found = find_public(await load_projects(locals), (p) => p.project_id === project_id);
	const project = found.ok ? found.value : undefined;
	const element = project ? project_layout(project) : project_fallback_layout();
	return await og_response(element, project ? 3600 : 60);
};
