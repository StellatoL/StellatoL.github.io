import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { pruneRevokedResources } from "../scripts/lib/prune-resources.mjs";

test("build removes revoked PDFs and renamed versions, preserves other attachments", (t) => {
	fs.mkdirSync(".tmp", { recursive: true });
	const root = fs.mkdtempSync(path.resolve(".tmp/prune-test-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const write = (file, value) => {
		const dest = path.join(root, file);
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.writeFileSync(dest, value);
	};
	const oldHash = createHash("sha256").update("old PDF").digest("hex");
	write(
		"src/data/resources.json",
		JSON.stringify([
			{ id: "revoked", path: "/pdfs/course.pdf", publish: false },
		]),
	);
	write(
		"src/data/publication-state.json",
		JSON.stringify({ resourceHashHistory: { revoked: [oldHash] } }),
	);
	write("dist/pdfs/course.pdf", "current PDF");
	write("public/pdfs/course.pdf", "current PDF");
	write("dist/notes-assets/renamed.pdf", "current PDF");
	write("dist/notes-assets/old.pdf", "old PDF");
	write("dist/notes-assets/other.pdf", "unrelated PDF");
	assert.equal(pruneRevokedResources(root).length, 3);
	assert.equal(
		fs.readFileSync(path.join(root, "dist/notes-assets/other.pdf"), "utf8"),
		"unrelated PDF",
	);
	assert.equal(pruneRevokedResources(root).length, 0);
});

test("build refuses ancestor junctions without removing files outside dist", (t) => {
	fs.mkdirSync(".tmp", { recursive: true });
	const root = fs.mkdtempSync(path.resolve(".tmp/prune-test-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, "src/data"), { recursive: true });
	fs.mkdirSync(path.join(root, "dist"));
	fs.mkdirSync(path.join(root, "outside"));
	fs.writeFileSync(
		path.join(root, "src/data/resources.json"),
		JSON.stringify([{ id: "blocked", path: "/pdfs/keep.pdf", publish: false }]),
	);
	fs.writeFileSync(path.join(root, "outside/keep.pdf"), "keep me");
	fs.symlinkSync(
		path.join(root, "outside"),
		path.join(root, "dist/pdfs"),
		process.platform === "win32" ? "junction" : "dir",
	);
	assert.throws(() => pruneRevokedResources(root), /symbolic links|junctions/);
	assert.equal(
		fs.readFileSync(path.join(root, "outside/keep.pdf"), "utf8"),
		"keep me",
	);
});

test("build refuses unknown revoked PDF identity and leaves outputs untouched", (t) => {
	fs.mkdirSync(".tmp", { recursive: true });
	const root = fs.mkdtempSync(path.resolve(".tmp/prune-test-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	fs.mkdirSync(path.join(root, "src/data"), { recursive: true });
	fs.mkdirSync(path.join(root, "dist/notes-assets"), { recursive: true });
	fs.writeFileSync(
		path.join(root, "src/data/resources.json"),
		JSON.stringify([{ id: "gone", path: "/pdfs/gone.pdf", publish: false }]),
	);
	fs.writeFileSync(path.join(root, "dist/notes-assets/unknown.pdf"), "unknown");
	assert.throws(() => pruneRevokedResources(root), /no known fingerprint/);
	assert.ok(fs.existsSync(path.join(root, "dist/notes-assets/unknown.pdf")));
});
