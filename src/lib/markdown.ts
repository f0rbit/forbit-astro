import { remark } from "remark";
import remarkHtml from "remark-html";

/**
 * Code and tables scroll inside their own box, so the keyboard has to reach them. A table takes no
 * `role`, which would replace its table semantics. Matching whole tags leaves a "<pre>" quoted
 * inside an attribute value alone.
 */
export function focusable(html: string): string {
	let count = 0;
	return html.replace(/<(?:"[^"]*"|[^">])*>/g, (tag) => {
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
