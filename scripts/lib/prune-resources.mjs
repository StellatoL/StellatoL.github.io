import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadResourcePolicy } from "../../src/utils/resource-policy.mjs";

const hash = (filename) =>
	createHash("sha256").update(fs.readFileSync(filename)).digest("hex");
function inside(root, relative) {
	const filename = path.resolve(root, relative);
	if (!filename.startsWith(`${root}${path.sep}`))
		throw new Error("Resource path escapes build directory");
	return filename;
}
function checked(root, filename) {
	if (fs.lstatSync(root).isSymbolicLink())
		throw new Error("Build directory cannot be a symbolic link");
	const relative = path.relative(root, filename);
	if (
		relative === ".." ||
		relative.startsWith(`..${path.sep}`) ||
		path.isAbsolute(relative)
	)
		throw new Error("Resource path escapes build directory");
	let current = root;
	for (const part of relative.split(path.sep).filter(Boolean)) {
		current = path.join(current, part);
		if (!fs.existsSync(current)) return false;
		if (fs.lstatSync(current).isSymbolicLink())
			throw new Error(
				"Build resources cannot follow symbolic links or junctions",
			);
	}
	const physical = path.relative(
		fs.realpathSync(root),
		fs.realpathSync(filename),
	);
	if (
		physical === ".." ||
		physical.startsWith(`..${path.sep}`) ||
		path.isAbsolute(physical)
	)
		throw new Error("Resource path escapes physical build directory");
	return true;
}
function files(root, directory) {
	if (!fs.existsSync(directory)) return [];
	checked(root, directory);
	return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		const filename = path.join(directory, entry.name);
		if (entry.isSymbolicLink())
			throw new Error("Build resources cannot be symbolic links");
		return entry.isDirectory() ? files(root, filename) : [filename];
	});
}

/** Astro copies public verbatim; deny both canonical paths and renamed copies. */
export function pruneRevokedResources(repo = process.cwd()) {
	const dist = path.resolve(repo, "dist");
	const resources = JSON.parse(
		fs.readFileSync(path.join(repo, "src/data/resources.json"), "utf8"),
	);
	const denied = resources.filter((item) => item.publish === false);
	if (!denied.length) return [];
	const { deniedHashes: hashes, unknownFingerprint } = loadResourcePolicy(repo);
	const canonical = new Set();
	for (const resource of denied) {
		const target = inside(dist, `.${decodeURIComponent(resource.path)}`);
		checked(dist, target);
		canonical.add(target);
	}
	const assets = files(dist, path.join(dist, "notes-assets"));
	if (
		unknownFingerprint &&
		assets.some(
			(file) =>
				/\.pdf$/i.test(file) ||
				fs.readFileSync(file).subarray(0, 1024).includes(Buffer.from("%PDF-")),
		)
	) {
		throw new Error(
			"A revoked PDF has no known fingerprint; restore its original or journal and sync before building",
		);
	}
	const removed = [];
	const targets = [
		...new Set([
			...canonical,
			...assets.filter((file) => hashes.has(hash(file))),
		]),
	].filter((filename) => checked(dist, filename));
	for (const filename of targets) {
		if (!fs.lstatSync(filename).isFile())
			throw new Error("Resource output must be a regular file");
	}
	for (const filename of targets) {
		fs.unlinkSync(filename);
		removed.push(path.relative(dist, filename));
	}
	return removed;
}
