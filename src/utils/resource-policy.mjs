import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
function inside(root, filename) {
	const relative = path.relative(root, filename);
	return (
		relative !== ".." &&
		!relative.startsWith(`..${path.sep}`) &&
		!path.isAbsolute(relative)
	);
}
function checkedPath(root, filename) {
	if (!inside(root, filename) || !inside(root, fs.realpathSync(filename)))
		throw new Error("Resource policy path escapes its permitted root");
	if (fs.lstatSync(filename).isSymbolicLink())
		throw new Error("Resource policy cannot follow symbolic links");
	return filename;
}
function readJson(repo, relative, fallback) {
	const filename = path.resolve(repo, relative);
	if (!fs.existsSync(filename)) return fallback;
	return JSON.parse(fs.readFileSync(checkedPath(repo, filename), "utf8"));
}
function readPublic(publicRoot, filename) {
	if (!fs.existsSync(filename)) return null;
	checkedPath(publicRoot, filename);
	if (!fs.statSync(filename).isFile())
		throw new Error("Resource policy expected a regular public file");
	return fs.readFileSync(filename);
}
function assetFiles(publicRoot, directory) {
	if (!fs.existsSync(directory)) return [];
	checkedPath(publicRoot, directory);
	return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const filename = checkedPath(publicRoot, path.join(directory, entry.name));
		return entry.isDirectory() ? assetFiles(publicRoot, filename) : [filename];
	});
}

/** Shared read-only deny policy for article rendering, RSS, and build pruning. */
export function loadResourcePolicy(repo = process.cwd()) {
	const root = fs.realpathSync(repo);
	const publicRoot = path.join(root, "public");
	const resources = readJson(root, "src/data/resources.json", []);
	const denied = resources.filter((resource) => resource.publish === false);
	const deniedPaths = new Set();
	const deniedHashes = new Set();
	if (!denied.length)
		return { deniedPaths, deniedHashes, unknownFingerprint: false };
	const publication = readJson(root, "src/data/publication-state.json", {});
	const journal = readJson(root, ".tmp/notes-sync-state.json", {});
	const baseline = readJson(root, "docs/migration/site-baseline.json", {
		pdfs: [],
	});
	let unknownFingerprint = false;
	for (const resource of denied) {
		const resourcePath = decodeURIComponent(resource.path);
		if (!/^\/pdfs\/[^/\\]+\.pdf$/i.test(resourcePath))
			throw new Error("Invalid denied resource path");
		deniedPaths.add(resourcePath);
		const fingerprints = [
			...(publication.resourceHashHistory?.[resource.id] ?? []),
			...(journal.resourceHashHistory?.[resource.id] ?? []),
			journal.resourceHashes?.[resource.id],
			...(baseline.pdfs ?? [])
				.filter((entry) => decodeURIComponent(entry.url) === resourcePath)
				.map((entry) => entry.sha256),
		].filter(Boolean);
		const bytes = readPublic(
			publicRoot,
			path.resolve(publicRoot, `.${resourcePath}`),
		);
		if (bytes) fingerprints.push(hash(bytes));
		if (!fingerprints.length) unknownFingerprint = true;
		for (const fingerprint of fingerprints) {
			if (
				typeof fingerprint !== "string" ||
				!/^[a-f0-9]{64}$/.test(fingerprint)
			)
				throw new Error("Invalid resource fingerprint");
			deniedHashes.add(fingerprint);
		}
	}
	for (const filename of assetFiles(
		publicRoot,
		path.join(publicRoot, "notes-assets"),
	)) {
		const bytes = readPublic(publicRoot, filename);
		if (
			unknownFingerprint &&
			(/\.pdf$/i.test(filename) ||
				bytes.subarray(0, 1024).includes(Buffer.from("%PDF-")))
		)
			throw new Error(
				"A denied resource has no known fingerprint; restore its original or recorded history before publishing PDF attachments",
			);
		if (deniedHashes.has(hash(bytes)))
			deniedPaths.add(
				`/${path.relative(publicRoot, filename).split(path.sep).join("/")}`,
			);
	}
	return { deniedPaths, deniedHashes, unknownFingerprint };
}
