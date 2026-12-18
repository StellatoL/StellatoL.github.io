import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { findLegacyCandidates } from "../scripts/lib/legacy-match-rules.mjs";
import { readNote, writeNote } from "../scripts/lib/notes-frontmatter.mjs";
import { hash } from "../scripts/lib/notes-sync.mjs";
import { parseArgs, syncNotes } from "../scripts/notes-sync.mjs";

const meta = (slug = "first", extra = {}) => ({
	publish: true,
	slug,
	title: `Title ${slug}`,
	published: "2025-01-01",
	description: "A useful public summary.",
	topics: ["tools-general"],
	...extra,
});
async function fixture(t) {
	const root = await fs.mkdtemp(path.join(os.tmpdir(), "notes-sync-test-"));
	t.after(() => fs.rm(root, { recursive: true, force: true }));
	const repo = path.join(root, "repo");
	const vault = path.join(root, "vault");
	await fs.mkdir(path.join(repo, "src/content/posts"), { recursive: true });
	await fs.mkdir(path.join(repo, "src/data"), { recursive: true });
	await fs.mkdir(vault);
	await fs.writeFile(
		path.join(repo, "src/data/topics.json"),
		JSON.stringify([{ slug: "tools-general" }]),
	);
	await fs.writeFile(path.join(repo, "src/data/resources.json"), "[]");
	const write = async (file, content, base = vault) => {
		const dest = path.join(base, file);
		await fs.mkdir(path.dirname(dest), { recursive: true });
		await fs.writeFile(dest, content);
	};
	const note = (file, data = meta(), body = "# Public body") =>
		write(file, writeNote(data, body));
	const read = (file) => fs.readFile(path.join(repo, file), "utf8");
	const run = (options = {}) =>
		syncNotes({ repo, vault, dryRun: false, ...options });
	return { root, repo, vault, write, note, read, run };
}

test("CLI defaults safe and tolerates pnpm separator", () => {
	assert.deepEqual(parseArgs(["--", "--vault", "vault"]), {
		dryRun: true,
		adopt: [],
		vault: "vault",
	});
	assert.equal(parseArgs(["--vault", "vault", "--apply"]).dryRun, false);
	assert.throws(() => parseArgs(["--apply", "--dry-run"]), /Choose/);
});

test("unselected private notes and malformed teaching YAML never publish; dry run does not write", async (t) => {
	const f = await fixture(t);
	await f.note("Private.md", { title: "Secret", password: "TOPSECRET" });
	await f.write("YAML.md", "---\na: [broken\n---\nSecret example");
	await f.write(
		"src/content/posts/legacy.md",
		writeNote({ title: "Legacy", published: "2020-01-01" }, "Existing"),
		f.repo,
	);
	const result = await f.run({ dryRun: true });
	assert.equal(result.selectedNotes, 0);
	assert.equal(result.legacyRetained, 1);
	assert.equal(result.changes.length, 0);
	await assert.rejects(f.read(".tmp/notes-sync-state.json"), /ENOENT/);
	assert.match(await f.read("src/content/posts/legacy.md"), /Existing/);
	assert.equal(
		readNote("---\na: [broken\n---\nBody").body,
		"---\na: [broken\n---\nBody",
	);
});

