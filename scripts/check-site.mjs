#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { checkContent } from "./check-content.mjs";
import {
	attribute,
	elements,
	filesUnder,
	localReference,
	parseHtml,
	resolveOutput,
	routeForFile,
	textContent,
} from "./lib/site-html.mjs";

export async function checkSite(repo = process.cwd()) {
	const dist = path.join(repo, "dist");
	const content = await checkContent(repo);
	const errors = [...content.errors];
	const baseline = JSON.parse(
		await fs.readFile(
			path.join(repo, "docs/migration/site-baseline.json"),
			"utf8",
		),
	);
	const files = await filesUnder(dist);
	const pages = new Map();
	for (const filename of files.filter((file) => file.endsWith(".html"))) {
		const raw = await fs.readFile(filename, "utf8");
		const tree = parseHtml(raw);
		const nodes = elements(tree);
		pages.set(filename, {
			raw,
			tree,
			nodes,
			url: routeForFile(filename, dist),
			ids: new Set(nodes.map((node) => attribute(node, "id")).filter(Boolean)),
		});
	}
	const routes = new Map([...pages.values()].map((page) => [page.url, page]));
	const required = [
		"/",
		"/notes/",
		"/topics/",
		"/resources/",
		"/about/",
		"/search/",
		"/archive/",
		"/archives/",
		"/categories/",
		"/tags/",
		"/2/",
		"/3/",
		...content.topics.map((topic) => `/topics/${topic.slug}/`),
	];
	required.push(
		...[...content.posts.values()]
			.filter((post) => post.public)
			.map((post) => `/posts/${post.slug}/`),
	);
	for (const url of required)
		if (!routes.has(url)) errors.push(`Missing required route ${url}`);
	for (const page of pages.values()) {
		const fail = (message) => errors.push(`${page.url}: ${message}`);
		const head = page.nodes.find((node) => node.tagName === "head");
		const meta = (name) =>
			page.nodes.find(
				(node) =>
					node.tagName === "meta" &&
					(attribute(node, "name") === name ||
						attribute(node, "property") === name),
			);
		const canonical = page.nodes.filter(
			(node) =>
				node.tagName === "link" && attribute(node, "rel") === "canonical",
		);
		if (page.nodes.filter((node) => node.tagName === "h1").length !== 1)
			fail("expected exactly one h1");
		if (
			!head ||
			!page.nodes.some(
				(node) => node.tagName === "title" && textContent(node).trim(),
			)
		)
			fail("missing document title");
		if (
			canonical.length !== 1 ||
			!/^https:\/\//.test(attribute(canonical[0], "href") ?? "")
		) {
			fail("expected one absolute HTTPS canonical");
			continue;
		}
		const canonicalUrl = new URL(attribute(canonical[0], "href"));
		const isLegacy = ["/archives/", "/2/", "/3/"].includes(page.url);
		// Astro emits its error document as 404.html while its route URL is /404/.
		const validCanonicalPaths =
			page.url === "/404.html"
				? ["/404/", "/404", "/404.html"]
				: [isLegacy ? "/archive/" : page.url];
		if (!validCanonicalPaths.includes(canonicalUrl.pathname))
			fail(`canonical path is ${canonicalUrl.pathname}`);
		if (
			isLegacy &&
			!/noindex/i.test(attribute(meta("robots"), "content") ?? "")
		)
			fail("legacy alias must be noindex");
		if (
			page.url === "/404.html" &&
			!/noindex/i.test(attribute(meta("robots"), "content") ?? "")
		)
			fail("error document must be noindex");
		const og = attribute(meta("og:image"), "content");
		if (!og || !/^https:\/\//.test(og)) fail("missing absolute og:image");
		else {
			const reference = localReference(og, page.url, canonicalUrl.origin);
			if (reference && !(await resolveOutput(dist, reference.pathname)))
				fail("og:image file does not exist");
		}
		if (/^\/posts\/[^/]+\/$/.test(page.url)) {
			const jsonScripts = page.nodes.filter(
				(node) =>
					node.tagName === "script" &&
					attribute(node, "type") === "application/ld+json",
			);
			const objects = [];
			for (const node of jsonScripts) {
				try {
					const data = JSON.parse(textContent(node));
					objects.push(
						...(Array.isArray(data) ? data : (data["@graph"] ?? [data])),
					);
				} catch {
					fail("invalid JSON-LD");
				}
			}
			const article = objects.find((value) =>
				["BlogPosting", "Article", "TechArticle"].includes(value["@type"]),
			);
			if (
				!article ||
				!article.headline ||
				!article.datePublished ||
				!article.author ||
				!article.image
			)
				fail("missing complete article JSON-LD");
		}
		const prose = textContent(
			page.tree,
			new Set(["script", "style", "pre", "code", "textarea"]),
		);
		if (/!?\[\[[^\]]+\]\]/.test(prose)) fail("visible unconverted wiki link");
		if (/(?:file:\/\/|[A-Z]:[\\/](?:Users|Vault|Obsidian)[\\/])/i.test(prose))
			fail("visible private filesystem path");
		for (const node of page.nodes) {
			for (const key of ["href", "src", "poster", "data"]) {
				const value = attribute(node, key);
				if (!value || (key === "data" && node.tagName !== "object")) continue;
				let reference;
				try {
					reference = localReference(value, page.url, canonicalUrl.origin);
				} catch {
					fail(`invalid ${key}: ${value}`);
					continue;
				}
				if (!reference) continue;
				const target = await resolveOutput(dist, reference.pathname);
				if (!target) {
					fail(`missing ${key} target ${value}`);
					continue;
				}
				if (reference.hash && target.endsWith(".html")) {
					let hash;
					try {
						hash = decodeURIComponent(reference.hash.slice(1));
					} catch {
						fail(`invalid fragment ${value}`);
						continue;
					}
					if (!pages.get(target)?.ids.has(hash) && !hash.startsWith(":~:text="))
						fail(`missing heading target ${value}`);
				}
			}
			if (node.tagName === "img" && attribute(node, "alt") === undefined)
				fail("image missing alt attribute");
		}
	}
	for (const oldPost of baseline.posts) {
		const slug = oldPost.url.split("/")[2];
		if (
			content.withdrawn.has(slug) ||
			(content.posts.has(slug) && !content.posts.get(slug).public)
		)
			continue;
		const page = routes.get(oldPost.url);
		if (!page) {
			errors.push(`Legacy post missing: ${oldPost.url}`);
			continue;
		}
		for (const heading of oldPost.headings)
			if (!page.ids.has(heading.id))
				errors.push(`${oldPost.url}: legacy heading missing #${heading.id}`);
	}
	for (const resource of baseline.pdfs) {
		const registered = content.resources.find(
			(entry) => entry.path === resource.url,
		);
		if (registered?.publish === false) continue;
		const filename = await resolveOutput(dist, resource.url);
		if (!filename) {
			errors.push(`Legacy PDF missing: ${resource.url}`);
			continue;
		}
		const bytes = await fs.readFile(filename);
		if (
			bytes.length !== resource.size ||
			createHash("sha256").update(bytes).digest("hex") !== resource.sha256
		)
			errors.push(`Legacy PDF changed: ${resource.url}`);
	}
	const deniedPdfHashes = new Set(
		baseline.pdfs
			.filter((pdf) =>
				content.resources.some(
					(resource) => resource.path === pdf.url && resource.publish === false,
				),
			)
			.map((pdf) => pdf.sha256),
	);
	if (deniedPdfHashes.size) {
		for (const filename of files.filter((file) => /\.pdf$/i.test(file))) {
			const digest = createHash("sha256")
				.update(await fs.readFile(filename))
				.digest("hex");
			if (deniedPdfHashes.has(digest))
				errors.push(
					`Unpublished PDF bytes remain at ${path.relative(dist, filename).split(path.sep).join("/")}`,
				);
		}
	}
	const deniedUrls = [...content.posts.values()]
		.filter((post) => !post.public)
		.map((post) => `/posts/${post.slug}/`);
	deniedUrls.push(...[...content.withdrawn].map((slug) => `/posts/${slug}/`));
	deniedUrls.push(
		...content.resources
			.filter((resource) => resource.publish === false)
			.map((resource) => resource.path),
	);
	const textOutputs = files.filter((file) =>
		/\.(?:html|xml|json|txt|pf_fragment)$/i.test(file),
	);
	const generatedTexts = await Promise.all(
		textOutputs.map(async (file) => {
			const bytes = await fs.readFile(file);
			return {
				file,
				raw: file.endsWith(".pf_fragment")
					? gunzipSync(bytes).toString("utf8")
					: bytes.toString("utf8"),
			};
		}),
	);
	for (const url of deniedUrls) {
		if (await resolveOutput(dist, url))
			errors.push(`Unpublished output exists: ${url}`);
		for (const { file, raw } of generatedTexts) {
			if ([url, encodeURI(url)].some((value) => raw.includes(value)))
				errors.push(
					`${path.relative(dist, file)}: unpublished URL leaked: ${url}`,
				);
		}
	}
	return {
		errors: [...new Set(errors)],
		pageCount: pages.size,
		postCount: [...routes.keys()].filter((url) => url.startsWith("/posts/"))
			.length,
		baseline,
	};
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	const result = await checkSite();
	if (result.errors.length) {
		console.error(result.errors.join("\n"));
		console.error(`Site check failed: ${result.errors.length} issue(s).`);
		process.exitCode = 1;
	} else
		console.log(
			`Site check passed: ${result.pageCount} pages, ${result.postCount} posts; legacy URLs, ${result.baseline.posts.reduce((sum, post) => sum + post.headings.length, 0)} heading anchors and ${result.baseline.pdfs.length} PDF hashes verified.`,
		);
}
