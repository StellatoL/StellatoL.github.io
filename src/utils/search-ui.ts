import { type SearchHit, safeExcerpt, searchNotes } from "./search";

type SearchState = "idle" | "loading" | "success" | "error";

function createResultNode(item: SearchHit): HTMLAnchorElement {
	const link = document.createElement("a");
	link.className = "search-result";
	link.href = item.url;

	const title = document.createElement("span");
	title.className = "search-result-title";
	title.append(document.createTextNode(item.meta.title || "阅读笔记"));

	const arrow = document.createElement("span");
	arrow.setAttribute("aria-hidden", "true");
	arrow.textContent = "↗";
	title.append(arrow);

	const excerpt = document.createElement("p");
	excerpt.innerHTML = safeExcerpt(item.excerpt);

	link.append(title, excerpt);
	return link;
}

export function mountSearchPanel(root: HTMLElement): void {
	if (root.dataset.searchReady === "true") return;

	const variant = root.dataset.searchPanel === "page" ? "page" : "dialog";
	const prefix = variant === "page" ? "page-search" : "search";
	const form = root.querySelector<HTMLFormElement>("form[role='search']");
	const input = root.querySelector<HTMLInputElement>(`#${prefix}-input`);
	const clearButton = root.querySelector<HTMLButtonElement>(
		"[data-search-clear]",
	);
	const statusEl = root.querySelector<HTMLElement>(`#${prefix}-status`);
	const resultsEl = root.querySelector<HTMLElement>(`#${prefix}-results`);
	const loadMoreWrap = root.querySelector<HTMLElement>(
		"[data-search-load-more-wrap]",
	);
	const loadMoreButton = root.querySelector<HTMLButtonElement>(
		"[data-search-load-more]",
	);
	const fullSearchLink = root.querySelector<HTMLAnchorElement>(
		"[data-search-full-link]",
	);

	if (!input || !statusEl || !resultsEl) return;

	const filterInputs = Array.from(
		root.querySelectorAll<HTMLInputElement>(
			'.search-filters input[type="checkbox"]',
		),
	);

	let results: SearchHit[] = [];
	let total = 0;
	let nextBatch: (() => Promise<SearchHit[]>) | undefined;
	let loadingMore = false;
	let moreFailed = false;
	let state: SearchState = "idle";
	let sequence = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const readFilters = () => {
		const selected = {
			topic: [] as string[],
			status: [] as string[],
			kind: [] as string[],
		};
		for (const box of filterInputs) {
			if (!box.checked) continue;
			if (box.name === "topic") selected.topic.push(box.value);
			else if (box.name === "status") selected.status.push(box.value);
			else if (box.name === "kind") selected.kind.push(box.value);
		}
		return selected;
	};

	const renderStatus = () => {
		statusEl.replaceChildren();
		if (state === "idle") {
			statusEl.textContent =
				"从一个关键词开始，例如「指针」「STM32」或「电路」。";
			return;
		}
		if (state === "loading") {
			statusEl.textContent = "正在搜索…";
			return;
		}
		if (state === "error") {
			const retryBtn = document.createElement("button");
			retryBtn.type = "button";
			retryBtn.className = "text-link";
			retryBtn.textContent = "重试";
			retryBtn.addEventListener("click", () => schedule());

			const browseLink = document.createElement("a");
			browseLink.className = "text-link";
			browseLink.href = "/notes/";
			browseLink.textContent = "浏览知识库";

			statusEl.append(
				document.createTextNode("搜索暂时无法加载。请检查网络后 "),
				retryBtn,
				document.createTextNode("，也可以 "),
				browseLink,
				document.createTextNode("。"),
			);
			return;
		}
		if (total === 0) {
			statusEl.textContent =
				"没有找到相关笔记，试试更短的关键词或减少筛选条件。";
			return;
		}
		const suffix =
			total > results.length ? `，显示前 ${results.length} 条` : "";
		statusEl.textContent = `找到 ${total} 条结果${suffix}。`;
	};

	const renderResults = () => {
		resultsEl.setAttribute("aria-busy", String(state === "loading"));
		const fragment = document.createDocumentFragment();
		for (const item of results) fragment.append(createResultNode(item));
		resultsEl.replaceChildren(fragment);

		if (loadMoreWrap && loadMoreButton) {
			const showLoadMore =
				variant === "page" && state === "success" && results.length < total;
			loadMoreWrap.hidden = !showLoadMore;
			loadMoreButton.disabled = loadingMore;
			loadMoreButton.textContent = loadingMore
				? "正在加载…"
				: moreFailed
					? "加载失败，重试"
					: "加载更多结果";
		}
	};

	const updateControls = () => {
		const raw = input.value;
		if (clearButton) clearButton.hidden = raw.length === 0;
		if (fullSearchLink) {
			fullSearchLink.href = `/search/${raw ? `?q=${encodeURIComponent(raw)}` : ""}`;
		}
	};

	const schedule = () => {
		clearTimeout(timer);
		const request = ++sequence;
		results = [];
		total = 0;
		nextBatch = undefined;
		loadingMore = false;
		moreFailed = false;

		const raw = input.value;
		const normalized = raw.trim();
		const selected = readFilters();
		updateControls();

		if (variant === "page") {
			const params = new URLSearchParams();
			if (normalized) params.set("q", normalized);
			for (const value of selected.topic) params.append("topic", value);
			for (const value of selected.status) params.append("status", value);
			for (const value of selected.kind) params.append("kind", value);
			history.replaceState(
				null,
				"",
				`${location.pathname}${params.size ? `?${params.toString()}` : ""}${location.hash}`,
			);
		}

		if (!normalized) {
			state = "idle";
			renderStatus();
			renderResults();
			return;
		}

		state = "loading";
		renderStatus();
		renderResults();

		timer = setTimeout(async () => {
			try {
				const response = await searchNotes(normalized, selected);
				if (request !== sequence) return;
				results = response.results;
				total = response.total;
				nextBatch = response.next;
				state = "success";
				renderStatus();
				renderResults();
			} catch {
				if (request !== sequence) return;
				state = "error";
				renderStatus();
				renderResults();
			}
		}, 200);
	};

	const loadMore = async () => {
		if (!nextBatch || loadingMore) return;
		const request = sequence;
		const next = nextBatch;
		loadingMore = true;
		moreFailed = false;
		renderResults();
		try {
			const batch = await next();
			if (request === sequence) {
				results = [...results, ...batch];
			}
		} catch {
			if (request === sequence) moreFailed = true;
		} finally {
			if (request === sequence) {
				loadingMore = false;
				renderStatus();
				renderResults();
			}
		}
	};

	form?.addEventListener("submit", (event) => {
		event.preventDefault();
		schedule();
	});
	input.addEventListener("input", () => schedule());
	clearButton?.addEventListener("click", () => {
		input.value = "";
		schedule();
		input.focus();
	});
	for (const box of filterInputs) {
		box.addEventListener("change", () => schedule());
	}
	loadMoreButton?.addEventListener("click", () => {
		void loadMore();
	});

	if (variant === "page") {
		const params = new URLSearchParams(location.search);
		input.value = params.get("q") || "";
		const initialTopics = new Set(params.getAll("topic"));
		const initialStatus = new Set(params.getAll("status"));
		const initialKind = new Set(params.getAll("kind"));
		for (const box of filterInputs) {
			if (box.name === "topic") box.checked = initialTopics.has(box.value);
			else if (box.name === "status")
				box.checked = initialStatus.has(box.value);
			else if (box.name === "kind") box.checked = initialKind.has(box.value);
		}
	}

	root.dataset.searchReady = "true";
	updateControls();
	if (input.value.trim()) schedule();
}
