# Search, Command Palette & Quick Navigation

Folio provides a complete keyboard-first navigation stack: **Unified Command Palette (<kbd>Ctrl+Shift+P</kbd>)**, **Quick Open (<kbd>Ctrl+P</kbd>)**, **Go to Line (<kbd>Ctrl+G</kbd>)**, **Find & Replace in File (<kbd>Ctrl+F</kbd> / <kbd>Ctrl+H</kbd>)**, and **Search & Replace Across Workspace (<kbd>Ctrl+Shift+F</kbd>)**.

---

## 0. Unified Command Palette (<kbd>Ctrl+Shift+P</kbd>)

Press <kbd>Ctrl+Shift+P</kbd> (or choose **Command Palette…** in the Main Menu) to trigger 45+ cross-format actions without hunting through menus:

- **Fuzzy & Pinyin Search**: Match by English keywords, Chinese text, or Pinyin initials with live character highlighting.
- **Recents First & Context-Aware**: Frequently used commands float to the top, and commands automatically adapt to the active document format (Markdown, JSON, CSV/Excel, Text/YAML/TOML/XML).

---

## 1. Quick Open File (<kbd>Ctrl+P</kbd>)

Press <kbd>Ctrl+P</kbd> to open the centered Quick Open palette and jump to any document in the current workspace in milliseconds:

- **Fuzzy subsequence matching**: Type `mde` to match `MarkdownEditor.md`, with matched characters highlighted live.
- **Chinese Pinyin & initials support**: Powered by `pinyin-pro`, you can locate Chinese filenames without switching input methods:
  - Type `xmwd` → matches `项目文档.md`
  - Type `zhoubao` → matches `2026周报.md`
- **Recent-first ranking**: Recently visited files float to the top automatically. Use <kbd>↑</kbd>/<kbd>↓</kbd> to select, <kbd>Enter</kbd> to open, and <kbd>Esc</kbd> to dismiss.

---

## 2. Find & Replace in File (<kbd>Ctrl+F</kbd> / <kbd>Ctrl+H</kbd>)

Press <kbd>Ctrl+F</kbd> (or <kbd>Ctrl+H</kbd> to open directly with the replace row expanded) to reveal a compact floating find bar in the top-right corner of the canvas—without shifting your document layout:

### Key Capabilities
- **Auto-fill from selection**: Highlight any text before pressing <kbd>Ctrl+F</kbd> to populate the search field automatically.
- **Direct highlights in Markdown Preview**: No need to switch back to raw source. Pressing <kbd>Ctrl+F</kbd> in Preview mode highlights every match directly in the rendered prose and smoothly scrolls to the active match.
- **Matching options & selection scope**:
  - **`Aa`**: **Match Case**
  - **`Ab`**: **Whole Word**
  - **`.*`**: **Use Regular Expression** (supports multiline `^` / `$` anchors and modern lookbehind assertions)
  - **Replace in Selection**: Scope batch replacements strictly to the currently selected lines.
- **Go to Line (<kbd>Ctrl+G</kbd>)**: Jump straight to any `line` or `line:col` via <kbd>Ctrl+G</kbd> or by clicking `Ln X, Col Y` in the status bar.
- **Single & batch replace**: In editable views, expand the replace row to step through matches with **Replace** or update all occurrences at once with **Replace All**.
- **Keyboard navigation**: Press <kbd>Enter</kbd> for the next match, <kbd>Shift+Enter</kbd> for the previous match, and <kbd>Esc</kbd> anytime to close the find bar (even after focus leaves the input box).

::: tip Customize Your Search Shortcuts
Prefer a different keybinding (such as `Ctrl+K` for in-file search)? Head to **Preferences (<kbd>Ctrl+,</kbd>) → Shortcuts** to record custom bindings for **Find in File** and **Search in Workspace**. See [Interactive Shortcuts](/en/reference/shortcuts) for details.
:::

---

## 3. Search Across Workspace (<kbd>Ctrl+Shift+F</kbd>)

Press <kbd>Ctrl+Shift+F</kbd> (or click the search button in the sidebar) to open the **dual-pane workspace search modal**:

- **Left grouped results tree**: Organizes matches by file with match counts and per-file collapse/expand toggles so large result sets stay scannable.
- **Right live context preview**: Selecting any match renders surrounding lines with highlighted hits immediately. Extremely long single lines (like minified JSON) are intelligently excerpted around the match so you never have to scroll horizontally.
- **Format filters & advanced toggles**:
  - Restrict searches to any combination of `MD / JSON / CSV / TXT`
  - Toggle **`Aa`** (Match Case) and **`.*`** (Regular Expression)
  - Remembers your last query automatically so iterative investigations stay fast
- **Replace in Files**: Expand the replace bar to atomically replace matches across selected workspace files while keeping open tabs in sync.
- **Exact jump-to-line**: Click a result or press <kbd>Enter</kbd> to open the file and jump directly to the matching line (for CSV files, Table view focuses the matching row automatically).
