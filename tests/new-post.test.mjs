import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readNote } from "../scripts/lib/notes-frontmatter.mjs";
import { createPost, parseArgs } from "../scripts/new-post.js";

const script = fileURLToPath(
	new URL("../scripts/new-post.js", import.meta.url),
);

function fixture(t) {
	const base = path.resolve(".tmp");
	fs.mkdirSync(base, { recursive: true });
	const repo = fs.mkdtempSync(path.join(base, "new-post-"));
	fs.mkdirSync(path.join(repo, "src/content/posts"), { recursive: true });
	fs.mkdirSync(path.join(repo, "src/data"), { recursive: true });
	fs.writeFileSync(
		path.join(repo, "src/data/topics.json"),
		JSON.stringify([{ slug: "embedded" }, { slug: "circuits" }]),
	);
	fs.writeFileSync(
		path.join(repo, "src/data/publication-state.json"),
		JSON.stringify({ withdrawnSlugs: ["withdrawn-note"] }),
	);
	t.after(() => {
		assert.equal(path.dirname(path.resolve(repo)), base);
		fs.rmSync(repo, { recursive: true });
	});
	return repo;
}

test("CLI accepts pnpm separators and creates a private draft with safe YAML", (t) => {
	const repo = fixture(t);
	const title = '电路: "输入" # 标题\n---\npublish: true';
	const result = spawnSync(
		process.execPath,
		[
			script,
			"--",
			"safe-note",
			"--topic",
			"embedded",
			"--",
			"--topic",
			"circuits",
			"--title",
			title,
		],
		{ cwd: repo, encoding: "utf8", windowsHide: true },
	);
	assert.equal(result.status, 0, result.stderr);
	const note = readNote(
		fs.readFileSync(path.join(repo, "src/content/posts/safe-note.md"), "utf8"),
	);
	assert.equal(note.error, null);
	assert.equal(note.data.title, title);
	assert.equal(note.data.slug, "safe-note");
	assert.equal(note.data.publish, false);
	assert.equal(note.data.draft, true);
	assert.equal(note.data.lang, "zh_CN");
	assert.equal(note.data.status, "inbox");
	assert.equal(note.data.kind, "note");
	assert.equal(note.data.featured, false);
	assert.match(note.data.published, /^\d{4}-\d{2}-\d{2}$/);
	assert.deepEqual(note.data.topics, ["embedded", "circuits"]);
	for (const key of ["tags", "aliases", "resources"])
		assert.deepEqual(note.data[key], []);
});

test("invalid CLI input fails before writing a file", (t) => {
	const repo = fixture(t);
	for (const args of [
		[],
		["safe-note"],
		["safe-note", "--topic", "missing"],
		["safe-note", "--topic"],
		["safe-note", "--topic", "embedded", "--title"],
		["safe-note", "--topic", "embedded", "--title", " "],
		["safe-note", "--vault", "somewhere"],
		["safe-note", "another-note", "--topic", "embedded"],
	]) {
		const result = spawnSync(process.execPath, [script, ...args], {
			cwd: repo,
			encoding: "utf8",
			windowsHide: true,
		});
		assert.equal(result.status, 1, JSON.stringify(args));
	}
	assert.deepEqual(fs.readdirSync(path.join(repo, "src/content/posts")), []);
});

test("traversal, unsafe filenames and withdrawn slugs cannot create articles", (t) => {
	const repo = fixture(t);
	for (const slug of [
		"../escape",
		"..\\escape",
		"nested/note",
		"C:\\escape",
		"Upper",
		"笔记",
		"note.md",
		"two--hyphens",
		"con",
		"nul",
		"com1",
		"x".repeat(121),
		"withdrawn-note",
	]) {
		assert.throws(
			() => createPost({ slug, topics: ["embedded"] }, repo),
			/slug|filename/i,
		);
	}
	assert.deepEqual(fs.readdirSync(path.join(repo, "src/content/posts")), []);
	assert.equal(fs.existsSync(path.join(repo, "src/content/escape.md")), false);
});

test("existing files and slugs are preserved even under different filenames", (t) => {
	const repo = fixture(t);
	const original = createPost(
		{ slug: "original", topics: ["embedded", "embedded"] },
		repo,
	);
	const before = fs.readFileSync(original, "utf8");
	assert.deepEqual(readNote(before).data.topics, ["embedded"]);
	assert.throws(
		() => createPost({ slug: "original", topics: ["embedded"] }, repo),
		/already exists/,
	);
	assert.equal(fs.readFileSync(original, "utf8"), before);
	fs.renameSync(original, path.join(repo, "src/content/posts/renamed.md"));
	assert.throws(
		() => createPost({ slug: "original", topics: ["embedded"] }, repo),
		/already exists/,
	);
	fs.mkdirSync(path.join(repo, "src/content/posts/bundle"));
	fs.writeFileSync(
		path.join(repo, "src/content/posts/bundle/index.md"),
		"---\ntitle: bundle\n---\n",
	);
	assert.throws(
		() => createPost({ slug: "bundle", topics: ["embedded"] }, repo),
		/already exists/,
	);
});

test("a redirected posts directory cannot write outside the repository content", (t) => {
	const repo = fixture(t);
	const posts = path.join(repo, "src/content/posts");
	const elsewhere = path.join(repo, "elsewhere");
	fs.mkdirSync(elsewhere);
	fs.rmdirSync(posts);
	fs.symlinkSync(
		elsewhere,
		posts,
		process.platform === "win32" ? "junction" : "dir",
	);
	assert.throws(
		() => createPost({ slug: "safe-note", topics: ["embedded"] }, repo),
		/symbolic link/,
	);
	assert.deepEqual(fs.readdirSync(elsewhere), []);
});

test("help performs no writes and title can only be specified once", (t) => {
	const repo = fixture(t);
	const result = spawnSync(process.execPath, [script, "--help"], {
		cwd: repo,
		encoding: "utf8",
		windowsHide: true,
	});
	assert.equal(result.status, 0);
	assert.match(result.stdout, /repository-maintained draft/);
	assert.deepEqual(fs.readdirSync(path.join(repo, "src/content/posts")), []);
	assert.throws(
		() => parseArgs(["note", "--title", "one", "--title", "two"]),
		/only once/,
	);
});
