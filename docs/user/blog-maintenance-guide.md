---
doc_type: user-guide
slug: blog-maintenance-guide
component: astro-blog
status: current
summary: 学习工作台的写作、选择性发布、专题资源维护和检查流程。
tags: [blog, astro, maintenance]
last_reviewed: 2026-10-02
---

# 学习工作台维护指南

日常维护先确定文章来源：Obsidian 已托管笔记在源笔记库修改；仓库维护的文章与尚未接管的历史文章在 `src/content/posts/` 修改。两者共用同一套公开页面、专题和资源清单。

## 1. 启动与常用命令

使用 Node.js 22、`pnpm@9.14.4`，在仓库根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

本地地址以终端输出为准，通常为 `http://localhost:4321/`。Windows 执行策略拦截 `pnpm.ps1` 时，使用 `pnpm.cmd`。

| 命令 | 用途 |
| --- | --- |
| `pnpm content:check` | 检查公开文章元数据、专题、资源和不支持的语法 |
| `pnpm test` | 运行 Node 自动化测试 |
| `pnpm check`、`pnpm type-check` | Astro 和 TypeScript 检查 |
| `pnpm lint` | Biome 检查，不修改文件 |
| `pnpm lint:fix`、`pnpm format` | 自动修复或格式化 `src/`、`scripts/`、`tests/` |
| `pnpm build` | 生成图片资源、检查内容、构建站点、排除撤回资源、生成搜索索引 |
| `pnpm test:site` | 检查构建后的链接、锚点、元数据、历史 PDF 与公开范围 |
| `pnpm test:browser` | 用本机 Chrome/Chromium 检查真实页面与搜索行为 |
| `pnpm preview` | 预览已经构建的 `dist/` |

## 2. 在仓库中新建或修改文章

```powershell
pnpm new-post -- circuit-transients --topic circuits --title "电路暂态分析"
```

生成 `src/content/posts/circuit-transients.md`。参数是固定 slug，不接受文件路径、`.md` 后缀、中文或空格；只允许小写 ASCII 字母、数字与单连字符，最多 120 字符。已有文件、已有 slug、撤回笔记的 slug 和保留文件名都会拒绝。可以重复 `--topic`，首个专题作为主专题；省略 `--title` 时暂以 slug 为标题。

新文件的关键字段如下，脚本会自动补充当天日期和空数组：

```yaml
---
title: 电路暂态分析
slug: circuit-transients
published: 2026-10-02
publish: false
draft: true
description: ''
topics: [circuits]
status: inbox
kind: note
tags: []
aliases: []
resources: []
featured: false
image: ''
category: ''
lang: zh_CN
---
```

写完标题、真实日期、非空摘要与正文，检查引用和附件后，明确改成 `publish: true`、`draft: false`。新建脚本只面向仓库维护文章，不能用来创建或覆盖 Obsidian 托管文章。

| 字段 | 维护规则 |
| --- | --- |
| `slug` | 固定网址 `/posts/<slug>/` 的标识。标题可改，slug 保留；文件重命名时也不要改它 |
| `published`、`updated` | 日期使用 `YYYY-MM-DD`；实质更新时才填写 `updated`，不要用同步时间替代 |
| `topics` | 至少一个已登记专题，首项为主专题 |
| `status` | `inbox` 待整理、`growing` 更新中、`reviewed` 已校核，反映实际整理程度 |
| `kind` | `note` 学习笔记或 `resource` 课程导读 |
| `aliases` | 字符串数组，用于笔记名称匹配；不自动建立旧网址跳转 |
| `resources` | `src/data/resources.json` 中的资源 ID 数组 |
| `featured` | 是否精选；首页精选仍排除 `inbox` |
| `tags`、`category` | 归档筛选信息；知识库已不依赖 `category: 笔记` 来选文章 |
| `lang` | 使用 `lang` 字段，如 `zh_CN`，不是 `language` |

草稿、`publish: false` 和已撤回文章在 `dev` 与生产页面中都不展示。写作时可先用编辑器预览 Markdown；进入站点预览前明确设置公开字段，暂不发布的内容在提交前恢复草稿。`inbox` 不是保密开关：公开的待整理文章仍在知识库与搜索中出现，只从首页精选中排除。最近整理按 `updated`，缺省时按 `published` 排序。

