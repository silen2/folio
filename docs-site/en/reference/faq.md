# Frequently Asked Questions (FAQ)

## Installation & Updates

### Why does "Check for updates" time out or fail to reach GitHub?
Open **Preferences (<kbd>Ctrl+,</kbd>) → General → App Updates** and enter your local proxy URL in **Update Proxy (Optional)** (for example, `http://127.0.0.1:7890`), then retry. When left blank, Folio follows your Windows system proxy automatically. See [Auto Updates & Proxy](/en/guide/updates-proxy) for details.

### Why did upgrading from `v0.6.0` to `v0.7.0` still show an installer progress bar?
Windows quiet installation (`quiet`) is triggered by the installer flags used by the **currently running** older build. Because `v0.6.0` used `passive` mode, upgrading from `0.6.0 → 0.7.0` is the final time you will see that progress bar. Once `v0.7.0` is installed, every future update runs silently in the background and relaunches automatically.

### Why doesn't the Windows installer ask for administrator privileges (UAC)?
Folio's Windows NSIS installer targets `currentUser` scope, allowing fast per-user installation without UAC prompts and ensuring silent background updates are never blocked by elevation dialogs.

---

## File Safety & Workspaces

### Can I recover a file after deleting it in the sidebar?
**Yes.** Since `v0.6.0`, deleting a file or folder in Folio moves it safely into the **Windows Recycle Bin** rather than permanently hard-deleting it. You can restore it from the Recycle Bin anytime.

### Why is a folder inside my workspace missing from the sidebar?
Folio automatically hides noisy directories (such as `.git`, `node_modules`, and `__pycache__`) as well as paths matched by `.gitignore` rules inside your directory tree. In addition, `build`, `dist`, `target`, and `out` are skipped when a code project manifest (`package.json`, `Cargo.toml`, `pom.xml`, `pyproject.toml`, `go.mod`, etc.) sits alongside them; plain note folders without project manifests keep those folder names visible.

### Does Folio ever upload my documents to the cloud?
**Never.** Folio is a strictly local desktop application—all file reads, image loading, search indexing, exports, and preferences stay entirely on your machine. Apart from checking GitHub Releases for updates (which you can disable anytime), there is zero telemetry or outbound data upload.

---

## Markdown, Images & Export

### Why aren't my local Markdown images showing up?
Check these three requirements:
1. The image path must live **inside your currently open workspace folder** (for sandbox security, Folio never reads arbitrary disk paths outside the active workspace).
2. Individual image files must be **`20 MB`** or smaller.
3. Prefer workspace-relative paths (such as `./assets/demo.png`), or press <kbd>Ctrl+V</kbd> in the Markdown source editor to let Folio save clipboard screenshots and insert the right relative link automatically.

### Why do external web links open in my browser instead of inside Folio?
This is intentional protection: external `http://`, `https://`, and `mailto:` links open in your **system default browser** or mail app so web pages never hijack the desktop editor window. Relative links to other `.md` files in your workspace and `#heading` in-page anchors continue to open and smooth-scroll right inside Folio.

### How do I remove browser date/URL headers and footers when exporting PDF?
Inside the system print preview dialog, expand **More settings** and uncheck **Headers and footers** before saving as PDF. Folio's built-in `@media print` stylesheet already removes sidebars, toolbars, buttons, and progress bars automatically for publication-clean pages.

---

## JSON & CSV

### Why does JSON "Export CSV" say the JSON is empty or cannot be converted?
JSON-to-CSV export works with these structures:
- A top-level array of objects: `[{"id": 1, "name": "A"}, {"id": 2, "name": "B"}]`
- A top-level wrapper object containing a primary array of objects: `{"code": 0, "data": [{"id": 1}, {"id": 2}]}`
- A single flat object or an array of primitive values

Empty arrays (`[]`) or empty objects (`{}`) contain no tabular rows to export.
