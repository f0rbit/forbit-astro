import { defineConfig, envField } from "astro/config";
import solid from "@astrojs/solid-js";
import cloudflare from "@astrojs/cloudflare";
import sitemap from "@astrojs/sitemap";
import icon from "astro-icon";
import { get_build_blog_posts, get_build_projects } from "./src/lib/build-data";

const blog_posts = await get_build_blog_posts();
const projects = await get_build_projects();

const site = "https://forbit.dev";

const blog_urls = blog_posts.map((post) => `${site}/blog/${post.group}/${post.slug}`);
const project_urls = projects.map((project) => `${site}/projects/${project.project_id}`);

const BUILD_SHA = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "dev";
// Cache keys only. A publish hook rebuilds the same commit, so the SHA alone would not flush.
const BUILD_ID = `${BUILD_SHA}-${Date.now().toString()}`;

// https://astro.build/config
export default defineConfig({
	integrations: [
		solid(),
		icon(),
		sitemap({
			customPages: [...blog_urls, ...project_urls],
		}),
	],
	output: "server",
	adapter: cloudflare({
		platformProxy: {
			enabled: true,
		},
	}),
	vite: {
		define: {
			"import.meta.env.BUILD_SHA": JSON.stringify(BUILD_SHA),
			"import.meta.env.BUILD_ID": JSON.stringify(BUILD_ID),
		},
	},
	site,
	image: {
		// Hobby-card background photos on /about are hosted on third-party
		// services (stock photo host, a squarespace CDN, a reddit media host,
		// a council site) — we don't own or control these assets, so we
		// vendor-avoid and instead let astro:assets optimize them at their
		// remote URL via <Image>, rather than downloading third-party files
		// into src/assets.
		domains: ["images.pexels.com", "images.squarespace-cdn.com", "preview.redd.it", "www.westtorrens.sa.gov.au"],
	},
	experimental: {
		env: {
			schema: {
				DEVPAD_API_KEY: envField.string({
					context: "server",
					access: "secret",
				}),
				DEVTO_KEY: envField.string({
					context: "server",
					access: "secret",
				}),
				DEVPAD_URL: envField.string({
					context: "server",
					access: "secret",
					default: "https://devpad.tools/api/v1",
				}),
				// devpad media profile whose timeline feeds /timeline, the home feed and project pages.
				DEVPAD_MEDIA_PROFILE: envField.string({
					context: "server",
					access: "secret",
					default: "public-timeline",
				}),
				// Pulse analytics config — pk_* ingest keys are write-only and public-safe by
				// design. Defaults mirror wrangler.jsonc vars so local `astro dev` works as-is.
				PUBLIC_PULSE_INGEST_URL: envField.string({
					context: "server",
					access: "secret",
					default: "https://pulse.devpad.tools",
				}),
				PUBLIC_PULSE_PROJECT_ID: envField.string({
					context: "server",
					access: "secret",
					default: "project_9a4e5f36-6555-4a75-9dac-413686f4e35b",
				}),
				PUBLIC_PULSE_INGEST_KEY: envField.string({
					context: "server",
					access: "secret",
					default: "pk_project9_1ea7bfc70ccc38ddfc6da2bf",
				}),
			},
		},
	},
});
