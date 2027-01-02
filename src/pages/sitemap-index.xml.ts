import type { APIRoute } from "astro";
import { sitemap_response } from "../lib/feeds";

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => await sitemap_response(locals);
