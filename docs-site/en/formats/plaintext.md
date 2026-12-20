# Text, Logs & Config Workbench Guide

<span class="format-pill is-txt">.txt / .log / .yaml / .yml / .toml / .xml / .ini / .cfg / .conf / .properties / .env / .sql</span>
<span class="format-pill is-txt">CodeMirror 6 · YAML/TOML/XML Tools · Log Filter · KV Inline Edit</span>

Folio upgrades plain text editing into a dedicated **Text, Log & Config Pro Workbench**, combining Notepad++-style batch text operations with a dual **Edit / Analyze & Read** workflow.

---

## Expanded Formats & Smart Syntax Highlighting

Folio automatically detects syntax flavor from both file extension and content (with manual override in the toolbar):

- **Logs (`.log`)**: Highlights timestamps, `ERROR / FATAL / WARN / INFO / DEBUG` severity tokens, thread names, and Java exception stack frames.
- **YAML / TOML / XML (`.yaml`, `.yml`, `.toml`, `.xml`)**: Native syntax highlighting plus dedicated toolbar tools — multi-doc lossless-BigInt YAML validation and `YAML → JSON` conversion; TOML table/multiline/inline-table/duplicate-key validation; XML tag/attribute/comment validation, whitespace- & mixed-content-safe formatting, and minification.
- **Configs (`.ini`, `.cfg`, `.conf`, `.properties`, `.env`, `.env.*`)**: Highlights `[sections]`, keys, delimiters, comments, and literals.
- **SQL Scripts (`.sql`)**: Highlights SQL keywords, strings, numbers, and comments.
- **Multi-Cursor & Column Selection**: Press <kbd>Ctrl+D</kbd> repeatedly to select the next identical occurrence for synchronized editing, or hold <kbd>Alt</kbd> + drag for rectangular column editing.

---

## Notepad++ Line Toolbox & Gutter Bookmarks

Open **Line Tools** or **Bookmarks** in the toolbar — every batch transform runs as a single CodeMirror transaction, keeping <kbd>Ctrl+Z</kbd> undo intact:

- **Clean & Deduplicate**: Remove empty lines, collapse consecutive blank lines, trim leading/trailing whitespace, deduplicate (keep first), or extract duplicate lines only.
- **Sort Modes**: Lexicographic A→Z / Z→A, natural numeric order (`item2` before `item10`), line length, or full reverse.
- **Batch Prefix/Suffix & Case**: Add prefixes/suffixes (with built-in `SQL: 'val',`, `JSON: "val",`, `List: - val` presets), join/split lines by delimiter, and convert selection or document to `UPPER` / `lower` / `camelCase` / `snake_case`.
- **Line Bookmarks**: Toggle bookmarks via <kbd>Ctrl+F2</kbd> or by clicking the gutter; cycle with <kbd>F2</kbd> / <kbd>Shift+F2</kbd>; copy, delete, or keep only bookmarked lines in one click.

---

## Second View: Analyze / Read (Log Filter · Reader · KV Inspector)

Switch to **Analyze / Read** in the top bar for specialized read/inspection workflows:

1. **Log Filter**
   - Combine include & exclude filters, regex/case toggles, 0–10 context lines, and 1-click severity badges (`ERROR / WARN / INFO / DEBUG`);
   - Collapse/expand multiline **Java exception stack traces** (`at ...` / `Caused by:`);
   - Enable **`Tail -f`** to follow live external log appends automatically while keeping the newest tail window visible.
2. **Long-Form Reader**
   - Automatically detects chapter headings (`Chapter X` / CJK chapters) to generate a collapsible outline sidebar with clean typography and body-only zoom.
3. **KV Config Inspector (`.properties` / `.env` / `.ini` / `.toml`)**
   - Displays all sections (including TOML `[[array.of.tables]]` and multiline entries) and `key=value` entries in a searchable table with 1-click value copy, **double-click / pencil inline value editing** (preserving comments, quoting, CRLF, and `\uXXXX` re-encoding), and **automatic Java `\uXXXX` Unicode decoding**; click line numbers or keys to jump directly to the source line.
   - Comparing two config files in Split Compare unlocks **Config Diff** for structured `[section] + key` added/removed/changed inspection.

---

## Cross-Editor Status Bar & Sandbox

- **Go to Line & EOL Toggle**: Click **`Ln X, Col Y`** in the status bar or press <kbd>Ctrl+G</kbd> (`line` or `line:col`); click **`CRLF / LF`** to convert line endings in one click.
- **Try Instantly**: Click the **Text / Log** sample tile on the Welcome screen to open in-memory `server.log` and `app.properties` demos without touching local files.
