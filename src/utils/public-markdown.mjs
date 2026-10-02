import { parseFragment } from "parse5";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

const processor = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkStringify);
export const DEFAULT_SITE = "https://stellatol.github.io";

/** Resolve only local publication targets; external URLs remain external. */
export function publicationTarget(
	value,
	sourceSlug = "",
	site = DEFAULT_SITE,
	deniedPaths = null,
) {
	try {
		const origin = new URL(site).origin;
		const target = new URL(value, `${origin}/posts/${sourceSlug}/`);
		if (target.origin !== origin) return null;
		const pathname = decodeURIComponent(target.pathname).replace(/\/+$/, "");
		if (deniedPaths?.has(pathname))
			return { kind: "resource", value: pathname };
		if (pathname.startsWith("/posts/"))
			return { kind: "post", value: pathname.slice("/posts/".length) };
		if (pathname.startsWith("/pdfs/"))
			return { kind: "resource", value: pathname };
		return null;
	} catch {
		return null;
	}
}

export function isPublicUrl(value, sourceSlug, options) {
	const target = publicationTarget(
		value,
		sourceSlug,
		options.site,
		options.deniedPaths,
	);
	if (!target) return true;
	if (options.deniedPaths?.has(target.value)) return false;
	return target.kind === "post"
		? options.postSlugs.has(target.value)
		: options.resourcePaths.has(target.value);
}

function walk(node, callback) {
	callback(node);
	for (const child of node.children || []) walk(child, callback);
}

function plainText(node) {
	return node.value ?? (node.children || []).map(plainText).join("");
}

function unavailableText(value, label, sourceSlug, options) {
	if (isPublicUrl(value, sourceSlug, options)) return null;
	const target = publicationTarget(
		value,
		sourceSlug,
		options.site,
		options.deniedPaths,
	);
	if (target?.kind === "resource") return "资源暂不可用";
	const labelTarget = publicationTarget(label, sourceSlug, options.site);
	return label === value ||
		(labelTarget?.kind === "post" && labelTarget.value === target?.value)
		? "未公开笔记"
		: null;
}

/** Multi-URL attributes are removed as a unit when any destination is withheld. */
export function hasBlockedResourceAttribute(name, value, sourceSlug, options) {
	let destinations = [];
	if (["srcset", "imagesrcset"].includes(name.toLowerCase()))
		destinations = value.split(",").map((part) => part.trim().split(/\s+/)[0]);
	if (name.toLowerCase() === "style") {
		const decoded = value.replace(
			/\\(?:([a-f\d]{1,6})\s?|([^\r\n]))|\\\r?\n/gi,
			(_match, hex, character) =>
				hex
					? String.fromCodePoint(
							Math.min(Number.parseInt(hex, 16) || 0xfffd, 0x10ffff),
						)
					: (character ?? ""),
		);
		destinations = [
			...decoded.matchAll(/url\s*\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi),
		].map((match) => (match[1] ?? match[2] ?? match[3]).trim());
	}
	return destinations.some(
		(destination) => !isPublicUrl(destination, sourceSlug, options),
	);
}

function htmlLinks(value) {
	const links = [];
	function visit(node) {
		if (["script", "style"].includes(node.tagName)) return;
		if (node.tagName === "a") {
			const href = node.attrs?.find((attribute) => attribute.name === "href");
			if (href) links.push(href.value);
		}
		for (const child of node.childNodes || []) visit(child);
	}
	visit(parseFragment(value));
	return links;
}

/** Explicit Markdown/reference/HTML links only: examples and prose are ignored. */
export function collectPostLinks(
	body,
	sourceSlug,
	publicSlugs,
	site = DEFAULT_SITE,
) {
	const tree = processor.parse(body);
	const definitions = new Map();
	walk(tree, (node) => {
		if (node.type === "definition")
			definitions.set(node.identifier.toUpperCase(), node.url);
	});
	const targets = new Set();
	const add = (value) => {
		const target = publicationTarget(value, sourceSlug, site);
		if (
			target?.kind === "post" &&
			target.value !== sourceSlug &&
			publicSlugs.has(target.value)
		)
			targets.add(target.value);
	};
	walk(tree, (node) => {
		if (node.type === "link") add(node.url);
		if (node.type === "linkReference") {
			const value = definitions.get(node.identifier.toUpperCase());
			if (value) add(value);
		}
		if (node.type === "html") htmlLinks(node.value).forEach(add);
	});
	return [...targets];
}

