import { ok, err } from "@devpad/api";
import type { DevtoProvider } from "../../src/providers/devto";
import type { Post } from "../../src/types";

type Fake = DevtoProvider & { articles: Post[]; failures: Set<string> };

export function in_memory_devto(): Fake {
	const fake: Fake = {
		articles: [],
		failures: new Set(),
		listMyArticles: async () =>
			fake.failures.has("listMyArticles")
				? err({ code: "forced_failure", message: "listMyArticles forced failure" })
				: ok(fake.articles.slice()),
	};
	return fake;
}
