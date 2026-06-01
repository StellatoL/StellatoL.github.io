# Blog Modernization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. User rule overrides normal commit guidance: do not commit, deploy, or push until the user has personally verified the local site.

**Goal:** Modernize the existing Hexo/NexT blog with a stable, minimal visual layer and lighter runtime configuration.

**Architecture:** Keep Hexo 7.3.0 and NexT/Gemini. Apply most UI changes through NexT's supported custom stylesheet hook at `source/_data/styles.css`, with limited config toggles in `_config.yml` and `themes/next/_config.yml`. Avoid theme migration and avoid editing generated `public/` output by hand.

**Tech Stack:** Hexo, NexT theme, Stylus/CSS custom files, npm scripts (`clean`, `build`, `server`).

---

## File Structure

- Modify: `source/_data/styles.css`
  - Replace the current animated liquid-glass override with a restrained modern CSS layer.
  - Owns card surfaces, typography rhythm, nav polish, tag/category/archive readability, post body readability, responsive behavior, and search overlay cleanup.

- Modify: `themes/next/_config.yml`
  - Disable heavy visual runtime features: `darkmode_js`, `motion`, `pace`, `three`.
  - Preserve content features: `local_search`, `pdf`, `mermaid`, `math`.
  - Consider disabling `pjax` if build/runtime shows CDN or navigation instability; default plan is to disable it for stability.
  - Disable `busuanzi_count` unless visitor counters are intentionally kept.

- Modify: `_config.yml`
  - Disable `myliverd` Live2D for stability and fewer external requests.

- Modify: `source/_data/head.swig`
  - Remove the manual jQuery CDN injection if no longer needed after disabling pjax/external plugin paths.

- Do not modify:
  - `public/`
  - `.deploy_git/`
  - files outside `C:\Blog`
  - Git history or remote state

---

### Task 1: Baseline And Safety Checks

**Files:**
- Read only: `package.json`
- Read only: `_config.yml`
- Read only: `themes/next/_config.yml`
- Read only: `source/_data/styles.css`
- Read only: `source/_data/head.swig`

- [ ] **Step 1: Confirm worktree scope**

Run:

```powershell
Get-Location
Get-ChildItem -Force C:\Blog | Select-Object Name
```

Expected:

- Work happens under `C:\Blog`.
- Do not touch the separate generated GitHub Pages repository.

- [ ] **Step 2: Confirm no Git commit will be made**

Run:

```powershell
git -C C:\Blog status --short
```

Expected:

- If `C:\Blog` is not a Git repository, note that no commit action applies.
- If it is a Git repository in the user's environment, only inspect status and do not commit.

- [ ] **Step 3: Run baseline build**

Run:

```powershell
npm run clean
npm run build
```

Expected:

- Build succeeds before edits, or any pre-existing failure is recorded before changing files.

---

### Task 2: Disable Heavy Runtime Features

**Files:**
- Modify: `_config.yml`
- Modify: `themes/next/_config.yml`
- Optional modify: `source/_data/head.swig`

- [ ] **Step 1: Update `_config.yml` Live2D setting**

Change:

```yaml
myliverd:
  enable: true
```

To:

```yaml
myliverd:
  enable: false
```

Expected:

- Live2D no longer injects external widget code.

- [ ] **Step 2: Update `themes/next/_config.yml` visual feature toggles**

Change these settings:

```yaml
darkmode_js:
  enable: false

pjax: false

busuanzi_count:
  enable: false

motion:
  enable: false

pace:
  enable: false

three:
  enable: false
  three_waves: false
  canvas_lines: false
  canvas_sphere: false
```

Keep these settings enabled:

```yaml
local_search:
  enable: true

pdf:
  enable: true

mermaid:
  enable: true
```

Expected:

- Generated pages drop 3D background, loading bar, motion animation, visitor counter scripts, pjax CDN dependency, and external darkmode plugin.
- Search, PDF, and mermaid remain available.

- [ ] **Step 3: Clean `source/_data/head.swig`**

Current file:

```html
<script src="https://cdn.jsdelivr.net/npm/jquery@3.6.0/dist/jquery.min.js"></script>
```

Replace with an empty file, or a short HTML comment:

```html
<!-- Custom head intentionally left minimal for stability. -->
```

Expected:

- No manual jQuery CDN request is injected from the custom head hook.

- [ ] **Step 4: Build after config-only changes**

Run:

```powershell
npm run clean
npm run build
```

Expected:

- Build succeeds.
- If build fails, revert only the last config change that caused the failure and document it before continuing.

---

### Task 3: Replace The Custom Stylesheet

**Files:**
- Modify: `source/_data/styles.css`

- [ ] **Step 1: Replace animated glass with stable design tokens**

Use `:root` variables for colors, spacing, borders, shadows, and typography. Required shape:

```css
:root {
  --st-bg: #f5f6f8;
  --st-surface: rgba(255, 255, 255, 0.92);
  --st-surface-solid: #ffffff;
  --st-text: #202327;
  --st-muted: #6f7782;
  --st-border: rgba(32, 35, 39, 0.10);
  --st-accent: #2f6f73;
  --st-accent-soft: rgba(47, 111, 115, 0.10);
  --st-radius: 8px;
  --st-shadow: 0 10px 28px rgba(15, 23, 42, 0.06);
  --st-max-width: 1080px;
}
```

