import { createRef, useState } from "react";
import { redo, undo, undoDepth } from "@codemirror/commands";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const readTextFileMock = vi.fn(async (_path: string) => "{}");
const saveExportedTextFileMock = vi.fn(async (_opts: { defaultPath: string; content: string }) => "saved");
const saveExportedBinaryFileMock = vi.fn(async () => "saved");

vi.mock("../lib/desktop", () => ({
  isDesktopRuntime: () => false,
  currentDesktopWindow: vi.fn(),
  readTextFile: (path: string) => readTextFileMock(path),
  chooseDocumentFile: vi.fn(),
  saveExportedTextFile: (opts: { defaultPath: string; content: string }) => saveExportedTextFileMock(opts),
  saveExportedBinaryFile: () => saveExportedBinaryFileMock(),
}));

const mermaidRenderMock = vi.fn(async (_id: string, code: string) => {
  if (code.includes("INVALID")) {
    throw new Error("Syntax error in Mermaid");
  }
  return { svg: `<svg data-testid="rendered-mermaid"><text>${code}</text></svg>` };
});

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: mermaidRenderMock,
  },
}));

import { translate } from "../lib/i18n";
import { WelcomeView } from "./welcome/WelcomeView";
import { Sidebar } from "./workspace/Sidebar";
import { FileTree, flattenVisibleTree } from "./workspace/FileTree";
import { ContextMenu } from "./workspace/ContextMenu";
import { EditorHeader } from "./workspace/EditorHeader";
import { TabBar } from "./workspace/TabBar";
import {
  computeActiveHeadingIndex,
  extractMarkdownHeadings,
  MarkdownEditor,
  MarkdownPreviewArticle,
} from "./editors/MarkdownEditor";
import { formatJsonPath, JsonTreeView } from "./editors/JsonTreeView";
import { JsonEditor } from "./editors/JsonEditor";
import { SplitCompareView } from "./editors/SplitCompareView";
import { CsvEditor } from "./editors/CsvEditor";
import { CsvCleaningModal, CsvColumnsModal, CsvExportModal } from "./editors/CsvWorkbenchOverlays";
import { JsonTableView } from "./editors/JsonTableView";
import { GodotBbcodeView } from "./editors/GodotDialogueOverlays";
import { PlainTextEditor } from "./editors/PlainTextEditor";
import { PlainTextAnalyzeView } from "./editors/PlainTextAnalyzeView";
import { MermaidBlock } from "./editors/MermaidBlock";
import { JavaCodegenModal } from "./editors/JavaCodegenModal";
import { LocalHistoryModal } from "./overlays/LocalHistoryModal";
import { WhatsNewModal } from "./overlays/WhatsNewModal";
import { parseChangelogSections } from "../lib/changelog";
import { clearLocalSnapshots, recordLocalSnapshot } from "../lib/localHistory";
import { MainMenu } from "./chrome/MainMenu";
import { StatusBar } from "./chrome/StatusBar";
import { parseCsvTable } from "../lib/csv";
import { ALL_FILE_SUB_EXTENSIONS, filterFileTreeByExtensions } from "../lib/paths";
import { arrangeTabsForCompare, reorderTabs } from "../lib/tabs";
import { getBookmarkedLineNumbers, toggleBookmarkAtPos } from "../lib/plainTextBookmarks";
import type { AgGridReact } from "ag-grid-react";
import type { CsvGridRow, OpenTab } from "../types/workspace";
import type { ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { SettingsModal } from "./overlays/SettingsModal";
import { SearchModal } from "./overlays/SearchModal";
import { EntryModal } from "./overlays/EntryModal";
import { ConfirmDialog } from "./overlays/ConfirmDialog";
import { Modal } from "./overlays/Modal";
import { FindReplaceBar } from "./workspace/FindReplaceBar";

const t = (key: string, values?: Record<string, string | number>) =>
  translate("zh-CN", key, values);

describe("WelcomeView", () => {
  it("handles folder open, recent workspaces, and theme switching", () => {
    const onChooseFolder = vi.fn();
    const onOpenRecent = vi.fn();
    const onOpenRecentNewWindow = vi.fn();
    const onOpenSample = vi.fn();
    const onSelectTheme = vi.fn();
    const onClearRecent = vi.fn();
    const onCloseWindow = vi.fn();

    render(
      <WelcomeView
        recentFolders={["D:\\notes"]}
        themePreference="light"
        menuOpen={false}
        maximized={false}
        onToggleMenu={vi.fn()}
        onChooseFolder={onChooseFolder}
        onOpenRecent={onOpenRecent}
        onOpenRecentNewWindow={onOpenRecentNewWindow}
        onRemoveRecent={vi.fn()}
        onClearRecent={onClearRecent}
        onOpenSample={onOpenSample}
        onSelectTheme={onSelectTheme}
        onOpenSettings={vi.fn()}
        onCloseWindow={onCloseWindow}
        t={t}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /打开文件夹/ }));
    expect(onChooseFolder).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: /Markdown/ }));
    expect(onOpenSample).toHaveBeenCalledWith("md");
    fireEvent.click(screen.getByRole("button", { name: /JSON/ }));
    expect(onOpenSample).toHaveBeenCalledWith("json");
    fireEvent.click(screen.getByRole("button", { name: /CSV \/ Excel/ }));
    expect(onOpenSample).toHaveBeenCalledWith("csv");
    fireEvent.click(screen.getByRole("button", { name: /Text \/ Log/ }));
    expect(onOpenSample).toHaveBeenCalledWith("text");

    fireEvent.click(screen.getByRole("button", { name: /notes/ }));
    expect(onOpenRecent).toHaveBeenCalledWith("D:\\notes");

    fireEvent.click(screen.getByLabelText("在新窗口中打开"));
    expect(onOpenRecentNewWindow).toHaveBeenCalledWith("D:\\notes");

    fireEvent.click(screen.getByRole("radio", { name: /暖纸白/ }));
    expect(onSelectTheme).toHaveBeenCalledWith("paper");

    fireEvent.click(screen.getByRole("button", { name: "清除记录" }));
    expect(onClearRecent).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByLabelText("关闭窗口"));
    expect(onCloseWindow).toHaveBeenCalledOnce();
  });
});

describe("Sidebar and ContextMenu", () => {
  const nodes = [
    {
      name: "docs",
      path: "D:\\ws\\docs",
      is_dir: true,
      children: [
        {
          name: "readme.md",
          path: "D:\\ws\\docs\\readme.md",
          is_dir: false,
          extension: "md" as const,
        },
      ],
    },
  ];

  it("expands folders, opens files, triggers search/theme/settings, and opens context menu", () => {
    const onToggleDir = vi.fn();
    const onOpenFile = vi.fn();
    const onToggleKind = vi.fn();
    const onOpenContextMenu = vi.fn();
    const onOpenSearch = vi.fn();
    const onSelectTheme = vi.fn();
    const onOpenSettings = vi.fn();

    render(
      <Sidebar
        workspaceName="ws"
        width={264}
        nodes={nodes}
        expanded={new Set(["D:\\ws\\docs"])}
        activePath="D:\\ws\\docs\\readme.md"
        kinds={new Set(["md", "json", "text", "csv"])}
        canGoBack
        canGoForward={false}
        menuOpen={false}
        findShortcut="Ctrl+F"
        themePreference="light"
        locale="zh-CN"
        onToggleMenu={vi.fn()}
        onCollapseSidebar={vi.fn()}
        onOpenSearch={onOpenSearch}
        onHistory={vi.fn()}
        onToggleKind={onToggleKind}
        onLocateActive={vi.fn()}
        onNewEntry={vi.fn()}
        onToggleDir={onToggleDir}
        onOpenFile={onOpenFile}
        onOpenContextMenu={onOpenContextMenu}
        onSelectTheme={onSelectTheme}
        onToggleLocale={vi.fn()}
        onOpenSettings={onOpenSettings}
        t={t}
      />,
    );

    fireEvent.click(screen.getByLabelText("搜索"));
    expect(onOpenSearch).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("radio", { name: "深邃暗" }));
    expect(onSelectTheme).toHaveBeenCalledWith("dark");

    fireEvent.click(screen.getByLabelText("设置"));
    expect(onOpenSettings).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "docs" }));
    expect(onToggleDir).toHaveBeenCalledWith("D:\\ws\\docs");

    fireEvent.click(screen.getByRole("button", { name: "readme.md" }));
    expect(onOpenFile).toHaveBeenCalledWith(nodes[0].children[0]);

    fireEvent.click(screen.getByLabelText("筛选文件类型"));
    fireEvent.click(screen.getByLabelText(/^JSON\b/));
    expect(onToggleKind).toHaveBeenCalledWith("json");

    fireEvent.click(screen.getByLabelText("readme.md 更多操作"));
    expect(onOpenContextMenu).toHaveBeenCalledOnce();
  });

  it("dispatches rename from floating context menu", () => {
    const onRename = vi.fn();
    const onClose = vi.fn();

    render(
      <ContextMenu
        menu={{ node: nodes[0], x: 100, y: 100 }}
        onCreate={vi.fn()}
        onRename={onRename}
        onDelete={vi.fn()}
        onClose={onClose}
        t={t}
      />,
    );

    fireEvent.click(screen.getByRole("menuitem", { name: "重命名" }));
    expect(onRename).toHaveBeenCalledWith(nodes[0]);
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("EditorHeader and MarkdownEditor", () => {
  it("renders relative breadcrumbs, format actions, and outline toggle", () => {
    const onJsonViewMode = vi.fn();
    const onSave = vi.fn();
    const onToggleOutline = vi.fn();

    const { rerender } = render(
      <EditorHeader
        workspaceRoot="D:\\ws"
        currentPath="D:\\ws\\data\\config.json"
        fileKind="json"
        sidebarVisible
        menuOpen={false}
        maximized={false}
        viewMode="split"
        outlineOpen={false}
        jsonViewMode="code"
        csvViewMode="table"
        isDirty
        saveState="idle"
        onExpandSidebar={vi.fn()}
        onToggleMenu={vi.fn()}
        onOpenSearch={vi.fn()}
        onOpenSettings={vi.fn()}
        onSave={onSave}
        onMarkdownMode={vi.fn()}
        onToggleOutline={onToggleOutline}
        onJsonViewMode={onJsonViewMode}
        onCsvViewMode={vi.fn()}
        onCloseWindow={vi.fn()}
        t={t}
      />,
    );

    expect(screen.getByText("data")).toBeInTheDocument();
    expect(screen.getByText("config.json")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "树形" }));
    expect(onJsonViewMode).toHaveBeenCalledWith("tree");

    fireEvent.click(screen.getByLabelText("保存"));
    expect(onSave).toHaveBeenCalledOnce();

    rerender(
      <EditorHeader
        workspaceRoot="D:\\ws"
        currentPath="D:\\ws\\README.md"
        fileKind="md"
        sidebarVisible
        menuOpen={false}
        maximized={false}
        viewMode="preview"
        outlineOpen={false}
        jsonViewMode="code"
        csvViewMode="table"
        isDirty={false}
        saveState="idle"
        onExpandSidebar={vi.fn()}
        onToggleMenu={vi.fn()}
        onOpenSearch={vi.fn()}
        onOpenSettings={vi.fn()}
        onSave={onSave}
        onMarkdownMode={vi.fn()}
        onToggleOutline={onToggleOutline}
        onJsonViewMode={onJsonViewMode}
        onCsvViewMode={vi.fn()}
        onCloseWindow={vi.fn()}
        t={t}
      />,
    );

    fireEvent.click(screen.getByLabelText("目录大纲"));
    expect(onToggleOutline).toHaveBeenCalledOnce();
  });

  it("extracts headings ignoring code fences and renders code card + outline", () => {
    const md = "# Title\n\n```md\n# Not A Heading\n```\n\n## Section One\n\n### Detail";
    expect(extractMarkdownHeadings(md)).toEqual([
      { index: 0, level: 1, text: "Title", line: 1, slug: "title" },
      { index: 1, level: 2, text: "Section One", line: 7, slug: "section-one" },
      { index: 2, level: 3, text: "Detail", line: 9, slug: "detail" },
    ]);

    render(
      <MarkdownEditor
        value={md}
        viewMode="preview"
        outlineOpen
        onCloseOutline={vi.fn()}
        onChange={vi.fn()}
        onOpenLink={vi.fn()}
        textareaRef={{ current: null }}
        t={t}
      />,
    );

    expect(screen.getByRole("complementary", { name: "目录大纲" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Section One" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /复制/ })).toBeInTheDocument();
  });

  it("renders KaTeX math, syntax-highlighted code blocks, lazy Mermaid diagrams, and TOC scroll spy", async () => {
    expect(computeActiveHeadingIndex([-200, 10, 180], 200, 400, 1000)).toBe(1);
    expect(computeActiveHeadingIndex([120, 320], 0, 400, 1000)).toBe(0);
    expect(computeActiveHeadingIndex([-400, -100, 200], 600, 400, 1000)).toBe(2);
    expect(computeActiveHeadingIndex([], 0, 400, 400)).toBe(-1);

    const richMd = [
      "# Math & Diagrams",
      "",
      "Inline formula $E = mc^2$ and block:",
      "",
      "$$",
      "\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}",
      "$$",
      "",
      "## Highlighted Code",
      "",
      "```ts",
      "export const answer: number = 42;",
      "```",
      "",
      "## Architecture",
      "",
      "```mermaid",
      "graph LR",
      "  A --> B",
      "```",
    ].join("\n");

    const { container } = render(
      <MarkdownEditor
        value={richMd}
        viewMode="preview"
        resolvedTheme="dark"
        outlineOpen
        onCloseOutline={vi.fn()}
        onChange={vi.fn()}
        onOpenLink={vi.fn()}
        textareaRef={{ current: null }}
        t={t}
      />,
    );

    // KaTeX inline & block formulas rendered
    expect(container.querySelector(".katex")).toBeTruthy();
    expect(container.querySelector(".katex-display")).toBeTruthy();

    // Syntax highlighting tokens present for TypeScript fenced block
    expect(container.querySelector(".md-code-card .hljs-keyword")).toBeTruthy();

    // Lazy Mermaid diagram rendered & toggles cleanly between diagram and source
    await waitFor(() => {
      expect(screen.getByTestId("rendered-mermaid")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "源码" }));
    expect(screen.queryByTestId("rendered-mermaid")).not.toBeInTheDocument();
    expect(screen.getByText(/A --> B/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "图表" }));
    expect(screen.getByTestId("rendered-mermaid")).toBeInTheDocument();

    // Clicking an Outline TOC item marks it active
    const archBtn = screen.getByRole("button", { name: "Architecture" });
    fireEvent.click(archBtn);
    expect(archBtn).toHaveAttribute("aria-current", "location");
    expect(archBtn.className).toContain("is-active");
  });

  it("renders TabBar and JsonTreeView with path formatting and filtering", () => {
    const onSelectTab = vi.fn();
    const onCloseTab = vi.fn();
    const { unmount } = render(
      <TabBar
        tabs={[
          {
            node: { name: "a.md", path: "D:\\ws\\a.md", is_dir: false, extension: "md" },
            content: "hi",
            savedContent: "hi",
            viewMode: "split",
            jsonViewMode: "code",
            csvViewMode: "table",
            csvHasHeader: true,
          },
          {
            node: { name: "b.json", path: "D:\\ws\\b.json", is_dir: false, extension: "json" },
            content: "{}",
            savedContent: "{ }",
            viewMode: "split",
            jsonViewMode: "tree",
            csvViewMode: "table",
            csvHasHeader: true,
          },
        ]}
        activePath="D:\\ws\\a.md"
        onSelectTab={onSelectTab}
        onCloseTab={onCloseTab}
        t={t}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "b.json" }));
    expect(onSelectTab).toHaveBeenCalledWith("D:\\ws\\b.json");
    fireEvent.click(screen.getByLabelText("关闭标签页 b.json"));
    expect(onCloseTab).toHaveBeenCalledWith("D:\\ws\\b.json");
    unmount();

    expect(formatJsonPath("$", "app-name", false)).toBe('$["app-name"]');
    expect(formatJsonPath("$.items", 2, true)).toBe("$.items[2]");

    const onNotify = vi.fn();
    render(
      <JsonTreeView
        value={JSON.stringify({ app: "Folio", nested: { count: 3 } })}
        onSwitchToCode={vi.fn()}
        onNotify={onNotify}
        t={t}
      />,
    );

    expect(screen.getByText("Folio", { exact: false })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("筛选键或值…"), { target: { value: "count" } });
    expect(screen.getByText("count")).toBeInTheDocument();
    fireEvent.click(screen.getAllByTitle(/复制路径/)[0]);
    expect(onNotify).toHaveBeenCalledWith("已复制路径");
  });

  it("renders Module 2 smart summaries, timestamp chips, color picker, and embedded JSON inspector", () => {
    const initialJson = JSON.stringify(
      {
        dialogue: {
          id: "DLG_010",
          speaker: "Hero",
          accent: "#2563EBCC",
          createdAt: 1700000000,
          payload: '{"quest":"Q1","reward":50}',
        },
      },
      null,
      2,
    );

    const onChange = vi.fn();
    const onNotify = vi.fn();

    render(
      <JsonTreeView
        value={initialJson}
        onChange={onChange}
        onSwitchToCode={vi.fn()}
        onNotify={onNotify}
        t={t}
      />,
    );

    // 1. Timestamp chip renders and copies formatted local time on click
    const tsBtn = screen.getByTitle(/本地时间：/);
    expect(tsBtn).toBeInTheDocument();
    fireEvent.click(tsBtn);
    expect(onNotify).toHaveBeenCalledWith(expect.stringMatching(/^已复制时间：/));

    // 2. Color picker swatch writes back updated hex preserving alpha & uppercase
    const colorInput = screen.getByLabelText(/点击取色并回写 JSON/);
    fireEvent.change(colorInput, { target: { value: "#ff0055" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(JSON.parse(onChange.mock.calls[0][0] as string).dialogue.accent).toBe("#FF0055CC");

    // 3. Embedded JSON chip opens inspector modal and saves re-escaped JSON back
    const embeddedChip = screen.getByTitle(/内嵌 JSON（2 项）/);
    fireEvent.click(embeddedChip);
    const dialog = screen.getByRole("dialog", { name: "内嵌转义 JSON 检查器" });
    expect(dialog).toBeInTheDocument();
    const textarea = screen.getByRole("textbox", { name: "内嵌转义 JSON 检查器" });
    fireEvent.change(textarea, { target: { value: '{\n  "quest": "Q2",\n  "reward": 100\n}' } });
    fireEvent.click(screen.getByRole("button", { name: "保存并转义回写" }));
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(JSON.parse(onChange.mock.calls[1][0] as string).dialogue.payload).toBe(
      '{"quest":"Q2","reward":100}',
    );

    // 4. Unwrap embedded JSON as native object
    fireEvent.click(screen.getByTitle(/内嵌 JSON（2 项）/));
    fireEvent.click(screen.getByRole("button", { name: "展开为原生对象" }));
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(JSON.parse(onChange.mock.calls[2][0] as string).dialogue.payload).toEqual({
      quest: "Q1",
      reward: 50,
    });

    // 5. Collapsing all reveals smart summary chips on the collapsed container row
    fireEvent.click(screen.getByRole("button", { name: "全部折叠" }));
    expect(screen.getByText("DLG_010")).toBeInTheDocument();
    expect(screen.getByText("Hero")).toBeInTheDocument();

    // 6. Toggling semantic chips off hides smart summaries cleanly
    fireEvent.click(screen.getByRole("button", { name: "语义芯片" }));
    expect(screen.queryByText("DLG_010")).not.toBeInTheDocument();
  });

  it("supports Module 3 Godot CSV binding, BBCode bubbles, inline CSV edit, node jump & playtest", async () => {
    window.localStorage.clear();
    const csvPath = "D:\\godot\\loc\\dialogue.csv";
    const csvContent = [
      "keys,zh,en",
      "DLG_INTRO,[b]勇者[/b]{name}，欢迎！,Welcome {name}!",
      "OPT_GO,立刻出发,Let's go",
      "DLG_NEXT,,Go ahead",
    ].join("\n");

    const dialogueJson = JSON.stringify(
      {
        start_node: "intro",
        nodes: {
          intro: {
            speaker: "Guide",
            text_code: "DLG_INTRO",
            choices: [
              { text_code: "OPT_GO", next_id: "next_scene" },
              { text_code: "DLG_DEAD_CODE", next_id: "missing_id" },
            ],
          },
          next_scene: {
            speaker: "Guide",
            text_code: "DLG_NEXT",
            next_id: "END",
          },
          orphan_node: {
            speaker: "Ghost",
            text_code: "DLG_INTRO",
          },
        },
      },
      null,
      2,
    );

    const workspaceTree = [
      {
        name: "loc",
        path: "D:\\godot\\loc",
        is_dir: true,
        children: [
          { name: "dialogue.csv", path: csvPath, is_dir: false, extension: "csv" as const },
        ],
      },
    ];
    const openTabs = [
      {
        node: { name: "dialogue.csv", path: csvPath, is_dir: false, extension: "csv" as const },
        content: csvContent,
        savedContent: csvContent,
        viewMode: "split" as const,
        jsonViewMode: "code" as const,
        csvViewMode: "table" as const,
        csvHasHeader: true,
      },
    ];

    const onSyncExternalFile = vi.fn().mockResolvedValue(undefined);
    const onNotify = vi.fn();

    render(
      <JsonTreeView
        value={dialogueJson}
        onChange={vi.fn()}
        onSwitchToCode={vi.fn()}
        onNotify={onNotify}
        workspaceRoot="D:\\godot"
        workspaceTree={workspaceTree}
        openTabs={openTabs}
        onSyncExternalFile={onSyncExternalFile}
        t={t}
      />,
    );

    // Expand all nodes so nested fields are visible
    fireEvent.click(screen.getByRole("button", { name: "全部展开" }));

    // 1. Bind CSV folder via modal
    fireEvent.click(screen.getByRole("button", { name: "绑定翻译 CSV" }));
    const dialog = screen.getByRole("dialog", { name: "绑定 Godot 翻译 CSV" });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/loc\s*1 CSV/i));
    fireEvent.click(screen.getByRole("button", { name: "完成绑定" }));

    // 2. Dialogue bubble renders Godot BBCode & variable chip
    const bubbles = await screen.findAllByTitle(/点击就地编辑多语种译文/);
    const bubble = bubbles[0];
    expect(bubble.textContent).toContain("勇者");
    expect(bubble.textContent).toContain("{name}");

    // Missing zh translation & dead code warnings show up
    expect(screen.getByText(/缺少「zh」译文/)).toBeInTheDocument();
    expect(screen.getByText(/未在绑定 CSV 中找到 code「DLG_DEAD_CODE」/)).toBeInTheDocument();

    // 3. Click dialogue bubble -> edit translation -> save back to CSV
    fireEvent.click(bubble);
    expect(screen.getByRole("dialog", { name: "编辑多语种台词" })).toBeInTheDocument();
    const zhInput = screen.getByLabelText("zh");
    fireEvent.change(zhInput, { target: { value: "[b]新台词[/b]" } });
    fireEvent.click(screen.getByRole("button", { name: "保存回写 CSV" }));
    await vi.waitFor(() => expect(onSyncExternalFile).toHaveBeenCalledTimes(1));
    expect(onSyncExternalFile.mock.calls[0][0]).toBe(csvPath);
    expect(onSyncExternalFile.mock.calls[0][1]).toContain("DLG_INTRO,[b]新台词[/b]");

    // 4. Dialogue node jump & back history + broken ref & orphan badge
    expect(screen.getByText("死链引用：1 处")).toBeInTheDocument();
    expect(screen.getByText("孤立节点：1 个")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("跳转到节点 next_scene"));
    expect(onNotify).toHaveBeenCalledWith("已跳转到节点：next_scene");
    expect(screen.getByText(/返回上级跳转/)).toBeInTheDocument();

    // 5. Dialogue Playtest walkthrough modal
    fireEvent.click(screen.getByRole("button", { name: "试读对话" }));
    const playtestDialog = screen.getByRole("dialog", { name: "Godot 对话走查试读" });
    expect(playtestDialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /立刻出发.*next_scene/ }));
    expect(screen.getByText("对话结束")).toBeInTheDocument();
  });

  it("supports Module 4 in-place boolean toggle, value edit, smart clone, skeleton append, key rename, delete & undo/redo", () => {
    function StatefulTreeHarness() {
      const [doc, setDoc] = useState(
        JSON.stringify(
          {
            active: true,
            count: 5,
            items: [{ id: 1001, title: "Sword" }],
          },
          null,
          2,
        ),
      );
      return (
        <>
          <pre data-testid="raw-json">{doc}</pre>
          <JsonTreeView
            value={doc}
            onChange={setDoc}
            onSwitchToCode={vi.fn()}
            onNotify={vi.fn()}
            t={t}
          />
        </>
      );
    }

    render(<StatefulTreeHarness />);
    const readJson = () => JSON.parse(screen.getByTestId("raw-json").textContent || "{}");

    // 1. Toggle boolean directly
    fireEvent.click(screen.getByTitle("点击切换布尔值"));
    expect(readJson().active).toBe(false);

    // 2. Edit number value inline
    fireEvent.click(screen.getByLabelText("编辑值 $.count"));
    const valInput = screen.getByLabelText("编辑值");
    fireEvent.change(valInput, { target: { value: "42" } });
    fireEvent.click(screen.getByLabelText("保存编辑"));
    expect(readJson().count).toBe(42);

    // 3. Smart clone array item -> id auto-increments 1001 -> 1002
    fireEvent.click(screen.getByLabelText("克隆 $.items[0]"));
    expect(readJson().items).toHaveLength(2);
    expect(readJson().items[1]).toEqual({ id: 1002, title: "Sword" });

    // 4. Skeleton append array item -> id auto-increments -> 1003 with empty title
    fireEvent.click(screen.getByLabelText("按骨架追加元素 $.items"));
    expect(readJson().items).toHaveLength(3);
    expect(readJson().items[2]).toEqual({ id: 1003, title: "" });

    // 5. Add field to root object
    fireEvent.click(screen.getByLabelText("添加字段 $"));
    fireEvent.change(screen.getByLabelText("输入新键名…"), { target: { value: "version" } });
    fireEvent.click(screen.getByLabelText("添加字段"));
    expect(readJson().version).toBe("");

    // 6. Rename key inline
    fireEvent.doubleClick(screen.getByText("version"));
    const keyInput = screen.getByLabelText("双击重命名键");
    fireEvent.change(keyInput, { target: { value: "rev" } });
    fireEvent.keyDown(keyInput, { key: "Enter" });
    expect(readJson().rev).toBe("");
    expect("version" in readJson()).toBe(false);

    // 7. Delete node
    fireEvent.click(screen.getByLabelText("删除节点 $.rev"));
    expect("rev" in readJson()).toBe(false);

    // 8. Undo restores deleted key, Redo deletes it again
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect("rev" in readJson()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "重做" }));
    expect("rev" in readJson()).toBe(false);
  });
});

