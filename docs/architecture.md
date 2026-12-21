# Folio 架构总览（Architecture）

**Folio**（原名 BetterMD）是一款基于 **Tauri v2 + React 18 + TypeScript + Rust** 构建的本地优先、轻量级多格式桌面文档阅读与编辑工具。它原生围绕 **Markdown**、**JSON / JSONC / JSONL**、**CSV / TSV / Excel (`.xlsx`)** 与 **纯文本 / 日志 / 配置文件** 四大文档族群设计，提供多标签工作区、实时文件监听、语义级 Diff、离线安全沙箱与四语（简体中文 / English / 日本語 / 한국어）体验。

---

## 1. 系统分层架构

```mermaid
flowchart TB
    subgraph UI["前端展示与交互层（React 18 + TypeScript）"]
        App["App.tsx 根编排器<br/>多标签 / 对比 / 查找替换 / 快捷键 / 弹窗 / 自动保存"]
        Chrome["Chrome & Workspace<br/>Sidebar / FileTree / TabBar / EditorHeader / StatusBar / FindReplaceBar"]
        Overlays["Overlays<br/>SearchModal / QuickOpenModal / SettingsModal / LocalHistoryModal / MarkdownHealthModal / ConfirmDialog"]
        subgraph Editors["四大格式专业工作台（React.lazy 按需分包）"]
            MD["MarkdownEditor<br/>CM6 源码 + ReactMarkdown 预览 + Mermaid + KaTeX + GFM 表格 + WikiLink"]
            JSON["JsonEditor / JsonTreeView / JsonTableView<br/>CM6 + Schema 校验/补全 + 虚拟树 + AG Grid + Godot 对话工作台"]
            CSV["CsvEditor + CsvWorkbenchOverlays<br/>AG Grid v36 + 多 Sheet .xlsx + Group By + QA + 清洗/多格式导出 + Rainbow CSV"]
            TXT["PlainTextEditor + PlainTextAnalyzeView<br/>CM6 语法高亮 + 书签/行操作 + 日志分析/长文目录/KV 配置"]
            CMP["SplitCompareView<br/>分栏同步滚动 + Myers 行 Diff + JSON 结构 Diff + CSV 表 Diff"]
        end
    end

    subgraph Domain["纯逻辑领域引擎与 Web Workers（src/lib & src/workers）"]
        CoreLib["核心引擎<br/>paths / tabs / search / quickOpen / localHistory / preferences / i18n"]
        MdLib["Markdown 引擎<br/>markdownCore / markdownChunks / markdownHelpers / markdownKnowledge / markdownTable / pangu / exportDoc"]
        JsonLib["JSON 引擎<br/>jsonShared(BigInt) / jsonFormats / jsonTools / jsonPath / jsonSchema / jsonConversions / jsonTable / jsonReverseGen / javaJsonTools / godotLocalization"]
        CsvLib["表格与纯文本引擎<br/>csv / csvWorkbench / excelWorkbook(fflate) / rainbowCsv / bbcode / plainText* / textDiff(Myers)"]
        Workers["后台 Web Workers<br/>jsonWorker (≥400 KB) · csvWorker (≥200 KB)"]
        VirtualFS["纯内存虚拟工作区<br/>sampleSandbox (Folio-Playground) · demoWorkspace (?demo=1)"]
    end

    subgraph Bridge["桌面适配边界（src/lib/desktop.ts & src/hooks/*）"]
        IPC["desktop.ts<br/>24 个强类型 Tauri IPC 包装 + 虚拟工作区透明路由"]
        Hooks["Hooks<br/>useWorkspaceWatcher / usePreferences / useUpdater / useCsvTableAsync / useToasts"]
    end

    subgraph Rust["Rust 桌面内核（src-tauri/src）"]
        MainRs["main.rs<br/>Single-Instance / Updater / Dialog / Window 生命周期 / 24 命令注册"]
        WsRs["workspace.rs<br/>路径安全边界 / 7 种编码编解码 / 原子写盘 / 回收站 / 工作区搜索 / 图片资产"]
        WatchRs["watcher.rs<br/>notify v8 递归监听 / 180ms 防抖 + 800ms Burst + Rescan / 按窗口 emit_to"]
        IgnoreRs["ignore_rules.rs<br/>上下文感知目录忽略 + 分层 .gitignore 栈"]
    end

    App --> Chrome & Overlays & Editors
    Editors --> Domain
    Domain --> Workers
    App --> Hooks --> IPC
    IPC -->|虚拟路径| VirtualFS
    IPC -->|Tauri invoke / listen| MainRs
    MainRs --> WsRs & WatchRs
    WsRs & WatchRs --> IgnoreRs
```

