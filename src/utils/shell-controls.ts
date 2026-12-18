type ThemePreference = "auto" | "light" | "dark";

function normalizeTheme(value: string | null): ThemePreference {
	return value === "light" || value === "dark" ? value : "auto";
}

export function initializeShellControls() {
	const themeSwitcher = document.querySelector<HTMLElement>(
		"[data-theme-switcher]",
	);
	const themeToggle = themeSwitcher?.querySelector<HTMLButtonElement>(
		"[data-theme-toggle]",
	);
	const themeMenu =
		themeSwitcher?.querySelector<HTMLElement>("[data-theme-menu]");
	const themeOptions = Array.from(
		themeSwitcher?.querySelectorAll<HTMLButtonElement>("[data-theme-option]") ??
			[],
	);
	const systemTheme = matchMedia("(prefers-color-scheme:dark)");
	let preference: ThemePreference = "auto";
	try {
		preference = normalizeTheme(localStorage.getItem("theme"));
	} catch {
		// The controls still work for this page when storage is unavailable.
	}

	function applyTheme() {
		const dark =
			preference === "dark" || (preference === "auto" && systemTheme.matches);
		document.documentElement.classList.toggle("dark", dark);
		document.documentElement.dataset.theme = dark ? "dark" : "light";
		document.documentElement.dataset.themePref = preference;
		document
			.querySelector('meta[name="theme-color"]')
			?.setAttribute("content", dark ? "#152022" : "#eef6f7");
		for (const option of themeOptions) {
			const selected = option.dataset.themeOption === preference;
			option.setAttribute("aria-checked", String(selected));
			option.classList.toggle("is-active", selected);
		}
		if (themeToggle) {
			const labels: Record<ThemePreference, string> = {
				light: "外观模式：浅色（点击切换）",
				dark: "外观模式：深色（点击切换）",
				auto: "外观模式：跟随系统（点击切换）",
			};
			themeToggle.setAttribute("aria-label", labels[preference]);
			themeToggle.title = labels[preference];
		}
	}

	function closeThemeMenu(restoreFocus = false) {
		if (!themeMenu || themeMenu.hidden) return;
		themeMenu.hidden = true;
		themeToggle?.setAttribute("aria-expanded", "false");
		if (restoreFocus) themeToggle?.focus();
	}

	function openThemeMenu(focusSelected = false) {
		if (!themeMenu) return;
		closeMobileNav();
		themeMenu.hidden = false;
		themeToggle?.setAttribute("aria-expanded", "true");
		if (focusSelected) {
			const activeOption =
				themeOptions.find(
					(option) => option.dataset.themeOption === preference,
				) ?? themeOptions[0];
			activeOption?.focus();
		}
	}

	themeToggle?.addEventListener("click", (event) => {
		event.stopPropagation();
		if (themeMenu?.hidden) {
			openThemeMenu(false);
		} else {
			closeThemeMenu(false);
		}
	});

	themeToggle?.addEventListener("keydown", (event) => {
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			openThemeMenu(true);
		}
	});

	themeMenu?.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			closeThemeMenu(true);
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const activeEl = document.activeElement;
			const index =
				activeEl instanceof HTMLButtonElement
					? themeOptions.indexOf(activeEl)
					: -1;
			const delta = event.key === "ArrowDown" ? 1 : -1;
			const next =
				themeOptions[
					(index + delta + themeOptions.length) % themeOptions.length
				];
			next?.focus();
		}
	});

	for (const option of themeOptions) {
		option.addEventListener("click", () => {
			preference = normalizeTheme(option.dataset.themeOption ?? null);
			try {
				localStorage.setItem("theme", preference);
			} catch {
				// Keep the user's selection in memory for system theme changes.
			}
			applyTheme();
			closeThemeMenu(true);
		});
	}

	systemTheme.addEventListener("change", applyTheme);
	window.addEventListener("storage", (event) => {
		if (event.key !== "theme" && event.key !== null) return;
		preference = normalizeTheme(event.newValue);
		applyTheme();
	});
	applyTheme();

	const mobileNav = document.querySelector<HTMLDetailsElement>(
		"details[data-mobile-nav]",
	);
	const mobileSummary = mobileNav?.querySelector<HTMLElement>("summary");
	function closeMobileNav(restoreFocus = false) {
		if (!mobileNav?.open) return;
		mobileNav.open = false;
		if (restoreFocus) mobileSummary?.focus();
	}
	mobileNav?.addEventListener("click", (event) => {
		if (event.target instanceof Element && event.target.closest("a[href]")) {
			closeMobileNav();
		}
	});
	document.addEventListener("click", (event) => {
		if (event.target instanceof Node) {
			if (!mobileNav?.contains(event.target)) closeMobileNav();
			if (!themeSwitcher?.contains(event.target)) closeThemeMenu();
		}
	});
	const desktopViewport = matchMedia("(min-width: 901px)");
	function closeDesktopMenu() {
		if (!desktopViewport.matches || !mobileNav?.open) return;
		const focusInMenu = mobileNav.contains(document.activeElement);
		closeMobileNav();
		if (focusInMenu)
			document.querySelector<HTMLElement>(".site-brand")?.focus();
	}
	desktopViewport.addEventListener("change", closeDesktopMenu);
	closeDesktopMenu();

	const dialog = document.querySelector<HTMLDialogElement>("#search-dialog");
	const dialogPanel = dialog?.querySelector<HTMLElement>(
		'[data-search-panel="dialog"]',
	);
	let previousFocus: HTMLElement | null = null;
	let searchLoader: Promise<void> | undefined;

	function ensureDialogSearchMounted() {
		if (
			!dialogPanel ||
			dialogPanel.dataset.searchReady === "true" ||
			searchLoader
		)
			return;
		searchLoader = import("./search-ui")
			.then(({ mountSearchPanel }) => {
				mountSearchPanel(dialogPanel);
			})
			.catch(() => {
				searchLoader = undefined;
			});
	}

	function openSearch(trigger?: HTMLElement): boolean {
		if (!dialog || typeof dialog.showModal !== "function") return false;
		ensureDialogSearchMounted();
		if (!dialog.open) {
			const active =
				trigger ??
				(document.activeElement instanceof HTMLElement
					? document.activeElement
					: null);
			const opener =
				active && mobileNav?.contains(active) ? mobileSummary : active;
			try {
				dialog.showModal();
			} catch {
				return false;
			}
			previousFocus = opener ?? null;
			closeMobileNav();
			closeThemeMenu();
		}
		dialog.querySelector<HTMLInputElement>("#search-input")?.focus();
		return true;
	}
	for (const trigger of document.querySelectorAll<HTMLElement>(
		"[data-search-open]",
	)) {
		trigger.addEventListener("click", (event) => {
			if (
				event.defaultPrevented ||
				event.button !== 0 ||
				event.ctrlKey ||
				event.metaKey ||
				event.shiftKey ||
				event.altKey
			) {
				return;
			}
			if (openSearch(trigger)) event.preventDefault();
		});
	}
	dialog
		?.querySelector("[data-search-close]")
		?.addEventListener("click", () => dialog.close());
	dialog?.addEventListener("close", () => {
		if (previousFocus?.isConnected) previousFocus.focus();
		previousFocus = null;
	});
	dialog?.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			dialog.close();
			return;
		}
		if (event.key !== "Tab") return;
		const focusable = Array.from(
			dialog.querySelectorAll<HTMLElement>(
				'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
			),
		).filter(
			(element) =>
				element.getClientRects().length > 0 &&
				!element.closest("[hidden],[inert]"),
		);
		const first = focusable[0];
		const last = focusable.at(-1);
		if (!first || !last) {
			event.preventDefault();
			return;
		}
		const active = document.activeElement as HTMLElement;
		if (event.shiftKey && (active === first || !focusable.includes(active))) {
			event.preventDefault();
			last.focus();
		} else if (
			!event.shiftKey &&
			(active === last || !focusable.includes(active))
		) {
			event.preventDefault();
			first.focus();
		}
	});
	dialog?.addEventListener("click", (event) => {
		if (event.target !== dialog) return;
		const bounds = dialog.getBoundingClientRect();
		if (
			event.clientX < bounds.left ||
			event.clientX > bounds.right ||
			event.clientY < bounds.top ||
			event.clientY > bounds.bottom
		) {
			dialog.close();
		}
	});
	document.addEventListener("keydown", (event) => {
		if (event.defaultPrevented) return;
		if (event.key === "Escape") {
			if (themeMenu && !themeMenu.hidden) {
				event.preventDefault();
				closeThemeMenu(true);
				return;
			}
			if (mobileNav?.open) {
				event.preventDefault();
				closeMobileNav(true);
				return;
			}
		}
		if (
			(event.ctrlKey || event.metaKey) &&
			event.key.toLowerCase() === "k" &&
			openSearch()
		) {
			event.preventDefault();
		}
	});
	document.documentElement.dataset.shellReady = "true";
}
