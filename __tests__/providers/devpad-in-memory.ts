import { ok, err } from "@devpad/api";
import type { DevpadProvider } from "../../src/providers/devpad";
import type { Project, Post } from "../../src/types";

type Fake = DevpadProvider & { projects: Project[]; posts: Post[]; failures: Set<string> };

export function in_memory_devpad(): Fake {
	const fake: Fake = {
		projects: [],
		posts: [],
		failures: new Set(),
		listProjects: async () =>
			fake.failures.has("listProjects")
				? err({ code: "forced_failure", message: "listProjects forced failure" })
				: ok(fake.projects.slice()),
		listPosts: async () =>
			fake.failures.has("listPosts")
				? err({ code: "forced_failure", message: "listPosts forced failure" })
				: ok(fake.posts.slice()),
	};
	return fake;
}
