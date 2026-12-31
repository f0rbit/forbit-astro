import type { APIRoute } from "astro";
import { rss_response } from "../lib/feeds";

export const prerender = false;

export const GET: APIRoute = async ({ locals }) => await rss_response(locals);
