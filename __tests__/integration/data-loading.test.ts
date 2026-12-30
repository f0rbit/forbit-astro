import { describe, it, expect, beforeEach } from "bun:test";
import type { AppLocals } from "../../src/utils";
import { get_projects, get_blog_posts, fetch_timeline, get_project, get_blog_post } from "../../src/utils";
import { make_fake_cache, make_fake_ctx, make_fake_providers } from "../helpers";
import { HttpDevpadProvider } from "../../src/providers/devpad";
import type { Project, Post } from "../../src/types";
import { PROJECT_VISIBILITY, BLOG_GROUP } from "../../src/types";
import { ProfileTimelineResponseSchema } from "@devpad/api/schema/media";
import { PROFILE_TIMELINE_RAW, EXPECTED_FEED_ITEMS } from "../fixtures/profile-timeline";

function create_call_counter(): { count: number; increment(): void } {
	const counter = {
		count: 0,
		increment: () => {
			counter.count++;
		},
	};
	return counter;
}

/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- reflective test instrumentation (dynamically wraps a provider method to count calls); an in-memory-fake test helper, not production code */
// oxlint-disable-next-line typescript/no-explicit-any -- see above
function wrap_provider_with_counter(provider: any, method_name: string, counter: { count: number; increment(): void }) {
	const original = provider[method_name].bind(provider);
	// oxlint-disable-next-line typescript/no-explicit-any -- see above
	provider[method_name] = async function (...args: any[]) {
		counter.increment();
		return await original(...args);
	};
	return provider;
}
/* eslint-enable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */

/* eslint-disable @typescript-eslint/consistent-type-assertions -- fixture is intentionally a partial/loose shape (only the fields these tests read), not the full real `Project` type from @devpad/api */
function make_test_project(overrides?: Partial<Project>): Project {
	return {
		project_id: "test-project-1",
		title: "Test Project",
		description: "A test project",
		content: "Test content",
		visibility: PROJECT_VISIBILITY.PUBLIC,
		status: "LIVE",
		skills: [],
		...overrides,
	} as Project;
}
/* eslint-enable @typescript-eslint/consistent-type-assertions */

function make_test_post(overrides?: Partial<Post>): Post {
	const post: Post = {
		slug: "test-post",
		group: BLOG_GROUP.DEV,
		title: "Test Post",
		description: "A test post",
		published: true,
		published_at: new Date("2024-01-01").toISOString(),
		tag_list: [],
		content: "Test content",
		...overrides,
	};
	return post;
}

function serving_devpad(body_for: (url: URL) => unknown): HttpDevpadProvider {
	return new HttpDevpadProvider({
		base_url: "https://devpad.test.invalid",
		api_key: "test-api-key-long-enough",
		fetch_impl: async (input) => {
			const url = new URL(input instanceof Request ? input.url : input.toString());
			return new Response(JSON.stringify(body_for(url)), { status: 200 });
		},
	});
}

