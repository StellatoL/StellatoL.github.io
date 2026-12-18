#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { delay, launchChrome, serve } from "./browser/cdp.mjs";
import { checkContent } from "./check-content.mjs";
import { resolveOutput } from "./lib/site-html.mjs";

const repo = process.cwd();
const dist = path.join(repo, "dist");
const output = path.join(repo, ".tmp/audit");
await fs.mkdir(output, { recursive: true });
const report = {
	generatedAt: new Date().toISOString(),
	method:
		"Installed Chrome, native CDP, Node 22; real built Pagefind index; no Playwright dependency.",
	checks: [],
	layouts: [],
	consoleErrors: [],
	networkErrors: [],
	expectedNetworkFailures: [],
	performance: {},
	lighthouse: {
		measured: false,
		reason:
			"Lighthouse is not a project dependency. CDP vitals below are separate measurements, not a Lighthouse score.",
	},
};
const server = await serve(dist);
let browser;
let expectedFailure = false;
let failure;
async function check(name, action) {
	try {
		await action();
		report.checks.push({ name, passed: true });
		console.log(`PASS ${name}`);
	} catch (error) {
		report.checks.push({
			name,
			passed: false,
			error: error.message,
			stack: error.stack,
		});
		failure ??= error;
		console.error(`FAIL ${name}: ${error.message}`);
	}
}
try {
	browser = await launchChrome(repo);
	const { cdp } = browser;
	report.browser = await cdp.send("Browser.getVersion");
	const requestUrls = new Map();
	cdp.on("Network.requestWillBeSent", (event) =>
		requestUrls.set(event.requestId, event.request.url),
	);
	cdp.on("Network.responseReceived", (event) => {
		if (event.response.status >= 400)
			(expectedFailure
				? report.expectedNetworkFailures
				: report.networkErrors
			).push(`${event.response.status}: ${event.response.url}`);
	});
	cdp.on("Network.loadingFailed", (event) => {
		if (!event.canceled)
			(expectedFailure
				? report.expectedNetworkFailures
				: report.networkErrors
			).push(
				`${event.errorText}: ${requestUrls.get(event.requestId) ?? event.requestId}`,
			);
	});
	cdp.on("Runtime.exceptionThrown", (event) => {
		const error =
			event.exceptionDetails.exception?.description ??
			event.exceptionDetails.text;
		(expectedFailure
			? report.expectedNetworkFailures
			: report.consoleErrors
		).push(error);
	});
	cdp.on("Runtime.consoleAPICalled", (event) => {
		if (event.type === "error")
			(expectedFailure
				? report.expectedNetworkFailures
				: report.consoleErrors
			).push(event.args.map((arg) => arg.value ?? arg.description).join(" "));
	});
	const viewport = (width) =>
		cdp.send("Emulation.setDeviceMetricsOverride", {
			width,
			height: width < 768 ? 812 : 900,
			deviceScaleFactor: 1,
			mobile: width < 768,
		});
	const visit = (route) => cdp.navigate(`${server.origin}${route}`);
	const screenshot = async (name) => {
		await cdp.evaluate(
			"Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime)).map(animation => animation.finished.catch(() => {})))",
		);
		const result = await cdp.send("Page.captureScreenshot", {
			format: "png",
			captureBeyondViewport: false,
		});
		await fs.writeFile(
			path.join(output, `${name}.png`),
			Buffer.from(result.data, "base64"),
		);
	};
	const chooseTheme = async (mode) => {
		await cdp.waitFor('document.documentElement.dataset.shellReady === "true"');
		await cdp.evaluate(`(() => {
			const toggle = document.querySelector('[data-theme-toggle]');
			const menu = document.querySelector('[data-theme-menu]');
			if (!toggle || !menu) throw new Error('Missing custom theme switcher');
			if (menu.hidden) toggle.click();
			const opt = menu.querySelector('[data-theme-option="' + ${JSON.stringify(mode)} + '"]');
			if (!opt) throw new Error('Missing theme option: ' + ${JSON.stringify(mode)});
			opt.click();
		})()`);
	};
	const fill = async (selector, value) => {
		await cdp.evaluate(
			`(() => { const input = document.querySelector(${JSON.stringify(selector)}); input.focus(); input.value = ''; input.dispatchEvent(new Event('input', {bubbles: true})); })()`,
		);
		if (value) await cdp.send("Input.insertText", { text: value });
	};
	const clickAt = async (x, y) => {
		for (const type of ["mousePressed", "mouseReleased"])
			await cdp.send("Input.dispatchMouseEvent", {
				type,
				x,
				y,
				button: "left",
				clickCount: 1,
			});
	};
	await check("responsive pages at 375, 768, 1024 and 1440 px", async () => {
		const issues = [];
		for (const width of [375, 768, 1024, 1440]) {
			await viewport(width);
			for (const route of [
				"/",
				"/notes/",
				"/topics/",
				"/topics/c-programming/",
				"/resources/",
				"/archive/",
				"/search/",
				"/about/",
				"/posts/markdown/",
				"/posts/dian-ji-qu-dong/",
				"/posts/gao-shu-bi-ji/",
				"/posts/c-yu-yan-zhi-zhen-zuo-ye/",
			]) {
				await visit(route);
				await cdp.evaluate("document.fonts.ready");
				const layout = await cdp.evaluate(
					`({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, h1: document.querySelectorAll('h1').length, badImages: [...document.images].filter(image => image.complete && image.naturalWidth === 0).map(image => image.src), overflow: [...document.querySelectorAll('body *')].filter(el => {const rect=el.getBoundingClientRect();return rect.width > 0 && (rect.right > innerWidth+1 || rect.left < -1) && getComputedStyle(el).position !== 'fixed';}).slice(0,8).map(el=>el.tagName+'.'+el.className) })`,
				);
				report.layouts.push({ route, viewport: width, ...layout });
				if (layout.scrollWidth > layout.width + 1)
					issues.push(
						`${route} overflows at ${width}px: ${layout.scrollWidth}px; ${layout.overflow.join(", ")}`,
					);
				if (layout.h1 !== 1)
					issues.push(`${route} at ${width}px must have exactly one h1`);
				if (layout.badImages.length)
					issues.push(
						`${route} at ${width}px: failed image requests: ${layout.badImages.join(", ")}`,
					);
				if (
					["/", "/posts/markdown/"].includes(route) &&
					[375, 1440].includes(width)
				)
					await screenshot(`${route === "/" ? "home" : "article"}-${width}`);
			}
		}
		assert.deepEqual(issues, []);
	});
	await check(
		"homepage uses personal tech blog feed with desktop sidebar, real collection counts and cards",
		async () => {
			const content = await checkContent(repo);
			const publicPosts = [...content.posts.values()].filter(
				(post) => post.public,
			);
			const featured = publicPosts.filter(
				(post) => post.data.featured && post.data.status !== "inbox",
			);
			for (const width of [1440, 375]) {
				await viewport(width);
				await visit("/");
				const home = await cdp.evaluate(`(() => {
					const sidebarRect = document.querySelector('.site-sidebar')?.getBoundingClientRect();
					const mainRect = document.querySelector('main').getBoundingClientRect();
					const blocks = [...document.querySelectorAll('main > .home-hero, main > .home-feed-section')].map(element => {
						const rect = element.getBoundingClientRect();
						return {left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom};
					});
					return {
						blocks,
						sidebarVisible: Boolean(sidebarRect && sidebarRect.width > 100 && sidebarRect.right <= mainRect.left + 1),
						headerHeight: document.querySelector('.site-header').getBoundingClientRect().height,
						searchCount: Number(document.querySelector('.home-search').textContent.match(/[0-9]+/)?.[0]),
						topics: [...document.querySelectorAll('.sidebar-topic-list a')].map(link => ({slug: link.pathname.split('/')[2], count: Number.parseInt(link.querySelector('.count-pill').textContent, 10)})),
						featured: [...document.querySelectorAll('[aria-labelledby="featured-title"] [data-note-slug]')].map(note => note.dataset.noteSlug),
						recent: [...document.querySelectorAll('[aria-labelledby="recent-title"] [data-note-slug]')].map(note => note.dataset.noteSlug)
					};
				})()`);
				assert.equal(home.searchCount, publicPosts.length);
				assert.equal(home.topics.length, content.topics.length);
				for (const topic of home.topics)
					assert.equal(
						topic.count,
						publicPosts.filter((post) => post.data.topics.includes(topic.slug))
							.length,
						`${topic.slug}: sidebar collection count must use public source entries`,
					);
				assert.equal(home.featured.length, Math.min(featured.length, 3));
				assert.ok(
					home.featured.every((slug) =>
						featured.some((post) => post.slug === slug),
					),
				);
				assert.ok(home.recent.length >= 6);
				assert.ok(
					Math.abs(home.headerHeight - 56) <= 1,
					"header height is 56px",
				);
				assert.equal(
					home.sidebarVisible,
					width === 1440,
					"desktop shows left sidebar beside main content; mobile hides it",
				);
				assert.ok(home.blocks.length >= 3);
				for (let index = 1; index < home.blocks.length; index++) {
					const previous = home.blocks[index - 1];
					const block = home.blocks[index];
					assert.ok(
						block.top >= previous.bottom - 1,
						"homepage sections stack vertically",
					);
					assert.ok(
						Math.abs(block.left - previous.left) <= 1 &&
							Math.abs(block.right - previous.right) <= 1,
						"homepage sections share a single content column",
					);
				}
			}
		},
	);
	await check(
		"Obsidian knowledge graph renders interactively on /notes/ and locally on articles",
		async () => {
			await viewport(1440);
			await visit("/notes/");
			await cdp.waitFor(
				'document.querySelector("[data-knowledge-graph]")?.dataset.graphMounted === "true"',
			);
			const globalGraph = await cdp.evaluate(`(() => {
				const canvas = document.querySelector("[data-graph-canvas]");
				const rect = canvas.getBoundingClientRect();
				const stats = document.querySelector("[data-graph-stats]")?.textContent || "";
				return { width: rect.width, height: rect.height, stats };
			})()`);
			assert.ok(globalGraph.width > 300 && globalGraph.height >= 360);
			assert.match(globalGraph.stats, /20 篇文章/);
			await cdp.evaluate(
				'document.querySelector("[data-graph-toggle-tags]").click()',
			);
			assert.equal(
				await cdp.evaluate(
					'document.querySelector("[data-graph-toggle-tags]").getAttribute("aria-pressed")',
				),
				"false",
			);
			await cdp.evaluate(
				'document.querySelector("[data-graph-toggle-tags]").click()',
			);
			await visit("/posts/markdown/");
			await cdp.waitFor(
				'document.querySelector("[data-knowledge-graph]")?.dataset.graphMounted === "true"',
			);
			const localRect = await cdp.evaluate(`(() => {
				const rect = document.querySelector("[data-graph-canvas]").getBoundingClientRect();
				return { width: rect.width, height: rect.height };
			})()`);
			assert.ok(localRect.width > 240 && localRect.height >= 230);
		},
	);
	await check(
		"light, dark and automatic themes persist through native navigation",
		async () => {
			await viewport(1440);
			await visit("/");
			for (const mode of ["light", "dark", "auto"]) {
				await chooseTheme(mode);
				await visit("/notes/");
				assert.equal(
					await cdp.evaluate("document.documentElement.dataset.themePref"),
					mode,
				);
				if (mode !== "auto")
					assert.equal(
						await cdp.evaluate("document.documentElement.dataset.theme"),
						mode,
					);
			}
			await chooseTheme("dark");
			await screenshot("notes-dark-1440");
			for (const width of [1440, 375]) {
				await viewport(width);
				for (const route of ["/", "/posts/markdown/"]) {
					await visit(route);
					assert.equal(
						await cdp.evaluate("document.documentElement.dataset.theme"),
						"dark",
					);
					await screenshot(
						`${route === "/" ? "home" : "article"}-dark-${width}`,
					);
				}
			}
			await chooseTheme("auto");
			try {
				for (const mode of ["dark", "light"]) {
					await cdp.send("Emulation.setEmulatedMedia", {
						features: [{ name: "prefers-color-scheme", value: mode }],
					});
					await cdp.waitFor(
						`document.documentElement.dataset.theme === ${JSON.stringify(mode)}`,
					);
				}
				await chooseTheme("dark");
				assert.equal(
					await cdp.evaluate("document.documentElement.dataset.theme"),
					"dark",
					"an explicit dark preference overrides the light system theme",
				);
			} finally {
				await cdp.send("Emulation.setEmulatedMedia", { features: [] });
				await chooseTheme("auto");
			}
			await viewport(1440);
		},
	);
	await check(
		"reduced motion keeps navigation and headings usable",
		async () => {
			await cdp.send("Emulation.setEmulatedMedia", {
				features: [{ name: "prefers-reduced-motion", value: "reduce" }],
			});
			try {
				await viewport(375);
				await visit("/posts/markdown/");
				assert.ok(
					await cdp.evaluate(
						'matchMedia("(prefers-reduced-motion: reduce)").matches && getComputedStyle(document.documentElement).scrollBehavior !== "smooth"',
					),
				);
				await cdp.evaluate('document.querySelector("[data-toc-open]").click()');
				await cdp.waitFor('document.querySelector("[data-toc-dialog]").open');
				await cdp.key("Escape");
				await cdp.waitFor(
					'!document.querySelector("[data-toc-dialog]").open && document.activeElement.matches("[data-toc-open]")',
				);
			} finally {
				await cdp.send("Emulation.setEmulatedMedia", { features: [] });
			}
		},
	);
	await check(
		"keyboard skip link and mobile navigation close on Escape, outside click, navigation and desktop resize",
		async () => {
			await viewport(375);
			await visit("/");
			await cdp.key("Tab");
			const skip = await cdp.evaluate(
				'({tag:document.activeElement.tagName,href:document.activeElement.getAttribute("href")})',
			);
			assert.equal(skip.tag, "A");
			assert.ok(
				skip.href?.startsWith("#"),
				"first keyboard focus is the skip link",
			);
			await cdp.key("Enter");
			assert.ok(
				await cdp.evaluate(
					'document.activeElement.matches("main, main *") || document.activeElement.id === location.hash.slice(1)',
				),
				"skip link reaches main content",
			);
			await cdp.evaluate(
				'document.querySelector("details[data-mobile-nav] summary").focus()',
			);
			await cdp.key("Enter");
			assert.equal(
				await cdp.evaluate(
					'document.querySelector("details[data-mobile-nav]").open',
				),
				true,
			);
			await cdp.key("Tab");
			assert.ok(
				await cdp.evaluate(
					'document.activeElement.matches("[data-mobile-nav] nav a")',
				),
			);
			await cdp.key("Escape");
			assert.ok(
				await cdp.evaluate(
					'!document.querySelector("[data-mobile-nav]").open && document.activeElement.matches("[data-mobile-nav] summary")',
				),
				"Escape closes the mobile menu and restores summary focus",
			);
			await cdp.key("Enter");
			await clickAt(18, 90);
			assert.equal(
				await cdp.evaluate('document.querySelector("[data-mobile-nav]").open'),
				false,
				"a pointer click outside the menu closes it",
			);
			await cdp.evaluate(
				'document.querySelector("[data-mobile-nav] summary").focus()',
			);
			await cdp.key("Enter");
			await viewport(901);
			await cdp.waitFor('!document.querySelector("[data-mobile-nav]").open');
			assert.ok(
				await cdp.evaluate(
					"(() => { const rect = document.activeElement.getBoundingClientRect(); return rect.width > 0 && rect.height > 0; })()",
				),
				"desktop resize keeps focus on a visible control",
			);
			await viewport(375);
			await cdp.evaluate(
				`document.querySelector('[data-mobile-nav] summary').click(); document.querySelector('[data-mobile-nav] a[href="/notes/"]').focus()`,
			);
			await cdp.key("Enter");
			await cdp.waitFor(
				'location.pathname === "/notes/" && document.readyState === "complete"',
			);
			assert.equal(
				await cdp.evaluate('document.querySelector("[data-mobile-nav]").open'),
				false,
			);
		},
	);
	await check(
		"mobile TOC dialog traps focus, restores focus, follows heading links and closes on resize",
		async () => {
			await viewport(375);
			await visit("/posts/markdown/");
			await cdp.waitFor(
				'!document.querySelector("[data-toc-open]").hidden && document.querySelector("[data-toc]").hidden',
			);
			await cdp.evaluate('document.querySelector("[data-toc-open]").focus()');
			await cdp.key("Enter");
			await cdp.waitFor(
				'document.querySelector("[data-toc-dialog]").open && document.querySelector("[data-toc-dialog]").contains(document.activeElement)',
			);
			assert.equal(
				await cdp.evaluate(
					'document.querySelector("[data-toc-open]").getAttribute("aria-expanded")',
				),
				"true",
			);
			for (const modifiers of [0, 8]) {
				await cdp.evaluate(
					modifiers
						? 'document.querySelector("[data-toc-close]").focus()'
						: '[...document.querySelectorAll("[data-toc-dialog-links] a")].at(-1).focus()',
				);
				await cdp.key("Tab", { modifiers });
				assert.ok(
					await cdp.evaluate(
						'document.querySelector("[data-toc-dialog]").contains(document.activeElement)',
					),
					`${modifiers ? "Shift+Tab" : "Tab"} wraps within the directory dialog`,
				);
			}
			await screenshot("toc-mobile-375");
			await cdp.key("Escape");
			await cdp.waitFor(
				'!document.querySelector("[data-toc-dialog]").open && document.activeElement.matches("[data-toc-open]")',
			);
			assert.equal(
				await cdp.evaluate(
					'document.querySelector("[data-toc-open]").getAttribute("aria-expanded")',
				),
				"false",
			);
			await cdp.key("Enter");
			const target = await cdp.evaluate(
				'(() => { const link = document.querySelector("[data-toc-dialog-links] a"); link.focus(); return decodeURIComponent(link.hash.slice(1)); })()',
			);
			await cdp.key("Enter");
			await cdp.waitFor(
				`!document.querySelector('[data-toc-dialog]').open && decodeURIComponent(location.hash.slice(1)) === ${JSON.stringify(target)} && document.activeElement.id === ${JSON.stringify(target)}`,
			);
			assert.ok(
				await cdp.evaluate('document.activeElement.matches("h2,h3,h4")'),
				"a directory link updates the hash and focuses the actual article heading",
			);
			await cdp.evaluate('document.querySelector("[data-toc-open]").click()');
			await viewport(768);
			await cdp.waitFor(
				'!document.querySelector("[data-toc-dialog]").open && !document.querySelector("[data-toc]").hidden && document.activeElement.matches("[data-toc] summary")',
			);
			assert.equal(
				await cdp.evaluate('document.querySelector("[data-toc]").open'),
				false,
				"tablet TOC starts as an inline disclosure",
			);
			await cdp.key("Enter");
			assert.equal(
				await cdp.evaluate('document.querySelector("[data-toc]").open'),
				true,
			);
			await cdp.evaluate('document.querySelector("[data-toc] a").focus()');
			await cdp.key("Enter");
			assert.ok(
				await cdp.evaluate(
					"Boolean(location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))))",
				),
			);
			await viewport(1440);
			await cdp.waitFor('document.querySelector("[data-toc]").open');
		},
	);
	await check(
		"Ctrl+K dialog, focus trap, real Chinese and English search, clear and no results",
		async () => {
			await viewport(1024);
			await visit("/");
			await cdp.waitFor(
				'document.documentElement.dataset.shellReady === "true"',
			);
			await cdp.evaluate(
				'document.querySelector("[data-search-open]").focus()',
			);
			await cdp.key("k", { modifiers: 2 });
			await cdp.waitFor(
				'document.querySelector("#search-dialog").open && document.activeElement.id === "search-input"',
			);
			for (const [query, slug] of [
				["电路", "dian-lu-bi-ji"],
				["Markdown", "markdown"],
			]) {
				await fill("#search-input", query);
				await cdp.waitFor(
					`Boolean(document.querySelector('#search-results a[href*="/posts/${slug}/"]'))`,
					20000,
				);
			}
			for (const modifiers of [0, 8]) {
				for (let index = 0; index < 12; index++) {
					await cdp.key("Tab", { modifiers });
					assert.ok(
						await cdp.evaluate(
							'document.querySelector("#search-dialog").contains(document.activeElement)',
						),
						`${modifiers ? "Shift+Tab" : "Tab"} focus remains in open search dialog`,
					);
				}
			}
			await cdp.evaluate(
				'document.querySelector("#search-dialog [data-search-clear]").click()',
			);
			await cdp.waitFor(
				'document.querySelector("#search-input").value === "" && document.querySelectorAll("#search-results a").length === 0',
			);
			// Chinese Pagefind tokenization can match single code letters in an
			// unquoted nonsense word; exact phrase syntax guarantees this fixture is absent.
			await fill("#search-input", '"zzzxqvnonexistent8891"');
			await cdp.waitFor(
				'/没有|未找到|暂无|无结果|0\\s*(条|个)|no results/i.test(document.querySelector("#search-status").textContent)',
			);
			assert.equal(
				await cdp.evaluate(
					'document.querySelectorAll("#search-results a").length',
				),
				0,
			);
			await screenshot("search-no-results-1024");
			await cdp.key("Escape");
			await cdp.waitFor('!document.querySelector("#search-dialog").open');
			assert.ok(
				await cdp.evaluate(
					'document.activeElement.matches("[data-search-open]")',
				),
				"dialog restores opener focus",
			);
			await chooseTheme("dark");
			await cdp.evaluate(
				'document.querySelector("[data-search-open]").focus()',
			);
			await cdp.key("Enter");
			await cdp.waitFor('document.querySelector("#search-dialog").open');
			await screenshot("search-dark-1024");
			await clickAt(8, 8);
			await cdp.waitFor(
				'!document.querySelector("#search-dialog").open && document.activeElement.matches("[data-search-open]")',
			);
			await chooseTheme("auto");
		},
	);
	await check(
		"search page submits real queries and browser Back restores the page",
		async () => {
			await visit("/search/");
			await cdp.waitFor(
				'Boolean(document.querySelector(\'[data-search-panel="page"][data-search-ready="true"]\'))',
			);
			await fill("#page-search-input", "Markdown");
			await cdp.waitFor(
				`Boolean(document.querySelector('#page-search-results a[href*="/posts/markdown/"]'))`,
				20000,
			);
			await cdp.evaluate(
				`document.querySelector('#page-search-results a[href*="/posts/markdown/"]').click()`,
			);
			await cdp.waitFor(
				'location.pathname === "/posts/markdown/" && document.readyState === "complete"',
			);
			const history = await cdp.send("Page.getNavigationHistory");
			await cdp.send("Page.navigateToHistoryEntry", {
				entryId: history.entries[history.currentIndex - 1].id,
			});
			await cdp.waitFor(
				'location.pathname === "/search/" && document.readyState === "complete"',
			);
			assert.ok(
				await cdp.evaluate(
					'Boolean(document.querySelector("#page-search-input"))',
				),
			);
		},
	);
	await check(
		"real search combines topic, publication status and content kind filters",
		async () => {
			await visit("/search/");
			await cdp.waitFor(
				'Boolean(document.querySelector(\'[data-search-panel="page"][data-search-ready="true"]\'))',
			);
			await fill("#page-search-input", "电路");
			await cdp.waitFor(
				`Boolean(document.querySelector('#page-search-results a[href*="/posts/dian-lu-bi-ji/"]'))`,
				20000,
			);
			for (const value of ["circuits", "growing", "resource"])
				await cdp.evaluate(
					`document.querySelector('.search-filters input[value="${value}"]').click()`,
				);
			await cdp.waitFor(
				'document.querySelector("#page-search-results").getAttribute("aria-busy") === "false" && document.querySelectorAll("#page-search-results a").length > 0',
			);
			const results = await cdp.evaluate(
				'[...document.querySelectorAll("#page-search-results a")].map(link=>link.pathname)',
			);
			assert.ok(
				results.every((url) =>
					["/posts/dian-lu-bi-ji/", "/posts/mo-dian-bi-ji/"].includes(url),
				),
				`unexpected filtered result: ${results.join(", ")}`,
			);
			assert.ok(
				await cdp.evaluate(
					'new URLSearchParams(location.search).get("topic") === "circuits" && new URLSearchParams(location.search).get("status") === "growing" && new URLSearchParams(location.search).get("kind") === "resource"',
				),
			);
			await cdp.evaluate(
				'document.querySelector(".search-filters input[value=circuits]").click(); document.querySelector(".search-filters input[value=c-programming]").click()',
			);
			await cdp.waitFor(
				'/没有|未找到|暂无|无结果/i.test(document.querySelector("#page-search-status").textContent)',
			);
		},
	);
	await check(
		"Pagefind fetch failure produces a visible retryable error",
		async () => {
			expectedFailure = true;
			await visit("/search/");
			await cdp.waitFor(
				'Boolean(document.querySelector(\'[data-search-panel="page"][data-search-ready="true"]\'))',
			);
			cdp.on("Fetch.requestPaused", (event) => {
				cdp
					.send("Fetch.failRequest", {
						requestId: event.requestId,
						errorReason: "Failed",
					})
					.catch(() => {});
			});
			await cdp.send("Fetch.enable", {
				patterns: [{ urlPattern: "*pagefind*", requestStage: "Request" }],
			});
			try {
				await fill("#page-search-input", "电路");
				await cdp.waitFor(
					'/失败|不可用|重试|错误|无法|error|unavailable/i.test(document.querySelector("#page-search-status").textContent)',
					20000,
				);
				await screenshot("search-error-1024");
			} finally {
				await cdp.send("Fetch.disable");
				expectedFailure = false;
			}
			await cdp.evaluate(
				'document.querySelector("#page-search-status button").click()',
			);
			await cdp.waitFor(
				`Boolean(document.querySelector('#page-search-results a[href*="/posts/dian-lu-bi-ji/"]'))`,
				20000,
			);
		},
	);
	await check(
		"notes, archive, navigation, search links and article TOC remain usable with JavaScript disabled",
		async () => {
			await viewport(1024);
			await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
			try {
				for (const route of ["/notes/", "/archive/"]) {
					await visit(route);
					const count = await cdp.evaluate(
						`new Set([...document.querySelectorAll('main a[href^="/posts/"]')].map(link=>link.pathname)).size`,
					);
					assert.ok(
						count >= (route === "/archive/" ? 20 : 16),
						`${route}: expected static post links, received ${count}`,
					);
				}
				await screenshot("archive-no-js-1024");
				await viewport(375);
				await visit("/posts/markdown/");
				assert.ok(
					await cdp.evaluate(
						'!document.querySelector("[data-toc]").hidden && document.querySelector("[data-toc] summary").getBoundingClientRect().height > 0 && document.querySelector("[data-toc-open]").hidden',
					),
					"native mobile TOC remains visible without JavaScript",
				);
				await cdp.evaluate(
					'document.querySelector("[data-toc] summary").focus()',
				);
				await cdp.key("Enter");
				assert.equal(
					await cdp.evaluate('document.querySelector("[data-toc]").open'),
					true,
				);
				await screenshot("article-no-js-375");
				await cdp.evaluate('document.querySelector("[data-toc] a").focus()');
				await cdp.key("Enter");
				assert.ok(
					await cdp.evaluate(
						"Boolean(location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))))",
					),
				);
				await visit("/");
				await cdp.evaluate(
					'document.querySelector("[data-mobile-nav] summary").focus()',
				);
				await cdp.key("Enter");
				assert.equal(
					await cdp.evaluate(
						'document.querySelector("[data-mobile-nav]").open',
					),
					true,
				);
				await cdp.key("Tab");
				assert.ok(
					await cdp.evaluate(
						'document.activeElement.matches("[data-mobile-nav] nav a")',
					),
				);
				await cdp.evaluate('document.querySelector(".search-trigger").focus()');
				assert.equal(
					await cdp.evaluate('document.activeElement.getAttribute("href")'),
					"/search/",
				);
				await cdp.key("Enter");
				await cdp.waitFor(
					'location.pathname === "/search/" && document.readyState === "complete"',
				);
				assert.ok(
					await cdp.evaluate(
						"Boolean(document.querySelector(\"main a[href='/notes/']\"))",
					),
				);
			} finally {
				await cdp.send("Emulation.setScriptExecutionDisabled", {
					value: false,
				});
			}
		},
	);
	await check(
		"historical post URLs, heading fragments and pagination links remain reachable",
		async () => {
			const baseline = JSON.parse(
				await fs.readFile(
					path.join(repo, "docs/migration/site-baseline.json"),
					"utf8",
				),
			);
			const content = await checkContent(repo);
			const eligible = (url) => {
				const slug = url.split("/")[2];
				return (
					!content.withdrawn.has(slug) &&
					(!content.posts.has(slug) || content.posts.get(slug).public)
				);
			};
			let postCount = 0;
			let headingCount = 0;
			for (const post of baseline.posts.filter((post) => eligible(post.url))) {
				const fragment = post.headings[0]?.id;
				await visit(
					`${post.url}${fragment ? `#${encodeURIComponent(fragment)}` : ""}`,
				);
				assert.equal(await cdp.evaluate("location.pathname"), post.url);
				assert.equal(
					await cdp.evaluate('document.querySelectorAll("h1").length'),
					1,
				);
				const missing = await cdp.evaluate(
					`${JSON.stringify(post.headings.map((heading) => heading.id))}.filter(id => !document.getElementById(id))`,
				);
				assert.deepEqual(
					missing,
					[],
					`${post.url}: missing historical heading targets`,
				);
				if (fragment)
					assert.equal(
						await cdp.evaluate("decodeURIComponent(location.hash.slice(1))"),
						fragment,
					);
				postCount++;
				headingCount += post.headings.length;
			}
			for (const page of [
				...baseline.legacyPages,
				{ url: "/archives/", postUrls: baseline.posts.map((post) => post.url) },
			]) {
				await visit(page.url);
				const linked = await cdp.evaluate(
					'[...document.querySelectorAll("main a[href]")].map(link => link.pathname)',
				);
				for (const url of page.postUrls.filter(eligible))
					assert.ok(
						linked.includes(url),
						`${page.url}: missing historical post link ${url}`,
					);
			}
			report.legacyLinks = {
				posts: postCount,
				headings: headingCount,
				paginationPages: baseline.legacyPages.length + 1,
			};
		},
	);
	await check(
		"mobile LCP/CLS observations and initial gzip JavaScript budget",
		async () => {
			await viewport(375);
			await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
			await cdp.send("Network.emulateNetworkConditions", {
				offline: false,
				latency: 150,
				downloadThroughput: (1.6 * 1024 * 1024) / 8,
				uploadThroughput: (750 * 1024) / 8,
				connectionType: "cellular4g",
			});
			await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
			const observer = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.__auditVitals = {lcp: null, cls: 0}; new PerformanceObserver(list => { for (const e of list.getEntries()) window.__auditVitals.lcp = e.startTime; }).observe({type:'largest-contentful-paint', buffered:true}); new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__auditVitals.cls += e.value; }).observe({type:'layout-shift', buffered:true});`,
			});
			const runs = [];
			try {
				for (let run = 0; run < 3; run++) {
					await cdp.send("Network.clearBrowserCache");
					await visit("/");
					await delay(3000);
					runs.push(
						await cdp.evaluate(
							'({...window.__auditVitals, scriptUrls: performance.getEntriesByType("resource").filter(entry=>/\\.(?:m?js)(?:\\?|$)/.test(entry.name)).map(entry=>entry.name), inlineScripts: [...document.scripts].filter(script=>!script.src && script.type!=="application/ld+json").map(script=>script.textContent)})',
						),
					);
				}
			} finally {
				await cdp.send("Page.removeScriptToEvaluateOnNewDocument", {
					identifier: observer.identifier,
				});
				await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
				await cdp.send("Network.emulateNetworkConditions", {
					offline: false,
					latency: 0,
					downloadThroughput: -1,
					uploadThroughput: -1,
				});
			}
			let scriptGzipBytes = 0;
			const scriptFiles = [
				...new Set(runs[0].scriptUrls.map((url) => new URL(url).pathname)),
			];
			for (const url of scriptFiles) {
				const filename = await resolveOutput(dist, url);
				if (filename)
					scriptGzipBytes += gzipSync(await fs.readFile(filename)).length;
			}
			scriptGzipBytes += gzipSync(runs[0].inlineScripts.join("\n")).length;
			const median = (values) => [...values].sort((a, b) => a - b)[1];
			report.performance = {
				viewport: "375x812",
				cpuSlowdown: 4,
				network: "150ms latency, 1.6Mbps down, 750Kbps up",
				runs: runs.map(({ lcp, cls }) => ({ lcp, cls })),
				medianLcpMs: median(runs.map((run) => run.lcp)),
				medianCls: median(runs.map((run) => run.cls)),
				scriptFiles,
				scriptGzipBytes,
				limits: { lcpMs: 2500, cls: 0.1, initialScriptGzipBytes: 102400 },
			};
			assert.ok(
				runs.every((run) => Number.isFinite(run.lcp)),
				"LCP observer did not produce all three measurements",
			);
			assert.ok(
				scriptGzipBytes <= 102400,
				`initial gzip JavaScript ${scriptGzipBytes} bytes exceeds 100 KiB`,
			);
			assert.ok(
				report.performance.medianLcpMs <= 2500,
				`median mobile LCP ${report.performance.medianLcpMs}ms exceeds 2500ms`,
			);
			assert.ok(
				report.performance.medianCls <= 0.1,
				`median CLS ${report.performance.medianCls} exceeds 0.1`,
			);
		},
	);
	await check(
		"no unexpected browser errors; original scenery uses responsive WebP derivatives",
		async () => {
			assert.deepEqual(report.consoleErrors, []);
			assert.deepEqual(report.networkErrors, []);
			for (const size of ["desktop", "mobile"])
				assert.ok(
					server.requests.includes(`/images/background-${size}.webp`),
					`${size} scenery background was not loaded`,
				);
			assert.ok(
				!server.requests.some((url) => /background\.png(?:$|\?)/i.test(url)),
				"the full-size PNG should be preserved as source, not downloaded by pages",
			);
		},
	);
} catch (error) {
	failure = error;
	report.failure = error.stack;
	console.error(`Browser check failed: ${error.message}`);
} finally {
	if (browser) await browser.close();
	await server.close();
	report.passed = !failure;
	if (failure) report.failure = failure.stack;
	await fs.writeFile(
		path.join(output, "browser-report.json"),
		`${JSON.stringify(report, null, 2)}\n`,
	);
}
console.log(
	`Browser evidence: ${path.relative(repo, output)}/browser-report.json`,
);
if (failure) process.exitCode = 1;
