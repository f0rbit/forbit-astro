import { describe, it, expect, beforeEach } from "bun:test";
import {
	find_public,
	load_activity,
	load_history,
	load_post_group,
	load_posts,
	load_projects,
	posts_for_project,
	project_for_post,
	series_for_post,
	type AppLocals,
} from "../../src/utils";
import { make_fake_cache, make_fake_ctx, make_fake_providers, use_fake_clock } from "../helpers";
import { HttpDevpadProvider } from "../../src/providers/devpad";
import type { Result, ProviderError } from "../../src/providers/types";
import type { Project, Post } from "../../src/types";
import { PROJECT_VISIBILITY, BLOG_GROUP } from "../../src/types";
import { ProfileTimelineResponseSchema } from "@devpad/api/schema/media";
import { PROFILE_TIMELINE_RAW, EXPECTED_FEED_ITEMS } from "../fixtures/profile-timeline";

/* eslint-disable @typescript-eslint/consistent-type-assertions -- fixture is intentionally a partial/loose shape (only the fields these tests read), not the full real `Project` type from @devpad/api */
function make_test_project(overrides?: Partial<Project>): Project {
	return {
		id: "project_uuid-1",
		project_id: "test-project-1",
		name: "Test Project",
		description: "A test project",
		visibility: PROJECT_VISIBILITY.PUBLIC,
		...overrides,
	} as Project;
}
/* eslint-enable @typescript-eslint/consistent-type-assertions */

function make_test_post(overrides?: Partial<Post>): Post {
	return {
		slug: "test-post",
		group: BLOG_GROUP.DEV,
		title: "Test Post",
		description: "A test post",
		published: true,
		published_at: "2024-01-01T00:00:00.000Z",
		tag_list: [],
		content: "Test content",
		project_ids: [],
		...overrides,
	};
}

const devto_post = (slug: string, day = "01") =>
	make_test_post({ slug, group: BLOG_GROUP.DEVTO, published_at: `2024-01-${day}T00:00:00.000Z` });

const devpad_post = (slug: string, day = "01", project_ids: string[] = []) =>
	make_test_post({ slug, published_at: `2024-01-${day}T00:00:00.000Z`, project_ids });

const slugs = (posts: Post[]) => posts.map((post) => post.slug);

