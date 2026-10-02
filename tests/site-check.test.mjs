import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { serve } from "../scripts/browser/cdp.mjs";
import { checkSite } from "../scripts/check-site.mjs";

async function fixture(t) {
	const repo = await fs.mkdtemp(path.join(os.tmpdir(), "blog-site-check-"));
	t.after(() => fs.rm(repo, { recursive: true, force: true }));
	const put = async (file, value) => {
		const target = path.join(repo, file);
		await fs.mkdir(path.dirname(target), { recursive: true });
		await fs.writeFile(target, value);
	};
	const json = (file, value) => put(file, JSON.stringify(value));
	await json("src/data/topics.json", [
		{
			slug: "topic",
			title: "Topic",
			description: "Description",
			prerequisites: "None",
			learningPath: ["visible"],
		},
	]);
	await json("src/data/resources.json", []);
	await put(
		"src/content/posts/visible.md",
		"---\ntitle: Visible\npublished: 2025-01-01\ndescription: Example\ntopics: [topic]\nstatus: growing\nkind: note\n---\n## Preserved\n",
	);
	await put(
		"src/content/posts/private.md",
		"---\ntitle: Secret\ndraft: true\n---\nSecret body\n",
	);
	const pdf = Buffer.from("%PDF-original");
	await put("dist/pdfs/original.pdf", pdf);
	await put("dist/og.svg", "<svg/>");
	const page = (route, body = "<h1>Page</h1>") => {
		const legacy = ["/archives/", "/2/", "/3/"].includes(route);
		return `<!doctype html><html><head><title>Example</title><link rel="canonical" href="https://example.com${legacy ? "/archive/" : route}"><meta property="og:image" content="https://example.com/og.svg">${legacy ? '<meta name="robots" content="noindex">' : ""}</head><body>${body}</body></html>`;
	};
	for (const route of [
		"/",
		"/notes/",
		"/topics/",
		"/topics/topic/",
		"/resources/",
		"/about/",
		"/search/",
		"/archive/",
		"/archives/",
		"/categories/",
		"/tags/",
		"/2/",
		"/3/",
	])
		await put(`dist${route}index.html`, page(route));
	await put(
		"dist/404.html",
		page("/404/").replace(
			"</head>",
			'<meta name="robots" content="noindex"></head>',
		),
	);
	const article =
		'<script type="application/ld+json">{"@type":"BlogPosting","headline":"Visible","datePublished":"2025-01-01","author":{"name":"Author"},"image":"https://example.com/og.svg"}</script>';
	await put(
		"dist/posts/visible/index.html",
		page(
			"/posts/visible/",
			`<h1>Visible</h1><h2 id="preserved">Preserved</h2><a href="#preserved">Jump</a>${article}`,
		),
	);
	await json("docs/migration/site-baseline.json", {
		posts: [{ url: "/posts/visible/", headings: [{ id: "preserved" }] }],
		pdfs: [
			{
				url: "/pdfs/original.pdf",
				size: pdf.length,
				sha256: createHash("sha256").update(pdf).digest("hex"),
			},
		],
	});
	return { repo, put, page };
}

test("complete static fixture preserves headings, canonical aliases, and PDF bytes", async (t) => {
	const { repo } = await fixture(t);
	assert.deepEqual((await checkSite(repo)).errors, []);
});
test("site check rejects a lost old anchor even when no current link references it", async (t) => {
	const { repo, put } = await fixture(t);
	const file = path.join(repo, "dist/posts/visible/index.html");
	await put(
		"dist/posts/visible/index.html",
		(await fs.readFile(file, "utf8")).replaceAll("preserved", "renamed"),
	);
	assert.ok(
		(await checkSite(repo)).errors.some((error) =>
			error.includes("legacy heading missing #preserved"),
		),
	);
});
test("site check rejects broken assets, draft exposure, and changed PDF contents", async (t) => {
	const { repo, put, page } = await fixture(t);
	await put(
		"dist/index.html",
		page(
			"/",
			'<h1>Home</h1><img alt="Missing" src="/missing.png"><a href="/posts/private/">Secret</a>',
		),
	);
	await put("dist/posts/private/index.html", page("/posts/private/"));
	await put("dist/pdfs/original.pdf", "%PDF-modified");
	const errors = (await checkSite(repo)).errors;
	for (const expected of [
		"missing src target /missing.png",
		"Unpublished output exists: /posts/private/",
		"unpublished URL leaked: /posts/private/",
		"Legacy PDF changed",
	])
		assert.ok(
			errors.some((error) => error.includes(expected)),
			expected,
		);
});
test("static browser server resolves directory routes and serves Pagefind WASM MIME", async (t) => {
	const { repo, put } = await fixture(t);
	await put("dist/pagefind/test.wasm", Buffer.from([0, 97, 115, 109]));
	const server = await serve(path.join(repo, "dist"));
	t.after(() => server.close());
	assert.equal((await fetch(`${server.origin}/notes/`)).status, 200);
	const wasm = await fetch(`${server.origin}/pagefind/test.wasm`);
	assert.equal(wasm.headers.get("content-type"), "application/wasm");
	assert.equal((await fetch(`${server.origin}/missing/`)).status, 404);
	assert.equal(
		(await fetch(`${server.origin}/%2e%2e%2fsrc/data/topics.json`)).status,
		404,
	);
});
test("withdrawn slugs cannot leak through compressed Pagefind fragments after source deletion", async (t) => {
	const { repo, put } = await fixture(t);
	await put(
		"src/data/publication-state.json",
		JSON.stringify({ withdrawnSlugs: ["withdrawn"] }),
	);
	await put(
		"dist/pagefind/fragment/secret.pf_fragment",
		gzipSync('pagefind_dcd{"url":"/posts/withdrawn/","content":"Private"}'),
	);
	assert.ok(
		(await checkSite(repo)).errors.some((error) =>
			error.includes("unpublished URL leaked: /posts/withdrawn/"),
		),
	);
});
test("resource withdrawal also catches a copied PDF under a different asset URL", async (t) => {
	const { repo, put } = await fixture(t);
	await put(
		"src/data/resources.json",
		JSON.stringify([
			{ id: "original", path: "/pdfs/original.pdf", publish: false },
		]),
	);
	await put(
		"dist/notes-assets/copied.pdf",
		await fs.readFile(path.join(repo, "dist/pdfs/original.pdf")),
	);
	await fs.unlink(path.join(repo, "dist/pdfs/original.pdf"));
	assert.ok(
		(await checkSite(repo)).errors.some((error) =>
			error.includes("Unpublished PDF bytes remain at notes-assets/copied.pdf"),
		),
	);
});