---

## 2. 目录结构与职责边界

| 目录 / 模块 | 核心职责 | 关键文件 |
| --- | --- | --- |
| `src/types/` | 全站共享领域模型（`FileKind`、`FileEncoding`、`OpenTab`、`CsvTable`、`XlsxWorkbookState`、偏好设置与搜索类型） | `workspace.ts` |
| `src/App.tsx` | 应用主状态编排器：工作区切换、多标签/固定/排序/历史栈、双栏对比、自动保存、全键盘分发、查找替换与全局批替换、拖拽与单实例接收 | `App.tsx` |
| `src/hooks/` | 内聚副作用与状态 Hook | `useWorkspaceWatcher.ts`、`usePreferences.ts`、`useUpdater.ts`、`useCsvTableAsync.ts`、`useToasts.ts` |
| `src/lib/` | 零 UI 耦合的纯领域算法与平台适配层（38 个核心模块） | 见第 4 节四大格式引擎 |
| `src/workers/` | 大文件异步解析 Web Workers（与主线程通过请求 ID + 超时保护通信） | `jsonWorker.ts`、`csvWorker.ts` |
| `src/components/chrome/` | 窗口标题控制、主菜单、液态分段控件、底部状态栏与 Toast 栈 | `MainMenu.tsx`、`StatusBar.tsx`、`SegmentedTrack.tsx`、`WindowControls.tsx`、`ToastStack.tsx` |
| `src/components/workspace/` | 侧边栏、键盘导航文件树、标签栏、右键菜单、文档顶栏、外部变更横幅、查找替换栏 | `Sidebar.tsx`、`FileTree.tsx`、`TabBar.tsx`、`EditorHeader.tsx`、`ExternalChangeBanner.tsx`、`FindReplaceBar.tsx` |
| `src/components/editors/` | 四大格式编辑器 + Mermaid 灯箱 + Godot 对话试玩/绑定 + 代码生成弹窗 + 分页对比 Diff | `MarkdownEditor.tsx`、`JsonEditor.tsx`、`JsonTreeView.tsx`、`JsonTableView.tsx`、`CsvEditor.tsx`、`CsvWorkbenchOverlays.tsx`、`PlainTextEditor.tsx`、`PlainTextAnalyzeView.tsx`、`SplitCompareView.tsx` |
| `src/components/overlays/` | 统一 `<Modal>`（顶层 Esc 栈 + Tab 焦点环 + 焦点恢复）驱动的全套弹窗 | `Modal.tsx`、`CommandPaletteModal.tsx`、`SearchModal.tsx`、`QuickOpenModal.tsx`、`SettingsModal.tsx`、`ShortcutsModal.tsx`、`LocalHistoryModal.tsx`、`MarkdownHealthModal.tsx`、`GoToLineModal.tsx`、`ImageLightbox.tsx`、`WhatsNewModal.tsx`、`ConfirmDialog.tsx`、`EntryModal.tsx`、`ErrorDialog.tsx` |
| `src/styles/` | 模块化 CSS 设计系统（3 主题 `light`/`paper`/`dark` 语义 Token、打印样式与 z-index 分层） | `tokens.css`、`base.css`、`chrome.css`、`workspace.css`、`overlays.css`、`editors.css` 及各格式子样式 |
| `src-tauri/src/` | Rust 桌面文件系统与事件内核（54 项单元测试 + Clippy `-D warnings`） | `main.rs`、`workspace.rs`、`watcher.rs`、`ignore_rules.rs` |
| `docs-site/` | 四语 VitePress 交互式在线操作手册（构建时注入 `package.json` 版本号） | `.vitepress/`、`guide/`、`formats/`、`reference/` 及 `en/`、`ja/`、`ko/` |
| `scripts/` | 发布自动化辅助脚本（从 `CHANGELOG.md` 提取对应版本说明写入 Release 与 `latest.json`） | `extract-release-notes.mjs` |

---

## 3. 核心架构不变量与数据流

### 3.1 文件类型白名单双端对齐（Rust ↔ TypeScript）

前后端共享严格一致的 **4 大 `FileKind`、21 种扩展名 + 44 项 `.env.*` 安全分段白名单**（由 `src/lib/contracts.test.ts` 与 Rust 单元测试双端锁定）：