test("whitelists metadata, strips private links/comments, converts public links, math and callouts", async (t) => {
	const f = await fixture(t);
	await f.note("Private Name.md", { title: "Private Name" }, "PRIVATE CONTENT");
	await f.note("公开/第二.md", meta("second"), "# A heading");
	await f.note(
		"公开/第一.md",
		meta("first", {
			password: "TOPSECRET",
			categoryPath: ["SECRET DIRECTORY"],
		}),
		[
			"[[Private Name]] [[Private Name|朋友]] [别名](../Private%20Name.md)",
			"[[第二#A heading|跳转]]",
			"%% SECRET COMMENT **hidden**\nsecond line %% visible",
			"$x^2$\n\n$$\ny = x + 1\n$$",
			"> [!warning] 标题\n> 内容",
			"`[[Private Name]] %%example%%`",
			"```md\n[[Private Name]]\n%% example %%\n{% pdf /example.pdf %}\n```",
		].join("\n\n"),
	);
	await f.run();
	const output = await f.read("src/content/posts/first.md");
	const bodyWithoutExamples = output.split("`")[0];
	assert.doesNotMatch(
		bodyWithoutExamples,
		/Private Name|PRIVATE CONTENT|TOPSECRET|SECRET/,
	);
	assert.match(output, /未公开笔记 朋友 别名/);
	assert.match(output, /\/posts\/second\/#a-heading/);
	assert.match(output, /\$x\^2\$/);
	assert.match(output, /> \[!WARNING\]/);
	assert.match(output, /`\[\[Private Name\]\] %%example%%`/);
	assert.match(output, /```md\n\[\[Private Name\]\]\n%% example %%/);
	assert.equal((await f.run()).changes.length, 0);
});

test("source-relative targets take priority, ambiguous basenames fail atomically", async (t) => {
	const f = await fixture(t);
	await f.note("a/Same.md", meta("a"));
	await f.note("b/Same.md", meta("b"));
	await f.note("a/Local.md", meta("first"), "[[Same]]");
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /\/posts\/a\//);
	await f.note("a/Local.md", meta("first"), "still valid");
	await f.note("Root.md", meta("root"), "[[Same]]");
	await assert.rejects(f.run(), /Ambiguous target/);
	assert.match(await f.read("src/content/posts/first.md"), /\/posts\/a\//);
});

test("aliases resolve public targets and Unicode attachments are copied without source names", async (t) => {
	const f = await fixture(t);
	await f.note("定义.md", meta("definition", { aliases: ["定义别名"] }));
	await f.note("第一.md", meta(), "[[定义别名]] ![[附件/机密命名.jpg|示意图]]");
	await f.write("附件/机密命名.jpg", Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
	const result = await f.run();
	const output = await f.read("src/content/posts/first.md");
	assert.match(output, /\/posts\/definition\//);
	assert.match(output, /\/notes-assets\/[a-f0-9]{24}\.jpg/);
	assert.doesNotMatch(output, /机密命名|附件/);
	assert.equal(
		result.changes.filter((c) => c.file.startsWith("public/notes-assets"))
			.length,
		1,
	);
});

test("stable slug keeps identity after source move; missing source and changed vault are conflicts", async (t) => {
	const f = await fixture(t);
	await f.note("Old.md");
	await f.run();
	await fs.mkdir(path.join(f.vault, "new"));
	await fs.rename(
		path.join(f.vault, "Old.md"),
		path.join(f.vault, "new/新名字.md"),
	);
	const result = await f.run();
	assert.equal(result.changes.length, 1);
	assert.equal(result.changes[0].file, ".tmp/notes-sync-state.json");
	await fs.rm(path.join(f.vault, "new/新名字.md"));
	await assert.rejects(f.run(), /source missing/);
	await assert.rejects(f.run({ vault: f.repo }), /Vault binding conflict/);
	assert.match(await f.read("src/content/posts/first.md"), /Public body/);
});

test("missing publish and draft revoke, strip incoming public links and preserve legacy notes", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.note("Two.md", meta("second"), "[[One]] [旧链接](/posts/first/)");
	await f.write(
		"src/content/posts/legacy.md",
		writeNote({ title: "Legacy" }, "[旧链接](/posts/first/)"),
		f.repo,
	);
	await f.run();
	await f.note("One.md", meta("first", { publish: undefined }));
	const result = await f.run();
	assert.deepEqual(result.revoked, ["first"]);
	await assert.rejects(f.read("src/content/posts/first.md"), /ENOENT/);
	assert.doesNotMatch(
		await f.read("src/content/posts/second.md"),
		/\/posts\/first|\[\[One/,
	);
	assert.doesNotMatch(
		await f.read("src/content/posts/legacy.md"),
		/\/posts\/first/,
	);
	assert.deepEqual(
		JSON.parse(await f.read("src/data/publication-state.json")).withdrawnSlugs,
		["first"],
	);
	await f.note("Two.md", meta("second", { draft: true }));
	await f.run();
	await assert.rejects(f.read("src/content/posts/second.md"), /ENOENT/);
});

test("manual output changes and malformed selected metadata abort without partial writes", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.run();
	await f.write("src/content/posts/first.md", "HAND EDIT", f.repo);
	await assert.rejects(f.run(), /output was edited/);
	assert.equal(await f.read("src/content/posts/first.md"), "HAND EDIT");
	const g = await fixture(t);
	await g.note("Good.md");
	await g.write("Bad.md", "---\npublish: true\na: [broken\n---\nBody");
	await assert.rejects(g.run(), /Invalid YAML/);
	await assert.rejects(g.read("src/content/posts/first.md"), /ENOENT/);
});

test("missing/absolute/escaping attachments fail; escaping symlink cannot be copied", async (t) => {
	const f = await fixture(t);
	for (const target of [
		"missing.png",
		"../outside.png",
		"C:\\secret\\image.png",
		"/Users/secret.png",
	]) {
		await f.note("One.md", meta(), `![[${target}]]`);
		await assert.rejects(f.run(), /Missing attachment|escapes|Absolute local/);
	}
	await f.write("outside.png", "SECRET", f.root);
	try {
		await fs.symlink(
			path.join(f.root, "outside.png"),
			path.join(f.vault, "link.png"),
		);
	} catch (e) {
		if (["EPERM", "EACCES"].includes(e.code)) {
			t.diagnostic("File symlink creation unavailable on this Windows account");
			return;
		}
		throw e;
	}
	await f.note("One.md", meta(), "![[link.png]]");
	await assert.rejects(f.run(), /symlink escapes/);
});

test("legacy adoption needs explicit selected candidate and recorded baseline", async (t) => {
	const f = await fixture(t);
	const legacy = writeNote(
		{ title: "Source", published: "2020-01-01" },
		"LEGACY",
	);
	await f.write("src/content/posts/first.md", legacy, f.repo);
	await f.write(
		"docs/migration/legacy-baseline.json",
		JSON.stringify({ notes: [{ slug: "first", sha256: hash(legacy) }] }),
		f.repo,
	);
	await f.note(
		"Source.md",
		meta("first", { published: undefined }),
		"New body",
	);
	await assert.rejects(f.run(), /legacy slug collision/);
	await f.run({ adopt: ["first"] });
	const output = await f.read("src/content/posts/first.md");
	assert.match(output, /2020-01-01/);
	assert.match(output, /New body/);
	const g = await fixture(t);
	await g.write("src/content/posts/first.md", `${legacy}EDIT`, g.repo);
	await g.write(
		"docs/migration/legacy-baseline.json",
		JSON.stringify({ notes: [{ slug: "first", sha256: hash(legacy) }] }),
		g.repo,
	);
	await g.note("Source.md");
	await assert.rejects(
		g.run({ adopt: ["first"] }),
		/unchanged legacy baseline/,
	);
});

test("shared attachments survive one revocation, final revoke cleans only owned files", async (t) => {
	const f = await fixture(t);
	await f.note("One.md", meta(), "![[image.png]]");
	await f.note("Two.md", meta("second"), "![[image.png]]");
	await f.write("image.png", "IMAGE");
	await f.write("public/pdfs/keep.pdf", "OLD PDF", f.repo);
	await f.run();
	const asset = JSON.parse(await f.read(".tmp/notes-sync-state.json")).notes[0]
		.attachments[0];
	await f.note("One.md", meta("first", { publish: false }));
	await f.run();
	assert.equal(await f.read(asset), "IMAGE");
	await f.note("Two.md", meta("second", { publish: null }));
	await f.run();
	await assert.rejects(f.read(asset), /ENOENT/);
	assert.equal(await f.read("public/pdfs/keep.pdf"), "OLD PDF");
});

test("registered PDF and Hexo migrate; resource deny overrides Markdown/wiki/HTML and removes old asset", async (t) => {
	const f = await fixture(t);
	const registry = [
		{ id: "resource", title: "PDF", path: "/pdfs/公开.pdf", publish: true },
	];
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.write("public/pdfs/公开.pdf", "PDF", f.repo);
	await f.note(
		"One.md",
		meta("first", { resources: ["resource"] }),
		'{% pdf /pdfs/公开.pdf %}\n\n[资料](/pdfs/公开.pdf)\n\n<a href="/pdfs/公开.pdf">HTML</a>',
	);
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /查看 PDF/);
	registry[0].publish = false;
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.run();
	const output = await f.read("src/content/posts/first.md");
	assert.match(output, /资源暂不可用/);
	assert.doesNotMatch(output, /公开.pdf|%E5%85%AC/);
	await assert.rejects(f.read("public/pdfs/公开.pdf"), /ENOENT/);
});

test("rejects Dataview, Canvas and note/block embeds, but preserves fenced examples", async (t) => {
	const f = await fixture(t);
	await f.note("Other.md", meta("other"));
	for (const body of [
		"```dataview\nLIST\n```",
		"[[diagram.canvas]]",
		"![[Other]]",
		"[[Other#^block]]",
	]) {
		await f.note("One.md", meta(), body);
		await assert.rejects(f.run(), /unsupported/);
	}
	await f.note("One.md", meta(), "```md\n![[Other]]\n[[diagram.canvas]]\n```");
	await f.run();
});

test("write failure rolls back all outputs, assets and ownership state", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.run();
	const original = await f.read("src/content/posts/first.md");
	const state = await f.read(".tmp/notes-sync-state.json");
	await f.note("One.md", meta(), "Changed");
	await f.note("Two.md", meta("second"), "![[image.png]]");
	await f.write("image.png", "image");
	await assert.rejects(
		f.run({
			beforeWrite: (_c, index) => {
				if (index === 2) throw new Error("simulated disk error");
			},
		}),
		/rolled back/,
	);
	assert.equal(await f.read("src/content/posts/first.md"), original);
	assert.equal(await f.read(".tmp/notes-sync-state.json"), state);
	await assert.rejects(f.read("src/content/posts/second.md"), /ENOENT/);
});

test("wiki aliases with emphasis and table pipes cannot expose private targets", async (t) => {
	const f = await fixture(t);
	await f.note("Private Filename.md", { title: "Secret" });
	await f.note(
		"One.md",
		meta(),
		"[[Private Filename|a *friendly* label]]\n\n| Link | Note |\n| --- | --- |\n| [[Private Filename|Table alias]] | ok |",
	);
	await f.run();
	const output = await f.read("src/content/posts/first.md");
	assert.doesNotMatch(output, /Private Filename|NOTESSYNCWIKI/);
	assert.match(output, /Table alias/);
});

test("HTML links/images/embedded PDFs use public checks and reference definitions are removed", async (t) => {
	const f = await fixture(t);
	await f.note("Private.md", { title: "Secret" });
	await f.note(
		"One.md",
		meta(),
		'<a href="Private.md" title="Private.md">友好文字</a>\n\n[朋友][hidden]\n\n[hidden]: Private.md "Private.md"\n\n<iframe src="/pdfs/book.pdf"></iframe>',
	);
	await f.write(
		"src/data/resources.json",
		JSON.stringify([
			{ id: "book", path: "/pdfs/book.pdf", title: "Book", publish: true },
		]),
		f.repo,
	);
	await f.write("public/pdfs/book.pdf", "PDF", f.repo);
	await f.run();
	const output = await f.read("src/content/posts/first.md");
	assert.doesNotMatch(output, /Private\.md|\[hidden\]|iframe/);
	assert.match(output, /友好文字/);
	assert.match(output, /查看 PDF/);
	await f.note("One.md", meta(), '<img src="Private.md" alt="友好文字">');
	await assert.rejects(f.run(), /Note embeds are unsupported/);
	await f.note("One.md", meta(), '<img srcset="Private.md 2x">');
	await assert.rejects(f.run(), /Unsupported HTML resource/);
	await f.note("One.md", meta(), "<div>[[Private]]</div>");
	await assert.rejects(f.run(), /inside raw HTML are unsupported/);
});

test("resource revocation tracks PDF bytes after a vault rename and across repeat runs", async (t) => {
	const f = await fixture(t);
	const registry = [
		{ id: "book", title: "Book", path: "/pdfs/book.pdf", publish: true },
	];
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.write("public/pdfs/book.pdf", "PDF_BYTES", f.repo);
	await f.write("renamed.pdf", "PDF_BYTES");
	await f.note("One.md", meta(), "![[renamed.pdf#page=2]]");
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /#page=2/);
	registry[0].publish = false;
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /资源暂不可用/);
	assert.equal((await f.run()).changes.length, 0);
	assert.equal(
		(await fs.readdir(path.join(f.repo, "public/notes-assets"))).length,
		0,
	);
});

test("junction escapes are rejected for vault attachments and repository destinations", async (t) => {
	const f = await fixture(t);
	const outside = path.join(f.root, "outside");
	await fs.mkdir(outside);
	await f.write("secret.png", "SECRET", outside);
	try {
		await fs.symlink(
			outside,
			path.join(f.vault, "linked"),
			process.platform === "win32" ? "junction" : "dir",
		);
	} catch (e) {
		if (["EPERM", "EACCES"].includes(e.code)) {
			t.skip("Directory symlinks unavailable");
			return;
		}
		throw e;
	}
	await f.note("One.md", meta(), "![[linked/secret.png]]");
	await assert.rejects(f.run(), /Missing attachment|escapes/);
	await f.note("One.md", meta(), "![[image.png]]");
	await f.write("image.png", "IMAGE");
	await fs.mkdir(path.join(f.repo, "public"), { recursive: true });
	await fs.symlink(
		outside,
		path.join(f.repo, "public/notes-assets"),
		process.platform === "win32" ? "junction" : "dir",
	);
	await assert.rejects(f.run(), /symlink escapes repository/);
	assert.deepEqual(await fs.readdir(outside), ["secret.png"]);
	await assert.rejects(f.read("src/content/posts/first.md"), /ENOENT/);
});

test("reports are local-only and cannot overwrite ownership state", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await assert.rejects(
		f.run({ dryRun: true, report: "docs/report.json" }),
		/local path under/,
	);
	await assert.rejects(
		f.run({ dryRun: true, report: ".tmp/notes-sync-state.json" }),
		/cannot overwrite/,
	);
	await f.run({ dryRun: true, report: ".tmp/report.json" });
	const report = await f.read(".tmp/report.json");
	assert.doesNotMatch(report, /notes-sync-test-/);
	await assert.rejects(f.read("src/content/posts/first.md"), /ENOENT/);
});

test("selected metadata validates real dates and preserves authored timezone timestamps", async (t) => {
	const f = await fixture(t);
	await f.note("One.md", meta("first", { published: "2025-02-30" }));
	await assert.rejects(f.run(), /real calendar date/);
	await f.note(
		"One.md",
		meta("first", {
			published: "2025-01-01T00:00:00+08:00",
			updated: "2025-01-02",
		}),
	);
	await f.run();
	assert.match(
		await f.read("src/content/posts/first.md"),
		/2025-01-01T00:00:00\+08:00/,
	);
	await f.note("One.md", meta("first", { publish: "false" }));
	await assert.rejects(f.run(), /publish must be boolean/);
});

test("existing filename mismatches and unmanaged attachment collisions cannot overwrite files", async (t) => {
	const f = await fixture(t);
	await f.write(
		"src/content/posts/first.md",
		writeNote({ slug: "different", title: "Different" }, "LEGACY"),
		f.repo,
	);
	await f.note("One.md");
	await assert.rejects(f.run(), /filename collides/);
	assert.match(await f.read("src/content/posts/first.md"), /LEGACY/);
	const g = await fixture(t);
	await g.note("One.md", meta(), "![[image.png]]");
	await g.write("image.png", "IMAGE");
	const asset = `public/notes-assets/${hash("IMAGE").slice(0, 24)}.png`;
	await g.write(asset, "IMAGE", g.repo);
	await assert.rejects(g.run(), /unmanaged attachment/);
	assert.equal(await g.read(asset), "IMAGE");
	await assert.rejects(g.read("src/content/posts/first.md"), /ENOENT/);
});

test("Obsidian frontmatter accepts BOM and delimiter whitespace without eating legacy YAML examples", async (t) => {
	const f = await fixture(t);
	const text = writeNote(meta(), "Real body")
		.replace(/^---\n/, "\uFEFF---  \r\n")
		.replace(/\n---\n/, "\n--- \t\r\n");
	await f.write("One.md", text);
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /Real body/);
	const legacy =
		"--- \ntitle: Your Post Title\ndate: YYYY-MM-DD HH:MM:SS\n---\nExample";
	assert.equal(readNote(legacy).body, legacy);
	assert.equal(readNote(legacy).data.publish, undefined);
});

test("resource denial deletes owned bytes even when a preserved code example references them", async (t) => {
	const f = await fixture(t);
	const registry = [
		{ id: "book", title: "Book", path: "/pdfs/book.pdf", publish: true },
	];
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.write("public/pdfs/book.pdf", "PDF_BYTES", f.repo);
	await f.write("renamed.pdf", "PDF_BYTES");
	await f.note("One.md", meta(), "![[renamed.pdf]]");
	await f.run();
	const asset = JSON.parse(await f.read(".tmp/notes-sync-state.json")).notes[0]
		.attachments[0];
	await f.note("One.md", meta(), `![[renamed.pdf]]\n\n\`${asset.slice(6)}\``);
	registry[0].publish = false;
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /资源暂不可用/);
	assert.ok(
		(await f.read("src/content/posts/first.md")).includes(
			`\`${asset.slice(6)}\``,
		),
	);
	await assert.rejects(f.read(asset), /ENOENT/);
	assert.equal((await f.run()).changes.length, 0);
});