VS Code Front Matter 扩展使用根目录 `frontmatter.json`；正式字段约束以 `src/content/config.ts` 和内容检查结果为准。优先使用上述新建命令，确保专题和 slug 经过验证。

## 3. 从 Obsidian 选择性发布

完整步骤见[选择性发布指南](obsidian-publishing.md)。最短流程为：在源笔记填写稳定 slug、`publish: true`、`draft: false`、标题、日期、摘要和专题，然后先预览：

```powershell
pnpm notes:sync -- --vault "D:\MyNotes" --dry-run
```

检查 `selectedNotes`、`changes`、`revoked`、`adopted` 后再应用：

```powershell
pnpm notes:sync -- --vault "D:\MyNotes" --apply
pnpm build
```

同步始终只读源笔记库，不提交或推送 Git；不写 `--apply` 默认也是预览。首次盘点明确选择公开 0 篇，保留 20 篇历史文章，发现 17 个唯一来源候选。候选不是发布许可：要接管某篇，先审阅来源并填写原 slug 与公开元数据，再显式提供 `--adopt <原slug>`。另外 3 篇无来源文章继续在仓库维护。

已托管笔记的标题或位置可以调整，slug 必须保留。撤回请在源笔记移除公开标记、设 `publish: false` 或 `draft: true`，再应用同步。直接删除源笔记或手改生成文章会触发冲突；不能通过删除本地状态绕过冲突。

`.tmp/notes-sync-state.json` 记录本地同步关系，应保留并妥善备份，不能提交到 Git 或放进公开目录。`src/data/publication-state.json` 是可提交的公开撤回状态，不能手工清空来重新占用网址。

## 4. 专题、资源与链接

| 维护内容 | 文件与规则 |
| --- | --- |
| 专题 | `src/data/topics.json`：`slug`、标题、说明、先修知识和 `learningPath` |
| 学习路径 | `learningPath` 填文章 slug，按学习顺序排列；不要写文件路径 |
| PDF 清单 | `src/data/resources.json`：稳定 `id`、标题、说明、`path`、`noteSlug` 和 `publish` |
| PDF 文件 | `public/pdfs/`，公开链接为 `/pdfs/文件.pdf` |
| 仓库图片 | `public/images/`，正文使用 `/images/文件名` |
| 同步附件 | `public/notes-assets/` 由同步程序维护，不手动改生成文件 |
| 站点配置 | `src/config.ts`；首页介绍文案在 `src/pages/index.astro` |
| 关于页正文 | `src/content/spec/about.md` |

当前专题为 `math-physics`、`circuits`、`c-programming`、`embedded`、`signals-communications`、`tools-general`。新增专题先登记，再在文章 `topics` 中引用。

添加 PDF 时，先放文件，再登记清单，并在导读文章中填写 `kind: resource` 和相应 `resources` ID。资源页从清单生成，不再编辑页面中的硬编码数组。页面显示的文件大小和 SHA-256 由实际文件计算。

资源清单的 `publish: false` 优先于正文链接：构建排除相应文件，同步应用还可能删除其公开副本。恢复需保留的原 PDF 时，从自己的备份恢复文件，再明确设为公开。

仓库维护文章使用普通 Markdown 链接，如 `[GPIO](/posts/gpio/)`。Obsidian 的 wiki 链接与引用附件由同步器转换；不能把未转换的 `[[笔记]]` 直接放进公开文章。数学公式使用 `$...$`、`$$...$$`，提示块可使用 `> [!NOTE]`。Dataview、Canvas 和块嵌入应先转换为静态内容。

删除文章或资源前，先用 `rg -n "原slug或文件名" src public docs` 查引用，并检查专题学习路径、资源导读和正文链接。历史 URL、标题锚点和原有 PDF 有兼容性基线；不要为让检查通过而直接重建基线。

## 5. 发布前检查与 GitHub Pages

```powershell
pnpm content:check
pnpm test
pnpm check
pnpm type-check
pnpm lint
pnpm build
pnpm test:site
pnpm test:browser
pnpm preview
```

