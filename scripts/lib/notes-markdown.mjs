import { parseFragment, serialize } from "parse5";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkStringify from "remark-stringify";
import { unified } from "unified";

const processor = unified()
	.use(remarkParse)
	.use(remarkGfm)
	.use(remarkMath)
	.use(remarkStringify, { fences: true, bullet: "-", listItemIndent: "one" });
const txt = (value) => ({ type: "text", value });
function walk(node, fn) {
	fn(node);
	for (const child of node.children ?? []) walk(child, fn);
}

function uncomment(body) {
	const protectedRanges = [];
	walk(processor.parse(body), (node) => {
		if (["code", "inlineCode", "math", "inlineMath"].includes(node.type))
			protectedRanges.push([
				node.position.start.offset,
				node.position.end.offset,
			]);
	});
	const protectedAt = (index) =>
		protectedRanges.some(([start, end]) => start <= index && index < end);
	let output = "";
	let cursor = 0;
	let hidden = false;
	while (cursor < body.length) {
		if (body.startsWith("%%", cursor) && !protectedAt(cursor)) {
			hidden = !hidden;
			cursor += 2;
			continue;
		}
		if (!hidden) output += body[cursor];
		else if (body[cursor] === "\n") output += "\n";
		cursor++;
	}
	if (hidden) throw new Error("Unclosed Obsidian %% comment");
	return output;
}

function plain(nodes) {
	return (nodes ?? []).map((n) => n.value ?? plain(n.children)).join("");
}

// Inspect destinations without reserializing a legacy article or validating its
// unrelated syntax. HTML parsing also decodes character references in URLs.
export function hasMarkdownTarget(body, predicate) {
	let found = false;
	walk(processor.parse(body), (node) => {
		if (
			["link", "image", "definition"].includes(node.type) &&
			predicate(node.url)
		)
			found = true;
		if (node.type === "html") {
			const inspect = (element) => {
				for (const attr of element.attrs ?? [])
					if (
						["href", "src", "data"].includes(attr.name) &&
						predicate(attr.value)
					)
						found = true;
				for (const child of element.childNodes ?? []) inspect(child);
			};
			inspect(parseFragment(node.value));
		}
		if (node.type === "text") {
			for (const match of node.value.matchAll(
				/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|\{%\s*pdf\s+([^\s]+)\s*%\}/g,
			))
				if (predicate((match[1] ?? match[2]).trim())) found = true;
		}
	});
	return found;
}

