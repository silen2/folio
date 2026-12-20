# JSON Workbench Guide

<span class="format-pill is-json">.json / .jsonc / .jsonl / .ndjson</span>
<span class="format-pill is-txt">Code · Tree · Table · Structural Diff Merge · Java & Godot Ready</span>

Folio provides a **three-view JSON Workbench (Code, Tree, and Table)** engineered for both **Java backend payloads (Fastjson, Jackson, Elasticsearch, Redis)** and **Godot configuration & dialogue trees (Localization CSV + BBCode)** — zero JSON Schema required.

---

## 1. Source View (CodeMirror 6)

Switch to **Raw / Source** in the document header segmented control:

- **Live Syntax Diagnostics & Quick Fix**: Underlines exact syntax errors with a red wavy highlight and displays a clickable `Line X, Col Y` banner with one-click **Auto Repair** or **Unescape & Format** actions.
- **Sticky JSONPath Breadcrumb Bar**: Tracks your cursor live even inside deeply nested Elasticsearch DSL queries; click any breadcrumb segment to jump back or copy the full JSONPath in one click.
- **Indent Guides & Depth Folding**: Viewport-optimized 2-space indent guides, 6-level rainbow brackets, and one-click `1 / 2 / 3 / Expand` depth folding buttons.
- **Smart Tools (`Smart Tools ▾`)**:
  - **Sort Keys Recursively**: Eliminates key-order noise from Java `HashMap` serialization.
  - **Smart Unescape & Format (Redis)**: Automatically peels 1–5 layers of escaped JSON strings (including raw unquoted Redis CLI / Java log dumps) and pretty-prints them; also shows a blue auto-unwrap banner when an escaped payload is opened.
  - **Minify & Escape (for Redis)**: Compacts and re-escapes JSON ready to paste straight back into Redis or Java string literals.
  - **Repair Dirty JSON**: Safely strips `//` and `/* */` comments outside strings (preserving URLs like `https://...`), converts single quotes, quotes unquoted keys, and removes trailing commas.
  - **Generate Java Class**: Infers **Lombok `@Data`**, **Java 17 `record`**, or **Plain POJO** classes complete with **Fastjson2 / Fastjson `@JSONField`**, **Jackson `@JsonProperty`**, `snake_case → camelCase`, `Long` / `BigDecimal` inference, and nested static inner classes.

---

## 2. Tree View: Smart Summaries, Semantic Chips & In-Place Editing

Switch to **Tree** view for structured visual inspection and editing:

### Smart Summaries & Semantic Value Chips
- **Collapsed Smart Summaries**: Collapsed objects and arrays surface priority identity fields (`id`, `code`, `speaker`, `name`, `title`, `type`, or Elasticsearch `{ _id, _source }`) right on the row.
- **10/13-Digit Unix Timestamp Chips**: Translates realistic 2000–2100 second/millisecond timestamps into muted local datetimes; click to copy local time, `Shift+Click` to copy UTC ISO-8601.
- **Hex Color Swatches & Picker**: Displays checkerboard-backed swatches for `#RGB / #RGBA / #RRGGBB / #RRGGBBAA` strings; click to pick a new color and write back while preserving alpha and casing.
- **Embedded Escaped JSON Inspector**: Detects nested JSON strings and opens a formatted editor modal with **Save & Re-escape** (preserving original escape depth) or **Unwrap as Native JSON**.

### In-Place Visual Tree Editor
- **Type-Aware Direct Editing**: Click booleans to toggle `true ↔ false`; double-click strings, numbers, or `null` to edit inline with a built-in type switcher (`str / num / bool / null / {} / []`) and numeric validation.
- **Smart Node Duplication**: Clone object entries or array items with automatic numeric ID increment (`1001 → 1002`) and zero-padded code stepping (`DLG_010 → DLG_020` / `DLG_011`).
- **Skeleton Append, Key Rename & Undo/Redo**: Append new array items inferred from the preceding object skeleton, double-click keys to rename in place, and undo/redo freely with `Ctrl+Z / Ctrl+Y`.

### Zero-Config Structural Anomaly Detection
- Automatically flags **field type drift** (e.g., 9 numeric values and 1 accidental string) and **likely typo keys** (e.g., `spaker → speaker`) across object arrays and homogeneous dictionaries — with one-click typo key auto-rename.

### Filter & JSONPath Playground
- Type normal text to filter keys/values, or prefix with **`$`** to run live JSONPath queries:

<JsonPathPlayground />

| Syntax | Meaning | Example |
| --- | --- | --- |
| `$` | Root node | `$` |
| `.key` | Object property (Unicode & hyphens supported) | `$.app.version` |
| `[0]` | Array item by zero-based index | `$.items[0]` |
| `[*]` | Wildcard over all array items or object values | `$.items[*].title`, `$.formats[*].ext` |
| `["key"]` / `['key']` | Property names with spaces or special characters | `$["special-key"]` |

