export function enhanceArticlePage() {
	// 1. Thin reading progress bar at top of viewport
	const bar = document.querySelector<HTMLElement>("[data-reading-progress]");
	if (bar) {
		let ticking = false;
		const updateBar = () => {
			ticking = false;
			const maxScroll = Math.max(
				1,
				document.documentElement.scrollHeight - window.innerHeight,
			);
			const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
			bar.style.transform = `scaleX(${ratio})`;
		};
		window.addEventListener(
			"scroll",
			() => {
				if (!ticking) {
					ticking = true;
					requestAnimationFrame(updateBar);
				}
			},
			{ passive: true },
		);
		updateBar();
	}

	// 2. Code block copy button (lightweight enhancement for native Shiki <pre>)
	const blocks = document.querySelectorAll<HTMLPreElement>(".article-body pre");
	for (const pre of blocks) {
		if (pre.dataset.copyEnhanced === "true") continue;
		pre.dataset.copyEnhanced = "true";
		const wrapper = document.createElement("div");
		wrapper.className = "code-block-wrap";
		pre.parentNode?.insertBefore(wrapper, pre);
		wrapper.append(pre);

		const lang = pre.getAttribute("data-language");
		const toolbar = document.createElement("div");
		toolbar.className = "code-block-toolbar";

		if (lang && lang !== "plaintext" && lang !== "text") {
			const badge = document.createElement("span");
			badge.className = "code-lang";
			badge.textContent = lang;
			toolbar.append(badge);
		}

		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "code-copy-btn";
		btn.textContent = "复制";
		btn.setAttribute("aria-label", "复制代码");
		btn.addEventListener("click", async () => {
			const code =
				pre.querySelector("code")?.textContent ?? pre.textContent ?? "";
			try {
				await navigator.clipboard.writeText(code);
				btn.textContent = "已复制";
				btn.classList.add("is-copied");
				setTimeout(() => {
					btn.textContent = "复制";
					btn.classList.remove("is-copied");
				}, 1800);
			} catch {
				btn.textContent = "复制失败";
				setTimeout(() => {
					btn.textContent = "复制";
				}, 1800);
			}
		});
		toolbar.append(btn);
		wrapper.prepend(toolbar);
	}
}