test("revocations strip percent-encoded and queried legacy links without rewriting unrelated legacy bodies", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.run();
	const registry = [
		{ id: "book", title: "Book", path: "/pdfs/book.pdf", publish: false },
	];
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.write("public/pdfs/book.pdf", "PDF_BYTES", f.repo);
	const legacy = writeNote(
		{ title: "Legacy" },
		"[article](%2Fposts%2Ffirst%2F?from=index#top)\n\n[book](/pdfs/book.pdf?download=1#page=2)",
	);
	await f.write("src/content/posts/legacy.md", legacy, f.repo);
	const unrelated = writeNote(
		{ title: "Unrelated" },
		"```dataview\nLIST\n```\n\n[other](/posts/other/)",
	);
	await f.write("src/content/posts/unrelated.md", unrelated, f.repo);
	await f.note("One.md", meta("first", { publish: false }));
	await f.run();
	assert.doesNotMatch(
		await f.read("src/content/posts/legacy.md"),
		/%2Fposts|download=1|book\.pdf/,
	);
	assert.equal(await f.read("src/content/posts/unrelated.md"), unrelated);
});

test("a selected slug duplicated by a private source is rejected before the first apply", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.note("Private.md", meta("first", { publish: false }));
	await assert.rejects(f.run(), /ambiguous source identity|Duplicate/);
	await assert.rejects(f.read("src/content/posts/first.md"), /ENOENT/);
});

