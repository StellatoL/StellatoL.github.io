import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { test } from "node:test";
import rehypeHeadingLevels, {
	readPublicTargets,
	rehypePublicLinks,
} from "../src/plugins/rehype-heading-levels.mjs";
import {
	collectPostLinks,
	filterPublicHtml,
	filterPublicMarkdown,
	publicationTarget,
} from "../src/utils/public-markdown.mjs";
import { loadResourcePolicy } from "../src/utils/resource-policy.mjs";

const targets = {
	postSlugs: new Set(["source", "public", "other"]),
	resourcePaths: new Set(["/pdfs/公开.pdf"]),
};

test("backlinks include only explicit public links, deduplicate, and ignore code and unused definitions", () => {
	const source =
		'[Public](/posts/public/#part) [again](/posts/public/) [hidden](/posts/private/)\n\n[other][reference]\n\n[reference]: /posts/other/\n[unused]: /posts/unused/\n\n`[example](/posts/example/)`\n\n```md\n[code](/posts/code/)\n```\n\n<a href="/posts/public/">HTML</a>\n\n/posts/unused/';
	assert.deepEqual(
		collectPostLinks(
			source,
			"source",
			new Set([...targets.postSlugs, "unused", "example", "code"]),
		),
		["public", "other"],
	);
});

test("same-site absolute and encoded links resolve, external lookalikes do not", () => {
	assert.deepEqual(
		publicationTarget(
			"https://stellatol.github.io/posts/public/?x=1#part",
			"source",
		),
		{ kind: "post", value: "public" },
	);
	assert.deepEqual(publicationTarget("../public/#part", "source"), {
		kind: "post",
		value: "public",
	});
	assert.deepEqual(
		publicationTarget("/pdfs/%E5%85%AC%E5%BC%80.pdf", "source"),
		{ kind: "resource", value: "/pdfs/公开.pdf" },
	);
	assert.equal(
		publicationTarget("https://elsewhere.test/posts/private/", "source"),
		null,
	);
});

