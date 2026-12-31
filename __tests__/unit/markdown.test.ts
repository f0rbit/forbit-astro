import { describe, it, expect } from "bun:test";
import { demote_headings, focusable, render_markdown } from "../../src/lib/markdown";

describe("demote_headings", () => {
	it("moves every heading down a level, stopping at h6, and leaves quoted markup alone", async () => {
		const html = await render_markdown("# one\n\n> ## two\n\n###### six\n\n![a <h1>](x.png) `<h1>`");
		const demoted = demote_headings(html);

		expect(demoted).toContain("<h2>one</h2>");
		expect(demoted).toContain("<h3>two</h3>");
		expect(demoted).toContain("<h6>six</h6>");
		expect(demoted).toContain('alt="a <h1>"');
		expect(demoted).not.toContain("<h1>one");
	});
});

describe("render_markdown", () => {
	it("makes each code block a named, focusable region and keeps its alignment", async () => {
		const html = await render_markdown("```\n  +--+\n  |  |\n```\n\ntext `inline`\n\n```ts\nconst a = 1;\n```");

		expect(html).toContain('<pre tabindex="0" role="region" aria-label="code block 1"><code>  +--+\n  |  |\n</code>');
		expect(html).toContain('<pre tabindex="0" role="region" aria-label="code block 2"><code>const a');
		expect(html).toContain("<code>inline</code>");
	});

	it("leaves markup quoted in text and attributes alone", async () => {
		const html = await render_markdown("![a <pre> and <table>](x.png) `<pre>`\n\n    <table>");

		expect(html).toContain('alt="a <pre> and <table>"');
		expect(html.match(/tabindex/g)).toHaveLength(1);
	});

	it("names a table without replacing its table role", () => {
		expect(focusable("<table><tr></tr></table>")).toBe('<table tabindex="0" aria-label="table 1"><tr></tr></table>');
	});
});
