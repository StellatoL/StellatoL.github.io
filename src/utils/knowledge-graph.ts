import type { GraphEdge, GraphNode, KnowledgeGraph } from "./knowledge-utils";

type SimNode = GraphNode & {
	x: number;
	y: number;
	vx: number;
	vy: number;
	radius: number;
	color: string;
	visible: boolean;
};

type SimEdge = {
	source: SimNode;
	target: SimNode;
	kind: GraphEdge["kind"];
};

const TOPIC_PALETTE_DARK: Record<string, string> = {
	"c-programming": "#38bdf8",
	embedded: "#34d399",
	circuits: "#a78bfa",
	"math-physics": "#f59e0b",
	"signals-communications": "#f472b6",
	"tools-general": "#2dd4bf",
};

const TOPIC_PALETTE_LIGHT: Record<string, string> = {
	"c-programming": "#0284c7",
	embedded: "#059669",
	circuits: "#7c3aed",
	"math-physics": "#d97706",
	"signals-communications": "#db2777",
	"tools-general": "#0d9488",
};

const FALLBACK_COLORS = [
	"#38bdf8",
	"#34d399",
	"#a78bfa",
	"#f59e0b",
	"#f472b6",
	"#2dd4bf",
];

function hashSeed(str: string): number {
	let h = 2166136261;
	for (let i = 0; i < str.length; i++) {
		h ^= str.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0) / 4294967295;
}

function getTopicColor(topic: string | undefined, dark: boolean): string {
	const map = dark ? TOPIC_PALETTE_DARK : TOPIC_PALETTE_LIGHT;
	if (topic && map[topic]) return map[topic];
	const idx = Math.floor(hashSeed(topic || "default") * FALLBACK_COLORS.length);
	return FALLBACK_COLORS[idx] || "#38bdf8";
}

