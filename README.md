# Folio

> 原名 BetterMD —— 现已更名为 **Folio**，专注多格式本地文档的极简阅读与编辑体验。

一款为本地 **Markdown、JSON、CSV 与纯文本** 打造的轻量化桌面阅读与编辑工具（基于 Tauri v2 + React + TypeScript）。

- **在线操作手册（推荐查阅）**：https://silen2.github.io/folio/
- **最新版本发布页**：https://github.com/silen2/folio/releases/latest
- **全部历史版本与更新日志**：[CHANGELOG.md](./CHANGELOG.md) · [GitHub Releases](https://github.com/silen2/folio/releases)

---

## 下载与安装

- **Windows x64 安装包（v0.7.0）**：[`Folio_0.7.0_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.7.0/Folio_0.7.0_x64-setup.exe)
- 自动注册 `.md`、`.json`、`.csv`、`.txt` 系统文件关联，并采用 `currentUser` 用户级安装模式。

> **静默自动更新**：桌面端启动 3 秒后会在后台静默检查更新，也可以在 **设置 → 通用 → 应用更新** 手动检查并静默安装；如网络环境需要通过代理访问 GitHub，可在同一位置填写「更新代理（可选）」（例如 `http://127.0.0.1:7890`）。

---

## 核心特性

- **多主题阅读美学与流畅动效**：内置 **纯净白**、**暖纸白**、**深邃暗** 与 **跟随系统** 四种模式（平滑过渡），同步覆盖界面、Markdown 排版、Mermaid、CodeMirror 与 AG Grid；支持三档页宽、正文独立缩放（`70%–180%`）、窗口置顶、液态分段滑块与静默淡出滚动条。
- **单窗口、多标签页与分页对比**：支持多标签并行查阅、中键关闭、`Ctrl+1–9` 直达、`Ctrl+Shift+T` 恢复已关闭标签、Chrome 风格双栏「分页对比」阅读，以及启动自动恢复上次会话。
- **工作区安全管理与热重载**：支持收藏文档、资源管理器定位、复制完整/相对路径、回收站安全删除、上下文感知忽略与 `.gitignore` 解析、外部修改实时安全热重载及未保存草稿保护。
- **高效检索与拼音跳转**：`Ctrl+P` 中文拼音模糊文件快搜、`Ctrl+F`/`Ctrl+H` 悬浮查找替换（含 Markdown 阅读模式正文高亮与正则）、`Ctrl+Shift+F` 全项目双栏上下文预览搜索。
- **多格式导出与数据分析**：支持导出 PDF、离线独立 HTML 与一键复制富文本；支持 JSON 树形 **JSONPath 实时查询**与导出 CSV；支持 CSV 实时列统计条与筛选结果导出。

---

## 四类格式能力速览

| 格式 | 核心能力 | 详细手册 |
| --- | --- | --- |
| **Markdown (`.md`)** | 阅读/分栏/源码三模式、双向同步滚动、Mermaid 图表、KaTeX 公式、代码高亮复制、YAML Frontmatter 卡片、可点击任务列表、写作快捷键与 `Ctrl+V` 截图自动存图、本地图片全屏灯箱、盘古之白、目录大纲与阅读进度条 | [Markdown 指南](https://silen2.github.io/folio/formats/markdown) |
| **JSON (`.json`)** | 源码（CodeMirror 6、彩虹括号、格式化/压缩/转义/去转义/校验）与树形（关键词筛选、**JSONPath 实时查询**、复制路径与值）双视图，支持一键导出 CSV | [JSON 指南](https://silen2.github.io/folio/formats/json) |
| **CSV (`.csv`)** | AG Grid 排序、筛选、全列即时搜索、行内编辑、首行表头切换、规范化、底部**实时列统计条**与筛选结果导出 CSV | [CSV 指南](https://silen2.github.io/folio/formats/csv) |
| **纯文本 (`.txt`)** | 无干扰等宽排版、自定义字体字号行高、页宽、正文独立缩放与盘古之白 | [纯文本指南](https://silen2.github.io/folio/formats/plaintext) |

完整功能教程与交互式快捷键检索器请直接访问 **[Folio 在线操作手册](https://silen2.github.io/folio/)**。

---

## 本地开发与构建

```bash
# 安装客户端依赖
npm install

# 启动桌面端开发模式
npm run tauri dev

# 运行前端测试与生产构建
npm test
npm run build

# 运行 Rust 后端测试
cargo test --manifest-path src-tauri/Cargo.toml

# 构建 Windows NSIS 安装包
npm run package:win

# 本地预览或构建操作手册文档站（VitePress）
npm --prefix docs-site install
npm run docs:dev
npm run docs:build
```
