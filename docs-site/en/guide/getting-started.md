# Getting Started & Overview

**Folio** is a lightweight native desktop reader and editor built with Tauri v2 and React, crafted for the four local text and data formats you work with every day:

<span class="format-pill is-md">.md Markdown</span>
<span class="format-pill is-json">.json JSON</span>
<span class="format-pill is-csv">.csv CSV</span>
<span class="format-pill is-txt">.txt Plain Text</span>

Every file is read and written strictly on your local disk—no accounts, no cloud uploads, ready the moment you launch it.

---

## 1. Download, Install & File Associations

1. Visit the [GitHub Releases latest page](https://github.com/silen2/folio/releases/latest) and download the Windows installer (`Folio_x.y.z_x64-setup.exe`).
2. Double-click to install—Folio uses **current-user mode (`currentUser`)** by default, completing quickly with no admin UAC prompt and preparing the app for silent background updates.
3. **Windows file associations**: Starting in `v0.7.0`, the installer automatically registers `.md`, `.json`, `.csv`, and `.txt` file associations. Right-click any supported file in File Explorer and choose **Open with → Folio**, or set Folio as your default app to open documents with a double-click.

::: tip Already running an older version of Folio?
No need to uninstall and reinstall manually. Open **Preferences (<kbd>Ctrl+,</kbd>) → General → App Updates** and click **Check for updates** to upgrade in place. If your network needs a proxy to reach GitHub, you can configure an optional update proxy on the same screen (see [Auto Updates & Proxy](/en/guide/updates-proxy)).
:::

---

## 2. Open Your First Workspace

When you launch Folio, the Welcome screen gives you **4 ways** to start reading right away:

- **Open Folder**: Click the primary **Open Folder** button to load an entire notes folder or documentation repo into the left file tree.
- **Drag and Drop**: Drag any local folder—or a single `.md`, `.json`, `.csv`, or `.txt` file—straight into the Folio window. Dropping a single file automatically opens its parent folder as your workspace and focuses that document.
- **Recently Opened**: Your recently visited workspaces and files appear on the Welcome screen (deleted or missing paths are cleaned up automatically on launch) for one-click access.
- **Double-Click Associated Files**: Open any local `.md`, `.json`, `.csv`, or `.txt` file via Folio from Windows File Explorer to jump straight into its workspace and view the document.

---

## 3. Interface Overview

| Area | Location | Primary Purpose |
| --- | --- | --- |
| **Top Tab Bar** | Top of the window | Switch across multiple open files; supports middle-click close, right-click **Split View Compare**, batch close actions, and the left **Main menu** button |
| **Left Sidebar** | Left of canvas (drag to resize / <kbd>Ctrl+B</kbd> smooth drawer toggle) | Houses the collapsible **Starred** section, expandable file type filters (Markdown / JSON / Text & Logs / Tables & Excel across 21 extensions), **Back / Forward** history, **Locate active file**, and the full directory tree |
| **Document Header** | Above the editor canvas | Displays breadcrumb path, unsaved indicator dot, liquid view-mode switcher (e.g., Editor / Split / Preview), **Outline** toggle, and the **`⋯` Document Menu** |
| **Reading / Editing Canvas** | Center workspace | Adapts automatically to each file format (Markdown typography, syntax highlighting, Mermaid & KaTeX; JSON Source/Tree; CSV Table/Raw; Plain Text) |
| **Right Outline Panel** | Right of Markdown Preview / Split view | Extracts `H1–H6` headings automatically, highlights the active section as you scroll (**Scroll Spy**), and collapses smoothly |
| **Bottom Status Bar** | Bottom of the window | Shows encoding and live metrics (lines, character count, rows/columns, estimated reading time) plus the active body zoom badge (click to reset to 100%) |

---

## 4. Top 10 Hidden Power Features

Many first-time users treat Folio as a simple Markdown viewer, yet these 10 daily power features will immediately multiply your speed:

1. **<kbd>Ctrl+P</kbd> fuzzy & Chinese Pinyin Quick Open**: Jump to any file without touching the mouse—type `mde` to match `MarkdownEditor.md`, or type Pinyin initials like `bj` to match `笔记.md`.
2. **Click task checkboxes directly in Markdown Preview**: Clicking any `- [ ]` checkbox in Preview mode updates the underlying Markdown source directly and marks the tab dirty—effortless for checklists.
3. **Paste screenshots with <kbd>Ctrl+V</kbd> while writing Markdown**: Clipboard images are automatically saved alongside your document to `./assets/image-YYYYMMDD-HHMMSS-xxxx.png` and inserted as relative Markdown image syntax.
4. **Click any image for a fullscreen zoom lightbox**: Zoom smoothly between `50%–400%` with your mouse wheel or <kbd>+</kbd>/<kbd>-</kbd>, double-click to toggle `200%`, press <kbd>0</kbd> to reset, and <kbd>Esc</kbd> to close.
5. **Layout & export toolkit in the top-right `⋯` Document Menu**: Three visual page widths, body-only zoom, **Always on Top**, **Auto-Space CJK & Latin**, **Print / Export PDF**, **Export Standalone HTML…**, and **Copy as Rich Text** all live here.
6. **Right-click a tab for Split View Compare**: Read two documents side by side with one-click **Swap Left & Right** and **Sync Scroll**.
7. **Run live JSONPath queries in JSON Tree View**: Type `$.items[*].name` in the top filter bar to extract nodes live, and export JSON object arrays straight to CSV in one click.
8. **Built-in CSV Column Statistics bar**: Click any column or apply filters to see real-time filtered row count, non-empty count, unique count, plus numeric Sum, Avg, Min, and Max at the bottom.
9. **Closed a tab by mistake? Hit <kbd>Ctrl+Shift+T</kbd>**: Also use <kbd>Ctrl+1</kbd>–<kbd>Ctrl+9</kbd> to jump straight to tabs and middle-click any tab to close it.
10. **Press <kbd>Ctrl+/</kbd> anytime for the shortcut cheat sheet**: Or press <kbd>Ctrl+Shift+P</kbd> for the Command Palette, or explore all 45 shortcuts in the [Interactive Shortcuts](/en/reference/shortcuts) reference.
