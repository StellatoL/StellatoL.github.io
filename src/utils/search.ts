export interface SearchHit {
	url: string;
	meta: {
		title?: string;
		description?: string;
		status?: string;
		kind?: string;
	};
	excerpt: string;
}
export interface SearchFilters {
	topic: string[];
	status: string[];
	kind: string[];
}
interface Pagefind {
	options: (options: Record<string, unknown>) => Promise<void>;
	search: (
		query: string,
		options: { filters: Record<string, string[]> },
	) => Promise<{ results: { data: () => Promise<SearchHit> }[] }>;
}
let loading: Promise<Pagefind> | undefined;
let failures = 0;
async function loadSearch(): Promise<Pagefind> {
	if (!loading)
		loading = (async () => {
			const path = `${import.meta.env.BASE_URL}pagefind/pagefind.js${failures ? `?retry=${failures}` : ""}`;
			const module = (await import(/* @vite-ignore */ path)) as Pagefind;
			await module.options({ excerptLength: 30 });
			return module;
		})().catch((error) => {
			loading = undefined;
			failures++;
			throw error;
		});
	return loading;
}
export async function searchNotes(query: string, filters: SearchFilters) {
	const pagefind = await loadSearch();
	const selected: Record<string, string[]> = {};
	for (const [key, values] of Object.entries(filters))
		if (values.length) selected[key] = values;
	const response = await pagefind.search(query, { filters: selected });
	let offset = 0;
	const next = async () => {
		const batch = await Promise.all(
			response.results.slice(offset, offset + 20).map((item) => item.data()),
		);
		offset += batch.length;
		return batch;
	};
	return {
		total: response.results.length,
		results: await next(),
		next,
	};
}
// Pagefind excerpts may only contribute mark tags. Everything else stays text.
export function safeExcerpt(value: string) {
	return value
		.split(/(<\/?mark>)/gi)
		.map((part) =>
			/^<\/?mark>$/i.test(part)
				? part.toLowerCase()
				: part
						.replaceAll("&", "&amp;")
						.replaceAll("<", "&lt;")
						.replaceAll(">", "&gt;"),
		)
		.join("");
}
