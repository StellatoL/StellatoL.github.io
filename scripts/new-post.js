#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readNote, validSlug, writeNote } from "./lib/notes-frontmatter.mjs";

const usage =
	'Usage: pnpm new-post -- <stable-slug> --topic <topic> [--topic <topic>] [--title "标题"]';

export function parseArgs(args) {
	const options = { topics: [] };
	for (let i = 0; i < args.length; i++) {
		const argument = args[i];
		if (argument === "--") continue;
		if (argument === "--help" || argument === "-h") {
			options.help = true;
			continue;
		}
		if (argument === "--topic" || argument === "--title") {
			const value = args[++i];
			if (!value?.trim() || value.startsWith("--"))
				throw new Error(`${argument} requires a value`);
			if (argument === "--topic") options.topics.push(value);
			else {
				if (options.title !== undefined)
					throw new Error("Provide --title only once");
				options.title = value.trim();
			}
			continue;
		}
		if (argument.startsWith("-"))
			throw new Error(`Unknown option: ${argument}`);
		if (options.slug !== undefined)
			throw new Error("Provide exactly one stable slug");
		options.slug = argument;
	}
	return options;
}

function assertSlug(slug) {
	if (
		!validSlug(slug) ||
		slug.length > 120 ||
		/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(slug)
	) {
		throw new Error(
			"Use a stable slug of at most 120 lowercase ASCII letters, numbers and single hyphens; no path, extension or reserved filename",
		);
	}
}

function checkedPath(repo, relative, directory = false) {
	const target = path.join(repo, relative);
	const stat = fs.lstatSync(target);
	if (
		stat.isSymbolicLink() ||
		(directory ? !stat.isDirectory() : !stat.isFile())
	) {
		throw new Error(
			`Expected a regular ${directory ? "directory" : "file"}, not a symbolic link: ${relative}`,
		);
	}
	return target;
}

function assertUnusedSlug(posts, slug, directory = posts) {
	for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
		const filename = path.join(directory, entry.name);
		if (entry.isSymbolicLink())
			throw new Error(
				"The posts directory contains a symbolic link; new-post only writes repository-maintained notes",
			);
		if (entry.isDirectory()) {
			assertUnusedSlug(posts, slug, filename);
			continue;
		}
		if (!/\.mdx?$/i.test(entry.name)) continue;
		const note = readNote(fs.readFileSync(filename, "utf8"));
		if (note.error)
			throw new Error(
				`Fix invalid frontmatter before creating a post: ${path.relative(posts, filename)}`,
			);
		const relativeSlug = path
			.relative(posts, filename)
			.split(path.sep)
			.join("/")
			.replace(/\.mdx?$/i, "")
			.replace(/\/index$/, "");
		if (
			note.data.slug === slug ||
			relativeSlug.toLowerCase() === slug ||
			entry.name.toLowerCase() === `${slug}.md` ||
			entry.name.toLowerCase() === `${slug}.mdx`
		) {
			throw new Error(
				`Slug already exists: ${slug}; edit its existing source instead`,
			);
		}
	}
}

/** Creates repository-maintained Markdown only; never reads or writes a vault. */
export function createPost(options, repo = process.cwd()) {
	assertSlug(options.slug);
	if (!Array.isArray(options.topics) || !options.topics.length)
		throw new Error("At least one --topic is required");
	if (
		options.title !== undefined &&
		(typeof options.title !== "string" || !options.title.trim())
	)
		throw new Error("--title must be nonempty");
	const root = fs.realpathSync(repo);
	for (const directory of [
		"src",
		"src/data",
		"src/content",
		"src/content/posts",
	])
		checkedPath(root, directory, true);
	const topicsFile = checkedPath(root, "src/data/topics.json");
	const topics = JSON.parse(fs.readFileSync(topicsFile, "utf8"));
	const registered = new Set(topics.map((topic) => topic.slug));
	if (options.topics.some((topic) => !registered.has(topic)))
		throw new Error(
			`Unknown topic; choose from: ${[...registered].join(", ")}`,
		);
	const stateFile = path.join(root, "src/data/publication-state.json");
	if (fs.existsSync(stateFile)) {
		checkedPath(root, "src/data/publication-state.json");
		const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
		if (state.withdrawnSlugs.includes(options.slug))
			throw new Error(
				`Slug belongs to a withdrawn note: ${options.slug}; restore its original source instead`,
			);
	}
	const posts = path.join(root, "src/content/posts");
	assertUnusedSlug(posts, options.slug);
	const today = new Date();
	const published = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
	const content = writeNote(
		{
			title: options.title?.trim() ?? options.slug,
			slug: options.slug,
			published,
			publish: false,
			draft: true,
			description: "",
			topics: [...new Set(options.topics)],
			status: "inbox",
			kind: "note",
			tags: [],
			aliases: [],
			resources: [],
			featured: false,
			image: "",
			category: "",
			lang: "zh_CN",
		},
		"<!-- Keep this slug unchanged. Fill in the description and review the content before setting publish: true and draft: false. -->\n",
	);
	const filename = path.join(posts, `${options.slug}.md`);
	fs.writeFileSync(filename, content, { encoding: "utf8", flag: "wx" });
	return filename;
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	try {
		const options = parseArgs(process.argv.slice(2));
		if (options.help)
			console.log(
				`${usage}\nCreates a repository-maintained draft. Use notes:sync for Obsidian sources.`,
			);
		else
			console.log(
				`Draft created: ${path.relative(process.cwd(), createPost(options))}\nReview the content and description, then set publish: true and draft: false to publish. Keep the slug unchanged.`,
			);
	} catch (error) {
		console.error(`new-post: ${error.message}\n${usage}`);
		process.exitCode = 1;
	}
}
