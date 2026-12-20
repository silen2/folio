<div align="center">

<img src="./src-tauri/icons/128x128@2x.png" alt="Folio Logo" width="92" height="92" />

# Folio

**轻量化本地 Markdown、JSON、CSV 与纯文本桌面阅读与编辑工具**

基于 Tauri v2 + React + TypeScript 构建 · 极速启动 · 精致排版 · 100% 本地隐私

<p>
  <strong>简体中文</strong> &nbsp;|&nbsp;
  <a href="./README.en.md">English</a> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p>
  <a href="https://silen2.github.io/folio/">
    <img src="https://img.shields.io/badge/Docs-在线操作手册-2563eb?style=flat-square" alt="在线操作手册" />
  </a>
  <a href="https://github.com/silen2/folio/releases/latest">
    <img src="https://img.shields.io/github/v/release/silen2/folio?style=flat-square&color=1d4ed8&label=Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/silen2/folio/releases">
    <img src="https://img.shields.io/github/downloads/silen2/folio/total?style=flat-square&color=059669&label=Downloads" alt="Total Downloads" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%20x64-0f172a?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/i18n-中%20%7C%20EN%20%7C%20日%20%7C%20한-4f46e5?style=flat-square" alt="4 Languages" />
</p>

<p>
  <a href="https://silen2.github.io/folio/"><strong>在线操作手册</strong></a> ·
  <a href="https://silen2.github.io/folio/guide/getting-started">快速上手</a> ·
  <a href="https://silen2.github.io/folio/reference/shortcuts">快捷键大全</a> ·
  <a href="https://github.com/silen2/folio/releases/latest">下载最新版</a> ·
  <a href="./CHANGELOG.md">更新日志</a>
</p>

</div>

---

## 在线操作手册

Folio 提供 **简体中文 / English / 日本語 / 한국어** 四语交互式文档站：**https://silen2.github.io/folio/**

手册内置**桌面级实时交互窗口模拟器**、**45 项快捷键检索器**与 **JSONPath 在线试算演练场**，且软件开始页自带**四语纯内存交互示例沙盒**，帮助第一次使用时快速掌握全部效率功能：