export function mountKnowledgeGraph(root: HTMLElement) {
	if (root.dataset.graphMounted === "true") return;
	root.dataset.graphMounted = "true";

	const dataScript = root.querySelector<HTMLScriptElement>("[data-graph-data]");
	const canvasMaybe = root.querySelector<HTMLCanvasElement>(
		"[data-graph-canvas]",
	);
	const stageMaybe = root.querySelector<HTMLElement>("[data-graph-stage]");
	if (!dataScript || !canvasMaybe || !stageMaybe) return;
	const canvas: HTMLCanvasElement = canvasMaybe;
	const stage: HTMLElement = stageMaybe;

	const raw: KnowledgeGraph = JSON.parse(dataScript.textContent || "{}");
	const focusSlug = root.dataset.focusSlug || "";
	const isLocal = root.dataset.graphMode === "local";
	const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

	let showTags = root.dataset.defaultTags !== "false";
	let activeTopic = "";
	let searchQuery = "";
	let isDark = document.documentElement.classList.contains("dark");

	// Build working subset for local mode or full graph for global mode
	let sourceNodes = raw.nodes || [];
	let sourceEdges = raw.edges || [];

	if (isLocal && focusSlug) {
		const keepIds = new Set<string>([focusSlug]);
		for (const edge of sourceEdges) {
			if (edge.source === focusSlug) keepIds.add(edge.target);
			else if (edge.target === focusSlug) keepIds.add(edge.source);
		}
		// Add 2nd-hop direct post links for richer local neighborhood
		const firstHop = new Set(keepIds);
		for (const edge of sourceEdges) {
			if (edge.kind === "link") {
				if (firstHop.has(edge.source)) keepIds.add(edge.target);
				if (firstHop.has(edge.target)) keepIds.add(edge.source);
			}
		}
		sourceNodes = sourceNodes.filter((n) => keepIds.has(n.id));
		sourceEdges = sourceEdges.filter(
			(e) => keepIds.has(e.source) && keepIds.has(e.target),
		);
	}

	const nodeMap = new Map<string, SimNode>();
	const nodes: SimNode[] = sourceNodes.map((n, index) => {
		const angle =
			(index / Math.max(1, sourceNodes.length)) * Math.PI * 2 +
			hashSeed(n.id) * 0.4;
		const dist =
			n.id === focusSlug
				? 0
				: (n.type === "tag" ? 155 : 105) + hashSeed(`${n.id}r`) * 75;
		const baseRadius =
			n.id === focusSlug
				? 10.5
				: n.type === "post"
					? Math.min(10, 5.5 + Math.sqrt(Math.max(1, n.degree)) * 1.45)
					: Math.min(6.2, 3.6 + Math.sqrt(Math.max(1, n.degree)) * 0.85);
		const node: SimNode = {
			...n,
			x: Math.cos(angle) * dist,
			y: Math.sin(angle) * dist,
			vx: 0,
			vy: 0,
			radius: baseRadius,
			color:
				n.type === "post"
					? getTopicColor(n.topic, isDark)
					: isDark
						? "#94a3b8"
						: "#64748b",
			visible: true,
		};
		nodeMap.set(n.id, node);
		return node;
	});

	const edges: SimEdge[] = [];
	for (const e of sourceEdges) {
		const s = nodeMap.get(e.source);
		const t = nodeMap.get(e.target);
		if (s && t && s !== t) {
			edges.push({ source: s, target: t, kind: e.kind });
		}
	}

	const adjacency = new Map<string, Set<string>>();
	for (const n of nodes) adjacency.set(n.id, new Set());
	for (const e of edges) {
		adjacency.get(e.source.id)?.add(e.target.id);
		adjacency.get(e.target.id)?.add(e.source.id);
	}

	function refreshColors() {
		isDark = document.documentElement.classList.contains("dark");
		for (const n of nodes) {
			n.color =
				n.type === "post"
					? getTopicColor(n.topic, isDark)
					: isDark
						? "#94a3b8"
						: "#64748b";
		}
	}

	function refreshVisibility() {
		const q = searchQuery.trim().toLowerCase();
		for (const n of nodes) {
			if (n.type === "tag") {
				n.visible = showTags;
			} else {
				n.visible = true;
			}
		}
		// If a topic filter is active, keep matching posts and their directly connected tags
		if (activeTopic) {
			const matchedPosts = new Set<string>();
			for (const n of nodes) {
				if (n.type === "post" && n.topic === activeTopic) {
					matchedPosts.add(n.id);
				}
			}
			for (const n of nodes) {
				if (n.type === "post") {
					n.visible = matchedPosts.has(n.id);
				} else if (showTags) {
					const neighbors = adjacency.get(n.id);
					n.visible = Boolean(
						neighbors && [...neighbors].some((id) => matchedPosts.has(id)),
					);
				}
			}
		}
		if (q) {
			// Don't hide non-matching nodes, highlight them via searchMatched set
		}
	}

	function getSearchMatches(): Set<string> | null {
		const q = searchQuery.trim().toLowerCase();
		if (!q) return null;
		const matches = new Set<string>();
		for (const n of nodes) {
			if (!n.visible) continue;
			const haystack =
				`${n.label} ${n.description || ""} ${n.topicTitle || ""} ${(n.tags || []).join(" ")}`.toLowerCase();
			if (haystack.includes(q)) matches.add(n.id);
		}
		return matches;
	}

	// Viewport transform
	let width = 600;
	let height = isLocal ? 260 : 480;
	let dpr = Math.min(window.devicePixelRatio || 1, 2);
	let zoom = isLocal ? 1.05 : 1;
	let panX = 0;
	let panY = 0;

	let hoveredNode: SimNode | null = null;
	let selectedNode: SimNode | null = null;
	let draggedNode: SimNode | null = null;
	let isPanning = false;
	let pointerDownX = 0;
	let pointerDownY = 0;
	let lastPointerX = 0;
	let lastPointerY = 0;
	let pointerMoved = false;

	let alpha = 1;
	let rafId = 0;

	const ctx = canvas.getContext("2d");
	if (!ctx) return;

	const tooltip = root.querySelector<HTMLElement>("[data-graph-tooltip]");
	const tooltipTitle = tooltip?.querySelector<HTMLElement>("[data-tip-title]");
	const tooltipMeta = tooltip?.querySelector<HTMLElement>("[data-tip-meta]");
	const tooltipDesc = tooltip?.querySelector<HTMLElement>("[data-tip-desc]");
	const tooltipLink =
		tooltip?.querySelector<HTMLAnchorElement>("[data-tip-link]");
	const statsEl = root.querySelector<HTMLElement>("[data-graph-stats]");

	function updateStats() {
		if (!statsEl) return;
		const visiblePosts = nodes.filter(
			(n) => n.visible && n.type === "post",
		).length;
		const visibleEdges = edges.filter(
			(e) => e.source.visible && e.target.visible,
		).length;
		statsEl.textContent = `${visiblePosts} 篇文章 · ${visibleEdges} 条关联`;
	}

	function updateTooltip(node: SimNode | null) {
		if (!tooltip) return;
		if (!node) {
			tooltip.hidden = true;
			return;
		}
		tooltip.hidden = false;
		if (tooltipTitle) tooltipTitle.textContent = node.label;
		if (tooltipMeta) {
			const neighborCount = [...(adjacency.get(node.id) ?? [])].filter(
				(id) => nodeMap.get(id)?.visible,
			).length;
			tooltipMeta.textContent =
				node.type === "post"
					? `${node.topicTitle || "文章"} · ${neighborCount} 个关联节点`
					: `标签节点 · 关联 ${neighborCount} 篇文章`;
		}
		if (tooltipDesc) {
			tooltipDesc.textContent =
				node.type === "post"
					? node.description || "点击节点阅读完整文章。"
					: "点击查看该标签下的所有文章。";
		}
		if (tooltipLink) {
			tooltipLink.href = node.url;
			tooltipLink.textContent =
				node.type === "post" ? "阅读文章 →" : "查看标签文章 →";
		}
	}

	function resize() {
		const rect = stage.getBoundingClientRect();
		width = Math.max(240, Math.round(rect.width));
		height = Math.max(isLocal ? 230 : 360, Math.round(rect.height));
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		canvas.width = Math.round(width * dpr);
		canvas.height = Math.round(height * dpr);
		canvas.style.width = `${width}px`;
		canvas.style.height = `${height}px`;
		draw();
	}

	function screenToWorld(sx: number, sy: number) {
		return {
			x: (sx - width / 2 - panX) / zoom,
			y: (sy - height / 2 - panY) / zoom,
		};
	}

	function worldToScreen(wx: number, wy: number) {
		return {
			x: wx * zoom + width / 2 + panX,
			y: wy * zoom + height / 2 + panY,
		};
	}

	function findNodeAt(sx: number, sy: number): SimNode | null {
		const { x, y } = screenToWorld(sx, sy);
		let best: SimNode | null = null;
		let bestDist = Number.POSITIVE_INFINITY;
		for (const n of nodes) {
			if (!n.visible) continue;
			const dx = n.x - x;
			const dy = n.y - y;
			const hitRadius = (n.radius + 7) / Math.max(0.65, zoom);
			const d = Math.hypot(dx, dy);
			if (d <= hitRadius && d < bestDist) {
				best = n;
				bestDist = d;
			}
		}
		return best;
	}

	function stepPhysics() {
		const activeNodes = nodes.filter((n) => n.visible);
		const repulsion = isLocal ? 3200 : 5400;
		const centerPull = isLocal ? 0.024 : 0.013;
		const damping = 0.84;

		for (let i = 0; i < activeNodes.length; i++) {
			const a = activeNodes[i];
			for (let j = i + 1; j < activeNodes.length; j++) {
				const b = activeNodes[j];
				let dx = b.x - a.x;
				let dy = b.y - a.y;
				let distSq = dx * dx + dy * dy;
				if (distSq < 1) {
					dx = (hashSeed(a.id + b.id) - 0.5) * 2;
					dy = (hashSeed(b.id + a.id) - 0.5) * 2;
					distSq = dx * dx + dy * dy + 1;
				}
				const dist = Math.sqrt(distSq);
				const force = (repulsion / distSq) * alpha;
				const fx = (dx / dist) * force;
				const fy = (dy / dist) * force;
				a.vx -= fx;
				a.vy -= fy;
				b.vx += fx;
				b.vy += fy;
			}
		}

		for (const edge of edges) {
			if (!edge.source.visible || !edge.target.visible) continue;
			const dx = edge.target.x - edge.source.x;
			const dy = edge.target.y - edge.source.y;
			const dist = Math.hypot(dx, dy) || 1;
			const ideal =
				edge.kind === "link"
					? isLocal
						? 88
						: 122
					: edge.kind === "topic"
						? 134
						: 102;
			const stiffness =
				edge.kind === "link" ? 0.062 : edge.kind === "topic" ? 0.032 : 0.024;
			const force = (dist - ideal) * stiffness * alpha;
			const fx = (dx / dist) * force;
			const fy = (dy / dist) * force;
			edge.source.vx += fx;
			edge.source.vy += fy;
			edge.target.vx -= fx;
			edge.target.vy -= fy;
		}

		for (const n of activeNodes) {
			if (n === draggedNode) {
				n.vx = 0;
				n.vy = 0;
				continue;
			}
			if (isLocal && n.id === focusSlug) {
				n.vx += (0 - n.x) * 0.14;
				n.vy += (0 - n.y) * 0.14;
			} else {
				n.vx += (0 - n.x) * centerPull * alpha;
				n.vy += (0 - n.y) * centerPull * alpha;
			}
			n.vx *= damping;
			n.vy *= damping;
			const maxSpeed = 12;
			const speed = Math.hypot(n.vx, n.vy);
			if (speed > maxSpeed) {
				n.vx = (n.vx / speed) * maxSpeed;
				n.vy = (n.vy / speed) * maxSpeed;
			}
			n.x += n.vx;
			n.y += n.vy;
		}

		alpha *= 0.985;
	}

	function fitToView() {
		const activeNodes = nodes.filter((n) => n.visible);
		if (!activeNodes.length) return;
		let minX = Number.POSITIVE_INFINITY;
		let maxX = Number.NEGATIVE_INFINITY;
		let minY = Number.POSITIVE_INFINITY;
		let maxY = Number.NEGATIVE_INFINITY;
		for (const n of activeNodes) {
			if (n.x < minX) minX = n.x;
			if (n.x > maxX) maxX = n.x;
			if (n.y < minY) minY = n.y;
			if (n.y > maxY) maxY = n.y;
		}
		const pad = isLocal ? 58 : 72;
		const spanX = Math.max(120, maxX - minX + pad * 2);
		const spanY = Math.max(120, maxY - minY + pad * 2);
		zoom = Math.max(
			0.55,
			Math.min(1.35, Math.min(width / spanX, height / spanY)),
		);
		panX = -((minX + maxX) / 2) * zoom;
		panY = -((minY + maxY) / 2) * zoom;
	}

	function draw() {
		if (!ctx) return;
		ctx.save();
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);

		const activeFocus = hoveredNode || selectedNode;
		const focusNeighbors = activeFocus ? adjacency.get(activeFocus.id) : null;
		const searchMatches = getSearchMatches();

		const isHighlighted = (node: SimNode) => {
			if (activeFocus) {
				return node === activeFocus || Boolean(focusNeighbors?.has(node.id));
			}
			if (searchMatches) {
				return searchMatches.has(node.id);
			}
			return true;
		};

		// Draw edges
		for (const edge of edges) {
			if (!edge.source.visible || !edge.target.visible) continue;
			const a = worldToScreen(edge.source.x, edge.source.y);
			const b = worldToScreen(edge.target.x, edge.target.y);
			const connectedToFocus =
				activeFocus &&
				(edge.source === activeFocus || edge.target === activeFocus);

			ctx.beginPath();
			ctx.moveTo(a.x, a.y);
			ctx.lineTo(b.x, b.y);

			if (edge.kind === "tag") {
				ctx.setLineDash([3, 4]);
			} else if (edge.kind === "topic") {
				ctx.setLineDash([5, 3]);
			} else {
				ctx.setLineDash([]);
			}

			if (connectedToFocus) {
				ctx.strokeStyle = isDark
					? "rgba(86, 204, 224, 0.85)"
					: "rgba(14, 116, 144, 0.78)";
				ctx.lineWidth = edge.kind === "link" ? 2.1 : 1.4;
			} else if (activeFocus || searchMatches) {
				ctx.strokeStyle = isDark
					? "rgba(148, 163, 184, 0.08)"
					: "rgba(100, 116, 139, 0.09)";
				ctx.lineWidth = 1;
			} else if (edge.kind === "link") {
				ctx.strokeStyle = isDark
					? "rgba(86, 204, 224, 0.42)"
					: "rgba(14, 116, 144, 0.34)";
				ctx.lineWidth = 1.5;
			} else if (edge.kind === "topic") {
				ctx.strokeStyle = isDark
					? "rgba(148, 163, 184, 0.24)"
					: "rgba(100, 116, 139, 0.22)";
				ctx.lineWidth = 1.1;
			} else {
				ctx.strokeStyle = isDark
					? "rgba(148, 163, 184, 0.16)"
					: "rgba(100, 116, 139, 0.16)";
				ctx.lineWidth = 0.95;
			}
			ctx.stroke();
		}
		ctx.setLineDash([]);

		// Draw nodes (tags first, posts on top, focused node last)
		const ordered = nodes
			.filter((n) => n.visible)
			.sort((a, b) => {
				if (a === activeFocus) return 1;
				if (b === activeFocus) return -1;
				if (a.type !== b.type) return a.type === "tag" ? -1 : 1;
				return a.degree - b.degree;
			});

		for (const node of ordered) {
			const pos = worldToScreen(node.x, node.y);
			const hi = isHighlighted(node);
			const isCurrentPage = Boolean(focusSlug && node.id === focusSlug);
			const r = node.radius * Math.max(0.82, Math.min(1.25, zoom));

			ctx.globalAlpha = hi ? 1 : 0.17;

			// Starlight halo for current page or hovered node
			if (node === activeFocus || isCurrentPage) {
				ctx.beginPath();
				ctx.arc(pos.x, pos.y, r + 6, 0, Math.PI * 2);
				ctx.fillStyle = isDark
					? "rgba(86, 204, 224, 0.22)"
					: "rgba(14, 116, 144, 0.16)";
				ctx.fill();
			}

			ctx.beginPath();
			ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
			if (node.type === "tag") {
				ctx.fillStyle = isDark
					? "rgba(30, 41, 59, 0.92)"
					: "rgba(255, 255, 255, 0.95)";
				ctx.fill();
				ctx.lineWidth = 1.6;
				ctx.strokeStyle = node.color;
				ctx.stroke();
			} else {
				ctx.fillStyle = node.color;
				ctx.fill();
				if (isCurrentPage || node === activeFocus) {
					ctx.lineWidth = 2;
					ctx.strokeStyle = isDark ? "#ffffff" : "#0f172a";
					ctx.stroke();
				}
			}

			// Draw labels selectively for crispness without clutter
			const shouldShowLabel =
				node === activeFocus ||
				isCurrentPage ||
				(activeFocus && focusNeighbors?.has(node.id)) ||
				searchMatches?.has(node.id) ||
				(node.type === "post" && (zoom >= 0.78 || node.degree >= 4)) ||
				(node.type === "tag" && zoom >= 1.15);

			if (shouldShowLabel) {
				const maxLen = node === activeFocus ? 32 : isLocal ? 16 : 18;
				const text =
					node.label.length > maxLen
						? `${node.label.slice(0, maxLen - 1)}…`
						: node.label;
				const fontSize =
					node === activeFocus ? 12.5 : node.type === "post" ? 11.5 : 10.5;
				ctx.font = `${node === activeFocus || isCurrentPage ? "600" : "500"} ${fontSize}px system-ui, -apple-system, "PingFang SC", sans-serif`;
				ctx.textAlign = "center";
				ctx.textBaseline = "top";

				const labelY = pos.y + r + 5;
				if (node === activeFocus || isCurrentPage) {
					const metrics = ctx.measureText(text);
					const pw = metrics.width + 12;
					const ph = fontSize + 7;
					ctx.fillStyle = isDark
						? "rgba(15, 26, 30, 0.9)"
						: "rgba(255, 255, 255, 0.94)";
					ctx.beginPath();
					ctx.roundRect(pos.x - pw / 2, labelY - 2, pw, ph, 6);
					ctx.fill();
				}

				ctx.fillStyle =
					node === activeFocus || isCurrentPage
						? isDark
							? "#f1f5f9"
							: "#0f172a"
						: isDark
							? "rgba(226, 232, 240, 0.84)"
							: "rgba(30, 41, 59, 0.82)";
				ctx.fillText(text, pos.x, labelY + 1);
			}
		}

		ctx.globalAlpha = 1;
		ctx.restore();
	}

	function tick() {
		rafId = 0;
		if (alpha > 0.005 || draggedNode) {
			stepPhysics();
			draw();
			rafId = requestAnimationFrame(tick);
		} else {
			draw();
		}
	}

	function wake(heat = 0.35) {
		alpha = Math.max(alpha, heat);
		if (!rafId && !reducedMotion) {
			rafId = requestAnimationFrame(tick);
		} else if (reducedMotion) {
			for (let i = 0; i < 40; i++) stepPhysics();
			draw();
		}
	}

	// Pre-settle initial layout cleanly before first paint
	refreshVisibility();
	for (let i = 0; i < 180; i++) {
		stepPhysics();
	}
	alpha = reducedMotion ? 0 : 0.14;
	resize();
	fitToView();
	updateStats();
	draw();
	if (!reducedMotion) {
		rafId = requestAnimationFrame(tick);
	}

	// Pointer interactions
	canvas.addEventListener("pointerdown", (event) => {
		const rect = canvas.getBoundingClientRect();
		const sx = event.clientX - rect.left;
		const sy = event.clientY - rect.top;
		pointerDownX = sx;
		pointerDownY = sy;
		lastPointerX = sx;
		lastPointerY = sy;
		pointerMoved = false;

		const hit = findNodeAt(sx, sy);
		if (hit) {
			draggedNode = hit;
			canvas.setPointerCapture(event.pointerId);
			canvas.style.cursor = "grabbing";
			wake(0.4);
		} else {
			isPanning = true;
			canvas.setPointerCapture(event.pointerId);
			canvas.style.cursor = "grabbing";
		}
	});

	canvas.addEventListener("pointermove", (event) => {
		const rect = canvas.getBoundingClientRect();
		const sx = event.clientX - rect.left;
		const sy = event.clientY - rect.top;

		if (Math.hypot(sx - pointerDownX, sy - pointerDownY) > 4) {
			pointerMoved = true;
		}

		if (draggedNode) {
			const world = screenToWorld(sx, sy);
			draggedNode.x = world.x;
			draggedNode.y = world.y;
			wake(0.28);
			draw();
			return;
		}

		if (isPanning) {
			panX += sx - lastPointerX;
			panY += sy - lastPointerY;
			lastPointerX = sx;
			lastPointerY = sy;
			draw();
			return;
		}

		const hit = findNodeAt(sx, sy);
		if (hit !== hoveredNode) {
			hoveredNode = hit;
			canvas.style.cursor = hit ? "pointer" : "grab";
			updateTooltip(hoveredNode || selectedNode);
			draw();
		}
	});

	canvas.addEventListener("pointerup", (event) => {
		const rect = canvas.getBoundingClientRect();
		const sx = event.clientX - rect.left;
		const sy = event.clientY - rect.top;

		if (draggedNode && !pointerMoved) {
			if (event.pointerType === "touch" && selectedNode !== draggedNode) {
				selectedNode = draggedNode;
				updateTooltip(selectedNode);
			} else if (draggedNode.url) {
				window.location.href = draggedNode.url;
			}
		} else if (!draggedNode && !pointerMoved) {
			const hit = findNodeAt(sx, sy);
			if (!hit && selectedNode) {
				selectedNode = null;
				updateTooltip(null);
				draw();
			}
		}

		draggedNode = null;
		isPanning = false;
		canvas.style.cursor = hoveredNode ? "pointer" : "grab";
	});

	canvas.addEventListener("pointerleave", () => {
		if (!draggedNode && hoveredNode) {
			hoveredNode = null;
			updateTooltip(selectedNode);
			draw();
		}
	});

	canvas.addEventListener(
		"wheel",
		(event) => {
			event.preventDefault();
			const rect = canvas.getBoundingClientRect();
			const sx = event.clientX - rect.left;
			const sy = event.clientY - rect.top;
			const factor = event.deltaY < 0 ? 1.12 : 0.89;
			const nextZoom = Math.max(0.45, Math.min(2.6, zoom * factor));
			const ratio = nextZoom / zoom;
			panX = sx - width / 2 - (sx - width / 2 - panX) * ratio;
			panY = sy - height / 2 - (sy - height / 2 - panY) * ratio;
			zoom = nextZoom;
			draw();
		},
		{ passive: false },
	);

	// Toolbar controls
	const searchInput = root.querySelector<HTMLInputElement>(
		"[data-graph-search]",
	);
	searchInput?.addEventListener("input", () => {
		searchQuery = searchInput.value;
		const matches = getSearchMatches();
		if (matches && matches.size === 1) {
			const onlyId = [...matches][0];
			const target = nodeMap.get(onlyId);
			if (target) {
				selectedNode = target;
				updateTooltip(target);
				panX = -target.x * zoom;
				panY = -target.y * zoom;
			}
		}
		draw();
	});

	const tagsToggle = root.querySelector<HTMLButtonElement>(
		"[data-graph-toggle-tags]",
	);
	tagsToggle?.addEventListener("click", () => {
		showTags = !showTags;
		tagsToggle.setAttribute("aria-pressed", String(showTags));
		tagsToggle.classList.toggle("is-active", showTags);
		refreshVisibility();
		updateStats();
		wake(0.45);
		draw();
	});

	const topicButtons = Array.from(
		root.querySelectorAll<HTMLButtonElement>("[data-graph-topic]"),
	);
	for (const btn of topicButtons) {
		btn.addEventListener("click", () => {
			activeTopic = btn.dataset.graphTopic || "";
			for (const b of topicButtons) {
				const active = (b.dataset.graphTopic || "") === activeTopic;
				b.setAttribute("aria-pressed", String(active));
				b.classList.toggle("is-active", active);
			}
			selectedNode = null;
			updateTooltip(null);
			refreshVisibility();
			updateStats();
			fitToView();
			wake(0.35);
		});
	}

	root
		.querySelector<HTMLButtonElement>("[data-graph-zoom-in]")
		?.addEventListener("click", () => {
			zoom = Math.min(2.6, zoom * 1.2);
			draw();
		});
	root
		.querySelector<HTMLButtonElement>("[data-graph-zoom-out]")
		?.addEventListener("click", () => {
			zoom = Math.max(0.45, zoom / 1.2);
			draw();
		});
	root
		.querySelector<HTMLButtonElement>("[data-graph-reset]")
		?.addEventListener("click", () => {
			selectedNode = null;
			updateTooltip(null);
			fitToView();
			draw();
		});

	const expandBtn = root.querySelector<HTMLButtonElement>(
		"[data-graph-expand]",
	);
	expandBtn?.addEventListener("click", () => {
		const expanded = root.classList.toggle("is-fullscreen");
		expandBtn.setAttribute("aria-pressed", String(expanded));
		requestAnimationFrame(() => {
			resize();
			fitToView();
			draw();
		});
	});

	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && root.classList.contains("is-fullscreen")) {
			root.classList.remove("is-fullscreen");
			expandBtn?.setAttribute("aria-pressed", "false");
			requestAnimationFrame(() => {
				resize();
				fitToView();
				draw();
			});
		}
	});

	const resizeObserver = new ResizeObserver(() => {
		resize();
	});
	resizeObserver.observe(stage);

	const themeObserver = new MutationObserver(() => {
		refreshColors();
		draw();
	});
	themeObserver.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["class", "data-theme"],
	});
}