test("portable filename and report comparisons prevent case-insensitive overwrites", async (t) => {
	const f = await fixture(t);
	await f.write(
		"src/content/posts/FIRST.md",
		writeNote({ slug: "different", title: "Different" }, "LEGACY"),
		f.repo,
	);
	await f.note("One.md");
	await assert.rejects(f.run(), /filename collides/);
	assert.match(await f.read("src/content/posts/FIRST.md"), /LEGACY/);
	const g = await fixture(t);
	await g.note("One.md");
	await g.run();
	const state = await g.read(".tmp/notes-sync-state.json");
	await assert.rejects(
		g.run({ dryRun: true, report: ".tmp/NOTES-SYNC-STATE.json" }),
		/cannot overwrite/,
	);
	assert.equal(await g.read(".tmp/notes-sync-state.json"), state);
});

test("local reports cannot follow an internal junction into public output", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await fs.mkdir(path.join(f.repo, ".tmp"));
	await fs.mkdir(path.join(f.repo, "public"));
	try {
		await fs.symlink(
			path.join(f.repo, "public"),
			path.join(f.repo, ".tmp/reports"),
			process.platform === "win32" ? "junction" : "dir",
		);
	} catch (e) {
		if (["EPERM", "EACCES"].includes(e.code)) {
			t.skip("Directory symlinks unavailable");
			return;
		}
		throw e;
	}
	await assert.rejects(
		f.run({ dryRun: true, report: ".tmp/reports/report.json" }),
		/report.*(?:symlink|local|permitted)/i,
	);
	await assert.rejects(f.read("public/report.json"), /ENOENT/);
});

