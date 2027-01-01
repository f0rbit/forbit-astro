import { ok, err } from "@devpad/api";
import type { ProfileTimelineResponse } from "@devpad/api";
import {
	to_history_window,
	to_window,
	type MediaTimelineParams,
	type MediaTimelineProvider,
} from "../../src/providers/media-timeline";

type Fake = MediaTimelineProvider & {
	response: ProfileTimelineResponse;
	calls: MediaTimelineParams[];
	failures: Set<string>;
};

export function in_memory_media_timeline(): Fake {
	const fake: Fake = {
		response: {
			meta: {
				profile_id: "profile-test",
				profile_slug: "public-timeline",
				profile_name: "public timeline",
				generated_at: "2026-01-01T00:00:00.000Z",
				has_more: false,
				next_before: null,
			},
			data: { groups: [] },
		},
		calls: [],
		failures: new Set(),
		fetch: async (params) => {
			fake.calls.push(params);
			if (fake.failures.has("fetch")) return err({ code: "forced_failure", message: "fetch forced failure" });
			return ok(to_window(params.since, fake.response.meta, fake.response.data.groups));
		},
		history: async () => {
			if (fake.failures.has("history")) return err({ code: "forced_failure", message: "history forced failure" });
			return ok(to_history_window(fake.response.meta, fake.response.data.groups));
		},
	};
	return fake;
}
