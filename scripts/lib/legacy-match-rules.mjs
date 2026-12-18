import path from "node:path";

/**
 * One-time disambiguation rules for matching unmanaged legacy blog posts
 * against historical Obsidian source filenames during explicit adoption.
 * Keep these out of the generic sync engine so they can be retired once
 * legacy posts are adopted.
 */
export const DEFAULT_LEGACY_MATCH_RULES = Object.freeze({
	"xun-huan-yu-pan-duan": {
		title: "判断和循环",
	},
	"huan-jing-pei-zhi": {
		pathSuffix: "/C语言/环境配置.md",
	},
});

export function findLegacyCandidates(
	legacy,
	notes,
	rules = DEFAULT_LEGACY_MATCH_RULES,
) {
	const rule = rules?.[legacy.slug];
	const expectedTitle = rule?.title ?? legacy.data.title;
	let matches = notes.filter(
		(note) =>
			path.posix.basename(note.relative, ".md") === expectedTitle ||
			note.data.title === expectedTitle,
	);
	if (rule?.pathSuffix) {
		matches = matches.filter((note) => note.relative.endsWith(rule.pathSuffix));
	}
	return matches;
}