test("withdrawn Markdown targets become readable text and definitions cannot retain hidden URLs", () => {
	const source =
		"[Hidden](/posts/private/) [reference][secret] ![attachment](/pdfs/秘密.pdf) [kept](/posts/public/)\n\n[secret]: /posts/private/\n\n`[example](/posts/private/)`";
	const normalized = filterPublicMarkdown(source, "source", targets);
	assert.ok(normalized.includes("Hidden reference 资源暂不可用"));
	assert.ok(normalized.includes("[kept](/posts/public/)"));
	assert.ok(normalized.includes("`[example](/posts/private/)`"));
	assert.equal(normalized.match(/\/posts\/private\//g)?.length, 1);
	assert.ok(!normalized.includes("/pdfs/秘密.pdf"));
});

test("HTML AST filtering strips only hidden URL attributes and preserves public resources and text", () => {
	const html =
		'<p><a title="keep" href="/posts/private/">Label</a><a href="/posts/public/">public</a><object data="/pdfs/秘密.pdf"></object><a href="/pdfs/%E5%85%AC%E5%BC%80.pdf">PDF</a></p>';
	const filtered = filterPublicHtml(html, "source", targets);
	assert.ok(filtered.includes('title="keep"'));
	assert.ok(filtered.includes(">Label</a>"));
	assert.ok(filtered.includes('href="/posts/public/"'));
	assert.ok(filtered.includes('href="/pdfs/%E5%85%AC%E5%BC%80.pdf"'));
	assert.ok(!filtered.includes("/posts/private/"));
	assert.ok(!filtered.includes("/pdfs/秘密.pdf"));
});

test("heading promotion leaves existing IDs and lower headings intact", () => {
	const tree = {
		type: "root",
		children: [
			{
				type: "element",
				tagName: "h1",
				properties: { id: "historical-anchor" },
				children: [],
			},
			{
				type: "element",
				tagName: "h3",
				properties: { id: "subsection" },
				children: [],
			},
		],
	};
	rehypeHeadingLevels()(tree);
	assert.equal(tree.children[0].tagName, "h2");
	assert.equal(tree.children[0].properties.id, "historical-anchor");
	assert.equal(tree.children[1].tagName, "h3");
});

test("rendered post links respect the same public target set", () => {
	const tree = {
		type: "root",
		children: [
			{
				type: "element",
				tagName: "a",
				properties: { href: "/posts/private/", title: "Label" },
				children: [{ type: "text", value: "Label" }],
			},
		],
	};
	rehypePublicLinks({ targets })(tree, { path: "source.md" });
	assert.equal(tree.children[0].properties.href, undefined);
	assert.equal(tree.children[0].children[0].value, "Label");
});

test("public target discovery excludes drafts and withdrawals while retaining legacy opt-in semantics", () => {
	const base = path.resolve(".tmp");
	mkdirSync(base, { recursive: true });
	const fixture = mkdtempSync(path.join(base, "content-targets-"));
	try {
		const notes = path.join(fixture, "src/content/posts");
		const data = path.join(fixture, "src/data");
		mkdirSync(notes, { recursive: true });
		mkdirSync(data, { recursive: true });
		for (const [slug, extra] of [
			["legacy", ""],
			["draft", "draft: true"],
			["private", "publish: false"],
			["withdrawn", "publish: true"],
		]) {
			writeFileSync(
				path.join(notes, `${slug}.md`),
				`---\nslug: ${slug}\n${extra}\n---\nBody`,
			);
		}
		writeFileSync(
			path.join(data, "publication-state.json"),
			JSON.stringify({ withdrawnSlugs: ["withdrawn"] }),
		);
		writeFileSync(
			path.join(data, "resources.json"),
			JSON.stringify([
				{ path: "/pdfs/public.pdf", publish: true },
				{ path: "/pdfs/private.pdf", publish: false },
			]),
		);
		const result = readPublicTargets(fixture);
		assert.deepEqual([...result.postSlugs], ["legacy"]);
		assert.deepEqual([...result.resourcePaths], ["/pdfs/public.pdf"]);
	} finally {
		assert.equal(path.dirname(path.resolve(fixture)), base);
		rmSync(fixture, { recursive: true });
	}
});

test("resource withdrawal yields clear text in Markdown, HTML, and rendered embeds", () => {
	const markdown =
		'[book](/pdfs/secret.pdf) [ref][book]\n\n[book]: /pdfs/secret.pdf\n\n<a href="/pdfs/secret.pdf">old label</a>';
	const filtered = filterPublicMarkdown(markdown, "source", targets);
	assert.equal(filtered.match(/资源暂不可用/g)?.length, 3);
	assert.doesNotMatch(filtered, /secret\.pdf|old label|<\/a>/);
	assert.equal(
		filterPublicHtml(
			'<object data="/pdfs/secret.pdf"></object>',
			"source",
			targets,
		),
		"资源暂不可用",
	);
	const tree = {
		type: "root",
		children: [
			{
				type: "element",
				tagName: "iframe",
				properties: { src: "/pdfs/secret.pdf" },
				children: [],
			},
		],
	};
	rehypePublicLinks({ targets })(tree, { path: "source.md" });
	assert.deepEqual(tree.children[0].children, [
		{ type: "text", value: "资源暂不可用" },
	]);
	assert.deepEqual(tree.children[0].properties, {});
});

test("real HTML links in pre/code remain subject to privacy filtering while escaped examples survive", () => {
	const html =
		'<pre><a href="/posts/private/">label</a><code>&lt;a href="/posts/private/"&gt;</code></pre>';
	const filtered = filterPublicHtml(html, "source", targets);
	assert.equal(filtered.match(/\/posts\/private\//g)?.length, 1);
	assert.match(filtered, /&lt;a href=/);
	assert.deepEqual(
		collectPostLinks(
			'<pre><a href="/posts/public/">public</a></pre>',
			"source",
			targets.postSlugs,
		),
		["public"],
	);
});

test("automatic URL labels cannot retain withheld URLs", () => {
	assert.equal(
		filterPublicMarkdown(
			"<https://stellatol.github.io/posts/private/>",
			"source",
			targets,
		).trim(),
		"未公开笔记",
	);
	assert.equal(
		filterPublicHtml(
			'<a href="/posts/private/"><b>/posts/private/</b></a>',
			"source",
			targets,
		),
		"未公开笔记",
	);
});

function policyFixture(t) {
	const base = path.resolve(".tmp");
	mkdirSync(base, { recursive: true });
	const root = mkdtempSync(path.join(base, "resource-policy-test-"));
	t.after(() => {
		assert.equal(path.dirname(path.resolve(root)), base);
		rmSync(root, { recursive: true, force: true });
	});
	const repo = path.join(root, "repo");
	const write = (relative, data) => {
		const filename = path.join(repo, relative);
		mkdirSync(path.dirname(filename), { recursive: true });
		writeFileSync(filename, data);
	};
	write(
		"src/data/resources.json",
		JSON.stringify([{ id: "book", path: "/pdfs/book.pdf", publish: false }]),
	);
	return { root, repo, write };
}
const digest = (value) => createHash("sha256").update(value).digest("hex");

test("build-only revocation merges trusted fingerprint sources and filters asset aliases across public surfaces", (t) => {
	const f = policyFixture(t);
	f.write("public/pdfs/book.pdf", "current");
	f.write(
		"src/data/publication-state.json",
		JSON.stringify({
			resourceHashHistory: { book: [digest("public-history")] },
		}),
	);
	f.write(
		".tmp/notes-sync-state.json",
		JSON.stringify({
			resourceHashes: { book: digest("local-latest") },
			resourceHashHistory: { book: [digest("local-history")] },
		}),
	);
	f.write(
		"docs/migration/site-baseline.json",
		JSON.stringify({
			pdfs: [{ url: "/pdfs/book.pdf", sha256: digest("baseline") }],
		}),
	);
	for (const value of [
		"current",
		"public-history",
		"local-latest",
		"local-history",
		"baseline",
	])
		f.write(`public/notes-assets/${value}.pdf`, value);
	f.write("public/notes-assets/allowed.png", "safe image");
	const policy = loadResourcePolicy(f.repo);
	assert.equal(policy.deniedHashes.size, 5);
	assert.equal(policy.deniedPaths.size, 6);
	assert.equal(policy.unknownFingerprint, false);
	assert.equal(
		readFileSync(
			path.join(f.repo, "public/notes-assets/public-history.pdf"),
			"utf8",
		),
		"public-history",
	);
	const options = { ...targets, deniedPaths: policy.deniedPaths };
	const source =
		"[old](/notes-assets/public-history.pdf?download=1#page=2)\n\n`[example](/notes-assets/public-history.pdf)`\n\n![safe](/notes-assets/allowed.png)";
	const markdown = filterPublicMarkdown(source, "source", options);
	assert.match(markdown, /资源暂不可用/);
	assert.match(markdown, /!\[safe\]\(\/notes-assets\/allowed.png\)/);
	assert.equal(
		markdown.match(/\/notes-assets\/public-history\.pdf/g)?.length,
		1,
	);
	const html =
		'<img src="/notes-assets/allowed.png" srcset="/notes-assets/allowed.png 1x, /notes-assets/public-history.pdf 2x"><div style="background: url(\'/notes-assets/baseline.pdf\')">text</div>';
	const filtered = filterPublicHtml(html, "source", options);
	assert.doesNotMatch(filtered, /srcset|style|public-history|baseline/);
	assert.match(filtered, /allowed\.png/);
	const tree = {
		type: "root",
		children: [
			{
				type: "element",
				tagName: "a",
				properties: { href: "/notes-assets/local-latest.pdf" },
				children: [{ type: "text", value: "old" }],
			},
			{
				type: "element",
				tagName: "img",
				properties: {
					src: "/notes-assets/allowed.png",
					srcSet: "/notes-assets/current.pdf 2x",
					style: 'background:url("/notes-assets/baseline.pdf")',
				},
				children: [],
			},
		],
	};
	rehypePublicLinks({ targets: options })(tree, { path: "source.md" });
	assert.equal(tree.children[0].children[0].value, "资源暂不可用");
	assert.deepEqual(tree.children[1].properties, {
		src: "/notes-assets/allowed.png",
	});
});

test("CI without private journal or canonical PDF still denies recorded historical aliases", (t) => {
	const f = policyFixture(t);
	f.write(
		"src/data/publication-state.json",
		JSON.stringify({
			syncStateRequired: true,
			resourceHashHistory: { book: [digest("old")] },
		}),
	);
	f.write("public/notes-assets/renamed.pdf", "old");
	const policy = loadResourcePolicy(f.repo);
	assert.equal(policy.unknownFingerprint, false);
	assert.ok(policy.deniedPaths.has("/notes-assets/renamed.pdf"));
	assert.equal(
		existsSync(path.join(f.repo, ".tmp/notes-sync-state.json")),
		false,
	);
});

test("unknown fingerprints fail closed for PDF attachments including renamed extensions", (t) => {
	const f = policyFixture(t);
	f.write("public/notes-assets/misnamed.png", "%PDF-secret");
	assert.throws(() => loadResourcePolicy(f.repo), /no known fingerprint/);
});

test("resource policy rejects attachment-root junction escapes without changing external files", (t) => {
	const f = policyFixture(t);
	f.write("public/pdfs/book.pdf", "denied");
	const outside = path.join(f.root, "outside");
	mkdirSync(outside);
	writeFileSync(path.join(outside, "secret.pdf"), "denied");
	try {
		symlinkSync(
			outside,
			path.join(f.repo, "public/notes-assets"),
			process.platform === "win32" ? "junction" : "dir",
		);
	} catch (error) {
		if (["EPERM", "EACCES"].includes(error.code)) {
			t.skip("Directory symlinks unavailable");
			return;
		}
		throw error;
	}
	assert.throws(() => loadResourcePolicy(f.repo), /escapes|symbolic links/);
	assert.equal(
		readFileSync(path.join(outside, "secret.pdf"), "utf8"),
		"denied",
	);
});

test("CSS escapes cannot disguise denied inline background URLs", () => {
	const options = {
		...targets,
		deniedPaths: new Set(["/notes-assets/hidden.pdf"]),
	};
	const html =
		'<div style="background:u\\72l(\\2f notes-assets\\2f hidden.pdf)">visible</div>';
	assert.doesNotMatch(
		filterPublicHtml(html, "source", options),
		/style|hidden/,
	);
	assert.equal(
		filterPublicHtml(
			'<a style="background:url(/notes-assets/hidden.pdf)" href="/notes-assets/hidden.pdf">old</a><p>Following</p>',
			"source",
			options,
		),
		"资源暂不可用<p>Following</p>",
	);
});
