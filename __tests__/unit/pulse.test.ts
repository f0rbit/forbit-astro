import { describe, expect, test } from "bun:test";
import { page_config } from "../../src/lib/pulse";

const config = { endpoint: "https://pulse.example", project_id: "project_test", ingest_key: "pk_test" };
const site = new URL("https://forbit.dev");
const visit = (url: string, noindex = false) => page_config(config, { url: new URL(url), site, noindex });

describe("page_config", () => {
	test("measures the site host", () => {
		expect(visit("https://forbit.dev/blog")).toEqual(config);
	});

	test.each([
		"https://branch-forbit-astro.example.workers.dev/blog",
		"https://www.forbit.dev/",
		"http://localhost:8787/",
	])("leaves out %s", (url) => {
		expect(visit(url)).toBeNull();
	});

	test("leaves out noindex pages", () => {
		expect(visit("https://forbit.dev/missing", true)).toBeNull();
	});
});
