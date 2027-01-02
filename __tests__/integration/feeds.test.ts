import { describe, it, expect, beforeEach } from "bun:test";
import type { APIContext } from "astro";
import { GET as rss } from "../../src/pages/rss.xml";
import { GET as sitemap } from "../../src/pages/sitemap-index.xml";
import { absolute_links, xml_escape } from "../../src/lib/xml";
import { cache_control } from "../../src/lib/http";
import { visible_now } from "../../src/lib/now";
import { now as authored_now } from "../../src/assets/now";
import { BLOG_GROUP, PROJECT_VISIBILITY, type Post, type Project } from "../../src/types";
import type { AppLocals } from "../../src/utils";
import { make_fake_cache, make_fake_ctx, make_fake_providers, use_fake_clock } from "../helpers";
import { parse_xml, type XmlNode } from "../xml";

const make_post = (overrides: Partial<Post> = {}): Post => ({
	slug: "hello",
	group: BLOG_GROUP.DEV,
	title: "Hello",
	description: "A summary.",
	published: true,
	published_at: "2026-09-05T10:00:00.000Z",
	tag_list: [],
	content: "Body text.",
	project_ids: [],
	...overrides,
});

// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- the feeds read only these two fields
const project = { project_id: "devpad", visibility: PROJECT_VISIBILITY.PUBLIC } as Project;

const children = (node: XmlNode | undefined, name: string) => node?.children.filter((c) => c.name === name) ?? [];
const child = (node: XmlNode | undefined, name: string) => children(node, name).at(0);
const text_of = (node: XmlNode | undefined, name: string) => child(node, name)?.text;

describe("feeds", () => {
	const { now, advance } = use_fake_clock();
	let providers: ReturnType<typeof make_fake_providers>;
	let locals: AppLocals;

	beforeEach(() => {
		providers = make_fake_providers();
		locals = { providers, cache: make_fake_cache(), ctx: make_fake_ctx() };
	});

	const get = async (route: typeof rss) => await route({ locals } as unknown as APIContext);
	const items = async () => children(child(parse_xml(await (await get(rss)).text()), "channel"), "item");

	describe("rss", () => {
		it("round-trips titles and summaries with markup characters, and strips illegal ones", async () => {
			const title = `Tom's <b> & "quotes" ]]> end`;
			providers.devpad.posts = [make_post({ title: `${title}\u0000\u0008\uFFFF`, description: title })];

			const [item] = await items();

			expect(text_of(item, "title")).toBe(title);
			expect(text_of(item, "description")).toBe(title);
		});

		it("lists every post newest first with a permanent canonical GUID and a date", async () => {
			providers.devpad.posts = [make_post({ slug: "older", published_at: "2024-01-01T00:00:00.000Z" })];
			providers.devto.articles = [make_post({ slug: "newer", group: BLOG_GROUP.DEVTO })];

			const [first, second] = await items();

			expect(text_of(first, "link")).toBe("https://forbit.dev/blog/devto/newer");
			expect(text_of(first, "guid")).toBe("https://forbit.dev/blog/devto/newer");
			expect(child(first, "guid")?.attributes).toEqual({ isPermaLink: "true" });
			expect(text_of(first, "pubDate")).toBe("Sat, 05 Sep 2026 10:00:00 GMT");
			expect(text_of(second, "link")).toBe("https://forbit.dev/blog/dev/older");
		});

		it("carries each full rendered post with absolute links and images", async () => {
			const content = '# One\n\n[about](/about) ![shot](../../photos/a.png) `href="/x"`';
			providers.devpad.posts = [make_post({ content }), make_post({ slug: "two", content: "Second **body**." })];

			const bodies = (await items()).map((item) => text_of(item, "content:encoded"));

			expect(bodies[0]).toContain("<h1>One</h1>");
			expect(bodies[0]).toContain('href="https://forbit.dev/about"');
			expect(bodies[0]).toContain('src="https://forbit.dev/photos/a.png"');
			expect(bodies[0]).toContain('<code>href="/x"</code>');
			expect(bodies[1]).toContain("<strong>body</strong>");
		});

		it("costs ten cache and provider calls or fewer when cold, however many posts", async () => {
			providers.devpad.posts = Array.from({ length: 24 }, (_, i) => make_post({ slug: `post-${i.toString()}` }));
			let calls = 0;
			const counted = <T>(value: T): T => {
				calls += 1;
				return value;
			};
			const cache = make_fake_cache();
			locals.cache = {
				match: (request: Request) => counted(cache.match(request)),
				put: (request: Request, response: Response) => counted(cache.put(request, response)),
			} as unknown as Cache;
			const list_posts = providers.devpad.listPosts.bind(providers.devpad);
			const list_articles = providers.devto.listMyArticles.bind(providers.devto);
			providers.devpad.listPosts = () => counted(list_posts());
			providers.devto.listMyArticles = () => counted(list_articles());

			expect(await items()).toHaveLength(24);
			expect(calls).toBeLessThanOrEqual(10);

			calls = 0;
			expect(await items()).toHaveLength(24);
			expect(calls).toBe(1);
		});

		it("keeps the last good feed when a refresh is partial", async () => {
			providers.devpad.posts = [make_post()];
			const good = await (await get(rss)).text();
			// Without their stored copies, the post lists can't paper over the outage.
			await locals.cache?.delete(new Request("https://cache.local/dev/blog:devto"));
			await locals.cache?.delete(new Request("https://cache.local/dev/blog:devpad"));
			providers.devpad.posts.push(make_post({ slug: "two" }));
			providers.devto.failures.add("listMyArticles");
			advance(2 * 1800 * 1000 + 1000);

			const response = await get(rss);

			expect(response.status).toBe(200);
			expect(await response.text()).toBe(good);
		});

		it("never stores a partial feed as a success", async () => {
			locals.cache = make_fake_cache(now);
			providers.devpad.posts = [make_post()];
			providers.devto.failures.add("listMyArticles");
			expect((await get(rss)).status).toBe(503);

			providers.devto.failures.clear();
			providers.devto.articles = [make_post({ slug: "back", group: BLOG_GROUP.DEVTO })];
			advance(61_000);

			expect(await items()).toHaveLength(2);
		});

		it("is cached at the edge", async () => {
			const response = await get(rss);

			expect(response.status).toBe(200);
			expect(response.headers.get("Content-Type")).toBe("application/rss+xml; charset=utf-8");
			expect(response.headers.get("Cache-Control")).toBe(cache_control(1800));
		});

		it.each(["listPosts", "listMyArticles"])("is 503, not a short feed, when %s fails", async (failure) => {
			providers.devpad.posts = [make_post()];
			providers.devpad.failures.add(failure);
			providers.devto.failures.add(failure);

			const response = await get(rss);

			expect(response.status).toBe(503);
			expect(response.headers.get("Cache-Control")).toBe("no-store");
		});
	});

	describe("sitemap", () => {
		it("lists the five pages and every public post and project", async () => {
			providers.devpad.posts = [make_post()];
			providers.devto.articles = [make_post({ slug: "a&b", group: BLOG_GROUP.DEVTO })];
			providers.devpad.projects = [project];

			const response = await get(sitemap);
			const urls = children(parse_xml(await response.text()), "url").map((url) => text_of(url, "loc"));

			expect(response.headers.get("Content-Type")).toStartWith("application/xml");
			expect(urls.toSorted()).toEqual([
				"https://forbit.dev",
				"https://forbit.dev/about",
				"https://forbit.dev/blog",
				"https://forbit.dev/blog/dev/hello",
				"https://forbit.dev/blog/devto/a&b",
				"https://forbit.dev/projects",
				"https://forbit.dev/projects/devpad",
				"https://forbit.dev/timeline",
			]);
		});

		it.each(["listPosts", "listMyArticles", "listProjects"])("is 503 when %s fails", async (failure) => {
			providers.devpad.failures.add(failure);
			providers.devto.failures.add(failure);

			const response = await get(sitemap);

			expect(response.status).toBe(503);
			expect(response.headers.get("Cache-Control")).toBe("no-store");
		});
	});
});

