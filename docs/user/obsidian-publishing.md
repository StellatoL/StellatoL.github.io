# 从 Obsidian 选择性发布

Obsidian 保存完整笔记库，网站保存公开快照。同步程序只读取笔记库；它不会修改源笔记、执行 Git 提交或推送。没有 `publish: true` 的笔记不会首次导入。现有 20 篇历史文章独立保留，不会因为笔记库中没有公开标记而被删除。

在仓库根目录执行预览，路径替换为自己的笔记库：

```powershell
pnpm notes:sync -- --vault "D:\MyNotes" --dry-run
```

省略模式参数仍然是预览。确认输出中的 `selectedNotes`、`changes`、`revoked` 和 `adopted` 后，执行：

```powershell
pnpm notes:sync -- --vault "D:\MyNotes" --apply
pnpm build
```

`--dry-run` 和 `--apply` 不能同时使用。参数中多余的 `--` 会被忽略，以兼容 pnpm。可加 `--report .tmp/migration-report.json` 保存本地 JSON；它是预览模式下唯一允许的写入，必须位于仓库忽略的 `.tmp/` 下，不能覆盖同步状态。报告只记录来源相对路径，不保存笔记库绝对路径；不要把报告移动到公开目录。

## 给一篇新笔记加公开元数据

将下面的块放在笔记文件的最前面，并使用自己的标题、日期和说明：

```yaml
---
publish: true
slug: gpio-interrupt-notes
title: GPIO 中断学习笔记
published: 2026-09-29
description: 整理 GPIO 外部中断的触发方式、初始化顺序和排错步骤，便于回顾实验中的关键设置。
topics:
  - embedded
status: growing
kind: note
tags:
  - STM32
aliases:
  - GPIO 中断
resources: []
featured: false
draft: false
---
```

`slug` 是永久网址标识，只能使用小写英文、数字和单连字符。文件可以重命名或移动；已经同步的笔记必须保留原 `slug`。新笔记必须填写标题、真实 `published` 日期、非空说明，以及至少一个已登记专题。首个专题是主专题。

| 字段 | 允许值或用途 |
| --- | --- |
| `topics` | `math-physics`、`circuits`、`c-programming`、`embedded`、`signals-communications`、`tools-general` |
| `status` | `inbox`、`growing`、`reviewed`；默认 `inbox` |
| `kind` | `note` 或 `resource`；默认 `note` |
| `updated` | 可选，内容确实修改时由作者填写；同步不会自动改日期 |
| `resources` | `src/data/resources.json` 中的资源 ID 数组 |
| `image` | 可选，允许的图片路径 |
| `featured` | 是否精选，布尔值 |

导出只保留公开字段：`title`、`slug`、`published`、`updated`、`draft`、`description`、`image`、`tags`、`category`、`lang`、`topics`、`status`、`kind`、`aliases`、`resources`、`featured`。例如个人管理字段、密码、`categoryPath` 和源文件位置不会复制到文章元数据。作者放在正文或公开字段中的文字本身仍是公开内容，应先审阅。

## 链接、附件与语法

普通 Markdown 链接、`[[笔记]]`、`[[笔记|显示文字]]`、`[[笔记#标题|显示文字]]` 和 HTML `href`/`src` 统一检查目标是否公开。未公开笔记的链接退化为显示文字；没有自定义文字的 wiki 链接显示“未公开笔记”。目标文件、路径和正文不会被带入导出。文件名与别名有歧义时同步报错，请写相对于当前笔记的路径。公开历史文章可以通过 `/posts/固定slug/` 链接；匹配到历史文章的私有来源并不会因此自动公开。

`![[图片.jpg]]`、Markdown 图片和 HTML 图片仅复制所选公开笔记实际引用的 PNG、JPEG、WebP、GIF、AVIF 或 PDF。附件输出到 `public/notes-assets/`，使用内容摘要命名，不暴露源文件名。找不到附件、绝对本地路径、越界路径及越界符号链接都会中止整批同步。未引用附件不会被复制。

PDF 可以写成 Markdown 链接、wiki 引用，或旧的 `{% pdf /pdfs/文件.pdf %}`；HTML `iframe`、`embed`、`object` 的 PDF 引用会转为普通资源链接。站点原有 PDF 必须在资源清单登记，继续使用原公开地址。`#page=2` 这类 PDF 定位会保留。

数学公式和 Obsidian Callout 会保留或转换为站点支持的格式。`%%私有注释%%` 会从正文去除；行内代码、围栏代码与公式中的示例不参与链接转换。未选中的笔记即使有格式错误，也不会被当成公开内容；明确声明了公开控制字段或已托管笔记的非法元数据会报错。以 YAML 示例开头但无法解析为元数据的历史正文不会被吞掉。

