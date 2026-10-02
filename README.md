# Stellato 的学习工作台

以 Astro 5、Svelte、Tailwind CSS 和 Pagefind 构建的静态知识库，面向课程笔记、专题学习路径与 PDF 资源。站点地址配置为 <https://stellatol.github.io/>。

## 本地使用

使用 Node.js 22 与 `pnpm@9.14.4`，在仓库根目录执行：

```powershell
pnpm install --frozen-lockfile
pnpm dev
```

终端会显示本地地址，通常为 `http://localhost:4321/`。Windows 若阻止运行 `pnpm.ps1`，把命令中的 `pnpm` 换成 `pnpm.cmd`。

## 内容从哪里维护

- **Obsidian 托管笔记**：在源笔记库编辑，通过 `notes:sync` 选择性导出；不要直接修改生成文章。
- **仓库维护的文章**：在 `src/content/posts/` 编辑，尚未接管的历史文章也遵循此方式。
- **专题与学习路径**：编辑 `src/data/topics.json`。
- **PDF 资源**：文件放在 `public/pdfs/`，元数据登记在 `src/data/resources.json`，通过文章的 `resources` 字段关联。

新建一篇由仓库维护的文章：

```powershell
pnpm new-post -- circuit-transients --topic circuits --title "电路暂态分析"
```

脚本生成 `src/content/posts/circuit-transients.md`，默认 `publish: false`、`draft: true`。`slug` 必须是固定的小写英文、数字与单连字符，不带路径或扩展名；`--topic` 必须使用已登记的专题，可重复传入。完善标题、摘要和正文后，明确设置 `publish: true`、`draft: false` 才会出现在站点中。

Obsidian 同步先预览，再应用；笔记库始终只读：

```powershell
pnpm notes:sync -- --vault "D:\MyNotes" --dry-run
pnpm notes:sync -- --vault "D:\MyNotes" --apply
```

首次迁移盘点选择公开 **0 篇**，保留 **20 篇历史文章**，发现 **17 个接管候选**。候选不会自动接管或公开，需先在源笔记填写公开元数据，再显式 `--adopt <原slug>`。完整规则见[Obsidian 选择性发布指南](docs/user/obsidian-publishing.md)和[迁移基线](docs/migration/obsidian-migration.md)。

## 页面与阅读方式

| 地址 | 用途 |
| --- | --- |
| `/` | 专题入口、最近整理、精选笔记与本机最近阅读 |
| `/notes/` | 按专题、状态、类型筛选全部公开笔记 |
| `/topics/`、`/topics/<slug>/` | 专题介绍、先修知识与学习路径 |
| `/resources/` | PDF、配套导读、文件大小与 SHA-256 |
| `/posts/<slug>/` | 正文、目录、关联笔记与阅读进度 |
| `/archive/` | 时间归档及分类、标签筛选 |
| `/search/` | 构建后可用的 Pagefind 全文搜索 |
| `/about/` | 站点说明与整理状态含义 |

`/archives/`、`/categories/`、`/tags/` 保留兼容入口。草稿与撤回内容在开发和生产页面中均不展示。

## 检查、构建与发布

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

`build` 生成站点图片资源、检查内容、构建 `dist/`、排除撤回资源并生成 Pagefind 索引。搜索请使用构建后的 `preview` 验证。`lint` 只检查；需要自动修复时使用 `lint:fix`，格式化使用 `format`。

浏览器检查需要本机 Chrome/Chromium，非标准安装路径可设置 `CHROME_PATH`；报告与截图写入 `.tmp/audit/`。检查方法见[浏览器验证说明](scripts/browser/README.md)。浏览器实验数据与 Lighthouse 分数分别记录，以实际报告为准。

Pull Request 执行 `.github/workflows/check.yml`。推送到 `main` 或 `master` 会触发 `.github/workflows/deploy.yml`，检查通过后将同一份构建产物发布到 GitHub Pages；Pages 来源应设为 GitHub Actions。工作流不读取私人笔记库。本地构建通过不代表线上已更新，发布后需查看 Actions 结果。

日常操作与故障排查见[维护指南](docs/user/blog-maintenance-guide.md)。