| `FileKind` | 支持扩展名 / 命名规则 | 默认核心视图 |
| --- | --- | --- |
| `md` | `.md`、`.markdown` | 阅读 / 分栏 / CM6 源码 |
| `json` | `.json`、`.jsonc`、`.jsonl`、`.ndjson` | CM6 源码 / 虚拟树形 / AG Grid 表格 |
| `csv` | `.csv`、`.tsv`、`.xlsx` | AG Grid 表格（`.xlsx` 多 Sheet·公式查看·跨表对比） / Rainbow CSV 文本 |
| `text` | `.txt`、`.log`、`.ini`、`.cfg`、`.conf`、`.properties`、`.sql`、`.yaml`、`.yml`、`.toml`、`.xml`、`.env` 及 `.env.<安全分段>` | CM6 源码编辑（含 YAML/TOML/XML 校验格式化） / 分析阅读（日志·长文·KV 行内编辑） |

### 3.2 Rust 桌面内核安全边界与 24 个 IPC 命令

- **路径安全围栏**：所有工作区读写、重命名、删除、建项、图片复制/保存均经过 `reject_symlink_or_parent_traversal`、`resolve_workspace_path` / `resolve_writable_workspace_file` 与 `valid_entry_name` 校验，阻断 `..` 穿越、尾随 `/` 与 `/.` 目录语法、工作区内软链/Windows NTFS 联接点（允许外部工作区根映射盘/符号别名并重映射回逻辑路径）、Windows NTFS ADS (`:`) 与 DOS 保留设备名（`CON`..`LPT9`）。
- **原子写入与权限保留**：文本与二进制保存均先写入同目录唯一 `.folio-*.tmp` 临时文件并 `sync_all()`，在 Unix 平台以 `0o600` 创建并复制原文件权限后再原子 `fs::rename`，失败时清理临时文件。
- **7 种文本编码引擎**：自动识别 `UTF-8`、`UTF-8 BOM`、`UTF-16 LE`、`UTF-16 BE`、`GB18030`、`Shift-JIS`、`EUC-KR`；BOMless 非严格 UTF-8 字节流采用 CJK 传统编码与容错 UTF-8 联合打分，防止含孤立坏字节的 UTF-8 日志误判为 GB18030 乱码；写入非 Unicode 编码时拒绝不可映射字符以防静默损毁。
- **24 个已注册 Tauri 命令**：
  - 工作区与启动：`scan_workspace`、`filter_existing_directories`、`watch_workspace`、`unwatch_workspace`、`startup_file`、`startup_targets`、`resolve_drop_target`
  - 读写与导出：`read_text_file`、`read_text_file_with_encoding`、`read_binary_file_base64`、`write_text_file`、`write_binary_file_base64`、`export_text_file`、`export_binary_file_base64`
  - 图片资产：`read_workspace_image`、`save_workspace_image`、`copy_image_to_workspace_assets`、`list_workspace_assets`
  - 条目与系统集成：`create_workspace_entry`、`rename_workspace_entry`、`delete_workspace_entry`（系统回收站 `trash::delete`）、`search_workspace`、`reveal_in_explorer`、`open_external_url`（协议白名单）

### 3.3 文件监听、脏状态与自动保存状态机

```mermaid
stateDiagram-v2
    [*] --> Clean: 打开文档 (content == savedContent)
    Clean --> Dirty: 用户编辑 / 切换编码 / 修改 .xlsx Sheet
    Clean --> Clean: 外部修改 -> watcher 自动热重载 (按路径单调递增 readSeq 防乱序)
    Dirty --> Conflict: 外部修改 -> 弹出 ExternalChangeBanner (modified)
    Clean --> Deleted: 外部删除 -> 弹出 ExternalChangeBanner (deleted)
    Dirty --> Deleted: 外部删除 -> 弹出 ExternalChangeBanner (deleted)
    Conflict --> Clean: 点击「重新加载」(写入本地历史快照)
    Conflict --> DismissedConflict: 点击「保留当前 / X」(记录 dismissedExternalChange，暂停静默自动保存)
    Deleted --> DismissedMissing: 点击「保留内容 / X」(设置 missingOnDisk=true，暂停静默自动保存)
    DismissedConflict --> Clean: 手动 Ctrl+S 覆盖磁盘 / 磁盘恢复原值
    DismissedMissing --> Clean: 手动 Ctrl+S 安全重建文件及父目录
    Dirty --> Clean: 手动 Ctrl+S / 静默自动保存 (写入 IndexedDB 本地历史快照)
```

