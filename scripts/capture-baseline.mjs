#!/usr/bin/env node
import { createHash } from "node:crypto";
// Run only against the pre-migration build. Do not refresh this after upgrading.
import fs from "node:fs/promises";
import path from "node:path";
import { readNote } from "./lib/notes-frontmatter.mjs";
import {
	attribute,
	elements,
	filesUnder,
	parseHtml,
	routeForFile,
	textContent,
} from "./lib/site-html.mjs";

const args = process.argv.slice(2);
const argument = (name, fallback) =>
	args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const source = path.resolve(argument("--source", "."));
const output = path.resolve(
	argument("--output", "docs/migration/site-baseline.json"),
);
if (args.includes("--help")) {
	console.log(
		"node scripts/capture-baseline.mjs --source <pre-upgrade-repo> [--output docs/migration/site-baseline.json]",
	);
	process.exit(0);
}
try {
	await fs.access(output);
	throw new Error("Baseline already exists; preserve the original evidence.");
} catch (error) {
	if (error.code !== "ENOENT") throw error;
}
const dist = path.join(source, "dist");
const htmlFiles = (await filesUnder(dist)).filter((file) =>
	file.endsWith(".html"),
);
const posts = [];
for (const file of htmlFiles) {
	const url = routeForFile(file, dist);
	if (!/^\/posts\/[^/]+\/$/.test(url)) continue;
	const tree = parseHtml(await fs.readFile(file, "utf8"));
	const headings = elements(
		tree,
		(node) => /^h[1-6]$/.test(node.tagName) && attribute(node, "id"),
	).map((node) => ({
		id: attribute(node, "id"),
		text: textContent(node).trim(),
	}));
	posts.push({ url, headings });
}
const sources = [];
for (const file of (
	await filesUnder(path.join(source, "src/content/posts"))
).filter((file) => /\.mdx?$/.test(file))) {
	const { data } = readNote(await fs.readFile(file, "utf8"));
	sources.push({
		file: path.relative(source, file).split(path.sep).join("/"),
		slug: data.slug ?? path.basename(file).replace(/\.mdx?$/, ""),
		title: data.title,
		published: data.published,
		draft: data.draft === true,
	});
}
const pdfs = [];
for (const file of (await filesUnder(path.join(source, "public"))).filter(
	(file) => file.toLowerCase().endsWith(".pdf"),
)) {
	const bytes = await fs.readFile(file);
	pdfs.push({
		url: `/${path.relative(path.join(source, "public"), file).split(path.sep).join("/")}`,
		size: bytes.length,
		sha256: createHash("sha256").update(bytes).digest("hex"),
	});
}
const legacyPages = [];
for (const url of ["/2/", "/3/"]) {
	const tree = parseHtml(
		await fs.readFile(path.join(dist, url, "index.html"), "utf8"),
	);
	const postUrls = [
		...new Set(
			elements(tree, (node) => node.tagName === "a")
				.map((node) => attribute(node, "href"))
				.filter((href) => /^\/posts\/[^/]+\/$/.test(href ?? "")),
		),
	];
	legacyPages.push({ url, postUrls });
}
await fs.mkdir(path.dirname(output), { recursive: true });
await fs.writeFile(
	output,
	`${JSON.stringify({ schemaVersion: 1, capturedAt: new Date().toISOString(), source: "Pre-upgrade production build and committed content; do not regenerate from the upgraded site.", htmlPageCount: htmlFiles.length, posts, pdfs, legacyPages, sources }, null, 2)}\n`,
);
console.log(
	`Captured ${posts.length} post URLs, ${posts.reduce((sum, post) => sum + post.headings.length, 0)} heading anchors and ${pdfs.length} PDF hashes.`,
);
