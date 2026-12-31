import { remark } from "remark";
import remarkHtml from "remark-html";

export async function render_markdown(source: string): Promise<string> {
	const file = await remark().use(remarkHtml).process(source);
	return file.toString();
}

/** Estimated reading time at 200 words a minute. */
export function read_minutes(content: string): number {
	const words = content.trim().split(/\s+/).filter(Boolean).length;
	return Math.max(1, Math.round(words / 200));
}
