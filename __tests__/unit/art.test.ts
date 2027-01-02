import { describe, it, expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";

const folder = new URL("../../src/assets/art/", import.meta.url);
const files = readdirSync(folder).filter((file) => !file.startsWith("."));
const matches = (source: string, pattern: RegExp): string[] => [...source.matchAll(pattern)].map((match) => match[1]);

describe("post art", () => {
	it("has drawings", () => {
		expect(files.length).toBeGreaterThan(0);
	});

	it.each(files)("%s is a small, self-contained drawing named for its post", (file) => {
		expect(file).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.svg$/);
		const slug = file.replace(/\.svg$/, "");
		const svg = readFileSync(new URL(file, folder), "utf8");

		expect(svg).toContain('viewBox="0 0 360 240"');
		expect(Buffer.byteLength(svg)).toBeLessThanOrEqual(3072);
		expect(svg).not.toMatch(/<(script|style|image|foreignObject|a)\b|\son\w+=|\sstyle=|@import/i);

		const ids = matches(svg, /\sid="([^"]*)"/g);
		const references = matches(svg, /(?:href="|url\()([^")]*)/g);
		const colours = matches(svg, /\s(?:fill|stroke)="([^"]*)"/g);

		expect(ids.filter((id) => !id.startsWith(`${slug}-`))).toEqual([]);
		expect(references.filter((ref) => !ids.includes(ref.replace(/^#/, "")) || !ref.startsWith("#"))).toEqual([]);
		expect(colours.filter((colour) => !/^(none|currentColor|url\(#[^)]*\))$/.test(colour))).toEqual([]);
	});
});
