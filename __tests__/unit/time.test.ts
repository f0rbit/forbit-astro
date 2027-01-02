import { test, expect } from "bun:test";
import { format_date, format_date_range } from "../../src/lib/time";

test("format_date pads the day and uses three-letter months", () => {
	expect(format_date("2025-09-05T12:00:00Z")).toBe("05 Sep 2025");
});

test("format_date buckets by UTC day", () => {
	expect(format_date("2026-12-31T23:30:00-02:00")).toBe("01 Jan 2027");
	expect(format_date(Date.parse("2026-12-27T00:00:00Z"))).toBe("27 Dec 2026");
});

test.each([
	["2026-12-30", "2026-12-30", "30 Dec 2026"],
	["2026-12-28", "2026-12-30", "28–30 Dec 2026"],
	["2026-11-30", "2026-12-06", "30 Nov – 06 Dec 2026"],
	["2026-12-28", "2027-01-03", "28 Dec 2026 – 03 Jan 2027"],
	["2025-12-30", "2026-12-30", "30 Dec 2025 – 30 Dec 2026"],
])("format_date_range %s to %s", (start, end, expected) => {
	expect(format_date_range(start, end)).toBe(expected);
});

test("format_date_range buckets by UTC day", () => {
	expect(format_date_range("2026-12-28T23:30:00-02:00", "2026-12-30T01:00:00+10:00")).toBe("29 Dec 2026");
});
