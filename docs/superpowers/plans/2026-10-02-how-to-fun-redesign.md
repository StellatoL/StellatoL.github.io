# Gemini 视觉方案实施计划

> **For agentic workers:** Use executing-plans to implement the tasks below. Steps use checkbox syntax. User has already authorized planning followed by implementation.

**Goal:** 将 Stellato 的星空按用户提供的 Gemini 设计改为简约、高效、实用的学习知识库。

**Architecture:** 只重写表现层，继续使用 `getKnowledge()`、Astro 静态输出和已有 Svelte 搜索。保留上轮已完成的内容、发布与关联功能。本次在当前源码的独立副本中实现，完成验证后按文件哈希整合回根目录。

**Tech Stack:** Astro 5、Svelte、TypeScript、CSS、Pagefind、KaTeX、Expressive Code；无新依赖、无框架大版本升级。

## 1. 设计依据与适配决定

主依据是用户返回的 Gemini 文档，参考为 how-to.fun 和 julyfun/how-to。已见用户截图；网络未成功读取参考站及源码，不声称复用其代码。Gemini 的单列、蓝灰方案取代此前暖金、首页双栏的暂定方案。

| 事项 | 实施要求 |
| --- | --- |
| 版心 | 最大 1080px，桌面内边距 32px，手机 16px；顶栏 56px |
| 首页 | 单列：站名与简介 → 搜索 → 本机最近阅读 → 六个专题 → 最多 3 篇精选 → 6 篇最近更新 |
| 专题入口 | 桌面 3×2、手机 2 列；紧凑图标、标题、真实数量 |
| 列表 | 桌面标题/主专题/状态/日期，最小行高 48px；长标题自然换行；手机标题与元数据分两行 |
| 摘要 | 精选默认展示；普通行使用原生 details 展开，支持触屏和键盘，不使用悬停作为唯一入口 |
| 文章 | 正文最多 700px，目录 240px、间距 48px；1024px 以上目录固定右侧，768–1024px 行内折叠，手机底部目录抽屉 |
| 手机目录 | 原生 dialog、关闭按钮、Escape、焦点恢复；选择锚点后关闭并定位正文；无 JS 保留原生行内目录 |
| 字体 | 系统无衬线；h1 28/24px、h2 22/20px、h3 18/17px；正文 17/16px、行高 1.8；辅助文字 14px、状态 12px |
| 颜色 | 浅色 #f8f9fa / #ffffff / #111827 / #0969da；深色 #0d1117 / #161b22 / #f0f6fc / #58a6ff；1px 边界、4/6/8px 圆角 |
| 可读性 | 日期和小字使用可读的次级文字色；Gemini 偏淡 muted 色只用于非必要装饰；状态依靠文字和圆点同时区分 |
| 主题 | 浅色、深色、跟随系统；保留本地偏好与 head 首屏主题初始化 |
| 装饰 | 去掉轨道插画、巨幅开场、固定左栏与卡片阴影；不新增位图、远程字体或渐变 |

Gemini 示例中的日期、数量、专题归属、PDF 名称与“已校核”标签均不是内容来源，必须使用当前真实数据。保留 `/posts/[slug]/`；内容类型仍为 `note` 与 `resource`。当前没有已校核笔记，不更改学术状态来填充示例。

阅读历史沿用 `stellato:reading:v1` 和最多 5 条存储，首页按新方案展示最近 3 条。资源不嵌入页面，搜索表述限定为笔记和资源导读，不暗示索引 PDF 二进制。

## 2. 基线与不可变项

- [x] 保存当前（含未提交的上轮升级）184 个源码/资源文件及哈希，约 86.1 MB。
- [x] 建立工作副本 `.tmp/reference-redesign/work`，基线 `.tmp/reference-redesign/baseline`，整合清单 `start-manifest.json`。
- [x] 检查 Gemini 设计与现有模型/路由差异，形成以上适配表。
- [x] 对更新后的计划做独立审阅。

不修改文章内容、日期、元数据、公开性、同步脚本或 Obsidian 库。必须保留 20 个旧文章 URL、290 个历史正文锚点、4 个 PDF 的地址与字节。不得重建历史基线来使检查通过。源内容仍为已有 20 篇，不借视觉更新公开其他笔记。

根目录已有未提交工作，禁止 reset 或从 HEAD 覆盖。Git 元数据只读且自动审批此前失败，因此当前使用普通文件副本隔离；不绕过拒绝写入 `.git`。

## 3. 文件职责与实现步骤

### Task 1：公共外壳

文件：`src/layouts/Layout.astro`；新增 `src/components/SiteHeader.astro`、`SiteFooter.astro`、`src/utils/shell-controls.ts`。

