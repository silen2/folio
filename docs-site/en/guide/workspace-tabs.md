# Workspace, Sidebar & Tabs

Folio is built around a focused single-window workspace paired with fast multi-tab navigation, while letting you spin up additional windows whenever you need to work across separate projects.

---

## Workspaces & Windows

### Single-Window Switching & Multi-Window Mode
- Opening a new folder from the Welcome screen or top-left **Main menu** smoothly switches the workspace **inside the current window**, avoiding clutter from stray windows.
- Need to compare two completely separate folders side by side? Choose **Open Folder in New Window…** in the Main menu to launch an independent workspace window.
- Both **Recent Workspaces** in the Main menu and **Recently Opened** on the Welcome screen verify paths on disk automatically and prune missing folders so you never hit dead-end errors.

### Drag-and-Drop Opening
Drag any folder or any of the 21 supported file formats (`.md`, `.markdown`, `.json`, `.jsonc`, `.jsonl`, `.ndjson`, `.csv`, `.tsv`, `.xlsx`, `.txt`, `.log`, `.yaml`, `.yml`, `.toml`, `.xml`, `.ini`, `.cfg`, `.conf`, `.properties`, `.env`, `.sql`) from Windows File Explorer directly into Folio:
- **Drop a folder**: Switches to and opens that folder as your workspace.
- **Drop a single file**: Opens its parent folder as the workspace and displays the file immediately.

### Restore Previous Session on Launch
Enabled by default under **Preferences → General → Restore Previous Session on Launch**:
- Reopening Folio (or relaunching after an update) automatically restores your last main workspace, open tabs in order, and active document.
- If any previously open files were deleted while Folio was closed, Folio automatically removes stale tabs without freezing or throwing errors.

---

## Sidebar & File Tree

Press <kbd>Ctrl+B</kbd> (or click the sidebar button in the top bar) to smoothly collapse or expand the sidebar drawer. Drag its right edge to resize freely—resizing automatically switches to zero-latency tracking.

### Toolbar & Format Filters
- **Back / Forward**: Step backward and forward through recently viewed files just like a web browser.
- **Locate active file**: Click the locate icon to expand parent folders and scroll directly to the active tab's file in the tree.
- **Visible File Types**: Toggle any of the 4 categories (**Markdown / JSON / Text & Logs / Tables & Excel**) at once, or click a category row to expand and pick individual extensions across all 21 supported formats (including `.yaml`, `.yml`, `.toml`, `.xml`, with tri-state parent checkboxes and a one-click **Select all** reset).

### Starred Documents
Keep daily index pages, weekly report templates, or key config files pinned to the top:
- Right-click any file in the tree or any tab in the tab bar and select **Star Document** (or toggle the star icon).
- A collapsible **Starred** section appears at the top of the sidebar for instant one-click access.
- When a starred file is **renamed or deleted**, Folio automatically updates its path or removes it so your favorites never go stale.

### Context Menu, File Explorer & Recycle Bin
Right-click any node in the file tree (or click the hover `⋯` button):

| Action | Description |
| --- | --- |
| **New File or Folder (with Templates)** | Safely creates a new document or subfolder inside the workspace, with 10+ built-in Markdown / JSON / CSV / YAML / TOML / XML / `.env` templates, automatic extension completion, date placeholders, and **Save Current Document as Template** |
| **Rename (<kbd>F2</kbd>)** | Renames the file or folder and updates all affected open tabs and starred entries automatically |
| **Reveal in File Explorer** | Opens Windows File Explorer and highlights the item (fully supports Unicode names and spaces) |
| **Copy Full Path / Copy Relative Path** | Copies either the absolute disk path or the workspace-relative path for quick references and sharing |
| **Delete (<kbd>Delete</kbd>)** | Moves the item to the **Windows Recycle Bin** after confirmation—never irreversible hard deletion |

### Full Keyboard Navigation
Once the sidebar has focus, you can manage your entire file tree without leaving the keyboard:
- <kbd>↑</kbd> / <kbd>↓</kbd>: Move selection focus up or down
- <kbd>→</kbd> / <kbd>←</kbd>: Expand or collapse a folder (or jump to its parent folder)
- <kbd>Enter</kbd>: Open the selected file or toggle folder expansion
- <kbd>F2</kbd>: Rename the selected item
- <kbd>Delete</kbd>: Move the selected item to the Recycle Bin

---

## Smart Ignore & `.gitignore`