test("missing ownership journal fails closed for published and revoked sources", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.run();
	const output = await f.read("src/content/posts/first.md");
	await fs.rm(path.join(f.repo, ".tmp/notes-sync-state.json"));
	await assert.rejects(f.run(), /ownership.*missing|missing.*ownership/i);
	await f.note("One.md", meta("first", { publish: false }));
	await assert.rejects(f.run(), /ownership.*missing|missing.*ownership/i);
	assert.equal(await f.read("src/content/posts/first.md"), output);
});

test("local ownership metadata cannot follow a junction into public output", async (t) => {
	const f = await fixture(t);
	await f.note("Private Source Filename.md");
	await fs.mkdir(path.join(f.repo, "public"));
	try {
		await fs.symlink(
			path.join(f.repo, "public"),
			path.join(f.repo, ".tmp"),
			process.platform === "win32" ? "junction" : "dir",
		);
	} catch (e) {
		if (["EPERM", "EACCES"].includes(e.code)) {
			t.skip("Directory symlinks unavailable");
			return;
		}
		throw e;
	}
	await assert.rejects(f.run(), /ownership.*symlink/i);
	assert.deepEqual(await fs.readdir(path.join(f.repo, "public")), []);
});

test("report aliases cannot overwrite the local ownership journal", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.run();
	const state = await f.read(".tmp/notes-sync-state.json");
	try {
		await fs.symlink(
			path.join(f.repo, ".tmp"),
			path.join(f.repo, ".tmp/alias"),
			process.platform === "win32" ? "junction" : "dir",
		);
	} catch (e) {
		if (["EPERM", "EACCES"].includes(e.code)) {
			t.skip("Directory symlinks unavailable");
			return;
		}
		throw e;
	}
	await assert.rejects(
		f.run({ dryRun: true, report: ".tmp/alias/notes-sync-state.json" }),
		/cannot overwrite/,
	);
	assert.equal(await f.read(".tmp/notes-sync-state.json"), state);
});

