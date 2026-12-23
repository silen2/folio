# Changelog

This page records all notable new features, experience improvements, and bug fixes for every **Folio** release. Official release notes on GitHub Releases stay synchronized with each version automatically.

## v0.14.6 (2026-12-23)

### 🐛 Bug Fixes
- **Critical Markdown Multiline Ref-Def Fence Parity Fix (P0)**:
  - Fixed `parseReferenceLinkDefAt` accepting CommonMark/GFM block interrupters (```` ``` ````, `~~~`, `---`, `===`, `$$`, `<div>`, `<!--`, etc.) as multiline reference-link destinations, which previously swallowed opening fences and inverted fence/math parity across the entire document.
- **Markdown Tables, Pangu, Footnotes, Preview Search & WikiLink Autocomplete Hardening**:
  - Unified `inGfmTable` and `indentState` resets across all 5 line scanners (ref-def collection, outline extraction, fence probe, preview chunking, and TOC update) so 4-space indented code immediately after a GFM table is never misclassified; added support for valid 1-column GFM tables without pipes in the header (`Header\n| --- |\n| val |`).
  - Replaced Pangu's multiline link scanner with a CommonMark §6.3 destination/title state machine handling quoted titles containing `(`/`)`, `<`-prefixed continuations, block-interrupted `](`, and multiline comments/math opened on link closing lines.
  - Hardened footnote reference extraction (inner links after unbalanced outer `(`, unmatched `](` without `[`, bare GFM autolinks, and `[` inside footnote IDs), footnote boundaries (Setext `===`, GFM tables, and blockquote-nested lazy continuation), and task continuation lines (`===` vs non-interrupting `2. cont`).
  - Aligned chunked preview search counts with DOM `<mark>` elements across fenced/math blocks inside footnotes, stripped 4-space continuation indents in multiline footnotes, reset unclosed inline `<!--` across blocks, honored `indentState` for ref defs, and stripped angle-bracket link destinations & raw HTML tag markup; disambiguated duplicate headings and unsafe `<>$|` characters in `[[#` autocomplete, and fixed offscreen heading jumps for inline-code HTML entities (`` ## `a &amp; b` ``).
- **JSON / JSONL / Schema / YAML / TOML / KV / Godot / Selection Regex Fixes**:
  - Fixed UTF-8 BOM / Unicode whitespace in JSONL shifting record spans by -1, unclosed single-line string autocomplete swallowing `,`/`}`/`]`, and `prefixItems` completions counting malformed preceding JSONL lines.
  - Fixed cross-line `atTokenStart`/`afterFlowOrQuoted` state loss in YAML multiline flow inline-comment stripping, YAML 1.2 double-quoted `\` EOL escaped line breaks inside flow collections, and block-context multiline double-/single-quoted scalars.
  - Fixed editing multiline TOML triple-quoted strings (`"""`/`'''`) dropping delimiters and inline comments, multiline TOML inline-table `#` comments after commas failing validation, multiline TOML arrays/inline tables with `#` comments turning into strings on save, KV `key : value` whitespace before `:` and URL `=` mis-splitting, false `"changed"` KV diffs from inconsistent `\\` decoding alongside `\uXXXX`, and Godot localization CSV saves stripping leading UTF-8 BOMs.
  - Fixed selection-scoped regex right-context detection inside lookbehinds (`(?<=foo$)`, `(?<=foo(?=bar))`, `(?<=foo\b)`), `regex + wholeWord` backtracking at `rangeTo`, rewinding `lastIndex` after rejected range-crossing matches so later in-range hits are never skipped, and leading-zero quantifiers (`\ba{00,3}`), backreferences, octal escapes, and non-hex `\x`/`\u`.
- **CSV / Excel, TabBar, Popover Coordination & Rust Encoding Detection Fixes**:
  - Kept `useCsvTableAsync` mounted with its resolved `CsvTable` when renaming the active sheet of a `>= 200 KB` `.xlsx` workbook so `CsvEditor` never unmounts and wipes `pendingRenamedSheetRef`, column widths, filters, sort, or undo history; guarded Formula Bar, multi-line cell editor, and row actions against hidden columns and filtered-out rows.
  - Suppressed cross-pin reorder drop indicators across all tab strips and fell back cleanly to detach when dragging out of a mixed `[pinned, unpinned]` split capsule; completed bidirectional `folio:dismiss-popovers` coordination across App menus, Sidebar file-type filters, and PlainText toolbar dropdowns.
  - Fixed Rust `decode_text_bytes` triggering `err_sample` when the first invalid UTF-8 byte straddles the last 1–3 bytes of a non-final 64 KB window, scanning forward near `search_lo` to retain multi-KB pre-error context, and syncing strictly on bytes `< 0x30` so 2/4-byte GB18030/Shift-JIS/EUC-KR characters are never split mid-sequence.

### 🎨 Experience & Visual Polish
- **Narrow Desktop Topbar Protection & Deep Dark Contrast Compliance**:
  - Tightened narrow-viewport sidebar clamping to `Math.max(200, viewportWidth - 520)` and added `<= 860px` / `<= 800px` compact topbar rules so frameless window controls remain unclipped at `720px` even with the sidebar open in multi-locale Compare Mode or with update/feedback pills visible.
  - Replaced hardcoded `#fff`/`#ffffff` with `var(--text-inverse)` across `.btn-danger`, `.tab-drag-ghost-badge.is-detach`, `.text-menu-count`, and `.json-inline-btn.is-confirm`, restoring WCAG AA/AAA contrast in Deep Dark theme.

## v0.14.5 (2026-12-23)

### 🐛 Bug Fixes
- **Critical Status Bar Popover Clipping & `.xlsx` Concurrent Save Fixes (P0)**:
  - Restored `.canvas-footer { overflow: visible }` so upward-anchored Encoding and Zoom popovers are never clipped off-screen, with container-aware left-alignment on narrow canvases.
  - Fixed concurrent `.xlsx` saves resetting the active sheet to Sheet 1 or dropping edits when sheets are added, duplicated, or renamed mid-save, and stripped stale formula metadata once values are persisted statically.
- **Markdown Chunking, Footnotes, Pangu, Tables, Preview Search & Export Hardening**:
  - Fixed unclosed container fences/math and Type-6/7 HTML blocks emitting bogus closers, 4-space indented math/HTML/comments splitting footnotes, blockquote bare `>` / list continuations / tab-straddled indents / non-paragraph block endings / post-blockquote top-level footnotes, and single-pass inline scanning for apostrophe URLs (`Newton's_law`), non-link `](`, URI autolinks, angle-bracket titles, and $O(N)$ unclosed `](` handling.
  - Preserved document-order first-definition-wins precedence for footnote-nested ref defs and skipped ref def URLs during transitive footnote scans; awaited image & Mermaid rendering on non-chunked exports without stalling 4s on empty Mermaid blocks; made standalone HTML heading `id` injection quote-aware (`title="the id value"`, `data-id=""`); and hardened `normalizeChunkTextForPreviewSearch` against dead container terminators, 4-space indented code, and comment/backtick precedence inversions.
  - Hardened Pangu multiline `<...>` URLs, consecutive multiline links on closing lines, inline math/comment `](`, and $O(N)$ balanced-paren lookahead; cleared stale `inGfmTable` across fences/math/comments/HTML, added `<4` indent & block-starter guards, fixed even-backslash `\\|` cells and triple-backtick code-span rows, guarded line-0 and post-table `Enter` list continuations, supported UTF-8 BOM frontmatter, `|`-containing headings in `[[#` autocomplete, and pane-scoped `folio:scroll-md-heading` in Split Compare.
- **JSON / JSONL / Schema / YAML / TOML / XML / KV / Godot / Selection Regex Fixes**:
  - Made strict JSONL source indexing reject unclosed `{`/`[`, trailing commas, comments, and invalid string escapes with strictly $O(N)$ per-line rollback, and added memoized `$[recordIdx]` JSONL breadcrumbs returning `$` on blank/EOF lines.
  - Fixed YAML root-level `&anchor` blocks, `- &empty` swallowing sibling items, multiline flow quoted `#`, and $O(L)$ incremental flow scanning; fixed TOML dotted-key sealing across implicit tables, XML `xml:space="preserve"` comments & malformed DOCTYPE rejection, KV `preserveUnicodeEscapes` + `encodeUnicode` double-escaping and `C:\` / comment / blank continuation boundaries.
  - Fixed Godot mixed-case locale lookup (`zh_CN`), `+`-prefixed BigInt coercion (rejecting invalid `+-`), `disallowJsonl` in single-JSON modals, `csvAsync.ts` stale-worker detachment & survivor timer resets on timeout recovery, and selection regex right-context assertions (`[\w$]+`, `foo(x|\b)`, nullable `\b`/`\B`, `\cm`, `\\r\n`).
- **CSV / Excel Workbench, TabBar & Rust Backend Fixes**:
  - Fixed an uncaught AG Grid crash (`api.getColumnState()` on a pre-destroyed instance) when exiting Split Compare back to `CsvEditor`, guarding all `gridRef`/`csvGridRef` API calls with `isDestroyed?.()`.
  - Fixed `CsvCleaningModal` Merge-Columns `targetCol` remapping, Formula Bar multiline paste expansion, formula-only `.xlsx` columns without `<v>`, sheet add/duplicate/delete find reset, `.tsv` ↔ `.csv` rename delimiter sync, `ConfirmDialog` busy re-entrancy lock, `TabBar` swapped `[pinned, unpinned]` capsule reorder guards, `handleJsonAction` live content lookup, XML template sniffing, and changelog sub-bullet continuation parsing.
  - Fixed Rust `LineMatcher` equal-length Unicode case-expansion cancellation (`İ`/`ẞ`), added two-window sampling in `decode_text_bytes` (preserving both >64 KB lossy European/Cyrillic UTF-8 and valid GB18030/EUC-KR/Shift-JIS files with 2-byte UTF-8-compatible headers), and blocked trailing `/` or `/.` syntax when deleting regular files.

### 🎨 Experience & Visual Polish
- **Responsive Toolbars, Narrow Topbar & Popover Layering**:
  - Enabled wrapping on `.csv-filter-bar > .tool-group` so CSV and JSON Tree toolbar buttons never clip off-screen; compacted `@media (max-width: 960px / 800px)` topbar `.tool-btn` spacing and clamped sidebar width to viewport width so frameless window controls remain fully accessible down to `720px` (even in Compare Mode).
  - Raised `.canvas-topbar` z-index and coordinated `folio:dismiss-popovers` across JSON, Status Bar, and Document Menu popovers with container-aware alignment and vertical scroll bounds.
  - Added a one-click **Clear Filter** button in the CSV summary bar covering column, GroupBy, quick, and L10n QA filters while clearing stale Formula Bar values for hidden rows; updated vertical Column Manager reorder labels to **Move up / Move down**, dismissed floating menus on Command Palette execution, and kept Frontmatter tags, code copy buttons, and sidebar search labels single-line.

## v0.14.4 (2026-12-22)

### 🐛 Bug Fixes
- **Critical Tab Switching & `.xlsx` Save Integrity Fixes (P0)**:
  - Fixed top tab clicks failing to switch documents in real Chromium / WebView2: `TabBar` now defers `setPointerCapture` until drag movement exceeds the threshold instead of capturing on `pointerdown` and retargeting clicks away from `<button role="tab">`.
  - Fixed silent data loss when saving an `.xlsx` workbook whose active sheet name is normalized by `sanitizeSheetName` (e.g., `"Sales "` -> `"Sales"`): `activeSheet` and workbook sheet names now remap by index so subsequent edits stay tracked cleanly.
- **Markdown Chunking, Footnotes, Tables, Export & Preview Search Hardening**:
  - Fixed cross-chunk footnote detection before `:` (`See note[^1]: ...`) and after escaped backslashes (`\\[^1]`), footnote interruption on `<!--` / HTML blocks / `$$`, `inGfmTable` reset on block interrupters, `formatAllMarkdownTables` preserving trailing footnotes, nested blockquote/list footnotes, and masking inline comments/math from creating phantom footnotes.
  - Fixed cross-chunk duplicate `fnref` DOM IDs, multi-ref `↩²` and transitive footnote back-links, offscreen back-jumps for `-<digits>` (`[^note-1]`) and CJK/percent-encoded IDs, WikiLinks/GitHub Alerts/task source lines inside `<UnifiedFootnotesSection>`, and chunked preview search indexing/jumping inside `<UnifiedFootnotesSection>` while stripping multiline comments, ref defs, and footnote continuations.
  - Fixed large-Markdown export/print serializing raw `"正在渲染图表…"` Mermaid loading placeholders, `forceRenderAll` timeout leaks, `#footnote-label` styled as a full H2 in standalone HTML & rich-text presets, backslash corruption & unbalanced-paren acceptance in normalized ref defs, 2–3 space footnote math detection, empty ordered list splits, `SplitCompareView` `[[#Heading]]` jumps, non-chunked footnote-heading slug mismatches, virtualized outline scroll clamping on shrink, and unclosed trailing fences preserving earlier ref links/footnotes.
- **YAML / TOML / XML / KV / Godot / JSON Worker / Schema / Excel / Selection Regex Fixes**:
  - Fixed YAML anchors (`&name`) corrupting subsequent flow collections & quoted strings, `countFlowBalance` misreading URL colons as quote starts, quoted literal `"<<": ...` keys treated as merge keys, and `"... foo"` round-tripping as empty.
  - Fixed TOML dotted-key duplicate & scalar/table prefix collision checks and 8-digit `\UXXXXXXXX` quoted keys; fixed XML `xml:space="default"` inside `xml:space="preserve"` and rejected malformed `<!foo>` declarations and `--` inside DOCTYPE comments.
  - Fixed KV double-quoted Windows paths containing `\f` (`C:\Users\qa\file.txt`) and mixed `\n`/`\\new`/`\\u0041` escapes, trailing `\` in `.env`/`.ini` deleting the next key, literal `export = true` keys, clearing unquoted values with inline comments, TOML multiline arrays with triple-quoted `]`, and single-quoted literal `\uXXXX` decoding.
  - Fixed Godot `isJumpIdArray` hiding nested dialogue nodes, detached terminated JSON Worker listeners so late errors cannot kill restarted workers, full-content CSV fingerprinting in `JsonTreeView`, leading `+` unsafe-integer coercion, JSONC trailing-comma column drift, and JSONL Schema error line indexing across invalid lines.
  - Fixed `translateExcelSharedFormula` for CJK/ASCII 3D sheet refs & Unicode defined names, `encodeOoxmlXstring` adjacent `_x000D_x000A_` round-trips, in-selection regex right-context assertions (`$`, `\b`, lookahead), `EntryModal` explicit template format escaping & dotted names (`Release 0.14`), and `.env.<custom>` consistency with `joinEntryPath`.
- **Rust Backend Decoding, Cold-Start Single-Instance, Save Serialization & CI Fixes**:
  - Anchored `decode_text_bytes` 64 KB sampling at the first non-ASCII byte so >64 KB ASCII-prefixed Shift-JIS, EUC-KR, and lossy UTF-8 files no longer misclassify as GB18030; fixed `LineMatcher` snippet offsets across case-expanding Unicode (`İ`/`ẞ`).
  - Unified Rust `PendingOpenTargets` under a single mutex to eliminate cold-start TOCTOU races, merged concurrent `getStartupTargets` + `drainPendingOpenTargets` results, serialized `safetyConfirm` inside `inFlightSavesRef`, targeted `handleJsonAction` to the originating tab, reset Find index on `.xlsx` sheet switches, and tightened `release.yml` changelog regex & env-var reading.

### 🎨 Experience & Visual Polish
- **Z-Index Layering, CodeMirror Shortcuts & Narrow-Viewport Layout**: Lowered `.json-code-toolbar` (`z-index: 10`) with responsive wrapping so it never occludes `Ctrl+F` Find bar or the Topbar Document Menu; intercepted `Ctrl+/`, `Ctrl+P`, and `Ctrl+Shift+P` in capture phase so CodeMirror never silently comments out lines when opening Shortcuts.
- **Status Bar, Topbar, Sandbox Banner & GroupBy Chart Polish**: Fixed narrow-viewport status bar multi-line wrapping/clipping, crushed topbar filename, un-ellipsized sandbox banner copy, and tab label descender clipping; added a non-positive exclusion notice in GroupBy Pie charts and normalized Bar chart percentages cleanly when negative values collapse into "Other".

## v0.14.3 (2026-12-22)

### 🐛 Bug Fixes
- **Massive Markdown Chunked Preview Export, Footnotes & Edge-Case Fixes**:
  - Fixed HTML export, rich-text copy, and PDF printing on massive Markdown documents (`>= 80 KB` or `>= 1,200 lines`) truncating offscreen chunks and emitting empty placeholders — all chunks now mount cleanly before export/print and `.md-chunk-placeholder` elements are stripped.
  - Fixed `collectDefinedMarkdownRefLabels` fast-path missing valid spaceless CommonMark reference definitions (e.g. `[id]:https://...`) and CRLF endings, preventing cascading heading/WikiLink/Pangu breakage.
  - Added full cross-chunk GFM footnote parsing, unified numbering, bottom `<section class="footnotes">` rendering, and back-reference jumping; fixed container-prefixed reference definitions leaking into chunks, unclosed trailing fences swallowing ref defs, fence state transitions after HTML/comment/math blocks, backticks inside HTML comments breaking math detection, double blank lines splitting list continuations, auto-numbered `1.` list resets, CRLF preview search, chunk height cache invalidation, `SplitCompareView` swap state leakage, chunked task checkbox fallback, standard split sync-scroll `ResizeObserver` target, and offscreen WikiLink heading jumps.
- **YAML / TOML / XML / KV / JSON / Godot Parser & Runtime Fixes**:
  - Fixed YAML multiline flow strings containing `#` after `,`/`:`, added root/sequence multiline flow collections, sequence anchors (`&a`), flow object aliases (`*ref`), and strict rejection of malformed `{1, 2}` / `[1]+[2]`.
  - Fixed TOML 1.0 repeated sub-tables under `[[array]]` (`[array.sub]`), triple-quoted strings inside arrays/inline tables, and `#` comments in multiline arrays; fixed XML formatting/minifying with inter-tag spaces and comments, apostrophes inside `<!DOCTYPE>` comments, Unicode XML tag/attribute names, and `<root/ >` rejection.
  - Fixed KV double-quoted `\n`/`\t`/`\r` escape corruption on unchanged Enter, single-line TOML `"""..."""`, and Java `.properties` escaped separators (`http\://`); aligned `diagnoseJsonSyntax` with `detectJsonDialect` (`.jsonc` and primitive JSONL); isolated JSON Worker timeout restarts so concurrent/newly opened tabs replay cleanly.
  - Fixed Godot BBCode parsing inside bracketed prompts (`[Press [b]E[/b] to open]`), multi-CSV localization write-back cache staleness & write serialization, JSONPath `$..[?(@.msg =~ /\[/)]` recursive regex filters, and Godot dictionary-style choices & numeric `next_ids`.
- **CSV / Excel, Local History, Image Compression & App Shell Fixes**:
  - Fixed lossy `.xlsx` save confirmation breaking pending Close/Switch Workspace/Install Update flows, concurrent sheet edits being rolled back during async `.xlsx` saves, stale byte sizes & lossy warnings after save, CSV column reordering bypassing `.xlsx` formula invalidation, and filtered 2D paste missing `rawHeaders` expansion.
  - Hardened `translateExcelSharedFormula` against structured refs (`[@Q1]`) and sheet names (`S1!A1`), added whole-column/row range translation (`A:A`, `1:1`) and 1,048,576 max-row bounds; fixed GroupBy `Infinity` overflow, small-decimal bar collapse, asymmetric diverging bar clamping, mixed-sign Pie chart positive retention, SVG XML control-char escaping, and disabled empty-result export actions.
  - Updated `imageCompress.ts` to detect and preserve animated APNG (`acTL`) and animated WebP (`VP8X`/`ANIM`) as well as ultra-tall screenshots (`> 16,383 px`); upgraded `localHistory.ts` global cap pruning and path migration/deletion to use a `by_created` IndexedDB cursor instead of `store.getAll()`.
  - Fixed swapped pinned+unpinned Split Compare capsule boundary drops accidentally detaching compare mode, and unified tab context-menu Split Compare availability with `Ctrl+\` and drag-to-compare.
- **Rust Backend Security, Performance & Cold-Start Single-Instance Fixes**:
  - Hardened Rust binary/text export paths (blocking trailing directory syntax, `..`, symlinks/NTFS junctions, directory overwrites, and enforcing the 100 MB text export cap); sped up `decode_text_bytes` with 64 KB prefix sampling, `HashSet` character lookup, and single full-buffer decoding; bounded minified single-line search snippets in Rust (`400` chars) and `SearchModal` preview (`600` chars).
  - Added a Rust pending open-target queue (`drain_pending_open_targets`) so cold-start multi-file single-instance launches never drop secondary files; fixed `rename_workspace_entry` nonexistent-source handling & transient retries, `resolve_cli_targets` leading-space / `--` / `-`-prefixed files, async `reveal_in_explorer` & Windows drive-root quoting, `watcher.rs` ignore-cache cap & directory-move invalidation, `desktop.ts` virtual-sandbox guards, and virtual FS parity.

### 🎨 Experience & Polish
- **Shortcut Recorder & Narrow Diff Header Polish**: Protected core editing keys (`Ctrl+C/V/X/A/Z/Y/D`, `Alt+Z`, `F2`, etc.), added IME & `Ctrl+Backspace` guards, and surfaced inline conflict alerts in `SettingsModal`; wrapped all 4 `SplitCompareView` diff headers in scrollable action strips with pinned Swap/Close icons.
- **4-Locale Localization, Template Escaping & Release CI Hardening**: Localized `ErrorBoundary`, underlying YAML/JSON/Excel parser errors, and built-in Markdown/CSV template bodies (plus `ko` column in L10n CSV) across all 4 locales; fixed `"Text"` label in `EntryModal`, added format-aware `{{title}}` escaping, 128 KB custom-template size/quota feedback, and `.env.<custom>` naming; synced the English homepage Bento card, fixed `changelog.ts` section classification & fenced headings, and added tag-vs-manifest version assertions in `release.yml`.

---

## v0.14.2 (2026-12-21)

### 🎨 Experience & Polish
- **Windowed Chunked Preview & Virtualized Outline for Massive Markdown Documents**:
  - Introduced a CommonMark-safe section chunker (`markdownChunks.ts`): Markdown documents exceeding `80 KB` or `1,200 lines` are automatically partitioned at safe top-level boundaries, mounting only the active viewport window (~5–8 chunks) with measured-height placeholders and upward `ResizeObserver` scroll compensation — turning multi-second freezes on 40,000+ line (2.3 MB / 1,679 code blocks) reports into instant responsive reading with full syntax highlighting preserved.
  - Chunks without paragraph-level math syntax automatically skip `remark-math` / `rehype-katex`; global heading slugs, cross-chunk reference links (`[text][ref]`), `#anchor` jumps, and full-document preview `Ctrl+F` search/jumping work seamlessly across unmounted chunks (including inside Split Compare).
  - The Outline drawer unmounts heading buttons while closed and switches to fixed-height virtual scrolling above `120` headings so 1,900+ heading outlines scroll smoothly at 60fps and jump straight to offscreen chunks.

### 🐛 Bug Fixes
- **Eliminated Large-Document DOM Query, Layout Thrashing & StatusBar Allocation Storms**:
  - Replaced the `O(H × DOM)` per-frame `container.querySelector` heading-tracking loop in `MarkdownEditor` with `O(log C + log H)` binary search in chunked mode and single-pass cached `Map` lookup in standard mode, and cached `[data-source-line]` split sync-scroll anchors.
  - Fixed the `activeMdTable` guard bug (`&&`) that triggered full-document table scans on every prose cursor move, skipped redundant `view.state.doc.toString()` materialization during local CodeMirror edits, and deferred `<CodeBlockCard>` plain-text extraction until clicking Copy.
  - Replaced unmemoized full-document regex scans in `StatusBar` with zero-allocation single-pass `useMemo` counters, and added fast-paths to `extractFrontmatter`, `preprocessWikiLinks`, and `collectDefinedMarkdownRefLabels`.

---

## v0.14.1 (2026-12-20)

### 🐛 Bug Fixes
- **KV Inline Editing & Parser Fixes**:
  - Fixed P0 blocker where row-level click navigation prevented double-clicking values in KV Config Inspector from entering inline edit mode (clicks on line numbers/keys jump to source; double-clicking values or clicking the edit button edits in place), and cleared stale editing/syntax state across file/mode/decode changes.
  - Hardened `parseKeyValueConfig` and `updateKvConfigEntryValue` for TOML `[[array.of.tables]]` and multiline values, quoted keys containing `=`, Windows backslash paths (no double-escaping), double-quoted `\uXXXX` re-encoding, and unquoted `#` auto-quoting; `computeKvConfigDiff` now honors the Unicode decode toggle.
- **YAML / TOML / XML Validation, Formatting & Syntax Highlighting**:
  - Switched YAML validation/conversion to lossless JSON serialization (preventing >15-digit BigInt sentinel leaks), rejecting tab indentation, unclosed quotes, unbalanced flow brackets, and validating all documents in multi-doc YAML.
  - Rebuilt XML formatting/minification on a lightweight tree to preserve `xml:space="preserve"`, mixed content, inline inter-tag spaces, leaf whitespace, and CDATA; tightened validation for unquoted/duplicate attributes, `--` inside comments, and top-level CDATA.
  - Enhanced TOML validation for escaped `\"` and 4/5-quote multiline endings, normalized key/table duplicate detection across sections, and recursive inline-table duplicate checks; improved YAML/TOML/XML CodeMirror 6 stream tokenizers.
- **Split Compare Diff Layout & Merge Edge Cases**:
  - Added `<colgroup>` to `.text-diff-table` to stop leading hunk action bars from widening line-number gutters to 25%, and made narrow compare header actions horizontally scrollable while keeping Swap/Exit pinned.
  - Tightened Config Diff detection (excluding `.xml`/`.log`/`.sql`/`.yaml`), added trailing-comma JSONC support + explicit warning for out-of-order array additions in JSON structural merge, and preserved source CRLF & trailing blank lines in Text Diff merge.
- **CSV GroupBy SVG Charts, Excel Shared Formulas & Cross-Sheet Diff**:
  - Supported signed/negative numeric sums with a diverging zero axis in Bar charts, filtered non-positive slices with a clear notice in Pie charts, introduced CJK visual-width label truncation + adaptive donut center sizing, and added hover/title parity to single-slice rings.
  - Added OOXML shared formula expansion (`<f t="shared" si="..."/>` with `$` anchor handling), reconciled/invalidated stale formula coordinates on edits & structural table mutations, preserved formulas on sheet duplication, and synced watcher reloads + lossy warning state.
  - Forced comma parsing in `XlsxSheetDiffModal` (fixing semicolon-bearing cells), reconciled active sheet selections on sheet rename/delete, added a >500-row truncation banner, and closed the modal on file/sheet switches.
- **App Shell, Async Image Paste, Templates & Modal Focus**:
  - Guarded Markdown async image compression/paste/drop against tab/workspace switches to prevent cross-tab insertion and orphan image writes.
  - Fixed `EntryModal` resetting selection after saving custom templates, missing `suggestedExt` inheritance, dotted filenames like `app.prod` failing template suffix completion, and `Escape` closing the whole modal from template naming; rescanned cleanly if initial template write fails.
  - Captured pre-modal focus synchronously in `<Modal>` for reliable focus restoration with `autoFocus` inputs, disabled Tab focus trap while recording shortcuts, enabled dialog-level `↑↓` navigation in Command Palette / Quick Open, aligned Command Palette Compare with `Ctrl+\`, synced word-wrap/whitespace toggles, disabled Outline in source mode, opened Settings on Check Updates, added `event.code === "Comma"` for `Ctrl+,`, and cleared overlays on workspace teardown.
- **Rust Backend & Localized Changelog Icons**:
  - Migrated remaining blocking Tauri commands (`save_workspace_image`, `copy_image_to_workspace_assets`, `create_workspace_entry`, `rename_workspace_entry`, `resolve_drop_target`) to `spawn_blocking`, switched pasted image writes to atomic writes, stripped `\\?\` verbatim prefixes on `DropTarget.workspace`, updated extension error messages, trimmed trailing spaces in virtual workspace DOS name checks, and added JA/KO heading detection in `changelog.ts`.

### 🎨 Experience & Polish
- **4-Locale Online Manual & Architecture Sync**: Updated all Chinese, English, Japanese, and Korean format/user guides plus `docs/architecture.md` to match all 21 formats and `v0.14.x` capabilities.

---

## v0.14.0 (2026-12-20)

### ✨ New Features
- **Unified Command Palette (`Ctrl+Shift+P`)**:
  - Fuzzy subsequence, English alias, and Chinese Pinyin search across workspace, view, Markdown, JSON, Table, Plain Text, Theme/Language, and App commands with recent-command prioritization—accessible from `Ctrl+Shift+P`, the Main Menu, and documented in Shortcuts.
- **Native `.yaml` / `.yml` / `.toml` / `.xml` Support**:
  - Expanded Rust allowlist, OS file picker, and expandable Sidebar filter to **21 extensions** with zero-dependency CodeMirror 6 syntax highlighting for YAML, TOML, and XML.
  - Added contextual format actions in the Plain Text toolbar: YAML validation & copy as formatted JSON, TOML syntax validation & KV Inspector support, and XML tag-structure validation, pretty-printing, and minification.
- **KV Config Inspector Inline Editing & Structured Config Diff**:
  - Double-click any value or click the edit button in `.properties` / `.ini` / `.env` / `.conf` / `.toml` KV Inspector to edit in place while preserving comments, blank lines, quotes, line endings, and Java `\uXXXX` escapes.
  - Added a **Config Diff** mode inside `SplitCompareView` comparing two config files structurally by `[section]` and key with diff-only filtering and `\uXXXX` decode toggle.
- **Lightweight One-Click Diff Merge (Text Diff & JSON Structural Diff)**:
  - Added per-hunk **Use Left →** and **← Use Right** merge actions in Text Diff (preserving target CRLF/LF) and per-field merge actions in JSON Structural Diff (preserving indentation and BigInt precision).
- **CSV GroupBy Pure SVG Charts + Excel Formula Inspection & Cross-Sheet Diff**:
  - Upgraded the CSV Group By modal with **Table / Bar Chart / Pie Chart** pure-SVG views, hover tooltips, click-to-filter integration, and one-click **Export SVG**.
  - Extracted raw `<f>` formulas when parsing `.xlsx` workbooks, displaying a read-only clickable `fx =...` formula pill in the CSV formula bar; added a **Sheet Diff** modal on the bottom `.xlsx` sheet bar to compare any two worksheets inside a workbook.
- **Markdown Paste Image WebP Auto-Compression & Document Templates**:
  - Added an opt-in **Auto-compress pasted images to WebP** toggle in **Preferences → Reading & Editing** that downscales overly wide screenshots and converts them to lightweight WebP on paste via Canvas (preserving GIF/SVG).
  - Upgraded the New File modal with built-in templates (Tech Design Doc, Meeting Notes, Weekly Report, App Config, Task List, Localization Table, YAML/TOML/`.env`/XML with `{{title}}`/`{{date}}` variables) plus one-click **Save Current Doc as Template** and custom template deletion.

### 🐛 Bug Fixes
- **CSS Cascade, Scrolling & Layout**: Fixed stylesheet import order (`overlays.css`) and compound selectors for wide dialogs and JSON toolbars, restored `.properties` KV scrolling, moved the Zen exit pill to bottom-right, prevented narrow CSV filter wrapping, added dynamic height + empty-state reset to the Sidebar filter popover, and polished dark-theme contrast.
- **Drag, Compare & Shortcuts**: Hardened pointer-capture tab dragging (`pointerId`, right-click guard, horizontal scroll clipping), synced pinned/swapped compare states and `Ctrl+\` background pairs, and expanded reserved shortcuts & IME guards.
- **Parser, Data Safety & Rust Backend**: Added a global React `ErrorBoundary`, depth caps & iterative walkers across JSON/YAML/Schema/codegen modules, 128 MB `.xlsx` unzip cap, formula/rich-style `.xlsx` save confirmation, JSONC comment-strip confirmation, CSV raw-header & JSON CRLF preservation, atomic local-history transactions, GB18030 vs UTF-8 fix, async `spawn_blocking` Tauri file commands, and Windows retry + attribute-preserving atomic file writes.

---

## v0.13.16 (2026-12-18)

### 🎨 Experience & Polish
- **Expandable Sub-Extension File Filter in Sidebar (Tri-State Checkboxes & Select All)**:
  - Upgraded the left sidebar file-type filter into an expandable 4-category / 17-extension tree filter: collapses cleanly to **Markdown**, **JSON**, **Text & Logs**, and **Tables & Excel** by default, and expands on click into a compact 2-column sub-extension grid so you can toggle individual extensions (e.g. hide `.log` while keeping `.txt`/`.properties`, or view only `.xlsx` without `.csv`).
  - Added tri-state (`checked` / `indeterminate` / `unchecked`) parent checkboxes with per-category selected counters (`7/8`), a total counter (`17/17 selected`), and a one-click **Select All** reset button whenever any filter is active.
  - Added a cross-layer contract test verifying 100% parity between `ALL_FILE_SUB_EXTENSIONS` and Rust's `workspace.rs::supported()`, with full 4-locale translations.

---

## v0.13.15 (2026-12-18)

### 🎨 Experience & Polish
- **Drag-to-Unsplit for 2-Tab Pairs, Clickable Split Badge & `Ctrl+\` Shortcut**:
  - **Drag out to unsplit with any tab count**: Dragging either tab in a merged split capsule past the capsule's left/right empty space or downward out of the tab bar now highlights the capsule in dashed detach mode and displays the `"Unsplit Tab"` badge—releasing cleanly exits Split Compare even when only 2 tabs are open.
  - **Clickable split-group badge**: Upgraded the split icon on the left of the merged tab capsule into a button that morphs into an unlink icon on hover for one-click unsplitting.
  - **New `Ctrl+\` shortcut**: Instantly toggles Split View Compare on or off for the active tab (reserved in shortcut settings and added to both the in-app Shortcuts modal and the 4-locale Shortcut Explorer).

---

## v0.13.14 (2026-12-18)

### 🎨 Experience & Polish
- **Pointer-Based Tab Reordering & Drag-to-Merge Split Compare**:
  - Replaced HTML5 drag-and-drop in `TabBar.tsx` with smooth Pointer Events featuring a floating drag ghost pill, edge insertion indicators, horizontal auto-scroll on overflow, and `Esc` cancel—fully compatible with Tauri v2's native OS file drop on Windows.
  - **Drag-to-Merge Split Compare**: Drag any tab onto the center of another tab (displaying the `"Merge to Compare"` badge) or drag an inactive tab down into the editor viewport to automatically pair them side-by-side in Split Compare (even across pinned/unpinned boundaries); drag one half onto the other to swap panes, or drag it out to detach cleanly.

### 🐛 Bug Fixes
- **Fixed Top Tabs Not Draggable on Windows Desktop**:
  - Eliminated reliance on HTML5 `draggable` in `TabBar.tsx`, fixing Tauri v2 WebView2's native `IDropTarget` (`dragDropEnabled: true`) blocking all in-page tab dragging on Windows; added `arrangeTabsForCompare`, explicit `"before"`/`"after"` placement in `reorderTabs`, and 4-locale translations.

---

## v0.13.13 (2026-12-18)

### 🐛 Bug Fixes
- **Fixed Missing Scrollbar & Non-Working Mouse Wheel in JSON Source View**:
  - Added the `json-cm-editor` wrapper class to `<CodeMirror>` in `JsonEditor.tsx` and constrained `.json-stage` (`display: flex; flex-direction: column;`) and its `.cm-theme-*` child (`height: 100%; min-height: 0; overflow: hidden;`) in `editor-json.css` so `.cm-scroller` stays bound to the viewport height instead of expanding to full document height—restoring both vertical/horizontal scrollbars and mouse wheel scrolling; also added `flex-shrink: 0` to JSON toolbars, breadcrumbs, diagnostic bars, and `.csv-filter-bar`.
  - Added a cross-layer contract test in `contracts.test.ts` verifying every `<CodeMirror>` mount binds a CSS sizing class with `height: 100%` and `min-height: 0`.

---

## v0.13.12 (2026-12-15)

### 🎨 Experience & Polish
- **Modal Accessibility, Shortcut Conflict Guards & Offline History Hardening**:
  - Added topmost-modal `Tab`/`Shift+Tab` keyboard focus trapping and unmount focus restoration to `Modal`; prevented `SettingsModal` from recording reserved system shortcuts (`Ctrl+S`, `Ctrl+P`, etc.) or duplicating sibling search bindings.
  - Added IndexedDB connection-failure recovery and a 25-file LRU cap on the in-memory fallback in `localHistory`; aligned Web sandbox/demo entry validation with Rust naming rules; removed stale duplicate `.statusbar-button.is-zoom` rules in `workspace.css`.
  - Rewrote `docs/architecture.md` with complete architecture diagrams, IPC inventory, and format engine boundaries, and synchronized outdated version links, encoding counts (7), shortcut counts (43), and UI language counts (4) across all 4-locale READMEs and docs.

### 🐛 Bug Fixes
- **Data Safety, Rust Encoding & Multi-Window Workspace Watcher**:
  - Blocked silent `Auto-Save` from overwriting external edits or resurrecting externally deleted files after dismissing `ExternalChangeBanner` with "Keep Content", requiring an explicit manual save.
  - Included `UTF-8` in Rust `decode_text_bytes` candidate scoring so UTF-8 files with isolated corrupt bytes are never misdecoded into permanent GB18030 mojibake; created Unix atomic temp files with `0o600` and preserved existing permissions across `rename` to protect `.env` secrets.
  - Handled OS watcher overflows (`need_rescan()` / `Err`) as full workspace rescan events and switched `workspace-changed` emission from global broadcast to per-window `emit_to` (paired with per-window frontend listeners) to eliminate `N×` multi-window storms; normalized `savingPathsRef` keys and skipped redundant rescans/image cache flushes for Folio's own saves.
- **App Shell, CRLF Regex Search & Path Sync**:
  - Automatically flushed active cell edits and switched CSV Table view to Text mode before `Ctrl+H` / Replace operations to protect column delimiters and quoting.
  - Added CRLF-normalized matching with `O(log K)` offset mapping across `search.ts` so regex patterns like `^\s*$` and `\s+$` never tear Windows `\r\n` pairs.
  - Synced and pruned `recentFiles` on rename/delete; enabled pasting and previewing local images in standalone `.md` files outside `workspaceRoot`; reset PlainText analyze mode and stale search flags when switching from Project Search; fixed `scrollToHeadingInArticle` slugging and `defaultPrevented` shortcut guards.
- **Markdown Core, Health Audit & Export**:
  - Disabled one-click orphan asset deletion in `MarkdownHealthModal` when sibling `.md` count exceeds 300 or any read fails, and counted standard `[label](./img.png)` links as active asset references to prevent accidental deletion.
  - Added GFM footnote definition (`[^1]:`) 4-column container support, fixed list/blockquote lazy-continuation Setext heading and indented-code edge cases, added multiline inline code span protection, and handled HTML block / GFM table / nested-fence interrupts; fixed Frontmatter indented `- bullet` in block scalars, task checkbox continuations, GFM table header backticks & pipe-less body rows, and multiline inline link destinations in `pangu.ts`.
  - Fixed `![[Note]]` rendering as broken `<img>`, `[[Doc|Alias\]]` trailing backslash escaping, `./`/`/` WikiLink paths, paired `$` and markdown symbol escaping in TOC labels, dark-theme `@media print` resets & empty `id=""` handling in `exportDoc.ts`, rich-text `.md-alert`/`.frontmatter-card` styles, and linear-time `namespaceSvgIds` in `MermaidBlock.tsx`.
- **JSON / Schema / YAML / JSONPath / Godot**:
  - Added a syntax-error offset scanner (`findFirstJsonErrorOffset`) for modern V8 errors without `position`, preserved 1:1 column alignment when stripping JSONC comments in diagnostics, and enabled clickable JSONL syntax diagnostics.
  - Added Draft-07 / 2020-12 boolean JSON Schema (`true`/`false`) support across validation, `$ref`, composites, and completions (with 4-locale messages), and upgraded `extractDeclaredSchemaRef` to a streaming comment-aware scanner.
  - Fixed `yamlToJson` tab indentation, multiline flow collections, anchors/aliases/merge keys (`&`/`*`/`<<:`), multiline plain scalars, and `queryStringToJson` URLs with `=` in the path; added `$..[...]` and `===`/`!==` to JSONPath; prevented Worker timeouts in `jsonAsync.ts`/`csvAsync.ts` from permanently disabling Workers; preserved BigInt sentinels & empty-table Undo in `JsonTableView`; added `replies` & inline `{ zh, en }` support plus LF preservation in Godot localization; guarded TS reserved built-in names in `generateTypeScriptFromJson`.
- **CSV / Excel (.xlsx) / Plain Text & Diff**:
  - Added ECMA-376 `ST_Xstring` (`_x000D_`/`_x005F_`) round-trip decoding/encoding, overridden built-in `numFmtId` detection, boolean `<v>true</v>` support, and code-point-safe emoji sheet title truncation in `excelWorkbook.ts`/`csv.ts`; preserved original EOL/trailing newline in CSV serialization and disabled AG Grid column drag-reorder to prevent desync; shared `stripGodotBbcodeToPlainText` preserving `[Shift]`/`[E]` and `[lb]`/`[rb]`.
  - Prioritized structured log levels over body keywords in `classifyLogLine`; added `.properties` backslash continuations, `.env` `export ` stripping, and colon/equals disambiguation; upgraded `textDiff.ts` to budgeted Myers `O((M+N)D)` diff; hoisted Rainbow CSV state into a CM6 `StateField` and wired `csvHasHeader`.

---

## v0.13.11 (2026-12-15)

### 🎨 Experience & Polish
- **Dark-Theme Print/PDF Legibility, Full Editor Popover Dismissal & Delete Re-entrancy Lock**:
  - Reset all `[data-theme="dark"]` / `[data-theme="paper"]` CSS custom properties, code blocks, and callouts inside `@media print` with `color-scheme: light !important`, fixing invisible light-gray headings, bold text, inline code, KaTeX math, table headers, and frontmatter values when printing or exporting PDF from Dark theme.
  - Wired all 4 editor-internal floating popovers (`PlainTextEditor` `.text-dropdown`, `CsvEditor` `.csv-context-menu`, `JsonEditor` `.json-tools-popover`, `MarkdownEditor` `.md-bubble-menu`) to `folio:dismiss-popovers` and capture-phase IME `Escape` guards so they never stay orphaned across `Ctrl+B`/`F11`/`Ctrl+F`; removed `LocalHistoryModal`'s redundant bubble-phase `Escape` listener.
  - Added a `busy` state and synchronous re-entrancy lock to the workspace delete `ConfirmDialog` to prevent double-click IPC errors, and stopped `StatusBar` from showing a false `"Valid JSON"` pill on invalid JSON files larger than 2 MB.

### 🐛 Bug Fixes
- **Performance (Eliminated Multi-Second $O(N^2)$ Main-Thread Freezes)**:
  - Replaced per-node `offsetToLineCol` scans in `indexJsonSourceLocations` (`jsonSchema.ts`) with $O(N)$ `buildLineStarts` + binary search (cutting 172–348 KB Schema validation/hover from **2–8s** to **<100 ms**), and bucketed `uniqueItems` validation by canonical hash keys to $O(N)$.
  - Replaced repeated `pass2.trimEnd().slice(-1)` scans in `repairDirtyJson` (`jsonTools.ts`) with $O(1)$ `lastNonWs` tracking and chunk joins (cutting 249–499 KB syntax diagnostics from **2–7.8s** to **<100 ms**).
  - Replaced `bucket.find` in `computeCsvTableDiff` (`csvWorkbench.ts`) with an $O(1)$-amortized per-key cursor map (cutting 20k duplicate-key row diff from **2.13s** to **<50 ms**).
  - Fixed hidden $O(n^2)$ blowup, false-skip after `<img bad`, and dropped blockquote/list-bq `<img>` tags in `markdownKnowledge.ts`'s multiline `<img>` lookahead by stopping on the first unquoted `>`.
- **Rust Security, Path Parity, Snippets & Quick Open**:
  - Added `reject_symlink_or_parent_traversal` and shared `has_trailing_dir_syntax` (`/` / `\` / `/.` / `\.`) enforcement across `create_workspace_entry_in_workspace`, `ensure_workspace_image_dir`, and `resolve_writable_workspace_file`; enforced strict RFC 4648 padding checks in `decode_base64` (rejecting `"AA=A"`, `"AA=!"`, `"AA==AAAA"`).
  - Unified `isUncPosixPrefix` across all 9 helpers in `paths.ts` for POSIX `///...` vs UNC `//...` and fixed `normalizePathKey` on `\\?\UNC\\...`; snapped `buildCenteredSnippet` boundaries off UTF-16 surrogate pairs; mapped `quickOpen.ts` Pinyin highlights back through `buildLowerMap` for `'İ'`; aligned virtual sandbox/demo file writes & creates with Rust trailing-separator/dot rejection.
- **Standalone Markdown Health Safety, Godot, YAML & GDScript**:
  - Fixed `MarkdownHealthModal` auditing standalone `.md` files outside `workspaceRoot` against the wrong `workspaceTree` by scanning `effectiveRoot` directly (preventing false broken links and false orphan-asset Trash deletion, with deletion safely disabled if scanning fails).
  - Fixed the `v0.13.10` Godot `containsNestedDialogueNodes` regression so jump/command nodes (`next` + `commands`) and prose nodes with `stages` attachments are never demoted to structural containers, and filtered out non-dialogue `characters[]` / `meta` objects from hijacking `startNodeId`.
  - Fixed `yamlToJson` handling of `--- # comment`, `%YAML 1.2`/`%TAG` directives, and `...` document termination; fixed `generateGdscriptFromJson` emitting invalid GDScript 4 `var _:` identifiers for punctuation/underscore keys.
- **Plain-Text Line-Level Bookmark Remapping & Markdown CommonMark**:
  - Added line-level LCS bookmark remapping (`remapBookmarkedLines`) in `PlainTextEditor` for line-count-changing external edits/Replace All (fixing shared-prefix deletions, multi-line regex deletions, and newline-inserting replacements with full Undo/Redo fidelity).
  - Fixed `v0.13.10` Markdown regressions: `- > text\n===` fake Setext headings and blockquote-nested list fences wiping `indentState.bqStates`; blocked non-interrupting `Para\n2. ```js` fences, lazy `> para\n<span>` Type-7 HTML blocks, and blank-line-closed empty list items (`-\n\n    code`); protected multiline inline HTML tags in Pangu & WikiLinks.
  - Fixed `toggleTaskListCheckbox` indented continuations, empty-line split tasks, and tab checkboxes (`- [\t] task`); unified left-to-right inline code/math precedence and multiline inline math; decoded CommonMark HTML character entities in headings (`&amp;`/`&lt;`/`&#35;`) with TOC `<` escaping; enforced §6.3 nested-link extraction and §4.7 multiline reference-definition titles.

---

## v0.13.10 (2026-12-15)

### 🎨 Experience & Polish
- **Unified Popover Dismissal, IME Escape Guards & Print/PDF Stylesheet**:
  - Added a unified `folio:dismiss-popovers` signal dispatched across global shortcuts (`Ctrl+F`, `Ctrl+H`, `Ctrl+P`, tab switches, Zen Mode) and context menu opens so `.doc-menu-popover`, `.filter-popover`, and StatusBar popovers never overlap newly opened Find bars or modals; added IME composition guards (`isComposing` / `keyCode === 229`) to capture-phase `Escape` listeners in `App`, `EditorHeader`, and `Sidebar`.
  - Updated `@media print` in `base.css` to reset `.canvas-frame` and hide `.md-mermaid-toggle`, `.large-file-banner`, `.zen-exit-pill`, `.mermaid-lightbox-backdrop`, and floating menus (replacing dead `.workspace-main`/`.mermaid-toolbar` selectors) for clean printing and PDF export.

### 🐛 Bug Fixes
- **Rust Workspace Security & Virtual Sandbox Hardening**:
  - Tracked `entered_root` in `reject_symlink_or_parent_traversal`'s fallback loop so intra-workspace symlinks/junctions pointing to a strict ancestor of `root` (via aliases or Windows `\\.\` device paths) are unconditionally blocked.
  - Hardened `resolve_writable_workspace_file` to reject trailing separators, run `reject_symlink_or_parent_traversal`, and re-check `symlink_metadata()` on the final reconstructed target so `root/link.md/` cannot bypass text/binary symlink overwrite protection.
  - Added file-format allowlist validation (`.xlsx` / unsupported extensions) to `sandboxWriteFile` and `demoWriteFile`, and collapsed repeated internal separators in `normalizePathKey` (preserving leading UNC `//`) and virtual workspaces to prevent duplicate entries.
- **Godot Dialogue Graph, YAML & JSON Schema**:
  - Replaced shallow structural-container checks in `godotLocalization.ts` with memoized, cycle-safe recursive `containsNestedDialogueNodes`, fixing the `v0.13.9` regression on multi-level (`chapters[].scenes[].dialogue[]`), custom-key (`quests[].steps[]`), and metadata-bearing wrappers while keeping leaf `events`/`choices` isolation and adding Pass 1 `entryNode` recognition.
  - Tracked flow-collection depth in `stripYamlInlineComment` and gated `[`/`{` depth increments on `atTokenStart` in `findYamlKeyColon` so block plain-scalar quotes after `,`/`}` (`say: Yes, 'tis true # note`) and mid-word `[`/`{` keys (`interval_[a,b): true`) parse cleanly; fixed `|+`/`>+` EOF newline off-by-one and preserved `\r\n` strings via JSON escaping on `jsonToYaml`.
  - JSON-decoded forward-scanned property keys in `jsonSchema.ts` so escaped keys (`"a\"b"`) after the cursor are properly deduplicated from completions.
- **Excel (.xlsx) Multi-Section Rules, Plain-Text Bookmarks & In-Place CSV Filters**:
  - Rebuilt `parseExcelTemporalRule` in `excelWorkbook.ts` on a unified ECMA-376 §18.8.31 multi-section model covering `[>0]yyyy-mm-dd;[<=0]"N/A"`, `[<0]"ERR";[>0]yyyy-mm-dd;"ZERO"`, `yyyy-mm-dd;;""`, and `[>0]yyyy-mm-dd;0` so `0`/negative values never fabricate `1899-12-30`.
  - Preserved bookmarks across external multi-line Find & Replace ("Replace All"), multi-line selection Case Transforms (`Ctrl+A` → `UPPER`), and Undo/Redo in `PlainTextEditor`, and compared LF-normalized text in `commitWholeDocTransform` so mixed LF/CRLF no-op transforms never wipe bookmarks or push empty Undo entries.
  - Added canonical filter-model signature tracking (`exactFilterSignaturesRef`) in `CsvEditor` so editing a GroupBy-filtered column in place immediately releases `.trim()` and `caseSensitive: true`.
- **Markdown CommonMark, `remark-math` v6 Parity, Linear Performance & HTML Export**:
  - Eliminated $O(n^2)$ blowups in `exportDoc.ts` (unclosed `<h1..h6>` `noMoreClose` cache), list-marker peeling loops, parenthesized link titles (`[^()\\\r\n]`), and `stripCommonMarkEmphasis` (CommonMark §6.2 `openersBottom`).
  - Aligned inline & flow math scanning with `remark-math` v6: fixed `\$$...$` followed by `$$`, supported boundary-spaced single-`$` math (`$ a [[Note]] b $`) and `$$ meta` / `$$$` display fences (keeping `$$x$$\n===` as Setext H1); tracked `innerMinIndent` for blockquote-nested list HTML/comment/math blocks and skipped indented code inside blockquotes (`>     code`).
  - Enforced CommonMark §5.2 paragraph-interruption rules for `2.` and empty markers, supported newline-split tasks nested ≥2 list levels inside blockquotes, prevented `a | b\n- | -` from misclassifying as a GFM table, protected non-HTTP autolinks/`www.`/nested-bracket & paren URLs in `pangu.ts`, ordered math protection before link stripping + single-tilde `~text~` + TOC trailing `\` escaping in headings/TOC, and handled multiline `<img>` & comment/`<script>` filtering in Type-6/7 HTML blocks alongside ref-def unescaping, empty `[a](<>)`, and commented inner images.

---

## v0.13.9 (2026-12-15)

### 🎨 Experience & Polish
- **Zen Mode Find Bar Offset, Responsive Sidebar Filter & 4-Locale Changelog Headings**:
  - Offset `.find-bar` to `top: 54px` in Zen Mode (`F11`) so `.zen-exit-pill` never overlaps or intercepts Find/Replace controls; anchored `.filter-popover` directly beneath the Sidebar section bar with responsive width so Favorites never shift it and narrow `200px` sidebars never clip checkboxes.
  - Lowered `.mermaid-lightbox-backdrop` `z-index` from `120` to `80` so unsaved confirmation modals (`84`), toasts (`85`), and drop overlays (`90`) always stack visibly on top; moved `ContextMenu` / `TabContextMenu` `Escape` listeners to capture phase with `FindReplaceBar` coordination for one-layer-per-Escape dismissal; localized all `CHANGELOG.md` section headings in `WhatsNewModal` across all 4 locales (1,088/1,088/1,088 exact key parity).

### 🐛 Bug Fixes
- **P0 Markdown Performance & Table Data Safety**:
  - Eliminated cubic $O(n^3)$ ReDoS in HTML `<img>` regexes across `markdownKnowledge.ts` and `exportDoc.ts` with a strictly linear $O(n)$ quote-aware CommonMark HTML tag scanner, also fixing `<img alt="a > b" src="./real.png">` false orphan-asset reports and escaped `\<img` false positives.
  - Fixed `splitMdTableRow` and `findMarkdownTableAtOffset` in `markdownTable.ts` tracking backticks across table cells (violating GFM §4.10), preventing table formatting and visual editing from merging columns and corrupting data on rows like `| left \` | right \` |`.
- **Rust Security, Path Resolution, Search & Sandbox**:
  - Excluded Windows NTFS directory junctions (`mklink /J`) in workspace scan, search, and asset listing walkers so junctions cannot hide real workspace directories; hardened `rename_workspace_entry` / `delete_workspace_entry` to check every ancestor component below root and block `..` traversal; fixed continuous ignored events starving pending `watcher.rs` flushes past `MAX_BURST_DELAY`.
  - Preserved `\` separators on Win32 verbatim prefixes (`\\?\D:\...`, `\\?\UNC\...`) in `paths.ts` when workspace roots use forward slashes; prevented non-`wholeWord` zero-length regexes in `search.ts` from splitting UTF-16 surrogate pairs (emojis/astral CJK); fixed ghost nested directories, implicit-parent rename/collision checks, `writeFile` collisions, and `deleteEntry` root protection across `sampleSandbox` and `demoWorkspace`.
- **Watcher State Machine & Workspace Interaction**:
  - Replaced `savedContent` / `savedXlsxWorkbook` rebasing in `useWorkspaceWatcher.ts` with a dedicated `diskDivergedFromClean` flag on `OpenTab`, fixing `V2 -> V3 -> V2` and `V2 -> delete -> V2` silent banner loss / Auto-Save overwrites and `V2 -> restore V1` false conflicts across both text and `.xlsx` tabs.
  - Cleared stale `xlsxWorkbook`/`savedXlsxWorkbook` when renaming an open `.xlsx` tab to a non-`.xlsx` extension; reported `0` matches in non-Markdown `SplitCompareView` Compare/Diff modes instead of phantom `1 / N` counts; cleared `.csv-search-hit` in `openProjectSearchModal` and dismissed floating menus on `Ctrl+W`, `Ctrl+1..9`, and `Ctrl+Tab`.
- **YAML / Godot Localization / JSON Schema**:
  - Stripped UTF-8 BOM in `yamlToJson` so line 2+ is never silently dropped, and enforced token-start quote rules so mid-word apostrophes/quotes in unquoted YAML plain scalars (`don't_delete: true`, `note: Don't stop # comment`, `items: [don't, stop]`) never truncate mappings or corrupt comments/flow lists.
  - Blocked nested arrays inside Godot leaf dialogue nodes (`events`, `commands`) from registering orphan nodes or hijacking cross-chapter IDs, fixed dict-mode `isNodeDict` denominator to use `nonContainerChildren.length`, ranked explicit `start_node` candidates by depth/specificity so nested `entry` never overrides root `start_node`, and terminated unclosed strings on newlines in `jsonSchema.ts` `analyzeCursorContext`'s main `0..limit` loop.
- **Excel (.xlsx) / CSV Filters / Plain-Text Bookmarks & Tools**:
  - Parsed and evaluated conditional zero/negative-date suppression guards in `excelWorkbook.ts` (`[=0]"";yyyy-mm-dd`, `[<=0]"N/A";yyyy/mm/dd`, `[>0]yyyy-mm-dd;""`) so `0` and negative values render as their literal placeholders instead of `1899-12-30`.
  - Registered `@codemirror/commands` `invertedEffects` and `isolateHistory` in `plainTextBookmarks.ts` so `Ctrl+Z` (Undo) and `Ctrl+Y` (Redo) accurately restore and replay bookmarks after both `"preserve"` and `"clear"` whole-document line transforms; preserved document EOL in `joinLinesWithSeparator` for `\n`/`\r\n` separators.
  - Gated `CsvEditor`'s trimming `filterValueGetter` strictly on GroupBy `exactFilterCols` so manual column filters accurately match leading/trailing whitespace and spaces-only cells.
- **Markdown CommonMark Block Scanners, Pangu, Export & Alerts**:
  - Fixed 4 `v0.13.8` regressions: `stripBlockquotePrefixes` `endCol` double-counting `virtualSpaces`, permissive `HTML_BLOCK_TYPE7_START_RE` swallowing headings after `<a + b>`, `PANGU_BARE_URL_STOP` swallowing quotes/emphasis/code sentinels after URLs, and `isInlineCommentBlockInterrupt` aborting on non-interrupting `2. ...` / empty `*`.
  - Shared CommonMark §4.6 HTML block tracking (`<pre>`, `<script>`, `<style>`, `<div>`) and blockquoted/nested-list display math (`> $$`, 4+ space `$$`) across Pangu, WikiLinks, Link Extractor, TOC, Tables, and Task Togglers; fixed `maskInlineCodeAndMath` single-`$` vs `$$`, same-line nested list fence indent stacks (`- - ```js`), `- > - l1` `bqStates` seeding, newline-split tasks inside list-nested blockquotes, and `stripMarkdownHeadingInline` generics (`Map<K, V>`)/math/code-span ref labels.
  - Fixed escaped `\$$...$$`, escaped `\)` and angle-bracket `)` link destinations, `preprocessWikiLinks` inside defined reference link labels, linear $O(n)$ unclosed `<!--` and heading `\~~`, `exportDoc.ts` Mermaid `<svg>` TOC leakage & `<img>` attribute `>`, and `rehypeGithubAlerts` backslash-escaped `> \[!NOTE]`.

---

## v0.13.8 (2026-12-14)

### 🐛 Bug Fixes
- **Critical Stability Hotfixes (P0 Crash / Silent Data Loss / ReDoS) & CI Pipeline Fixes**:
  - Fixed a deterministic UTF-8 char-boundary panic in Rust `strip_verbatim_prefix` on top-level CJK/non-ASCII paths (e.g. `\\?\D:\文档\notes.md`, `D:\文档\notes.md`) by switching to safe byte-slice matching.
  - Fixed a `v0.13.7` regression in `CsvEditor` where AG Grid mutated shared `table.rows` references in-place before `onCellValueChanged`, causing the `isNoOp` guard to silently drop every inline CSV/TSV/XLSX table cell edit; rows are now shallow-cloned for the grid, cleared `null` cells normalize to `""`, and real in-place mutation regression tests were added.
  - Eliminated exponential Fibonacci ReDoS in all 4 Markdown link-title regexes (`markdownCore.ts`, `markdownKnowledge.ts`, `pangu.ts`) by excluding `\\` in their negated character classes, with 64-backslash linear timing tests.
  - Fixed both `Test Folio` GitHub Actions CI failures: installed standalone `docs-site` dependencies (`npm --prefix docs-site ci`) before `npm run docs:build`, and replaced `cleaned.chunks_exact(4)` in `src-tauri/src/workspace.rs` with `cleaned.as_chunks::<4>().0` for Rust 1.100.0 Clippy `-D warnings`.
- **Rust Security, Path Normalization, Search & Sandbox**:
  - Normalized trailing slashes and `/.` segments before `symlink_metadata` in `delete_workspace_entry` / `rename_workspace_entry` so directory symlinks/junctions cannot bypass refusal; added `valid_entry_name` checks to `copy_image_to_workspace_assets_in_workspace` (blocking NTFS ADS and reserved DOS names); fixed `.gitignore` bracket `--` and post-range `-` escaping (`[a--b].md`, `[a-z-0]`).
  - Added right whole-word checks for zero-length regex matches at `rangeTo` and passed `rangeTo` to `replaceSingleOccurrence` so selection lookahead captures (`$1`) expand cleanly; hardened `relativePath`, `resolvePathFromBase`, and `relativePosixPath` for extended UNC (`\\?\UNC\server\share`), cross-UNC shares, and Unicode case-expanding names (`İ`); blocked workspace-root renames and creating entries under regular files in sandbox/demo workspaces.
- **Watcher State Machine, Updater Lifecycle & Workspace Interaction**:
  - Fixed clean tabs deleted -> "Keep content" -> recreated with different disk content flipping `isTabDirty` back to `false` (disabling Save and silently overwriting kept content on next focus/event), and fixed `dismissedExternalChange` early-continue leaving stale modified or red "Deleted" banners permanently stuck across both text and `.xlsx` tabs.
  - Fixed `useUpdater` leaking late-resolving Tauri `Update` handles after timeout/cancel/unmount, synchronous `statusRef` races wedging `"checking"`, and missing `installingRef` guards on manual checks and cancels.
  - Dismissed context/tab menus on `Ctrl+B` and modal/find shortcuts, fixed z-index stacking so `.modal-backdrop` sits above `.context-menu` and `.lightbox-backdrop`, added top-level IME composition guards, excluded `.find-bar` inputs and unfocused split Preview selections from `Ctrl+F`/`Ctrl+H`, auto-switched JSON Tree/Table to Code view on Replace, cleared stale `.csv-search-hit` highlights on Find close/schema transitions, and flushed uncommitted CSV edits across tab clicks, CSV source toggle, and Split Compare.
- **JSON / YAML / Schema / Codegen / Godot Localization**:
  - Fixed Godot dialogue graph detection for `dialogue`/`lines` wrappers, structural chapter dicts, and leaf-node `branches` options being registered as orphan nodes.
  - Added `"BigInteger"` to `JAVA_RESERVED_TYPE_NAMES`, upgraded >64-bit scientific-notation integers (`1e20`, `1e30`) to Java `BigInteger` and SQL `NUMERIC`/`DECIMAL(38, 0)`, quoted YAML 1.2 octals (`0o755`) with >53-bit BigInt sentinel fallback, isolated `"__proto__"` columns in `jsonTable`, fixed trailing `\` before newlines in `jsonSchema`, and restored unbalanced-parenthesis validation in `jsonPath`.
- **CSV / Excel (.xlsx) / Plain Text / Split Compare**:
  - Enforced the `visibleColKeys.length >= 1` invariant across column deletion and delimiter changes in `CsvEditor`, cleared AG Grid row selection when toggling `hasHeader`, and added a trimming `filterValueGetter` so GroupBy bucket clicks match whitespace-padded and blank/NULL cells.
  - Fixed `classifyExcelTemporalFormat` for conditional zero-date suppression formats (`[=0]"";yyyy-mm-dd`, `[<=0]"N/A";yyyy/mm/dd`) and backslash-escaped quotes (`\"yyyy-mm-dd\"`).
  - Fixed `parseConfigValue` truncating unspaced `;`/`#` after closing quotes (`PATH="C:\App";C:\Tools`), normalized `\r\n` separators in `splitTextBySeparator`, preserved/cleared bookmarks cleanly on whole-document line transforms in `PlainTextEditor`, and added `searchHighlight` dependency in `SplitCompareView` to stop phantom `1 / N` diff find counts.
- **Markdown CommonMark, Tables, Pangu & Task Lists**:
  - Preserved CommonMark autolinks, stripped inline HTML comments and empty-label links `[](url)` in `stripMarkdownHeadingInline`, passed `definedRefLabels` from Outline/WikiLink `#` autocomplete with shortcut-ref resolution, and blocked GFM tables and HTML blocks followed by `---`/`===` from false Setext extraction.
  - Fixed `updateFenceState` for blockquote-nested lists, `> 100. > ```js`, and 4-space nested list inline fences; implemented CommonMark §2.2 virtual tab expansion on blockquote prefixes; enforced §4.7 paragraph-interruption guards inside blockquotes; fixed 5 `advanceIndentedCodeState`/wide-list gap transitions and 6 inline HTML comment defects (ref-def `"<!--"` titles, blockquote multiline comments, `\<!--`/math guards, unclosed `<!--`, `<!-->` short comments, and `[[TOC]]` protection).
  - Tightened newline-split task validation and outer-list blockquote task toggling, fixed `Enter` inside task checkboxes `[ ]`, fixed Pangu CJK bare URLs (`PANGU_BARE_URL_STOP`) and even-backslash inline math (`\\$...$`), skipped raw HTML tags/autolinks in `preprocessWikiLinks`, prevented lazy nested-list table mis-formatting, and blocked `> [!NOTE]**bold**` from falsely converting into GitHub Alerts.

---

## v0.13.7 (2026-12-14)

### 🎨 Experience & Polish
- **Safer Selection-Scoped Search, Zen Mode Cleanup & Mermaid Lightbox Polish**:
  - Automatically invalidates and resets "Find/Replace in Selection" on external edits, Undo, or switching to non-source views (Markdown Preview, JSON Tree/Table, CSV Grid, Plain-Text Analyze, Compare), and smoothly scrolls matches into view while selection search is active so shifted offsets can never overwrite prose outside the selection.
  - Entering Zen Mode (`F11`) or collapsing the sidebar (`Ctrl+B`) now closes root-mounted main/context menus cleanly; in-app renames register self-save guards and keep expanded parent folders open so watcher events never flash a false "File Deleted" banner.
  - Mermaid fullscreen lightbox now renders PNG export errors visibly inside the portal, clears stale export errors on code/theme edits, and closes automatically when code becomes empty or invalid so global shortcuts are never hijacked.
  - Local History now supports restoring snapshots that differ only by line endings (`CRLF / LF`) with a clear indicator and accessible keyboard deletion; What's New modal translates fallback release headings across all 4 locales.

### 🐛 Bug Fixes
- **Rust Backend Security, Path Normalization & Release Tooling**:
  - Refused symlinks in `delete_workspace_entry` and `rename_workspace_entry` so symlink operations never delete or rename targets outside the link; validated `startup_file` extensions and symlinks after `canonicalize()`; added `valid_entry_name` validation to text and binary export commands to block Windows NTFS ADS (`evil.exe:x.txt`) and reserved DOS device names (`NUL.txt`, `CON.png`).
  - Unified `file://` (including `file://localhost/` and `file://server/share/`), lowercase `\\?\unc\`, UNC, POSIX root, and `..` normalization across `resolveWorkspaceLink`, `resolveWorkspaceAssetPath`, `isPathInsideWorkspace`, and `parentDir`; rewrote `rewriteMovedPath` segment-by-segment so variable-length Unicode case mappings (e.g. `İ`) never mis-slice paths.
  - Escaped `&&`, `~~`, and invalid `--` inside Rust `.gitignore` bracket classes so Rust `regex` never applies unintended set operations; hardened `scripts/extract-release-notes.mjs` CommonMark fence handling, BOM stripping, and Keep-a-Changelog headings; added `cargo clippy -D warnings` and `npm run docs:build` to CI.
  - Fixed selection-scoped regex right-boundary (`rangeTo`) clamping, right whole-word checks, empty-selection find/replace parity, and `regex + wholeWord` non-`/u` escape fallbacks; hardened sandbox/demo implicit directory renames, same-ms local history ordering & memory eviction, preference bounds clamping, `Shift+F1..F24` shortcut recording, Quick Open `İ`/emoji highlighting, and unpaired-surrogate UTF-8 byte estimation.
- **Watcher Concurrency, Lifecycle & Updater Safety**:
  - Added per-path monotonic read sequence numbers and workspace-root checks in `useWorkspaceWatcher` so out-of-order concurrent reads (OS watcher + window `focus`) can never revert a clean tab from V2 back to stale V1.
  - Cleared both `missingOnDisk` and dismissed `"deleted"` states when a previously deleted file is recreated on disk so subsequent deletions alert properly; cleared `dismissedExternalChange` on `.xlsx` reload, project-wide replace, Godot external sync, and sandbox reset; fixed CSV header hits leaving stale `.csv-search-hit` highlights and added a synchronous re-entrancy lock to `installUpdate`.
- **JSON / YAML / Schema / Codegen / Godot Localization**:
  - Fixed Godot dialogue graph traversal pruning chapter wrappers containing `branches`/`items` and misclassifying choice `id` fields as jump references; enforced `createIfMissing: false` on empty CSV files in `updateCsvLocalizationCell`.
  - Bounded JSONL `indexJsonSourceLocations` to each line's end so incomplete lines never swallow subsequent records; fixed CRLF and escaped-quote (`\"`) Schema completion spans and merged both `properties` and `patternProperties` in `resolveSchemaAtPath`.
  - Isolated `JsonTableView` internal row metadata keys (`__rowId`, `__rowKey`, `__key`) from user columns so editing a user `"__key"` field in `dict` mode never renames the outer dictionary key.
  - Upgraded >64-bit integers to Java `BigInteger` and SQL `NUMERIC`/`DECIMAL(38,0)`, disambiguated case-only Lombok accessor collisions (`foo`/`Foo`), synced `.java` export filenames with disambiguated `public class` names, reserved GDScript built-in methods/constants (`from_dict`/`to_dict`/`PI`/`TAU`/`INF`/`NAN`), and prevented stack overflow on 130k+ element TypeScript arrays.
  - Fixed trailing-newline single-line `detectJsonIndent`, invalid JSONL handling in `jsonToCsv`, JSONL `minifyEscape`/CRLF preservation, YAML 1.2 Core Schema scalars (`True`/`FALSE`/`NULL`/`0x10`/`0o10`/`+42`/`.5`), space-padded key no-op renames, and 10s worker timeout fallback in `jsonAsync`.
- **CSV / Excel (.xlsx) / Plain Text / Split Compare**:
  - Preserved `exactFilterCols` across leftmost column deletions before AG Grid remap, normalized `isNoOp` checks in `CsvEditor` (preventing stuck undo/remap flags on identical column swaps or empty headerless add-column), used monotonic row IDs for overflow 2D pastes, and flushed pending CSV edits on tab switches/reopens.
  - Made Excel XML attribute parsing quote-aware, recognized multi-section and fractional-second time formats (`m"分"s.0"秒";0`), and looped trim/apostrophe stripping in `sanitizeWorksheetTitle`.
  - Preserved CRLF and bookmarks on 0-match `splitTextBySeparator` and no-op "Keep Bookmarked Lines", handled Java `.properties` `!` comments and intraword apostrophes (`Bob's Cafe # prod`), supported multiline quoted Rainbow CSV headers, and automatically reset Compare `diffMode` from `"json"` to `"split"` when JSON becomes invalid.
- **Markdown CommonMark, Tables, Pangu, Mermaid & Export**:
  - Hardened CommonMark block transitions across all 9 parser loops: deep nested list fence indent stacks & dedent reopening, `> <!--` exit-before-fence evaluation, list & mid-line multiline HTML comments (`- <!--`, dedent termination, `Text <!--\n...\n-->`), wide-list 4-space top-level code, list code to top-level prose/headings, `-     code` & empty `-` indented code, `===` Setext code transitions, and CommonMark §4.7 reference-definition paragraph-interruption guards, `<...>` angle destinations with next-line titles, and nested list/quote continuations.
  - Fixed `findMarkdownTableAtOffset` col-0 off-by-one targeting the previous row's last column, stopped table body parsing at 4-space indented code, prevented mismatched delimiter rows from swallowing valid tables below, kept `| Col |\n---` as Setext H2, and supported 2-level list tables.
  - Anchored TOC markers to standalone HTML comment lines so inline code `` `<!-- FOLIO-TOC-START -->` `` never truncates sections; preserved undefined `matrix[i][j]`, advanced past multiline reference definitions during heading extraction, handled empty ATX `## ###`, 4-space Setext continuations, HTML/escaped heading slugs, and avoided TOC double-escaping.
  - Fixed GFM task toggling for 6-space lazy continuations, 3-level nested blockquote tasks, empty task non-continuations (`>`/`$$`/sublist), newline-split tasks (`-\n  [ ] task`) with linear O(n) ReDoS-free parsing, italic wrapping around `**bold**`, and Enter continuation for `1)`, 1–9 digit limits, and trailing-space-free empty `- [ ]`.
  - Stopped Pangu bare URLs before CJK punctuation, protected `<...>` destinations with unbalanced `(`, validated full reference link targets, ignored escaped `\[`/`\!`/`\[[` and ref-def `[[...]]` in `markdownKnowledge`, skipped SVG/Mermaid nodes in rich-text copy presets, reset failed `loadMermaid()` promises, passed `class: { htmlLabels }` for `classDiagram` PNG export, checked first child in `rehypeGithubAlerts`, and added error/offset safety to async image paste/drop.

---

## v0.13.6 (2026-12-14)

### 🎨 Experience & Polish
- **Smoother Editor Interaction & Search Navigation**:
  - Stabilized Markdown split-preview search scrolling so viewport scroll runs only when query, active index, or explicit focus navigation changes—eliminating scroll jumps while typing—and ignored double-clicks on interactive elements (`input`, `button`, `a`, `summary`, `select`, `textarea`) in Preview mode so they never accidentally switch to Split mode.
  - Reset Find/Replace expansion state cleanly on `Ctrl+F`, bar close, and Project Search preview jumps so stale Replace rows never leak into Find-only or Markdown Preview tabs; Project Search jumps to CSV Table or Markdown Preview now automatically exit Compare mode, with multi-frame AG Grid mount retries for reliable CSV cell focus.
  - Enabled JSON Tree synchronized scrolling inside Split Compare via `onScrollCapture` on `.json-tree-scroll`; added an explicit, independent "Apply to filtered rows only" toggle to Tab 2 ("Clean & Transform") of the CSV Cleaning modal to eliminate hidden state leakage from Tab 1.

### 🐛 Bug Fixes
- **Rust Backend, Path Safety & Workspace Core**:
  - Switched both Rust and frontend file-kind detection to check known document extensions first before applying an explicit 44-entry `.env.*` segment allowlist—blocking disguised executables such as `.env.bat`/`.env.exe`/`.env.ps1` while routing `.env.json`/`.env.md`/`.env.csv`/`.env.xlsx` to their proper editors.
  - Fixed `joinEntryPath` failing to append extensions for bare extension-only filenames (`.md`, `.json`, `.csv`, `.txt`); validated Base64 decoding and the 20 MB limit before creating image directories in `save_workspace_image_in_workspace`; quoted Windows Explorer directory reveal paths safely.
  - Fixed StatusBar encoding popover state persisting when switching to `.xlsx` or read-only-encoding tabs and swallowing `Escape`.
- **JSON, Java Codegen, JSONL & Schema**:
  - Disambiguated reserved Java type and annotation names (`Data`, `List`, `String`, `Object`, `BigDecimal`, `JSONField`, `JsonProperty`, etc.) to `*Dto` in Java POJO/Lombok/Record generation so fields like `"data"` or `"lists"` never shadow `@Data` or `java.util.List`.
  - Fixed `JsonTableView` leaving uncoerced raw strings in AG Grid cells when an edit coerces back to the unchanged value (e.g. boolean `true` -> `"1"` or `100` -> `"100.0"`); cleared inline edit states on `JsonTreeView` node duplication and added IME `isComposing`/`keyCode === 229` guards to all three inline inputs.
  - Fixed JSONL Schema validation reporting every violation on line 1 (now maps `/0`, `/1`, ... to exact record lines/offsets and skips validation while invalid JSONL lines exist); added JSONC comment and trailing-comma stripping when loading local `.schema.jsonc` files.
  - Hardened `repairDirtyJson` to reject unterminated single-quoted strings and unterminated `/*` block comments instead of silently truncating to EOF; aligned StatusBar `isValidJson` with content-detected JSONL parsing.
- **CSV / Excel Grid & Export**:
  - Fixed AG Grid v36 column unpinning (`pinned: null`) and custom column width restoration (`flex: null`) in `CsvEditor`; tightened comma-number parsing to strict thousands grouping (`/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/`) so comma-separated tags like `"1,2"` are not miscounted as numeric values.
  - Fixed `CsvExportModal`'s "Excel CSV" format preserving tab/semicolon/pipe delimiters on non-comma tables instead of forcing comma `,`; upgraded `cloneCsvRowAt` collision avoidance to O(N) jump-past-max so cloning rows in >100-row sequential tables never produces duplicate IDs.
- **Markdown CommonMark Parsing, Pangu & Editing Helpers**:
  - Fixed dedented fences after unclosed list-nested fences (now properly exits the list item and opens a new root-level fence instead of swallowing the opener), propagated list state out of list-prefixed fences (`- ````js`), and added support for 3+ level nested list fences, list-nested blockquotes (`  > quote`), and list-then-blockquote fences (`- > ````js`).
  - Unified CommonMark §4.6 HTML comment block (`<!-- ... -->`) skipping across heading extraction, `[[WikiLink]]` preprocessing, link/image extraction, Markdown tables, task toggling, and Pangu; unified `isLineIndexInsideFence` across list Enter continuation, autocomplete, and TOC scanning (respecting frontmatter, indented code, and list fences).
  - Fixed Pangu spacing mutating defined CommonMark shortcut reference links/images (`[文档v2]`, `![图标v2]`) while still formatting regular prose brackets like `[第1章]`.
  - Fixed `createSlugAllocator` generating duplicate IDs when repeated headings collide with explicit numbered headings (`Setup`, `Setup`, `Setup 1`); tightened `matchGfmTaskLine` for blockquote-indented code, 5+ space list code blocks, and 1–9 digit ordered list markers; fixed `indentMarkdownLines` and `toggleMarkdownLinePrefix` mutating the trailing col-0 line on `Shift+Down` selections ending with `\n`.

---

## v0.13.5 (2026-12-13)

### 🎨 Experience & Polish
- **Real Large-File Fast Mode & Zero-Jump JSON Editing**: Wired `fastMode` into both `PlainTextEditor` and `MarkdownEditor` (skipping heavy syntax highlighting and workspace backlink scans, and debouncing split Markdown preview updates by 350ms when active); migrated `JsonEditor` to uncontrolled minimal-diff external sync (`computeMinimalTextDiff`), eliminating cursor and code-fold resets during rapid typing or external updates.
- **Decoupled Sidebar Filtering from Workspace Index**: Kept the full workspace file tree in memory and derived the filtered sidebar view via `filterFileTreeByKinds`, ensuring Markdown Health Audit, Backlinks, `[[WikiLink]]` completion, Godot CSV binding, Schema discovery, and CSV reverse-reference scans stay accurate regardless of active sidebar file-type filters.

### 🐛 Bug Fixes
- **Godot Localization, JSON Tree/Table/Editor & Schema**:
  - Fixed multi-CSV Godot bindings with differing primary key headers or casing (e.g. `keys` vs `code`/`KEYS`) leaking the secondary key column into editable fields and wiping the row's primary key cell on disk during inline writeback; added an unconditional `colIdx !== keyIdx` guard in `updateCsvLocalizationCell`.
  - Added native parsing and rendering for self-closing Godot BBCode `[hr]` (with optional attributes) and `[tab]` tags.
  - Fixed `JsonTreeView` rendering a blank viewport when crossing the 260-row virtualization threshold (now syncs `scrollTop` in `useLayoutEffect`), stale inline edit/add-field states overwriting wrong array elements after move/delete, and unmemoized/untruncated JSONPath root previews causing scroll jank on large files.
  - Fixed `addJsonTableRow` cloning trailing scalar metadata or `null` items in `dict`/`array` tables and collapsing table discovery; fixed `smartUnescapeJson` wrapping truncated escaped snippets (`{\"a\": 1`) into quoted string literals with false `unescape` repair hints; fixed `getJsonSchemaHover` coercing numeric-string object keys (`"01"`, `"200"`, 64-bit IDs) into array indices and breaking tooltips or `required` badges.
- **CSV, Excel (.xlsx) & Rainbow CSV**:
  - Fixed Excel (`.xlsx`) workbooks erroneously showing the "Convert to Current Delimiter" toolbar button; isolated CSV/Excel `Ctrl+V` 2D paste and `Ctrl+Z`/`Ctrl+Y`/`Ctrl+D` shortcuts from firing behind open CSV modals (`.modal-backdrop`).
  - Fixed Group By click-to-filter silently doing nothing on hidden columns (now keeps hidden columns registered in AG Grid, reveals the clicked column, and applies the filter immediately); added cancellation guards to CSV reverse-reference scans across Excel sheet switches and unmounts.
  - Aligned Rainbow CSV line scanning and cursor column lookup with strict RFC 4180 rules so leading whitespace before `"` no longer enters quoted mode.
- **Workspace Core, Markdown, Local History, Rust `.gitignore` & Tooling**:
  - Hid Local History for `.xlsx` and `Folio-Playground` virtual sandbox tabs, automatically reset modal states if the active tab becomes ineligible or the workspace folder is deleted (preventing global shortcut lockups), and preserved pre-edit disk snapshots during external Godot CSV writebacks.
  - Fixed Markdown preview active search marks (`.is-active`) disappearing when toggling `fastMode`; hardened clipboard copy checks with explicit error handling in `SplitCompareView` and `JsonEditor`.
  - Fixed Rust `.gitignore` trailing-space backslash parity and `[...]` character-class parsing/escaping (leading `]`, `!`/`^` negation excluding `/`, boundary `-`); hardened `?demo=1` `demoWorkspace.ts` for extended formats, duplicate-name collision protection, and case/slash-insensitive reads; added optional CLI version argument support to `scripts/extract-release-notes.mjs`.

---

## v0.13.4 (2026-12-13)

### 🎨 Experience & Polish
- **Bulletproof Save Recovery & Edit-Flush Lifecycle**: Keeping an externally deleted file open now marks the tab dirty (`missingOnDisk`) so `Ctrl+S` safely recreates the file (and any missing parent directories inside the workspace), clearing the missing flag automatically on reload, sync, or disk reappearance; window close, workspace switch, tab switch, update install, and CSV normalize now flush pending edits safely without reverting inline AG Grid cell edits.
- **Higher-Precision Search, Schema & CommonMark Compliance**: Upgraded whole-word search to full Unicode word boundaries (`[\p{L}\p{N}_$]`), added whitespace-only find support and `$<name>` named capture replacements, implemented exact arbitrary-exponent BigInt modular-exponentiation `multipleOf` validation, and unified CommonMark §4.5/§5.2/§6.1 exact-N backtick code spans, blockquote/list-nested code fences, and strict YAML frontmatter validation.

### 🐛 Bug Fixes
- **Rust Backend, Security & Workspace Core**:
  - Enabled `write_text_file_in_workspace_with_encoding` and `write_binary_file_in_workspace` to recreate externally deleted workspace files while running encoding/base64/size validation before creating parent directories; rebased `save_workspace_image_in_workspace` and drop/single-instance paths onto logical workspace roots under Windows `subst`/junctions.
  - Hardened symlink allowlist enforcement across read, image copy, and export commands; fixed missing `rescan` dependency in `saveTabByPath`, automatic plain-text Analyze→Edit switching on `Ctrl+F`/`Ctrl+H`/Replace, sandbox reset of CSV header/delimiter state, and live `tabsRef.current` dirty checks across all exit/switch prompts.
- **JSON, JSONPath, YAML, Schema & Godot**:
  - Eliminated `"__proto__"` and `Object.prototype` collisions across JSON tools (sort/set/delete/rename/add/duplicate), YAML, QueryString, reverse Schema, CSV-to-JSON, and Godot localization tables.
  - Fixed broken multiline JSON containers being misclassified as JSONL, 0-column SQL DDL generation, JSONPath scientific-notation filters and 150k+ array `$[*]`/`$..*` stack overflows, 64-bit numeric sorting in `JsonTableView`, redundant decoration runs in `JsonEditor`, and case-insensitive Godot playthrough fields.
  - Fixed YAML `#` comments containing colons, multiline strings with control characters, folded scalar (`>`) leading/interior blank lines & empty blocks, nested inline sequences `- - a`, and flow mapping plain keys with colons (`{foo:bar: 1}`).
  - Fixed JSON Schema empty-key pointer `"/"`, cyclic `$ref` infinite recursion & sibling keyword overwrites, `oneOf`/`anyOf`→`allOf` completion expansion, hover metadata inheritance/override across `$ref`, extreme-exponent `multipleOf` overflow/underflow, non-pointer `#anchor` slicing, invalid escapes before `$schema`, post-colon/comma/primitive completion guards, and special-char key escaping.
- **CSV, Excel (.xlsx), Plain-Text Analysis & Search**:
  - Fixed multiline CSV cell keyboard-edit newline loss, stale undo stacks after external mutations, sorted/hidden paste truncation, IME composition & double-commit guards in Formula Bar / Excel sheet rename / Column Manager, exact offset-to-cell search navigation on sorted/filtered/QA-filtered grids, standalone `\r` line breaks, and case-sensitive Group By `∅ (NULL / Empty)` filtering.
  - Fixed Excel 1904 (Mac) & early 1900 serial dates (`1`–`59`), CJK built-in date/time `numFmtId`s (`27`–`36`/`50`–`58`/`45`–`47`), quoted-token spacing & non-temporal `Standard`/`0.0s` classification, percent-encoded worksheet paths, namespace-agnostic `*:id`, and 1-column trailing blank row preservation.
  - Fixed Godot L10n QA multiset placeholder diffing & double-brace/`%%` escape handling, empty-fill no-op counting, GFM `\|` Markdown table export escaping, and strict numeric filtering in Group By.
  - Fixed zero-length regex + `wholeWord` (`/u`) infinite loops on UTF-16 surrogate pairs (emoji), preview/editor parity for whitespace-only queries, lowercase structured log classification (`last_error: none`), collapsed stack search match flags, even-backslash `\\u` decoding, and `[section] # comment` plus colon-delimited URL/Base64 config values containing `=`.
- **Markdown, Pangu, Health Audit, Tables & Preview**:
  - Unified strict YAML frontmatter validation (preventing leading `---` rules from swallowing prose/tasks while preserving indented `##` in block scalars); fixed exponential ReDoS in `GFM_TASK_LINE_PATTERN`, task checkbox skipping of HTML comments / blockquote fences / indented code, and AST `data-source-line` preview toggling.
  - Implemented CommonMark §6.1 exact-N backtick scanning and blockquote/list-nested code fence tracking with continuation preservation; fixed Health Audit & Backlinks for reference-style links/images, inline math masking (`$f[x](y)$`), `//` and `asset:` URLs, nested `<img>` inside links/unresolved brackets, canonical WikiLink tie-breaking, and CRLF frontmatter / code-span sentinel protection in `preprocessWikiLinks`.
  - Fixed Pangu spacing around 4-space indented code, multi-span `$$...$$`, escaped `\$`, balanced `[...]` link labels, and nested linked-image URLs; fixed heading slug double-stripping, tab-indented heading skipping, inverted selections on outdent/prefix toggle, display-math `$$` table guards (preserving inline `$$` cells), `urlTransform` preservation of `file://` & Windows drive paths, and DOM `node` attribute leakage on `<a>`/`<input>`.

---

## v0.13.3 (2026-12-13)

### 🎨 Experience & Polish
- **End-to-End Lossless 64-Bit Integer Pipeline**: Added a zero-dependency lossless 64-bit integer protection pipeline so Java Snowflake IDs and 64-bit longs retain full precision—with zero sentinel leakage—across JSON formatting, minifying, recursive key sorting, dirty-JSON repair, Tree View inline editing & summary chips, Table View editing & async rollback protection, JSONPath filter evaluation & export, JSON Schema `minimum`/`maximum`/`const`/`enum`/scientific-notation `multipleOf` validation, structured JSON Diff, YAML/CSV conversion, Java/GDScript/TypeScript/SQL codegen, and Godot dialogue graphs.
- **Exact CodeMirror Virtual Selection & Large-File Polish**: Connected Status Bar selection stats directly to CodeMirror (`EditorView.findFromDOM`) so `Ctrl+A` and multi-cursor selections on large virtualized documents report exact characters, words, and distinct lines; unified mutually exclusive diff modes with an empty-filter notice in `SplitCompareView`, added optimistic in-place updates for ≥400 KB JSON Tree View edits to prevent scroll resets and rapid-edit races, and changed Java entity exports to default to `.java`.

### 🐛 Bug Fixes
- **Excel (.xlsx) & CSV Engine**:
  - Fixed OOXML `<xf .../>` self-closing style tags spanning across nodes and misaligning date/number formats, `<si/>` self-closing empty shared strings shifting indices, and greedy `<rPh>` phonetic regex stripping CJK text.
  - Preserved trailing single-column and multi-column blank rows across `parseCsvTable`, `serializeCsv`, and `.xlsx` saves; fixed CSV delimiter conversion preserving multi-column `.tsv`/`;`-CSV sources across delimiter switches, cleared stale CSV undo stacks on header/delimiter/normalize changes, and skipped dirty-flagging unchanged cell modal saves.
- **JSON, JSONPath, Schema, Godot & Split Compare**:
  - Enforced strict `.json` trailing-comma rejection in `validate` mode; fixed JSONPath escaped quotes/backslashes/brackets and quoted union commas; fixed JSON Schema `const` completion inside strings and escaping; scoped Table View duplicate/delete actions to visible filtered rows; added JSONC-safe parsing in embedded JSON modals; preserved Tree View external search on mount and guarded AG Grid v36 async rollback re-entry in `JsonTableView`.
  - Excluded binary `.xlsx` files from Godot CSV localization targets, enabled dead-link ancestor expansion & cycling, and prevented `END` sentinel choices from flagging as broken links in Playthrough mode; reset diff filters/indices cleanly on tab switch in `SplitCompareView`.
- **Workspace Core, Search, Markdown & Rust Backend**:
  - Blocked silent Auto-Save from overwriting external disk conflicts; isolated Project Search results and Replace-in-Files across workspace switches and returns to Welcome; guarded disabled Replace Enter; matched JS `String.prototype.replace` fallback for `$10`–`$99` regex backreferences; fixed Markdown Preview project-search jump index & line-only jumps, ≥200 KB CSV async search focus, `EntryModal` submission Promise & close lock, deleted-tab close polluting `Ctrl+Shift+T`, and Zen Mode reset on deleted workspaces.
  - Blocked global shortcuts and `Ctrl+Wheel` zoom from firing behind child `<Modal>` dialogs or Mermaid lightboxes; added IME composition guards (`isComposing` / `keyCode 229`) across `Modal`, `FindReplaceBar`, `ImageLightbox`, `MermaidBlock`, and Zen Escape, plus modal/modifier guards in lightboxes.
  - Fixed local relative images in externally opened Markdown files, allowed safe raster `data:image/*;base64,` images with proper fallback for empty sources, prevented single-image failures from aborting multi-image drops (plus `.ico` MIME mapping), and resolved root-relative Markdown links (`/README.md`) consistently across Preview, Health Audit, and Backlinks; hardened Pangu spacing (reference link defs, linked badge images, balanced-paren bare/link URLs, inline code/math in labels), GFM table pipe escaping inside code spans & trailing `\|` & multi-backtick parsing, and multi-backtick masking plus `[[Doc\|Alias]]` WikiLinks.
  - Fixed Rust watcher generation races on concurrent workspace switches, rebased canonical watcher events and rename outputs onto logical workspace roots (Windows `subst`/mapped drives/junctions), and inherited root `.gitignore` rules when listing nested workspace assets.

---

## v0.13.2 (2026-12-12)

### 🎨 Experience & Polish
- **Cross-Layer Contract Guardrails**: Added an automated `contracts.test.ts` suite verifying 100% alignment between frontend export extensions (including dynamic bindings) and Rust backend allowlists, rejection handling on every export call, `chooseDocumentFile` vs Rust `supported()` parity, Tauri CSP vs opt-in remote HTTPS `$schema` support, and `docs.yml` path triggers for shared `src/` imports.
- **Main Menu & Column Manager Polish**: Added a zero-gap hover anchor bridge for the "Recent Workspaces" submenu so diagonal/horizontal pointer travel no longer collapses it; disabled misleading column renaming in headerless CSV mode and scoped `Escape` inside `CsvColumnsModal` header inputs so it reverts drafts locally without closing the modal.

### 🐛 Bug Fixes
- **Security Hardening & Rust Backend**:
  - Sandboxed local JSON `$schema` resolution (blocking UNC shares, absolute paths, `file://`, percent-encoded escapes, and workspace traversal) and enforced supported text extensions in Rust `read_text_file`, closing arbitrary file read and Windows NTLMv2 leak vectors.
  - Updated Tauri CSP `connect-src` to allow opt-in HTTPS remote `$schema` fetching; added `.yaml`, `.yml`, and `.java` to Rust `export_text_file` allowlist and added `.catch()` error notifications to all export calls in `JsonEditor` and `JsonTreeView`.
  - Blocked symlink / dangling-symlink escapes and overwrites across `save_workspace_image`, `create_workspace_entry` (`create_new`), `resolve_workspace_path`, `copy_image_to_workspace_assets`, and `rename_workspace_entry`; rejected trailing dots and Windows reserved DOS device names (`CON`/`NUL`/`COM1`–`COM9`/`LPT1`–`LPT9`) in `valid_entry_name`, and fixed Unicode case-only renames (`café.md` → `CAFÉ.md`).
  - Normalized external URLs with WHATWG `Url::parse` (Punycode IDN hosts + UTF-8 percent-encoded paths/spaces) so Windows `rundll32` no longer mangles Unicode links; fixed UTF-16LE/BE double BOM sniffing (`decode_without_bom_handling`), atomic temp file handle release before `fs::rename` with PID+counter unique names, UTF-8 BOM stripping in `.gitignore`, and watcher `.gitignore` filtering inside ignored directories plus non-blocking `stop_flag` shutdown outside the mutex.
- **Core State, CSV, JSON, YAML & Demo Fixes**:
  - Updated `tabsRef.current` synchronously before `setTabs` to eliminate React 18 deferred-updater races in `Ctrl+S` CSV Formula Bar flushes, concurrent save dedup, and Windows case-insensitive tab activation; fixed the optimistic CSV cache key mismatch for auto-detected `≥200 KB` CSV files.
  - Fixed multi-row paste order on sorted CSV grids, cleared AG Grid filter/sort/selection on Excel sheet switch, enabled `maxNumConditions: 3` so Group By `∅ (NULL / Empty)` retains `\\N` rows, and synchronized hidden column keys across delete/move/split/merge plus Undo/Redo.
  - Fixed YAML inline `#` comments on mapping keys/sequence items and leading-space array multiline indentation round-trips, JSON Schema autocomplete forward-scan quote parity (including unclosed strings before newlines), nullable nested schema merging (`properties`/`items`/`required`) in `generateJsonSchemaFromSample`, `demoWorkspace` folder rename & non-empty folder deletion, mixed Windows `\\?\` verbatim slicing in `rewriteMovedPath`, `docs.yml` shared `src/lib/` paths, and deterministic SSR `toLocaleString("en-US")` in `ThemeWidthPreview`.

---

## v0.13.1 (2026-12-12)

### 🎨 Experience & Polish
- **Desktop Security & Startup Hardening**: Added a strict Content Security Policy (CSP) to production Tauri builds; added cold-launch CLI support for folders and multiple files, targeted single-instance routing to surviving `editor-*` windows, and prevented fresh desktop installs from falsely showing the post-update What's New dialog.
- **Modal Focus, Input & Compact-Window Polish**: Modals now take focus on mount so background tree/editor shortcuts never fire behind dialogs; font size & line height inputs in Settings allow free typing before clamping on blur/Enter; the `⋯` document menu scrolls cleanly on compact windows (`540–740px`); fixed nested inline code inside bold text in `WhatsNewModal` and undefined CSS tokens/button classes.
- **Docs Interactive Components Sync**: `JsonPathPlayground` now shares Folio's zero-dependency JSONPath engine directly (supporting `$..field`, `[0:2]`, `[?(...)]`, and Unicode keys), and `ThemeWidthPreview` uses scoped theme syntax tokens for reliable contrast across site light/dark modes.

### 🐛 Bug Fixes
- **Data Safety & Core Editors**:
  - Removed automatic `JSON.parse/stringify` on file open, session restore, and hot reload to preserve 64-bit Snowflake IDs and CRLF line endings verbatim; enforced safe-integer guards in JSON Table & Tree editors.
  - Decoupled CodeMirror external sync in Markdown & Plain Text editors to prevent typing rollback/cursor jumps, and raised Markdown `Ctrl+I`, `Tab`, and list Enter continuation to `Prec.high`.
  - Fixed `RangeError` stack overflow on ≥130k-row CSVs in `parseCsvTable` and uncaught fallback hangs in `csvAsync`; fixed ≥200 KB CSV optimistic cache invalidation on header/delimiter/locale changes & Text-to-Table switches; fixed Formula Bar blur overwriting newly focused cells and premature blur on multiline expand.
  - Fixed `saveTabByPath` 3+ concurrent save races and swallowed errors when `Ctrl+S` waited on a failed silent auto-save; preserved dirty tabs opened during async session restore; prevented silent startup update checks from clobbering active manual checks or closing discovered updates; removed the 1,000-key collision cap in `incrementSmartTokenBigInt`.
- **Rust Backend, Encodings & Cross-Platform Paths**:
  - Guarded workspace scans, global search, and image discovery with max depth (`64`), canonicalized visited-set cycle detection, root boundary checks, and symlink skipping.
  - Legacy encodings (`GB18030`, `Shift_JIS`, `EUC-KR`) now report unmappable characters clearly instead of silently writing `&#NNNNN;` entities; added `UTF-16BE` to the Status Bar encoding switcher.
  - Fixed Windows watcher UTF-8 slice panics on case-length-changing Unicode (`İ` / `K`), escaped `.gitignore` `\#` / `\!` rules, and Windows UNC (`\\server\share`, `\\?\UNC\`) / POSIX prefix preservation plus case-insensitive deduplication.
- **Search, Diff, Format Workbenches & Overlays**:
  - Supported zero-length regex anchors (`^`, `$`, `^$`) cleanly across LF and CRLF without phantom `\r|\n` matches; fixed selection-scoped boundary matching, in-memory Replace-in-Files for dirty tabs, and full option/filter staleness checks in `SearchModal`.
  - Upgraded large-file side-by-side Diff (>1,227 lines) with Patience unique-line anchoring so unchanged middle lines are never misclassified as modified.
  - Fixed YAML block-scalar round-trips (`|`, `|-`, `|+`, `>`, `- |-`, leading-space indent indicators), JSONC unterminated block comments & `tsconfig.json` status validation, multiline/mid-field Rainbow CSV quotes, Markdown 4-backtick fences/tables/Pangu/TOC/Mermaid `<style>` scoping, OOXML namespace prefixes & SQL escaping (`\\`, `IS NULL`), Godot BBCode parity & failed CSV translation modal preservation, IndexedDB `tx.onabort` handling, Windows double-click maximize cancellation on drag regions, popover capture `Escape` yielding to foreground modals, `Ctrl+P` IME composition guard, and shortcut recorder filtering for `AltGraph`/`Process`/`Dead`.

---

## v0.13.0 (2026-12-11)

### ✨ New Features
- **Text, Log & Config Pro Workbench (Notepad++ Tools + Dual Analyze View)**:
  - **CodeMirror 6 & Multi-Format Highlighting**: Expanded native support to `.txt`, `.log`, `.ini`, `.cfg`, `.conf`, `.properties`, `.env`, `.env.*`, and `.sql` with live syntax highlighting, `Ctrl+D` multi-cursor selection, and `Alt+Drag` column block editing.
  - **Notepad++ Line Toolbox, Bookmarks & Global Go-to-Line**: Added blank-line cleanup, trim, deduplicate (keep first / keep duplicates only), lexicographic/natural/length/reverse sorting, batch prefix/suffix (SQL/JSON/List presets), join/split lines, case transforms, gutter line bookmarks (`Ctrl+F2` / `F2` / `Shift+F2` + copy/delete/keep bookmarked lines), and cross-editor `Ctrl+G` Go-to-Line (`line:col`).
  - **Analyze / Read Second View**: Added **Log Filter** (include/exclude, regex, context lines, severity badges, 1-click Java stack-trace folding, and `Tail -f` live follow), **Long-Form Reader** (auto chapter outline), and **KV Config Inspector** (auto-decodes Java `.properties` `\uXXXX` Unicode escapes with click-to-jump).
- **Cross-Editor Foundation & Unified Find/Replace**:
  - **Status Bar `Ln X, Col Y` & `CRLF / LF` Converter**: Clickable cursor position opens `Ctrl+G`, plus 1-click line-ending conversion and shared source editor preferences in Settings (Word Wrap `Alt+Z`, Show Whitespace, 2/4-space Tab Size).
  - **Unified `Ctrl+F` Highlights & Workspace Replace-in-Files**: Added Whole Word (`ab`), Replace-in-Selection, persistent CodeMirror all-match highlights, JSON Tree/Table `Ctrl+F` bridge, and workspace-wide Replace-in-Files in `Ctrl+Shift+F` (preserving encodings & local history snapshots).
- **Markdown, JSON & CSV Pro Upgrades**:
  - **Markdown**: Block-level `data-source-line` scroll sync & preview double-click jump to source, `/` Slash Commands, selection Bubble Menu, Typewriter centered scroll mode, and configurable image asset subfolder (including nested paths).
  - **JSON**: Array item reorder (`↑`/`↓`) in Tree View, async Web Worker parsing for ≥ 400 KB files, format-selection-only, **JSON ⇄ YAML & JSON ⇄ URL QueryString** converter modal, and export JSONPath result as JSON.
  - **CSV / Excel**: **8-Color Rainbow CSV Text View** (RFC 4180 quote-aware with live active column header bar), Excel-style Formula/Cell Bar (auto-expanding multiline protection), **Group By** aggregation modal (count/ratio/sum/avg with 1-click column filtering), and `.xlsx` sheet add, double-click rename, duplicate, and delete.
- **4-Language Interactive Welcome Sample Sandbox**:
  - Upgraded the 4 Welcome format cards into clickable **Sample** entry points opening an in-memory playground (`welcome.md`, `dialogue.json`, `showcase.csv`, `server.log`, `app.properties`) localized dynamically across Chinese, English, Japanese, and Korean without touching local disk or polluting recent history.

### 🎨 Experience & Polish
- **Code-Splitting & Documentation Sync**: Dynamically loaded shared CodeMirror search highlight dispatch to keep startup lean; updated the in-app Shortcuts cheatsheet, 100% 4-language UI dictionaries, 4-language online manuals, and repository READMEs.

### 🐛 Bug Fixes
- **Comprehensive Audit & Hardening**: Fixed CRLF offset mapping across CodeMirror highlights/selection/EOL preservation, encoding-safe Replace-in-Files with watcher suppression, `only-duplicates` zero-match safeguard, large-JSON read-only loading guard, CSV Group By modal styling & exact column filtering, multiline Formula Bar newline preservation, React 18 `.xlsx` sheet CRUD feedback & case-only rename, nested Markdown image directories in Rust, and async `ViewPlugin` cursor initialization.

---

## v0.12.0 (2026-12-11)

### ✨ New Features
- **Cross-Format Foundation (Local History, Large-File Protection & Expanded Formats)**:
  - **Local History Snapshots**: Automatically records up to 30 IndexedDB snapshots per file on save, with a timeline diff viewer and 1-click rollback in the document `⋯` menu.
  - **Large-File Guards & CSV Web Worker**: Parses CSV files ≥ 200 KB off the main thread via Web Worker and enables Fast Mode (> 50k rows) with incremental patch undo/redo.
  - **Expanded Native Formats**: Added native multi-sheet `.xlsx` read/write, `.tsv` auto-tab parsing, `.jsonc` (comments & trailing commas), and `.jsonl / .ndjson` line-delimited JSON streams.
- **CSV & Excel Pro Enhancements**:
  - **Multi-Sheet `.xlsx` Editing & Export**: Switch sheets, edit cells in place with per-sheet dirty tracking, save directly back to `.xlsx`, or export any CSV to `.xlsx`.
  - **Excel-Style Productivity**: Added `Ctrl+D` Fill Down across selections, per-sheet persisted column widths, 1-click SQL `IN (...)` list generation, and live multi-cell selection sum/avg.
- **JSON Reverse Codegen & Remote Schema**:
  - **5-in-1 Code & Schema Generation**: Infer **JSON Schema**, **TypeScript `interface`**, and **Godot GDScript `class`** directly from any JSON payload alongside Java 17 `record` and Lombok `@Data`.
  - **Optional Remote HTTPS `$schema` Caching**: Opt-in remote `$schema` loading with local cache (auto-upgrading canonical `http://json-schema.org/` URLs) plus full `.jsonc` / `.jsonl` support across diagnostics, Code, Tree, and Table views.
- **Markdown Knowledge Network, Table Workbench & Multi-Platform Rich Text**:
  - **WikiLinks (`[[Note]]` / `[[Note#Heading]]`), Path Autocomplete & Backlinks**: Live `[[` and `](` completions for workspace notes, headings, and images, paired with an interactive Backlinks panel.
  - **1-Click `[[TOC]]` & Workspace Health Audit**: Insert/update headings TOC and scan across the entire workspace for broken links, invalid anchors, missing images, and orphan image assets.
  - **Visual GFM Table Toolbar**: Floating row/column/alignment/format controls whenever the cursor enters a Markdown table, plus a grid modal to insert new tables.
  - **Rich-Text Copy Presets & Mermaid Lightbox Export**: Added Tech / WeChat / Feishu rich-text copy presets, dedicated Mermaid zoom lightbox, and 1-click SVG / high-DPI PNG export.

### 🎨 Experience & Architecture
- **Dynamic Docs Versioning & 4-Language Manual Overhaul**: `docs-site` now reads the root `package.json` version automatically at build time with refreshed 4-language landing highlights, Shortcut Explorer (`JSON & CSV Workbench` category), and format guides.
- **Codebase Cleanup & Smaller Bundle**: Extracted shared core utilities (`agGridTheme`, `jsonShared`, `bbcode`, `markdownCore`), App hooks, and 5 modular editor stylesheets; reduced the main entry bundle to **`490.37 kB`** with zero Vite warnings.

### 🐛 Bug Fixes
- **Core & Rust Hardening**: Fixed multi-sheet `.xlsx` dirty-state loss on sheet switch, Windows drive-root path resolution, case-only renames, multi-encoding workspace search, and cleared all Rust `cargo clippy --all-targets` warnings.
- **CSV / Excel / JSON Edge Cases**: Fixed OOXML self-closing tags, Japanese `<rPh>` phonetic runs, colored number formats misread as dates, filtered-view edits/Fill Down/2D paste alignment, recursive `$ref` loops, 64-bit Snowflake BigInt precision, and JSON tree disk-read storms.
- **Markdown / Mermaid / Export**: Preserved Windows CRLF on open, fixed `## C#` heading slug stripping, resolved Mermaid `<foreignObject>` PNG canvas taint, and preserved GFM table alignment on export.

---

## v0.11.0 (2026-12-11)

### ✨ New Features
- **6-Module CSV Pro Workbench (SQL / Godot / Excel)**:
  - **Native Multi-Encoding Engine (`encoding_rs`) & Delimiter Switching**: Rust backend now auto-detects and saves `UTF-8`, `UTF-8 BOM (Excel)`, `GB18030 / GBK`, `Shift-JIS`, `EUC-KR`, and `UTF-16 LE` (using CJK frequency scoring to distinguish GBK Chinese from EUC-KR Korean accurately). Click the encoding pill in the status bar to switch save encoding cleanly, or switch/convert `,` / `\t` / `;` / `|` delimiters directly in the CSV toolbar.
  - **Excel-Grade Structure Editing & 2D Clipboard Interop**: Added a **Columns** manager (add, rename, delete, reorder, show/hide, freeze first 0–3 columns), pinned `#` row numbers, Insert Row Above, Smart Clone Row (auto-increments `1001 → 1002`, `DLG_010 → DLG_020` avoiding collisions), a multiline cell editor modal with **live Godot BBCode preview** and placeholder/tag stats, dedicated `Ctrl+Z / Ctrl+Y` table undo/redo, **2D `Ctrl+V` paste from Excel / WPS** (anchored at the focused cell with auto-expanding rows/columns), and **Copy TSV** back to spreadsheets.
  - **Godot Localization QA Dashboard**: Automatically detects `keys / id / code` + language columns (`zh / en / ja / ko`, etc.) with manual toggle support, displaying per-language completion percentages, **All / Missing / Issues** quick filters, and cell highlights/tooltips for duplicate keys, placeholder mismatches (`{0}`, `%s`, `{player}`), unclosed Godot BBCode tags, and custom max-length overflows.
  - **SQL Inspection & Batch Data Cleaning Toolbox**: Added semantic `NULL / \N / ∅` cell pills, numeric right-alignment with 16–20 digit Java Snowflake ID precision protection, active-column **Highlight Duplicates** & **Highlight Empty** toggles, plus a **Clean** modal supporting regex find/replace, fill-empty-only, scoped to all/filtered rows, deduplication by column, whitespace trimming, empty-row removal, case/affix transforms, and column split/merge.
  - **Multi-Format Export (SQL / JSON / Markdown / Excel BOM)**: Added an **Export** modal with live preview, copy, and file save for **SQL `INSERT`** (typed literals + Snowflake IDs + `NULL`), **SQL `UPDATE`** (matched by primary key), **JSON** (object array or keyed dict preserving 16–20 digit IDs as strings), **Markdown Table**, and **Excel UTF-8 BOM CSV** (all rows or filtered rows).
  - **Table-Level CSV Cell Diff in Split Compare**: When comparing two `.csv` tabs side by side, switch to **Table Diff** to align by auto-detected primary key column or row index, inspect added/removed columns & rows and inline `old → new` cell changes, filter **Diff Only**, and jump across diffs with **Previous / Next Change**.

### 🎨 Experience & Polish
- **100% 4-Language Parity & Manual Sync**: Added 104 new CSV Workbench UI keys synchronized across Chinese, English, Japanese, and Korean; updated all 4 language CSV manuals and repository READMEs while keeping the main entry bundle under 500 KB.

---

## v0.10.0 (2026-12-11)

### ✨ New Features
- **CodeMirror 6 Markdown Source Editor**:
  - Upgraded the Markdown source editor to **CodeMirror 6** with full **GFM syntax highlighting** tuned for Pure White, Warm Paper, and Deep Dark themes.
  - Added interactive **section folding for Markdown headings, fenced code blocks, blockquotes, and GFM tables** alongside Fold All / Unfold All toolbar buttons, toggleable line numbers, and Word Wrap.
  - All formatting toolbar buttons, writing shortcuts (`Ctrl+B / I / K / Shift+X / Tab / Enter`), and clipboard image pastes dispatch minimal-diff CodeMirror transactions with native `Ctrl+Z / Ctrl+Y` history—lazy-loaded with zero impact on the `< 500 KB` main entry bundle.
- **Full External JSON `$schema` Validation, Hover Docs & Autocomplete**:
  - Automatically resolves local `"$schema"` declarations and adds a **`Schema`** status button & picker in the JSON toolbar for 1-click workspace `.schema.json` or local file binding (remembered per file).
  - Built-in JSON Schema Draft-07 / 2020-12 engine (`$ref` / `$defs` / `definitions`, `type`, `required`, `properties`, `patternProperties`, `additionalProperties`, `enum`, `const`, numeric/string/array/object constraints, `allOf / anyOf / oneOf / not`) with exact source wavy underlines and a clickable **Previous / Next Issue** diagnostics bar.
  - Added schema-driven **property key & value autocomplete** (required priority, smart default snippets, `enum / const / boolean / null`) and **hover documentation tooltips** showing field `title`, type, required badge, enum options, default value, and `description`.

### 🎨 Experience & Fixes
- **Persistent Pinned Tabs Across Restarts**: Workspace session snapshots now save and restore `pinnedPaths`, keeping pinned tabs grouped on the left across launches; fixed a startup `rootRef` race condition during fast session restoration.
- **Synced All 4 Repository READMEs**: Updated `README.md`, `README.en.md`, `README.ja.md`, and `README.ko.md` with v0.8.0–v0.10.0 capabilities and installer links; added 34 new Schema strings with 100% 4-language parity.

---

## v0.9.0 (2026-12-10)

### ✨ New Features
- **Windows Single Instance & Associated Files Open in New Tabs**: Integrated `tauri-plugin-single-instance` so double-clicking associated `.md / .json / .csv / .txt` files from Explorer wakes and focuses your existing Folio window and opens the file straight into a new tab (with safe saving even for files outside the current workspace).
- **Upgraded Markdown Source Editor**:
  - Added a sleek source formatting toolbar (Heading, Bold, Italic, Strikethrough, Inline Code, Blockquote, Bullet List, Task List, Link, Code Block, Table) plus toggleable synchronized line-number gutter and Word Wrap switch.
  - Rebuilt formatting edits using minimal-diff `execCommand("insertText")` backed by a per-file undo/redo history stack (`Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z`) so formatting never breaks undo history.
- **Side-by-Side Line Diff Mode in Split Compare**:
  - Added a **Line Diff** toggle for all file formats (`.md / .json / .csv / .txt`) highlighting added, removed, and modified lines side by side.
  - Added **Previous / Next Change** hunk navigation (`1 / N`), a **Diff Only** filter, and enabled Split Compare directly from `.json / .csv / .txt` tab context menus.
- **Tab Drag-to-Reorder & Pin Tab**: Drag tabs horizontally to reorder with a crisp accent drop indicator, and pin important tabs via the tab context menu or pin icon so they stay grouped on the left and are protected from middle-click close and **Close Others**.
- **Welcome "Open File" & Recent Files View**: Added **Open File…** to the Welcome view and Main Menu to open standalone documents without loading an entire workspace, and upgraded the Recent card into a **Folders / Documents** segmented view.
- **Zen Focus Mode (`F11`) & Live Selection Word/Line Count**:
  - Press `F11` (or toggle in the `⋯` Document Menu) to hide all chrome and enter fullscreen distraction-free reading/writing, exiting anytime via `F11`, `Esc`, or the subtle top-right floating pill.
  - Selecting text in any editor or reader view now displays a live selection stats pill in the status bar showing selected lines, characters, and CJK + Latin word counts.
- **Automatic OS Language Detection & Markdown GitHub Alerts / Footnotes**:
  - Automatically matches the user's operating system language (`zh-CN / en-US / ja-JP / ko-KR`) on first launch.
  - Added theme-aware GitHub Alerts (`> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!CAUTION]`) and styled GFM Footnotes (`[^1]`) with smooth bidirectional anchor jumping.

### ⚡ Performance & Polish
- **69% Smaller Main Entry Bundle (< 500 KB)**: Lazy-loaded `MarkdownEditor`, `SplitCompareView`, `JsonTreeView`, and `QuickOpenModal`, removed eager CodeMirror imports from the entry bundle, and narrowed `highlight.js` to a curated 22-language set—shrinking the main entry chunk from `1,561 KB` down to `484 KB` (`175 KB` gzip).
- Synchronized all new UI strings across Chinese, English, Japanese, and Korean with 100% automated key/placeholder parity.

---

## v0.8.0 (2026-12-10)

### ✨ New Features
- **Java & Godot Dual-Purpose JSON Workbench (Code / Tree / Table 3-View Suite)**:
  - **Pro Source View**: Live syntax diagnostics with wavy underlines and clickable `Line X, Col Y` banners, sticky JSONPath breadcrumbs with jump & copy, viewport-fast 2-space indent guides, `1 / 2 / 3 / Expand` depth folding, and a **Smart Tools** menu (Recursive Key Sort, Redis 1–5 Layer Smart Unescape & Format, Minify & Escape for Redis, Dirty JSON5/Log Repair).
  - **Tree Smart Summaries & Semantic Chips**: Collapsed objects/arrays surface `id / code / speaker / name / title / type` and Elasticsearch `{ _id, _source }` summaries; 10/13-digit Unix timestamp translation chips (click for local time, `Shift+Click` for ISO-8601); `#hex` color swatches with alpha-preserving picker; and an Embedded Escaped JSON Inspector modal supporting Save & Re-escape or Unwrap as Native JSON.
  - **Godot Dialogue Tree ↔ Localization CSV Mapping & Node Jump**: Workspace-persisted single/multi-CSV & folder aggregation with cross-file duplicate `code` conflict warnings; inline **Godot BBCode dual-mode dialogue bubbles** (rendered styles, effect badges, variable chips, unclosed tag validation); missing translation & dead-code alerts with inline multi-language write-back to the exact source CSV (syncing open CSV tabs); plus automatic dialogue node ID **`↗ Jump`**, back-navigation history, broken-ref/orphan detection, and an interactive **Playtest** modal.
  - **In-Place Visual Tree Editor**: One-click boolean toggles, inline typed editing (`str / num / bool / null / {} / []`), inline key rename, add field, smart skeleton array append, smart node duplication (`1001 → 1002`, `DLG_010 → DLG_020`), delete node, and dedicated `Ctrl+Z / Ctrl+Y` undo/redo history.
  - **New JSON Table View (AG Grid)**: Lazy-loaded spreadsheet mode automatically unwrapping Elasticsearch `hits.hits[*]._source`, object arrays, and homogeneous keyed dictionaries (pinned editable `Key` first column) with nested sub-table selector, strict type-preserving edits, nested JSON cell modal, row add/duplicate/delete, and column statistics.
  - **Java Entity Generator & Structured JSON Diff**: One-click Lombok `@Data` / Java 17 `record` / Plain POJO generation supporting Fastjson2/Fastjson `@JSONField`, Jackson `@JsonProperty`, camelCase conversion, `Long`/`BigDecimal`, and nested static classes; Split Compare gains a **JSON Diff** mode ignoring key order & whitespace.
  - **Zero-Config Structural Anomaly Detection**: Automatically flags minority type drift and likely typo keys across arrays and homogeneous dictionaries with one-click key auto-rename.

### 🎨 Experience & Polish
- Synchronized all 142 new JSON Workbench strings across Chinese, English, Japanese, and Korean with 100% automated parity verification, and updated all 4 language JSON Workbench guides.

---

## v0.7.1 (2026-12-10)

### ✨ New Features
- **Full 4-Language Localization (Chinese / English / Japanese / Korean)**:
  - Added complete native **Japanese (`ja-JP`)** and **Korean (`ko-KR`)** UI dictionaries across all 418 interface keys with automated 100% key and placeholder parity checks; upgraded **Preferences → General → Interface Language** to a 4-way segmented selector and updated the sidebar and status bar quick language toggles.
  - Localized headerless CSV column names, exported standalone HTML `<html lang>` attributes, and Markdown reading-time estimation (expanded to count Japanese Kana and Korean Hangul).
- **Reading Zoom Slider Popover & `Ctrl + Mouse Wheel` Support**:
  - Expanded body-only zoom range to **`60%–200%`** and added native `Ctrl + Mouse Wheel` and touchpad pinch-to-zoom support with direction-flip reset and an anti-overshoot accumulator (intercepting native WebView2 full-page zoom while gracefully yielding to the fullscreen Image Lightbox and modals).
  - Kept the zoom percentage pill permanently accessible in the bottom-right status bar: **single-click** opens an upward slider popover with a magnetic `100%` center detent (`5%` step) and `80% / 100% / 125% / 150%` quick presets; **double-click** resets immediately to `100%`. Synced the same slider into the `⋯` Document Menu.
  - Extended smooth `--content-zoom` scaling to JSON Tree row heights and CSV AG Grid row/header heights for seamless zoom across all four formats.
- **Multilingual Interactive User Manual & In-App Manual Links**:
  - Added **User Manual** entry points in the Main Menu, `⋯` Document Menu, and `Ctrl+/` Shortcuts Modal, automatically opening the online manual matching the user's active app language (https://silen2.github.io/folio/).
  - Launched the 4-language VitePress interactive documentation site and 4-language repository READMEs (`README.md`, `README.en.md`, `README.ja.md`, `README.ko.md`).

---

## v0.7.0 (2026-12-09)

### ✨ New Features
- **Silent Auto-Updates, Background Checks & Post-Update "What's New" Dialog**:
  - Upgraded the Windows updater to `quiet` silent installation mode locked to `currentUser`, eliminating manual installer wizard steps; automatically checks open tabs for unsaved changes before restarting so drafts are never lost.
  - Added silent background update checks 3 seconds after launch (toggleable under **Preferences → General**), displaying a subtle `↑ vX.Y.Z` badge on the header and Welcome screen when a new version is found, with download progress, release-note preview, and a **What's New** button in Settings.
  - Added an automatic post-update **What's New** dialog on first launch after upgrading (showing the `vOld → vNew` badge and categorized highlights), alongside a **Restore Previous Session on Launch** option to reopen your previous workspace and tabs automatically.
- **Local Markdown Image Preview & Fullscreen Zoom Lightbox**: Added workspace-jailed secure image reading in the Rust backend (`20 MB` per-image limit) so Markdown Preview and Split View Compare render local relative and workspace paths automatically; click any image to open a fullscreen lightbox with smooth `50%–400%` zooming via mouse wheel, `+`/`-`, `0`, and double-click.
- **Multi-Format Export & Copy as Rich Text**: Added an **Export & Share** group inside the top-right `⋯` Document Menu supporting **Print / Export PDF** (with dedicated clean `@media print` styling), **Export Standalone HTML…** (bundling theme tokens and inline images for offline viewing), and **Copy as Rich Text** for direct pasting into Feishu, Notion, WeChat, or email clients.
- **Interactive Markdown Task Lists & YAML Frontmatter Cards**: Click `- [ ]` / `- [x]` checkboxes directly in Preview mode to toggle and write changes cleanly back to source; YAML Frontmatter at the top of Markdown files renders as a collapsible Document Properties card without polluting the Outline TOC.
- **Markdown Writing Shortcuts & Auto-Save Clipboard Screenshots**: Added source-editor shortcuts `Ctrl+B` (Bold), `Ctrl+I` (Italic), `Ctrl+K` (Link), `Ctrl+Shift+X` (Strikethrough), `` Ctrl+` `` (Inline Code), `Tab / Shift+Tab` multi-line indentation, and smart `Enter` list continuation for bullet, numbered, and task lists; pressing `Ctrl+V` with a clipboard image saves it automatically to `./assets/image-*.png` and inserts relative Markdown image syntax.
- **Windows File Associations**: Installer automatically registers `.md`, `.json`, `.csv`, and `.txt` file associations for File Explorer "Open with" and double-click launching.
- **Starred Documents, File Explorer Reveal & Path Copying**: Added **Reveal in File Explorer**, **Copy Full Path**, **Copy Relative Path**, and **Star Document / Remove Star** to both file-tree and tab context menus, plus a collapsible **Starred** section at the top of the sidebar that automatically syncs on file renames and deletions.
- **Lightweight JSON / CSV Analytics & Export**:
  - Added a real-time **Column Statistics** bar to CSV tables (filtered rows, non-empty, unique, numeric sum / avg / min / max) plus **Export CSV** for the currently filtered visible rows.
  - Added live **JSONPath queries** (e.g., `$.items[*].name`) with a match results bar in JSON Tree View, plus 1-click **Export CSV** for JSON object arrays.

### 🎨 Experience & Visual Polish
- **Smooth Sidebar & Outline Drawer Animations**: Replaced abrupt show/hide toggles with fixed-inner-width sliding drawers (zero text reflow), switching automatically to zero-latency responsiveness during drag resize while honoring `prefers-reduced-motion`.
- **Liquid Segmented Controls**: Upgraded all 8 segmented controls across the app (view modes, welcome tabs, sidebar filters, settings theme and language pickers, etc.) with GPU-accelerated sliding indicators.
- **Semantic Button Micro-Interactions & Directional Popovers**: Added crisp GPU `transform` micro-animations to gear, plus, back/forward, sidebar toggle, star, pin, locate, and copy-success controls; main menu, `⋯` menu, context menus, find bar, `Ctrl+P`, `Ctrl+Shift+F`, and centered modals now animate smoothly from their anchor direction.
- **Smooth Theme Transitions & Lightweight Tab Entrance**: Switching between Pure White, Warm Paper, and Deep Dark transitions softly over 240ms with zero idle overhead; opening or switching tabs animates lightly without remounting CodeMirror or AG Grid instances.
- **Top Markdown Reading Progress Bar**: Added a `2px` themed gradient progress line at the top of long Markdown views driven directly via `transform: scaleX` for zero React re-renders while scrolling; automatically hidden on short documents and print views.
- **Staggered Welcome Screen & Auto-Fading Scrollbars**: Added subtle staggered entrance animations and hover depth to Welcome cards and recent items; scrollbars across reading views, sidebar, and modals stay transparent at rest and fade in softly on hover.

### 🐛 Bug Fixes
- Fixed external `http/https/mailto` links in Markdown Preview hijacking the desktop window instead of opening safely in the system default browser, and added smooth in-page scrolling for `#heading` anchors.
- Fixed an async race where switching tabs while pasting a clipboard screenshot could insert the image link into the wrong document.
- Fixed IME composition confirmation (`Enter`) inadvertently triggering Markdown list auto-continuation.
- Fixed the CSV bottom Column Statistics bar not refreshing immediately after typing into the top quick filter.
- Fixed an async race condition when manually switching workspaces during startup session restore, and ensured deleted stale tabs are pruned reliably.
- Fixed a passive event listener warning triggered during wheel zooming in the fullscreen image lightbox.
- Fixed local Windows dev `vite.config.ts` host binding and stale `vite.config.js` conflicts from `tsc -b`, and cleaned up Rust non-test `dead_code` warnings.

---

## v0.6.0 (2026-12-07)

### ✨ New Features
- **Real-Time File Watcher & Safe Hot Reload**: Added a Rust `notify` workspace watcher with debouncing and atomic temp-file filtering; clean tabs reload external edits silently while dirty tabs and externally deleted files display a protective top banner to reload or keep your local draft.
- **Page Width Settings & `⋯` Document Menu**: Added the top-right `⋯` Document Menu featuring three visual page-width cards (**Default / Wide / Full**) that reflow live and stay synced with **Preferences → Appearance**.
- **Overhauled Search & Replace**:
  - Upgraded `Ctrl+F` / `Ctrl+H` to a floating top-right find/replace bar supporting **direct rendered highlights and smooth scrolling in Markdown Preview**, Match Case (`Aa`), Regular Expressions (`.*`), single replace, and Replace All.
  - Upgraded `Ctrl+Shift+F` workspace search into a dual-pane modal with collapsible file groups on the left and live context preview on the right (intelligently excerpting long lines around the match), plus `Aa` / `.*`, `MD / JSON / CSV / TXT` filters, and last-query persistence.
- **Upgraded Markdown Reading Experience**: Added lazy-loaded **Mermaid diagrams** (theme-synced with Diagram/Source toggle & copy), **KaTeX math** (inline `$...$` and block `$$...$$`), **syntax-highlighted code blocks** (bespoke palettes for Pure White, Warm Paper, and Deep Dark), and **Outline Scroll Spy**.
- **Body-Only Content Zoom & Always on Top**: Added `Ctrl+=` / `Ctrl+-` / `Ctrl+0` and `⋯` menu body-only zoom (`70%–180%`, keeping sidebar and chrome crisp) with a clickable status bar reset pill, plus an **Always on Top** toggle with a persistent topbar pin indicator.
- **Safe Deletion to System Recycle Bin**: File and folder deletions now move items safely to the OS Recycle Bin via the `trash` crate so deleted items can be restored anytime.
- **Context-Aware Ignore & `.gitignore` Parsing**: Skips `build / dist / target / out` only alongside code project manifests (`package.json`, `Cargo.toml`, `pom.xml`, etc.) so plain note folders are never hidden by mistake; supports hierarchical `.gitignore` rules (wildcards, directory patterns, anchored paths, and `!` negation).
- **Tab & Keyboard Productivity Upgrades**: Added `Ctrl+Shift+T` (Reopen Closed Tab, also in tab context menu), `Ctrl+1–9` direct tab jumping, full sidebar file tree keyboard navigation (`↑/↓/←/→/Enter/F2/Delete`), and the `Ctrl+/` in-app shortcut reference.
- **`Ctrl+P` Quick Open File**: Added fuzzy subsequence matching, Chinese Pinyin initials and full Pinyin search (`pinyin-pro`), and recent-first ranking.
- **Auto-Space CJK & Latin**: Added one-click CJK/Latin/number spacing inside the `⋯` menu for Markdown and Plain Text, safely skipping YAML Frontmatter, fenced code blocks, inline code, math formulas, and URLs.

### 🎨 Experience & Visual Polish
- **Sonner-Style Stacked Toasts**: Replaced truncating topbar status pills with compact bottom-right stacked toast notifications featuring `info / success / warning` icons, in-place deduplication, and click-to-dismiss.
- **Refined Popover Elevation**: Unified all dropdowns, context menus, find bars, and modals with crisp `0.5px` hairlines and layered ambient shadows tuned for all three themes.

### 🐛 Bug Fixes
- Fixed selected search results blending into the modal background under Pure White and Warm Paper themes.
- Fixed native event listener leaks caused by re-registering `onDragDropEvent` on file changes and missing unmount guards on `onResized`.
- Fixed Windows `\\?\` extended path prefix leaks in `rename_workspace_entry`, `startup_file`, and `resolve_drop_path`, as well as watcher ignore matching issues on mixed-case and UNC paths.
- Fixed nested `setState` side effects under React 18 StrictMode when swapping Split Compare panes or opening/closing tabs.
- Fixed out-of-order async overwrite races during workspace search, directory scanning, and file opening, as well as background shortcut bleed-through and duplicate modal stacking during blocking confirmation dialogs.
- Fixed missing validation/synchronization for open tabs inside renamed or deleted folders.
- Fixed WebView2 `<textarea>` selection not pre-filling `Ctrl+F`, `Escape` failing to close the find bar once focus left the input, and regex multiline anchors (`^`/`$`) plus lookbehind assertions failing during replacement.

---

## v0.5.0 (2026-11-29)

### ✨ New Features
- Added a tab context menu (**Split View Compare**, **Close Tab**, **Close Other Tabs**, **Close All Tabs**) and middle-click to close tabs.
- Added Chrome-style **Split View Compare** side-by-side reading mode with **Swap Left & Right** and **Sync Scroll** (disabling Editor and Split editing toggles during comparison).

---

## v0.4.1 (2026-11-29)

### 🐛 Bug Fixes & Improvements
- Fixed the top-right window close button becoming unresponsive after registering Tauri v2 `onCloseRequested` without the `core:window:allow-destroy` capability.
- Updated the Windows Apps & Features and installer description to reflect Folio's lightweight support for Markdown, plain text, CSV, and JSON.

---

## v0.4.0 (2026-11-29)

### ✨ New Features
- Rebranded as **Folio** with a refreshed modern ribbon `F` icon while preserving full backward compatibility with legacy local configuration files.
- Added startup and Welcome screen validation for recently opened folders, automatically removing missing paths and preventing broken workspace opens.
