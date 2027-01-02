import { expect } from "bun:test";

/** A strict reader for the XML forbit writes: anything a real parser would reject fails the test. */
export type XmlNode = { name: string; attributes: Record<string, string>; children: XmlNode[]; text: string };

const TOKEN = /<\/([\w:]+)>|<([\w:]+)((?:\s+[\w:]+="[^<"]*")*)\s*(\/?)>|([^<]+)|(<)/g;
const ILLEGAL = /[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/u;
const NAMED: Partial<Record<string, string>> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const decode = (value: string): string =>
	value.replace(/&([^;&]*;?)/g, (_, entity: string) => {
		return NAMED[entity.slice(0, -1)] ?? expect.unreachable(`bad entity &${entity}`);
	});

const attributes_of = (source: string): Record<string, string> =>
	Object.fromEntries([...source.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, name, value]) => [name, decode(value)]));

export function parse_xml(source: string): XmlNode {
	expect(source).toStartWith('<?xml version="1.0" encoding="UTF-8"?>');
	expect(ILLEGAL.test(source)).toBe(false);
	const root: XmlNode = { name: "", attributes: {}, children: [], text: "" };
	const open = [root];
	for (const [, closing, name, attributes, self_closing, text, stray] of source
		.slice(source.indexOf("?>") + 2)
		.matchAll(TOKEN)) {
		const parent = open[open.length - 1];
		expect(stray).toBeUndefined();
		if (closing) expect(open.pop()?.name).toBe(closing);
		if (text) parent.text += decode(text);
		if (!name) continue;
		const node: XmlNode = { name, attributes: attributes_of(attributes), children: [], text: "" };
		parent.children.push(node);
		if (!self_closing) open.push(node);
	}
	expect(open).toHaveLength(1);
	expect(root.children).toHaveLength(1);
	return root.children[0];
}