| 专题 | 核心内容 | 直达链接 |
| --- | --- | --- |
| **快速上手与 Top 10 技巧** | 下载安装、**开始页四语交互示例沙盒**、Windows 单实例与文件关联、欢迎页单文件打开与新手必知技巧 | [进入章节 →](https://silen2.github.io/folio/guide/getting-started) |
| **工作区、侧边栏与标签页** | `Ctrl+Shift+P` 统一命令面板、新建文档模板、标签拖拽排序与持久化固定、**本地历史快照回滚**、收藏文档、安全回收站、实时热重载、分页对比与四格式语义 Diff / 轻量合并、Zen 专注模式（`F11`） | [进入章节 →](https://silen2.github.io/folio/guide/workspace-tabs) |
| **搜索、替换与快速跳转** | `Ctrl+P` 中文拼音快搜、`Ctrl+G` 跳转行/列、`Ctrl+F` 全词/仅选区/持久高亮替换、`Ctrl+Shift+F` 双栏全局搜索与**跨文件批量替换** | [进入章节 →](https://silen2.github.io/folio/guide/search-navigation) |
| **导出分享与外观个性化** | 导出 PDF / 离线 HTML / **技术文档·微信·飞书三档富文本**、三套主题、三档页宽、正文独立缩放、状态栏行列/换行符切换、选中字数统计、窗口置顶 | [进入章节 →](https://silen2.github.io/folio/guide/export-appearance) |
| **交互式快捷键大全** | 支持按场景筛选与关键词搜索的 45 项全量快捷键速查中心 | [进入章节 →](https://silen2.github.io/folio/reference/shortcuts) |
| **自动更新、代理与 FAQ** | 后台静默检查、`quiet` 静默更新、自定义代理与常见问题解答 | [进入章节 →](https://silen2.github.io/folio/guide/updates-proxy) |

---

## 四大格式核心能力

| 格式 | 核心体验 | 详细指南 |
| --- | --- | --- |
| **Markdown (`.md`)** | 阅读 / 分栏 / **CodeMirror 6 源码三模式**（语法着色、块级 `data-source-line` 精准同步滚动与预览双击反跳、**`/` 斜杠命令、选区浮动格式条、打字机居中模式**、标题/代码块折叠、行号与自动换行、自定义图片子目录与**粘贴图片自动 WebP 压缩**）；**`[[Wiki 双链]]` 补全与反链面板、一键目录（`[[TOC]]`）、全工作区文档健康体检、可视化 GFM 表格工具箱、技术/微信/飞书三档富文本复制**；Mermaid 图表（**独立全屏灯箱与 SVG/PNG 导出**）、KaTeX 公式、GitHub 警示块与 GFM 脚注、YAML Frontmatter 卡片、`Ctrl+V` 截图自动存图 | [Markdown 指南](https://silen2.github.io/folio/formats/markdown) |
| **JSON (`.json / .jsonc / .jsonl`)** | **源码 / 树形 / 表格三视图工作台**：原生支持 **JSONC / JSONL**、实时语法红线诊断、**本地与可选远程 HTTPS `$schema` 校验 / 悬停文档 / 智能自动补全**、Sticky JSONPath、**JSON ⇄ YAML / URL QueryString 互转**、选中片段格式化、**≥400 KB Web Worker 异步解析**、Redis 去转义、脏串修复、**五合一逆向生成（Java Record / Lombok / JSON Schema / TypeScript / Godot GDScript）**、结构化 JSON Diff 与**字段级单向合并**；树形数组排序、智能摘要、时间戳/色块/内嵌 JSON 芯片、原地编辑、异常检测、**Godot 对话树 ↔ 翻译 CSV 实时映射**；表格视图自动解壳 ES `_source` | [JSON 指南](https://silen2.github.io/folio/formats/json) |
| **CSV / Excel (`.csv / .tsv / .xlsx`)** | **SQL / Godot / Excel 专业工作台**：**原生多 Sheet `.xlsx` 读写、原始公式 `fx` 查看与工作表跨表 Diff**、**8 色 Rainbow CSV 彩虹文本视图**、Excel 风格顶部单元格公式栏、**按列分组聚合统计（Group By + 纯 SVG 柱状图/饼图及矢量导出）**、`.tsv` 自动识别、7 种文本编码互转（UTF-8 / BOM / GB18030 / Shift-JIS / EUC-KR / UTF-16LE / UTF-16BE）、**≥200 KB Web Worker 与 >5 万行极速模式**；列管理器、Godot BBCode 实时预览、`Ctrl+D` 向下填充、列宽记忆、Excel 二维粘贴与 TSV 复制；**Godot 翻译 QA 仪表盘**；SQL `NULL` 胶囊、Snowflake ID 保真、一键 `SQL IN (...)`、数据清洗、**SQL `INSERT` / `UPDATE` / JSON / Markdown / `.xlsx` 导出**与分页对比「表格 Diff」 | [CSV 指南](https://silen2.github.io/folio/formats/csv) |
| **文本与配置 (`.txt / .log / .yaml / .yml / .toml / .xml / .ini / .cfg / .conf / .properties / .env / .sql`)** | **CodeMirror 6 专业文本/日志/配置工作台**：日志/YAML/TOML/XML/INI/ENV/Properties/SQL 自动语法高亮（含 YAML 校验转 JSON、TOML 校验、XML 校验格式化/压缩）、`Ctrl+D` 多光标与 `Alt+拖拽` 列块编辑；**Notepad++ 级行操作工具箱**（去空行、清洗、去重、自然排序、批量前后缀、合并拆行、大小写）、**行号槽书签（`Ctrl+F2 / F2`）**与全局 `Ctrl+G` 跳转；**「分析阅读」第二视图**内置 **日志分析器（级别筛选 + Java 堆栈折叠 + `Tail -f`）**、长文自动章节目录阅读、**KV 配置检查器原地编辑（Java `\uXXXX` 自动编解码）**与分页对比「配置 Diff」 | [文本与日志指南](https://silen2.github.io/folio/formats/plaintext) |

---

## 核心设计理念

- **多语种原汁原味支持**：首次启动自动识别系统语言，客户端界面与在线操作手册均完整支持 **简体中文、English、日本語、한국어** 四国语言，在设置中一键即刻切换。
- **本地优先与安全沙箱**：所有文档读取、本地图片加载、检索与导出均在本地完成，无账号无上传；删除文件默认移入系统回收站，外部修改自动安全热重载并保护未保存草稿。
- **三套阅读美学与流畅动效**：内置 **纯净白**、**暖纸白**、**深邃暗** 与 **跟随系统**，全界面平滑过渡；配备抽屉式侧边栏/目录大纲、液态分段滑块与静默淡出滚动条。
- **无打扰静默自动更新**：桌面端启动 3 秒后台静默检查更新，支持签名校验、代理配置、无向导静默安装与升级后「新版本变化」卡片提示。

---

## 下载与安装

- **最新版本发布页（推荐）**：https://github.com/silen2/folio/releases/latest
- **Windows x64 安装包（v0.14.1）**：[`Folio_0.14.1_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.14.1/Folio_0.14.1_x64-setup.exe)
- 安装包采用 `currentUser` 用户级安装，无需管理员弹窗，自动注册 `.md`、`.json`、`.csv`、`.txt` 文件关联，且支持 Windows 单实例唤醒并在现有窗口的新标签页打开关联文件。

> 若所在网络访问 GitHub 受限，可在客户端 **偏好设置（`Ctrl+,`）→ 通用 → 应用更新** 中填写「更新代理（可选）」（例如 `http://127.0.0.1:7890`）。

---

## 本地开发与构建

```bash
# 安装桌面端依赖并启动开发模式
npm install
npm run tauri dev

# 运行全量测试与生产构建
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml

# 打包 Windows NSIS 安装包
npm run package:win

# 本地启动或构建多语在线操作手册（VitePress）
npm --prefix docs-site install
npm run docs:dev
npm run docs:build
```

> 注：本项目原名 BetterMD，现已全面升级为 **Folio**。完整版本演进记录请参阅 [CHANGELOG.md](./CHANGELOG.md)。
