# Export, Sharing & Appearance

Folio pairs calm, eye-friendly reading comfort with effortless ways to share polished local documents with anyone.

---

## Live Preview: Themes, Page Width & Zoom

Click through the interactive simulator below to experience Folio's core reading controls right in your browser:

<ThemeWidthPreview />

---

## 1. Export & Share (`⋯` Document Menu)

Open any Markdown document and click the top-right **`⋯` Document Menu** to access the **Export & Share** section:

| Export Option | Best For | Details |
| --- | --- | --- |
| **Print / Export PDF** | Archiving, formal handoffs, paper printing | Opens the system print dialog (choose "Save as PDF"); includes dedicated `@media print` styling that automatically hides sidebars, topbars, progress bars, buttons, and find bars while preserving clean prose, code blocks, and math formulas |
| **Export Standalone HTML…** | Sending to teammates without Folio to open in any browser | Prompts to save a single self-contained `.html` file that bundles current theme color tokens, typography CSS, and loaded inline images—100% offline-ready |
| **Copy as Rich Text** | Pasting into Feishu, Notion, WeChat, or email clients | Writes both formatted rich text and plain text to the clipboard, preserving heading hierarchy, bold/italic styles, lists, tables, and code blocks |

::: info JSON & CSV Export Support
Beyond Markdown's export menu:
- **JSON View** lets you convert JSON object arrays (or wrapper objects containing an array) into a standard CSV file in one click—see the [JSON Guide](/en/formats/json).
- **CSV Table View** lets you export only the currently filtered and sorted visible rows to a new CSV file—see the [CSV Guide](/en/formats/csv).
:::

---

## 2. Appearance & Layout

Every appearance adjustment applies immediately and persists locally on your device:

### Themes (240ms Smooth Transition)
Switch under **Preferences (<kbd>Ctrl+,</kbd>) → Appearance**:
- **Pure White**: Crisp, gallery-clean light theme ideal for daylight desks and HiDPI displays.
- **Warm Paper**: Low-glare soft paper canvas with warm amber accents tailored for long reading sessions.
- **Deep Dark**: Restrained low-glare dark theme synced across UI chrome, Markdown syntax highlighting, Mermaid diagrams, CodeMirror, and AG Grid.
- **System**: Automatically follows your Windows light/dark appearance setting.

### Three Visual Page Widths
Switch from either the top-right **`⋯` Document Menu** or **Preferences → Appearance** (synced in real time for Markdown and Plain Text):
- **Default**: Centered editorial measure that minimizes eye fatigue for long-form reading.
- **Wide**: Extra breathing room for wider tables and code blocks—great for technical specs.
- **Full**: Spans the entire canvas width for wide flowcharts and dense multi-column tables.

### Body-Only Content Zoom (`60%–200%`)
Unlike browser zoom that inflates toolbars and menus, Folio scales **only the document body** (covering Markdown, JSON code & tree, CSV grid & row height, plain text, and Split Compare):
- **Mouse Wheel & Trackpad Pinch**: Hold <kbd>Ctrl</kbd> + scroll the mouse wheel (or pinch on a touchpad) to smoothly zoom content while preventing full-chrome browser zoom.
- **Status Bar Slider Popover**: Click the always-available zoom percentage in the bottom-right status bar to open the slider popover with a magnetic `100%` detent and `80% / 100% / 125% / 150%` quick presets; **double-click** the percentage anytime to reset to `100%`.
- **Keyboard & Document Menu**: <kbd>Ctrl+=</kbd> Zoom In / <kbd>Ctrl+-</kbd> Zoom Out / <kbd>Ctrl+0</kbd> Reset to `100%`, plus synced `− / +` buttons and slider inside the `⋯` Document Menu.

### Always on Top
Reading API docs while coding or keeping meeting notes visible during a call?
- Open the **`⋯` Document Menu** and toggle **Always on Top** to keep Folio floating above other windows.
- While pinned, a highlighted pin icon stays visible in the document header—click it anytime to **Unpin Window**.

---

## 3. Reading & Editing Preferences

Fine-tune your daily workflow inside **Preferences (<kbd>Ctrl+,</kbd>)**:

- **Appearance → Editor Typography**: Choose among `JetBrains Mono`, `Cascadia Code`, `Consolas`, and `Microsoft YaHei Mono`, and customize **Font size** and **Line height**.
- **General → Interface Language**: Switch instantly between **简体中文**, **English**, **日本語**, and **한국어**.
- **Reading & Editing → Default Markdown View**: Pick whether `.md` files open in **Preview**, **Split**, or **Editor** mode by default.
- **Reading & Editing → Synced Split Scrolling**: Enable or disable bidirectional scroll sync between Markdown source and preview panes.
- **Reading & Editing → Auto-compress pasted Markdown images to WebP**: Automatically converts larger pasted/dropped PNG/JPEG/BMP screenshots locally into smaller `.webp` files to keep note repositories lean.
- **Reading & Editing → Auto-Save**: Automatically write changes to disk after a configurable pause (in milliseconds) so you rarely have to hit <kbd>Ctrl+S</kbd> manually.