describe("Data Loading Integration", () => {
	let locals: AppLocals;
	let providers: ReturnType<typeof make_fake_providers>;

	beforeEach(() => {
		providers = make_fake_providers();
		const cache = make_fake_cache();
		const ctx = make_fake_ctx();
		locals = { providers, cache, ctx };
	});

	describe("get_projects", () => {
		it("returns all projects from the provider (in-memory does not filter by visibility)", async () => {
			const public_project = make_test_project({ visibility: PROJECT_VISIBILITY.PUBLIC });
			const private_project = make_test_project({
				project_id: "private-1",
				visibility: PROJECT_VISIBILITY.PRIVATE,
			});
			const hidden_project = make_test_project({
				project_id: "hidden-1",
				visibility: PROJECT_VISIBILITY.HIDDEN,
			});
			providers.devpad.projects = [public_project, private_project, hidden_project];

			const result = await get_projects(locals);

			// In-memory provider returns all projects; HTTP provider filters to PUBLIC only.
			// This test documents that in-memory provider behavior diverges from HTTP provider.
			expect(result).toHaveLength(3);
			expect(result.map((p) => p.project_id)).toEqual(["test-project-1", "private-1", "hidden-1"]);
		});

		it("returns [] when devpad provider returns err", async () => {
			const project = make_test_project();
			providers.devpad.projects = [project];
			providers.devpad.failures.add("listProjects");

			const result = await get_projects(locals);

			expect(result).toEqual([]);
		});

		it("caches the result — second call does not re-invoke the provider", async () => {
			const project = make_test_project();
			providers.devpad.projects = [project];

			const counter = create_call_counter();
			wrap_provider_with_counter(providers.devpad, "listProjects", counter);

			const result1 = await get_projects(locals);
			expect(counter.count).toBe(1);
			expect(result1).toHaveLength(1);

			// Second call should use cache
			const result2 = await get_projects(locals);
			expect(counter.count).toBe(1); // Still 1, not incremented
			expect(result2).toHaveLength(1);
		});
	});

	describe("get_blog_posts", () => {
		it("merges devto + devpad posts, sorted by published_at descending", async () => {
			const devto_posts = [
				make_test_post({
					group: BLOG_GROUP.DEVTO,
					slug: "devto-post-1",
					published_at: new Date("2024-01-15").toISOString(),
				}),
				make_test_post({
					group: BLOG_GROUP.DEVTO,
					slug: "devto-post-2",
					published_at: new Date("2024-01-10").toISOString(),
				}),
			];
			const devpad_posts = [
				make_test_post({
					slug: "devpad-post-1",
					published_at: new Date("2024-01-20").toISOString(),
				}),
			];
			providers.devto.articles = devto_posts;
			providers.devpad.posts = devpad_posts;

			const result = await get_blog_posts(locals);

			expect(result).toHaveLength(3);
			expect(result[0].published_at).toBe(new Date("2024-01-20").toISOString()); // Most recent first
			expect(result[1].published_at).toBe(new Date("2024-01-15").toISOString());
			expect(result[2].published_at).toBe(new Date("2024-01-10").toISOString());
		});

		it("returns devpad-only when devto fails", async () => {
			const devpad_post = make_test_post({ slug: "devpad-post-1" });
			providers.devpad.posts = [devpad_post];
			providers.devto.failures.add("listMyArticles");

			const result = await get_blog_posts(locals);

			expect(result).toHaveLength(1);
			expect(result[0].slug).toBe("devpad-post-1");
		});

		it("returns devto-only when devpad fails", async () => {
			const devto_post = make_test_post({
				group: BLOG_GROUP.DEVTO,
				slug: "devto-post-1",
			});
			providers.devto.articles = [devto_post];
			providers.devpad.failures.add("listPosts");

			const result = await get_blog_posts(locals);

			expect(result).toHaveLength(1);
			expect(result[0].slug).toBe("devto-post-1");
		});

		it("returns [] when both fail", async () => {
			providers.devto.failures.add("listMyArticles");
			providers.devpad.failures.add("listPosts");

			const result = await get_blog_posts(locals);

			expect(result).toEqual([]);
		});

		it("returns all devpad posts (in-memory does not filter archived unlike HTTP provider)", async () => {
			const normal_post1 = make_test_post({ slug: "normal-post-1" });
			const normal_post2 = make_test_post({ slug: "normal-post-2" });
			providers.devpad.posts = [normal_post1, normal_post2];

			const result = await get_blog_posts(locals);

			// In-memory provider returns all posts; HTTP provider filters out archived posts.
			// This test documents that in-memory provider behavior diverges from HTTP provider
			// which filters unpublished and archived posts (see HttpDevpadProvider.listPosts).
			expect(result).toHaveLength(2);
			expect(result.map((p) => p.slug)).toEqual(["normal-post-1", "normal-post-2"]);
		});
	});

	describe("fetch_timeline", () => {
		const NOW = Date.parse("2026-12-06T12:00:00Z");

		it("flattens the media timeline into feed items and asks for a year of history", async () => {
			providers.mediaTimeline.response = ProfileTimelineResponseSchema.parse(PROFILE_TIMELINE_RAW);

			const result = await fetch_timeline(locals, NOW);

			expect(result).toEqual(EXPECTED_FEED_ITEMS);
			expect(providers.mediaTimeline.calls).toEqual([{ since: "2025-12-06" }]);
		});

		it("returns [] when the media timeline fails", async () => {
			providers.mediaTimeline.failures.add("fetch");

			const result = await fetch_timeline(locals, NOW);

			expect(result).toEqual([]);
		});
	});

	describe("get_project", () => {
		it("returns the matching project from cached list when present", async () => {
			const project = make_test_project({
				project_id: "cached-project-1",
				visibility: PROJECT_VISIBILITY.PUBLIC,
			});
			providers.devpad.projects = [project];

			await get_projects(locals);
			providers.devpad.projects = [];

			const result = await get_project(locals, "cached-project-1");

			expect(result?.project_id).toBe("cached-project-1");
		});

		it("returns null for a project that exists upstream but is not PUBLIC", async () => {
			const projects = [
				make_test_project({ project_id: "shown" }),
				make_test_project({ project_id: "echo", visibility: PROJECT_VISIBILITY.PRIVATE }),
			];
			// Answers any path, so a by-name lookup would find the private project.
			const devpad = serving_devpad((url) => (url.pathname.endsWith("/projects/public") ? projects : projects[1]));
			const http_locals = { ...locals, providers: { ...providers, devpad } };

			expect((await get_project(http_locals, "shown"))?.project_id).toBe("shown");
			expect(await get_project(http_locals, "echo")).toBeNull();
		});

		it("returns null when the project list fails", async () => {
			providers.devpad.projects = [make_test_project({ project_id: "cached-project-1" })];
			providers.devpad.failures.add("listProjects");

			const result = await get_project(locals, "cached-project-1");

			expect(result).toBeNull();
		});
	});

	describe("get_blog_post", () => {
		it("resolves the same slug to the post in the requested group", async () => {
			providers.devto.articles = [make_test_post({ group: BLOG_GROUP.DEVTO, slug: "twin", title: "From dev.to" })];
			providers.devpad.posts = [make_test_post({ slug: "twin", title: "From devpad" })];

			expect((await get_blog_post(locals, BLOG_GROUP.DEVTO, "twin"))?.title).toBe("From dev.to");
			expect((await get_blog_post(locals, BLOG_GROUP.DEV, "twin"))?.title).toBe("From devpad");
		});

		it("does not return draft, scheduled or archived posts that exist upstream", async () => {
			const post = { title: "T", content: "c", archived: false, publish_at: "2000-01-01T00:00:00.000Z" };
			const hidden = [
				{ ...post, slug: "draft", publish_at: null },
				{ ...post, slug: "scheduled", publish_at: "2999-01-01T00:00:00.000Z" },
				{ ...post, slug: "archived", archived: true },
			];
			const posts = [{ ...post, slug: "live" }, ...hidden];
			// Answers any path, so a by-slug lookup would find the hidden post.
			const devpad = serving_devpad((url) =>
				url.pathname.endsWith("/blog/posts") ? { posts } : posts.find((p) => url.pathname.endsWith(`/${p.slug}`)),
			);
			const http_locals = { ...locals, providers: { ...providers, devpad } };

			expect((await get_blog_post(http_locals, BLOG_GROUP.DEV, "live"))?.slug).toBe("live");
			const found = await Promise.all(hidden.map((p) => get_blog_post(http_locals, BLOG_GROUP.DEV, p.slug)));
			expect(found).toEqual([null, null, null]);
		});

		it("still opens devpad posts when dev.to fails", async () => {
			providers.devpad.posts = [make_test_post({ slug: "dev-article" })];
			providers.devto.failures.add("listMyArticles");

			const result = await get_blog_post(locals, BLOG_GROUP.DEV, "dev-article");

			expect(result?.slug).toBe("dev-article");
		});

		it("still opens dev.to posts when devpad fails", async () => {
			providers.devto.articles = [make_test_post({ group: BLOG_GROUP.DEVTO, slug: "devto-article" })];
			providers.devpad.failures.add("listPosts");

			const result = await get_blog_post(locals, BLOG_GROUP.DEVTO, "devto-article");

			expect(result?.slug).toBe("devto-article");
		});

		it("returns null on invalid group", async () => {
			const result = await get_blog_post(locals, "invalid-group", "slug");

			expect(result).toBeNull();
		});
	});
});