浏览器检查使用本机 Chrome/Chromium；必要时设置 `CHROME_PATH`。它会启动本地服务并将报告、截图写入 `.tmp/audit/`，验证方法见[浏览器检查说明](../../scripts/browser/README.md)。性能实验与 Lighthouse 是不同测量，以实际产生的报告为准。

在预览站点抽查首页、`/notes/`、专题页、新文章、`/resources/`、`/archive/` 和 `/search/`，检查窄屏排版、公式、PDF、目录与搜索。Pagefind 只在构建后生成，不能以开发服务器中的旧索引判断最新搜索结果。

检查完成后，用 `git status`、`git diff` 核对改动，只暂存本次内容与相关清单；不要提交 `dist/`、`.astro/`、`node_modules/` 或 `.tmp/`。推送到 `main` 或 `master` 后，GitHub Actions 先执行检查，再部署同一份产物。GitHub Pages 的来源应设置为 GitHub Actions。是否上线以 Actions 和线上页面为准。

## 6. 常见问题

| 现象 | 检查位置 |
| --- | --- |
| 新文章没有显示 | `draft`、`publish`、公开撤回状态；`inbox` 还会被精选排除 |
| 新文章搜不到 | 重新 `pnpm build`，再用 `pnpm preview` 验证；检查是否公开 |
| 专题或资源报错 | 核对文章引用的 ID、JSON 清单、实际文件与学习路径 |
| 图片或 PDF 404 | 公共链接不要带 `public/`；检查大小写、路径与资源公开状态 |
| 同步提示生成文件冲突 | 将需要保留的改动移回源笔记，恢复生成文件后重新预览 |
| 历史文章接管失败 | 检查唯一来源、公开标记、稳定 slug 和已审阅基线；不要自动覆盖 |
| 构建通过但线上未更新 | 查看本次 Actions、目标分支与 Pages 配置 |

依赖升级单独提交，先运行 `pnpm outdated`，升级后重跑完整检查并抽查代码块、公式、图片和搜索。定期备份源笔记库、仓库内容、原始附件及本地同步状态。

## 7. 界面与阅读设置

新版首页依次展示搜索、本机最近阅读、专题、精选和最近更新。`featured: true` 的非待整理笔记最多展示 3 篇；最近更新展示 6 篇。阅读历史仅保存在本机，最多保留 5 条，首页展示最近 3 条；清除入口位于该区域。

普通文章行右侧的展开按钮可以查看摘要，支持触屏和键盘。文章在宽屏右侧显示目录，平板保留行内折叠目录，手机使用右下角目录按钮打开底部抽屉；关闭抽屉可按 Escape。禁用 JavaScript 时仍可使用正文前的原生目录。

| 界面内容 | 维护文件 |
| --- | --- |
| 浅深配色、字体、版心变量 | `src/styles/design-tokens.css` |
| 全站布局与响应式排版 | `src/styles/reference-theme.css`，唯一公共主题入口 |
| 主导航和页脚 | `src/components/SiteHeader.astro`、`SiteFooter.astro` |
| 主题与搜索弹窗行为 | `src/utils/shell-controls.ts` |
| 文章目录行为 | `src/utils/toc-controls.ts` |
| 首页与紧凑文章行 | `src/pages/index.astro`、`src/components/NoteItem.astro` |

主题支持浅色、深色、跟随系统。修改样式后应抽查 375、768、1024、1440px 的首页与文章，运行浏览器检查，避免只检查桌面首页。搜索查找笔记正文和资源导读，PDF 文件仍需单独打开查阅。

背景使用 `public/images/background.png` 的原始山景。构建时由 `scripts/generate-assets.mjs` 生成桌面与手机 WebP 副本，原图保持不变；调整图片后重新构建即可。虚化强度位于 `reference-theme.css` 的 `.site-backdrop::before`，遮罩与玻璃底板透明度位于 `design-tokens.css` 的 `--backdrop-wash`、`--glass-content`、`--glass-chrome`、`--glass-surface`；浅深模式分别设置。正文与代码本身不应用模糊滤镜。
