import { test, expect } from "bun:test";
import { format_date } from "../../src/lib/time";

test("format_date pads the day and uses three-letter months", () => {
	expect(format_date("2025-09-05T12:00:00Z")).toBe("05 Sep 2025");
});

test("format_date buckets by UTC day", () => {
	expect(format_date("2026-12-31T23:30:00-02:00")).toBe("01 Jan 2027");
	expect(format_date(Date.parse("2026-12-27T00:00:00Z"))).toBe("27 Dec 2026");
});
