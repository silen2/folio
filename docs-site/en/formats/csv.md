# CSV & Excel Guide (Pro Workbench)

<span class="format-pill is-csv">.csv / .tsv / .xlsx</span>
<span class="format-pill is-txt">Multi-Encoding GBK/BOM · SVG Charts · .xlsx Formulas & Sheet Diff · Table Diff</span>

Folio combines a high-performance **AG Grid** spreadsheet engine, a **Rust multi-encoding backend**, and a **Raw** source editor into a focused CSV Workbench built for **SQL exports, Godot localization sheets, and Excel transcribing**.

---

## 1. Multi-Encoding Detection & Delimiters

- **Automatic Encoding Detection (`encoding_rs`)**: Automatically detects **UTF-8, UTF-8 BOM, GB18030 (GBK), Shift-JIS, EUC-KR, and UTF-16** when opening `.csv` / `.txt` files—eliminating garbled CJK spreadsheets exported by Excel.
- **Status Bar Encoding Switcher**: Click the encoding pill (e.g., `UTF-8`, `GB18030`) in the status bar to switch save encoding (such as **UTF-8 BOM for Excel**) cleanly on `Ctrl+S`.
- **Delimiter Switch & Conversion**: Reparse or convert seamlessly between Comma (`,`), Tab (`TSV`), Semicolon (`;`), and Pipe (`|`).

---

## 2. Full Spreadsheet Editing & Excel Clipboard

- **Column Manager & Freeze**: Open **Columns** to add, rename, delete, reorder, show/hide columns on wide tables, and freeze the first 1–3 columns beside the pinned `#` row-number column.
- **Row Power Actions & Table Undo/Redo**: Insert blank row above, **Clone row** (smartly incrementing numeric IDs and `DLG_010 → DLG_020`), and use dedicated **`Ctrl+Z / Ctrl+Y`** undo/redo inside Table View.
- **Multi-line Cell Editor & Word Wrap**: Toggle **Word wrap**, or open **Cell editor** (auto-triggers on double-clicking multiline/long cells) with live character/placeholder stats and **Godot BBCode rendered preview**.
- **Excel / Feishu 2D Clipboard**: Click **Copy TSV** to paste straight into Excel, or copy a 2D range from Excel and press **`Ctrl+V`** in Folio to overwrite/expand cells automatically.

---

## 3. Godot Localization QA Mode

Click **L10n QA** (automatically highlighted when `keys/key/id/code` + language columns are detected, auto-freezing the key column):
- **Completion Dashboard**: Live per-language completion percentages with **Missing only** and **Issues only** filters.
- **4 Automated Checks**: Duplicate keys, placeholder mismatches (`{name}`, `{0}`, `%s`, `%d`) against your base language, unclosed Godot BBCode tags, and configurable max-character warnings.

---

## 4. SQL Data Wrangling & Column Analytics

- **SQL-Friendly Rendering**: Subtle `NULL` / `\N` and `∅` empty indicators, precision-safe 16–20 digit Snowflake IDs, right-aligned numeric columns, live column statistics bar, plus **Highlight duplicates** & **Highlight empty** toggles.
- **Clean & Transform Toolbox**: Batch Find & Replace / Fill Empty (regex, case-sensitive, filtered-rows scope), Deduplicate by column, Trim whitespace, Remove empty rows, Upper/Lowercase, Prefix/Suffix, Split column, and Merge two columns.

---

## 5. Multi-Format Export & Transcribe

Click **Export** to preview, copy, or save all rows or currently filtered rows as:
- **SQL `INSERT INTO`** (configurable table name & batch size) & **SQL `UPDATE`** (by chosen primary key)
- **JSON** (Array of objects or Keyed dictionary, optional type inference preserving long IDs)
- **Aligned Markdown Table** & **Excel-compatible UTF-8 BOM CSV**

---

## 6. Table-Level Cell Diff (Split Compare)

When comparing two `.csv` tabs in Split View Compare, toggle **Table Diff** to align by **Primary Key column** or **Row number**, highlight added/removed rows & columns, inspect inline `old → new` cell changes, filter **Changes only**, and jump between differences.

---

## 7. Advanced Workbench: SQL `IN`, `.tsv`/`.xlsx` Multi-Sheet & Reverse Refs

- **Context Menu & Copy as SQL `IN (...)`**: Right-click any cell or column header for row insert/clone/delete, Excel `Ctrl+D` Fill Down, column sort, deduplicate, freeze-up-to-column, hide column, and 1-click **Copy Column as SQL `IN (...)`** (deduplicated, skips `NULL`, auto-handles numeric/Snowflake IDs vs quoted strings).
- **Native `.tsv` & Excel `.xlsx` Multi-Sheet Support**: Opens `.tsv` (Tab-delimited) and native `.xlsx` workbooks with a bottom worksheet tab bar preserving all sheets on save; **Export** now includes native **Excel (`.xlsx`)** with frozen header row, CJK-aware auto widths, and explicit text format (`@`) protecting 16–20 digit Snowflake IDs and leading zeros.
- **Godot Localization Reverse Reference Check**: Click **Ref Check** in the QA bar to scan workspace dialogue JSON files, show reference counts per key, filter **Unused only**, and jump straight to referencing dialogue nodes.
- **Large Table Performance & Local History**: Tables over 200 KB parse off the main thread in a Web Worker, cell edits use incremental patch undo, custom column widths persist per file, multi-row selections show live Sum/Avg, and **Local History** snapshots are available in the `⋯` menu.
- **Rainbow CSV Source View, Formula Bar, Group By SVG Charts & `.xlsx` Sheet Tools**:
  - Raw text mode upgrades to CodeMirror 6 with **8-color Rainbow CSV column highlighting** and a live cursor column name/index indicator;
  - Table View includes an Excel-style **Formula / Cell Bar** (auto-expanding for multiline text, `Enter` to commit, `Esc` to cancel) and displays a click-to-copy **`fx =formula`** pill when inspecting `.xlsx` cells backed by regular or shared OOXML `<f>` formulas;
  - **Group By** adds zero-dependency **SVG Bar Charts** (supporting diverging negative/positive axes) and **Donut Pie Charts** with hover sync, click-to-filter grid drill-down, and **Export SVG**;
  - `.xlsx` workbooks support **creating, double-click renaming, duplicating, and deleting worksheets**, plus **Cross-Sheet Diff** comparing any two sheets by row number or primary key right inside the workbook.