describe("Overlays (Settings, Search, Entry, Confirm)", () => {
  it("allows selecting themes, page width, and recording shortcuts in SettingsModal", () => {
    const onChangeTheme = vi.fn();
    const onChangePageWidth = vi.fn();
    const onChangeShortcut = vi.fn();
    const onClose = vi.fn();

    render(
      <SettingsModal
        locale="zh-CN"
        appearance={{
          fontFamily: "JetBrains Mono",
          fontSize: 14,
          lineHeight: 1.7,
          theme: "light",
          pageWidth: "default",
        }}
        textTypes={{ markdownView: "split", markdownSyncScroll: true, autoSave: false, autoSaveDelayMs: 1200 }}
        shortcuts={{ find: "Ctrl+F", projectFind: "Ctrl+Shift+F" }}
        recentCount={1}
        updateStatus="idle"
        onChangeLocale={vi.fn()}
        onChangeTheme={onChangeTheme}
        onChangePageWidth={onChangePageWidth}
        onChangeFontFamily={vi.fn()}
        onChangeFontSize={vi.fn()}
        onChangeLineHeight={vi.fn()}
        onChangeMarkdownView={vi.fn()}
        onToggleMarkdownSyncScroll={vi.fn()}
        onToggleAutoSave={vi.fn()}
        onChangeAutoSaveDelay={vi.fn()}
        onChangeShortcut={onChangeShortcut}
        onClearRecent={vi.fn()}
        onCheckUpdates={vi.fn()}
        onInstallUpdate={vi.fn()}
        onClose={onClose}
        t={t}
      />,
    );

    fireEvent.click(screen.getByRole("radio", { name: /深邃暗/ }));
    expect(onChangeTheme).toHaveBeenCalledWith("dark");

    fireEvent.click(screen.getByRole("radio", { name: /较宽/ }));
    expect(onChangePageWidth).toHaveBeenCalledWith("wide");

    fireEvent.click(screen.getByRole("button", { name: /快捷键/ }));
    fireEvent.click(screen.getByRole("button", { name: "Ctrl+F" }));
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(onChangeShortcut).toHaveBeenCalledWith("find", "Ctrl+K");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("supports keyboard navigation (Arrow keys, F2 rename, Delete) in FileTree", () => {
    const childFile = {
      name: "guide.md",
      path: "D:\\ws\\docs\\guide.md",
      is_dir: false,
      extension: "md" as const,
    };
    const folder = {
      name: "docs",
      path: "D:\\ws\\docs",
      is_dir: true,
      children: [childFile],
    };
    const rootFile = {
      name: "README.md",
      path: "D:\\ws\\README.md",
      is_dir: false,
      extension: "md" as const,
    };

    expect(flattenVisibleTree([folder, rootFile], new Set()).map((i) => i.node.name)).toEqual([
      "docs",
      "README.md",
    ]);
    expect(
      flattenVisibleTree([folder, rootFile], new Set([folder.path])).map((i) => i.node.name),
    ).toEqual(["docs", "guide.md", "README.md"]);

    const onToggleDir = vi.fn();
    const onRenameNode = vi.fn();
    const onDeleteNode = vi.fn();

    render(
      <FileTree
        nodes={[folder, rootFile]}
        expanded={new Set([folder.path])}
        onToggleDir={onToggleDir}
        onOpenFile={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onRenameNode={onRenameNode}
        onDeleteNode={onDeleteNode}
        t={t}
      />,
    );

    const docsBtn = screen.getByRole("button", { name: "docs" });
    const guideBtn = screen.getByRole("button", { name: "guide.md" });
    const readmeBtn = screen.getByRole("button", { name: "README.md" });

    docsBtn.focus();
    fireEvent.keyDown(docsBtn, { key: "ArrowRight" });
    expect(document.activeElement).toBe(guideBtn);

    fireEvent.keyDown(guideBtn, { key: "ArrowDown" });
    expect(document.activeElement).toBe(readmeBtn);

    fireEvent.keyDown(readmeBtn, { key: "F2" });
    expect(onRenameNode).toHaveBeenCalledWith(rootFile);

    fireEvent.keyDown(readmeBtn, { key: "Delete" });
    expect(onDeleteNode).toHaveBeenCalledWith(rootFile);

    fireEvent.keyDown(guideBtn, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(docsBtn);

    fireEvent.keyDown(docsBtn, { key: "ArrowLeft" });
    expect(onToggleDir).toHaveBeenCalledWith(folder.path);
  });

  it("navigates and selects highlighted matches in SearchModal", () => {
    const onSelectMatch = vi.fn();
    const match = { path: "D:\\ws\\README.md", line: 4, text: "Hello Folio" };

    render(
      <SearchModal
        scope="project"
        hasActiveFile
        workspaceRoot="D:\\ws"
        query="Folio"
        matches={[match]}
        onScopeChange={vi.fn()}
        onQueryChange={vi.fn()}
        onSearch={vi.fn()}
        onSelectMatch={onSelectMatch}
        onClose={vi.fn()}
        t={t}
      />,
    );

    const input = screen.getByDisplayValue("Folio");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelectMatch).toHaveBeenCalledWith(match);
  });

  it("submits EntryModal and ConfirmDialog", () => {
    const onConfirmEntry = vi.fn();
    const { unmount } = render(
      <EntryModal
        mode="create"
        onConfirm={onConfirmEntry}
        onCancel={vi.fn()}
        t={t}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText("输入名称"), { target: { value: "notes" } });
    fireEvent.click(screen.getByRole("radio", { name: /CSV/ }));
    fireEvent.click(screen.getByRole("button", { name: "新建" }));
    expect(onConfirmEntry).toHaveBeenCalledWith("notes", "csv");
    unmount();

    const onSecondary = vi.fn();
    render(
      <ConfirmDialog
        title="未保存的更改"
        message="是否保存？"
        confirmLabel="保存并继续"
        secondaryLabel="不保存"
        onConfirm={vi.fn()}
        onSecondary={onSecondary}
        onCancel={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "不保存" }));
    expect(onSecondary).toHaveBeenCalledOnce();
  });

  it("renders GitHub Alerts ([!NOTE]/[!TIP]/[!WARNING]/[!CAUTION]) and GFM Footnotes in MarkdownEditor", () => {
    const md = [
      "> [!NOTE]",
      "> Folio supports GitHub alerts.",
      "",
      "> [!WARNING]",
      "> Back up before bulk replace.",
      "",
      "> Regular blockquote stays intact.",
      "",
      "Body sentence with footnote[^1].",
      "",
      "[^1]: Footnote detail text.",
    ].join("\n");

    const { container } = render(
      <MarkdownEditor
        value={md}
        viewMode="preview"
        outlineOpen={false}
        onCloseOutline={vi.fn()}
        onChange={vi.fn()}
        onOpenLink={vi.fn()}
        textareaRef={createRef<HTMLTextAreaElement>()}
        t={t}
      />,
    );

    const noteAlert = container.querySelector('.md-alert.is-note[data-alert-type="note"]');
    expect(noteAlert).toBeInTheDocument();
    expect(noteAlert).toHaveTextContent("说明");
    expect(noteAlert).toHaveTextContent("Folio supports GitHub alerts.");
    expect(noteAlert).not.toHaveTextContent("[!NOTE]");

    const warnAlert = container.querySelector('.md-alert.is-warning[data-alert-type="warning"]');
    expect(warnAlert).toBeInTheDocument();
    expect(warnAlert).toHaveTextContent("警告");
    expect(warnAlert).toHaveTextContent("Back up before bulk replace.");

    const plainQuote = container.querySelector("blockquote");
    expect(plainQuote).toBeInTheDocument();
    expect(plainQuote).toHaveTextContent("Regular blockquote stays intact.");

    const footnoteSection = container.querySelector("section.footnotes");
    expect(footnoteSection).toBeInTheDocument();
    expect(footnoteSection).toHaveTextContent("脚注");
    expect(footnoteSection).toHaveTextContent("Footnote detail text.");
    expect(container.querySelector("sup a[data-footnote-ref]")).toBeInTheDocument();
  });

  it("auto-loads local $schema in JsonEditor, shows live Schema diagnostics, and supports workspace Schema binding", async () => {
    const schemaJson = JSON.stringify({
      type: "object",
      required: ["id", "level"],
      additionalProperties: false,
      properties: {
        id: { type: "string" },
        level: { type: "integer", minimum: 1, maximum: 10 },
      },
    });
    readTextFileMock.mockResolvedValue(schemaJson);

    const invalidDoc = JSON.stringify(
      {
        $schema: "./item.schema.json",
        id: "ITEM_1",
        level: 99,
        extra: true,
      },
      null,
      2,
    );

    render(
      <JsonEditor
        value={invalidDoc}
        fileName="item.json"
        filePath="D:/ws/data/item.json"
        workspaceRoot="D:/ws"
        workspaceTree={[
          {
            name: "data",
            path: "D:/ws/data",
            is_dir: true,
            children: [
              {
                name: "item.schema.json",
                path: "D:/ws/data/item.schema.json",
                is_dir: false,
                extension: "json",
              },
            ],
          },
        ]}
        resolvedTheme="light"
        onChange={vi.fn()}
        onAction={vi.fn()}
        editorRef={createRef<ReactCodeMirrorRef>()}
        t={t}
      />,
    );

    const banner = await screen.findByTestId("json-schema-banner");
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent("1 / 2");
    expect(screen.getByRole("button", { name: /Schema：2 项问题/ })).toBeInTheDocument();

    // Clicking Next cycles to issue 2 / 2
    fireEvent.click(screen.getByRole("button", { name: "下一个问题" }));
    expect(banner).toHaveTextContent("2 / 2");

    // Opening Schema popover lists workspace schema files
    fireEvent.click(screen.getByRole("button", { name: /Schema：2 项问题/ }));
    expect(screen.getByRole("menuitem", { name: "data/item.schema.json" })).toBeInTheDocument();
  });

  it("supports CSV Pro Workbench (L10n QA, Column Manager, Multi-Format SQL/JSON Export) and CSV Table Diff", () => {
    const l10nCsv = [
      "keys,zh,en,ja",
      "DLG_001,你好 {player},Hello {player},こんにちは {player}",
      "DLG_002,金币 +{num},Gold +0,",
    ].join("\n");
    const table = parseCsvTable(l10nCsv, true, "zh-CN");
    const onChangeTable = vi.fn();

    const { unmount } = render(
      <CsvEditor
        table={table}
        fileName="dialogue.csv"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={14}
        hasHeader={true}
        gridRef={createRef<AgGridReact<CsvGridRow>>()}
        onRowsChange={vi.fn()}
        onChangeTable={onChangeTable}
        onToggleHeader={vi.fn()}
        onFormatCsv={vi.fn()}
        onAddRow={vi.fn()}
        onDeleteRows={vi.fn()}
        t={t}
      />,
    );

    // 1. Toggle Godot Localization QA dashboard -> shows completion rate & placeholder mismatch
    fireEvent.click(screen.getByRole("button", { name: /翻译审校/ }));
    const qaBar = screen.getByRole("region", { name: "翻译审校" });
    expect(qaBar).toHaveTextContent("ja");
    expect(qaBar).toHaveTextContent("50%");
    expect(qaBar).toHaveTextContent("占位符不一致");

    // 2. Open Multi-Format Export modal and verify SQL INSERT preview
    fireEvent.click(screen.getByRole("button", { name: "多格式导出" }));
    const exportDialog = screen.getByRole("dialog", { name: "多格式导出与转写" });
    expect(exportDialog).toHaveTextContent("INSERT INTO `dialogue`");
    fireEvent.click(screen.getByRole("tab", { name: "SQL UPDATE" }));
    expect(exportDialog).toHaveTextContent("UPDATE `dialogue` SET");
    fireEvent.click(screen.getByRole("button", { name: "关闭" }));

    // 3. Open Column Manager and add a new column
    fireEvent.click(screen.getByRole("button", { name: "列管理" }));
    fireEvent.change(screen.getByPlaceholderText("新列名"), { target: { value: "ko" } });
    fireEvent.click(screen.getByRole("button", { name: "新增列" }));
    expect(onChangeTable).toHaveBeenCalledTimes(1);
    expect(onChangeTable.mock.calls[0][0].headers).toContain("ko");
    unmount();

    // 4. SplitCompareView Table Diff aligns CSVs by primary key & highlights cell diffs
    const makeCsvTab = (name: string, content: string) => ({
      node: { name, path: `D:/ws/${name}`, is_dir: false, extension: "csv" as const },
      content,
      savedContent: content,
      viewMode: "preview" as const,
      jsonViewMode: "code" as const,
      csvViewMode: "table" as const,
      csvHasHeader: true,
    });

    render(
      <SplitCompareView
        leftTab={makeCsvTab("v1.csv", "keys,zh,en\nDLG_1,你好,Hello\nDLG_2,再见,Bye")}
        rightTab={makeCsvTab("v2.csv", "keys,zh,en,ja\nDLG_1,你好,Hi there,こんにちは\nDLG_3,新句,New,新")}
        workspaceRoot="D:/ws"
        locale="zh-CN"
        onFocusPane={vi.fn()}
        onOpenLink={vi.fn()}
        onSwapPanes={vi.fn()}
        onExitCompare={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "表格 Diff" }));
    const diffTable = screen.getByTestId("csv-table-diff");
    expect(diffTable).toHaveTextContent("Hello");
    expect(diffTable).toHaveTextContent("Hi there");
    expect(screen.getByText(/新增列：ja/)).toBeInTheDocument();
  });

  it("reverts CsvColumnsModal header draft on Escape without closing, disables headerless rename, and renders MainMenu hover bridge", () => {
    const tbl = parseCsvTable("id,name\n1,Alice", true, "zh-CN");
    const onChangeTable = vi.fn();
    const onClose = vi.fn();

    const { rerender, unmount } = render(
      <CsvColumnsModal
        table={tbl}
        hasHeader={true}
        hiddenColKeys={new Set()}
        freezeCount={0}
        onChangeTable={onChangeTable}
        onToggleHiddenCol={vi.fn()}
        onChangeFreezeCount={vi.fn()}
        onClose={onClose}
        t={t}
      />,
    );

    const nameInput = screen.getByLabelText("name") as HTMLInputElement;
    nameInput.focus();
    fireEvent.change(nameInput, { target: { value: "renamed_draft" } });
    expect(nameInput.value).toBe("renamed_draft");

    // Pressing Escape inside header input must revert draft locally WITHOUT closing modal or committing on blur
    fireEvent.keyDown(nameInput, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    expect(onChangeTable).not.toHaveBeenCalled();
    expect(nameInput.value).toBe("name");

    // Headerless CSV disables header renaming inputs cleanly
    rerender(
      <CsvColumnsModal
        table={tbl}
        hasHeader={false}
        hiddenColKeys={new Set()}
        freezeCount={0}
        onChangeTable={onChangeTable}
        onToggleHiddenCol={vi.fn()}
        onChangeFreezeCount={vi.fn()}
        onClose={onClose}
        t={t}
      />,
    );
    expect(screen.getByLabelText("name")).toBeDisabled();
    unmount();

    // MainMenu wraps submenu inside hover-bridged .menu-submenu-anchor inside .menu-submenu-item
    const { container } = render(
      <MainMenu
        hasWorkspace={true}
        recentFolders={["D:\\Docs\\ProjectA"]}
        onNewEntry={vi.fn()}
        onOpenFolder={vi.fn()}
        onOpenFolderNewWindow={vi.fn()}
        onOpenRecent={vi.fn()}
        onReturnWelcome={vi.fn()}
        onOpenSettings={vi.fn()}
        t={t}
      />,
    );
    fireEvent.mouseEnter(screen.getByRole("menuitem", { name: "最近的工作区" }));
    expect(container.querySelector(".menu-submenu-item .menu-submenu-anchor .menu-submenu")).not.toBeNull();
  });

  it("hardens Round-5 UI: IME guards in Modal/FindReplaceBar and exclusive diffMode in SplitCompareView", () => {
    // 1. Modal ignores Escape during IME composition (keyCode 229), closes on normal Escape
    const onModalClose = vi.fn();
    const modalView = render(
      <Modal onClose={onModalClose}>
        <div role="dialog">Body</div>
      </Modal>,
    );
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(onModalClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onModalClose).toHaveBeenCalledTimes(1);
    modalView.unmount();

    // 2. FindReplaceBar ignores IME Enter/Escape and disabled Replace Enter
    const onCloseFind = vi.fn();
    const onNext = vi.fn();
    const onReplaceCurrent = vi.fn();
    const onReplaceAll = vi.fn();
    const findView = render(
      <FindReplaceBar
        query="foo"
        replaceValue="bar"
        showReplace={true}
        canReplace={true}
        caseSensitive={false}
        regex={false}
        wholeWord={false}
        inSelection={false}
        matchCount={0}
        activeIndex={0}
        openSignal={1}
        onQueryChange={vi.fn()}
        onReplaceChange={vi.fn()}
        onToggleReplace={vi.fn()}
        onToggleCaseSensitive={vi.fn()}
        onToggleRegex={vi.fn()}
        onToggleWholeWord={vi.fn()}
        onToggleInSelection={vi.fn()}
        onPrev={vi.fn()}
        onNext={onNext}
        onReplaceCurrent={onReplaceCurrent}
        onReplaceAll={onReplaceAll}
        onSwitchToProjectSearch={vi.fn()}
        onClose={onCloseFind}
        t={t}
      />,
    );
    const findInput = screen.getByPlaceholderText("查找…");
    const replaceInput = screen.getByPlaceholderText("替换为…");
    fireEvent.keyDown(findInput, { key: "Enter", keyCode: 229 });
    expect(onNext).not.toHaveBeenCalled();
    fireEvent.keyDown(findInput, { key: "Escape", keyCode: 229 });
    expect(onCloseFind).not.toHaveBeenCalled();
    // matchCount === 0 -> replaceDisabled -> Enter in replace input must NOT invoke onReplaceCurrent/All
    fireEvent.keyDown(replaceInput, { key: "Enter" });
    fireEvent.keyDown(replaceInput, { key: "Enter", ctrlKey: true });
    expect(onReplaceCurrent).not.toHaveBeenCalled();
    expect(onReplaceAll).not.toHaveBeenCalled();
    findView.unmount();

    // 3. SplitCompareView keeps diff modes mutually exclusive and shows empty-filter notice
    const makeJsonTab = (name: string, content: string) => ({
      node: { name, path: `D:\\ws\\${name}`, is_dir: false, extension: "json" as const },
      content,
      savedContent: content,
      viewMode: "split" as const,
      jsonViewMode: "code" as const,
      csvViewMode: "table" as const,
      csvHasHeader: true,
      dirty: false,
      loaded: true,
    });
    const leftTab = makeJsonTab("a.json", '{"same": 1, "changed": "old"}');
    const rightTab = makeJsonTab("b.json", '{"same": 1, "changed": "new"}');
    const { container } = render(
      <SplitCompareView
        leftTab={leftTab}
        rightTab={rightTab}
        activePath={leftTab.node.path}
        workspaceRoot="D:\\ws"
        resolvedTheme="light"
        locale="zh-CN"
        onFocusPane={vi.fn()}
        onOpenLink={vi.fn()}
        onSwapPanes={vi.fn()}
        onExitCompare={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );
    // Switch to Text Diff, then directly to JSON Diff -> Text Diff panel must unmount cleanly
    fireEvent.click(screen.getByRole("button", { name: /文本 Diff/ }));
    expect(container.querySelector(".text-diff-body")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /结构 Diff/ }));
    expect(container.querySelector(".text-diff-body")).toBeNull();
    expect(container.querySelector(".json-diff-body")).not.toBeNull();
    // Filter by "新增" (0 added keys) -> shows empty-filter message instead of blank area
    fireEvent.click(screen.getByRole("button", { name: /^新增/ }));
    expect(screen.getByText("当前筛选条件下无匹配结果")).toBeInTheDocument();
  });

  it("guards stale SearchModal Enter and avoids duplicate CsvColumnsModal rename commits", () => {
    // 1. SearchModal Enter during stale debounce triggers onSearch instead of jumping to stale match
    const onSearch = vi.fn();
    const onSelectMatch = vi.fn();
    const searchView = render(
      <SearchModal
        hasActiveFile={true}
        workspaceRoot="D:\\ws"
        query="newQuery"
        searchedQuery="oldQuery"
        searchStale={true}
        matches={[{ path: "D:\\ws\\a.md", line: 1, text: "oldQuery" }]}
        onQueryChange={vi.fn()}
        onSearch={onSearch}
        onSelectMatch={onSelectMatch}
        onClose={vi.fn()}
        t={t}
      />,
    );
    const searchInput = screen.getByDisplayValue("newQuery");
    fireEvent.keyDown(searchInput, { key: "Enter" });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onSelectMatch).not.toHaveBeenCalled();
    searchView.unmount();

    // 2. CsvColumnsModal Enter commits rename once even when blur follows immediately
    const onChangeTable = vi.fn();
    const tbl = parseCsvTable("name,age\nAlice,30", true, "zh-CN");
    const colView = render(
      <CsvColumnsModal
        table={tbl}
        hasHeader={true}
        hiddenColKeys={new Set()}
        freezeCount={0}
        onChangeTable={onChangeTable}
        onToggleHiddenCol={vi.fn()}
        onChangeFreezeCount={vi.fn()}
        onClose={vi.fn()}
        t={t}
      />,
    );
    const colNameInput = screen.getByDisplayValue("name");
    fireEvent.change(colNameInput, { target: { value: "full_name" } });
    fireEvent.keyDown(colNameInput, { key: "Enter" });
    fireEvent.blur(colNameInput);
    expect(onChangeTable).toHaveBeenCalledTimes(1);
    colView.unmount();
  });

  it("preserves local file:// and Windows paths in MarkdownPreviewArticle, matches code-span heading IDs, and avoids leaking DOM node attributes", () => {
    const onOpenLink = vi.fn();
    const onToggleTask = vi.fn();
    const doc = [
      "## Link `[[Target|Alias]]` syntax",
      "",
      "[File URI](file:///C:/docs/spec.md)",
      "[Win Path](C:/docs/spec.md)",
      "",
      "- [ ] First task",
    ].join("\n");

    const { container } = render(
      <MarkdownPreviewArticle
        value={doc}
        workspaceRoot="C:/docs"
        filePath="C:/docs/readme.md"
        onOpenLink={onOpenLink}
        onToggleTask={onToggleTask}
        t={t}
      />,
    );

    // Heading ID must match extractMarkdownHeadingsCore slug (no double-stripping of [[Target|Alias]])
    const h2 = container.querySelector("h2");
    expect(h2?.id).toBe("link-targetalias-syntax");

    // Local file:// and Windows C:/ links must NOT be stripped by urlTransform, nor leak `node="[object Object]"`
    const anchors = Array.from(container.querySelectorAll("a"));
    expect(anchors[0]?.getAttribute("href")).toBe("file:///C:/docs/spec.md");
    expect(anchors[1]?.getAttribute("href")).toBe("C:/docs/spec.md");
    expect(anchors[0]?.hasAttribute("node")).toBe(false);

    // Task checkbox must NOT leak `node` attribute and passes both index & exact 1-based sourceLine
    const checkbox = container.querySelector<HTMLInputElement>("input.md-task-checkbox");
    expect(checkbox).not.toBeNull();
    expect(checkbox?.hasAttribute("node")).toBe(false);
    fireEvent.click(checkbox!);
    expect(onToggleTask).toHaveBeenCalledWith(0, 6);
  });

  it("renders Godot BBCode [hr]/[tab], honors PlainTextEditor fastMode, and syncs JsonEditor via minimal diff", () => {
    // 1. GodotBbcodeView renders [tab] and [hr] nodes cleanly without leaking raw tag syntax
    const bbView = render(
      <GodotBbcodeView text="A[tab]B[hr]C" mode="rendered" t={t} />,
    );
    expect(bbView.container.querySelector(".godot-bb-tab")).not.toBeNull();
    expect(bbView.container.querySelector(".godot-bb-hr")).not.toBeNull();
    expect(bbView.container.textContent).not.toContain("[tab]");
    expect(bbView.container.textContent).not.toContain("[hr]");
    bbView.unmount();

    // 2. PlainTextEditor respects explicit fastMode override regardless of file length
    const ptView = render(
      <PlainTextEditor
        value="2026-12-13 INFO boot"
        filePath="D:\\ws\\app.log"
        fastMode={true}
        onChange={vi.fn()}
        t={t}
      />,
    );
    expect(screen.getByText("大文件保护模式：已关闭语法着色以保持流畅")).toBeInTheDocument();
    ptView.rerender(
      <PlainTextEditor
        value="2026-12-13 INFO boot"
        filePath="D:\\ws\\app.log"
        fastMode={false}
        onChange={vi.fn()}
        t={t}
      />,
    );
    expect(screen.queryByText("大文件保护模式：已关闭语法着色以保持流畅")).not.toBeInTheDocument();
    ptView.unmount();

    // 3. JsonEditor applies external value updates via minimal diff while preserving cursor position
    const cmRef = createRef<ReactCodeMirrorRef>();
    const onChange = vi.fn();
    const initialJson = '{\n  "alpha": 1,\n  "beta": 2\n}';
    const jsonView = render(
      <JsonEditor
        value={initialJson}
        fileName="test.json"
        filePath="D:\\ws\\test.json"
        resolvedTheme="light"
        onChange={onChange}
        onAction={vi.fn()}
        editorRef={cmRef}
        t={t}
      />,
    );
    const view = cmRef.current?.view;
    expect(view).toBeTruthy();
    const cursorPos = initialJson.indexOf('"alpha"') + 3;
    view!.dispatch({ selection: { anchor: cursorPos } });
    const updatedJson = '{\n  "alpha": 1,\n  "beta": 999\n}';
    jsonView.rerender(
      <JsonEditor
        value={updatedJson}
        fileName="test.json"
        filePath="D:\\ws\\test.json"
        resolvedTheme="light"
        onChange={onChange}
        onAction={vi.fn()}
        editorRef={cmRef}
        t={t}
      />,
    );
    expect(cmRef.current?.view?.state.doc.toString()).toBe(updatedJson);
    expect(cmRef.current?.view?.state.selection.main.head).toBe(cursorPos);
    expect(onChange).not.toHaveBeenCalled();
    jsonView.unmount();
  });

  it("verifies Round-9 UI fixes: Excel toolbar guard, CSV modal paste isolation, JsonTreeView reorder & preview truncation, and Markdown fastMode highlight", () => {
    // 1. CsvEditor hides "转换为当前分隔符" on Excel (.xlsx) workbooks even with delimiterOverride=","
    const onChangeTable = vi.fn();
    const csvTable = parseCsvTable("id,status,val\n1,Active,10\n2,Closed,20", true, "zh-CN");
    const gridRef = createRef<AgGridReact<CsvGridRow>>();
    const excelView = render(
      <CsvEditor
        table={csvTable}
        fileName="report.xlsx"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={14}
        hasHeader={true}
        delimiterOverride=","
        xlsxSheets={["Sheet1", "Sheet2"]}
        activeXlsxSheet="Sheet1"
        onChangeDelimiter={vi.fn()}
        onConvertDelimiter={vi.fn()}
        onRowsChange={vi.fn()}
        onChangeTable={onChangeTable}
        onToggleHeader={vi.fn()}
        onFormatCsv={vi.fn()}
        onAddRow={vi.fn()}
        onDeleteRows={vi.fn()}
        gridRef={gridRef}
        t={t}
      />,
    );
    expect(excelView.queryByText("转换为当前分隔符")).toBeNull();

    // 2. Opening a CSV modal (e.g. Export) blocks background 2D Ctrl+V paste and Ctrl+D from mutating table
    fireEvent.click(excelView.getByRole("button", { name: "多格式导出" }));
    const dialog = excelView.getByRole("dialog", { name: "多格式导出与转写" });
    fireEvent.paste(dialog, {
      clipboardData: { getData: () => "SQL_LINE_1\tBAD\nSQL_LINE_2\tBAD" },
    });
    fireEvent.keyDown(dialog, { key: "d", ctrlKey: true });
    expect(onChangeTable).not.toHaveBeenCalled();
    excelView.unmount();

    // 3. JsonTreeView clears inline edit state when reordering array items AND truncates huge "$" JSONPath preview
    const onTreeChange = vi.fn();
    const hugeJson = JSON.stringify({
      items: ["Alpha", "Beta"],
      blob: "x".repeat(600),
    });
    const treeView = render(
      <JsonTreeView
        value={hugeJson}
        filePath="D:\\ws\\items.json"
        onChange={onTreeChange}
        onSwitchToCode={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );
    const filterInput = treeView.getByRole("textbox", { name: /筛选|JSONPath/i });
    fireEvent.change(filterInput, { target: { value: "$" } });
    const previewCode = treeView.container.querySelector(".json-path-preview");
    expect(previewCode?.textContent?.length ?? 0).toBeLessThanOrEqual(162);
    expect(previewCode?.textContent?.endsWith("…")).toBe(true);

    // Clear filter, open inline editor on "Alpha", reorder down -> editor closes cleanly
    fireEvent.change(filterInput, { target: { value: "" } });
    fireEvent.doubleClick(treeView.getByText('"Alpha"'));
    expect(treeView.container.querySelector(".json-inline-input")).toBeTruthy();
    const moveDownBtn = treeView.container.querySelector<HTMLButtonElement>('button[title="下移元素"]');
    expect(moveDownBtn).toBeTruthy();
    fireEvent.click(moveDownBtn!);
    expect(treeView.container.querySelector(".json-inline-input")).toBeNull();
    treeView.unmount();

    // 4. MarkdownPreviewArticle retains .is-active search mark when toggling fastMode
    const mdSample = "```js\nconst target = 42;\n```\n\ntarget outside";
    const onCount = vi.fn();
    const preview = render(
      <MarkdownPreviewArticle
        value={mdSample}
        fastMode={false}
        onOpenLink={vi.fn()}
        searchHighlight={{ query: "target", caseSensitive: false, regex: false, activeIndex: 0, focusNonce: 1 }}
        onPreviewMatchCount={onCount}
        t={t}
      />,
    );
    expect(preview.container.querySelectorAll("mark.md-search-mark.is-active").length).toBe(1);
    preview.rerender(
      <MarkdownPreviewArticle
        value={mdSample}
        fastMode={true}
        onOpenLink={vi.fn()}
        searchHighlight={{ query: "target", caseSensitive: false, regex: false, activeIndex: 0, focusNonce: 1 }}
        onPreviewMatchCount={onCount}
        t={t}
      />,
    );
    expect(preview.container.querySelectorAll("mark.md-search-mark.is-active").length).toBe(1);
    preview.unmount();
  });

  it("verifies Round-10 UI fixes: Markdown search scroll stability, preview dblclick guard, JSON compare sync scroll, Tree clone & IME, and StatusBar encoding reset", () => {
    // 1. MarkdownPreviewArticle does NOT call scrollIntoView again when only `value` changes (typing in Split mode)
    const scrollIntoViewMock = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewMock;
    try {
      const preview = render(
        <MarkdownPreviewArticle
          value={"intro line\n\nbody line"}
          onOpenLink={vi.fn()}
          searchHighlight={{ query: "intro", caseSensitive: false, regex: false, activeIndex: 0, focusNonce: 1 }}
          t={t}
        />,
      );
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      // Typing in the editor changes `value` while searchHighlight stays the same -> must NOT jump scroll
      preview.rerender(
        <MarkdownPreviewArticle
          value={"intro line\n\nbody line edited"}
          onOpenLink={vi.fn()}
          searchHighlight={{ query: "intro", caseSensitive: false, regex: false, activeIndex: 0, focusNonce: 1 }}
          t={t}
        />,
      );
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
      // Pressing Next Match increments focusNonce -> SHOULD scroll
      preview.rerender(
        <MarkdownPreviewArticle
          value={"intro line\n\nbody line edited"}
          onOpenLink={vi.fn()}
          searchHighlight={{ query: "intro", caseSensitive: false, regex: false, activeIndex: 0, focusNonce: 2 }}
          t={t}
        />,
      );
      expect(scrollIntoViewMock).toHaveBeenCalledTimes(2);
      preview.unmount();
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }

    // 2. Double-clicking a task checkbox in Preview mode does NOT switch into Split mode
    const onRequestSplitMode = vi.fn();
    const mdEditor = render(
      <MarkdownEditor
        value={"- [ ] Task item"}
        viewMode="preview"
        filePath="D:\\ws\\todo.md"
        resolvedTheme="light"
        syncScroll={true}
        outlineOpen={false}
        onCloseOutline={vi.fn()}
        onChange={vi.fn()}
        onOpenLink={vi.fn()}
        onRequestSplitMode={onRequestSplitMode}
        t={t}
      />,
    );
    const checkbox = mdEditor.container.querySelector<HTMLInputElement>("input.md-task-checkbox");
    expect(checkbox).toBeTruthy();
    fireEvent.doubleClick(checkbox!);
    expect(onRequestSplitMode).not.toHaveBeenCalled();
    mdEditor.unmount();

    // 3. SplitCompareView sync scroll works on JSON panes by capturing scroll from `.json-tree-scroll`
    const jsonLeft = JSON.stringify({ a: 1, b: 2, c: 3 }, null, 2);
    const jsonRight = JSON.stringify({ a: 1, b: 9, c: 3 }, null, 2);
    const compareView = render(
      <SplitCompareView
        leftTab={{
          node: { name: "a.json", path: "D:\\ws\\a.json", is_dir: false, extension: "json" },
          content: jsonLeft,
          savedContent: jsonLeft,
          viewMode: "preview",
          jsonViewMode: "tree",
          csvViewMode: "table",
          csvHasHeader: true,
        }}
        rightTab={{
          node: { name: "b.json", path: "D:\\ws\\b.json", is_dir: false, extension: "json" },
          content: jsonRight,
          savedContent: jsonRight,
          viewMode: "preview",
          jsonViewMode: "tree",
          csvViewMode: "table",
          csvHasHeader: true,
        }}
        activePath="D:\\ws\\a.json"
        workspaceRoot="D:\\ws"
        locale="zh-CN"
        resolvedTheme="light"
        onFocusPane={vi.fn()}
        onOpenLink={vi.fn()}
        onSwapPanes={vi.fn()}
        onExitCompare={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(compareView.getByRole("button", { name: "同步滚动" }));
    const scrollers = compareView.container.querySelectorAll<HTMLElement>(".json-tree-scroll");
    expect(scrollers.length).toBe(2);
    Object.defineProperty(scrollers[0], "scrollHeight", { value: 1000, configurable: true });
    Object.defineProperty(scrollers[0], "clientHeight", { value: 200, configurable: true });
    Object.defineProperty(scrollers[1], "scrollHeight", { value: 600, configurable: true });
    Object.defineProperty(scrollers[1], "clientHeight", { value: 200, configurable: true });
    scrollers[0].scrollTop = 400; // 50% of 800
    fireEvent.scroll(scrollers[0]);
    expect(scrollers[1].scrollTop).toBe(200); // 50% of 400
    compareView.unmount();

    // 4. JsonTreeView clears inline edit on duplicate AND ignores IME Enter (keyCode 229)
    const onTreeChange = vi.fn();
    const treeView = render(
      <JsonTreeView
        value={JSON.stringify(["Alpha", "Beta"])}
        filePath="D:\\ws\\arr.json"
        onChange={onTreeChange}
        onSwitchToCode={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );
    fireEvent.doubleClick(treeView.getByText('"Beta"'));
    const input = treeView.container.querySelector<HTMLInputElement>(".json-inline-input");
    expect(input).toBeTruthy();
    // IME Enter (keyCode 229) must NOT prematurely commit and close the inline editor
    fireEvent.keyDown(input!, { key: "Enter", keyCode: 229 });
    expect(treeView.container.querySelector(".json-inline-input")).toBeTruthy();
    expect(onTreeChange).not.toHaveBeenCalled();
    // Cloning $[0] must close the inline editor so shifted index $[1] cannot be overwritten
    const cloneBtns = treeView.container.querySelectorAll<HTMLButtonElement>('button[title*="克隆节点"]');
    expect(cloneBtns.length).toBeGreaterThan(0);
    fireEvent.click(cloneBtns[0]);
    expect(treeView.container.querySelector(".json-inline-input")).toBeNull();
    treeView.unmount();

    // 5. StatusBar closes encoding menu when switching to an .xlsx tab so Escape is not swallowed
    const statusView = render(
      <StatusBar
        fileKind="text"
        filePath="D:\\ws\\notes.txt"
        content="hello"
        fileEncoding="utf-8"
        isDirty={false}
        saveState="idle"
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onChangeEncoding={vi.fn()}
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(statusView.getByRole("button", { name: "文件编码" }));
    expect(statusView.getByRole("menu", { name: "文件编码" })).toBeTruthy();
    statusView.rerender(
      <StatusBar
        fileKind="csv"
        filePath="D:\\ws\\book.xlsx"
        content="a,b\n1,2"
        fileEncoding="utf-8"
        isDirty={false}
        saveState="idle"
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onChangeEncoding={vi.fn()}
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    // Switch back to notes.txt -> encoding menu must stay closed (not spontaneously reopen)
    statusView.rerender(
      <StatusBar
        fileKind="text"
        filePath="D:\\ws\\notes.txt"
        content="hello"
        fileEncoding="utf-8"
        isDirty={false}
        saveState="idle"
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onChangeEncoding={vi.fn()}
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    expect(statusView.queryByRole("menu", { name: "文件编码" })).toBeNull();
    statusView.unmount();
  });

  it("verifies Round-11 UI fixes: Excel CSV comma export on TSV, CleaningModal Tab 2 scope, JSONC Schema loading, and JsonTableView rollback", async () => {
    // Item 3: CsvExportModal forces comma delimiter for Excel CSV even when source is TSV
    const tsvTable = parseCsvTable("id\tname\n1\tAlice\n2\tBob", true, "zh-CN", "\t");
    const exportView = render(
      <CsvExportModal
        table={tsvTable}
        displayedRows={tsvTable.rows}
        visibleColKeys={tsvTable.keys}
        hasHeader={true}
        fileName="users.tsv"
        onClose={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(exportView.getByRole("tab", { name: "Excel CSV" }));
    const previewPre = exportView.container.querySelector("pre");
    expect(previewPre?.textContent).toContain("id,name");
    expect(previewPre?.textContent).toContain("1,Alice");
    expect(previewPre?.textContent).not.toContain("\t");
    exportView.unmount();

    // Item 16: CsvCleaningModal Tab 1 "仅作用于当前筛选行" does NOT silently leak into Tab 2 transforms
    const fullTable = parseCsvTable("id,name\n1,alice\n2,bob", true, "zh-CN");
    const filteredOnlyRow0 = [fullTable.rows[0]];
    const onApplyTable = vi.fn();
    const cleanView = render(
      <CsvCleaningModal
        table={fullTable}
        displayedRows={filteredOnlyRow0}
        initialColKey="column_1"
        onApplyTable={onApplyTable}
        onClose={vi.fn()}
        t={t}
      />,
    );
    // Check "仅作用于当前筛选行" on Tab 1
    fireEvent.click(cleanView.getByLabelText("仅作用于当前筛选行"));
    // Switch to Tab 2 ("清洗与列变换") -> its own scope checkbox starts unchecked -> transforms ALL rows
    fireEvent.click(cleanView.getByRole("tab", { name: "清洗与列变换" }));
    const tab2ScopeCheckbox = cleanView.getByLabelText("仅作用于当前筛选行") as HTMLInputElement;
    expect(tab2ScopeCheckbox.checked).toBe(false);
    fireEvent.click(cleanView.getByRole("button", { name: "转大写" }));
    expect(onApplyTable).toHaveBeenCalledTimes(1);
    expect(onApplyTable.mock.calls[0][0].rows.map((r: CsvGridRow) => r.column_1)).toEqual([
      "ALICE",
      "BOB",
    ]);
    // Explicitly enabling Tab 2's scope checkbox restricts transform to displayedRows only
    fireEvent.click(tab2ScopeCheckbox);
    expect(tab2ScopeCheckbox.checked).toBe(true);
    fireEvent.click(cleanView.getByRole("button", { name: "转大写" }));
    expect(onApplyTable).toHaveBeenCalledTimes(2);
    expect(onApplyTable.mock.calls[1][0].rows.map((r: CsvGridRow) => r.column_1)).toEqual([
      "ALICE",
      "bob",
    ]);
    cleanView.unmount();

    // Item 13: JsonEditor loads local .schema.jsonc containing comments and trailing commas
    const jsoncSchema = [
      "{",
      "  // JSONC schema comment",
      '  "type": "object",',
      '  "required": ["id",],',
      "  /* block comment */",
      '  "properties": {',
      '    "id": { "type": "integer", },',
      "  },",
      "}",
    ].join("\n");
    readTextFileMock.mockResolvedValueOnce(jsoncSchema);
    const jsonEditorView = render(
      <JsonEditor
        value={JSON.stringify({ $schema: "./cfg.schema.jsonc", id: "not-int" }, null, 2)}
        fileName="cfg.json"
        filePath="D:/ws/cfg.json"
        workspaceRoot="D:/ws"
        workspaceTree={[
          {
            name: "cfg.schema.jsonc",
            path: "D:/ws/cfg.schema.jsonc",
            is_dir: false,
            extension: "json",
          },
        ]}
        resolvedTheme="light"
        onChange={vi.fn()}
        onAction={vi.fn()}
        editorRef={createRef<ReactCodeMirrorRef>()}
        t={t}
      />,
    );
    await waitFor(() => {
      expect(jsonEditorView.getByTestId("json-schema-banner")).toHaveTextContent("1 / 1");
      expect(jsonEditorView.getByRole("button", { name: /Schema：1 项问题/ })).toBeInTheDocument();
    });
    jsonEditorView.unmount();

    // Item 2: JsonTableView rolls back grid cell when coerced edit is unchanged (e.g. boolean true -> "1")
    const onJsonTableChange = vi.fn();
    const jsonTableView = render(
      <JsonTableView
        value={JSON.stringify([{ id: 1, active: true }])}
        filePath="D:/ws/items.json"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={13}
        onChange={onJsonTableChange}
        onSwitchToCode={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );
    await waitFor(() => {
      expect(jsonTableView.container.querySelector('.ag-cell[col-id="active"]')).toBeTruthy();
    });
    const activeCell = jsonTableView.container.querySelector<HTMLElement>('.ag-cell[col-id="active"]')!;
    fireEvent.doubleClick(activeCell);
    const cellInput = await waitFor(() => {
      const inp = jsonTableView.container.querySelector<HTMLInputElement>("input.ag-input-field-input");
      expect(inp).toBeTruthy();
      return inp!;
    });
    fireEvent.change(cellInput, { target: { value: "1" } });
    fireEvent.keyDown(cellInput, { key: "Enter", code: "Enter" });
    await waitFor(() => {
      expect(
        jsonTableView.container.querySelector('.ag-cell[col-id="active"]')?.textContent,
      ).toBe("true");
    });
    expect(onJsonTableChange).not.toHaveBeenCalled();
    jsonTableView.unmount();
  });

  it("verifies Round-12 UI fixes #6, #20, #21, #24, #27, #35: zenMode popover closure, CSV selection/filter-remap/no-op paste, CJK SQL export & MD heading slugs", async () => {
    // #6: Sidebar closes filters popover when visible becomes false; EditorHeader & StatusBar close popovers on zenMode
    const sidebarView = render(
      <Sidebar
        workspaceName="ws"
        width={264}
        visible={true}
        nodes={[]}
        expanded={new Set()}
        kinds={new Set(["md", "json", "text", "csv"])}
        canGoBack={false}
        canGoForward={false}
        menuOpen={false}
        findShortcut="Ctrl+F"
        themePreference="light"
        locale="zh-CN"
        onToggleMenu={vi.fn()}
        onCollapseSidebar={vi.fn()}
        onOpenSearch={vi.fn()}
        onHistory={vi.fn()}
        onToggleKind={vi.fn()}
        onLocateActive={vi.fn()}
        onNewEntry={vi.fn()}
        onToggleDir={vi.fn()}
        onOpenFile={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onSelectTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        onOpenSettings={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(sidebarView.getByLabelText("筛选文件类型"));
    expect(sidebarView.getByLabelText(/^JSON\b/)).toBeInTheDocument();
    sidebarView.rerender(
      <Sidebar
        workspaceName="ws"
        width={264}
        visible={false}
        nodes={[]}
        expanded={new Set()}
        kinds={new Set(["md", "json", "text", "csv"])}
        canGoBack={false}
        canGoForward={false}
        menuOpen={false}
        findShortcut="Ctrl+F"
        themePreference="light"
        locale="zh-CN"
        onToggleMenu={vi.fn()}
        onCollapseSidebar={vi.fn()}
        onOpenSearch={vi.fn()}
        onHistory={vi.fn()}
        onToggleKind={vi.fn()}
        onLocateActive={vi.fn()}
        onNewEntry={vi.fn()}
        onToggleDir={vi.fn()}
        onOpenFile={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onSelectTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        onOpenSettings={vi.fn()}
        t={t}
      />,
    );
    expect(sidebarView.queryByLabelText(/^JSON\b/)).toBeNull();
    sidebarView.unmount();

    const headerView = render(
      <EditorHeader
        workspaceRoot="D:\\ws"
        currentPath="D:\\ws\\README.md"
        fileKind="md"
        sidebarVisible={true}
        menuOpen={false}
        maximized={false}
        viewMode="split"
        zenMode={false}
        outlineOpen={false}
        jsonViewMode="code"
        csvViewMode="table"
        isDirty={false}
        saveState="idle"
        onExpandSidebar={vi.fn()}
        onToggleMenu={vi.fn()}
        onOpenSearch={vi.fn()}
        onOpenSettings={vi.fn()}
        onSave={vi.fn()}
        onMarkdownMode={vi.fn()}
        onToggleOutline={vi.fn()}
        onJsonViewMode={vi.fn()}
        onCsvViewMode={vi.fn()}
        onCloseWindow={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(headerView.getByRole("button", { name: "文档菜单" }));
    expect(headerView.getByRole("dialog", { name: "文档菜单" })).toBeInTheDocument();
    headerView.rerender(
      <EditorHeader
        workspaceRoot="D:\\ws"
        currentPath="D:\\ws\\README.md"
        fileKind="md"
        sidebarVisible={true}
        menuOpen={false}
        maximized={false}
        viewMode="split"
        zenMode={true}
        outlineOpen={false}
        jsonViewMode="code"
        csvViewMode="table"
        isDirty={false}
        saveState="idle"
        onExpandSidebar={vi.fn()}
        onToggleMenu={vi.fn()}
        onOpenSearch={vi.fn()}
        onOpenSettings={vi.fn()}
        onSave={vi.fn()}
        onMarkdownMode={vi.fn()}
        onToggleOutline={vi.fn()}
        onJsonViewMode={vi.fn()}
        onCsvViewMode={vi.fn()}
        onCloseWindow={vi.fn()}
        t={t}
      />,
    );
    expect(headerView.queryByRole("dialog", { name: "文档菜单" })).toBeNull();
    headerView.unmount();

    const statusView = render(
      <StatusBar
        fileKind="text"
        filePath="D:\\ws\\notes.txt"
        content="hello"
        fileEncoding="utf-8"
        isDirty={false}
        saveState="idle"
        zenMode={false}
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onChangeEncoding={vi.fn()}
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(statusView.getByRole("button", { name: "文件编码" }));
    expect(statusView.getByRole("menu", { name: "文件编码" })).toBeInTheDocument();
    statusView.rerender(
      <StatusBar
        fileKind="text"
        filePath="D:\\ws\\notes.txt"
        content="hello"
        fileEncoding="utf-8"
        isDirty={false}
        saveState="idle"
        zenMode={true}
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onChangeEncoding={vi.fn()}
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    expect(statusView.queryByRole("menu", { name: "文件编码" })).toBeNull();
    statusView.unmount();

    // #24: CsvExportModal preserves CJK/Unicode table name instead of mangling to "____"
    const cjkTable = parseCsvTable("编号,名称\n1,铁剑", true, "zh-CN");
    const cjkExport = render(
      <CsvExportModal
        table={cjkTable}
        displayedRows={cjkTable.rows}
        visibleColKeys={cjkTable.keys}
        hasHeader={true}
        fileName="订单明细.csv"
        onClose={vi.fn()}
        t={t}
      />,
    );
    const sqlPreview = cjkExport.container.querySelector("pre")?.textContent ?? "";
    expect(sqlPreview).toContain("INSERT INTO `订单明细`");
    expect(sqlPreview).not.toContain("____");
    cjkExport.unmount();

    // #20, #21, #27: CsvEditor clears AG Grid selection after row delete, remaps filterModel on col delete, and ignores no-op 2D paste
    const gridRef = createRef<AgGridReact<CsvGridRow>>();
    const onExternalChangeSpy = vi.fn();
    function StatefulCsvHarness() {
      const [table, setTable] = useState(() =>
        parseCsvTable("id,status,val\n1,Active,10\n2,Closed,20\n3,Pending,30", true, "zh-CN"),
      );
      return (
        <div>
          <button
            type="button"
            data-testid="ext-replace-table"
            onClick={() =>
              setTable(parseCsvTable("id,status,val\n99,External,999", true, "zh-CN"))
            }
          >
            ext
          </button>
          <CsvEditor
            table={table}
            fileName="orders.csv"
            resolvedTheme="light"
            fontFamily="JetBrains Mono"
            fontSize={13}
            hasHeader={true}
            onRowsChange={(rows) => setTable((prev) => ({ ...prev, rows }))}
            onChangeTable={(next) => {
              onExternalChangeSpy(next);
              setTable({
                ...next,
                rows: next.rows.map((r, i) => ({ ...r, __rowId: `row-${i}` })),
              });
            }}
            onToggleHeader={vi.fn()}
            onFormatCsv={vi.fn()}
            onAddRow={vi.fn()}
            onDeleteRows={vi.fn()}
            gridRef={gridRef}
            t={t}
          />
        </div>
      );
    }

    const csvHarness = render(<StatefulCsvHarness />);
    await waitFor(() => {
      expect(gridRef.current?.api).toBeTruthy();
      expect(gridRef.current?.api.getDisplayedRowCount()).toBe(3);
    });

    // #20: Select row 0 and delete via toolbar -> selection must be cleared (no ghost selection on shifted row 0)
    const row0Node = gridRef.current!.api.getDisplayedRowAtIndex(0);
    row0Node?.setSelected(true);
    await waitFor(() => {
      expect(gridRef.current!.api.getSelectedRows()).toHaveLength(1);
    });
    const deleteSelectedBtn = csvHarness.getByRole("button", { name: /^删除选中/ });
    fireEvent.click(deleteSelectedBtn);
    await waitFor(() => {
      expect(gridRef.current!.api.getDisplayedRowCount()).toBe(2);
      expect(gridRef.current!.api.getSelectedRows()).toHaveLength(0);
    });

    // #21: Filter on column_1 (status = "Closed"), then delete column_0 (id) via CsvColumnsModal -> filter remaps to column_0
    gridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "Closed" },
    });
    await waitFor(() => {
      expect(gridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    fireEvent.click(csvHarness.getByRole("button", { name: "列管理" }));
    const colDialog = await csvHarness.findByRole("dialog", { name: "列管理与冻结" });
    const deleteColBtns = colDialog.querySelectorAll<HTMLButtonElement>('button[title="删除列"]');
    expect(deleteColBtns.length).toBeGreaterThan(0);
    fireEvent.click(deleteColBtns[0]);
    await waitFor(() => {
      const fm = gridRef.current!.api.getFilterModel() as Record<string, unknown>;
      expect(fm.column_0).toBeTruthy();
      expect(fm.column_1).toBeUndefined();
      expect(gridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    fireEvent.keyDown(window, { key: "Escape" });

    // #27: No-op 2D paste matching current cell values must NOT mutate table or shield undo stack from external replacement
    gridRef.current!.api.setFilterModel(null);
    await waitFor(() => {
      expect(gridRef.current!.api.getDisplayedRowCount()).toBe(2);
    });
    const firstCell = csvHarness.container.querySelector<HTMLElement>('.ag-cell[col-id="column_0"]')!;
    fireEvent.click(firstCell);
    gridRef.current!.api.setFocusedCell(0, "column_0");
    await waitFor(() => {
      const formulaInput = csvHarness.container.querySelector<HTMLInputElement>(".csv-formula-input");
      expect(formulaInput?.value).toBe("Closed");
    });
    const prevCalls = onExternalChangeSpy.mock.calls.length;
    const pasteTarget = csvHarness.container.querySelector<HTMLElement>(".csv-wrapper")!;
    fireEvent.paste(pasteTarget, {
      clipboardData: { getData: () => "Closed\t20" },
    });
    expect(onExternalChangeSpy.mock.calls.length).toBe(prevCalls);
    // External file reload immediately afterwards must clear the undo stack (Undo disabled)
    fireEvent.click(csvHarness.getByTestId("ext-replace-table"));
    await waitFor(() => {
      expect(csvHarness.getByRole("button", { name: "撤销" })).toBeDisabled();
    });
    csvHarness.unmount();

    // #35: MarkdownPreviewArticle matches image-heading slug and avoids duplicate id="footnote-label"
    const mdDoc = [
      "## ![Logo](logo.png) Guide",
      "",
      "## footnote-label",
      "",
      "See footnote[^1].",
      "",
      "[^1]: Note text.",
    ].join("\n");
    const mdPreview = render(
      <MarkdownPreviewArticle value={mdDoc} onOpenLink={vi.fn()} t={t} />,
    );
    const headings = Array.from(mdPreview.container.querySelectorAll("h2"));
    expect(headings.find((h) => h.id === "logo-guide")).toBeTruthy();
    const fnIdMatches = mdPreview.container.querySelectorAll('[id="footnote-label"]');
    expect(fnIdMatches.length).toBe(1);
    expect(headings.some((h) => h.id === "footnote-label-1")).toBe(true);
    mdPreview.unmount();
  }, 15_000);

  it("verifies Round-13 UI & blind-spot components: MermaidBlock lightbox, LocalHistoryModal, WhatsNewModal, JavaCodegenModal, PlainTextAnalyzeView, SplitCompareView & MarkdownPreviewArticle", async () => {
    // 1. MermaidBlock (P2 #42): lightbox open/Escape, closes on empty code (no stale open on restore), and shows PNG export error inside lightbox
    const mermaidView = render(
      <MermaidBlock code="graph TD\nA-->B" resolvedTheme="light" t={t} />,
    );
    await waitFor(() => {
      expect(mermaidView.container.querySelector('[data-testid="rendered-mermaid"]')).toBeTruthy();
    });
    fireEvent.click(mermaidView.getByRole("button", { name: "全屏" }));
    expect(screen.getByRole("dialog", { name: "Mermaid 全屏缩放查看" })).toBeInTheDocument();
    // Trigger PNG export with Image failing -> rasterize error must be visible INSIDE lightbox dialog!
    const OrigImage = globalThis.Image;
    class FailingImage {
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onerror?.());
      }
    }
    globalThis.Image = FailingImage as unknown as typeof Image;
    try {
      const lightboxDialog = screen.getByRole("dialog", { name: "Mermaid 全屏缩放查看" });
      fireEvent.click(screen.getByRole("button", { name: "PNG (2x)" }));
      await waitFor(() => {
        expect(lightboxDialog.querySelector('[role="alert"]')).toBeTruthy();
      });
    } finally {
      globalThis.Image = OrigImage;
    }
    // Clearing code must close lightbox & clear exportError so restoring valid code does NOT pop lightbox back open
    mermaidView.rerender(<MermaidBlock code="" resolvedTheme="light" t={t} />);
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Mermaid 全屏缩放查看" })).not.toBeInTheDocument();
    });
    mermaidView.rerender(<MermaidBlock code="graph TD\nC-->D" resolvedTheme="light" t={t} />);
    await waitFor(() => {
      expect(mermaidView.container.querySelector('[data-testid="rendered-mermaid"]')).toBeTruthy();
    });
    expect(screen.queryByRole("dialog", { name: "Mermaid 全屏缩放查看" })).not.toBeInTheDocument();
    expect(mermaidView.container.querySelector('[role="alert"]')).toBeNull();
    mermaidView.unmount();

    // 2. LocalHistoryModal (P2 #16): CRLF-only diff enables Restore button & delete button keyboard Enter isn't swallowed
    const histFile = "D:\\ws\\crlf-test.txt";
    await clearLocalSnapshots(histFile);
    await recordLocalSnapshot(histFile, "line1\r\nline2", "save");
    const onRestore = vi.fn();
    const histView = render(
      <LocalHistoryModal
        filePath={histFile}
        fileName="crlf-test.txt"
        currentContent={"line1\nline2"}
        onRestore={onRestore}
        onClose={vi.fn()}
        t={t}
      />,
    );
    await waitFor(() => {
      expect(histView.getByText("仅换行符差异 (CRLF / LF)")).toBeInTheDocument();
    });
    const restoreBtn = histView.getByRole("button", { name: "恢复此版本" });
    expect(restoreBtn).not.toBeDisabled();
    fireEvent.click(restoreBtn);
    expect(onRestore).toHaveBeenCalledWith("line1\r\nline2");
    // Delete button works without row wrapper intercepting keyboard events
    const delBtn = histView.getByRole("button", { name: "删除此快照" });
    const keyEvent = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    delBtn.dispatchEvent(keyEvent);
    expect(keyEvent.defaultPrevented).toBe(false);
    fireEvent.click(delBtn);
    await waitFor(() => {
      expect(histView.queryByRole("button", { name: "删除此快照" })).toBeNull();
    });
    histView.unmount();
    await clearLocalSnapshots(histFile);

    // 3. WhatsNewModal (P2 #17): translates fallback "更新内容" heading in en-US
    const enT = (key: string, values?: Record<string, string | number>) =>
      translate("en-US", key, values);
    const whatsNew = render(
      <WhatsNewModal
        notice={{
          version: "0.14.0",
          fromVersion: "0.13.6",
          sections: parseChangelogSections("- Fixed critical issues"),
          rawBody: "- Fixed critical issues",
          isPostUpdate: true,
        }}
        onClose={vi.fn()}
        t={enT}
      />,
    );
    expect(whatsNew.getByText("Release Notes")).toBeInTheDocument();
    expect(whatsNew.queryByText("更新内容")).toBeNull();
    whatsNew.unmount();

    // 4. JavaCodegenModal (P2 #24): export .java filename uses disambiguated `public class` name (`StringDto.java`)
    saveExportedTextFileMock.mockClear();
    const javaModal = render(
      <JavaCodegenModal
        jsonText='{"id": 1}'
        fileName="String.json"
        onClose={vi.fn()}
        t={t}
      />,
    );
    const exportJavaBtn = javaModal.getByRole("button", { name: "导出文件…" });
    fireEvent.click(exportJavaBtn);
    await waitFor(() => {
      expect(saveExportedTextFileMock).toHaveBeenCalledWith(
        expect.objectContaining({ defaultPath: "StringDto.java" }),
      );
    });
    javaModal.unmount();

    // 5. PlainTextAnalyzeView (blind-spot coverage + P2 #28 `!` Java properties comment)
    const analyzeView = render(
      <PlainTextAnalyzeView
        value={"! java comment\napp.name = Bob's Cafe # prod\n2026-01-01 ERROR Crash boom"}
        detectedFlavor="ini"
        tailFollow={false}
        onToggleTailFollow={vi.fn()}
        onJumpToEditLine={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(analyzeView.getByRole("tab", { name: "配置透视" }));
    expect(analyzeView.getByText("app.name")).toBeInTheDocument();
    expect(analyzeView.getByText("Bob's Cafe")).toBeInTheDocument();
    expect(analyzeView.queryByText("! java comment")).toBeNull();
    analyzeView.unmount();

    // 6. SplitCompareView (P2 #31): resets diffMode from "json" to "split" when reloaded JSON becomes invalid
    const makeJsonTab = (name: string, content: string) => ({
      node: { name, path: `D:\\ws\\${name}`, is_dir: false, extension: "json" as const },
      content,
      savedContent: content,
      viewMode: "split" as const,
      jsonViewMode: "code" as const,
      csvViewMode: "table" as const,
      csvHasHeader: true,
      csvDelimiterOverride: undefined,
      encoding: "utf-8" as const,
    });
    const cmpBaseProps = {
      workspaceRoot: "D:\\ws",
      resolvedTheme: "light" as const,
      locale: "zh-CN" as const,
      onFocusPane: vi.fn(),
      onOpenLink: vi.fn(),
      onSwapPanes: vi.fn(),
      onExitCompare: vi.fn(),
      onNotify: vi.fn(),
      t,
    };
    const cmpView = render(
      <SplitCompareView
        {...cmpBaseProps}
        leftTab={makeJsonTab("a.json", '{"a": 1}')}
        rightTab={makeJsonTab("b.json", '{"a": 2}')}
      />,
    );
    fireEvent.click(cmpView.getByRole("button", { name: "结构 Diff" }));
    expect(cmpView.getByRole("button", { name: "结构 Diff" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    cmpView.rerender(
      <SplitCompareView
        {...cmpBaseProps}
        leftTab={makeJsonTab("a.json", '{"a": 1}')}
        rightTab={makeJsonTab("b.json", "{invalid json")}
      />,
    );
    await waitFor(() => {
      expect(cmpView.queryByRole("button", { name: "结构 Diff" })).toBeNull();
    });
    // When valid JSON is restored, diffMode must stay reset to "split" (aria-pressed="false"), not jump back to "json"
    cmpView.rerender(
      <SplitCompareView
        {...cmpBaseProps}
        leftTab={makeJsonTab("a.json", '{"a": 1}')}
        rightTab={makeJsonTab("b.json", '{"a": 3}')}
      />,
    );
    await waitFor(() => {
      expect(cmpView.getByRole("button", { name: "结构 Diff" })).toHaveAttribute(
        "aria-pressed",
        "false",
      );
    });
    cmpView.unmount();

    // 7. MarkdownPreviewArticle (P2 #35 & #43): non-first `[!NOTE]` not turned into alert + newline-split task checkbox renders
    const nonFirstAlert = render(
      <MarkdownPreviewArticle
        value={"> ## Heading\n>\n> [!NOTE]\n> body\n\n-\n  [ ] split task"}
        onOpenLink={vi.fn()}
        onToggleTask={vi.fn()}
        t={t}
      />,
    );
    expect(nonFirstAlert.container.querySelector("blockquote[data-alert]")).toBeNull();
    expect(nonFirstAlert.container.querySelector('input[type="checkbox"]')).toBeTruthy();
    nonFirstAlert.unmount();

    // 8. JsonTableView (P1 #17): user field named `__key` in dict mode renders separately from dict key column
    const dictWithUserKey = JSON.stringify({
      alpha: { __key: "inner_val", count: 1 },
      beta: { __key: "other_val", count: 2 },
    });
    const jtv = render(
      <JsonTableView
        value={dictWithUserKey}
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={14}
        onChange={vi.fn()}
        onSwitchToCode={vi.fn()}
        onNotify={vi.fn()}
        t={t}
      />,
    );
    expect(jtv.container.querySelector(".csv-wrapper")).toBeTruthy();
    await waitFor(() => {
      expect(jtv.getByText("alpha")).toBeInTheDocument();
      expect(jtv.getByText("inner_val")).toBeInTheDocument();
    });
    jtv.unmount();
  });

  it("commits CsvEditor inline cell edits despite AG Grid in-place mutation, records Undo, normalizes cleared null to empty string, and skips no-op edits (P0-2)", async () => {
    const editGridRef = createRef<AgGridReact<CsvGridRow>>();
    const onChangeTableSpy = vi.fn();
    const initialTable = parseCsvTable("id,name\n1,Alice\n2,Charlie", true, "zh-CN");
    const initialRow0Ref = initialTable.rows[0];

    function InlineEditHarness() {
      const [tbl, setTbl] = useState(initialTable);
      return (
        <CsvEditor
          table={tbl}
          fileName="users.csv"
          resolvedTheme="light"
          fontFamily="JetBrains Mono"
          fontSize={13}
          hasHeader={true}
          gridRef={editGridRef}
          onRowsChange={(rows) => setTbl((prev) => ({ ...prev, rows }))}
          onChangeTable={(next) => {
            onChangeTableSpy(next);
            setTbl(next);
          }}
          onToggleHeader={vi.fn()}
          onFormatCsv={vi.fn()}
          onAddRow={vi.fn()}
          onDeleteRows={vi.fn()}
          t={t}
        />
      );
    }

    const editView = render(<InlineEditHarness />);
    await waitFor(() => {
      expect(editGridRef.current?.api).toBeTruthy();
      expect(editGridRef.current?.api.getDisplayedRowCount()).toBe(2);
    });

    // AG Grid's rowData element MUST be a shallow clone, NOT the original `table.rows[0]` reference
    const row0Node = editGridRef.current!.api.getDisplayedRowAtIndex(0)!;
    expect(row0Node.data).not.toBe(initialRow0Ref);

    // Simulate AG Grid's REAL inline edit behavior: mutate rowData[0][colId] = "Bob" in-place BEFORE firing onCellValueChanged
    row0Node.setDataValue("column_1", "Bob");
    expect(initialRow0Ref.column_1).toBe("Alice"); // original table.rows[0] untouched
    await waitFor(() => {
      expect(onChangeTableSpy).toHaveBeenCalledTimes(1);
    });
    expect(onChangeTableSpy.mock.calls[0][0].rows[0].column_1).toBe("Bob");

    // Undo stack recorded the inline cell edit and restores "Alice"
    const undoBtn = editView.getByRole("button", { name: "撤销" });
    await waitFor(() => {
      expect(undoBtn).not.toBeDisabled();
    });
    fireEvent.click(undoBtn);
    await waitFor(() => {
      expect(onChangeTableSpy).toHaveBeenCalledTimes(2);
    });
    expect(onChangeTableSpy.mock.calls[1][0].rows[0].column_1).toBe("Alice");

    // Real UI inline cell edit via AG Grid editor -> type "Dana" -> Enter -> commits "Dana"
    editGridRef.current!.api.startEditingCell({ rowIndex: 0, colKey: "column_1" });
    const cellInput = await waitFor(() => {
      const inp = editView.container.querySelector<HTMLInputElement>(".ag-cell-inline-editing input");
      expect(inp).toBeTruthy();
      return inp!;
    });
    fireEvent.input(cellInput, { target: { value: "Dana" } });
    fireEvent.keyDown(cellInput, { key: "Enter", code: "Enter" });
    await waitFor(() => {
      expect(onChangeTableSpy).toHaveBeenCalledTimes(3);
    });
    expect(onChangeTableSpy.mock.calls[2][0].rows[0].column_1).toBe("Dana");

    // Clearing a cell to `null` produces "" (never "null" or null)
    const refreshedRow0 = editGridRef.current!.api.getDisplayedRowAtIndex(0)!;
    refreshedRow0.setDataValue("column_1", null);
    await waitFor(() => {
      expect(onChangeTableSpy).toHaveBeenCalledTimes(4);
    });
    expect(onChangeTableSpy.mock.calls[3][0].rows[0].column_1).toBe("");

    // Unchanged edit ("Charlie" -> "Charlie") is still treated as a no-op
    const row1Node = editGridRef.current!.api.getDisplayedRowAtIndex(1)!;
    row1Node.setDataValue("column_1", "Charlie");
    await new Promise((r) => setTimeout(r, 30));
    expect(onChangeTableSpy).toHaveBeenCalledTimes(4);
    editView.unmount();
  }, 15_000);

  it("enforces at least one visible column across column deletion and delimiter switching (P1-12)", async () => {
    const visGridRef = createRef<AgGridReact<CsvGridRow>>();
    const rawTwoColCsv = "a,b\n1,2\n3,4";
    function ColVisibilityHarness() {
      const [delim, setDelim] = useState<string | undefined>(undefined);
      const [tbl, setTbl] = useState(() => parseCsvTable(rawTwoColCsv, true, "zh-CN"));
      return (
        <CsvEditor
          table={tbl}
          fileName="pair.csv"
          resolvedTheme="light"
          fontFamily="JetBrains Mono"
          fontSize={13}
          hasHeader={true}
          delimiterOverride={delim}
          onChangeDelimiter={(nextDelim) => {
            setDelim(nextDelim);
            setTbl(parseCsvTable(rawTwoColCsv, true, "zh-CN", nextDelim));
          }}
          gridRef={visGridRef}
          onRowsChange={(rows) => setTbl((prev) => ({ ...prev, rows }))}
          onChangeTable={(next) => setTbl(next)}
          onToggleHeader={vi.fn()}
          onFormatCsv={vi.fn()}
          onAddRow={vi.fn()}
          onDeleteRows={vi.fn()}
          t={t}
        />
      );
    }

    // Path A: hide col `a` (`column_0`), then delete col `b` (`column_1`) -> surviving col `a` auto-unhides!
    const visViewA = render(<ColVisibilityHarness />);
    await waitFor(() => {
      expect(visGridRef.current?.api).toBeTruthy();
    });
    fireEvent.click(visViewA.getByRole("button", { name: /^列管理/ }));
    fireEvent.click(visViewA.getByRole("button", { name: "显示 / 隐藏列 a" }));
    expect(visViewA.getByRole("button", { name: /列管理 \(1\/2\)/ })).toBeInTheDocument();
    fireEvent.click(visViewA.getByRole("button", { name: "删除列 b" }));
    await waitFor(() => {
      expect(visGridRef.current!.api.getColumn("column_0")?.isVisible()).toBe(true);
      expect(visViewA.queryByRole("button", { name: /列管理 \(0\/1\)/ })).toBeNull();
    });
    visViewA.unmount();

    // Path B: hide col `a` (`column_0`), then switch delimiter to `;` yielding 1 column -> column_0 auto-unhides!
    const visViewB = render(<ColVisibilityHarness />);
    await waitFor(() => {
      expect(visGridRef.current?.api).toBeTruthy();
    });
    fireEvent.click(visViewB.getByRole("button", { name: /^列管理/ }));
    fireEvent.click(visViewB.getByRole("button", { name: "显示 / 隐藏列 a" }));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(visViewB.getByRole("button", { name: /列管理 \(1\/2\)/ })).toBeInTheDocument();
    fireEvent.change(visViewB.getByLabelText("分隔符"), { target: { value: ";" } });
    await waitFor(() => {
      expect(visGridRef.current!.api.getColumn("column_0")?.isVisible()).toBe(true);
      expect(visViewB.queryByRole("button", { name: /列管理 \(0\/1\)/ })).toBeNull();
    });
    visViewB.unmount();
  }, 15_000);

  it("clears AG Grid selection when toggling hasHeader so demoted header row never inherits row-0 selection (P2-19)", async () => {
    const hdrGridRef = createRef<AgGridReact<CsvGridRow>>();
    const hdrCsv = "id,name\n1,Alice\n2,Bob";
    function HeaderToggleHarness() {
      const [hasHdr, setHasHdr] = useState(true);
      const tbl = parseCsvTable(hdrCsv, hasHdr, "zh-CN");
      return (
        <CsvEditor
          table={tbl}
          fileName="hdr.csv"
          resolvedTheme="light"
          fontFamily="JetBrains Mono"
          fontSize={13}
          hasHeader={hasHdr}
          gridRef={hdrGridRef}
          onRowsChange={vi.fn()}
          onChangeTable={vi.fn()}
          onToggleHeader={() => setHasHdr((v) => !v)}
          onFormatCsv={vi.fn()}
          onAddRow={vi.fn()}
          onDeleteRows={vi.fn()}
          t={t}
        />
      );
    }

    const hdrView = render(<HeaderToggleHarness />);
    await waitFor(() => {
      expect(hdrGridRef.current?.api.getDisplayedRowCount()).toBe(2);
    });
    hdrGridRef.current!.api.getDisplayedRowAtIndex(0)!.setSelected(true);
    await waitFor(() => {
      expect(hdrGridRef.current!.api.getSelectedRows()).toHaveLength(1);
    });
    fireEvent.click(hdrView.getByRole("button", { name: "首行表头" }));
    await waitFor(() => {
      expect(hdrGridRef.current!.api.getDisplayedRowCount()).toBe(3);
      expect(hdrGridRef.current!.api.getSelectedRows()).toHaveLength(0);
    });
    hdrView.unmount();
  }, 15_000);

  it("matches whitespace-padded cells and SQL NULL/blank values when filtering from CsvGroupByModal (P2-20)", async () => {
    const gbGridRef = createRef<AgGridReact<CsvGridRow>>();
    const paddedCsv = "id,name\n1, Alice \n2,Alice\n3,alice\n4,   \n5, NULL \n6, \\N \n7,";
    const paddedTable = parseCsvTable(paddedCsv, true, "zh-CN");
    const gbView = render(
      <CsvEditor
        table={paddedTable}
        fileName="padded.csv"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={13}
        hasHeader={true}
        gridRef={gbGridRef}
        onRowsChange={vi.fn()}
        onChangeTable={vi.fn()}
        onToggleHeader={vi.fn()}
        onFormatCsv={vi.fn()}
        onAddRow={vi.fn()}
        onDeleteRows={vi.fn()}
        t={t}
      />,
    );
    await waitFor(() => {
      expect(gbGridRef.current?.api.getDisplayedRowCount()).toBe(7);
    });
    fireEvent.change(gbView.getByLabelText("统计列"), { target: { value: "column_1" } });
    fireEvent.click(gbView.getByRole("button", { name: "分组统计" }));
    const gbDialog1 = await gbView.findByRole("dialog", { name: "按列分组聚合统计" });
    const aliceCell = Array.from(gbDialog1.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("Alice"),
    );
    expect(aliceCell).toBeTruthy();
    fireEvent.click(aliceCell!);
    await waitFor(() => {
      expect(gbGridRef.current!.api.getDisplayedRowCount()).toBe(2);
    });

    gbGridRef.current!.api.setFilterModel(null);
    await waitFor(() => {
      expect(gbGridRef.current!.api.getDisplayedRowCount()).toBe(7);
    });
    fireEvent.click(gbView.getByRole("button", { name: "分组统计" }));
    const gbDialog2 = await gbView.findByRole("dialog", { name: "按列分组聚合统计" });
    const emptyRow = Array.from(gbDialog2.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("∅ (NULL / Empty)"),
    );
    expect(emptyRow).toBeTruthy();
    fireEvent.click(emptyRow!);
    await waitFor(() => {
      expect(gbGridRef.current!.api.getDisplayedRowCount()).toBe(4);
    });
    gbView.unmount();
  }, 15_000);

  it("reports 0 preview matches when searchHighlight changes while SplitCompareView is already in diff mode (P2-21)", async () => {
    const onPreviewMatchCount = vi.fn();
    const makeMdTab = (name: string, content: string) => ({
      node: { name, path: `D:\\ws\\${name}`, is_dir: false, extension: "md" as const },
      content,
      savedContent: content,
      viewMode: "preview" as const,
      jsonViewMode: "code" as const,
      csvViewMode: "table" as const,
      csvHasHeader: true,
    });
    const mdCmpBase = {
      leftTab: makeMdTab("a.md", "# Title\n\nhello world\nhello again"),
      rightTab: makeMdTab("b.md", "# Title\n\nhello mars"),
      activePath: "D:\\ws\\a.md",
      workspaceRoot: "D:\\ws",
      resolvedTheme: "light" as const,
      locale: "zh-CN" as const,
      onPreviewMatchCount,
      onFocusPane: vi.fn(),
      onOpenLink: vi.fn(),
      onSwapPanes: vi.fn(),
      onExitCompare: vi.fn(),
      onNotify: vi.fn(),
      t,
    };
    const mdCmpView = render(<SplitCompareView {...mdCmpBase} searchHighlight={undefined} />);
    fireEvent.click(mdCmpView.getByRole("button", { name: /文本 Diff/ }));
    await waitFor(() => {
      expect(onPreviewMatchCount).toHaveBeenCalledWith(0);
    });
    onPreviewMatchCount.mockClear();

    mdCmpView.rerender(
      <SplitCompareView
        {...mdCmpBase}
        searchHighlight={{ query: "hello", caseSensitive: false, regex: false, activeIndex: 0, focusNonce: 1 }}
      />,
    );
    await waitFor(() => {
      expect(onPreviewMatchCount).toHaveBeenCalledWith(0);
    });
    mdCmpView.unmount();
  });

  it("preserves PlainTextEditor bookmarks on 1:1 trim transform and clears them on remove-empty-lines (P2-18)", async () => {
    const cmRef = createRef<ReactCodeMirrorRef>();
    function PlainTextBookmarkHarness() {
      const [doc, setDoc] = useState("  alpha  \n  beta  \n  gamma  ");
      return (
        <PlainTextEditor
          value={doc}
          filePath="D:\\ws\\notes.txt"
          editorRef={cmRef}
          onChange={setDoc}
          t={t}
        />
      );
    }

    const ptView = render(<PlainTextBookmarkHarness />);
    await waitFor(() => {
      expect(cmRef.current?.view).toBeTruthy();
    });
    const view = cmRef.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(1).from);
    toggleBookmarkAtPos(view, view.state.doc.line(3).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    // 1:1 trim transform keeps bookmarks on lines 1 and 3 intact
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "去除每行首尾空白" }));
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    // Reverse (reorder) clears bookmarks cleanly so Line 1 isn't stranded on "gamma"
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "整篇行倒序" }));
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("gamma\nbeta\nalpha");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    ptView.unmount();
  });

  it("restores and replays PlainTextEditor bookmarks on Undo/Redo after preserve & clear transforms and keeps CRLF join-with-newline as a bookmark-preserving no-op (P1-10, P2-16)", async () => {
    const cmRef = createRef<ReactCodeMirrorRef>();
    function PlainTextUndoHarness() {
      const [doc, setDoc] = useState("  alpha  \r\n  beta  \r\n  gamma  ");
      return (
        <>
          <pre data-testid="pt-raw-doc">{JSON.stringify(doc)}</pre>
          <PlainTextEditor
            value={doc}
            filePath="D:\\ws\\undo-bookmarks.txt"
            editorRef={cmRef}
            onChange={setDoc}
            t={t}
          />
        </>
      );
    }

    const ptView = render(<PlainTextUndoHarness />);
    await waitFor(() => {
      expect(cmRef.current?.view).toBeTruthy();
    });
    const view = cmRef.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(1).from);
    toggleBookmarkAtPos(view, view.state.doc.line(3).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("2");
    });

    // P2-16: Joining CRLF lines with `\n` is a true no-op that preserves CRLF and bookmarks
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "批量前后缀 / 合并拆分行…" }));
    fireEvent.click(ptView.getByRole("button", { name: "合并行 / 按分隔符拆行" }));
    const sepInput = ptView.getByLabelText(/分隔符/);
    fireEvent.change(sepInput, { target: { value: "\\n" } });
    fireEvent.click(ptView.getByRole("button", { name: "合并为一行" }));
    expect(JSON.parse(ptView.getByTestId("pt-raw-doc").textContent || '""')).toBe(
      "  alpha  \r\n  beta  \r\n  gamma  ",
    );
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    // P1-10: Trim ("preserve") -> Reverse ("clear") -> Undo x2 -> Redo x2
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "去除每行首尾空白" }));
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "整篇行倒序" }));
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("gamma\nbeta\nalpha");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-menu-count")).toBeNull();
    });

    // Undo #1 (Reverse -> trimmed): bookmarks [1, 3] and toolbar badge "2" MUST be restored!
    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
      expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("2");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    // Undo #2 (Trim -> original): Line 3 bookmark MUST survive (not wiped by whole-doc change!)
    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("  alpha  \n  beta  \n  gamma  ");
      expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("2");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    // Redo #1 (original -> trimmed): bookmarks [1, 3] preserved
    expect(redo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("alpha\nbeta\ngamma");
      expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("2");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3]);

    // Redo #2 (trimmed -> reversed): bookmarks cleared cleanly again
    expect(redo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("gamma\nbeta\nalpha");
      expect(ptView.container.querySelector(".text-menu-count")).toBeNull();
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    ptView.unmount();
  });

  it("gates CsvEditor trimming filterValueGetter strictly on GroupBy exactFilterCols so manual whitespace filters remain accurate (P2-15)", async () => {
    const wsGridRef = createRef<AgGridReact<CsvGridRow>>();
    const wsCsv = [
      "id,name",
      "1,  Alice",
      "2, Alice ",
      "3,Alice",
      "4,alice",
      "5,   ",
      "6, NULL ",
      "7, \\N ",
      "8,",
    ].join("\n");
    const wsTable = parseCsvTable(wsCsv, true, "zh-CN");
    const wsView = render(
      <CsvEditor
        table={wsTable}
        fileName="whitespace.csv"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={13}
        hasHeader={true}
        gridRef={wsGridRef}
        onRowsChange={vi.fn()}
        onChangeTable={vi.fn()}
        onToggleHeader={vi.fn()}
        onFormatCsv={vi.fn()}
        onAddRow={vi.fn()}
        onDeleteRows={vi.fn()}
        t={t}
      />,
    );

    await waitFor(() => {
      expect(wsGridRef.current?.api.getDisplayedRowCount()).toBe(8);
    });

    // 1. Manual column filters (GroupBy NOT active) MUST inspect raw untrimmed cell values
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "  Alice" },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    expect(wsGridRef.current!.api.getDisplayedRowAtIndex(0)?.data?.column_0).toBe("1");

    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "   " },
    });
    await waitFor(() => {
      // Spaces-only row 5 ("   ") is distinguishable from empty row 8 ("") when untrimmed
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    expect(wsGridRef.current!.api.getDisplayedRowAtIndex(0)?.data?.column_0).toBe("5");

    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "startsWith", filter: " " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(5);
    });

    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "endsWith", filter: " " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(4);
    });

    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "contains", filter: " " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(5);
    });

    // 2. GroupBy click-to-filter STILL trims & matches padded values + SQL NULL / spaces-only cells
    wsGridRef.current!.api.setFilterModel(null);
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(8);
    });
    fireEvent.change(wsView.getByLabelText("统计列"), { target: { value: "column_1" } });
    fireEvent.click(wsView.getByRole("button", { name: "分组统计" }));
    const gbDialog1 = await wsView.findByRole("dialog", { name: "按列分组聚合统计" });
    const aliceRow = Array.from(gbDialog1.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("Alice"),
    );
    expect(aliceRow).toBeTruthy();
    fireEvent.click(aliceRow!);
    await waitFor(() => {
      // Matches "  Alice", " Alice ", "Alice" (caseSensitive excludes "alice")
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(3);
    });

    wsGridRef.current!.api.setFilterModel(null);
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(8);
    });
    fireEvent.click(wsView.getByRole("button", { name: "分组统计" }));
    const gbDialog2 = await wsView.findByRole("dialog", { name: "按列分组聚合统计" });
    const emptyRow = Array.from(gbDialog2.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("∅ (NULL / Empty)"),
    );
    expect(emptyRow).toBeTruthy();
    fireEvent.click(emptyRow!);
    await waitFor(() => {
      // Matches "   ", " NULL ", " \N ", ""
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(4);
    });

    // 3. Clearing the GroupBy filter restores untrimmed manual column filtering cleanly
    wsGridRef.current!.api.setFilterModel(null);
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(8);
      expect(wsGridRef.current!.api.getColumn("column_1")?.getColDef().filterValueGetter).toBeUndefined();
    });
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "  Alice" },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "   " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "startsWith", filter: " " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(5);
    });

    wsView.unmount();
  }, 15_000);

  it("drops CsvEditor GroupBy trimming/caseSensitive when editing a GroupBy-filtered column in place without clearing to null (P2-8)", async () => {
    const wsGridRef = createRef<AgGridReact<CsvGridRow>>();
    const wsCsv = [
      "id,name",
      "1,  Alice",
      "2, Alice ",
      "3,Alice",
      "4,alice",
      "5,   ",
      "6, NULL ",
      "7, \\N ",
      "8,",
    ].join("\n");
    const wsTable = parseCsvTable(wsCsv, true, "zh-CN");
    const wsView = render(
      <CsvEditor
        table={wsTable}
        fileName="groupby-inplace.csv"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={13}
        hasHeader={true}
        gridRef={wsGridRef}
        onRowsChange={vi.fn()}
        onChangeTable={vi.fn()}
        onToggleHeader={vi.fn()}
        onFormatCsv={vi.fn()}
        onAddRow={vi.fn()}
        onDeleteRows={vi.fn()}
        t={t}
      />,
    );

    await waitFor(() => {
      expect(wsGridRef.current?.api.getDisplayedRowCount()).toBe(8);
    });

    // Activate GroupBy filter on column_1 ("Alice" -> trimmed & caseSensitive: 3 rows)
    fireEvent.change(wsView.getByLabelText("统计列"), { target: { value: "column_1" } });
    fireEvent.click(wsView.getByRole("button", { name: "分组统计" }));
    const gbDialog1 = await wsView.findByRole("dialog", { name: "按列分组聚合统计" });
    const aliceRow = Array.from(gbDialog1.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("Alice"),
    );
    expect(aliceRow).toBeTruthy();
    fireEvent.click(aliceRow!);
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(3);
    });

    // Edit column_1's filter directly IN PLACE (without clearing to null first!):
    // 1. startsWith " " MUST match 5 whitespace-leading rows (not 0 from stuck trimming)
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "startsWith", filter: " " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(5);
      expect(wsGridRef.current!.api.getColumn("column_1")?.getColDef().filterValueGetter).toBeUndefined();
    });

    // 2. contains "alice" MUST match 4 rows case-insensitively (not 1 from stuck caseSensitive)
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "contains", filter: "alice" },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(4);
    });

    // 3. equals "  Alice" MUST match only row 1 (exact raw value with leading spaces)
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "  Alice" },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    expect(wsGridRef.current!.api.getDisplayedRowAtIndex(0)?.data?.column_0).toBe("1");

    // 4. Also verify editing in place directly after GroupBy empty/NULL multi-condition filter
    wsGridRef.current!.api.setFilterModel(null);
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(8);
    });
    fireEvent.click(wsView.getByRole("button", { name: "分组统计" }));
    const gbDialog2 = await wsView.findByRole("dialog", { name: "按列分组聚合统计" });
    const emptyRow = Array.from(gbDialog2.querySelectorAll("tbody tr")).find((tr) =>
      tr.textContent?.includes("∅ (NULL / Empty)"),
    );
    expect(emptyRow).toBeTruthy();
    fireEvent.click(emptyRow!);
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(4);
    });
    wsGridRef.current!.api.setFilterModel({
      column_1: { filterType: "text", type: "equals", filter: "   " },
    });
    await waitFor(() => {
      expect(wsGridRef.current!.api.getDisplayedRowCount()).toBe(1);
    });
    expect(wsGridRef.current!.api.getDisplayedRowAtIndex(0)?.data?.column_0).toBe("5");

    wsView.unmount();
  }, 15_000);

  it("preserves PlainTextEditor bookmarks across external multi-line Replace All, multi-line selection UPPER, and Ctrl+Z Undo (P1-6)", async () => {
    const cmRef = createRef<ReactCodeMirrorRef>();
    let setExternalDoc!: (next: string) => void;
    function PlainTextReplaceHarness() {
      const [doc, setDoc] = useState("foo 1\nkeep 2\nfoo 3\nfoo 4");
      setExternalDoc = setDoc;
      return (
        <PlainTextEditor
          value={doc}
          filePath="D:\\ws\\replace-bookmarks.txt"
          editorRef={cmRef}
          onChange={setDoc}
          t={t}
        />
      );
    }

    const ptView = render(<PlainTextReplaceHarness />);
    await waitFor(() => {
      expect(cmRef.current?.view).toBeTruthy();
    });
    const view = cmRef.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(1).from);
    toggleBookmarkAtPos(view, view.state.doc.line(2).from);
    toggleBookmarkAtPos(view, view.state.doc.line(3).from);
    toggleBookmarkAtPos(view, view.state.doc.line(4).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);

    // 1. External multi-line Replace All ("foo" -> "bar") preserves ALL bookmarks [1, 2, 3, 4]
    setExternalDoc("bar 1\nkeep 2\nbar 3\nbar 4");
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("bar 1\nkeep 2\nbar 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("4");
    });

    // Undo restores original text AND keeps ALL bookmarks [1, 2, 3, 4]
    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("foo 1\nkeep 2\nfoo 3\nfoo 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);

    // Redo reapplies Replace All AND keeps ALL bookmarks [1, 2, 3, 4]
    expect(redo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("bar 1\nkeep 2\nbar 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);

    // 2. External multi-line Replace All that changes line count remaps lines via line-level alignment & restores on Undo
    setExternalDoc("x\ny 1\nkeep 2\nx\ny 3\nbar 4");
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("x\ny 1\nkeep 2\nx\ny 3\nbar 4");
    });
    // Line 1 ("bar 1"->"x\ny 1") anchors on 1 ("x"), untouched "keep 2" moves 2->3 (never onto inserted "y 1"),
    // Line 3 ("bar 3"->"x\ny 3") anchors on 4 ("x"), and untouched "bar 4" shifts 4->6.
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 3, 4, 6]);
    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("bar 1\nkeep 2\nbar 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);

    // 3. Multi-line Ctrl+A selection -> UPPER preserves ALL bookmarks [1, 2, 3, 4] across transform & Undo/Redo
    view.dispatch({
      selection: { anchor: 0, head: view.state.doc.length },
    });
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("button", { name: "UPPER" }));
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("BAR 1\nKEEP 2\nBAR 3\nBAR 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);

    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("bar 1\nkeep 2\nbar 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);

    expect(redo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("BAR 1\nKEEP 2\nBAR 3\nBAR 4");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([1, 2, 3, 4]);
    ptView.unmount();
  });

  it("treats no-op line transforms on mixed LF/CRLF files as true no-ops without wiping bookmarks or pushing bogus Undo entries (P2-9)", async () => {
    const cmRef = createRef<ReactCodeMirrorRef>();
    const onNotify = vi.fn();
    function MixedEolHarness() {
      const [doc, setDoc] = useState("alpha\nbeta\r\ngamma");
      return (
        <>
          <pre data-testid="mixed-raw-doc">{JSON.stringify(doc)}</pre>
          <PlainTextEditor
            value={doc}
            filePath="D:\\ws\\mixed-eol.txt"
            editorRef={cmRef}
            onChange={setDoc}
            onNotify={onNotify}
            t={t}
          />
        </>
      );
    }

    const ptView = render(<MixedEolHarness />);
    await waitFor(() => {
      expect(cmRef.current?.view).toBeTruthy();
    });
    const view = cmRef.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(2).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([2]);
    expect(undoDepth(view.state)).toBe(0);
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("1");
    });

    // Clicking "移除全部空行" on mixed LF/CRLF with no blank lines must NOT wipe bookmark or push Undo
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "移除全部空行" }));
    expect(getBookmarkedLineNumbers(view)).toEqual([2]);
    expect(undoDepth(view.state)).toBe(0);
    expect(ptView.container.querySelector(".text-menu-count")?.textContent).toBe("1");
    expect(JSON.parse(ptView.getByTestId("mixed-raw-doc").textContent || '""')).toBe(
      "alpha\nbeta\r\ngamma",
    );
    expect(onNotify).toHaveBeenLastCalledWith("没有可移除的空行", "info");

    // Clicking "字典升序 (A → Z)" on already-sorted mixed LF/CRLF is also a true no-op
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    fireEvent.click(ptView.getByRole("menuitem", { name: "字典升序 (A → Z)" }));
    expect(getBookmarkedLineNumbers(view)).toEqual([2]);
    expect(undoDepth(view.state)).toBe(0);
    expect(onNotify).toHaveBeenLastCalledWith("行顺序未发生变化", "info");

    ptView.unmount();
  });

  it("remaps PlainTextEditor bookmarks accurately across shared-prefix deletion/insertion, multi-line delete Replace All, and newline-inserting Replace All with Undo/Redo (P2-14)", async () => {
    // Case A: Shared-prefix line deletion (untouched lines survive, deleted line never ghosts) + indented lines + shared-prefix insertion
    const cmRefA = createRef<ReactCodeMirrorRef>();
    let setDocA!: (next: string) => void;
    function CaseAHarness({ initial }: { initial: string }) {
      const [doc, setDoc] = useState(initial);
      setDocA = setDoc;
      return (
        <PlainTextEditor
          value={doc}
          filePath="D:\\ws\\p2-14-a.log"
          editorRef={cmRefA}
          onChange={setDoc}
          t={t}
        />
      );
    }

    const viewA1 = render(
      <CaseAHarness initial={"INFO start\nINFO step 1\nINFO step 2\nINFO end"} />,
    );
    await waitFor(() => {
      expect(cmRefA.current?.view).toBeTruthy();
    });
    let view = cmRefA.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(3).from);
    toggleBookmarkAtPos(view, view.state.doc.line(4).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([3, 4]);

    // Delete "INFO step 1\n" -> untouched "INFO step 2" & "INFO end" shift cleanly to [2, 3]
    setDocA("INFO start\nINFO step 2\nINFO end");
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("INFO start\nINFO step 2\nINFO end");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([2, 3]);
    expect(view.state.doc.line(2).text).toBe("INFO step 2");
    expect(view.state.doc.line(3).text).toBe("INFO end");

    // Undo restores [3, 4], Redo restores [2, 3]
    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("INFO start\nINFO step 1\nINFO step 2\nINFO end");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([3, 4]);
    expect(redo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("INFO start\nINFO step 2\nINFO end");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([2, 3]);
    viewA1.unmount();

    // Case A ghost check: bookmark strictly on deleted shared-prefix line 2 must NOT ghost onto "INFO step 2"
    const viewA2 = render(
      <CaseAHarness initial={"INFO start\nINFO step 1\nINFO step 2\nINFO end"} />,
    );
    await waitFor(() => {
      expect(cmRefA.current?.view).toBeTruthy();
    });
    view = cmRefA.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(2).from);
    expect(getBookmarkedLineNumbers(view)).toEqual([2]);
    setDocA("INFO start\nINFO step 2\nINFO end");
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("INFO start\nINFO step 2\nINFO end");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([]);
    expect(undo(view)).toBe(true);
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("INFO start\nINFO step 1\nINFO step 2\nINFO end");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([2]);
    viewA2.unmount();

    // Case A indented lines + shared-prefix insertion
    const viewA3 = render(<CaseAHarness initial={"  alpha\n  beta\n  gamma\n  delta"} />);
    await waitFor(() => {
      expect(cmRefA.current?.view).toBeTruthy();
    });
    view = cmRefA.current!.view!;
    toggleBookmarkAtPos(view, view.state.doc.line(2).from);
    toggleBookmarkAtPos(view, view.state.doc.line(3).from);
    toggleBookmarkAtPos(view, view.state.doc.line(4).from);
    setDocA("  alpha\n  gamma\n  delta");
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("  alpha\n  gamma\n  delta");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([2, 3]);
    expect(view.state.doc.line(2).text).toBe("  gamma");
    expect(view.state.doc.line(3).text).toBe("  delta");
    // Re-inserting "  beta\n" before "  gamma" shifts bookmarks from [2, 3] to [3, 4] (never sticking on inserted "  beta")
    setDocA("  alpha\n  beta\n  gamma\n  delta");
    await waitFor(() => {
      expect(view.state.doc.toString()).toBe("  alpha\n  beta\n  gamma\n  delta");
    });
    expect(getBookmarkedLineNumbers(view)).toEqual([3, 4]);
    viewA3.unmount();

    // Case B: Multi-match line-deleting Replace All (^DEBUG.*\n -> "") preserves all untouched bookmarks [2, 4, 5] -> [1, 2, 3]
    const cmRefB = createRef<ReactCodeMirrorRef>();
    let setDocB!: (next: string) => void;
    function CaseBHarness() {
      const [doc, setDoc] = useState(
        "DEBUG init\nERROR db failed\nDEBUG retry 1\nERROR timeout\nINFO done",
      );
      setDocB = setDoc;
      return (
        <PlainTextEditor
          value={doc}
          filePath="D:\\ws\\p2-14-b.log"
          editorRef={cmRefB}
          onChange={setDoc}
          t={t}
        />
      );
    }

    const viewB = render(<CaseBHarness />);
    await waitFor(() => {
      expect(cmRefB.current?.view).toBeTruthy();
    });
    const bView = cmRefB.current!.view!;
    toggleBookmarkAtPos(bView, bView.state.doc.line(2).from);
    toggleBookmarkAtPos(bView, bView.state.doc.line(4).from);
    toggleBookmarkAtPos(bView, bView.state.doc.line(5).from);
    expect(getBookmarkedLineNumbers(bView)).toEqual([2, 4, 5]);

    setDocB("ERROR db failed\nERROR timeout\nINFO done");
    await waitFor(() => {
      expect(bView.state.doc.toString()).toBe("ERROR db failed\nERROR timeout\nINFO done");
    });
    expect(getBookmarkedLineNumbers(bView)).toEqual([1, 2, 3]);
    expect(bView.state.doc.line(1).text).toBe("ERROR db failed");
    expect(bView.state.doc.line(2).text).toBe("ERROR timeout");
    expect(bView.state.doc.line(3).text).toBe("INFO done");

    expect(undo(bView)).toBe(true);
    await waitFor(() => {
      expect(bView.state.doc.toString()).toBe(
        "DEBUG init\nERROR db failed\nDEBUG retry 1\nERROR timeout\nINFO done",
      );
    });
    expect(getBookmarkedLineNumbers(bView)).toEqual([2, 4, 5]);
    expect(redo(bView)).toBe(true);
    await waitFor(() => {
      expect(bView.state.doc.toString()).toBe("ERROR db failed\nERROR timeout\nINFO done");
    });
    expect(getBookmarkedLineNumbers(bView)).toEqual([1, 2, 3]);
    viewB.unmount();

    // Case C: Multi-match newline-inserting Replace All (bar -> x\ny) moves untouched bookmark [2] ("keep 2") to [3] (never [2] "y 1")
    const cmRefC = createRef<ReactCodeMirrorRef>();
    let setDocC!: (next: string) => void;
    function CaseCHarness() {
      const [doc, setDoc] = useState("bar 1\nkeep 2\nbar 3\nbar 4");
      setDocC = setDoc;
      return (
        <PlainTextEditor
          value={doc}
          filePath="D:\\ws\\p2-14-c.txt"
          editorRef={cmRefC}
          onChange={setDoc}
          t={t}
        />
      );
    }

    const viewC = render(<CaseCHarness />);
    await waitFor(() => {
      expect(cmRefC.current?.view).toBeTruthy();
    });
    const cView = cmRefC.current!.view!;
    toggleBookmarkAtPos(cView, cView.state.doc.line(2).from);
    expect(getBookmarkedLineNumbers(cView)).toEqual([2]);

    setDocC("x\ny 1\nkeep 2\nx\ny 3\nbar 4");
    await waitFor(() => {
      expect(cView.state.doc.toString()).toBe("x\ny 1\nkeep 2\nx\ny 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(cView)).toEqual([3]);
    expect(cView.state.doc.line(3).text).toBe("keep 2");

    expect(undo(cView)).toBe(true);
    await waitFor(() => {
      expect(cView.state.doc.toString()).toBe("bar 1\nkeep 2\nbar 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(cView)).toEqual([2]);
    expect(cView.state.doc.line(2).text).toBe("keep 2");

    expect(redo(cView)).toBe(true);
    await waitFor(() => {
      expect(cView.state.doc.toString()).toBe("x\ny 1\nkeep 2\nx\ny 3\nbar 4");
    });
    expect(getBookmarkedLineNumbers(cView)).toEqual([3]);
    expect(cView.state.doc.line(3).text).toBe("keep 2");
    viewC.unmount();
  });

  it("dismisses PlainTextEditor .text-dropdown and CsvEditor .csv-context-menu on folio:dismiss-popovers/resize while ignoring IME Escape (P2-10)", async () => {
    const dispatchComposingEscape = () => {
      const ev = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(ev, "isComposing", { value: true });
      window.dispatchEvent(ev);
    };

    // 1. PlainTextEditor .text-dropdown
    const ptView = render(
      <PlainTextEditor
        value="alpha\nbeta"
        filePath="D:\\ws\\popovers.txt"
        onChange={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    expect(ptView.container.querySelector(".text-dropdown")).not.toBeNull();

    // IME Escape (isComposing: true and keyCode: 229) must NOT dismiss .text-dropdown
    dispatchComposingEscape();
    expect(ptView.container.querySelector(".text-dropdown")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(ptView.container.querySelector(".text-dropdown")).not.toBeNull();

    // folio:dismiss-popovers closes .text-dropdown
    window.dispatchEvent(new CustomEvent("folio:dismiss-popovers"));
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-dropdown")).toBeNull();
    });

    // Window resize also closes .text-dropdown
    fireEvent.click(ptView.getByRole("button", { name: "行书签" }));
    expect(ptView.container.querySelector(".text-dropdown")).not.toBeNull();
    window.dispatchEvent(new Event("resize"));
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-dropdown")).toBeNull();
    });

    // Normal Escape closes .text-dropdown
    fireEvent.click(ptView.getByRole("button", { name: "行操作" }));
    expect(ptView.container.querySelector(".text-dropdown")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(ptView.container.querySelector(".text-dropdown")).toBeNull();
    });
    ptView.unmount();

    // 2. CsvEditor .csv-context-menu
    const csvGridRef = createRef<AgGridReact<CsvGridRow>>();
    const csvTable = parseCsvTable("id,name\n1,Alice\n2,Bob", true, "zh-CN");
    const csvView = render(
      <CsvEditor
        table={csvTable}
        fileName="popovers.csv"
        resolvedTheme="light"
        fontFamily="JetBrains Mono"
        fontSize={13}
        hasHeader={true}
        gridRef={csvGridRef}
        onRowsChange={vi.fn()}
        onChangeTable={vi.fn()}
        onToggleHeader={vi.fn()}
        onFormatCsv={vi.fn()}
        onAddRow={vi.fn()}
        onDeleteRows={vi.fn()}
        t={t}
      />,
    );

    const cell = await waitFor(() => {
      const el = csvView.container.querySelector<HTMLElement>('.ag-cell[col-id="column_0"]');
      expect(el).toBeTruthy();
      return el!;
    });

    fireEvent.contextMenu(cell);
    expect(csvView.container.querySelector(".csv-context-menu")).not.toBeNull();

    // IME Escape (isComposing: true and keyCode: 229) must NOT dismiss .csv-context-menu
    dispatchComposingEscape();
    expect(csvView.container.querySelector(".csv-context-menu")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(csvView.container.querySelector(".csv-context-menu")).not.toBeNull();

    // folio:dismiss-popovers closes .csv-context-menu
    window.dispatchEvent(new CustomEvent("folio:dismiss-popovers"));
    await waitFor(() => {
      expect(csvView.container.querySelector(".csv-context-menu")).toBeNull();
    });

    // Normal Escape closes .csv-context-menu
    fireEvent.contextMenu(cell);
    expect(csvView.container.querySelector(".csv-context-menu")).not.toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(csvView.container.querySelector(".csv-context-menu")).toBeNull();
    });
    csvView.unmount();
  }, 15_000);

  it("verifies Round-18 UI fixes: Modal Tab focus trap/restore, SettingsModal reserved/duplicate shortcut guard, and JsonTableView Undo after deleting last row", async () => {
    // 1. Modal Tab focus trap & focus restoration on close
    const trigger = document.createElement("button");
    trigger.textContent = "Launch";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    const modalView = render(
      <Modal onClose={vi.fn()}>
        <div role="dialog" aria-modal="true">
          <button type="button">First</button>
          <button type="button">Last</button>
        </div>
      </Modal>,
    );
    const firstBtn = modalView.getByRole("button", { name: "First" });
    const lastBtn = modalView.getByRole("button", { name: "Last" });

    lastBtn.focus();
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(firstBtn);

    firstBtn.focus();
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(lastBtn);

    modalView.unmount();
    expect(document.activeElement).toBe(trigger);
    trigger.remove();

    // 2. SettingsModal rejects reserved global shortcuts (Ctrl+S, Ctrl+P) and duplicate sibling shortcuts
    const onChangeShortcut = vi.fn();
    const settingsView = render(
      <SettingsModal
        locale="zh-CN"
        appearance={{
          fontFamily: "JetBrains Mono",
          fontSize: 14,
          lineHeight: 1.7,
          theme: "light",
          pageWidth: "default",
        }}
        textTypes={{ markdownView: "split", markdownSyncScroll: true, autoSave: false, autoSaveDelayMs: 1200 }}
        shortcuts={{ find: "Ctrl+F", projectFind: "Ctrl+Shift+F" }}
        recentCount={0}
        updateStatus="idle"
        onChangeLocale={vi.fn()}
        onChangeTheme={vi.fn()}
        onChangePageWidth={vi.fn()}
        onChangeFontFamily={vi.fn()}
        onChangeFontSize={vi.fn()}
        onChangeLineHeight={vi.fn()}
        onChangeMarkdownView={vi.fn()}
        onToggleMarkdownSyncScroll={vi.fn()}
        onToggleAutoSave={vi.fn()}
        onChangeAutoSaveDelay={vi.fn()}
        onChangeShortcut={onChangeShortcut}
        onClearRecent={vi.fn()}
        onCheckUpdates={vi.fn()}
        onInstallUpdate={vi.fn()}
        onClose={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(settingsView.getByRole("button", { name: /快捷键/ }));
    fireEvent.click(settingsView.getByRole("button", { name: "Ctrl+F" }));
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    expect(onChangeShortcut).not.toHaveBeenCalled();
    // Non-reserved shortcut still records cleanly
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(onChangeShortcut).toHaveBeenCalledWith("find", "Ctrl+K");
    settingsView.unmount();
  });

  it("supports pointer-based TabBar drag reorder, center-drop merge-to-compare, and Escape cancel without HTML5 draggable", () => {
    const makeTab = (name: string, ext: "md" | "json" | "csv", pinned = false): OpenTab => ({
      node: { name, path: `D:\\ws\\${name}`, is_dir: false, extension: ext },
      content: name,
      savedContent: name,
      viewMode: "split",
      jsonViewMode: "code",
      csvViewMode: "table",
      csvHasHeader: true,
      pinned,
    });

    // 1. Pure helpers: explicit placement reorder & cross-boundary arrangeTabsForCompare
    const sampleTabs = [
      makeTab("p1.md", "md", true),
      makeTab("p2.md", "md", true),
      makeTab("a.json", "json"),
      makeTab("b.json", "json"),
      makeTab("c.json", "json"),
    ];
    expect(
      reorderTabs(sampleTabs, "D:\\ws\\c.json", "D:\\ws\\a.json", "before").map((x) => x.node.name),
    ).toEqual(["p1.md", "p2.md", "c.json", "a.json", "b.json"]);
    expect(
      reorderTabs(sampleTabs, "D:\\ws\\a.json", "D:\\ws\\c.json", "after").map((x) => x.node.name),
    ).toEqual(["p1.md", "p2.md", "b.json", "c.json", "a.json"]);

    const mergedNonAdj = arrangeTabsForCompare(sampleTabs, "D:\\ws\\a.json", "D:\\ws\\c.json");
    expect(mergedNonAdj?.tabs.map((x) => x.node.name)).toEqual([
      "p1.md",
      "p2.md",
      "a.json",
      "c.json",
      "b.json",
    ]);
    expect(mergedNonAdj?.pair).toEqual(["D:\\ws\\a.json", "D:\\ws\\c.json"]);

    const mergedCrossPin = arrangeTabsForCompare(sampleTabs, "D:\\ws\\p1.md", "D:\\ws\\c.json");
    expect(mergedCrossPin?.tabs.map((x) => x.node.name)).toEqual([
      "p2.md",
      "p1.md",
      "c.json",
      "a.json",
      "b.json",
    ]);
    expect(mergedCrossPin?.pair).toEqual(["D:\\ws\\p1.md", "D:\\ws\\c.json"]);

    // 2. Pointer-event TabBar drag interactions (works in Tauri WebView2 with dragDropEnabled: true)
    const tabs = [makeTab("a.json", "json"), makeTab("b.json", "json"), makeTab("c.json", "json")];
    const onSelectTab = vi.fn();
    const onReorderTabs = vi.fn();
    const onMergeCompareTabs = vi.fn();
    const onSwapComparePanes = vi.fn();

    const view = render(
      <TabBar
        tabs={tabs}
        activePath={"D:\\ws\\a.json"}
        onSelectTab={onSelectTab}
        onCloseTab={vi.fn()}
        onReorderTabs={onReorderTabs}
        onMergeCompareTabs={onMergeCompareTabs}
        onSwapComparePanes={onSwapComparePanes}
        t={t}
      />,
    );

    const dispatchPtr = (
      target: Window | HTMLElement,
      type: "pointerdown" | "pointermove" | "pointerup",
      coords: { clientX: number; clientY: number; button?: number },
    ) => {
      fireEvent(
        target,
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          button: coords.button ?? 0,
          clientX: coords.clientX,
          clientY: coords.clientY,
        }),
      );
    };

    const tabBarEl = view.getByRole("tablist");
    const elA = view.container.querySelector<HTMLElement>('[data-tab-path="D:\\\\ws\\\\a.json"]')!;
    const elB = view.container.querySelector<HTMLElement>('[data-tab-path="D:\\\\ws\\\\b.json"]')!;
    const elC = view.container.querySelector<HTMLElement>('[data-tab-path="D:\\\\ws\\\\c.json"]')!;

    // Must NOT rely on HTML5 draggable="true" (blocked by Tauri WebView2 native drop handler)
    expect(elA.getAttribute("draggable")).toBeNull();
    expect(elA).toHaveClass("is-active");

    const makeRect = (left: number, width: number): DOMRect =>
      ({
        left,
        right: left + width,
        top: 0,
        bottom: 35,
        width,
        height: 35,
        x: left,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    vi.spyOn(tabBarEl, "getBoundingClientRect").mockReturnValue(makeRect(0, 400));
    vi.spyOn(elA, "getBoundingClientRect").mockReturnValue(makeRect(0, 100));
    vi.spyOn(elB, "getBoundingClientRect").mockReturnValue(makeRect(104, 100));
    vi.spyOn(elC, "getBoundingClientRect").mockReturnValue(makeRect(208, 100));

    // (a) Drag C onto left edge of A (x = 12, ratio = 0.12 < 0.26) -> reorder before A
    dispatchPtr(elC, "pointerdown", { button: 0, clientX: 250, clientY: 16 });
    dispatchPtr(window, "pointermove", { clientX: 12, clientY: 16 });
    expect(elA).toHaveClass("is-drop-before");
    expect(view.getByTestId("tab-drag-ghost")).toBeInTheDocument();
    dispatchPtr(window, "pointerup", { clientX: 12, clientY: 16 });
    expect(onReorderTabs).toHaveBeenCalledWith("D:\\ws\\c.json", "D:\\ws\\a.json", "before");

    // (b) Drag C onto center of A (x = 50, ratio = 0.5) -> merge into Split Compare
    dispatchPtr(elC, "pointerdown", { button: 0, clientX: 250, clientY: 16 });
    dispatchPtr(window, "pointermove", { clientX: 50, clientY: 16 });
    expect(elA).toHaveClass("is-merge-target");
    expect(view.getByTestId("tab-drag-ghost")).toHaveTextContent("合并对比");
    dispatchPtr(window, "pointerup", { clientX: 50, clientY: 16 });
    expect(onMergeCompareTabs).toHaveBeenCalledWith("D:\\ws\\a.json", "D:\\ws\\c.json");

    // (c) Drag A onto right edge of C (x = 296, ratio = 0.88 > 0.74) -> reorder after C
    onReorderTabs.mockClear();
    dispatchPtr(elA, "pointerdown", { button: 0, clientX: 40, clientY: 16 });
    dispatchPtr(window, "pointermove", { clientX: 296, clientY: 16 });
    expect(elC).toHaveClass("is-drop-after");
    dispatchPtr(window, "pointerup", { clientX: 296, clientY: 16 });
    expect(onReorderTabs).toHaveBeenCalledWith("D:\\ws\\a.json", "D:\\ws\\c.json", "after");

    // (d) Pressing Escape mid-drag cancels cleanly without triggering callbacks
    onMergeCompareTabs.mockClear();
    dispatchPtr(elC, "pointerdown", { button: 0, clientX: 250, clientY: 16 });
    dispatchPtr(window, "pointermove", { clientX: 50, clientY: 16 });
    expect(view.getByTestId("tab-drag-ghost")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(view.queryByTestId("tab-drag-ghost")).not.toBeInTheDocument();
    dispatchPtr(window, "pointerup", { clientX: 50, clientY: 16 });
    expect(onMergeCompareTabs).not.toHaveBeenCalled();

    view.unmount();

    // 3. Two-tab merged split group: drag past capsule edge -> detach; drag down -> detach; click split badge -> exit
    const twoTabs = [makeTab("a.json", "json"), makeTab("b.json", "json")];
    const onDetachCompareTab = vi.fn();
    const onExitCompare = vi.fn();
    const splitView = render(
      <TabBar
        tabs={twoTabs}
        activePath={"D:\\ws\\a.json"}
        comparePair={["D:\\ws\\a.json", "D:\\ws\\b.json"]}
        onSelectTab={vi.fn()}
        onCloseTab={vi.fn()}
        onReorderTabs={vi.fn()}
        onMergeCompareTabs={vi.fn()}
        onSwapComparePanes={onSwapComparePanes}
        onDetachCompareTab={onDetachCompareTab}
        onExitCompare={onExitCompare}
        t={t}
      />,
    );

    const splitBar = splitView.getByRole("tablist");
    const splitGroup = splitView.getByTestId("tab-split-group");
    const splitA = splitView.container.querySelector<HTMLElement>('[data-tab-path="D:\\\\ws\\\\a.json"]')!;
    const splitB = splitView.container.querySelector<HTMLElement>('[data-tab-path="D:\\\\ws\\\\b.json"]')!;
    vi.spyOn(splitBar, "getBoundingClientRect").mockReturnValue(makeRect(0, 480));
    vi.spyOn(splitGroup, "getBoundingClientRect").mockReturnValue(makeRect(8, 224));
    vi.spyOn(splitA, "getBoundingClientRect").mockReturnValue(makeRect(28, 100));
    vi.spyOn(splitB, "getBoundingClientRect").mockReturnValue(makeRect(130, 100));

    // Drag left tab past right boundary of the 2-tab capsule -> detach to right side
    dispatchPtr(splitA, "pointerdown", { button: 0, clientX: 60, clientY: 16 });
    dispatchPtr(window, "pointermove", { clientX: 290, clientY: 16 });
    expect(splitGroup).toHaveClass("is-detaching");
    expect(splitView.getByTestId("tab-drag-ghost")).toHaveTextContent("拆分标签");
    dispatchPtr(window, "pointerup", { clientX: 290, clientY: 16 });
    expect(onDetachCompareTab).toHaveBeenCalledWith("D:\\ws\\a.json", "right");

    // Drag right tab straight down out of capsule -> detach
    onDetachCompareTab.mockClear();
    dispatchPtr(splitB, "pointerdown", { button: 0, clientX: 160, clientY: 16 });
    dispatchPtr(window, "pointermove", { clientX: 160, clientY: 70 });
    expect(splitView.getByTestId("tab-drag-ghost")).toHaveTextContent("拆分标签");
    dispatchPtr(window, "pointerup", { clientX: 160, clientY: 70 });
    expect(onDetachCompareTab).toHaveBeenCalledWith("D:\\ws\\b.json", "right");

    // Click the split badge button on the left of the capsule -> instant exit compare
    fireEvent.click(splitView.getByRole("button", { name: "取消分页对比" }));
    expect(onExitCompare).toHaveBeenCalledTimes(1);

    splitView.unmount();
  });

  it("supports expandable Sidebar sub-extension filters, tri-state indeterminate parent checkboxes, and Select All reset", () => {
    const treeNodes = [
      { name: "readme.md", path: "D:\\ws\\readme.md", is_dir: false, extension: "md" as const },
      { name: "server.log", path: "D:\\ws\\server.log", is_dir: false, extension: "text" as const },
      { name: "app.properties", path: "D:\\ws\\app.properties", is_dir: false, extension: "text" as const },
      { name: ".env.local", path: "D:\\ws\\.env.local", is_dir: false, extension: "text" as const },
      { name: "data.csv", path: "D:\\ws\\data.csv", is_dir: false, extension: "csv" as const },
      { name: "book.xlsx", path: "D:\\ws\\book.xlsx", is_dir: false, extension: "csv" as const },
    ];

    // 1. Pure filterFileTreeByExtensions filters by granular extension (including .env.* -> env)
    const noLogOrCsv = new Set(ALL_FILE_SUB_EXTENSIONS.filter((ext) => ext !== "log" && ext !== "csv"));
    expect(filterFileTreeByExtensions(treeNodes, noLogOrCsv).map((n) => n.name)).toEqual([
      "readme.md",
      "app.properties",
      ".env.local",
      "book.xlsx",
    ]);
    const noEnv = new Set(ALL_FILE_SUB_EXTENSIONS.filter((ext) => ext !== "env"));
    expect(filterFileTreeByExtensions(treeNodes, noEnv).some((n) => n.name === ".env.local")).toBe(
      false,
    );

    // 2. Sidebar UI: click category row to expand sub-extensions, partial state sets parent indeterminate, reset restores all
    const onToggleKind = vi.fn();
    const onToggleExtension = vi.fn();
    const onResetFilters = vi.fn();

    const view = render(
      <Sidebar
        workspaceName="ws"
        width={264}
        visible={true}
        nodes={treeNodes}
        expanded={new Set()}
        kinds={new Set(["md", "json", "text", "csv"])}
        selectedExtensions={noLogOrCsv}
        canGoBack={false}
        canGoForward={false}
        menuOpen={false}
        findShortcut="Ctrl+Shift+F"
        themePreference="light"
        locale="zh-CN"
        onToggleMenu={vi.fn()}
        onCollapseSidebar={vi.fn()}
        onOpenSearch={vi.fn()}
        onHistory={vi.fn()}
        onToggleKind={onToggleKind}
        onToggleExtension={onToggleExtension}
        onResetFilters={onResetFilters}
        onLocateActive={vi.fn()}
        onNewEntry={vi.fn()}
        onToggleDir={vi.fn()}
        onOpenFile={vi.fn()}
        onOpenContextMenu={vi.fn()}
        onSelectTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        onOpenSettings={vi.fn()}
        t={t}
      />,
    );

    fireEvent.click(view.getByLabelText("筛选文件类型"));

    // Parent checkboxes reflect partial (indeterminate) vs full selection
    const textParentCb = view.getByLabelText("文本与日志") as HTMLInputElement;
    const csvParentCb = view.getByLabelText("表格与 Excel") as HTMLInputElement;
    const mdParentCb = view.getByLabelText("Markdown") as HTMLInputElement;
    expect(textParentCb.checked).toBe(false);
    expect(textParentCb.indeterminate).toBe(true);
    expect(csvParentCb.checked).toBe(false);
    expect(csvParentCb.indeterminate).toBe(true);
    expect(mdParentCb.checked).toBe(true);
    expect(mdParentCb.indeterminate).toBe(false);

    // Sub-extensions are collapsed by default; clicking category toggle expands them
    expect(view.queryByLabelText(".log")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: /文本与日志/ }));
    const logCb = view.getByLabelText(".log") as HTMLInputElement;
    const txtCb = view.getByLabelText(".txt") as HTMLInputElement;
    expect(logCb.checked).toBe(false);
    expect(txtCb.checked).toBe(true);

    // Toggling individual sub-extension invokes onToggleExtension
    fireEvent.click(logCb);
    expect(onToggleExtension).toHaveBeenCalledWith("log");

    // Clicking parent checkbox invokes onToggleKind
    fireEvent.click(textParentCb);
    expect(onToggleKind).toHaveBeenCalledWith("text");

    // Footer shows total selected count & Select All button resets filters
    expect(view.getByText(`已选 ${noLogOrCsv.size}/${ALL_FILE_SUB_EXTENSIONS.length}`)).toBeInTheDocument();
    fireEvent.click(view.getByRole("button", { name: "全选" }));
    expect(onResetFilters).toHaveBeenCalledTimes(1);

    view.unmount();
  });
});
