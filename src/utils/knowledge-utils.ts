import { type CollectionEntry, getCollection, z } from "astro:content";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import resourceDefinitions from "@/data/resources.json";
import topicDefinitions from "@/data/topics.json";
import type { PostForList } from "./content-utils";
import { collectPostLinks, filterPublicMarkdown } from "./public-markdown.mjs";
import { loadResourcePolicy } from "./resource-policy.mjs";

export const statusLabels = {
	inbox: "待整理",
	growing: "更新中",
	reviewed: "已校核",
} as const;
const topicSchema = z.object({
	slug: z.string().regex(/^[a-z0-9-]+$/),
	title: z.string().min(1),
	description: z.string().min(1),
	prerequisites: z.string(),
	learningPath: z.array(z.string()),
});
const resourceSchema = z.object({
	id: z.string().min(1),
	title: z.string().min(1),
	description: z.string(),
	path: z.string().startsWith("/pdfs/").endsWith(".pdf"),
	noteSlug: z.string().nullable(),
	updated: z.string().optional(),
	publish: z.boolean(),
});
export type KnowledgeTopic = z.infer<typeof topicSchema> & {
	posts: PostForList[];
};
export type KnowledgeResource = z.infer<typeof resourceSchema> & {
	bytes: number;
	sha256: string;
};
export type Knowledge = {
	posts: CollectionEntry<"posts">[];
	topics: KnowledgeTopic[];
	resources: KnowledgeResource[];
	backlinks: Record<string, PostForList[]>;
	deniedResourcePaths: ReadonlySet<string>;
};

function assertUnique(values: string[], label: string) {
	if (new Set(values).size !== values.length)
		throw new Error(`${label} contains duplicate identifiers`);
}
async function withdrawnSlugs(): Promise<Set<string>> {
	try {
		const raw = await readFile(
			path.resolve("src/data/publication-state.json"),
			"utf8",
		);
		const state = z
			.object({ withdrawnSlugs: z.array(z.string()) })
			.parse(JSON.parse(raw));
		return new Set(state.withdrawnSlugs);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Set();
		throw error;
	}
}

let buildKnowledge: Promise<Knowledge> | undefined;
/** All public surfaces share this query; development queries remain fresh. */
export async function getKnowledge(): Promise<Knowledge> {
	if (!import.meta.env.PROD) return loadKnowledge();
	buildKnowledge ??= loadKnowledge();
	return buildKnowledge;
}

async function loadKnowledge(): Promise<Knowledge> {
	const resourcePolicy = loadResourcePolicy();
	const allPosts = await getCollection("posts");
	const withdrawn = await withdrawnSlugs();
	const topics = z.array(topicSchema).parse(topicDefinitions);
	const resources = z.array(resourceSchema).parse(resourceDefinitions);
	assertUnique(
		allPosts.map((post) => post.slug),
		"Posts",
	);
	assertUnique(
		topics.map((topic) => topic.slug),
		"Topics",
	);
	assertUnique(
		resources.map((resource) => resource.id),
		"Resources",
	);
	assertUnique(
		resources.map((resource) => resource.path),
		"Resource paths",
	);
	const allSlugs = new Set(allPosts.map((post) => post.slug));
	const topicSlugs = new Set(topics.map((topic) => topic.slug));
	const resourceIds = new Set(resources.map((resource) => resource.id));
	for (const post of allPosts) {
		for (const topic of post.data.topics)
			if (!topicSlugs.has(topic))
				throw new Error(`Unknown topic "${topic}" in ${post.slug}`);
		for (const resource of post.data.resources)
			if (!resourceIds.has(resource))
				throw new Error(`Unknown resource "${resource}" in ${post.slug}`);
	}
	for (const topic of topics) {
		assertUnique(topic.learningPath, `Learning path ${topic.slug}`);
		for (const slug of topic.learningPath)
			if (!allSlugs.has(slug) && !withdrawn.has(slug))
				throw new Error(
					`Unknown post "${slug}" in learning path ${topic.slug}`,
				);
	}
	for (const resource of resources)
		if (
			resource.noteSlug &&
			!allSlugs.has(resource.noteSlug) &&
			!withdrawn.has(resource.noteSlug)
		)
			throw new Error(
				`Unknown note "${resource.noteSlug}" for resource ${resource.id}`,
			);
	const publicResourceIds = new Set(
		resources
			.filter((resource) => resource.publish)
			.map((resource) => resource.id),
	);
	const posts = allPosts
		.filter(
			({ slug, data }) =>
				!data.draft && data.publish !== false && !withdrawn.has(slug),
		)
		.map((post) => ({
			...post,
			data: {
				...post.data,
				resources: post.data.resources.filter((id) =>
					publicResourceIds.has(id),
				),
			},
		}))
		.sort(
			(a, b) =>
				(b.data.updated ?? b.data.published).valueOf() -
					(a.data.updated ?? a.data.published).valueOf() ||
				a.slug.localeCompare(b.slug, "en"),
		);
	const publicSlugs = new Set(posts.map((post) => post.slug));
	const list = posts.map(({ slug, data }) => ({ slug, data }));
	const publicTopics: KnowledgeTopic[] = topics.map((topic) => {
		const order = new Map(
			topic.learningPath.map((slug, index) => [slug, index]),
		);
		return {
			...topic,
			learningPath: topic.learningPath.filter((slug) => publicSlugs.has(slug)),
			posts: list
				.filter((post) => post.data.topics.includes(topic.slug))
				.sort(
					(a, b) =>
						(order.get(a.slug) ?? Number.MAX_SAFE_INTEGER) -
						(order.get(b.slug) ?? Number.MAX_SAFE_INTEGER),
				),
		};
	});
	const publicRoot = path.resolve("public");
	const publicResources = await Promise.all(
		resources
			.filter((resource) => resource.publish)
			.map(async (resource) => {
				const absolute = path.resolve(publicRoot, `.${resource.path}`);
				const relative = path.relative(publicRoot, absolute);
				if (relative.startsWith("..") || path.isAbsolute(relative))
					throw new Error(`Unsafe resource path: ${resource.path}`);
				const data = await readFile(absolute);
				return {
					...resource,
					noteSlug:
						resource.noteSlug && publicSlugs.has(resource.noteSlug)
							? resource.noteSlug
							: null,
					bytes: data.byteLength,
					sha256: createHash("sha256")
						.update(
							new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
						)
						.digest("hex"),
				};
			}),
	);
	const backlinks: Record<string, PostForList[]> = Object.fromEntries(
		posts.map((post) => [post.slug, []]),
	);
	for (const post of posts) {
		for (const target of collectPostLinks(
			post.body ?? "",
			post.slug,
			publicSlugs,
		))
			backlinks[target].push({ slug: post.slug, data: post.data });
	}
	return {
		posts,
		topics: publicTopics,
		resources: publicResources,
		backlinks,
		deniedResourcePaths: resourcePolicy.deniedPaths,
	};
}

export function normalizePublicMarkdown(
	body: string,
	slug: string,
	knowledge: Knowledge,
): string {
	return filterPublicMarkdown(body, slug, {
		deniedPaths: knowledge.deniedResourcePaths,
		postSlugs: new Set(knowledge.posts.map((post) => post.slug)),
		resourcePaths: new Set(
			knowledge.resources.map((resource) => resource.path),
		),
	});
}
