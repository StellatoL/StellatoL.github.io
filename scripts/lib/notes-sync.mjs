import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { slug as headingSlug } from "github-slugger";
import {
	publicMetadata,
	readNote,
	validSlug,
	writeNote,
} from "./notes-frontmatter.mjs";
import { hasMarkdownTarget, transformMarkdown } from "./notes-markdown.mjs";

export const hash = (value) =>
	crypto.createHash("sha256").update(value).digest("hex");
const slash = (value) => value.split(path.sep).join("/");
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const extension = (value) => path.posix.extname(value).toLowerCase();
const images = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);
const allowedAsset = (value) =>
	images.has(extension(value)) || extension(value) === ".pdf";
const inside = (root, file) => {
	const rel = path.relative(root, file);
	return (
		rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
	);
};
const samePortablePath = (left, right) =>
	left.toLowerCase() === right.toLowerCase();
const readOptional = async (file) => {
	try {
		return await fs.readFile(file);
	} catch (e) {
		if (e.code === "ENOENT") return null;
		throw e;
	}
};
const readJson = async (file, fallback) => {
	const bytes = await readOptional(file);
	return bytes ? JSON.parse(bytes) : fallback;
};

async function localOutputPath(repo, relative, label) {
	const absolute = path.resolve(repo, relative);
	const permitted = path.join(repo, ".tmp");
	if (!inside(permitted, absolute))
		throw new Error(`${label} must be a local path under repository .tmp/`);
	let ancestor = path.dirname(absolute);
	while (!(await fs.lstat(ancestor).catch(() => null)))
		ancestor = path.dirname(ancestor);
	const resolved = path.resolve(
		await fs.realpath(ancestor),
		path.relative(ancestor, absolute),
	);
	if (!inside(permitted, resolved))
		throw new Error(
			`${label} symlink must remain under the permitted local .tmp directory`,
		);
	if ((await fs.lstat(absolute).catch(() => null))?.isSymbolicLink())
		throw new Error(`${label} cannot use a symlink file`);
	return resolved;
}

async function inventory(root, prefix = "") {
	const files = [];
	for (const entry of (
		await fs.readdir(path.join(root, prefix), { withFileTypes: true })
	).sort((a, b) => a.name.localeCompare(b.name))) {
		if (entry.name.startsWith(".")) continue;
		const rel = slash(path.join(prefix, entry.name));
		if (entry.isDirectory()) files.push(...(await inventory(root, rel)));
		else files.push(rel);
	}
	return files;
}

async function safeFile(root, relative, label) {
	const absolute = path.resolve(root, relative);
	if (!inside(root, absolute))
		throw new Error(`${label}: path escapes its permitted root`);
	let real;
	try {
		real = await fs.realpath(absolute);
	} catch {
		throw new Error(`${label}: missing file (${relative})`);
	}
	if (!inside(root, real))
		throw new Error(`${label}: symlink escapes its permitted root`);
	if (!(await fs.stat(real)).isFile())
		throw new Error(`${label}: expected a file`);
	return real;
}

function candidatesFor(legacy, notes) {
	const expected =
		legacy.slug === "xun-huan-yu-pan-duan" ? "判断和循环" : legacy.data.title;
	let matches = notes.filter(
		(n) =>
			path.posix.basename(n.relative, ".md") === expected ||
			n.data.title === expected,
	);
	if (legacy.slug === "huan-jing-pei-zhi")
		matches = matches.filter((n) => n.relative.endsWith("/C语言/环境配置.md"));
	return matches;
}