test("legacy HTML entities and Unicode resource paths obey revocation", async (t) => {
	const f = await fixture(t);
	await f.note("One.md");
	await f.run();
	await f.write(
		"src/data/resources.json",
		JSON.stringify([
			{ id: "book", title: "Book", path: "/pdfs/资料.pdf", publish: false },
		]),
		f.repo,
	);
	await f.write("public/pdfs/资料.pdf", "PDF", f.repo);
	await f.write(
		"src/content/posts/legacy.md",
		writeNote(
			{ title: "Legacy" },
			'<a href="/posts/&#102;irst/">article</a>\n\n[book](/pdfs/资料.pdf)',
		),
		f.repo,
	);
	await f.note("One.md", meta("first", { publish: false }));
	await f.run();
	assert.doesNotMatch(
		await f.read("src/content/posts/legacy.md"),
		/href|\.pdf/,
	);
	assert.match(await f.read("src/content/posts/legacy.md"), /资源暂不可用/);
});

test("resource denial remembers earlier PDF bytes after the registered file changes", async (t) => {
	const f = await fixture(t);
	const registry = [
		{ id: "book", title: "Book", path: "/pdfs/book.pdf", publish: true },
	];
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.write("public/pdfs/book.pdf", "OLD_PDF", f.repo);
	await f.write("renamed.pdf", "OLD_PDF");
	await f.note("One.md", meta(), "![[renamed.pdf]]");
	await f.run();
	await f.write("public/pdfs/book.pdf", "NEW_PDF", f.repo);
	await f.run();
	registry[0].publish = false;
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.run();
	assert.match(await f.read("src/content/posts/first.md"), /资源暂不可用/);
	assert.equal(
		(await fs.readdir(path.join(f.repo, "public/notes-assets"))).length,
		0,
	);
});