Dataview、Canvas、笔记嵌入、块嵌入和块引用不受支持；请改成静态文字或普通笔记链接。原始 HTML 内不要混写 wiki 链接，改用 `href` 或移到 Markdown 段落。HTML 的脚本、事件属性和无法可靠检查的资源写法不会导出。

## 撤回与恢复公开

已经由同步程序托管的笔记，将 `publish` 改为 `false`、删除该字段、置为 `null`，或设置 `draft: true`，下次 `--apply` 会撤回。同步会删除生成文章、清理指向该文章的公开链接，并把 slug 记录到 `src/data/publication-state.json`，专题学习路径因此可以跳过已撤回条目。把同一源笔记恢复为 `publish: true` 且 `draft: false` 可以重新发布原网址。

删除源文件、换到另一个笔记库、修改生成的文章都不会被理解为撤回，而会报冲突。先恢复原来源或生成文件，再在源笔记中明确表达公开意图。

附件由所有公开引用共同决定是否保留；撤回一篇笔记不会删掉另一篇仍引用的附件。程序只自动清理自己记录的附件。资源清单中的 `publish: false` 优先于笔记链接与 `resources` 字段：正文显示“资源暂不可用”，对应公开 PDF 会在应用同步时移除，构建也会排除该资源。若要恢复已删除的原 PDF，需要从自己的备份恢复文件，并重新设置 `publish: true`。

同步会记住曾经读取过的登记 PDF 内容摘要，因此改名的副本和已记录的旧版本也会撤回；代码示例中的地址可以保留，但不会因此保留被禁用的附件文件。如果禁用资源的原 PDF 已被手动删除，且本地从未记录它的摘要，同步无法可靠识别改名副本，会拒绝导入其他 PDF 附件。先从备份恢复登记路径上的原文件，再执行同步，让程序识别并撤回它。

公开资源的摘要历史也会写入 `src/data/publication-state.json`，只包含资源 ID 和 SHA-256，不包含源文件名、路径或正文，供没有私人同步状态的 CI 构建排除旧副本。替换公开 PDF 前先完成一次同步以记录旧版本；替换后再次同步记录新版本，并把公开状态文件与资源变更一起提交。初始历史 PDF 另有 `docs/migration/site-baseline.json` 基线。两次同步之间被替换且从未记录的中间版本无法凭空恢复，应保留备份后补齐记录；先前没有托管同步的仓库须先建立可信同步状态，初始基线只覆盖原有资源。

## 接管历史文章

预览中的 `candidate-only` 只是候选，不会采用、覆盖或发表源笔记。要接管某篇历史文章，先检查唯一候选，把原文章的 `slug` 和公开元数据写入对应源笔记，再显式选择该 slug：

```powershell
pnpm notes:sync -- --vault "D:\MyNotes" --dry-run --adopt gpio
pnpm notes:sync -- --vault "D:\MyNotes" --apply --adopt gpio
```

可以重复提供 `--adopt` 选择多篇。接管要求来源唯一、来源已标记公开、slug 相同，且旧文章仍符合 `docs/migration/legacy-baseline.json` 的 SHA-256 基线。若旧文章被编辑或基线不符，程序会停止，不自动覆盖。接管时缺少 `published` 可以沿用被接管文章日期；新文章仍必须自己填写日期。

## 本地状态与冲突处理

`.tmp/notes-sync-state.json` 保存笔记库真实路径的摘要、源文件相对位置、稳定 slug、上次源文件和生成文件摘要、附件所有权，以及资源摘要历史。它不保存私人绝对路径，也不进入 Git，应单独保留私人备份。状态和报告均必须实际位于 `.tmp/`，不能通过目录链接转移到公开目录。

首次托管同步会在可提交的 `src/data/publication-state.json` 中写入 `syncStateRequired: true`。此后若本地状态丢失，同步会停止，避免把生成文章误认成历史文章并漏掉撤回。新的 Git 检出只有公开快照，不具备自动同步的来源关系：先恢复与该快照匹配的本地状态备份，再预览同步；不要删掉这个标记或用 `--adopt` 绕过恢复。构建现有快照不会读取 Obsidian，也不能替代同步撤回；实际发布仍需成功执行同步、检查变更并重新构建部署。

换电脑时应安全转移本地状态，并保持原笔记库的真实绝对路径；路径改变会触发笔记库绑定冲突，目前没有自动重新绑定命令。若无法恢复匹配的状态或路径，应先人工核对公开文章、附件和源笔记的对应关系并恢复可信记录，再继续同步。不能把另一个笔记库直接当成原来源。

同步在所有文章、元数据和引用检查通过后才执行文件操作；应用失败会恢复已改文件。没有变化的第二次同步会报告空 `changes`。若出现冲突，保留错误现场，比较源笔记与生成文章，把希望保留的人工修改移回源笔记后，再恢复生成文件并重跑预览。
