---
doc_type: design
status: approved
project: Stellato Hexo blog
date: 2026-06-01
scope: Stable modernization of the existing Hexo NexT blog
commit_policy: Do not commit or push until the user has personally verified the local site.
---

# Blog Modernization Design

## Goal

Refactor the blog toward a modern, minimal, stable reading experience while keeping the existing Hexo and NexT/Gemini stack. The result should visually reference `https://blog.five-plus-one.com/` in clarity and card-based listing logic, without migrating themes or introducing fragile dependencies.

## Constraints

- Only modify files inside `C:\Blog`.
- Do not modify the generated GitHub Pages repository directly.
- Do not commit or push to GitHub until the user has personally verified the local result.
- Stability has priority over visual novelty.
- Preserve current content support: posts, pages, categories, tags, archives, local search, code highlighting, PDF embeds, and math/diagram support.

## Current Context

The project is a Hexo 7.3.0 site using the NexT theme with the Gemini scheme. Customization already exists through NexT custom file paths:

- `source/_data/styles.css`
- `source/_data/head.swig`
- `source/_data/variables.styl`

The current generated site loads several visual or interaction features that affect stability and performance:

- `three` background effects
- NexT motion animations
- Pace loading bar
- external darkmode plugin
- Live2D plugin from CDN
- busuanzi counters
- pjax configured through CDN

## Approach

Use a conservative overlay strategy:

1. Keep NexT/Gemini as the theme and avoid theme migration.
2. Concentrate visual changes in `source/_data/styles.css`.
3. Use theme and site config only for low-risk feature toggles.
4. Avoid changing article Markdown content unless a specific rendering issue is discovered during verification.
5. Prefer static CSS and native browser behavior over extra JavaScript.

## Visual Design

The visual language should be quiet, technical, and polished:

- Use a light neutral background with a subtle surface hierarchy.
- Replace animated liquid-glass effects with restrained cards.
- Use 8px-oriented radius for cards and controls unless NexT structure forces a slightly larger radius.
- Use light borders and small shadows for separation.
- Keep color accents sparse: mostly text black/gray, muted blue-gray or teal for active links and metadata.
- Remove rotating sheen, heavy blur, large hover lifts, and scale transforms.
- Improve spacing so the page reads as a deliberate article index instead of full article dumps.

## Information Architecture

Global navigation stays stable and predictable:

- Home
- Notes
- Tags
- Categories
- Archives
- About

Home page behavior:

- Present posts as clean article cards.
- Emphasize title, date, category, tags where available, short excerpt, and read-more action.
- Avoid oversized decorative hero work for this pass because the user selected stability first.

Directory pages:

- Categories should read as a clear nested directory tree with counts.
- Tags should become ordered, scan-friendly tag pills rather than an overly variable tag cloud.
- Archives should remain chronological but improve year/month hierarchy and row spacing.

Post pages:

- Preserve NexT's table of contents behavior.
- Keep desktop TOC readable and avoid forcing mobile TOC into the viewport.
- Keep article body readable with better line length, heading rhythm, table/code overflow handling, and PDF container sizing.

## Performance Design

Disable or reduce non-essential front-end features:

- Turn off `three`.
- Turn off `motion`.
- Turn off `pace`.
- Prefer disabling Live2D for production stability.
- Consider disabling external darkmode plugin; if dark mode remains desired, use NexT/native CSS behavior where possible.
- Keep `local_search` enabled because it is useful to site navigation.
- Keep PDF/math/mermaid features because existing content appears to use them.
- Keep busuanzi only if the user wants visitor counters; otherwise disable it for fewer external requests.

## Files To Change

Primary:

- `source/_data/styles.css`: replace current liquid-glass override with stable modern layout and component styles.

Configuration:

- `_config.yml`: consider disabling Live2D if stability/performance takes precedence.
- `themes/next/_config.yml`: disable heavy visual features such as `motion`, `pace`, `three`; keep content features.

Optional and only if needed:

- `source/_data/head.swig`: remove unnecessary manual jQuery injection if it is not required by current theme behavior.
- `source/_data/variables.styl`: adjust only if a variable-level NexT override is cleaner than CSS.

## Out Of Scope

- Switching from NexT to Fluid.
- Rebuilding the theme templates from scratch.
- Rewriting article content.
- Changing deployment behavior.
- Committing or pushing to GitHub before user verification.

## Verification Plan

Run local checks after implementation:

1. `npm run clean`
2. `npm run build`
3. `npm run server`

Then the user should visually verify at least:

- `/`
- `/archives/`
- `/categories/`
- `/tags/`
- `/about/`
- one long article
- one PDF-based article
- one code-heavy article if available

Only after the user confirms the local result should any GitHub commit or deployment be considered.
