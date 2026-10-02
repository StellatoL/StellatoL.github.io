import { parseDocument, stringify } from "yaml";

export function readNote(raw) {
	const source = raw.replace(/^\uFEFF/, "");
	const match = source.match(
		/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/,
	);
	if (!match) return { data: {}, body: raw, error: null };
	const doc = parseDocument(match[1], { uniqueKeys: true, maxAliasCount: 20 });
	let data;
	try {
		data = doc.toJS({ maxAliasCount: 20 });
	} catch {
		data = null;
	}
	if (
		doc.errors.length ||
		!data ||
		Array.isArray(data) ||
		typeof data !== "object"
	) {
		// A legacy note can start with a YAML teaching example. Never silently eat it.
		return {
			data: {},
			body: raw,
			error: "Invalid YAML frontmatter",
			declaresPublish: /^publish\s*:/m.test(match[1]),
		};
	}
	// The archived YAML tutorial is a valid YAML mapping, but its placeholder
	// title/date are an example, not the note's own frontmatter.
	if (
		data.publish === undefined &&
		data.title === "Your Post Title" &&
		typeof data.date === "string" &&
		data.date.startsWith("YYYY-MM-DD")
	)
		return { data: {}, body: raw, error: null };
	return { data, body: source.slice(match[0].length), error: null };
}

export const validSlug = (value) =>
	typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const array = (value, key) => {
	if (value === undefined) return [];
	if (
		!Array.isArray(value) ||
		value.some((v) => typeof v !== "string" || !v.trim())
	)
		throw new Error(`${key} must be an array of nonempty strings`);
	return [...new Set(value)];
};
const date = (value, key) => {
	if (
		typeof value !== "string" ||
		!/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value) ||
		!Number.isFinite(Date.parse(value))
	)
		throw new Error(`${key} must be a valid ISO date`);
	if (
		new Date(value.slice(0, 10)).toISOString().slice(0, 10) !==
		value.slice(0, 10)
	)
		throw new Error(`${key} must be a real calendar date`);
	return value;
};

export function publicMetadata(data, topics, resources, legacy = {}) {
	if (!validSlug(data.slug))
		throw new Error("An explicit stable lowercase slug is required");
	if (typeof data.title !== "string" || !data.title.trim())
		throw new Error("title is required");
	if (typeof data.description !== "string" || !data.description.trim())
		throw new Error("A nonempty description is required");
	const topicList = array(data.topics, "topics");
	if (!topicList.length || topicList.some((id) => !topics.has(id)))
		throw new Error("topics must include at least one registered topic");
	const status = data.status ?? "inbox";
	const kind = data.kind ?? "note";
	if (!["inbox", "growing", "reviewed"].includes(status))
		throw new Error("Invalid status");
	if (!["note", "resource"].includes(kind)) throw new Error("Invalid kind");
	if (data.featured !== undefined && typeof data.featured !== "boolean")
		throw new Error("featured must be boolean");
	for (const key of ["image", "category", "lang"])
		if (data[key] !== undefined && typeof data[key] !== "string")
			throw new Error(`${key} must be a string`);
	const resourceIds = array(data.resources, "resources");
	if (resourceIds.some((id) => !resources.has(id)))
		throw new Error("resources contains an unknown resource ID");
	return {
		title: data.title.trim(),
		slug: data.slug,
		published: date(data.published ?? legacy.published, "published"),
		...(data.updated !== undefined
			? { updated: date(data.updated, "updated") }
			: {}),
		draft: false,
		description: data.description.trim(),
		image: data.image ?? "",
		tags: array(data.tags, "tags"),
		category: data.category ?? "",
		lang: data.lang ?? "",
		topics: topicList,
		status,
		kind,
		aliases: array(data.aliases, "aliases"),
		resources: resourceIds.filter((id) => resources.get(id).publish !== false),
		featured: data.featured ?? false,
	};
}

export function writeNote(data, body) {
	return `---\n${stringify(data, { lineWidth: 0 }).trimEnd()}\n---\n\n${body.trim()}\n`;
}