// Atomicity covers every planned file, including the local ownership journal.
// Preflight checks all destinations; originals stay in memory until commit succeeds.
async function applyPlan(repo, changes, beforeWrite) {
	const originals = new Map();
	const madeDirectories = [];
	for (const change of changes) {
		const absolute = path.resolve(repo, change.file);
		if (!inside(repo, absolute)) throw new Error("Unsafe output path");
		let ancestor = path.dirname(absolute);
		while (!(await fs.stat(ancestor).catch(() => null)))
			ancestor = path.dirname(ancestor);
		if (!inside(repo, await fs.realpath(ancestor)))
			throw new Error("Output directory symlink escapes repository");
		const stat = await fs.lstat(absolute).catch(() => null);
		if (stat?.isSymbolicLink() || (stat && !stat.isFile()))
			throw new Error("Output destination is not a regular file");
		originals.set(change.file, await readOptional(absolute));
	}
	try {
		for (const [index, change] of changes.entries()) {
			await beforeWrite?.(change, index);
			const absolute = path.resolve(repo, change.file);
			if (change.content === null) {
				await fs.rm(absolute, { force: true });
				continue;
			}
			const missing = [];
			let parent = path.dirname(absolute);
			while (!(await fs.stat(parent).catch(() => null))) {
				missing.push(parent);
				parent = path.dirname(parent);
			}
			await fs.mkdir(path.dirname(absolute), { recursive: true });
			madeDirectories.push(...missing.reverse());
			const temp = `${absolute}.notes-sync-${crypto.randomUUID()}.tmp`;
			try {
				await fs.writeFile(temp, change.content);
				await fs.rename(temp, absolute);
			} finally {
				await fs.rm(temp, { force: true });
			}
		}
	} catch (error) {
		for (const [file, original] of [...originals.entries()].reverse()) {
			const absolute = path.resolve(repo, file);
			if (original === null) await fs.rm(absolute, { force: true });
			else {
				await fs.mkdir(path.dirname(absolute), { recursive: true });
				await fs.writeFile(absolute, original);
			}
		}
		for (const directory of madeDirectories.reverse())
			await fs.rmdir(directory).catch(() => {});
		throw new Error(
			`Apply failed; all staged files were rolled back: ${error.message}`,
		);
	}
}

