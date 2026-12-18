function headingFor(link: HTMLAnchorElement) {
	try {
		return document.getElementById(decodeURIComponent(link.hash.slice(1)));
	} catch {
		return null;
	}
}

function focusHeading(heading: HTMLElement) {
	const needsTabIndex = !heading.hasAttribute("tabindex");
	if (needsTabIndex) {
		heading.setAttribute("tabindex", "-1");
		heading.addEventListener(
			"blur",
			() => heading.removeAttribute("tabindex"),
			{
				once: true,
			},
		);
	}
	heading.scrollIntoView({ block: "start" });
	heading.focus({ preventScroll: true });
}

export function initializeTableOfContents() {
	const toc = document.querySelector<HTMLDetailsElement>("[data-toc]");
	if (!toc) return;

	const wide = matchMedia("(min-width: 1025px)");
	const mobile = matchMedia("(max-width: 767px)");
	const inlineLinks = Array.from(toc.querySelectorAll<HTMLAnchorElement>("a"));
	const launcher = document.querySelector<HTMLButtonElement>("[data-toc-open]");
	const dialog = document.querySelector<HTMLDialogElement>("[data-toc-dialog]");
	const dialogLinks = dialog?.querySelector<HTMLElement>(
		"[data-toc-dialog-links]",
	);
	const closeButton =
		dialog?.querySelector<HTMLButtonElement>("[data-toc-close]");
	const canEnhance = Boolean(
		launcher &&
			dialogLinks &&
			closeButton &&
			typeof dialog?.showModal === "function",
	);
	let pendingLink: HTMLAnchorElement | null = null;

	const closeDialog = () => {
		launcher?.setAttribute("aria-expanded", "false");
		if (dialog?.open) dialog.close();
	};

	const syncLayout = () => {
		toc.open = wide.matches;
		toc.hidden = canEnhance && mobile.matches;
		if (launcher) launcher.hidden = !canEnhance || !mobile.matches;
		if (!mobile.matches && dialog?.open) closeDialog();
	};

	if (canEnhance && launcher && dialog && dialogLinks && closeButton) {
		// Reuse the rendered links without duplicating IDs or indexing a second TOC.
		for (const link of inlineLinks) dialogLinks.append(link.cloneNode(true));

		launcher.addEventListener("click", () => {
			try {
				dialog.showModal();
				launcher.setAttribute("aria-expanded", "true");
				closeButton.focus();
			} catch {
				// Leave the native inline directory usable if modal setup fails.
				toc.hidden = false;
				toc.open = true;
				launcher.hidden = true;
			}
		});
		closeButton.addEventListener("click", closeDialog);
		dialog.addEventListener("cancel", (event) => {
			event.preventDefault();
			closeDialog();
		});
		dialog.addEventListener("close", () => {
			launcher.setAttribute("aria-expanded", "false");
			if (pendingLink) {
				const link = pendingLink;
				pendingLink = null;
				const heading = headingFor(link);
				if (heading) {
					if (location.hash !== link.hash)
						history.pushState(null, "", link.hash);
					focusHeading(heading);
					return;
				}
			}
			const returnTarget = mobile.matches
				? launcher
				: wide.matches
					? inlineLinks[0]
					: toc.querySelector<HTMLElement>("summary");
			returnTarget?.focus({ preventScroll: true });
		});
		dialogLinks.addEventListener("click", (event) => {
			if (
				!(event.target instanceof Element) ||
				event.ctrlKey ||
				event.metaKey ||
				event.shiftKey ||
				event.altKey ||
				event.button !== 0
			)
				return;
			const link = event.target.closest<HTMLAnchorElement>("a[href]");
			if (!link || !headingFor(link)) return;
			event.preventDefault();
			pendingLink = link;
			closeDialog();
		});
		dialog.addEventListener("keydown", (event) => {
			if (event.key === "Escape") {
				event.preventDefault();
				closeDialog();
				return;
			}
			if (event.key !== "Tab") return;
			const focusable = Array.from(
				dialog.querySelectorAll<HTMLElement>("button:not([disabled]), a[href]"),
			).filter((element) => element.getClientRects().length > 0);
			const first = focusable[0];
			const last = focusable.at(-1);
			if (!first || !last) {
				event.preventDefault();
				return;
			}
			const outside = !focusable.includes(
				document.activeElement as HTMLElement,
			);
			if (event.shiftKey && (document.activeElement === first || outside)) {
				event.preventDefault();
				last.focus();
			} else if (
				!event.shiftKey &&
				(document.activeElement === last || outside)
			) {
				event.preventDefault();
				first.focus();
			}
		});
		dialog.addEventListener("click", (event) => {
			if (event.target !== dialog) return;
			const bounds = dialog.getBoundingClientRect();
			if (
				event.clientX < bounds.left ||
				event.clientX > bounds.right ||
				event.clientY < bounds.top ||
				event.clientY > bounds.bottom
			)
				closeDialog();
		});
	}

	syncLayout();
	wide.addEventListener("change", syncLayout);
	mobile.addEventListener("change", syncLayout);
	if (typeof IntersectionObserver === "undefined") return;
	const allLinks = [
		...inlineLinks,
		...Array.from(dialogLinks?.querySelectorAll<HTMLAnchorElement>("a") ?? []),
	];
	const observer = new IntersectionObserver(
		(entries) => {
			const active = entries
				.filter((entry) => entry.isIntersecting)
				.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
			if (!active) return;
			for (const link of allLinks) {
				if (headingFor(link) === active.target)
					link.setAttribute("aria-current", "location");
				else link.removeAttribute("aria-current");
			}
		},
		{ rootMargin: "-80px 0px -65% 0px" },
	);
	for (const link of inlineLinks) {
		const heading = headingFor(link);
		if (heading) observer.observe(heading);
	}
}