test("a missing denied PDF with no recorded fingerprint cannot admit a renamed copy", async (t) => {
	const f = await fixture(t);
	await f.write(
		"src/data/resources.json",
		JSON.stringify([
			{ id: "book", title: "Book", path: "/pdfs/book.pdf", publish: false },
		]),
		f.repo,
	);
	await f.write("renamed.pdf", "PRIVATE_PDF");
	await f.note("One.md", meta(), "![[renamed.pdf]]");
	await assert.rejects(
		f.run(),
		/denied resource.*fingerprint|fingerprint.*denied resource/i,
	);
	await assert.rejects(f.read("src/content/posts/first.md"), /ENOENT/);
});

test("public resource fingerprints retain historical bytes without exposing source metadata", async (t) => {
	const f = await fixture(t);
	const registry = [
		{ id: "book", title: "Book", path: "/pdfs/book.pdf", publish: true },
		{
			id: "private-only",
			title: "Private",
			path: "/pdfs/private.pdf",
			publish: false,
		},
	];
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.write("public/pdfs/book.pdf", "OLD_PDF", f.repo);
	await f.write("public/pdfs/private.pdf", "NEVER_PUBLIC", f.repo);
	await f.note("Confidential Folder/Private Source Name.md");
	await f.run();
	await f.write("public/pdfs/book.pdf", "NEW_PDF", f.repo);
	await f.run();
	registry[0].publish = false;
	await f.write("src/data/resources.json", JSON.stringify(registry), f.repo);
	await f.run();
	const publication = await f.read("src/data/publication-state.json");
	assert.deepEqual(
		JSON.parse(publication).resourceHashHistory.book,
		[hash("OLD_PDF"), hash("NEW_PDF")].sort(),
	);
	assert.equal(
		JSON.parse(publication).resourceHashHistory["private-only"],
		undefined,
	);
	assert.doesNotMatch(
		publication,
		/Confidential|Source Name|vaultHash|lastSourceHash|lastOutputHash|attachments|\/pdfs\//,
	);
	assert.equal((await f.run()).changes.length, 0);
});

test("decoupled legacy match rules disambiguate historical titles and path suffixes", () => {
	const notes = [
		{ relative: "Courses/C++/环境配置.md", data: { title: "环境配置" } },
		{ relative: "Courses/C语言/环境配置.md", data: { title: "环境配置" } },
		{ relative: "Notes/判断和循环.md", data: {} },
	];
	assert.deepEqual(
		findLegacyCandidates(
			{ slug: "huan-jing-pei-zhi", data: { title: "环境配置" } },
			notes,
		).map((n) => n.relative),
		["Courses/C语言/环境配置.md"],
	);
	assert.deepEqual(
		findLegacyCandidates(
			{ slug: "xun-huan-yu-pan-duan", data: { title: "循环与判断" } },
			notes,
		).map((n) => n.relative),
		["Notes/判断和循环.md"],
	);
	assert.equal(
		findLegacyCandidates(
			{ slug: "huan-jing-pei-zhi", data: { title: "环境配置" } },
			notes,
			{},
		).length,
		2,
	);
});