export async function syncNotes({
	vault,
	repo = process.cwd(),
	dryRun = true,
	adopt = [],
	report,
	beforeWrite,
} = {}) {
	if (!vault) throw new Error("--vault is required");
	repo = await fs.realpath(repo);
	const vaultRoot = await fs.realpath(vault);
	const vaultHash = hash(
		process.platform === "win32" ? vaultRoot.toLowerCase() : vaultRoot,
	);
	const statePath = ".tmp/notes-sync-state.json";
	const localStatePath = await localOutputPath(
		repo,
		statePath,
		"Local ownership state",
	);
	const savedState = await readJson(path.join(repo, statePath), null);
	const state = savedState ?? { version: 1, vaultHash, notes: [], assets: {} };
	if (
		state.version !== 1 ||
		!Array.isArray(state.notes) ||
		typeof state.assets !== "object"
	)
		throw new Error("Unsupported or invalid sync state");
	if (state.vaultHash !== vaultHash)
		throw new Error(
			"Vault binding conflict: use the original vault; switching vaults never revokes notes",
		);
	const topics = new Set(
		(await readJson(path.join(repo, "src/data/topics.json"), [])).map(
			(t) => t.slug,
		),
	);
	const resourceRows = await readJson(
		path.join(repo, "src/data/resources.json"),
		[],
	);
	const resources = new Map(resourceRows.map((r) => [r.id, r]));
	const resourceByPath = new Map(
		resourceRows.map((r) => [decodeURIComponent(r.path), r]),
	);
	const deniedHashes = new Set();
	const resourceHashes = { ...(state.resourceHashes ?? {}) };
	const resourceHashHistory = { ...(state.resourceHashHistory ?? {}) };
	const unknownDeniedResources = [];
	for (const resource of resourceRows) {
		if (
			!/^\/pdfs\/[^/]+\.pdf$/i.test(resource.path) ||
			typeof resource.publish !== "boolean"
		)
			throw new Error("Invalid resource registry");
		const bytes = await readOptional(path.join(repo, `public${resource.path}`));
		const history = new Set(resourceHashHistory[resource.id] ?? []);
		if (resourceHashes[resource.id]) history.add(resourceHashes[resource.id]);
		if (bytes) resourceHashes[resource.id] = hash(bytes);
		if (resourceHashes[resource.id]) history.add(resourceHashes[resource.id]);
		resourceHashHistory[resource.id] = [...history].sort();
		if (resource.publish === false) {
			for (const digest of history) deniedHashes.add(digest);
			if (!history.size) unknownDeniedResources.push(resource.id);
		}
	}
	const checkPdfDenial = (bytes) => {
		if (deniedHashes.has(hash(bytes))) return true;
		if (unknownDeniedResources.length)
			throw new Error(
				`Cannot verify a denied resource fingerprint (${unknownDeniedResources.join(", ")}); restore the registered original PDF before importing PDF attachments`,
			);
		return false;
	};
	const publicationPath = "src/data/publication-state.json";
	const publication = await readJson(path.join(repo, publicationPath), {
		withdrawnSlugs: [],
	});
	if (publication.syncStateRequired && !savedState)
		throw new Error(
			"Local sync ownership state is missing; restore its backup before publishing or revoking notes",
		);
	const withdrawn = new Set(publication.withdrawnSlugs);
	const baseline = await readJson(
		path.join(repo, "docs/migration/legacy-baseline.json"),
		{ notes: [] },
	);
	const files = await inventory(vaultRoot);
	const notes = [];
	for (const relative of files.filter((f) => extension(f) === ".md")) {
		// Do not traverse a private symlink merely to discover its metadata.
		const absolute = path.join(vaultRoot, relative);
		const real = await fs.realpath(absolute).catch(() => null);
		if (!real || !inside(vaultRoot, real)) continue;
		const raw = await fs.readFile(real, "utf8");
		const parsed = readNote(raw);
		notes.push({ relative, raw, ...parsed });
	}
	const byRelative = new Map(notes.map((n) => [n.relative, n]));
	const selected = [];
	for (const note of notes) {
		const managed = state.notes.some(
			(n) =>
				n.source === note.relative ||
				(note.data.slug && note.data.slug === n.slug),
		);
		if (note.error && (note.declaresPublish || managed))
			throw new Error(`${note.relative}: ${note.error}`);
		if (
			note.data.publish !== undefined &&
			note.data.publish !== null &&
			typeof note.data.publish !== "boolean"
		)
			throw new Error(`${note.relative}: publish must be boolean`);
		if (
			(note.data.publish === true || managed) &&
			note.data.draft !== undefined &&
			typeof note.data.draft !== "boolean"
		)
			throw new Error(`${note.relative}: draft must be boolean`);
		if (note.data.publish === true && note.data.draft !== true)
			selected.push(note);
	}
	const selectedBySlug = new Map();
	for (const note of selected) {
		if (!validSlug(note.data.slug))
			throw new Error(`${note.relative}: explicit stable slug is required`);
		if (selectedBySlug.has(note.data.slug))
			throw new Error(`Duplicate selected slug: ${note.data.slug}`);
		if (
			notes.filter((candidate) => candidate.data.slug === note.data.slug)
				.length > 1
		)
			throw new Error(`${note.data.slug}: ambiguous source identity`);
		selectedBySlug.set(note.data.slug, note);
	}
	const existingFiles = (
		await inventory(path.join(repo, "src/content/posts"))
	).filter((f) => /\.mdx?$/.test(f));
	const existing = new Map();
	for (const file of existingFiles) {
		const raw = await fs.readFile(
			path.join(repo, "src/content/posts", file),
			"utf8",
		);
		const parsed = readNote(raw);
		const slug = parsed.data.slug ?? file.replace(/(?:\/index)?\.mdx?$/, "");
		if (existing.has(slug))
			throw new Error(`Duplicate existing article slug: ${slug}`);
		existing.set(slug, {
			slug,
			file: `src/content/posts/${file}`,
			raw,
			...parsed,
		});
	}
	const managedSlugs = new Set(state.notes.map((n) => n.slug));
	const legacy = [...existing.values()].filter(
		(n) => !managedSlugs.has(n.slug),
	);
	const migration = legacy.map((n) => ({
		slug: n.slug,
		candidates: candidatesFor(n, notes).map((m) => m.relative),
		status:
			candidatesFor(n, notes).length === 1
				? "candidate-only"
				: candidatesFor(n, notes).length
					? "ambiguous"
					: "legacy-source-unavailable",
	}));
	const revocations = [];
	const entrySource = new Map();
	for (const entry of state.notes) {
		if (
			!validSlug(entry.slug) ||
			entry.output !== `src/content/posts/${entry.slug}.md`
		)
			throw new Error("Unsafe managed output in local state");
		const output = existing.get(entry.slug);
		if (
			!output ||
			output.file !== entry.output ||
			hash(output.raw) !== entry.lastOutputHash
		)
			throw new Error(
				`${entry.slug}: generated output was edited or removed; resolve conflict first`,
			);
		const sameSlug = notes.filter((n) => n.data.slug === entry.slug);
		if (sameSlug.length > 1)
			throw new Error(`${entry.slug}: ambiguous source identity`);
		const source = sameSlug[0] ?? byRelative.get(entry.source);
		if (!source)
			throw new Error(
				`${entry.slug}: source missing; restore it before explicitly revoking`,
			);
		if (source.data.slug && source.data.slug !== entry.slug)
			throw new Error(
				`${entry.slug}: stable slug changed; restore it before moving publication`,
			);
		entrySource.set(entry.slug, source);
		if (source.data.publish !== true || source.data.draft === true) {
			revocations.push(entry.slug);
			withdrawn.add(entry.slug);
		}
	}
	for (const slug of selectedBySlug.keys()) withdrawn.delete(slug);
	const adoptSet = new Set(adopt);
	for (const slug of adoptSet) {
		const target = existing.get(slug);
		const source = selectedBySlug.get(slug);
		if (!target || managedSlugs.has(slug) || !source)
			throw new Error(
				`${slug}: adoption requires a selected source and an unmanaged legacy article`,
			);
		if (target.file !== `src/content/posts/${slug}.md`)
			throw new Error(
				`${slug}: legacy output path differs from its slug; migrate its path before adoption`,
			);
		const candidates = candidatesFor(target, notes);
		const expected = baseline.notes.find((n) => n.slug === slug);
		if (
			candidates.length !== 1 ||
			candidates[0] !== source ||
			!expected ||
			hash(target.raw) !== expected.sha256
		)
			throw new Error(
				`${slug}: adoption requires one matching candidate and an unchanged legacy baseline`,
			);
	}
	for (const slug of selectedBySlug.keys()) {
		if (existing.has(slug) && !managedSlugs.has(slug) && !adoptSet.has(slug))
			throw new Error(
				`${slug}: legacy slug collision; review the candidate and explicitly --adopt ${slug}`,
			);
		if (
			[...existing.values()].some(
				(n) =>
					samePortablePath(n.file, `src/content/posts/${slug}.md`) &&
					n.slug !== slug,
			)
		)
			throw new Error(
				`${slug}: output filename collides with a different legacy slug`,
			);
	}
	const publicSlugs = new Set([
		...legacy.filter((n) => n.data.draft !== true).map((n) => n.slug),
		...selectedBySlug.keys(),
	]);
	for (const slug of withdrawn) publicSlugs.delete(slug);
	const selectedByRelative = new Map(selected.map((n) => [n.relative, n]));
	const pendingAssets = new Map();
	const changesByFile = new Map();
	const nextEntries = [];
	const warnings = [];
	const plan = (file, content) =>
		changesByFile.set(
			file,
			content === null
				? null
				: Buffer.isBuffer(content)
					? content
					: Buffer.from(content),
		);

	const resolverFor =
		(source, usedAssets) =>
		async (rawTarget, { embed = false } = {}) => {
			let target;
			try {
				target = decodeURIComponent(rawTarget.trim());
			} catch {
				throw new Error("Invalid URL encoding");
			}
			if (/^(?:https?:|mailto:|tel:)/i.test(target))
				return {
					url: rawTarget,
					kind: images.has(extension(target.split(/[?#]/)[0]))
						? "image"
						: "external",
				};
			if (
				/^(?:[a-z][a-z\d+.-]*:|\\|\/\/)/i.test(target) ||
				Array.from(target).some((character) => character.codePointAt(0) < 32)
			)
				throw new Error(
					"Absolute local paths and unsafe URL schemes are forbidden",
				);
			const separator = target.indexOf("#");
			const fragment = separator < 0 ? "" : target.slice(separator + 1);
			target = (separator < 0 ? target : target.slice(0, separator))
				.split("?")[0]
				.replace(/\\/g, "/");
			if (fragment.startsWith("^") || extension(target) === ".canvas")
				throw new Error("Canvas and block references are unsupported");
			const suffix = fragment ? `#${headingSlug(fragment)}` : "";
			const assetSuffix = fragment ? `#${encodeURI(fragment)}` : "";
			if (!target) return { url: suffix || "#", kind: "note" };
			if (target.startsWith("/posts/")) {
				const slug = target.slice(7).replace(/\/$/, "");
				return publicSlugs.has(slug)
					? { url: `/posts/${slug}/${suffix}`, kind: "note" }
					: {};
			}
			if (
				target.startsWith("/notes-assets/") &&
				state.assets[`public${target}`]
			) {
				const file = `public${target}`;
				if (deniedHashes.has(state.assets[file]))
					return { deniedResource: true };
				const real = await safeFile(repo, file, "Managed attachment");
				const bytes = await fs.readFile(real);
				if (hash(bytes) !== state.assets[file])
					throw new Error("Managed attachment was manually edited");
				if (extension(target) === ".pdf" && checkPdfDenial(bytes))
					return { deniedResource: true };
				pendingAssets.set(file, bytes);
				usedAssets.add(file);
				return {
					url: target + assetSuffix,
					kind: extension(target) === ".pdf" ? "pdf" : "image",
				};
			}
			const registered = resourceByPath.get(target);
			if (registered) {
				if (registered.publish === false) return { deniedResource: true };
				const real = await safeFile(repo, `public${target}`, "Registered PDF");
				if (checkPdfDenial(await fs.readFile(real)))
					return { deniedResource: true };
				return {
					url: encodeURI(target) + assetSuffix,
					kind: "pdf",
					title: registered.title,
				};
			}
			if (target.startsWith("/"))
				throw new Error(
					"Absolute local paths and unregistered public paths are forbidden",
				);
			const relativeTarget = path.posix.normalize(
				path.posix.join(path.posix.dirname(source.relative), target),
			);
			if (relativeTarget === ".." || relativeTarget.startsWith("../"))
				throw new Error("Attachment or note path escapes vault");
			const variants = (p) => (extension(p) ? [p] : [p, `${p}.md`]);
			let matches = variants(relativeTarget).filter((v) => files.includes(v));
			if (!matches.length && target.includes("/"))
				matches = variants(path.posix.normalize(target)).filter((v) =>
					files.includes(v),
				);
			if (!matches.length) {
				const basename = path.posix.basename(target);
				matches = files.filter((f) =>
					variants(basename).includes(path.posix.basename(f)),
				);
				matches.push(
					...notes
						.filter(
							(n) =>
								Array.isArray(n.data.aliases) &&
								n.data.aliases.includes(target),
						)
						.map((n) => n.relative),
				);
			}
			matches = [...new Set(matches)];
			if (matches.length > 1)
				throw new Error(
					`Ambiguous target (${target}); use its source-relative path`,
				);
			if (!matches.length) {
				// Stable public slugs resolve independently of private vault filenames.
				if (!extension(target) && publicSlugs.has(target))
					return { url: `/posts/${target}/${suffix}`, kind: "note" };
				if (allowedAsset(target) || embed)
					throw new Error(`Missing attachment (${target})`);
				return {};
			}
			const relative = matches[0];
			if (extension(relative) === ".md") {
				const publicNote = selectedByRelative.get(relative);
				if (embed)
					throw new Error(
						"Note embeds are unsupported; use a normal note link",
					);
				return publicNote
					? {
							url: `/posts/${publicNote.data.slug}/${suffix}`,
							kind: "note",
							title: publicNote.data.title,
						}
					: {};
			}
			if (!allowedAsset(relative))
				throw new Error(
					"Only PNG, JPEG, WebP, GIF, AVIF and PDF attachments are supported",
				);
			const denied = resourceRows.find(
				(r) =>
					r.publish === false &&
					path.posix.basename(r.path) === path.posix.basename(relative),
			);
			if (denied) return { deniedResource: true };
			const real = await safeFile(vaultRoot, relative, "Attachment");
			const bytes = await fs.readFile(real);
			if (
				deniedHashes.has(hash(bytes)) ||
				(extension(relative) === ".pdf" && checkPdfDenial(bytes))
			)
				return { deniedResource: true };
			const ext = extension(relative);
			const assetPath = `public/notes-assets/${hash(bytes).slice(0, 24)}${ext}`;
			pendingAssets.set(assetPath, bytes);
			usedAssets.add(assetPath);
			return {
				url: assetPath.slice(6) + assetSuffix,
				kind: ext === ".pdf" ? "pdf" : "image",
			};
		};

	for (const source of selected) {
		const slug = source.data.slug;
		const usedAssets = new Set();
		const resolve = resolverFor(source, usedAssets);
		let metadata;
		let body;
		try {
			metadata = publicMetadata(
				source.data,
				topics,
				resources,
				adoptSet.has(slug) ? existing.get(slug).data : {},
			);
			const allowedResources = [];
			for (const id of metadata.resources) {
				const real = await safeFile(
					repo,
					`public${resources.get(id).path}`,
					"Registered PDF",
				);
				if (!checkPdfDenial(await fs.readFile(real))) allowedResources.push(id);
			}
			metadata.resources = allowedResources;
			if (metadata.image) {
				const image = await resolve(metadata.image, { embed: true });
				if (image.url && image.kind !== "image")
					throw new Error("Frontmatter image must reference an allowed image");
				metadata.image = image.url ?? "";
			}
			body = await transformMarkdown(source.body, resolve);
		} catch (error) {
			throw new Error(`${source.relative}: ${error.message}`);
		}
		const output = `src/content/posts/${slug}.md`;
		const text = writeNote(metadata, body);
		plan(output, text);
		nextEntries.push({
			slug,
			source: source.relative,
			output,
			lastSourceHash: hash(source.raw),
			lastOutputHash: hash(text),
			attachments: [...usedAssets].sort(),
		});
	}
	for (const slug of revocations) plan(`src/content/posts/${slug}.md`, null);

	// Legacy ownership is retained. Only links made unavailable by a deliberate
	// revocation are changed, never a private vault candidate's body or metadata.
	const deniedPaths = [
		...resourceRows.filter((r) => r.publish === false).map((r) => r.path),
		...Object.entries(state.assets)
			.filter(([, digest]) => deniedHashes.has(digest))
			.map(([file]) => file.slice(6)),
	];
	if (revocations.length || deniedPaths.length || withdrawn.size) {
		for (const note of legacy.filter((n) => !adoptSet.has(n.slug))) {
			const unavailable = (target) => {
				let decoded;
				try {
					decoded = decodeURIComponent(target);
				} catch {
					return null;
				}
				if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(decoded)) return null;
				const pathname = decodeURIComponent(
					new URL(decoded, `https://notes.invalid/posts/${note.slug}/`)
						.pathname,
				);
				if (deniedPaths.includes(pathname)) return { deniedResource: true };
				const post = pathname.match(/^\/posts\/([^/]+)\/?$/);
				return post && withdrawn.has(post[1]) ? {} : null;
			};
			if (
				!hasMarkdownTarget(note.body, (target) => unavailable(target) !== null)
			)
				continue;
			const rewritten = await transformMarkdown(note.body, async (target) => {
				const result = unavailable(target);
				if (result) return result;
				return {
					url: target,
					kind: images.has(extension(target)) ? "image" : "external",
				};
			});
			plan(note.file, writeNote(note.data, rewritten));
		}
	}
	const allPublishedText =
		[...existing.values()]
			.filter((n) => !revocations.includes(n.slug))
			.map((n) => changesByFile.get(n.file)?.toString() ?? n.raw)
			.join("\n") + [...changesByFile.values()].filter(Boolean).join("\n");
	const nextAssets = {};
	for (const [file, bytes] of pendingAssets) {
		const prior = await readOptional(path.join(repo, file));
		if (prior && !state.assets[file])
			throw new Error(
				"Asset output collision: an existing unmanaged attachment cannot be adopted automatically",
			);
		if (state.assets[file] && prior && hash(prior) !== state.assets[file])
			throw new Error("Managed attachment was manually edited");
		plan(file, bytes);
		nextAssets[file] = hash(bytes);
	}
	for (const [file, lastHash] of Object.entries(state.assets)) {
		if (
			!/^public\/notes-assets\/[a-f0-9]{24}\.(png|jpe?g|webp|gif|avif|pdf)$/.test(
				file,
			)
		)
			throw new Error("Unsafe managed asset state");
		const bytes = await readOptional(path.join(repo, file));
		if (bytes && hash(bytes) !== lastHash)
			throw new Error("Managed attachment was manually edited");
		if (!pendingAssets.has(file)) {
			if (
				!deniedHashes.has(lastHash) &&
				allPublishedText.includes(file.slice(6))
			)
				nextAssets[file] = lastHash;
			else plan(file, null);
		}
	}
	for (const resource of resourceRows.filter((r) => r.publish === false))
		plan(`public${resource.path}`, null);
	const nextState = {
		version: 1,
		vaultHash,
		notes: nextEntries.sort((a, b) => a.slug.localeCompare(b.slug)),
		assets: Object.fromEntries(
			Object.entries(nextAssets).sort(([a], [b]) => a.localeCompare(b)),
		),
		resourceHashes,
		resourceHashHistory,
	};
	// An initial dry run with no selected notes does not bind the vault or create files.
	const needsState =
		!!savedState ||
		selected.length ||
		state.notes.length ||
		Object.keys(state.assets).length ||
		resourceRows.some((r) => r.publish === false);
	if (needsState) plan(statePath, json(nextState));
	const publicResourceHistory = { ...(publication.resourceHashHistory ?? {}) };
	if (needsState) {
		const resourceBaseline = await readJson(
			path.join(repo, "docs/migration/site-baseline.json"),
			{ pdfs: [] },
		);
		for (const resource of resourceRows) {
			const initial = resourceBaseline.pdfs?.find(
				(entry) =>
					decodeURIComponent(entry.url) === decodeURIComponent(resource.path),
			);
			if (
				!resource.publish &&
				!publicResourceHistory[resource.id]?.length &&
				!initial
			)
				continue;
			publicResourceHistory[resource.id] = [
				...new Set([
					...(publicResourceHistory[resource.id] ?? []),
					...(resourceHashHistory[resource.id] ?? []),
					...(initial?.sha256 ? [initial.sha256] : []),
				]),
			].sort();
		}
	}
	const nextPublication = {
		...publication,
		withdrawnSlugs: [...withdrawn].sort(),
		...(needsState
			? { syncStateRequired: true, resourceHashHistory: publicResourceHistory }
			: {}),
	};
	if (JSON.stringify(nextPublication) !== JSON.stringify(publication))
		plan(publicationPath, json(nextPublication));
	const changes = [];
	for (const [file, content] of changesByFile) {
		const current = await readOptional(path.join(repo, file));
		if (
			content === null ? current !== null : !current || !content.equals(current)
		)
			changes.push({ file, content });
	}
	const result = {
		mode: dryRun ? "dry-run" : "apply",
		scannedNotes: notes.length,
		selectedNotes: selected.length,
		legacyRetained: legacy.length - adoptSet.size,
		candidates: migration,
		revoked: revocations,
		adopted: [...adoptSet],
		changes: changes.map(({ file, content }) => ({
			file,
			action: content === null ? "delete" : "write",
		})),
		warnings,
	};
	if (report) {
		const reportPath = path.resolve(repo, report);
		const resolvedReport = await localOutputPath(repo, report, "--report");
		if (samePortablePath(resolvedReport, localStatePath))
			throw new Error("--report cannot overwrite the sync ownership state");
		changes.push({
			file: slash(path.relative(repo, reportPath)),
			content: Buffer.from(json(result)),
		});
	}
	if (!dryRun) await applyPlan(repo, changes, beforeWrite);
	// An explicitly requested local report is the only dry-run write.
	else if (report) await applyPlan(repo, [changes.at(-1)], beforeWrite);
	return result;
}
