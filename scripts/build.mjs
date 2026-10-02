import { spawnSync } from "node:child_process";
import path from "node:path";
import { pruneRevokedResources } from "./lib/prune-resources.mjs";

function run(file, args = []) {
	const result = spawnSync(process.execPath, [file, ...args], {
		stdio: "inherit",
		windowsHide: true,
		env: {
			...process.env,
			XDG_CACHE_HOME:
				process.env.XDG_CACHE_HOME || path.resolve(".tmp/font-cache"),
		},
	});
	if (result.error) throw result.error;
	if (result.status !== 0) process.exit(result.status ?? 1);
}

run("scripts/generate-assets.mjs");
run("scripts/check-content.mjs");
run("node_modules/astro/astro.js", ["build"]);
pruneRevokedResources();
run("node_modules/pagefind/lib/runner/bin.cjs", ["--site", "dist"]);
