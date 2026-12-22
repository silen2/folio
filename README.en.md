<div align="center">

<img src="./src-tauri/icons/128x128@2x.png" alt="Folio Logo" width="92" height="92" />

# Folio

**A Lightweight Local Desktop Reader & Editor for Markdown, JSON, CSV, and Plain Text**

Built with Tauri v2 + React + TypeScript · Instant Launch · Refined Typography · 100% Local & Private

<p>
  <a href="./README.md">简体中文</a> &nbsp;|&nbsp;
  <strong>English</strong> &nbsp;|&nbsp;
  <a href="./README.ja.md">日本語</a> &nbsp;|&nbsp;
  <a href="./README.ko.md">한국어</a>
</p>

<p>
  <a href="https://silen2.github.io/folio/en/">
    <img src="https://img.shields.io/badge/Docs-User%20Manual-2563eb?style=flat-square" alt="User Manual" />
  </a>
  <a href="https://github.com/silen2/folio/releases/latest">
    <img src="https://img.shields.io/github/v/release/silen2/folio?style=flat-square&color=1d4ed8&label=Release" alt="Latest Release" />
  </a>
  <a href="https://github.com/silen2/folio/releases">
    <img src="https://img.shields.io/github/downloads/silen2/folio/total?style=flat-square&color=059669&label=Downloads" alt="Total Downloads" />
  </a>
  <img src="https://img.shields.io/badge/Platform-Windows%20x64-0f172a?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/i18n-ZH%20%7C%20EN%20%7C%20JA%20%7C%20KO-4f46e5?style=flat-square" alt="4 Languages" />
</p>

<p>
  <a href="https://silen2.github.io/folio/en/"><strong>Online User Manual</strong></a> ·
  <a href="https://silen2.github.io/folio/en/guide/getting-started">Getting Started</a> ·
  <a href="https://silen2.github.io/folio/en/reference/shortcuts">Shortcuts</a> ·
  <a href="https://github.com/silen2/folio/releases/latest">Download Latest</a> ·
  <a href="https://silen2.github.io/folio/en/reference/changelog">Changelog</a>
</p>

</div>

---

## Interactive User Manual

Explore the full multilingual documentation site (Chinese / English / Japanese / Korean): **https://silen2.github.io/folio/en/**

It includes a **live desktop simulator**, an **interactive 45-shortcut explorer**, and a **live JSONPath playground** — plus an in-app **4-language interactive Welcome Sandbox** so you can explore every format in seconds:

