import { describe, it, expect, beforeEach } from "bun:test";
import type { APIContext, APIRoute } from "astro";
import {
	default_card,
	item_response,
	og_card,
	og_response,
	post_card,
	project_card,
	type Card,
	type OgElement,
} from "../../src/lib/og-image";
import { find_public, load_post_group, load_projects, type AppLocals } from "../../src/utils";
import { make_fake_cache, make_fake_ctx, make_fake_providers } from "../helpers";
import type { Project, Post } from "../../src/types";
import { PROJECT_VISIBILITY, BLOG_GROUP } from "../../src/types";
import { GET as project_get } from "../../src/pages/og/project/[project_id].png";
import { GET as blog_get } from "../../src/pages/og/blog/[group]/[slug].png";

/* eslint-disable @typescript-eslint/consistent-type-assertions -- fixture is intentionally a partial/loose shape (only the fields these tests read), not the full real `Project` type from @devpad/api */
function make_test_project(overrides?: Partial<Project>): Project {
	return {
		project_id: "gm-server",
		name: "GM Server",
		description: "A multiplayer server framework for GameMaker.",
		visibility: PROJECT_VISIBILITY.PUBLIC,
		status: "LIVE",
		skills: [],
		...overrides,
	} as Project;
}
/* eslint-enable @typescript-eslint/consistent-type-assertions */

function make_test_post(overrides?: Partial<Post>): Post {
	return {
		slug: "hello-world",
		group: BLOG_GROUP.DEV,
		title: "Hello World",
		description: "A first post.",
		published: true,
		published_at: "2026-12-27T10:00:00.000Z",
		tag_list: ["typescript", "astro"],
		content: "",
		project_ids: [],
		...overrides,
	};
}

const nodes = (element: OgElement): OgElement[] => {
	const children = element.props.children;
	return [element, ...(Array.isArray(children) ? children.flatMap(nodes) : [])];
};

const texts = (card: Card): string[] =>
	nodes(og_card(card)).flatMap((node) => (typeof node.props.children === "string" ? [node.props.children] : []));

const style_of = (card: Card, text: string) => nodes(og_card(card)).find((n) => n.props.children === text)?.props.style;

const expect_no_card = (response: Response, status: number): void => {
	expect(response.status).toBe(status);
	expect(response.headers.get("Cache-Control")).toBe("no-store");
	expect(response.headers.get("Content-Type")).not.toBe("image/png");
};

// The rasterizer needs the Workers runtime, so the 200 path takes a stand-in renderer. Smoke covers the PNG.
const render = async (card: Card, max_age: number) => Response.json({ card, max_age });

describe("share card", () => {
	it("shows the wordmark, its mark and the intro on the default card", () => {
		expect(texts(default_card)).toEqual(["forbit", "forbit.dev", default_card.title, default_card.description ?? ""]);
		expect(nodes(og_card(default_card)).some((node) => node.type === "img")).toBe(true);
	});

	it("labels a post with its date, and leaves out tags", () => {
		const shown = texts(post_card(make_test_post()));
		expect(shown).toContain("writing · 27 Dec 2026");
		expect(shown).toContain("Hello World");
		expect(shown).toContain("A first post.");
		expect(shown).not.toContain("typescript");
	});

	it("labels a project, without its status", () => {
		const shown = texts(project_card(make_test_project()));
		expect(shown).toContain("project");
		expect(shown).toContain("GM Server");
		expect(shown).not.toContain("LIVE");
	});

	it("leaves out a missing description", () => {
		expect(texts(project_card(make_test_project({ description: null })))).toEqual([
			"forbit",
			"forbit.dev",
			"project",
			"GM Server",
		]);
	});

	it("keeps markup as literal text", () => {
		const title = `<img src="x"> & "quotes"`;
		const description = "<div>not a box</div>";
		const card = { title, description };

		expect(texts(card)).toContain(title);
		expect(texts(card)).toContain(description);
		expect(nodes(og_card(card)).length).toBe(nodes(og_card({ title: "a", description: "b" })).length);
	});

	it("steps the title size down by length and clamps the text", () => {
		const sizes = [10, 40, 70, 300].map((length) => {
			const title = "a".repeat(length);
			return style_of({ title }, title)?.fontSize;
		});
		expect(sizes).toEqual([96, 80, 64, 52]);

		const long = "word ".repeat(100);
		const card = { title: long, description: `${long}.` };
		expect(style_of(card, long)).toMatchObject({ lineClamp: 3, wordBreak: "break-word" });
		expect(style_of(card, `${long}.`)).toMatchObject({ lineClamp: 2 });
	});
});

describe("share card fonts", () => {
	// Failures only: a successful load would reach the rasterizer.
	it("answers an uncached 503 and asks again when the fonts don't load", async () => {
		const real_fetch = globalThis.fetch;
		let calls = 0;
		const answer = (reply: () => Promise<Response>) => {
			globalThis.fetch = Object.assign(
				async () => {
					calls++;
					return await reply();
				},
				{ preconnect: real_fetch.preconnect },
			);
		};

		answer(async () => new Response("missing", { status: 404 }));
		expect_no_card(await og_response(default_card), 503);
		answer(async () => Promise.reject(new Error("offline")));
		expect_no_card(await og_response(default_card), 503);
		globalThis.fetch = real_fetch;

		expect(calls).toBe(4);
	});
});

describe("share card endpoints", () => {
	let providers: ReturnType<typeof make_fake_providers>;
	let locals: AppLocals;

	beforeEach(() => {
		providers = make_fake_providers();
		locals = { providers, cache: make_fake_cache(), ctx: make_fake_ctx() };
	});

	const get = async (route: APIRoute, params: Record<string, string>): Promise<Response> =>
		await route({ params, locals } as unknown as APIContext);

	// What the lists leave out (private, draft, archived) is the provider's job, covered in data-loading.test.ts.
	it("404s a project that is not in the public list", async () => {
		providers.devpad.projects = [make_test_project()];
		expect_no_card(await get(project_get, { project_id: "nope" }), 404);
	});

	it("404s an unknown post, an unknown group and a missing parameter", async () => {
		providers.devpad.posts = [make_test_post()];
		expect_no_card(await get(blog_get, { group: BLOG_GROUP.DEV, slug: "nope" }), 404);
		expect_no_card(await get(blog_get, { group: "nope", slug: "hello-world" }), 404);
		expect_no_card(await get(blog_get, { group: BLOG_GROUP.DEV }), 404);
		expect_no_card(await get(project_get, {}), 404);
	});

	it("503s when the project list fails to load", async () => {
		providers.devpad.failures.add("listProjects");
		expect_no_card(await get(project_get, { project_id: "gm-server" }), 503);
	});

	it("503s when the post list fails to load", async () => {
		providers.devpad.failures.add("listPosts");
		expect_no_card(await get(blog_get, { group: BLOG_GROUP.DEV, slug: "hello-world" }), 503);
	});

	it("renders a public project for an hour", async () => {
		providers.devpad.projects = [make_test_project()];
		const found = find_public(await load_projects(locals), (p) => p.project_id === "gm-server");
		const response = await item_response(found, project_card, render);

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ card: { kicker: "project", title: "GM Server" }, max_age: 3600 });
	});

	it("renders a published dev.to post", async () => {
		providers.devto.articles = [make_test_post({ group: BLOG_GROUP.DEVTO, title: "Cross-Posted" })];
		const found = find_public(await load_post_group(locals, BLOG_GROUP.DEVTO), (p) => p.slug === "hello-world");
		const response = await item_response(found, post_card, render);

		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({ card: { title: "Cross-Posted" } });
	});
});
