import { expect, test } from "bun:test";
import { plural } from "../../src/lib/time";
import { day_request, days_by_month } from "../../src/lib/timeline";

const request = (query: string) => day_request(new URLSearchParams(query), "2025-12-31", "2026-12-31");

test("day_request defaults to the first page of no particular day", () => {
	expect(request("")).toEqual({ day: null, page: 1 });
});

test("day_request accepts days in the window, including its edges", () => {
	expect(request("day=2025-12-31")).toEqual({ day: "2025-12-31", page: 1 });
	expect(request("day=2026-12-31&page=2")).toEqual({ day: "2026-12-31", page: 2 });
});

test.each([
	"day=",
	"day=yesterday",
	"day=2026-2-1",
	"day=2026-02-30",
	"day=2026-13-01",
	"day=2027-01-01",
	"day=2025-12-30",
	"page=0",
	"page=-1",
	"page=1.5",
	"page=02",
	"page=",
	"day=2026-12-01&page=two",
])("day_request rejects %p", (query) => {
	expect(request(query)).toBeNull();
});

test("days_by_month lists newest months and days first", () => {
	expect(days_by_month(["2026-11-30", "2026-12-07", "2026-12-30"])).toEqual([
		["2026-12", ["2026-12-30", "2026-12-07"]],
		["2026-11", ["2026-11-30"]],
	]);
});

test("plural counts", () => {
	expect([plural(1, "commit"), plural(0, "repo"), plural(4183, "commit")]).toEqual([
		"1 commit",
		"0 repos",
		"4,183 commits",
	]);
});
