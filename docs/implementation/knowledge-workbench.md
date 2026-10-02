# 学习知识库升级实施与验收记录

更新日期：2026-10-02。新版源码已同步到主工作目录，保留 Astro 5、Svelte、KaTeX 和 GitHub Pages 架构。

## 已完成的实施

- [x] P0：保存原有 20 个文章 URL、290 个标题锚点、4 份 PDF 的地址与 SHA-256；建立内容契约、17 篇来源候选与本机逐行差异报告。
- [x] P1：纸面风格、深浅与系统主题、手机导航、折叠目录、唯一主标题、局部横向滚动、键盘焦点与跳过导航。移除全局 Swup 和自定义滚动条；图片查看器在点击时加载。
- [x] P2：全量知识库、六个专题与学习顺序、资源导读、正文反向链接、静态归档和旧入口兼容。
- [x] P3：只读 Obsidian 选择发布、AST 转换、附件校验、显式接管、幂等同步、撤销与冲突检测。公开指纹历史支持 CI 排除被撤回的 PDF 副本；源文件映射仅保存在本机。
- [x] P4：20 篇摘要与整理状态、四篇课程导读、Pagefind 三维筛选、快捷搜索与完整结果页、每批 20 条按需读取、canonical、分享图、RSS、站点地图与 JSON-LD。
- [x] P5 的工程检查：内容检查、68 项自动化测试、Astro、TypeScript、Biome、生产构建和静态兼容检查。
- [x] 最终浏览器报告：主目录的 11 组检查全部通过，报告 `.tmp/audit/browser-report.json` 中 `passed: true`。
- [ ] 独立 Lighthouse 三次中位数 ≥ 90：当前未测得，不能用 CDP 指标代替 Lighthouse 分数。
- [ ] Git 分阶段提交、推送及线上 GitHub Pages 验证：当前尚未执行。

## 主目录验证证据

| 检查 | 实际结果 |
| --- | --- |
| 内容与构建 | 20 篇公开文章、6 个专题、4 份资源；生成 39 个 HTML 页面 |
| 搜索索引 | 20 篇公开正文与导读，3 个筛选维度；不索引重复列表页或 PDF 二进制 |
| 自动化测试 | `node --test tests/*.test.mjs`：68/68 通过，涵盖发布与撤回、中文和同名路径、私有链接、附件越界、大小写冲突、失去本地状态、资源指纹、反链与新建模板 |
| Astro 检查 | 0 errors / 0 warnings / 0 hints |
| TypeScript | `tsc --noEmit` 退出 0 |
| Biome | 112 个文件通过，只读检查未修改文件 |
| 静态产物 | 39 页通过；20 个旧 URL、290 个锚点和 4 份 PDF 哈希通过 |
| 锁文件 | 离线、冻结、仅检查锁文件的安装命令退出 0；本机启动器为 pnpm 10.24.0，项目与 CI 仍固定 pnpm 9.14.4 |
| 真实笔记库预览 | 扫描 100 篇，选择 0 篇，保留 20 篇，17 个唯一来源候选，0 个文件变更 |
| 浏览器 | Chrome 153；36 次页面/宽度检查无页面级横向溢出；搜索、筛选、错误重试、Tab/Shift+Tab、Escape、焦点恢复、无 JavaScript 阅读和历史链接全部通过 |
| 本机性能实验 | 375×812、4 倍 CPU 减速、150ms 延迟、1.6Mbps 下行；三次 LCP 为 896/732/768ms，中位数 768ms；CLS 中位数 0；首次 JavaScript gzip 合计 22,297 字节 |

本机报告：`.tmp/final-tests.log`、`.tmp/final-migration-report.json`、`.tmp/migration-review/index.md`。逐行差异和源文件相对路径位于 Git 忽略目录，不进入公开网站或仓库提交。

性能数值为本机 Chrome DevTools Protocol 实验，不是线上 Core Web Vitals 或 Lighthouse 分数。Lighthouse 安装源连接失败，因此 90 分目标仍待独立验证。

新增 `.gitattributes` 固定文本换行，避免 Windows 检出时改变受管理 Markdown 的内容指纹。接管基线已根据本轮审阅后的文章重新核对；历史 URL/PDF 基线未重建。

## 内容范围与限制

保留原发表日期；本轮整理日期为 2026-09-29，Markdown 和视频编码的后续排版修复记录为 2026-10-02。GPIO 仍标为待整理，其他内容保留更新中；没有将实验、论文引用或课程推导标为已经校核。视频编码原有损坏公式已恢复可读的 DCT 与整数核心矩阵，无法可靠还原的缩放参数明确标注待核对。

四份 PDF 保留原文件，没有逐页学术审阅；缺失的 Linux 截图改为说明。公开候选关系不等于授权发布源笔记，首次同步没有接管任何笔记，也没有修改 Obsidian 库。

本轮没有增加账户系统、CMS、付费服务、完整关系图、OCR 或 Obsidian 插件执行。构建仍提示锁定的 Browserslist 数据较旧；框架和依赖数据库更新应单独验证。

## 预览与回滚

在主目录运行 `pnpm build`、`pnpm preview`；当前本机预览为 `http://127.0.0.1:4321/`。搜索需使用生产构建预览。

升级前提交为 `f3b19d5dfe80bf0af76bdb10381afb59bbafd4b0`，本机保留 `.tmp/knowledge-baseline.zip` 和集成文件清单 `.tmp/knowledge-integration.json`。回滚时先备份尚未提交的内容，再从原提交恢复需要的文件；不要将整个工作目录直接删除。上线后的回滚应通过撤销升级提交并重新部署完成。

Git 环境限制：创建工作树和最终创建 `feature/knowledge-workbench` 分支均被自动审批拒绝，审批服务返回 HTTP 404，提示不支持 `codex-auto-review`。未绕过拒绝写入 Git 元数据；当前改动保留为主目录未提交文件。分阶段提交、推送、线上部署及回滚演练须待审批配置修复后继续。本地预览不是已经上线的站点。

维护方法见[维护指南](../user/blog-maintenance-guide.md)和[选择性发布指南](../user/obsidian-publishing.md)。