/** Remove blocked HTML URL attributes using AST source offsets, preserving markup. */
export function filterPublicHtml(html, sourceSlug, options) {
	const tree = parseFragment(html, { sourceCodeLocationInfo: true });
	const edits = [];
	function visit(node) {
		if (["script", "style"].includes(node.tagName)) return;
		for (const attribute of node.attrs || []) {
			if (
				hasBlockedResourceAttribute(
					attribute.name,
					attribute.value,
					sourceSlug,
					options,
				)
			) {
				const location = node.sourceCodeLocation?.attrs?.[attribute.name];
				if (location) edits.push(location);
				continue;
			}
			if (!["href", "src", "data", "poster"].includes(attribute.name)) continue;
			if (isPublicUrl(attribute.value, sourceSlug, options)) continue;
			const replacement = unavailableText(
				attribute.value,
				plainHtmlText(node),
				sourceSlug,
				options,
			);
			if (replacement && node.sourceCodeLocation) {
				edits.push({ ...node.sourceCodeLocation, replacement });
				return;
			}
			const location = node.sourceCodeLocation?.attrs?.[attribute.name];
			if (location) edits.push(location);
		}
		for (const child of node.childNodes || []) visit(child);
	}
	function plainHtmlText(node) {
		return node.value ?? (node.childNodes || []).map(plainHtmlText).join("");
	}
	visit(tree);
	let filtered = html;
	const nonoverlapping = edits.filter(
		(edit) =>
			!edits.some(
				(other) =>
					other !== edit &&
					other.replacement !== undefined &&
					other.startOffset <= edit.startOffset &&
					other.endOffset >= edit.endOffset,
			),
	);
	for (const edit of nonoverlapping.sort(
		(a, b) => b.startOffset - a.startOffset,
	))
		filtered =
			filtered.slice(0, edit.startOffset) +
			(edit.replacement ?? "") +
			filtered.slice(edit.endOffset);
	return filtered;
}

/** Public Markdown for RSS; references to withheld targets become plain text. */
export function filterPublicMarkdown(body, sourceSlug, options) {
	const tree = processor.parse(body);
	const blockedDefinitions = new Map();
	walk(tree, (node) => {
		if (
			node.type === "definition" &&
			!isPublicUrl(node.url, sourceSlug, options)
		)
			blockedDefinitions.set(node.identifier.toUpperCase(), node.url);
	});
	function transform(parent) {
		if (!parent.children) return;
		// Inline HTML anchors arrive as separate opening/text/closing mdast nodes.
		// Replace the complete link so unavailable resources do not leave old labels.
		const merged = [];
		for (let index = 0; index < parent.children.length; index++) {
			const node = parent.children[index];
			if (node.type === "html" && /^<a\b[^>]*>$/i.test(node.value)) {
				const closing = parent.children.findIndex(
					(candidate, offset) =>
						offset > index &&
						candidate.type === "html" &&
						/^<\/a>$/i.test(candidate.value),
				);
				const target = htmlLinks(node.value)[0];
				if (closing > index && target) {
					const label = parent.children
						.slice(index + 1, closing)
						.map(plainText)
						.join("");
					const replacement = unavailableText(
						target,
						label,
						sourceSlug,
						options,
					);
					if (replacement) {
						merged.push({ type: "text", value: replacement });
						index = closing;
						continue;
					}
				}
			}
			merged.push(node);
		}
		parent.children = merged;
		parent.children = parent.children.flatMap((node) => {
			transform(node);
			const blockedUrl =
				["link", "image", "definition"].includes(node.type) &&
				!isPublicUrl(node.url, sourceSlug, options);
			const blockedReference =
				["linkReference", "imageReference"].includes(node.type) &&
				blockedDefinitions.has(node.identifier.toUpperCase());
			if (blockedUrl || blockedReference) {
				if (node.type === "definition") return [];
				const target =
					node.url ?? blockedDefinitions.get(node.identifier.toUpperCase());
				const replacement = unavailableText(
					target,
					node.alt ?? plainText(node),
					sourceSlug,
					options,
				);
				if (replacement) return [{ type: "text", value: replacement }];
				return (
					node.children || [{ type: "text", value: node.alt || "资料暂不可用" }]
				);
			}
			if (node.type === "html")
				node.value = filterPublicHtml(node.value, sourceSlug, options);
			return [node];
		});
	}
	transform(tree);
	return processor.stringify(tree);
}