- **窗口级隔离与去抖**：`watcher.rs` 按窗口标签维护独立 `ActiveWatch` 与单调代次号，通过 `emit_to(label, "workspace-changed", ...)` 定向投递，避免多窗口广播放大；180 ms 防抖 / 800 ms 最大突发窗口 / 512 路径溢出及 OS `Flag::Rescan` 统一降级为全量刷新（`paths: []`）。
- **自写回声抑制**：`App.tsx` 与 `useWorkspaceWatcher.ts` 统一按 `normalizePathKey` 记录 `savingPathsRef`（在途写盘）与 `recentSelfSavesRef`（1200 ms 窗口），纯自写事件跳过不必要的全量 `rescan` 与图片缓存清空。
- **本地修改历史（`localHistory.ts`）**：基于 IndexedDB（异常时自动失效重连并降级有界内存 LRU），按文件最多保留 20 条 ≤ 2 MB 快照，覆盖手动保存、自动保存、重载前与清洗前节点。

---

## 4. 四大格式引擎与大文件性能策略

### 4.1 Markdown 引擎
- **统一 CommonMark / GFM / `remark-math` v6 状态机（`markdownCore.ts`）与窗口化分块预览（`markdownChunks.ts`）**：Frontmatter、嵌套容器（引用 + 列表 + GFM 多段脚注）、围栏/缩进代码、HTML 块（Types 1/3–7）、展示公式、行内代码/公式/HTML 标签跨行分区器、引用链接定义与标题 slug 分配器，被大纲、TOC、任务切换、WikiLink、健康体检、表格与盘古之白共享；超过 `80 KB` / `1,200 行` 的长文档通过 `markdownChunks.ts` 安全切块并配合窗口化挂载与虚拟目录大纲保持 60fps 渲染与跨分块搜索/跳转。
- **预览渲染管道（`MarkdownEditor.tsx`）**：`extractFrontmatter` → `preprocessWikiLinks` → `ReactMarkdown`（`remark-gfm` + `remark-math`）→ `rehypeGithubAlerts` → `rehypeHeadingSlugs` → `createRehypeSourceLines` → `rehypeKatex` → `rehypeHighlight`（极速模式跳过）→ `createRehypeSearchHighlight`。
- **知识图谱与导出**：`[[WikiLink]]` 补全与反链面板、`[[TOC]]` 占位更新、`MarkdownHealthModal`（支持工作区外独立文档与未读全防误删保护）、`MermaidBlock`（单队列渲染、O(N) SVG ID 命名空间隔离、全屏灯箱与 SVG/2x PNG 导出）、`exportDoc.ts`（独立离线 HTML + 微信/飞书/技术三档富文本内联样式 + 深色打印自适应）。

### 4.2 JSON / JSONC / JSONL / YAML 引擎
- **无损 64 位整数（`jsonShared.ts`）**：通过 Unicode PUA 哨兵（`\uE000FOLIO_BIGINT:...\uE001`）贯穿解析、树形编辑、表格编辑、YAML/QueryString 转换、结构化 Diff 与序列化，杜绝 Snowflake ID 精度丢失；所有对象写入均使用原型安全 `setOwnProp` 防御 `__proto__` 污染。
- **三视图与 Schema 引擎**：
  - 源码视图：CM6 非受控最小差异同步、彩虹括号（≤300 KB）、现代 V8 无 `position` 语法错误精确定位（`findFirstJsonErrorOffset`）、JSONC/JSONL 逐行诊断、流式 `$schema` 发现、Draft-07/2020-12 校验（含布尔 Schema、精确 BigInt `multipleOf`、循环 `$ref` 防护）、悬停提示与自动补全、Sticky JSONPath。
  - 树形视图：≥400 KB Web Worker 异步解析（超时隔离不阻塞主线程）、>260 行虚拟滚动、时间戳/色块/内嵌 JSON 芯片、结构异常检测、Godot 多 CSV 本地化绑定与对话节点试玩器。
  - 表格视图：自动识别 ES `_source` / 对象数组 / 同构字典 / Root KV，隔离内部元数据键与 `__proto__` 列，BigInt 列保真编辑与 50 步撤销/重做。
  - 扩展工具：JSON ⇄ YAML 1.2（含锚点/别名/合并键、多行流式集合、块标量）与 URL QueryString 互转、完整 JSONPath（含 `$..[...]` 与复合过滤）、五合一逆向生成（Java Record/Lombok/POJO、JSON Schema、TypeScript、GDScript、SQL DDL）。