export async function transformMarkdown(rawBody, resolve) {
	const body = uncomment(rawBody);
	// Tokenize wiki syntax using AST code positions before GFM parses table pipes
	// or emphasis inside an alias. The tokens have no Markdown punctuation.
	const protectedRanges = [];
	walk(processor.parse(body), (node) => {
		if (
			["code", "inlineCode", "math", "inlineMath", "html"].includes(node.type)
		)
			protectedRanges.push([
				node.position.start.offset,
				node.position.end.offset,
			]);
	});
	let prefix = "NOTESSYNCWIKITOKEN";
	while (body.includes(prefix)) prefix += "X";
	const wikiTokens = [];
	const prepared = body.replace(
		/(!)?\[\[([^\n]+?)\]\]/g,
		(value, embed, target, offset) => {
			if (
				protectedRanges.some(
					([start, end]) => offset < end && offset + value.length > start,
				)
			)
				return value;
			const key = `${prefix}${wikiTokens.length}ENDTOKEN`;
			wikiTokens.push({ embed: !!embed, target });
			return key;
		},
	);
	const tree = processor.parse(prepared);
	const definitions = new Map();
	walk(tree, (node) => {
		if (node.type === "definition")
			definitions.set(node.identifier.toLowerCase(), node);
		if (node.type === "code" && /^dataview(?:js)?$/i.test(node.lang ?? ""))
			throw new Error(
				"Dataview blocks are unsupported; replace them with static content",
			);
	});

	const linked = async (
		target,
		label,
		embed = false,
		title = null,
		explicitLabel = true,
	) => {
		const result = await resolve(target, { embed });
		if (!result.url)
			return txt(
				result.deniedResource
					? "资源暂不可用"
					: explicitLabel && label && label !== target
						? label
						: "未公开笔记",
			);
		if (embed && result.kind === "note")
			throw new Error("Note embeds are unsupported; use a normal note link");
		if (embed && result.kind === "image")
			return { type: "image", url: result.url, alt: label || "", title };
		return {
			type: "link",
			url: result.url,
			title,
			children: [
				txt(
					label ||
						result.title ||
						(result.kind === "pdf" ? "查看 PDF" : target),
				),
			],
		};
	};

	const html = async (value) => {
		// Inline opening/closing tags are separate mdast nodes; retain benign structure.
		if (/^<\/(?:a|span|b|i|em|strong|small|sup|sub|code)>$/i.test(value.trim()))
			return value;
		const fragment = parseFragment(value);
		const allowed = new Set([
			"a",
			"img",
			"iframe",
			"embed",
			"object",
			"p",
			"br",
			"div",
			"span",
			"b",
			"i",
			"em",
			"strong",
			"small",
			"sup",
			"sub",
			"table",
			"thead",
			"tbody",
			"tr",
			"th",
			"td",
			"ul",
			"ol",
			"li",
			"details",
			"summary",
			"blockquote",
			"pre",
			"code",
			"hr",
			"h1",
			"h2",
			"h3",
			"h4",
			"h5",
			"h6",
		]);
		const clean = async (parent, codeExample = false) => {
			const out = [];
			for (const node of parent.childNodes ?? []) {
				if (node.nodeName === "#comment") continue;
				if (node.nodeName === "#text") {
					if (!codeExample && node.value.includes("[["))
						throw new Error(
							"Wiki links inside raw HTML are unsupported; use an HTML href or Markdown link",
						);
					out.push(node);
					continue;
				}
				if (!allowed.has(node.tagName))
					throw new Error(
						`Unsupported HTML element <${node.tagName}>; use Markdown links or images`,
					);
				const attrs = node.attrs ?? [];
				if (
					attrs.some((a) =>
						["srcset", "style", "poster", "background"].includes(a.name),
					)
				)
					throw new Error(
						"Unsupported HTML resource attribute; use a simple src or href",
					);
				const attribute =
					node.tagName === "a"
						? "href"
						: node.tagName === "object"
							? "data"
							: "src";
				const target = attrs.find((a) => a.name === attribute);
				if (target) {
					const result = await resolve(target.value, {
						embed: node.tagName === "img",
					});
					if (!result.url) {
						const label =
							node.tagName === "a"
								? (node.childNodes ?? []).map((n) => n.value ?? "").join("")
								: attrs.find((a) => a.name === "alt")?.value;
						out.push({
							nodeName: "#text",
							value: result.deniedResource
								? "资源暂不可用"
								: label && label !== target.value
									? label
									: "未公开笔记",
							parentNode: parent,
						});
						continue;
					}
					if (["iframe", "embed", "object"].includes(node.tagName)) {
						if (result.kind !== "pdf")
							throw new Error(
								"HTML embedded resources must reference an allowed PDF",
							);
						const replacement = parseFragment("<a>查看 PDF</a>").childNodes[0];
						replacement.attrs = [{ name: "href", value: result.url }];
						replacement.parentNode = parent;
						out.push(replacement);
						continue;
					}
					if (node.tagName === "img" && result.kind !== "image")
						throw new Error("HTML img must reference an allowed image");
					target.value = result.url;
				}
				node.attrs = attrs.filter(
					(a) =>
						[
							"alt",
							"title",
							"width",
							"height",
							"colspan",
							"rowspan",
							"open",
						].includes(a.name) ||
						(node.tagName === "a" && a.name === "href") ||
						(node.tagName === "img" && a.name === "src"),
				);
				await clean(
					node,
					codeExample || ["pre", "code"].includes(node.tagName),
				);
				out.push(node);
			}
			parent.childNodes = out;
		};
		await clean(fragment);
		const result = serialize(fragment);
		// Keep an inline opening tag open so subsequent Markdown text stays inside it.
		const opening = value.match(
			/^<(a|span|b|i|em|strong|small|sup|sub|code)(?:\s[^>]*)?>$/i,
		);
		return opening && fragment.childNodes[0]?.tagName
			? result.replace(new RegExp(`</${opening[1]}>$`, "i"), "")
			: result;
	};

	const transform = async (parent) => {
		const children = [];
		const input = parent.children ?? [];
		for (let i = 0; i < input.length; i++) {
			let node = input[i];
			if (node.type === "definition") continue;
			if (["code", "inlineCode", "math", "inlineMath"].includes(node.type)) {
				children.push(node);
				continue;
			}
			if (node.type === "linkReference" || node.type === "imageReference") {
				const def = definitions.get(node.identifier.toLowerCase());
				if (!def) throw new Error("Unresolved Markdown reference");
				node = {
					...node,
					type: node.type === "linkReference" ? "link" : "image",
					url: def.url,
					title: def.title,
				};
			}
			if (node.type === "link" || node.type === "image") {
				const label = node.type === "image" ? node.alt : plain(node.children);
				const result = await linked(
					node.url,
					label,
					node.type === "image",
					node.title,
					!!label,
				);
				if (result.type === "link" && node.type === "link") {
					result.children = node.children;
					await transform(result);
				}
				children.push(result);
				continue;
			}
			if (node.type === "html") {
				if (/^<a\b[^>]*>$/i.test(node.value)) {
					const closing = input.findIndex(
						(candidate, index) =>
							index > i &&
							candidate.type === "html" &&
							/^<\/a>$/i.test(candidate.value),
					);
					if (closing < 0) throw new Error("Unclosed HTML link");
					const escaped = plain(input.slice(i + 1, closing))
						.replaceAll("&", "&amp;")
						.replaceAll("<", "&lt;")
						.replaceAll(">", "&gt;");
					node = { ...node, value: `${node.value}${escaped}</a>` };
					i = closing;
				}
				children.push({ ...node, value: await html(node.value) });
				continue;
			}
			if (node.type === "text") {
				if (node.value.includes("[["))
					throw new Error(
						"Unsupported or malformed wiki link; use a plain Markdown link",
					);
				const pattern = new RegExp(
					`${prefix}(\\d+)ENDTOKEN|\\{%\\s*pdf\\s+([^\\s]+)\\s*%\\}`,
					"g",
				);
				let index = 0;
				for (const match of node.value.matchAll(pattern)) {
					if (match.index > index)
						children.push(txt(node.value.slice(index, match.index)));
					if (match[2])
						children.push(await linked(match[2], "查看 PDF", false));
					else {
						const wiki = wikiTokens[Number(match[1])];
						const [target, ...aliases] = wiki.target.split("|");
						if (target.includes("#^") || target.startsWith("^"))
							throw new Error(
								"Block references and block embeds are unsupported",
							);
						children.push(
							await linked(
								target.trim(),
								aliases.join("|").trim(),
								wiki.embed,
								null,
								aliases.length > 0,
							),
						);
					}
					index = match.index + match[0].length;
				}
				if (index < node.value.length)
					children.push(txt(node.value.slice(index)));
				continue;
			}
			await transform(node);
			children.push(node);
		}
		parent.children = children;
	};
	await transform(tree);
	// Obsidian callouts become the site's supported GitHub admonition form.
	walk(tree, (node) => {
		if (node.type !== "blockquote") return;
		const start = node.children?.[0]?.children?.[0];
		if (start?.type !== "text") return;
		start.value = start.value.replace(
			/^\[!([\w-]+)\][+-]?(?:[ \t]+([^\n]+))?/,
			(_, type, title) => {
				const names = {
					abstract: "NOTE",
					summary: "NOTE",
					info: "NOTE",
					todo: "NOTE",
					success: "TIP",
					hint: "TIP",
					question: "NOTE",
					help: "NOTE",
					faq: "NOTE",
					failure: "CAUTION",
					fail: "CAUTION",
					missing: "CAUTION",
					danger: "CAUTION",
					error: "CAUTION",
					bug: "CAUTION",
					example: "NOTE",
					quote: "NOTE",
					cite: "NOTE",
				};
				return `[!${names[type.toLowerCase()] ?? (["note", "tip", "important", "warning", "caution"].includes(type.toLowerCase()) ? type.toUpperCase() : "NOTE")}]${title ? `\n${title}` : ""}`;
			},
		);
	});
	return processor
		.stringify(tree)
		.replace(
			/^(> )\\\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\\?\]/gm,
			"$1[!$2]",
		);
}
