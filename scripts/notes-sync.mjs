#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncNotes } from "./lib/notes-sync.mjs";

export { syncNotes } from "./lib/notes-sync.mjs";

export function parseArgs(args) {
	const options = { dryRun: true, adopt: [] };
	let mode;
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === "--") continue;
		if (arg === "--help" || arg === "-h") {
			options.help = true;
			continue;
		}
		if (arg === "--dry-run" || arg === "--apply") {
			if (mode && mode !== arg)
				throw new Error("Choose --dry-run or --apply, not both");
			mode = arg;
			options.dryRun = arg !== "--apply";
			continue;
		}
		if (["--vault", "--repo", "--report", "--adopt"].includes(arg)) {
			const value = args[++i];
			if (!value || value.startsWith("--"))
				throw new Error(`${arg} requires a value`);
			if (arg === "--adopt") options.adopt.push(value);
			else options[arg.slice(2)] = value;
			continue;
		}
		throw new Error(`Unknown argument: ${arg}`);
	}
	return options;
}

if (
	process.argv[1] &&
	path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
	try {
		const options = parseArgs(process.argv.slice(2));
		if (options.help)
			console.log(
				"Usage: pnpm notes:sync -- --vault <path> [--dry-run | --apply] [--adopt <slug>] [--report .tmp/report.json]\nDefault: dry run. Never commits or changes the vault.",
			);
		else console.log(JSON.stringify(await syncNotes(options), null, 2));
	} catch (error) {
		// Diagnostics contain relative source paths; never print vault or stack paths.
		const message = error.code
			? `${error.code}: cannot access a required local file; check the vault and repository paths`
			: String(error.message).replace(
					/[A-Za-z]:[\\/][^\n'";]*/g,
					"[local path]",
				);
		console.error(`notes:sync: ${message}`);
		process.exitCode = 1;
	}
}
