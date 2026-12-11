---
description: Folio 仓库永久工作区规则：每次 Git 提交、推送与版本发布必须同步完整分类更新日志到 Git 提交记录、CHANGELOG.md、附注标签及 GitHub Releases。
---

# Folio 项目永久规范

## 1. Git 提交与推送必须附带详细更新内容

- **强制分类说明**：每次执行 `git commit`（无论是日常推送还是版本发布），提交信息都必须同时包含清晰的标题（Subject）与分条正文（Body），按适用分类写明具体改动（如 `新增功能`、`体验与视觉优化`、`Bug 修复`、`工程与配置`），让人在 Git 历史列表中一眼就能看出添加了什么功能、修复了什么问题。
- **禁止空泛提交信息**：严禁使用 `update`、`fix bug`、`release`、`推送发布` 等无法体现实际变更内容的笼统提交说明。
- **Windows 中文编码保障**：在 Windows PowerShell 中撰写多行中文提交信息或标签附注时，必须先将内容以 UTF-8（无 BOM）写入临时文件，再使用 `git commit -F <file>` / `git tag -a <tag> -F <file>`，避免终端编码导致中文乱码。

## 2. 版本发布必须同步历史版本日志（CHANGELOG + Tag + GitHub Releases）

每次执行版本发布（例如发布 `app-vX.Y.Z`）时，必须按以下顺序完成同步，缺一不可：

1. **同步更新版本号**：保持 `package.json`、`package-lock.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock` 中的版本号完全一致（`docs-site` 通过构建时读取根目录 `package.json` 自动同步全站版本号，严禁在文档站写死旧版本号）。
2. **更新 `CHANGELOG.md` 与应用内更新日志**：在根目录 `CHANGELOG.md` 顶部新增 `## vX.Y.Z (YYYY-MM-DD)` 章节，按 `### 新增功能`、`### 体验与视觉优化`、`### Bug 修复` 分条完整记录本版本所有对外可见变更与重要修复；同步更新 `src/lib/changelog.ts` 与英/日/韩 `docs-site/{en,ja,ko}/reference/changelog.md`。
3. **同步更新四语操作手册与仓库 README**：确保 `docs-site` 中/英/日/韩对应格式指南、`HomeLanding.vue` 首页亮点、`ShortcutExplorer.vue`（若有新增快捷键）以及四语 `README*.md` 与本版本能力保持一致。
4. **发布前全量验证**：确认前端测试（`npm test`）、Rust 测试（`src-tauri` 下 `cargo test`）、Rust Clippy（`cargo clippy --all-targets -- -W clippy::all`）、前端构建（`npm run build`）以及操作手册构建（`npm run docs:build`）全部通过。
5. **提交并打附注标签**：
   - 使用包含完整分类更新内容的提交信息提交变更。
   - 使用附注标签打标：`git tag -a app-vX.Y.Z -F <utf8-notes-file>`，将同版本更新内容同步写入标签附注（不要使用无说明的轻量标签）。
6. **显式推送**：使用 `git push origin main app-vX.Y.Z` 显式推送主分支与本次发布标签（不要使用 `git push --follow-tags`，以免误推历史遗留本地标签）。
7. **保持 GitHub Releases 与文档站自动同步链路**：`.github/workflows/release.yml` 必须持续通过 `scripts/extract-release-notes.mjs` 从 `CHANGELOG.md` 提取对应版本正文并写入 GitHub Release 与应用内更新 `latest.json`，禁止改回固定占位文案；`.github/workflows/docs.yml` 保持监听 `docs-site/**`、`CHANGELOG.md` 与 `package.json` 自动部署 GitHub Pages。