| Chapter | Highlights | Direct Link |
| --- | --- | --- |
| **Getting Started & Top 10 Tips** | Installation, **4-language Welcome Sample Sandbox**, Windows single-instance file associations, Welcome single-file open & power tips | [Open Guide →](https://silen2.github.io/folio/en/guide/getting-started) |
| **Workspace, Sidebar & Tabs** | `Ctrl+Shift+P` Command Palette, document templates, drag-reorder & persistent Pin Tabs, **Local History snapshots & rollback**, starred files, Recycle Bin delete, live hot reload, Split Compare with Semantic Diff & Merge, Zen Focus Mode (`F11`) | [Open Guide →](https://silen2.github.io/folio/en/guide/workspace-tabs) |
| **Search, Replace & Quick Open** | `Ctrl+P` fuzzy & Pinyin switcher, `Ctrl+G` Go-to-Line, `Ctrl+F` whole-word / selection / persistent highlights, `Ctrl+Shift+F` dual-pane search & **Replace-in-Files** | [Open Guide →](https://silen2.github.io/folio/en/guide/search-navigation) |
| **Export, Sharing & Appearance** | Print/PDF, standalone offline HTML, **Tech / WeChat / Feishu rich-text copy**, 3 themes, 3 page widths, body zoom, statusbar Ln/Col & CRLF/LF converter, Always on Top | [Open Guide →](https://silen2.github.io/folio/en/guide/export-appearance) |
| **Interactive Shortcuts** | Searchable & filterable cheat sheet covering all 45 keyboard shortcuts | [Open Guide →](https://silen2.github.io/folio/en/reference/shortcuts) |
| **Auto Updates, Proxy & FAQ** | Background checks, silent `quiet` installs, custom proxy URL & troubleshooting | [Open Guide →](https://silen2.github.io/folio/en/guide/updates-proxy) |

---

## Four Supported Formats

| Format | Core Capabilities | Full Guide |
| --- | --- | --- |
| **Markdown (`.md`)** | Preview / Split / **CodeMirror 6 Source Editor** (syntax highlighting, block-level `data-source-line` scroll sync & preview double-click jump, **`/` Slash Commands, selection Bubble Menu, Typewriter scroll mode**, heading/block folding, custom image subdir & **WebP auto-compression on paste**); **`[[WikiLinks]]` autocomplete & Backlinks, 1-click `[[TOC]]`, Workspace Health Audit, visual GFM table toolbar, Tech / WeChat / Feishu rich-text copy**; Mermaid diagrams (**zoom lightbox & SVG/PNG export**), KaTeX math, GitHub Alerts & GFM Footnotes, YAML Frontmatter cards & `Ctrl+V` screenshot auto-save | [Markdown Guide](https://silen2.github.io/folio/en/formats/markdown) |
| **JSON (`.json / .jsonc / .jsonl`)** | **3-View JSON Workbench (Code / Tree / Table)**: native **JSONC / JSONL**, live syntax diagnostics, **local & optional remote HTTPS `$schema` validation / hover docs / autocomplete**, sticky JSONPath, **JSON ⇄ YAML & URL QueryString converters**, format selection, **≥400 KB Web Worker async parsing**, Redis unescape, dirty JSON repair, **5-in-1 reverse generation (Java Record / Lombok / JSON Schema / TypeScript / Godot GDScript)**, Structured JSON Diff & **per-field merge**; Tree array reorder, smart summaries, timestamp/color/embedded-JSON chips, in-place visual editing, anomaly detection & **Godot Dialogue ↔ CSV mapping**; AG Grid Table View | [JSON Guide](https://silen2.github.io/folio/en/formats/json) |
| **CSV / Excel (`.csv / .tsv / .xlsx`)** | **SQL / Godot / Excel Pro Workbench**: **native multi-sheet `.xlsx` read/write, raw formula `fx` inspection & cross-sheet Diff**, **8-color Rainbow CSV text view**, Excel-style Formula/Cell Bar, **Group By aggregation with pure SVG Bar/Pie charts & SVG export**, `.tsv` auto-tab parsing, 7 text encodings, **≥200 KB Web Worker & >50k-row Fast Mode**; Column Manager, multiline cell editor with live Godot BBCode preview, `Ctrl+D` Fill Down, persisted column widths, Excel 2D `Ctrl+V` paste & TSV copy; **Godot L10n QA dashboard**; SQL `NULL` pills, Snowflake ID safety, 1-click `SQL IN (...)`, batch cleaning, **SQL `INSERT` / `UPDATE` / JSON / Markdown / `.xlsx` export** & **Table Diff** | [CSV Guide](https://silen2.github.io/folio/en/formats/csv) |
| **Text & Configs (`.txt / .log / .yaml / .yml / .toml / .xml / .ini / .cfg / .conf / .properties / .env / .sql`)** | **CodeMirror 6 Text / Log / Config Workbench**: auto syntax highlighting for Logs, YAML/TOML/XML (with validation, YAML→JSON & XML format/minify), INI/ENV/Properties & SQL, `Ctrl+D` multi-cursor & `Alt+Drag` column editing; **Notepad++ line tools** (clean blanks, trim, dedupe, natural sort, batch affix, join/split, case), **gutter bookmarks (`Ctrl+F2 / F2`)** & global `Ctrl+G`; **Analyze / Read second view** with **Log Filter (severity pills, Java stack collapse & `Tail -f`)**, auto-chapter Long-Form Reader, **KV Inspector inline editing (Java `\uXXXX` auto-encode/decode)** & **Config Diff** | [Text & Logs Guide](https://silen2.github.io/folio/en/formats/plaintext) |

---

## Key Design Principles

- **Native 4-Language Support**: Auto-detects OS language on first launch; both the desktop app and the interactive manual natively support **Simplified Chinese, English, Japanese, and Korean** with instant switching.
- **Local-First & Workspace-Jailed**: Every read, image load, search, and export runs strictly on your local machine with zero cloud uploads or telemetry. Deletions go safely to the OS Recycle Bin, and external edits reload automatically without overwriting unsaved drafts.
- **Three Signature Themes & Fluid Motion**: Pure White, Warm Paper, Deep Dark, and Follow System with smooth transitions, animated sidebar/outline drawers, liquid segmented controls, and auto-hiding scrollbars.
- **Seamless Silent Updates**: Background update check 3 seconds after launch, signed releases, optional proxy support, quiet no-wizard upgrades, and post-update What's New release cards.

---

## Download & Installation

- **Latest Release (Recommended)**: https://github.com/silen2/folio/releases/latest
- **Windows x64 Installer (v0.14.4)**: [`Folio_0.14.4_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.14.4/Folio_0.14.4_x64-setup.exe)
- Uses `currentUser` installation (no admin UAC prompt), automatically registers `.md`, `.json`, `.csv`, and `.txt` file associations, and opens associated files straight into new tabs inside your existing window via single-instance routing.

> Need a proxy to reach GitHub Releases? Set an optional proxy URL (e.g. `http://127.0.0.1:7890`) under **Preferences (`Ctrl+,`) → General → App Updates**.

---

## Local Development & Build

```bash
# Install desktop dependencies & run dev mode
npm install
npm run tauri dev

# Run full tests & production build
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml

# Package Windows NSIS installer
npm run package:win

# Preview or build the multilingual VitePress manual
npm --prefix docs-site install
npm run docs:dev
npm run docs:build
```

> Formerly known as BetterMD, now rebranded as **Folio**. See [CHANGELOG.md](./CHANGELOG.md) or the [English Changelog](https://silen2.github.io/folio/en/reference/changelog) for full release history.
