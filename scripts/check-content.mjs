#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { readNote, validSlug } from "./lib/notes-frontmatter.mjs";
import { filesUnder } from "./lib/site-html.mjs";

export async function checkContent(repo = process.cwd()) {
	const errors = [];
	const topics = JSON.parse(
		await fs.readFile(path.join(repo, "src/data/topics.json"), "utf8"),
	);
	const resources = JSON.parse(
		await fs.readFile(path.join(repo, "src/data/resources.json"), "utf8"),
	);
	let withdrawnSlugs = [];
	try {
		withdrawnSlugs = JSON.parse(
			await fs.readFile(
				path.join(repo, "src/data/publication-state.json"),
				"utf8",
			),
		).withdrawnSlugs;
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
	if (
		!Array.isArray(withdrawnSlugs) ||
		withdrawnSlugs.some((slug) => !validSlug(slug))
	)
		throw new Error("Invalid publication-state withdrawnSlugs");
	const withdrawn = new Set(withdrawnSlugs);
	const topicIds = new Set(topics.map((topic) => topic.slug));
	const resourceIds = new Set(resources.map((resource) => resource.id));
	if (topicIds.size !== topics.length) errors.push("Duplicate topic slug");
	if (resourceIds.size !== resources.length)
		errors.push("Duplicate resource ID");
	const posts = new Map();
	for (const filename of (
		await filesUnder(path.join(repo, "src/content/posts"))
	).filter((file) => /\.mdx?$/.test(file))) {
		const relative = path.relative(repo, filename).split(path.sep).join("/");
		const note = readNote(await fs.readFile(filename, "utf8"));
		if (note.error) {
			errors.push(`${relative}: ${note.error}`);
			continue;
		}
		const data = note.data;
		const slug = data.slug ?? path.basename(filename).replace(/\.mdx?$/, "");
		if (!validSlug(slug)) errors.push(`${relative}: invalid stable slug`);
		if (posts.has(slug)) errors.push(`${relative}: duplicate slug ${slug}`);
		posts.set(slug, {
			...note,
			filename,
			relative,
			slug,
			public:
				data.draft !== true && data.publish !== false && !withdrawn.has(slug),
		});
	}
	for (const post of posts.values()) {
		if (!post.public) continue;
		const { data, relative } = post;
		const fail = (message) => errors.push(`${relative}: ${message}`);
		for (const key of ["title", "description"])
			if (typeof data[key] !== "string" || !data[key].trim())
				fail(`${key} must be nonempty`);
		for (const key of ["published", "updated"]) {
			if (data[key] === undefined && key === "updated") continue;
			const value = String(data[key]);
			if (
				!/^\d{4}-\d{2}-\d{2}/.test(value) ||
				!Number.isFinite(Date.parse(value)) ||
				new Date(value).toISOString().slice(0, 10) !== value.slice(0, 10)
			)
				fail(`${key} must be a real ISO date`);
		}
		if (
			!Array.isArray(data.topics) ||
			!data.topics.length ||
			data.topics.some((id) => !topicIds.has(id))
		)
			fail("topics must use the topic registry");
		if (!["inbox", "growing", "reviewed"].includes(data.status))
			fail("invalid status");
		if (!["note", "resource"].includes(data.kind)) fail("invalid kind");
		for (const key of ["aliases", "tags", "resources"])
			if (
				data[key] !== undefined &&
				(!Array.isArray(data[key]) ||
					data[key].some((value) => typeof value !== "string"))
			)
				fail(`${key} must be a string array`);
		for (const id of data.resources ?? [])
			if (!resourceIds.has(id)) fail(`unknown resource ${id}`);
		function visit(node) {
			if (["code", "inlineCode"].includes(node.type)) {
				if (node.type === "code" && /^dataview(?:js)?$/i.test(node.lang ?? ""))
					fail("Dataview must be converted to static content");
				return;
			}
			if (node.type === "text" && /!?\[\[[^\]]+\]\]/.test(node.value))
				fail("unconverted Obsidian wiki link");
			if (
				["text", "html"].includes(node.type) &&
				/(?:file:\/\/|[A-Z]:[\\/](?:Users|Vault|Obsidian)[\\/])/i.test(
					node.value,
				)
			)
				fail("local filesystem path in published prose");
			for (const child of node.children ?? []) visit(child);
		}
		visit(unified().use(remarkParse).use(remarkMath).parse(post.body));
	}
	for (const topic of topics) {
		if (
			!validSlug(topic.slug) ||
			!topic.title ||
			!topic.description ||
			!topic.prerequisites
		)
			errors.push(`Topic ${topic.slug}: incomplete metadata`);
		for (const slug of topic.learningPath ?? [])
			if (!posts.has(slug) && !withdrawn.has(slug))
				errors.push(`Topic ${topic.slug}: unknown learning-path post ${slug}`);
	}
	for (const resource of resources) {
		if (resource.publish === false) continue;
		if (
			!resource.id ||
			!resource.title ||
			!resource.path?.startsWith("/") ||
			resource.path.includes("..")
		) {
			errors.push(`Resource ${resource.id}: invalid metadata`);
			continue;
		}
		try {
			if (
				!(
					await fs.stat(
						path.join(repo, "public", decodeURIComponent(resource.path)),
					)
				).isFile()
			)
				throw new Error();
		} catch {
			errors.push(`Resource ${resource.id}: missing public file`);
		}
		if (!posts.has(resource.noteSlug) && !withdrawn.has(resource.noteSlug))
			errors.push(`Resource ${resource.id}: missing guide note`);
	}
	return { errors, posts, topics, resources, withdrawn };
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const result = await checkContent();
	if (result.errors.length) {
		console.error(result.errors.join("\n"));
		process.exitCode = 1;
	} else
		console.log(
			`Content check passed: ${[...result.posts.values()].filter((post) => post.public).length} public posts, ${result.topics.length} topics, ${result.resources.filter((resource) => resource.publish !== false).length} resources.`,
		);
}
