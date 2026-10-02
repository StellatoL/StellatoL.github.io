export type FilterDimension = "topic" | "status" | "kind" | "tag" | "category";
export type ListRecord = {
	topics: string[];
	status: string;
	kind: string;
	tags: string[];
	category: string;
};
export type ListFilters = Record<FilterDimension, string[]> & {
	uncategorized: boolean;
};
export const filterDimensions: FilterDimension[] = [
	"topic",
	"status",
	"kind",
	"tag",
	"category",
];

export function normalizeLegacyLabel(value: string): string {
	return value.trim() === "C" ? "C语言" : value.trim();
}

export function readListFilters(
	params: URLSearchParams,
	dimensions = filterDimensions,
): ListFilters {
	const filters: ListFilters = {
		topic: [],
		status: [],
		kind: [],
		tag: [],
		category: [],
		uncategorized:
			dimensions.includes("category") &&
			params.getAll("uncategorized").includes("true"),
	};
	for (const dimension of dimensions) {
		filters[dimension] = [
			...new Set(
				params
					.getAll(dimension)
					.map((value) =>
						dimension === "tag" || dimension === "category"
							? normalizeLegacyLabel(value)
							: value.trim(),
					)
					.filter(Boolean),
			),
		];
	}
	return filters;
}

export function matchesListFilters(
	record: ListRecord,
	filters: ListFilters,
): boolean {
	const values: Record<FilterDimension, string[]> = {
		topic: record.topics,
		status: [record.status],
		kind: [record.kind],
		tag: record.tags.map(normalizeLegacyLabel),
		category: [normalizeLegacyLabel(record.category)],
	};
	return (
		filterDimensions.every(
			(dimension) =>
				!filters[dimension].length ||
				filters[dimension].some((value) => values[dimension].includes(value)),
		) &&
		(!filters.uncategorized || !record.category.trim())
	);
}

/** All entries are rendered at build time. This only adds shareable filtering. */
export function mountListFilters(
	root: HTMLElement,
	dimensions: FilterDimension[],
) {
	if (root.dataset.filtersReady) return;
	root.dataset.filtersReady = "true";
	const form = root.querySelector<HTMLFormElement>("[data-filter-form]");
	if (!form) return;
	const controls = [
		...form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
	];
	for (const fieldset of form.querySelectorAll<HTMLFieldSetElement>("fieldset"))
		fieldset.disabled = false;
	const items = [...root.querySelectorAll<HTMLElement>("[data-list-item]")].map(
		(element) => ({
			element,
			record: {
				topics: JSON.parse(element.dataset.topics || "[]") as string[],
				status: element.dataset.status || "",
				kind: element.dataset.kind || "",
				tags: JSON.parse(element.dataset.tags || "[]") as string[],
				category: element.dataset.category || "",
			},
		}),
	);
	const count = root.querySelector<HTMLElement>("[data-result-count]");
	const empty = root.querySelector<HTMLElement>("[data-empty-state]");
	const summary = root.querySelector<HTMLElement>("[data-filter-summary]");
	const reset = root.querySelector<HTMLButtonElement>("[data-clear-filters]");
	function render() {
		const filters = readListFilters(
			new URLSearchParams(window.location.search),
			dimensions,
		);
		for (const control of controls) {
			control.checked =
				control.name === "uncategorized"
					? filters.uncategorized
					: filters[control.name as FilterDimension]?.includes(
							normalizeLegacyLabel(control.value),
						) || false;
			control.closest("label")?.classList.toggle("is-active", control.checked);
		}
		let visible = 0;
		for (const { element, record } of items) {
			element.hidden = !matchesListFilters(record, filters);
			if (!element.hidden) visible++;
		}
		for (const group of root.querySelectorAll<HTMLElement>(
			"[data-list-group]",
		)) {
			group.hidden = !group.querySelector("[data-list-item]:not([hidden])");
		}
		if (count) count.textContent = `${visible} / ${items.length} 篇`;
		if (empty) empty.hidden = visible !== 0;
		const selected = dimensions.flatMap((dimension) =>
			filters[dimension].map(
				(value) =>
					controls
						.find(
							(control) =>
								control.name === dimension &&
								normalizeLegacyLabel(control.value) === value,
						)
						?.closest("label")
						?.textContent?.trim() || value,
			),
		);
		if (filters.uncategorized) selected.push("未分类");
		if (summary)
			summary.textContent = selected.length
				? `当前筛选：${selected.join("、")}`
				: "显示全部笔记";
		if (reset) reset.hidden = selected.length === 0;
	}
	function updateUrl(clear = false) {
		const current = new URL(window.location.href);
		for (const dimension of dimensions) current.searchParams.delete(dimension);
		if (dimensions.includes("category"))
			current.searchParams.delete("uncategorized");
		if (!clear)
			for (const control of controls)
				if (control.checked)
					current.searchParams.append(control.name, control.value);
		window.history.pushState(
			null,
			"",
			`${current.pathname}${current.search}${current.hash}`,
		);
		render();
	}
	form.addEventListener("change", () => updateUrl());
	form.addEventListener("submit", (event) => {
		event.preventDefault();
		updateUrl();
	});
	reset?.addEventListener("click", () => updateUrl(true));
	window.addEventListener("popstate", render);
	render();
}
