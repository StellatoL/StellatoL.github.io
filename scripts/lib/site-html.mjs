import fs from "node:fs/promises";
import path from "node:path";
import { parse } from "parse5";

export async function filesUnder(directory) {
	const entries = await fs.readdir(directory, { withFileTypes: true });
	const groups = await Promise.all(
		entries.map(async (entry) => {
			const filename = path.join(directory, entry.name);
			return entry.isDirectory() ? filesUnder(filename) : [filename];
		}),
	);
	return groups.flat().sort();
}
export const attribute = (node, name) =>
	node?.attrs?.find((attr) => attr.name === name)?.value;
export function elements(root, predicate = () => true) {
	const result = [];
	function visit(node) {
		if (node.tagName && predicate(node)) result.push(node);
		for (const child of node.childNodes ?? []) visit(child);
	}
	visit(root);
	return result;
}
export function textContent(node, omit = new Set()) {
	if (omit.has(node.tagName)) return "";
	return node.nodeName === "#text"
		? node.value
		: (node.childNodes ?? []).map((child) => textContent(child, omit)).join("");
}
export const parseHtml = parse;
export function routeForFile(filename, dist) {
	return `/${path.relative(dist, filename).split(path.sep).join("/")}`.replace(
		/index\.html$/,
		"",
	);
}
export function localReference(value, base, origin) {
	if (!value || /^(?:data|mailto|tel|javascript|blob):/i.test(value))
		return null;
	const url = new URL(value, new URL(base, origin));
	return url.origin === new URL(origin).origin ? url : null;
}
export async function resolveOutput(dist, pathname) {
	let decoded;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	const candidate = path.resolve(dist, `.${decoded}`);
	const relative = path.relative(dist, candidate);
	if (relative.startsWith("..") || path.isAbsolute(relative)) return null;
	for (const filename of [
		candidate,
		path.join(candidate, "index.html"),
		`${candidate}.html`,
	]) {
		try {
			if ((await fs.stat(filename)).isFile()) return filename;
		} catch {}
	}
	return null;
}