To keep `node_modules` and build artifacts from burying your notes, Folio includes a **context-aware ignore engine**:

- Common noise directories (such as `.git`, `node_modules`, and `__pycache__`) are skipped automatically.
- **Safe for plain note folders**: Build directories (`build`, `dist`, `target`, `out`) are only ignored when a code project manifest (such as `package.json`, `Cargo.toml`, `pom.xml`, `pyproject.toml`, or `go.mod`) exists alongside them. If your personal notes folder happens to contain a folder named `build` or `out`, it stays visible.
- **Native hierarchical `.gitignore` parsing**: Supports wildcards, directory-only patterns (`logs/`), anchored paths (`/temp`), and `!` negation rules.

---

## Live File Watcher & Safe Hot Reload

Folio runs a Rust `notify` watcher in the background with debouncing and atomic temp-file filtering:

- **Clean tabs (no unsaved edits)**: External changes made by Git branch switches, scripts, or external tools reload seamlessly without interrupting your reading.
- **Dirty tabs (unsaved edits)**: Folio never silently overwrites your draft. A clear banner appears at the top of the canvas letting you choose **Reload from Disk** or **Keep Mine**.
- **Externally deleted files**: A top banner notifies you right away so you can either save your in-memory content back to disk or close the tab.

---

## Tabs & Split View Compare

### Essential Tab Controls
- **Drag-to-Reorder & Pin Tab (v0.9.0)**: Drag tabs horizontally to rearrange them, and right-click → **Pin Tab** to keep essential tabs grouped on the left and protected from middle-click close and **Close Others**.
- **Single Instance & Welcome "Open File" (v0.9.0)**: Double-clicking associated files in Windows Explorer wakes your existing Folio window and opens them in a new tab; open standalone documents directly from the Welcome view or Main Menu and browse **Folders / Documents** history.
- **Zen Focus Mode (<kbd>F11</kbd>) & Live Selection Stats (v0.9.0)**: Press <kbd>F11</kbd> (or toggle in the `⋯` menu) to enter distraction-free fullscreen; selecting text shows live selected line, character, and word counts in the status bar.
- **Middle Click**: Click any unpinned tab with the mouse wheel button to close it immediately.
- **<kbd>Ctrl+W</kbd>**: Close the active tab (triggers an unsaved-changes guard if modified).
- **<kbd>Ctrl+Shift+T</kbd>**: Reopen recently closed tabs in reverse order (also available from the tab context menu).
- **<kbd>Ctrl+1</kbd> – <kbd>Ctrl+9</kbd>**: Jump directly to a tab by position.
- **<kbd>Ctrl+Tab</kbd> / <kbd>Ctrl+Shift+Tab</kbd>**: Cycle forward or backward through open tabs.
- **Tab context menu**: Includes **Split View Compare**, **Pin / Unpin Tab**, **Reveal in File Explorer**, **Copy Full Path**, **Copy Relative Path**, **Star Document**, **Close Tab**, **Close Other Tabs**, **Close All Tabs**, and **Reopen Closed Tab**.

### Chrome-Style Split View Compare, Drag Merge/Unsplit & 4-Format Diff Merge
Want to compare two versions of a Markdown spec, two JSON/INI/TOML configs, or two data files side by side?

1. **Three ways to start or exit**: Press <kbd>Ctrl+&#92;</kbd> (or run **Toggle Split Compare** in the Command Palette), right-click a tab → **Split View Compare**, or **drag one tab onto another** to merge them into a split pair; press <kbd>Ctrl+&#92;</kbd>, click `×`, or **drag a compared tab out of the group** to unsplit.
2. The canvas splits into side-by-side panes with:
   - **Line Diff & Hunk Merge**: Highlights added, removed, and changed lines across all formats with hunk navigation, **Diff Only**, and per-hunk **Use Left →** / **← Use Right** merge actions.
   - **JSON Structural Diff & Field Merge**: Key-order-insensitive JSONPath diff with per-field bidirectional adoption.
   - **Table Diff (CSV/TSV/Excel)**: Primary-key or row-number alignment with inline `old → new` highlights.
   - **Config Diff (`.ini` / `.properties` / `.env` / `.toml`)**: Structured `[section] + key` diff with `\uXXXX` Unicode decode toggle.
   - **Swap Left & Right**, **Sync Scroll**, and full local image & zoom lightbox support inside both panes.
3. While Split View Compare is active, Editor and Split editing toggles are disabled with a helpful hint and automatically return to normal once you exit comparison mode.
