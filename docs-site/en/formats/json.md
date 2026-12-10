# JSON Guide

<span class="format-pill is-json">.json</span>
<span class="format-pill is-txt">CodeMirror 6 · Tree · JSONPath</span>

Folio gives you dual **Source** and **Tree** views for JSON—making it effortless to debug API payloads, clean up config files, extract nested values with JSONPath, or convert structured data into CSV.

---

## 1. Source View (CodeMirror 6)

Switch to **Raw / Source** in the document header segmented control:

- **Pro code editing**: Syntax highlighting, line numbers, hierarchical code folding, and **rainbow bracket colorization** (6 nesting levels so deeply nested JSON stays immediately readable).
- **One-click toolbar transforms**:
  - **Format**: Beautify with standard 2-space indentation
  - **Minify**: Strip whitespace into compact single-line JSON
  - **Escape**: Escape JSON for embedding inside a string literal
  - **Unescape**: Restore an escaped JSON string into a readable object
  - **Validate**: Instantly verify syntax validity with clear error feedback
  - **Export CSV**: Convert the current JSON document directly to a standard CSV file

---

## 2. Tree View & JSONPath

Switch to **Tree** view to inspect JSON as a collapsible interactive structure:

- **Expand all / Collapse all**: Scan huge payloads at a glance or fold them down in one click.
- **Hover quick copy**: Hover any node to copy its **full JSONPath** or **raw value**.
- **Dual-mode top filter bar**:
  1. **Keyword filtering**: Type any key or value snippet (like `error` or `admin`) to filter and highlight matching nodes live.
  2. **Live JSONPath queries**: Start your input with **`$`** (such as `$.items[*].title`) to reveal the **JSONPath result bar** right above the tree, displaying the match count, extracted output, and a 1-click **Copy Result** button.

### JSONPath Playground

Type an expression or click any preset below to test Folio's built-in JSONPath evaluator live:

<JsonPathPlayground />

### JSONPath Syntax Reference

Folio's lightweight evaluator natively supports the five core path tokens (`$`, `.key`, `[0]`, `[*]`, and `["key"]`):

| Syntax | Meaning | Example |
| --- | --- | --- |
| `$` | Root document node | `$` |
| `.key` | Access an object property (supports Unicode & hyphens) | `$.app.version` |
| `[0]` | Access an array item by zero-based index | `$.items[0]` |
| `[*]` | Wildcard across all array items or all object property values | `$.items[*].title`, `$.formats[*].ext` |
| `["key"]` / `['key']` | Access keys containing spaces or special characters | `$["special-key"]` |

---

## 3. Export JSON to CSV

Click **Export CSV** from either **Source** or **Tree** view:

- **Object arrays** (e.g., `[{ id: 1, name: "A" }, { id: 2, name: "B" }]`): Automatically merges all keys discovered across objects into CSV header columns.
- **Wrapper objects** (e.g., `{ code: 0, data: [{ ... }, { ... }] }`): Automatically detects and exports the primary nested array of objects as table rows.
- **Nested object or array cells**: Serialized into compact JSON strings so no nested data is ever dropped.
- **Single objects or primitive arrays**: Automatically shaped into clean single-row or multi-row tables and saved via the native `.csv` save dialog.