Expected:

- No animated `@keyframes rotate-sheen`.
- No rotating conic gradients.
- No card scale transform.
- No heavy page-wide blur.

- [ ] **Step 2: Define global page and typography styles**

Apply:

```css
html {
  scroll-behavior: smooth;
}

body {
  background:
    radial-gradient(circle at top left, rgba(47, 111, 115, 0.10), transparent 32rem),
    linear-gradient(180deg, #f7f8fa 0%, var(--st-bg) 42%, #eef1f4 100%);
  color: var(--st-text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", "PingFang SC", Arial, sans-serif;
  line-height: 1.78;
}
```

Expected:

- Background is stable CSS, not a heavy fixed image blur.
- Text is readable on desktop and mobile.

- [ ] **Step 3: Modernize header and navigation**

Target selectors:

- `.header`
- `.header-inner`
- `.site-brand-container`
- `.brand`
- `.site-title`
- `.site-nav`
- `.menu`
- `.menu-item a`
- `.menu-item-active a`

Expected:

- Header looks like a quiet fixed-width top bar.
- Navigation is clear and scan-friendly.
- Mobile menu remains functional because original NexT classes are preserved.

- [ ] **Step 4: Modernize content cards**

Target selectors:

- `.main-inner`
- `.content-wrap`
- `.post-block`
- `.posts-expand .post-title`
- `.posts-expand .post-title-link`
- `.post-meta`
- `.post-body`
- `.post-button .btn`
- `.posts-expand .post-eof`

Expected:

- Homepage uses card-like post entries.
- Titles and metadata have clear hierarchy.
- Excerpts do not feel like raw full-width article dumps.
- Read-more button is visible and restrained.

- [ ] **Step 5: Improve directory pages**

Target selectors:

- `.tag-cloud`
- `.tag-cloud-title`
- `.tag-cloud-tags a`
- `.category-all-page`
- `.category-list`
- `.category-list-item`
- `.category-list-count`
- `.posts-collapse`
- `.collection-title`
- `.collection-year`

Expected:

- Tags look like consistent pills, not a chaotic cloud.
- Categories read like a nested directory tree.
- Archives remain chronological with clearer year and row spacing.

- [ ] **Step 6: Improve article readability and embedded content**

Target selectors:

- `.post-body h1` through `.post-body h6`
- `.post-body p`
- `.post-body a`
- `.post-body blockquote`
- `.post-body table`
- `.post-body figure.highlight`
- `.table-container`
- `.pdfobject-container`
- `.sidebar-inner`
- `.post-toc-wrap`

Expected:

- Article body has comfortable line length and heading rhythm.
- Tables and code blocks scroll horizontally instead of breaking layout.
- PDF containers are responsive.
- Desktop TOC remains readable.

- [ ] **Step 7: Add responsive polish**

Add media queries for:

```css
@media (max-width: 991px) { ... }
@media (max-width: 767px) { ... }
@media (prefers-reduced-motion: reduce) { ... }
```

Expected:

- No text overlap on mobile.
- Cards keep stable dimensions and spacing.
- Users who prefer reduced motion get no transitions.

---

### Task 4: Build Verification

**Files:**
- Generated by Hexo: `public/` after `npm run build`
- Do not hand-edit: `public/`

- [ ] **Step 1: Clean and rebuild**

Run:

```powershell
npm run clean
npm run build
```

Expected:

- Build exits successfully.
- Generated files are updated by Hexo only.

- [ ] **Step 2: Search generated output for removed heavy features**

Run:

```powershell
rg -n "three.min.js|three-waves|velocity.min.js|pace.min.js|darkmode-js|busuanzi|live2d|pjax.min.js" public
```

Expected:

- Ideally no matches for disabled features.
- If `velocity` remains because NexT includes it despite motion off, verify it is not actively needed or decide whether further theme-safe removal is worth the risk.

- [ ] **Step 3: Search generated output for preserved features**

Run:

```powershell
rg -n "local-search|pdfobject|mermaid|MathJax|mathjax" public
```

Expected:

- Local search remains available.
- PDF/mermaid/math support remains where needed or on demand.

---

### Task 5: Local Server And User Validation

**Files:**
- No manual file edits in this task.

- [ ] **Step 1: Start local server**

Run:

```powershell
npm run server
```

Expected:

- Hexo reports a local URL, usually `http://localhost:4000/`.
- Keep server running for user validation.

- [ ] **Step 2: User validates core pages**

User should inspect:

- `/`
- `/archives/`
- `/categories/`
- `/tags/`
- `/about/`
- one long article
- one PDF article such as a notes/PDF page
- one code-heavy article

Expected:

- User confirms visual direction and core navigation.
- No GitHub commit, deploy, or push is performed before this confirmation.

- [ ] **Step 3: Fix validation feedback**

If the user reports visual or functional issues:

- Make scoped CSS/config fixes.
- Re-run `npm run build`.
- Restart or refresh local server.
- Ask the user to verify again.

Expected:

- Final local result is approved by the user.

---

## Completion Rule

This plan is complete only when:

- Build succeeds.
- Heavy visual scripts are removed or intentionally kept with a documented reason.
- Core pages render locally.
- The user personally verifies the local site.
- No commit or push has been made before that verification.
