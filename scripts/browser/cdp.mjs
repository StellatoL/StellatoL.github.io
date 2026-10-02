// Dependency-free Chrome DevTools Protocol transport (Node 22 WebSocket).

import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { resolveOutput } from "../lib/site-html.mjs";

export const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const mimeTypes = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript",
	".mjs": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".wasm": "application/wasm",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".webp": "image/webp",
	".pdf": "application/pdf",
	".woff2": "font/woff2",
	".xml": "application/xml",
	".txt": "text/plain",
};

export async function serve(dist) {
	const requests = [];
	const server = http.createServer(async (request, response) => {
		try {
			const url = new URL(request.url, "http://localhost");
			requests.push(url.pathname);
			const filename = await resolveOutput(dist, url.pathname);
			if (!filename) {
				response.writeHead(404);
				response.end("Not found");
				return;
			}
			const bytes = await fs.readFile(filename);
			response.writeHead(200, {
				"Content-Type":
					mimeTypes[path.extname(filename)] ?? "application/octet-stream",
				"Content-Length": bytes.length,
				"Cache-Control": "no-store",
			});
			response.end(request.method === "HEAD" ? undefined : bytes);
		} catch {
			response.writeHead(500);
			response.end("Server error");
		}
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	return {
		origin: `http://127.0.0.1:${server.address().port}`,
		requests,
		close: () =>
			new Promise((resolve) => {
				server.closeAllConnections();
				server.close(resolve);
			}),
	};
}

export class CDP {
	#socket;
	#next = 0;
	#pending = new Map();
	#listeners = new Map();
	constructor(socket) {
		this.#socket = socket;
		socket.addEventListener("message", ({ data }) => {
			const message = JSON.parse(data);
			if (message.id) {
				const entry = this.#pending.get(message.id);
				if (!entry) return;
				clearTimeout(entry.timer);
				this.#pending.delete(message.id);
				message.error
					? entry.reject(new Error(`${entry.method}: ${message.error.message}`))
					: entry.resolve(message.result);
			} else
				for (const callback of this.#listeners.get(message.method) ?? [])
					callback(message.params);
		});
		socket.addEventListener("close", () => {
			for (const entry of this.#pending.values()) {
				clearTimeout(entry.timer);
				entry.reject(new Error("Chrome connection closed"));
			}
			this.#pending.clear();
		});
	}
	static async connect(url) {
		const socket = new WebSocket(url);
		await new Promise((resolve, reject) => {
			socket.addEventListener("open", resolve, { once: true });
			socket.addEventListener("error", reject, { once: true });
		});
		return new CDP(socket);
	}
	send(method, params = {}) {
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				reject(new Error(`CDP timeout: ${method}`));
			}, 20000);
			this.#pending.set(id, { resolve, reject, timer, method });
			this.#socket.send(JSON.stringify({ id, method, params }));
		});
	}
	on(event, callback) {
		if (!this.#listeners.has(event)) this.#listeners.set(event, []);
		this.#listeners.get(event).push(callback);
	}
	waitEvent(event, timeout = 20000) {
		return new Promise((resolve, reject) => {
			const cleanup = () => {
				clearTimeout(timer);
				this.#listeners.set(
					event,
					this.#listeners.get(event).filter((entry) => entry !== callback),
				);
			};
			const callback = (value) => {
				cleanup();
				resolve(value);
			};
			const timer = setTimeout(() => {
				cleanup();
				reject(new Error(`CDP event timeout: ${event}`));
			}, timeout);
			this.on(event, callback);
		});
	}
	async evaluate(expression) {
		const response = await this.send("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
			userGesture: true,
		});
		if (response.exceptionDetails)
			throw new Error(
				response.exceptionDetails.exception?.description ??
					response.exceptionDetails.text,
			);
		return response.result.value;
	}
	async waitFor(expression, timeout = 10000) {
		const deadline = Date.now() + timeout;
		let lastError;
		while (Date.now() < deadline) {
			try {
				if (await this.evaluate(expression)) return;
			} catch (error) {
				lastError = error;
			}
			await delay(80);
		}
		throw new Error(
			`Browser condition timed out: ${expression}${lastError ? ` (${lastError.message})` : ""}`,
		);
	}
	async navigate(url) {
		const loaded = this.waitEvent("Page.loadEventFired");
		await this.send("Page.navigate", { url });
		await loaded;
		await this.waitFor('document.readyState === "complete"');
	}
	async key(key, options = {}) {
		const codes = { Tab: 9, Enter: 13, Escape: 27, k: 75 };
		await this.send("Input.dispatchKeyEvent", {
			type: "keyDown",
			key,
			code: key === "k" ? "KeyK" : key,
			windowsVirtualKeyCode: codes[key],
			...(key === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {}),
			...options,
		});
		await this.send("Input.dispatchKeyEvent", {
			type: "keyUp",
			key,
			code: key === "k" ? "KeyK" : key,
			windowsVirtualKeyCode: codes[key],
			...options,
		});
	}
	close() {
		this.#socket.close();
	}
}