---

## 3. Godot Dialogue Tree ↔ Localization CSV Mapping & Node Jump

Click **Bind CSV** in Tree View to activate Godot localization workflows:

- **Single-File, Multi-File & Folder Aggregation**: Bind one or more `.csv` files or entire workspace folders (persisted per workspace) with automatic **cross-file duplicate `code` conflict warnings**.
- **Godot BBCode Dual-Mode Bubbles**: Displays live translated dialogue bubbles right beside localization codes — rendering `[b]/[i]/[u]/[s]/[color]/[bgcolor]`, effect badges (`[shake]/[wave]/[rainbow]/[pulse]`), and variable chips (`{var}` / `%s`), with one-click language switching, **Rendered / Raw** toggle, and unclosed BBCode tag validation.
- **Missing Translation / Dead-Code Checks & Direct Write-Back**: Flags missing translations and unmapped codes; click any bubble to edit all languages inline and write straight back to the exact source `.csv` (syncing open CSV tabs) or jump directly to the CSV row.
- **Dialogue Node ID Cross-References & Playtest**: Detects node IDs automatically, renders clickable **`↗ Jump`** pills with back-navigation history, warns on **broken references** and **orphan nodes**, and includes an interactive **Playtest** modal to step through dialogue choices.

---

## 4. Table View (AG Grid) & Elasticsearch `_source` Auto-Unwrap

Switch to **Table** in the document header to edit structured JSON as a spreadsheet:

- **Auto-Adapts 3 Structures**: Automatically unwraps **Elasticsearch `hits.hits[*]._source`** (keeping `_id / _score`), **object arrays**, and **homogeneous keyed dictionaries** (pinned editable `Key` first column), with a **Table source** switcher for nested tables.
- **Type-Preserving Edits & Nested Cell Modal**: Strictly preserves numeric/boolean/string types on write-back, and opens a mini JSON modal when clicking nested `{ N }` / `[ N ]` cells.
- **Row Tools & Column Stats**: Includes quick filter, Add Row, Duplicate Row, Delete Rows, Undo/Redo, **Column stats** (unique, sum, avg, min/max), and **Export CSV**.

---

## 5. Split Compare: Structured JSON Diff & Per-Field Merge

Right-click a `.json` tab and choose **Compare with Adjacent Tab** (or press <kbd>Ctrl+&#92;</kbd>). When both panes contain valid JSON, click **JSON Diff** in the compare header:

- **Ignores key ordering and whitespace**, highlighting exact **Added / Removed / Changed / Type-changed** paths.
- **Bidirectional Per-Field Merge**: Every diff entry offers **Use Left →** and **← Use Right** actions to adopt individual field changes cleanly while preserving indentation, line endings, and BigInt precision (commented JSONC and JSONL are safely protected).
- Filter by diff kind and copy any differing JSONPath in one click.

---

## 6. Advanced Enhancements: JSONL/JSONC, Full JSONPath, Virtual Tree & Multi-Target Codegen

- **Native `.jsonl` / `.ndjson` & `.jsonc`**: Opens newline-delimited JSON logs/ES `_bulk`/AI datasets and comment-bearing JSONC seamlessly across Source, Tree, and Table views with per-line JSONL error reporting.
- **Full JSONPath Engine & Result Extraction**: Supports **`$..field` recursive descent**, **array slices (`[0:10]`)**, **unions (`[0,2]`)**, and **filter predicates (`[?(@.status == 'FAILED' && @.cost >= 500)]`, regex `=~`)** in both Tree and Source views with 1-click Copy Result & Export Result CSV.
- **Virtualized Tree & Large-File Guard**: Trees exceeding 260 expanded rows switch automatically to a virtual viewport window for smooth 60fps scrolling; huge files disable eager full-doc bracket scans and offer Fast Mode.
- **Multi-Target Code & Schema Generation**: Generate **Java Entities**, **Draft-07 JSON Schema** (with 1-click Save & Bind), **Godot 4 GDScript `class_name`** (`from_dict`/`to_dict`), **TypeScript Interfaces**, and **MySQL / PostgreSQL `CREATE TABLE` DDL**.
- **Opt-In Remote `$schema` Local Cache**: Enable under **Preferences → Reading & Editing** to fetch `https://` remote schemas with a 7-day local cache (100% offline by default).
- **Off-Thread Worker Parsing, Array Reordering & Format Conversion**: Files over 400 KB parse asynchronously in a Web Worker without stalling the UI; Tree View supports undoable **Move Up / Move Down** reordering on array items; Source View **Smart Tools** adds **Format Selection**, a **JSON ↔ YAML / URL QueryString** converter modal, and **Export JSON** for JSONPath query results.
