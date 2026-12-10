# CSV Guide

<span class="format-pill is-csv">.csv</span>
<span class="format-pill is-txt">AG Grid · Column Stats · Filtered Export</span>

Folio combines a high-performance **AG Grid** spreadsheet engine with a **Raw** text editor—keeping tens of thousands of CSV rows smooth while giving you instant column analytics at the bottom bar.

---

## 1. Table View (AG Grid)

Switch to **Table** view to inspect and edit tabular data with spreadsheet-like ease:

- **Sorting & column filters**: Click any column header to toggle ascending/descending order, or open column filters for targeted rules.
- **Global quick filter**: Type keywords into the top filter box to filter matching rows across every column in real time.
- **Inline cell editing**: Double-click any cell to edit text or numbers in place, plus one-click **Add row** and **Delete rows** actions.
- **Header row toggle**: Working with headerless raw data? Toggle **Header row** off to generate `Column 1`, `Column 2`, … automatically.
- **One-click Normalize**: Repair uneven row lengths and standardize delimiters cleanly before saving.

---

## 2. Column Statistics Bar

While browsing or filtering data, the bottom bar computes live statistics for the **active column** (updating immediately whenever you apply the top quick filter or column filters):

| Metric | Description |
| --- | --- |
| **Filtered Rows** | Count of currently visible rows matching active filters alongside total rows |
| **Non-empty** | Number of non-blank cells in the active column |
| **Unique** | Count of distinct values in the active column |
| **Sum** | Automatic numeric sum when the column contains numeric values |
| **Avg** | Arithmetic mean of numeric values in the column |
| **Min / Max** | Instant range readout to spot outliers and extremes |

::: tip Switching the Active Statistics Column
Click any cell in another column and the bottom **Column Statistics** bar immediately switches to that column and recalculates every metric live.
:::

---

## 3. Export Filtered CSV

After narrowing down your dataset with the global quick filter or column filters, click **Export CSV** in the toolbar:
- Exports **only the currently visible filtered rows** (in your current sort order), rather than the full original dataset.
- Opens a native save dialog to write a new `.csv` file—ideal for sampling datasets, isolating anomalous records, or sharing clean subsets.

---

## 4. Raw Source View

Need to inspect raw delimiters, check quote escaping, or run regex find & replace (<kbd>Ctrl+H</kbd>)? Switch to **Raw** mode in the header anytime, make your edits, and switch back to **Table** for instant reparsing.
