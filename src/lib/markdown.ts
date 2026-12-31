import { remark } from "remark";
import remarkHtml from "remark-html";

// Matching whole tags leaves a "<pre>" or "<h1>" quoted inside an attribute value alone.
const TAG = /<(?:"[^"]*"|[^">])*>/g;

const demoted = (_: string, close: string, level: string) => `<${close}h${(Number(level) + 1).toString()}>`;

/** For markdown set below a page's own h1. */
export const demote_headings = (html: string): string =>
	html.replace(TAG, (tag) => tag.replace(/^<(\/?)h([1-5])>$/, demoted));

/**
 * Code and tables scroll inside their own box, so the keyboard has to reach them. A table takes no
 * `role`, which would replace its table semantics.
 */
export function focusable(html: string): string {
	let count = 0;
	return html.replace(TAG, (tag) => {
		if (tag !== "<pre>" && tag !== "<table>") return tag;
		count += 1;
		const named = tag === "<pre>" ? 'role="region" aria-label="code block' : 'aria-label="table';
		return `${tag.slice(0, -1)} tabindex="0" ${named} ${count.toString()}">`;
	});
}

export async function render_markdown(source: string): Promise<string> {
	const file = await remark().use(remarkHtml).process(source);
	return focusable(file.toString());
}

/** Estimated reading time at 200 words a minute. */
export function read_minutes(content: string): number {
	const words = content.trim().split(/\s+/).filter(Boolean).length;
	return Math.max(1, Math.round(words / 200));
}