describe("xml helpers", () => {
	it("escapes text and attribute values", () => {
		expect(xml_escape(`<a b="c" d='e'> &`)).toBe("&lt;a b=&quot;c&quot; d=&apos;e&apos;&gt; &amp;");
	});

	it("drops lone surrogates and keeps astral characters", () => {
		expect(xml_escape("a\uD800b 😀")).toBe("ab 😀");
	});

	it("resolves relative links against the post, keeping query strings and absolute ones", () => {
		const html = '<a href="#top">a</a><a href="?a=1&#x26;b=2">b</a><a href="mailto:x@y.z">c</a>';

		expect(absolute_links(html, "https://forbit.dev/blog/dev/p")).toBe(
			'<a href="https://forbit.dev/blog/dev/p#top">a</a><a href="https://forbit.dev/blog/dev/p?a=1&amp;b=2">b</a><a href="mailto:x@y.z">c</a>',
		);
	});
});

describe("cache_control", () => {
	it("keeps partial responses briefly and failed ones not at all", () => {
		expect(cache_control(300)).toBe("public, s-maxage=300, stale-while-revalidate=86400");
		expect(cache_control(300, { partial: true })).toBe("public, s-maxage=60");
		expect(cache_control(300, { partial: true, failed: true })).toBe("no-store");
	});
});

describe("visible_now", () => {
	const line = { date: "2026-12-01", text: "Building." };

	it.each([
		["on the day", "2026-12-01"],
		["at 29 days", "2026-12-30"],
	])("shows %s", (_, today) => {
		expect(visible_now(line, today)).toEqual(line);
	});

	it.each([
		["at 30 days", line, "2026-12-31"],
		["dated tomorrow", line, "2026-11-30"],
		["blank", { ...line, text: "  " }, "2026-12-01"],
		["badly dated", { ...line, date: "soon" }, "2026-12-01"],
		["null", null, "2026-12-01"],
	])("hides a line that is %s", (_, value, today) => {
		expect(visible_now(value, today)).toBeNull();
	});

	it("starts with no line", () => {
		expect(authored_now).toBeNull();
	});
});
