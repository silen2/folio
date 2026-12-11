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

It includes a **live desktop simulator**, an **interactive 33-shortcut explorer**, and a **live JSONPath playground** so you can discover every feature in minutes:

| Chapter | Highlights | Direct Link |
| --- | --- | --- |
| **Getting Started & Top 10 Tips** | Installation, Windows single-instance file associations, Welcome single-file open & power tips | [Open Guide →](https://silen2.github.io/folio/en/guide/getting-started) |
| **Workspace, Sidebar & Tabs** | Drag-reorder & persistent Pin Tabs, starred files, Recycle Bin delete, live hot reload, Split View Compare & Line Diff, Zen Focus Mode (`F11`) | [Open Guide →](https://silen2.github.io/folio/en/guide/workspace-tabs) |
| **Search, Replace & Quick Open** | `Ctrl+P` fuzzy & Pinyin switcher, `Ctrl+F` rendered highlights & regex, `Ctrl+Shift+F` dual-pane search | [Open Guide →](https://silen2.github.io/folio/en/guide/search-navigation) |
| **Export, Sharing & Appearance** | Print/PDF, standalone offline HTML, copy rich text, 3 themes, 3 page widths, body zoom, live selection stats & Always on Top | [Open Guide →](https://silen2.github.io/folio/en/guide/export-appearance) |
| **Interactive Shortcuts** | Searchable & filterable cheat sheet covering all 33 keyboard shortcuts | [Open Guide →](https://silen2.github.io/folio/en/reference/shortcuts) |
| **Auto Updates, Proxy & FAQ** | Background checks, silent `quiet` installs, custom proxy URL & troubleshooting | [Open Guide →](https://silen2.github.io/folio/en/guide/updates-proxy) |

---

## Four Supported Formats

| Format | Core Capabilities | Full Guide |
| --- | --- | --- |
| **Markdown (`.md`)** | Preview / Split / **CodeMirror 6 Source Editor** (syntax highlighting, heading & block folding, line numbers, word wrap, formatting toolbar, native undo/redo & synced scroll); Mermaid diagrams, KaTeX math, **GitHub Alerts & GFM Footnotes**, YAML Frontmatter cards, clickable task checkboxes; `Ctrl+V` screenshot auto-save to `./assets/`, fullscreen zoom lightbox (`50%–400%`), CJK/Latin auto-spacing, Scroll Spy outline & 2px progress bar | [Markdown Guide](https://silen2.github.io/folio/en/formats/markdown) |
| **JSON (`.json`)** | **3-View JSON Workbench (Code / Tree / Table)**: live syntax diagnostics, **external `$schema` validation / hover docs / autocomplete**, sticky JSONPath, Redis unescape, dirty JSON repair, **Java Entity Generator (Fastjson / Jackson / Lombok)** & **Structured JSON Diff**; Tree smart summaries, timestamp/color/embedded-JSON chips, in-place visual editor, zero-config anomaly detection & **Godot Dialogue Tree ↔ Localization CSV mapping (BBCode dual-mode & node jump/playtest)**; AG Grid Table View with ES `_source` unwrap, keyed dictionaries & Export CSV | [JSON Guide](https://silen2.github.io/folio/en/formats/json) |
| **CSV (`.csv`)** | **6-Module CSV Pro Workbench (SQL / Godot / Excel)**: native multi-encoding detection & conversion (**UTF-8 / UTF-8 BOM / GB18030(GBK) / Shift-JIS / EUC-KR / UTF-16LE**) + delimiter switching; Column Manager (add/rename/delete/reorder/show-hide/freeze 0–3 cols), multiline cell editor with **live Godot BBCode preview**, in-table `Ctrl+Z / Ctrl+Y` undo stack, smart ID-increment row cloning & **Excel 2D `Ctrl+V` paste / TSV copy**; **Godot Localization QA dashboard** (per-language completion %, missing translations, duplicate keys, placeholder mismatch, unclosed BBCode & length alerts); SQL `NULL`/`\N` pills, numeric right-alignment, Snowflake ID precision safety, batch Data Cleaning (dedup/regex replace/split/merge) & **SQL `INSERT` / `UPDATE` / JSON / Markdown / Excel BOM export**; plus primary-key/row-aligned **Table Diff** in Split Compare | [CSV Guide](https://silen2.github.io/folio/en/formats/csv) |
| **Plain Text (`.txt`)** | Distraction-free monospace typography with customizable font, size & line height, three page widths, body-only zoom, CJK auto-spacing & regex replace | [Plain Text Guide](https://silen2.github.io/folio/en/formats/plaintext) |

---

## Key Design Principles

- **Native 4-Language Support**: Auto-detects OS language on first launch; both the desktop app and the interactive manual natively support **Simplified Chinese, English, Japanese, and Korean** with instant switching.
- **Local-First & Workspace-Jailed**: Every read, image load, search, and export runs strictly on your local machine with zero cloud uploads or telemetry. Deletions go safely to the OS Recycle Bin, and external edits reload automatically without overwriting unsaved drafts.
- **Three Signature Themes & Fluid Motion**: Pure White, Warm Paper, Deep Dark, and Follow System with smooth transitions, animated sidebar/outline drawers, liquid segmented controls, and auto-hiding scrollbars.
- **Seamless Silent Updates**: Background update check 3 seconds after launch, signed releases, optional proxy support, quiet no-wizard upgrades, and post-update What's New release cards.

---

## Download & Installation

- **Latest Release (Recommended)**: https://github.com/silen2/folio/releases/latest
- **Windows x64 Installer (v0.11.0)**: [`Folio_0.11.0_x64-setup.exe`](https://github.com/silen2/folio/releases/download/app-v0.11.0/Folio_0.11.0_x64-setup.exe)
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