export async function launchChrome(repo) {
	const candidates = [
		process.env.CHROME_PATH,
		"C:/Program Files/Google/Chrome/Application/chrome.exe",
		"C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
		"/usr/bin/google-chrome",
		"/usr/bin/google-chrome-stable",
		"/usr/bin/chromium",
		"/usr/bin/chromium-browser",
	].filter(Boolean);
	let executable;
	for (const candidate of candidates) {
		try {
			await fs.access(candidate);
			executable = candidate;
			break;
		} catch {}
	}
	if (!executable)
		throw new Error(
			"Chrome/Chromium was not found. Set CHROME_PATH to an installed browser; this check does not download packages.",
		);
	const profile = path.join(
		repo,
		".tmp",
		`browser-profile-${process.pid}-${Date.now()}`,
	);
	await fs.mkdir(profile, { recursive: true });
	const args = [
		"--headless=new",
		"--no-sandbox",
		"--disable-gpu",
		"--in-process-gpu",
		"--disable-dev-shm-usage",
		"--disable-extensions",
		"--disable-background-networking",
		"--disable-component-update",
		"--no-first-run",
		"--no-default-browser-check",
		"--remote-debugging-port=0",
		"--remote-debugging-address=127.0.0.1",
		"--remote-allow-origins=http://127.0.0.1",
		`--user-data-dir=${profile}`,
		"about:blank",
	];
	const child = spawn(executable, args, {
		windowsHide: true,
		stdio: ["ignore", "ignore", "pipe"],
	});
	let diagnostics = "";
	child.stderr.on("data", (chunk) => {
		diagnostics = `${diagnostics}${chunk}`.slice(-5000);
	});
	const shutdown = async () => {
		if (child.exitCode === null) child.kill();
		// Chrome profile stays under ignored .tmp for diagnosis; never delete user profiles.
	};
	try {
		let port;
		for (let attempt = 0; attempt < 150; attempt++) {
			if (child.exitCode !== null)
				throw new Error(`Chrome exited (${child.exitCode}). ${diagnostics}`);
			try {
				port = Number(
					(
						await fs.readFile(path.join(profile, "DevToolsActivePort"), "utf8")
					).split("\n")[0],
				);
				if (port) break;
			} catch {}
			await delay(100);
		}
		if (!port)
			throw new Error(`Chrome did not expose DevTools. ${diagnostics}`);
		const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
		const target = targets.find((entry) => entry.type === "page");
		const cdp = await CDP.connect(target.webSocketDebuggerUrl);
		await Promise.all([
			cdp.send("Page.enable"),
			cdp.send("Runtime.enable"),
			cdp.send("Network.enable"),
		]);
		return {
			cdp,
			executable,
			profile,
			close: async () => {
				try {
					await cdp.send("Browser.close");
				} catch {}
				cdp.close();
				await shutdown();
			},
		};
	} catch (error) {
		await shutdown();
		throw error;
	}
}
