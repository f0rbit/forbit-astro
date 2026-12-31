import { describe, it, expect } from "bun:test";
import { focusable, render_markdown } from "../../src/lib/markdown";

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
