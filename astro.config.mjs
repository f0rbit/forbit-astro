import { defineConfig, envField } from "astro/config";
import solid from "@astrojs/solid-js";
import cloudflare from "@astrojs/cloudflare";

const BUILD_SHA = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA ?? "dev";
// Cache keys only. A publish hook rebuilds the same commit, so the SHA alone would not flush.
const BUILD_ID = `${BUILD_SHA}-${Date.now().toString()}`;

// https://astro.build/config
export default defineConfig({
	integrations: [solid()],
	output: "server",
	adapter: cloudflare({ imageService: "passthrough" }),
	session: false,
	compressHTML: true,
	vite: {
		define: {
			"import.meta.env.BUILD_SHA": JSON.stringify(BUILD_SHA),
			"import.meta.env.BUILD_ID": JSON.stringify(BUILD_ID),
		},
	},
	site: "https://forbit.dev",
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
			// design. The key has no default: it comes only from wrangler.jsonc vars, and
			// without it nothing is measured.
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
				optional: true,
			}),
		},
	},
});
