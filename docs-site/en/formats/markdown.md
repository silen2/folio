# Markdown Guide

<span class="format-pill is-md">.md</span>
<span class="format-pill is-txt">3 Views · Mermaid · KaTeX · Lightbox</span>

Markdown is Folio's flagship format, engineered equally for **distraction-free reading** and **fluid, keyboard-first writing**.

---

## 1. View Modes & Synced Scroll

Switch effortlessly among three modes using the liquid segmented control in the document header:

| Mode | Best For | Highlights |
| --- | --- | --- |
| **Preview** | Reading specs, reviewing prose, inspecting diagrams & math | Full-canvas typography, top `2px` reading progress line, right-hand Outline TOC, and direct in-preview find highlights |
| **Split** | Writing while checking layout, Mermaid charts, or KaTeX formulas | Source on the left, live preview on the right; draggable divider and **bidirectional synced scrolling** |
| **Editor** | Fast bulk edits and uninterrupted raw drafting | Focused source editing with full Markdown writing shortcuts and clipboard screenshot auto-save |

::: tip Set Your Default Markdown View
Prefer opening `.md` files straight into **Preview** or **Split**? Choose your default under **Preferences (<kbd>Ctrl+,</kbd>) → Reading & Editing → Default Markdown View**, where you can also toggle **Synced Split Scrolling**.
:::

---

## 2. Rich Reading & Rendering

### Mermaid Diagrams
Standard `mermaid` fenced code blocks lazy-load on demand and **adapt automatically to Pure White, Warm Paper, and Deep Dark**:

````markdown
```mermaid
flowchart LR
  A[Open Workspace] --> B{Choose Format}
  B --> C[Markdown Reading & Writing]
  B --> D[JSON Tree & JSONPath]
  B --> E[CSV Table & Stats]
```
````

Every diagram card includes top-right controls to toggle between **Diagram / Source** and copy the diagram code in one click.

### KaTeX Math
Full support for inline math (`$E = mc^2$`) and display equations:

```markdown
$$
\text{Attention}(Q, K, V) = \text{softmax}\left(\frac{QK^T}{\sqrt{d_k}}\right)V
$$
```

### Syntax-Highlighted Code
All fenced code blocks detect languages automatically and display a language header with a **1-click Copy button** (with a green checkmark animation on copy), styled with bespoke syntax palettes for all three themes.

### YAML Frontmatter Cards
If your notes (for example from Hexo, Hugo, Obsidian, or VitePress) begin with YAML frontmatter:

```yaml
---
title: Folio Design System
author: Folio Team
tags: [markdown, desktop, tauri]
---
```

Folio renders it as a **collapsible Document Properties card** at the top of the page—cleanly formatting key-value pairs and tag pills while keeping frontmatter out of the Outline table of contents.

### GitHub Alerts & GFM Footnotes (New in v0.9.0)
- **GitHub Alerts**: Renders `> [!NOTE]`, `> [!TIP]`, `> [!IMPORTANT]`, `> [!WARNING]`, and `> [!CAUTION]` callout cards with localized labels across all 3 themes.
- **GFM Footnotes (`[^1]`)**: Renders styled superscript badges, a dedicated footnotes section, and smooth bidirectional anchor jumps via `↩`.

### Clickable Task Lists
In **Preview** or **Split** mode, every GFM task checkbox (`- [ ]` / `- [x]`) is **directly clickable**:
- Folio locates the exact matching line in source (automatically skipping YAML frontmatter and fenced code blocks) and toggles `[ ]` ↔ `[x]`.
- The tab is marked unsaved automatically (and saved to disk automatically if Auto-Save is enabled).

### Outline & Reading Progress
- **Right Outline Panel**: Toggle via the header Outline button with a smooth drawer animation. Automatically extracts `H1–H6` headings, highlights the active section as you scroll (**Scroll Spy**), and smooth-scrolls on click.
- **Top Reading Progress Bar**: Long documents show a subtle `2px` themed gradient progress line at the top edge of the reading pane; automatically hidden on single-screen documents and in print/PDF output.

### Smart Links & Anchors
- **Workspace relative links** (e.g., `[Architecture](./architecture.md)`): Click to open the target document in a new tab within the current workspace.
- **In-page heading anchors** (e.g., `[Jump to Export](#export-share)`): Smoothly scroll directly to the matching section heading.
- **External web & mail links** (`http://`, `https://`, `mailto:`): Safely launch in your system default browser or mail app—never hijacking the Folio desktop window.

---

## 3. Local Images & Lightbox

### Workspace-Safe Image Loading
Relative paths (such as `![Diagram](./assets/flow.png)`) and workspace-internal image paths are loaded securely through Folio's Rust backend. Reads are strictly jailed to the active workspace folder (up to `20 MB` per image) with a 64-image LRU cache for instant tab switching.

