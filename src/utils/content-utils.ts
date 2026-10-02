import type { CollectionEntry } from "astro:content";
import I18nKey from "@i18n/i18nKey";
import { i18n } from "@i18n/translation";
import { getCategoryUrl } from "@utils/url-utils.ts";
import { getKnowledge } from "./knowledge-utils";

export type {
	Knowledge,
	KnowledgeResource,
	KnowledgeTopic,
} from "./knowledge-utils";
export {
	getKnowledge,
	normalizePublicMarkdown,
	statusLabels,
} from "./knowledge-utils";
export type PostForList = {
	slug: string;
	data: CollectionEntry<"posts">["data"];
};

export async function getSortedPosts() {
	const { posts } = await getKnowledge();
	return posts.map((post, index) => ({
		...post,
		data: {
			...post.data,
			nextSlug: posts[index - 1]?.slug ?? "",
			nextTitle: posts[index - 1]?.data.title ?? "",
			prevSlug: posts[index + 1]?.slug ?? "",
			prevTitle: posts[index + 1]?.data.title ?? "",
		},
	}));
}
export async function getSortedPostsList(): Promise<PostForList[]> {
	return (await getKnowledge()).posts.map(({ slug, data }) => ({ slug, data }));
}
export type Tag = { name: string; count: number };
export async function getTagList(): Promise<Tag[]> {
	const count = new Map<string, number>();
	for (const post of await getSortedPostsList())
		for (const tag of post.data.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
	return [...count]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([name, total]) => ({ name, count: total }));
}
export type Category = { name: string; count: number; url: string };
export async function getCategoryList(): Promise<Category[]> {
	const count = new Map<string, number>();
	for (const post of await getSortedPostsList()) {
		const category = post.data.category?.trim() || i18n(I18nKey.uncategorized);
		count.set(category, (count.get(category) ?? 0) + 1);
	}
	return [...count]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([name, total]) => ({
			name,
			count: total,
			url: getCategoryUrl(name),
		}));
}
