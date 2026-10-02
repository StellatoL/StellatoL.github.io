<script lang="ts">
import { onMount } from "svelte";
import { type SearchHit, safeExcerpt, searchNotes } from "../utils/search";
export let topics: { slug: string; title: string }[] = [];
export let variant: "dialog" | "page" = "dialog";
let query = "";
let topic: string[] = [];
let status: string[] = [];
let kind: string[] = [];
let results: SearchHit[] = [];
let total = 0;
let nextBatch: (() => Promise<SearchHit[]>) | undefined;
let loadingMore = false;
let moreFailed = false;
let state: "idle" | "loading" | "success" | "error" = "idle";
let mounted = false;
let sequence = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
$: prefix = variant === "page" ? "page-search" : "search";
$: if (mounted) schedule(query, topic, status, kind);
function schedule(
	text: string,
	selectedTopics: string[],
	selectedStatus: string[],
	selectedKind: string[],
) {
	clearTimeout(timer);
	const request = ++sequence;
	results = [];
	total = 0;
	nextBatch = undefined;
	loadingMore = false;
	moreFailed = false;
	const normalized = text.trim();
	if (variant === "page") {
		const params = new URLSearchParams();
		if (normalized) params.set("q", normalized);
		for (const value of selectedTopics) params.append("topic", value);
		for (const value of selectedStatus) params.append("status", value);
		for (const value of selectedKind) params.append("kind", value);
		history.replaceState(
			null,
			"",
			`${location.pathname}${params.size ? `?${params.toString()}` : ""}${location.hash}`,
		);
	}
	if (!normalized) {
		state = "idle";
		return;
	}
	state = "loading";
	timer = setTimeout(async () => {
		try {
			const response = await searchNotes(normalized, {
				topic: selectedTopics,
				status: selectedStatus,
				kind: selectedKind,
			});
			if (request !== sequence) return;
			results = response.results;
			total = response.total;
			nextBatch = response.next;
			state = "success";
		} catch {
			if (request === sequence) state = "error";
		}
	}, 200);
}
function clear() {
	query = "";
	document.getElementById(`${prefix}-input`)?.focus();
}
function retry() {
	schedule(query, topic, status, kind);
}
async function loadMore() {
	if (!nextBatch || loadingMore) return;
	const request = sequence;
	const next = nextBatch;
	loadingMore = true;
	moreFailed = false;
	try {
		const batch = await next();
		if (request === sequence) results = [...results, ...batch];
	} catch {
		if (request === sequence) moreFailed = true;
	} finally {
		if (request === sequence) loadingMore = false;
	}
}
onMount(() => {
	if (variant === "page") {
		const params = new URLSearchParams(location.search);
		query = params.get("q") || "";
		topic = params.getAll("topic");
		status = params.getAll("status");
		kind = params.getAll("kind");
	}
	mounted = true;
	return () => {
		clearTimeout(timer);
		sequence++;
	};
});
</script>

<div class:full-search={variant==='page'}>
  <form class="search-input-wrap" role="search" on:submit|preventDefault={retry}>
    <label class="sr-only" for={`${prefix}-input`}>搜索笔记</label>
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/></svg>
    <input id={`${prefix}-input`} bind:value={query} type="search" autocomplete="off" placeholder="搜索概念、课程或代码…" aria-controls={`${prefix}-results`}/>
    {#if query}<button type="button" class="text-link small" data-search-clear on:click={clear}>清除</button>{/if}
  </form>
  {#if variant==='page'}
    <div class="search-filters">
      <fieldset><legend>专题</legend><div class="filter-options">{#each topics as item}<label class="filter-chip"><input type="checkbox" bind:group={topic} value={item.slug}/>{item.title}</label>{/each}</div></fieldset>
      <fieldset><legend>状态</legend><div class="filter-options">{#each [{value:'inbox',label:'待整理'},{value:'growing',label:'更新中'},{value:'reviewed',label:'已校核'}] as item}<label class="filter-chip"><input type="checkbox" bind:group={status} value={item.value}/>{item.label}</label>{/each}</div></fieldset>
      <fieldset><legend>类型</legend><div class="filter-options"><label class="filter-chip"><input type="checkbox" bind:group={kind} value="note"/>笔记</label><label class="filter-chip"><input type="checkbox" bind:group={kind} value="resource"/>资源导读</label></div></fieldset>
    </div>
  {/if}
  <div id={`${prefix}-status`} class="search-state small muted" role="status" aria-live="polite">
    {#if state==='idle'}从一个关键词开始，例如「指针」「STM32」或「电路」。
    {:else if state==='loading'}正在搜索…
    {:else if state==='error'}搜索暂时无法加载。请检查网络后 <button class="text-link" on:click={retry}>重试</button>，也可以 <a class="text-link" href="/notes/">浏览知识库</a>。
    {:else if total===0}没有找到相关笔记，试试更短的关键词或减少筛选条件。
    {:else}找到 {total} 条结果{total>results.length?`，显示前 ${results.length} 条`:''}。{/if}
  </div>
  <div id={`${prefix}-results`} class="search-results" aria-busy={state==='loading'}>
    {#each results as item}<a class="search-result" href={item.url}><span class="search-result-title">{item.meta.title||'阅读笔记'}<span aria-hidden="true">↗</span></span><p>{@html safeExcerpt(item.excerpt)}</p></a>{/each}
  </div>
  {#if variant==='page'&&state==='success'&&results.length<total}
    <div class="search-state"><button class="button" on:click={loadMore} disabled={loadingMore}>{loadingMore?'正在加载…':moreFailed?'加载失败，重试':'加载更多结果'}</button></div>
  {/if}
  {#if variant==='dialog'}<div class="search-dialog-footer"><span class="small muted">Tab 切换 · Enter 打开 · Esc 关闭</span><a class="text-link small" href={`/search/${query?'?q='+encodeURIComponent(query):''}`}>完整搜索与筛选 →</a></div>{/if}
  <noscript><p>搜索需要 JavaScript。你可以直接<a href="/notes/">浏览全部笔记</a>。</p></noscript>
</div>