- [x] 保留 head 的 SEO、canonical、RSS、分享图、主题初始化。
- [x] 顶部品牌/主导航/搜索/主题；手机使用可用的原生菜单。
- [x] 提取主题和搜索控制；保留 data-search-open、data-search-close、theme-select、search-dialog 接口。
- [x] 搜索 Escape、遮罩关闭、焦点恢复；手机菜单 Escape、点击外部、导航及跨断点关闭。
- [x] Footer 使用轻量次级链接，正文只有一个 main。

### Task 2：视觉变量、首页及共享组件

文件：新增 `src/styles/design-tokens.css`、`reference-theme.css`；修改 `index.astro`、`NoteItem.astro`、`TopicCard.astro`、`ResourceCard.astro`、`RecentReading.astro`；删除不再导入的 `workbench.css`。

- [x] 一套样式入口与上述精确设计变量，复用代码/公式所需变量。
- [x] 单列首页、实际搜索数量与入口；无 JS 仍能访问搜索页。
- [x] 紧凑列表、可展开摘要、真实主专题；六个专题的真实计数。
- [x] PDF 名称/大小/更新/导读及独立打开和下载动作。
- [x] 本机历史展示最多 3 条、清除入口；无记录不占位。

### Task 3：文章与全部内页

文件：`src/pages/posts/[...slug].astro`、`src/components/TableOfContents.astro`，可新增 `src/utils/toc-controls.ts`；适配 notes、topics、resources、search、about、archive、archives、categories、tags、旧分页、404。

- [x] 正文无外层卡片，标题和内容行宽一致；目录右侧吸顶。
- [x] 手机目录底部抽屉；保留无脚本目录，避免重复正文 ID 或搜索索引。
- [x] 长代码、公式、表格局部滚动；保留代码复制和按需图片查看。
- [x] 学习前后项、反向链接、关联资源仍可达。
- [x] 知识库筛选与搜索加载/空/错误状态沿用既有语义，所有路由统一排版。

### Task 4：验证与整合

文件：`scripts/browser-check.mjs`、新增 `docs/implementation/how-to-fun-redesign.md`；必要时更新维护指南。

- [x] 为新目录交互、摘要展开和手机导航补必要浏览器断言，保留既有断言。
- [x] 执行内容、单元、类型、规范、生产构建、历史兼容及浏览器检查。
- [x] 检查 375/768/1024/1440px、浅深主题、键盘、无 JS、减少动画；保存生产截图。
- [x] 校对内容及 PDF 哈希未改变。
- [x] 用 start-manifest 比较根目录变动后整合；任何并发修改先处理冲突。包含新增/删除/未跟踪文件。
- [x] 根目录重新构建及验证，更新可运行预览；记录验收及限制。

各任务使用不同文件所有权；样式由主代理集中维护，独立代理负责外壳与文章交互，最后统一浏览器验收。执行期不需要对已授权设计再次请求确认。

## 4. 验收命令

在工作目录使用现有依赖的 CLI：

```powershell
node scripts/check-content.mjs
node --test tests/*.test.mjs
node node_modules/astro/astro.js check
node node_modules/typescript/bin/tsc --noEmit
node node_modules/@biomejs/biome/bin/biome check src scripts tests
node scripts/build.mjs
node scripts/check-site.mjs
node scripts/browser-check.mjs
```

既有基线为 68 项单元测试、39 个 HTML 页面、Pagefind 20 篇与 3 个维度、11 组浏览器检查。新增交互会增加断言；不能为新设计删掉既有能力检查。

重点人工截图审查：首页密度、手机长标题、长文公式与代码、深色搜索；禁用 JS 时仍能读正文、完整归档、专题和目录。打开目录与搜索的焦点必须留在弹窗，关闭后恢复；目录跳转以正文标题为焦点。

固定移动 CDP：375px、4 倍 CPU、150ms 延迟、1.6Mbps 下行，3 次中位数。目标 LCP ≤2.5s、CLS ≤0.1、首载 JS gzip ≤100KiB。上轮 LCP 768ms、CLS 0、JS 22,297 字节。Lighthouse 尚未实测，不能以 CDP 结果代替评分。

## 5. 交付

交付根目录可运行的新站、预览地址、实施记录与截图。既有备份保留以便回滚。Git 提交和 GitHub Pages 发布须使用正常 Git/审批路径；若当前审批服务仍不可用，明确说明未提交/未上线，不宣称发布成功。

## 6. 实际完成状态

2026-10-02：27 个文件已按哈希清单整合回根目录，0 并发冲突。根目录内容、68 项测试、Astro、TypeScript、116 文件 Biome、生产构建、历史兼容及 15 组浏览器检查均通过；预览服务已通过 HTTP 200 和新版首页标识确认。

- [ ] Git 提交、推送与 GitHub Pages 发布：Git 元数据写入与自动审批服务的既有阻碍尚未解决。当前交付为完整本地实现与预览，不能标记为线上发布。