### Paste Screenshots & Auto WebP Compression (<kbd>Ctrl+V</kbd>)
While editing in Markdown source view, take a screenshot and press <kbd>Ctrl+V</kbd> (or drag image files into the editor):
1. Folio saves the clipboard image automatically beside your active file at `./assets/image-YYYYMMDD-HHMMSS-xxxx.png` (customizable under **Preferences → Reading & Editing**).
2. Enable **Auto-compress pasted images to WebP** to lossily compress larger PNG/JPEG/BMP screenshots locally via Canvas into smaller `.webp` files (keeping the original format for animated GIF/SVG or when WebP isn't smaller) with saved KB reported in the toast.
3. Inserts the relative Markdown link at your cursor right away and aborts cleanly without creating orphan files or corrupting another tab if you switch tabs mid-save.

### Fullscreen Zoom Lightbox
Click **any image** in Markdown Preview or Split View Compare to open the fullscreen lightbox:
- **Zoom**: Scroll the mouse wheel or press <kbd>+</kbd> / <kbd>-</kbd> for smooth `50%–400%` magnification
- **Quick zoom**: Double-click the image to toggle between `100%` and `200%`, or press <kbd>0</kbd> to reset to `100%`
- **Close**: Click the backdrop, click the close button, or press <kbd>Esc</kbd>

---

## 4. Writing Shortcuts & CJK Spacing

### Source Toolbar, Line Numbers & Undo-Safe Formatting (New in v0.9.0)
Source and Split views include a lightweight formatting toolbar above the editor:
- One-click insertion for Heading, Bold, Italic, Strikethrough, Inline Code, Blockquote, Bullet List, Task List, Link, Code Block, and Table.
- Toggleable synchronized **line-number gutter** and **Word Wrap** switch.
- Formatting actions preserve full `Ctrl+Z / Ctrl+Y` undo/redo history.

### Built-in Writing Shortcuts
Active whenever your cursor is inside the Markdown source editor:

| Shortcut | Action | Details |
| --- | --- | --- |
| <kbd>Ctrl+B</kbd> | Bold `**text**` | Press again to unwrap; does not conflict with the global sidebar toggle |
| <kbd>Ctrl+I</kbd> | Italic `*text*` | Press again to unwrap |
| <kbd>Ctrl+K</kbd> | Insert link `[text](url)` | Detects selected URLs automatically, or selects the URL placeholder for instant pasting |
| <kbd>Ctrl+Shift+X</kbd> | Strikethrough `~~text~~` | Press again to toggle off |
| <kbd>Ctrl+\`</kbd> | Inline code `` `code` `` | Quickly wrap identifiers and commands |
| <kbd>Tab</kbd> / <kbd>Shift+Tab</kbd> | Indent / Outdent | Supports single lines and multi-line selections (2 spaces) |
| <kbd>Enter</kbd> | Auto-continue lists | Continues `- `, numbered `1. ` (auto-incrementing), and `- [ ] `; pressing Enter on an empty item exits the list; IME-safe |
| <kbd>Ctrl+V</kbd> | Paste screenshot | Saves clipboard images to `./assets/` and inserts relative Markdown syntax |

### Auto-Space CJK & Latin
Open the top-right **`⋯` Document Menu** and click **Auto-Space CJK & Latin**:
- Automatically inserts clean spaces between CJK characters and Latin letters/numbers across the document (for example, turning `使用Folio打开2026年报` into `使用 Folio 打开 2026 年报`).
- **Syntax-aware protection**: Safely skips YAML frontmatter, fenced code blocks, inline code, KaTeX math blocks, and URLs.

---

## 5. Mermaid Pan/Zoom Export, CJK Table Tools, Knowledge Links & Health Audit

- **Mermaid Fullscreen Pan/Zoom & SVG/PNG Export**: Click any rendered diagram (or **Fullscreen**) to wheel-zoom (`25%–500%`) and drag-pan, or export crisp **SVG** and 2x **HD PNG**.
- **CJK-Aware Markdown Table Formatter & Visual Editor**: One-click **Align All Tables** (CJK double-width aware, skips code fences), contextual table quick-bar when cursor enters a table (align, add/delete rows & cols, column alignment), and a visual grid editor modal.
- **Local Image Drag-and-Drop & Document Health Audit**: Drop local images onto Markdown to copy into `./assets/` and insert relative links automatically; open **Document Links & Assets Audit** from the `⋯` menu to inspect broken links, missing images, and unused orphan `./assets/` images (1-click move to Recycle Bin).
- **`[[WikiLink]]`, Link/Heading Autocomplete & Backlinks**: Clickable `[[Doc#Heading|Alias]]` rendering, live `[[` and `](` workspace file/heading completion in CodeMirror, and a **Backlinks** section inside the Outline drawer.
- **Auto TOC, Print Polish & Rich-Text Style Presets**: One-click **Insert / Update TOC**, standalone HTML export with sticky TOC sidebar, **Tech / WeChat / Feishu** rich-text copy presets, and clean PDF pagination guards.
- **Block-Anchored Sync Scroll, `/` Slash Commands & Selection Bubble Menu**: Split view interpolates scroll position precisely across block-level anchors (headings, tables, code blocks, blockquotes, images); typing `/` at the start of a line opens a quick block command palette, selecting text pops up an inline formatting Bubble Menu, the source toolbar includes **Typewriter Centering Mode**, and **Preferences → Reading & Editing** lets you customize the relative image save directory (default `./assets`, including nested paths like `images/shots`).
- **Windowed Chunked Preview & Virtualized Outline for Massive Documents**: Markdown files larger than `80 KB` or `1,200 lines` automatically partition at CommonMark-safe boundaries, mounting only the active viewport window while preserving syntax highlighting, cross-chunk reference links, and full-document `Ctrl+F` search; outlines with over `120` headings switch to virtual scrolling so 40,000+ line reports open and scroll effortlessly.