### 4.3 CSV / TSV / Excel (`.xlsx`) 引擎
- **表格与 OOXML 编解码**：基于 PapaParse 的位置索引模型（保真原始 `LF`/`CRLF` 与尾换行），以及基于 `fflate` 的纯 TS `.xlsx` 读写引擎（完整支持多 Sheet CRUD、ECMA-376 `ST_Xstring` `_xHHHH_` 编解码、1900/1904 日期体系与多段条件时间格式、Snowflake/前导零文本 `@` 样式保护）。
- **AG Grid v36 工作台**：双模式 Undo/Redo 栈（单元格编辑为 O(变更数) Patch，结构变更为有界快照）、顶部公式栏、Excel 二维粘贴/TSV 复制、`Ctrl+D` 向下填充、列管理器、分组聚合（Group By）与精确筛选签名追踪、批量清洗与多格式导出（SQL `INSERT`/`UPDATE`、JSON、Markdown、UTF-8 BOM CSV、`.xlsx`）、Godot 翻译 QA（共享 `bbcode.ts` 词法器避免误判 `[Shift]`/`[E]`）。
- **Rainbow CSV 文本视图**：共享 CM6 `StateField` 缓存跨行引号状态（光标移动 O(1)）、8 色分列与无表头模式联动。

### 4.4 纯文本 / 日志 / 配置 与 分页对比引擎
- **纯文本工作台**：CM6 原生 `LF` 内部文档 + `CRLF` 无损还原、自定义 Log / INI / ENV / Properties / SQL 词法高亮、行号槽书签（`StateField` + `invertedEffects` 跨撤销/重做 + LCS 行重映射）、Notepad++ 级行操作；「分析阅读」视图内置结构化优先级日志分析（堆栈折叠 + `Tail -f`）、长文自动章节目录与支持反斜杠续行/`\uXXXX` 解码的 KV 配置检查器。
- **分页对比（`SplitCompareView.tsx` + `textDiff.ts`）**：支持同格式阅读同步对比、Patience 锚点 + Myers $O((M+N)D)$ 行级 Diff（带全局预算保护，避免大重复文件退化）、JSON 语义结构 Diff 与 CSV 主键/行号表级 Diff。

### 4.5 大文件分级保护阈值（`largeFile.ts`）

| 阈值 | 触发策略 |
| --- | --- |
| CSV ≥ 200 KB | 自动移交 `csvWorker.ts` 后台解析（15s 超时保护） |
| JSON ≥ 400 KB | 自动移交 `jsonWorker.ts` 后台解析（10s 超时保护，超时不回退阻塞主线程） |
| ≥ 1 MB | 状态栏 / 顶部弹出大文件提示，进入可手动切换的 **极速模式（Fast Mode）**（跳过重型高亮、反链扫描、预览 350 ms 防抖） |
| JSON > 2 MB | 跳过状态栏同步 `JSON.parse` 校验（避免误报有效） |
| CSV > 50,000 行 | 关闭全表结构快照 Undo 以控内存峰值 |

---

## 5. 样式系统、国际化与文档站

- **样式分层（`src/main.tsx` 加载顺序）**：`tokens.css` → `base.css`（含 `@media print` 浅色强制复位与深色 Mermaid 反转）→ `chrome.css` → `welcome.css` → `workspace.css` → `overlays.css` → `editors.css`。z-index 严格分层：浮层 `45–50` < 图片/Mermaid 灯箱 `80` < 模态框 `84` < Toast `85` < 拖拽遮罩 `90`。
- **四语国际化**：`i18n.ts`（简体中文源键 + `en-US`）、`locales/jaJP.ts`、`locales/koKR.ts` 通过单测强制校验 100% 键对齐与插值变量一致性。
- **VitePress 文档站**：`docs-site/` 与应用共享 `package.json` 版本号注入，内置实时窗口模拟器、43 项快捷键检索器与 JSONPath 演练场。

---

## 6. 全量回归验证矩阵

```bash
# 1. 前端单元、组件与端到端集成测试（Vitest + Testing Library + jsdom）
npm test

# 2. TypeScript 严格类型检查与 Vite 生产分包构建
npm run build

# 3. Rust 后端单元测试（路径安全、编码、.gitignore、文件监听、Tauri 能力配置）
cargo test --manifest-path src-tauri/Cargo.toml

# 4. Rust 零告警静态检查
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -W clippy::all -D warnings

# 5. 四语 VitePress 在线操作手册构建验证
npm run docs:build
```