const value_of = <T>(result: Result<T, ProviderError>): T =>
	result.ok ? result.value : expect.unreachable(`expected ok, got ${result.error.code}`);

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
	const { now, advance } = use_fake_clock();
	const PAST_STALE = 24 * 3600 * 1000 - 1;
	let locals: AppLocals;
	let providers: ReturnType<typeof make_fake_providers>;

	beforeEach(() => {
		providers = make_fake_providers();
		locals = { providers, cache: make_fake_cache(), ctx: make_fake_ctx() };
	});

	describe("load_projects", () => {
		it("returns the projects with the time they were read, and serves them from cache", async () => {
			providers.devpad.projects = [make_test_project()];
			const fetched_at = now();

			const first = await load_projects(locals);
			providers.devpad.projects = [];
			advance(60 * 1000);
			const second = await load_projects(locals);

			expect(value_of(first)).toEqual({ value: [make_test_project()], complete: true, fetched_at });
			expect(second).toEqual(first);
		});

		it("is ok and empty when there are none", async () => {
			expect(value_of(await load_projects(locals)).value).toEqual([]);
		});

		it("is err when devpad fails", async () => {
			providers.devpad.failures.add("listProjects");

			expect((await load_projects(locals)).ok).toBe(false);
		});

		it("serves the stored copy and its time when a later refresh fails", async () => {
			providers.devpad.projects = [make_test_project()];
			const fetched_at = now();
			value_of(await load_projects(locals));
			providers.devpad.failures.add("listProjects");

			advance(PAST_STALE);
			const stale = value_of(await load_projects(locals));

			expect(stale.fetched_at).toBe(fetched_at);
			expect(stale.value).toHaveLength(1);
		});

		it("works without a cache", async () => {
			const loaded = await load_projects({ ...locals, cache: undefined });

			expect(value_of(loaded)).toEqual({ value: [], complete: true, fetched_at: now() });
		});
	});

	describe("load_posts", () => {
		it("merges both sources, newest first", async () => {
			providers.devto.articles = [devto_post("b", "15"), devto_post("c", "10")];
			providers.devpad.posts = [devpad_post("a", "20")];

			const loaded = value_of(await load_posts(locals));

			expect(slugs(loaded.value)).toEqual(["a", "b", "c"]);
			expect(loaded.complete).toBe(true);
		});

		it("is ok and empty when neither source has posts", async () => {
			expect(value_of(await load_posts(locals))).toMatchObject({ value: [], complete: true });
		});

		it("is err when both sources fail", async () => {
			providers.devto.failures.add("listMyArticles");
			providers.devpad.failures.add("listPosts");

			expect((await load_posts(locals)).ok).toBe(false);
		});

		it.each([
			["devto", "from-devpad"],
			["devpad", "from-devto"],
		])("is partial, not failed, when only %s is down", async (down, left) => {
			providers.devto.articles = [devto_post("from-devto")];
			providers.devpad.posts = [devpad_post("from-devpad")];
			if (down === "devto") providers.devto.failures.add("listMyArticles");
			else providers.devpad.failures.add("listPosts");

			const loaded = value_of(await load_posts(locals));

			expect(slugs(loaded.value)).toEqual([left]);
			expect(loaded.complete).toBe(false);
		});

		it("stays complete on stored copies after failure, dated by the oldest one", async () => {
			providers.devto.articles = [devto_post("from-devto")];
			value_of(await load_post_group(locals, BLOG_GROUP.DEVTO));
			const devto_read = now();
			advance(60 * 1000);
			providers.devpad.posts = [devpad_post("from-devpad")];
			value_of(await load_post_group(locals, BLOG_GROUP.DEV));
			providers.devto.failures.add("listMyArticles");
			providers.devpad.failures.add("listPosts");

			advance(PAST_STALE - 60 * 1000);
			const loaded = value_of(await load_posts(locals));

			expect(loaded.value).toHaveLength(2);
			expect(loaded).toMatchObject({ complete: true, fetched_at: devto_read });
		});
	});

	describe("load_activity", () => {
		const NOW = Date.parse("2026-12-06T12:00:00Z");
		const with_fixture = () => {
			providers.mediaTimeline.response = ProfileTimelineResponseSchema.parse(PROFILE_TIMELINE_RAW);
		};

		it("returns the feed items, asking for a year of history", async () => {
			with_fixture();

			const loaded = value_of(await load_activity(locals, NOW));

			expect(loaded).toEqual({
				value: EXPECTED_FEED_ITEMS,
				complete: true,
				reaches: "2025-12-06",
				fetched_at: now(),
			});
			expect(providers.mediaTimeline.calls).toEqual([{ since: "2025-12-06" }]);
		});

		it("is ok and empty when there is no activity", async () => {
			expect(value_of(await load_activity(locals, NOW)).value).toEqual([]);
		});

		it("is err when the media timeline fails", async () => {
			providers.mediaTimeline.failures.add("fetch");

			expect((await load_activity(locals, NOW)).ok).toBe(false);
		});

		it("says how far a partial window reaches", async () => {
			with_fixture();
			providers.mediaTimeline.response.meta = {
				...providers.mediaTimeline.response.meta,
				has_more: true,
				next_before: "2026-06-01",
			};

			const loaded = value_of(await load_activity(locals, NOW));

			expect(loaded).toMatchObject({ complete: false, reaches: "2026-06-01" });
		});

		it("serves the stored window when a refresh fails", async () => {
			with_fixture();
			value_of(await load_activity(locals, NOW));
			const fetched_at = now();
			providers.mediaTimeline.failures.add("fetch");

			advance(PAST_STALE);
			const loaded = value_of(await load_activity(locals, NOW));

			expect(loaded).toMatchObject({ value: EXPECTED_FEED_ITEMS, fetched_at });
		});

		it("keeps the whole stored window when a refresh comes back partial", async () => {
			with_fixture();
			value_of(await load_activity(locals, NOW));
			providers.mediaTimeline.response = {
				meta: { ...providers.mediaTimeline.response.meta, has_more: true, next_before: "2026-06-01" },
				data: { groups: [] },
			};

			advance(PAST_STALE);
			const loaded = value_of(await load_activity(locals, NOW));

			expect(loaded).toMatchObject({ value: EXPECTED_FEED_ITEMS, complete: true });
		});
	});

	describe("load_history", () => {
		const with_fixture = () => {
			providers.mediaTimeline.response = ProfileTimelineResponseSchema.parse(PROFILE_TIMELINE_RAW);
		};

		it("is cached apart from the year's activity, and keeps its copy when a refresh fails", async () => {
			with_fixture();
			const history = value_of(await load_history(locals));
			const fetched_at = now();
			providers.mediaTimeline.response = { ...providers.mediaTimeline.response, data: { groups: [] } };

			// The one extra row is the closed PR's commit.
			const feed = EXPECTED_FEED_ITEMS.map((item) => item.sha);
			const shas = history.value.commits.map((commit) => commit.sha);
			expect(shas.filter((sha) => sha !== "aaa4".repeat(10))).toEqual(feed);
			expect(shas).toHaveLength(feed.length + 1);
			expect(value_of(await load_activity(locals, Date.parse("2026-12-06"))).value).toEqual([]);

			providers.mediaTimeline.failures.add("history");
			advance(PAST_STALE);
			expect(value_of(await load_history(locals))).toMatchObject({ value: history.value, fetched_at });
		});

		it("is err when devpad fails with nothing stored", async () => {
			providers.mediaTimeline.failures.add("history");

			expect((await load_history(locals)).ok).toBe(false);
		});
	});

	describe("find_public", () => {
		const find_project = async (id: string) =>
			find_public(await load_projects(locals), (project) => project.project_id === id);

		it("separates found, absent and unavailable", async () => {
			providers.devpad.projects = [make_test_project({ project_id: "shown" })];

			expect(value_of(await find_project("shown"))?.project_id).toBe("shown");
			expect(value_of(await find_project("nope"))).toBeUndefined();

			providers.devpad.failures.add("listProjects");
			const cold = { ...locals, cache: make_fake_cache() };
			expect(find_public(await load_projects(cold), () => true).ok).toBe(false);
		});

		it("cannot call an item absent from a partial list", async () => {
			providers.devto.failures.add("listMyArticles");

			expect(find_public(await load_posts(locals), () => false).ok).toBe(false);
		});

		it("judges a post by its own source", async () => {
			providers.devpad.posts = [devpad_post("dev-article")];
			providers.devto.failures.add("listMyArticles");
			const find = async (group: string, slug: string) =>
				find_public(await load_post_group(locals, group), (post) => post.slug === slug);

			expect(value_of(await find(BLOG_GROUP.DEV, "dev-article"))?.slug).toBe("dev-article");
			expect(value_of(await find(BLOG_GROUP.DEV, "nope"))).toBeUndefined();
			expect((await find(BLOG_GROUP.DEVTO, "dev-article")).ok).toBe(false);
			expect(value_of(await find("constructor", "dev-article"))).toBeUndefined();
		});

		it("resolves the same slug to the post in the requested group", async () => {
			providers.devto.articles = [make_test_post({ group: BLOG_GROUP.DEVTO, slug: "twin", title: "From dev.to" })];
			providers.devpad.posts = [make_test_post({ slug: "twin", title: "From devpad" })];
			const title = async (group: string) =>
				value_of(find_public(await load_post_group(locals, group), (post) => post.slug === "twin"))?.title;

			expect(await title(BLOG_GROUP.DEVTO)).toBe("From dev.to");
			expect(await title(BLOG_GROUP.DEV)).toBe("From devpad");
		});

		it("never finds a project that exists upstream but is not PUBLIC", async () => {
			const projects = [
				make_test_project({ project_id: "shown" }),
				make_test_project({ project_id: "echo", visibility: PROJECT_VISIBILITY.PRIVATE }),
			];
			// Answers any path, so a by-name lookup would find the private project.
			const devpad = serving_devpad((url) => (url.pathname.endsWith("/projects/public") ? projects : projects[1]));
			const loaded = await load_projects({ ...locals, providers: { ...providers, devpad } });

			expect(value_of(find_public(loaded, (p) => p.project_id === "shown"))?.project_id).toBe("shown");
			expect(value_of(find_public(loaded, (p) => p.project_id === "echo"))).toBeUndefined();
		});

		it("never finds draft, scheduled or archived posts that exist upstream", async () => {
			const post = { title: "T", content: "c", archived: false, publish_at: "2000-01-01T00:00:00.000Z" };
			const posts = [
				{ ...post, slug: "live" },
				{ ...post, slug: "draft", publish_at: null },
				{ ...post, slug: "scheduled", publish_at: "2999-01-01T00:00:00.000Z" },
				{ ...post, slug: "archived", archived: true },
			];
			// Answers any path, so a by-slug lookup would find the hidden post.
			const devpad = serving_devpad((url) =>
				url.pathname.endsWith("/blog/posts") ? { posts } : posts.find((p) => url.pathname.endsWith(`/${p.slug}`)),
			);
			const loaded = await load_post_group({ ...locals, providers: { ...providers, devpad } }, BLOG_GROUP.DEV);

			expect(slugs(value_of(loaded).value)).toEqual(["live"]);
		});
	});

	describe("projects and series", () => {
		const PARTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `devpad-redesign-${n.toString()}`);
		const parts = PARTS.map((slug, index) => devpad_post(slug, `1${index.toString()}`));
		const rescoping = devpad_post("rescoping-devpad", "05");
		const devpad = make_test_project({ id: "project_devpad", project_id: "devpad" });
		const all = [...parts.toReversed(), rescoping];

		it("lists all eight parts in order with project_ids empty, and never the related post", () => {
			const series = series_for_post(all, parts[2]);

			expect(series).toMatchObject({ name: "devpad", project: "devpad", number: 3 });
			expect(series?.parts.map((part) => part.post.slug)).toEqual(PARTS);
			expect(series?.parts.map((part) => part.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		});

		it("keeps true part numbers when a part is not public", () => {
			const series = series_for_post(
				all.filter((post) => post.slug !== PARTS[0]),
				parts[1],
			);

			expect(series?.parts.map((part) => part.number)).toEqual([2, 3, 4, 5, 6, 7, 8]);
		});

		it("has no series for a related post or a dev.to post with a part's slug", () => {
			expect(series_for_post(all, rescoping)).toBeUndefined();
			expect(series_for_post(all, devto_post(PARTS[0]))).toBeUndefined();
		});

		it("unions ids, series and related posts, without duplicates, newest first", () => {
			const linked = devpad_post("linked", "30", [devpad.id]);
			const both = { ...parts[7], project_ids: [devpad.id] };
			const other = devpad_post("other", "25", ["project_other"]);
			const posts = [rescoping, ...parts.slice(0, 7), both, linked, other, devto_post("rescoping-devpad")];

			expect(slugs(posts_for_project(posts, devpad))).toEqual(["linked", ...PARTS.toReversed(), "rescoping-devpad"]);
		});

		it("maps a post back to exactly the projects that list it", () => {
			const tracker = make_test_project({ id: "project_tracker", project_id: "todo-tracker" });
			const projects = [devpad, tracker];
			const posts = [
				...parts,
				rescoping,
				devpad_post("todo-tracker-javascript", "11"),
				devpad_post("both", "12", [devpad.id, tracker.id]),
				devpad_post("unlisted", "13", ["project_private"]),
				devto_post("rescoping-devpad"),
			];

			const forward = posts.flatMap((post) =>
				project_for_post(projects, post).map((project) => `${project.project_id}:${post.group}:${post.slug}`),
			);
			const backward = projects.flatMap((project) =>
				posts_for_project(posts, project).map((post) => `${project.project_id}:${post.group}:${post.slug}`),
			);

			expect(forward.toSorted()).toEqual(backward.toSorted());
			expect(project_for_post(projects, rescoping)).toEqual([devpad]);
			expect(project_for_post(projects, posts.at(-3) ?? rescoping)).toEqual(projects);
			expect(project_for_post(projects, posts.at(-2) ?? rescoping)).toEqual([]);
			expect(project_for_post([tracker], rescoping)).toEqual([]);
		});

		it("puts both todo-tracker posts under todo-tracker", () => {
			const posts = [devpad_post("todo-tracker-javascript", "11"), devpad_post("todo-tracker-typescript", "12")];
			const tracker = make_test_project({ id: "project_tracker", project_id: "todo-tracker" });

			expect(slugs(posts_for_project(posts, tracker))).toEqual(["todo-tracker-typescript", "todo-tracker-javascript"]);
		});
	});
});
