import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { visit } from "unist-util-visit";
import { parse } from "yaml";
import {
	hasBlockedResourceAttribute,
	isPublicUrl,
	publicationTarget,
} from "../utils/public-markdown.mjs";
import { loadResourcePolicy } from "../utils/resource-policy.mjs";

/** Run after rehype-slug so historical heading IDs remain unchanged. */
export default function rehypeHeadingLevels() {
	return (tree) => {
		visit(tree, "element", (node) => {
			if (node.tagName === "h1") node.tagName = "h2";
		});
	};
}

/** Read every source note so draft/publish decisions also hold during dev. */
export function readPublicTargets(root = process.cwd()) {
	const postsRoot = path.join(root, "src/content/posts");
	const statePath = path.join(root, "src/data/publication-state.json");
	const withdrawn = new Set(
		existsSync(statePath)
			? JSON.parse(readFileSync(statePath, "utf8")).withdrawnSlugs
			: [],
	);
	const postSlugs = new Set();
	const sourceSlugs = new Map();
	function scan(directory) {
		for (const entry of readdirSync(directory, { withFileTypes: true })) {
			const absolute = path.join(directory, entry.name);
			if (entry.isDirectory()) {
				scan(absolute);
				continue;
			}
			if (!/\.mdx?$/.test(entry.name)) continue;
			const source = readFileSync(absolute, "utf8");
			const match = source.match(
				/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/,
			);
			if (!match) throw new Error(`Missing frontmatter: ${absolute}`);
			const data = parse(match[1]);
			const slug =
				data.slug ??
				path
					.relative(postsRoot, absolute)
					.replace(/\\/g, "/")
					.replace(/\.mdx?$/, "");
			sourceSlugs.set(path.resolve(absolute), slug);
			if (data.draft !== true && data.publish !== false && !withdrawn.has(slug))
				postSlugs.add(slug);
		}
	}
	scan(postsRoot);
	const resources = JSON.parse(
		readFileSync(path.join(root, "src/data/resources.json"), "utf8"),
	);
	return {
		postSlugs,
		sourceSlugs,
		deniedPaths: loadResourcePolicy(root).deniedPaths,
		resourcePaths: new Set(
			resources
				.filter((resource) => resource.publish)
				.map((resource) => resource.path),
		),
	};
}

/** Use after slug generation; withheld targets become text with no working URL. */
export function rehypePublicLinks(options = {}) {
	return (tree, file) => {
		const targets = options.targets ?? readPublicTargets(options.root);
		const slug = targets.sourceSlugs?.get(path.resolve(file.path || "")) ?? "";
		visit(tree, "element", (node) => {
			for (const [attribute, value] of Object.entries(node.properties ?? {})) {
				if (
					typeof value === "string" &&
					hasBlockedResourceAttribute(attribute, value, slug, targets)
				)
					delete node.properties[attribute];
			}
			for (const attribute of ["href", "src", "data", "poster"]) {
				const value = node.properties?.[attribute];
				if (typeof value === "string" && !isPublicUrl(value, slug, targets)) {
					const target = publicationTarget(
						value,
						slug,
						targets.site,
						targets.deniedPaths,
					);
					const text = (element) =>
						element.value ?? (element.children ?? []).map(text).join("");
					const label = text(node);
					const labelTarget = publicationTarget(label, slug, targets.site);
					if (
						target?.kind === "resource" ||
						label === value ||
						(labelTarget?.kind === "post" &&
							labelTarget.value === target?.value)
					) {
						node.tagName = "span";
						node.properties = {};
						node.children = [
							{
								type: "text",
								value:
									target?.kind === "resource" ? "资源暂不可用" : "未公开笔记",
							},
						];
						break;
					}
					delete node.properties[attribute];
				}
			}
		});
	};
}
