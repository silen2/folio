import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { StatusBar } from "./components/chrome/StatusBar";
import { ImageLightbox } from "./components/overlays/ImageLightbox";
import { LocalHistoryModal } from "./components/overlays/LocalHistoryModal";
import { MarkdownHealthModal } from "./components/overlays/MarkdownHealthModal";
import { WhatsNewModal } from "./components/overlays/WhatsNewModal";
import { APP_VERSION, parseChangelogDocument } from "./lib/changelog";
import { DEMO_WORKSPACE_ROOT } from "./lib/demoWorkspace";
import * as desktop from "./lib/desktop";
import { buildXlsxBase64FromWorkbookSheets, parseXlsxBase64 } from "./lib/excelWorkbook";
import { LOCALE_DICTIONARIES, translate } from "./lib/i18n";
import { preferenceKeys } from "./lib/preferences";
import type { FileNode } from "./types/workspace";

function getEditorValue(el: HTMLElement): string {
  if (el instanceof HTMLTextAreaElement) return el.value;
  const view = EditorView.findFromDOM(el);
  if (view) return view.state.doc.toString();
  return el.textContent ?? "";
}

function setEditorValue(el: HTMLElement, nextValue: string): void {
  if (el instanceof HTMLTextAreaElement) {
    fireEvent.change(el, { target: { value: nextValue } });
    return;
  }
  const view = EditorView.findFromDOM(el);
  if (!view) throw new Error("Expected CodeMirror EditorView");
  act(() => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: nextValue },
    });
  });
}

function setEditorSelection(el: HTMLElement, start: number, end: number): void {
  if (el instanceof HTMLTextAreaElement) {
    el.focus();
    el.setSelectionRange(start, end);
    return;
  }
  const view = EditorView.findFromDOM(el);
  if (!view) throw new Error("Expected CodeMirror EditorView");
  act(() => {
    view.focus();
    view.dispatch({ selection: { anchor: start, head: end } });
  });
}

describe("App end-to-end workspace flows", () => {
  beforeAll(async () => {
    await Promise.all([
      import("./components/editors/MarkdownEditor"),
      import("./components/editors/JsonEditor"),
      import("./components/editors/CsvEditor"),
      import("./components/editors/PlainTextEditor"),
      import("./components/editors/SplitCompareView"),
    ]);
  }, 45_000);

  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, "", "/?demo=1&open=1");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.pushState({}, "", "/");
  });

  it("handles multi-tab reading, JSON tree view, outline TOC, theme switching, and dirty guard", async () => {
    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    // Multi-tab: open data/settings.json alongside README.md without losing README.md
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    expect(screen.getByRole("tab", { name: "README.md" })).toBeInTheDocument();

    // Switch JSON to Tree Explorer view and verify parsed keys appear
    fireEvent.click(screen.getByRole("button", { name: "树形" }));
    expect(await screen.findByRole("tree", { name: "树形" }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("singleWindowFlow")).toBeInTheDocument();

    // Switch back to README.md tab and test reading mode + outline TOC
    fireEvent.click(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.click(screen.getByRole("button", { name: "阅读" }));
    expect(screen.queryByLabelText("文件编辑器")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("目录大纲"));
    expect(screen.getByRole("complementary", { name: "目录大纲" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "分栏" }));
    expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();

    // Close clean settings.json tab via close button
    fireEvent.click(screen.getByLabelText("关闭标签页 settings.json"));
    expect(screen.queryByRole("tab", { name: "settings.json" })).not.toBeInTheDocument();

    // Docked sidebar theme selector updates data-theme immediately
    const shell = document.querySelector(".app-shell") as HTMLElement;
    fireEvent.click(screen.getByRole("radio", { name: "暖纸白" }));
    expect(shell.dataset.theme).toBe("paper");
    fireEvent.click(screen.getByRole("radio", { name: "深邃暗" }));
    expect(shell.dataset.theme).toBe("dark");
    fireEvent.click(screen.getByRole("radio", { name: "纯净白" }));
    expect(shell.dataset.theme).toBe("light");

    // Toggle auto-save & sync scroll in Settings -> Reading & Editing
    fireEvent.click(screen.getByLabelText("设置"));
    fireEvent.click(await screen.findByRole("button", { name: /阅读与编辑/ }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole("switch", { name: "自动保存" }));
    expect(screen.getByRole("switch", { name: "自动保存" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    // Turn auto-save back off so we can test manual dirty guard deterministically
    fireEvent.click(screen.getByRole("switch", { name: "自动保存" }));
    fireEvent.keyDown(window, { key: "Escape" });

    // Edit README.md, attempt to return to Welcome, verify dirty guard dialog
    setEditorValue(screen.getByLabelText("文件编辑器"), "# Modified draft");
    fireEvent.click(screen.getByLabelText("主菜单"));
    fireEvent.click(screen.getByRole("menuitem", { name: "返回欢迎页" }));
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "不保存" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "安静阅读与编辑你的本地文档" })).toBeInTheDocument();
    });
  }, 15_000);

  it("prunes deleted recent folders automatically and blocks opening vanished folders", async () => {
    const deletedFolder = "D:\\Projects\\Deleted-Project";
    window.localStorage.setItem(
      preferenceKeys.recentFolders,
      JSON.stringify([deletedFolder, DEMO_WORKSPACE_ROOT]),
    );
    window.history.pushState({}, "", "/?demo=1");

    render(<App />);

    await waitFor(() => {
      expect(screen.queryByText("Deleted-Project")).not.toBeInTheDocument();
    });
    expect(screen.getByText("Folio-Guide")).toBeInTheDocument();

    // Simulate the remaining valid folder getting deleted after the welcome view rendered
    const existsSpy = vi.spyOn(desktop, "directoryExists").mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole("button", { name: /Folio-Guide/ }));

    await waitFor(() => {
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    });
    expect(screen.getByText(/文件夹不存在或已被删除/)).toBeInTheDocument();
    // Stays on Welcome screen rather than jumping into an empty workspace
    expect(screen.getByRole("heading", { name: "安静阅读与编辑你的本地文档" })).toBeInTheDocument();
    existsSpy.mockRestore();
  });

  it("returns to welcome with an error dialog when launched with a deleted workspace path", async () => {
    const deletedFolder = "D:\\Projects\\Removed-Workspace";
    window.history.pushState(
      {},
      "",
      `/?demo=1&workspace=${encodeURIComponent(deletedFolder)}`,
    );

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "安静阅读与编辑你的本地文档" })).toBeInTheDocument();
    });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(screen.getByText(/当前工作区文件夹不存在或已被删除/)).toBeInTheDocument();
  });

  it("closes the desktop window via destroy() cleanly and guards unsaved edits on close", async () => {
    const destroy = vi.fn().mockResolvedValue(undefined);
    const close = vi.fn().mockResolvedValue(undefined);
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy,
      close,
    };

    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      {
        name: "note.md",
        path: "D:\\ws\\note.md",
        is_dir: false,
        extension: "md",
      },
    ]);
    const readSpy = vi.spyOn(desktop, "readTextFile").mockResolvedValue("# Clean doc");

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cnote.md");
      render(<App />);

      await waitFor(() => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      });

      // Clean state: clicking top-right close button immediately destroys the window
      fireEvent.click(screen.getByRole("button", { name: "关闭窗口" }));
      expect(destroy).toHaveBeenCalledTimes(1);

      // Dirty state: clicking close opens unsaved confirmation dialog first
      setEditorValue(screen.getByLabelText("文件编辑器"), "# Unsaved edit");
      fireEvent.click(screen.getByRole("button", { name: "关闭窗口" }));
      expect(screen.getByRole("alertdialog")).toBeInTheDocument();
      expect(destroy).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole("button", { name: "不保存并关闭" }));
      expect(destroy).toHaveBeenCalledTimes(2);
    } finally {
      runtimeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      scanSpy.mockRestore();
      readSpy.mockRestore();
    }
  });

  it("supports tab right-click compare in reading mode, disables source/split, middle-click close, and batch close", async () => {
    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    // Open two more tabs alongside README.md -> [README.md, reading-notes.txt, settings.json]
    fireEvent.click(screen.getByRole("button", { name: "notes" }));
    fireEvent.click(screen.getByRole("button", { name: "reading-notes.txt" }));
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toBeInTheDocument();
    });

    // Select README.md (currently in default split mode) -> right-click: 分页对比 is enabled consistently with Ctrl+\ and drag-to-compare
    fireEvent.click(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    expect(screen.getByRole("menuitem", { name: "分页对比" })).not.toBeDisabled();
    fireEvent.keyDown(window, { key: "Escape" });

    // Switch README.md to 阅读 mode -> right-click: 分页对比 stays enabled
    fireEvent.click(screen.getByRole("button", { name: "阅读" }));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    const compareItem = screen.getByRole("menuitem", { name: "分页对比" });
    expect(compareItem).not.toBeDisabled();
    fireEvent.click(compareItem);

    // Chrome-style merged split tab group + two-pane compare view active
    expect(screen.getByTestId("tab-split-group")).toBeInTheDocument();
    expect(await screen.findByTestId("split-compare-view")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "源码模式" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "分栏" })).toBeDisabled();

    // Right-click merged tab to exit compare mode
    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "取消分页对比" }));
    expect(screen.queryByTestId("split-compare-view")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "源码模式" })).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "分栏" })).not.toBeDisabled();

    // Middle-click (button 1 auxclick) closes settings.json tab
    fireEvent(
      screen.getByRole("tab", { name: "settings.json" }),
      new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 }),
    );
    expect(screen.queryByRole("tab", { name: "settings.json" })).not.toBeInTheDocument();

    // Re-open settings.json and test 关闭其他页 + 关闭全部页 via tab right-click menu
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toBeInTheDocument();
    });

    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "关闭其他页" }));
    expect(screen.getByRole("tab", { name: "README.md" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "reading-notes.txt" })).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "settings.json" })).not.toBeInTheDocument();

    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "关闭全部页" }));
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
  });

  it("hot-reloads clean tabs on external changes and protects dirty tabs with a reload banner", async () => {
    let emitWatch: ((event: { root: string; paths: string[] }) => void) | undefined;
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };

    let diskText = "# Version 1";
    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockImplementation(async (cb) => {
      emitWatch = cb;
      return () => {};
    });
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      {
        name: "note.md",
        path: "D:\\ws\\note.md",
        is_dir: false,
        extension: "md",
      },
    ]);
    const readSpy = vi.spyOn(desktop, "readTextFile").mockImplementation(async () => diskText);

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cnote.md");
      render(<App />);

      await waitFor(() => {
        expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toBe("# Version 1");
      });
      expect(watchSpy).toHaveBeenCalledWith("D:\\ws");

      // 1. Clean tab silently hot-reloads when disk changes externally
      diskText = "# Version 2 from AI";
      emitWatch?.({ root: "D:\\ws", paths: ["D:\\ws\\note.md"] });
      await waitFor(() => {
        expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toBe("# Version 2 from AI");
      });

      // 2. Dirty tab preserves user's local edits and displays the conflict banner
      setEditorValue(screen.getByLabelText("文件编辑器"), "# My unsaved draft");
      diskText = "# Version 3 external";
      emitWatch?.({ root: "D:\\ws", paths: ["D:\\ws\\note.md"] });

      await waitFor(() => {
        expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();
      });
      expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toBe("# My unsaved draft");

      // Clicking "重新加载" replaces content with disk version and dismisses the banner
      fireEvent.click(screen.getByRole("button", { name: "重新加载" }));
      await waitFor(() => {
        expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toBe("# Version 3 external");
      });
      expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();

      // 3. External deletion shows deletion banner instead of crashing
      readSpy.mockRejectedValueOnce(new Error("No such file"));
      emitWatch?.({ root: "D:\\ws", paths: ["D:\\ws\\note.md"] });
      await waitFor(() => {
        expect(screen.getByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      });
    } finally {
      runtimeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readSpy.mockRestore();
    }
  });

  it("switches page width live from topbar document menu and syncs with appearance settings", async () => {
    const { container } = render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "文档菜单" })).toBeInTheDocument();
    });

    const shell = container.querySelector(".app-shell");
    expect(shell).toHaveAttribute("data-page-width", "default");

    fireEvent.click(screen.getByRole("button", { name: "文档菜单" }));
    expect(screen.getByText("为当前窗口选择合适页宽")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "较宽" }));
    expect(shell).toHaveAttribute("data-page-width", "wide");
    // Popover remains open for live visual comparison
    expect(screen.getByText("为当前窗口选择合适页宽")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "更多外观设置…" }));
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "偏好设置" })).toBeInTheDocument();
    });

    const settingsDialog = screen.getByRole("dialog", { name: "偏好设置" });
    expect(within(settingsDialog).getByRole("radio", { name: "较宽" })).toHaveAttribute(
      "aria-checked",
      "true",
    );

    fireEvent.click(within(settingsDialog).getByRole("radio", { name: "全宽" }));
    expect(shell).toHaveAttribute("data-page-width", "full");
    expect(localStorage.getItem(preferenceKeys.appearance)).toContain('"pageWidth":"full"');
  });

  it("supports floating Ctrl+F find/replace with reading-mode highlights and grouped dual-pane Ctrl+Shift+F search", async () => {
    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    // Switch README.md to pure reading mode and press Ctrl+F
    fireEvent.click(screen.getByRole("button", { name: "阅读" }));
    expect(screen.queryByLabelText("文件编辑器")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const findRegion = screen.getByRole("search", { name: "文件内搜索" });
    const findInput = within(findRegion).getByPlaceholderText("查找…");
    fireEvent.change(findInput, { target: { value: "Folio" } });

    // Highlights appear directly inside Markdown reading mode without kicking user to split mode!
    await waitFor(() => {
      expect(document.querySelectorAll("mark.md-search-mark").length).toBeGreaterThan(0);
    });
    expect(screen.queryByLabelText("文件编辑器")).not.toBeInTheDocument();

    // Expand Replace row and replace one occurrence cleanly
    fireEvent.click(within(findRegion).getByRole("button", { name: "切换替换" }));
    const replaceInput = within(findRegion).getByPlaceholderText("替换为…");
    fireEvent.change(replaceInput, { target: { value: "FolioPro" } });
    fireEvent.click(within(findRegion).getByRole("button", { name: "替换" }));
    await waitFor(() => {
      expect(document.querySelector(".markdown-article")?.textContent).toContain("FolioPro");
    });

    // Switch from floating bar directly into dual-pane workspace search (Ctrl+Shift+F)
    fireEvent.click(within(findRegion).getByRole("button", { name: "在项目中搜索" }));
    const projectDialog = await screen.findByRole("dialog", { name: "全项目搜索" });
    expect(within(projectDialog).getByDisplayValue("Folio")).toBeInTheDocument();

    // Grouped results + right-hand live context preview appear automatically
    await waitFor(() => {
      expect(within(projectDialog).getByText(/命中 \d+ 个文件，共 \d+ 处/)).toBeInTheDocument();
    });
    const previewPane = within(projectDialog).getByRole("complementary", { name: "上下文预览" });
    await waitFor(() => {
      expect(previewPane.querySelector(".search-preview-line.is-target")).toBeTruthy();
    });

    // Filter down to JSON files only and confirm non-JSON matches are filtered out
    fireEvent.click(within(projectDialog).getByRole("button", { name: "JSON" }));
    await waitFor(() => {
      expect(within(projectDialog).queryByText("README.md")).not.toBeInTheDocument();
    });
  });

  it("supports body-only zoom shortcuts, statusbar reset, and always-on-top toggle in document menu", async () => {
    const pinSpy = vi.spyOn(desktop, "setDesktopAlwaysOnTop").mockResolvedValue(true);
    try {
      const { container } = render(<App />);

      await waitFor(() => {
        expect(screen.getByRole("button", { name: "文档菜单" })).toBeInTheDocument();
      });

      const shell = container.querySelector(".app-shell") as HTMLElement;
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1");

      // Ctrl+= zooms body up to 110% and displays clickable StatusBar zoom indicator
      fireEvent.keyDown(window, { key: "=", ctrlKey: true });
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1.1");
      expect(screen.getByRole("button", { name: "110%" })).toBeInTheDocument();
      expect(localStorage.getItem(preferenceKeys.contentZoom)).toBe("110");

      // Ctrl + Mouse Wheel zooms body up/down smoothly and intercepts native zoom
      fireEvent.wheel(window, { ctrlKey: true, deltaY: -100 });
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1.2");
      expect(screen.getByRole("button", { name: "120%" })).toBeInTheDocument();

      // Clicking StatusBar zoom pill opens upward slider popover with presets & magnetic slider
      fireEvent.click(screen.getByRole("button", { name: "120%" }));
      const zoomDialog = screen.getByRole("dialog", { name: "正文缩放" });
      fireEvent.click(within(zoomDialog).getByRole("button", { name: "150%" }));
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1.5");
      fireEvent.change(within(zoomDialog).getByRole("slider", { name: "缩放比例滑块" }), {
        target: { value: "98" },
      });
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1");

      // Escape dismisses the zoom popover cleanly
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "正文缩放" })).not.toBeInTheDocument();

      // Double-clicking StatusBar zoom pill resets back to 100% directly
      fireEvent.keyDown(window, { key: "=", ctrlKey: true });
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1.1");
      fireEvent.doubleClick(screen.getByRole("button", { name: "110%" }));
      expect(shell.style.getPropertyValue("--content-zoom")).toBe("1");
      expect(screen.queryByRole("button", { name: "110%" })).not.toBeInTheDocument();

      // Open topbar document menu and toggle Always-on-Top
      fireEvent.click(screen.getByRole("button", { name: "文档菜单" }));
      const pinSwitch = screen.getByRole("switch", { name: "窗口置顶" });
      fireEvent.click(pinSwitch);
      await waitFor(() => {
        expect(pinSpy).toHaveBeenCalledWith(true);
      });
      expect(screen.getByRole("button", { name: "取消窗口置顶" })).toBeInTheDocument();

      // Unpin directly from the active topbar pin indicator
      fireEvent.click(screen.getByRole("button", { name: "取消窗口置顶" }));
      await waitFor(() => {
        expect(pinSpy).toHaveBeenCalledWith(false);
      });
    } finally {
      pinSpy.mockRestore();
    }
  });

  it("supports Ctrl+1..9 tab switching, Ctrl+Shift+T reopen closed tab, and Ctrl+/ shortcuts modal", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "README.md" })).toBeInTheDocument();
    });

    // Open two additional tabs so we have 3 tabs total
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "notes" }));
    fireEvent.click(screen.getByRole("button", { name: "reading-notes.txt" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "reading-notes.txt" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    // Ctrl+1 jumps to first tab, Ctrl+9 jumps to last tab, Ctrl+2 jumps to second tab
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(screen.getByRole("tab", { name: "README.md" })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(window, { key: "9", ctrlKey: true });
    expect(screen.getByRole("tab", { name: "reading-notes.txt" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    fireEvent.keyDown(window, { key: "2", ctrlKey: true });
    expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    // Close active tab with Ctrl+W, then restore it with Ctrl+Shift+T
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    expect(screen.queryByRole("tab", { name: "settings.json" })).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "T", ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    // Press Ctrl+/ to open the Shortcuts Cheat Sheet modal, then jump to Settings -> Shortcuts
    fireEvent.keyDown(window, { key: "/", ctrlKey: true });
    const shortcutsDialog = screen.getByRole("dialog", { name: "快捷键速查" });
    expect(within(shortcutsDialog).getByText("恢复已关闭标签页")).toBeInTheDocument();

    fireEvent.click(within(shortcutsDialog).getByRole("button", { name: "自定义搜索快捷键…" }));
    const settingsDialog = await screen.findByRole("dialog", { name: "偏好设置" });
    expect(within(settingsDialog).getByText("搜索当前文件")).toBeInTheDocument();
  });

  it("opens Ctrl+P Quick Open switcher, fuzzy-matches files, and opens on Enter", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "README.md" })).toBeInTheDocument();
    });

    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    const dialog = await screen.findByRole("dialog", { name: "快速切换文件" });
    const input = within(dialog).getByPlaceholderText("输入文件名、路径或拼音首字母…");

    fireEvent.change(input, { target: { value: "rnt" } });
    expect(within(dialog).getByRole("option", { name: /reading-notes\.txt/ })).toBeInTheDocument();

    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "reading-notes.txt" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    expect(screen.queryByRole("dialog", { name: "快速切换文件" })).not.toBeInTheDocument();
  });

  it("formats CJK/Latin spacing via topbar document menu Pangu action", async () => {
    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    setEditorValue(screen.getByLabelText("文件编辑器"), "使用Folio阅读Markdown文档和JSON配置");

    fireEvent.click(screen.getByRole("button", { name: "文档菜单" }));
    fireEvent.click(screen.getByRole("button", { name: "盘古之白（中英文加空格）" }));

    await waitFor(() => {
      expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toBe(
        "使用 Folio 阅读 Markdown 文档和 JSON 配置",
      );
    });
    const toastRegion = screen.getByRole("region", { name: "通知" });
    expect(within(toastRegion).getByText(/已优化 \d+ 处中英文间距/)).toBeInTheDocument();

    // Repeated zoom actions update one grouped toast in-place instead of spamming duplicates
    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    expect(within(toastRegion).getByText("正文缩放 120%")).toBeInTheDocument();
    expect(within(toastRegion).queryByText("正文缩放 110%")).not.toBeInTheDocument();

    // Clicking close button dismisses a toast immediately
    const closeBtns = within(toastRegion).getAllByRole("button", { name: "关闭" });
    fireEvent.click(closeBtns[0]);
    expect(within(toastRegion).queryByText(/已优化 \d+ 处中英文间距/)).not.toBeInTheDocument();
  });

  it("prevents modal overlap, picks textarea selection for Ctrl+F, closes FindBar on global Escape, and registers drag-drop once", async () => {
    const onDragDropEvent = vi.fn().mockResolvedValue(() => {});
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent,
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };

    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "a.md", path: "D:\\ws\\a.md", is_dir: false, extension: "md" },
      { name: "b.md", path: "D:\\ws\\b.md", is_dir: false, extension: "md" },
    ]);
    const readSpy = vi.spyOn(desktop, "readTextFile").mockImplementation(async (p) =>
      p.endsWith("a.md") ? "Hello Folio World" : "Second File Content",
    );

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Ca.md");
      render(<App />);

      const editorEl = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(editorEl)).toBe("Hello Folio World"));

      // Open another file and confirm onDragDropEvent was only registered ONCE (zero listener leak!)
      fireEvent.click(screen.getByRole("button", { name: "b.md" }));
      await waitFor(() =>
        expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toBe("Second File Content"),
      );
      expect(onDragDropEvent).toHaveBeenCalledTimes(1);

      // Select "File" inside CodeMirror editor, press Ctrl+F -> pre-fills find query with selection
      const secondEditor = screen.getByLabelText("文件编辑器");
      setEditorSelection(secondEditor, 7, 11);
      fireEvent.keyDown(window, { key: "f", ctrlKey: true });
      const findBar = screen.getByRole("search", { name: "文件内搜索" });
      expect(within(findBar).getByPlaceholderText("查找…")).toHaveValue("File");

      // Move focus back to editor, press Escape -> global Escape still closes FindReplaceBar
      secondEditor.focus();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("search", { name: "文件内搜索" })).not.toBeInTheDocument();

      // Mutual modal exclusion: opening Ctrl+P then pressing Ctrl+/ closes Ctrl+P cleanly
      fireEvent.keyDown(window, { key: "p", ctrlKey: true });
      expect(await screen.findByRole("dialog", { name: "快速切换文件" })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "/", ctrlKey: true });
      expect(screen.queryByRole("dialog", { name: "快速切换文件" })).not.toBeInTheDocument();
      expect(screen.getByRole("dialog", { name: "快捷键速查" })).toBeInTheDocument();
    } finally {
      runtimeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readSpy.mockRestore();
    }
  });

  it("shows the What's New dialog once after upgrading and lets users reopen it in Settings", async () => {
    window.localStorage.setItem(preferenceKeys.lastSeenVersion, "0.5.0");
    window.history.pushState({}, "", "/?demo=1");

    const { unmount } = render(<App />);

    // First open after upgrade displays the post-update popup with version badge & changelog
    const dialog = await screen.findByRole("dialog", {
      name: `Folio 已更新至 v${APP_VERSION}`,
    });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText("v0.5.0")).toBeInTheDocument();
    expect(within(dialog).getByText(`v${APP_VERSION}`)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "开始使用" }));
    expect(
      screen.queryByRole("dialog", { name: `Folio 已更新至 v${APP_VERSION}` }),
    ).not.toBeInTheDocument();
    expect(window.localStorage.getItem(preferenceKeys.lastSeenVersion)).toBe(APP_VERSION);

    // Reopening the app on the same version does NOT show the popup again
    unmount();
    render(<App />);
    expect(
      screen.queryByRole("dialog", { name: `Folio 已更新至 v${APP_VERSION}` }),
    ).not.toBeInTheDocument();

    // Users can manually reopen release notes from Settings -> General
    fireEvent.click(screen.getByLabelText("设置"));
    fireEvent.click(await screen.findByRole("button", { name: /通用/ }));
    fireEvent.click(screen.getByRole("button", { name: "查看更新日志" }));
    expect(
      await screen.findByRole("dialog", { name: `Folio v${APP_VERSION} 更新日志` }),
    ).toBeInTheDocument();
  });

  it("does not show the What's New popup on a brand-new install with empty localStorage", () => {
    window.localStorage.clear();
    window.history.pushState({}, "", "/");
    render(<App />);
    expect(
      screen.queryByRole("dialog", { name: `Folio 已更新至 v${APP_VERSION}` }),
    ).not.toBeInTheDocument();
  });

  it("supports Frontmatter cards, interactive task toggles, Markdown shortcuts, favorites, and JSONPath", async () => {
    render(<App />);
    const editorEl = await screen.findByLabelText("文件编辑器");

    // 1. YAML Frontmatter card & interactive task list toggle in Markdown preview
    setEditorValue(editorEl, "---\ntitle: Demo\ntags: [folio, docs]\n---\n\n- [ ] Check task\n");
    expect(screen.getByLabelText("文档属性")).toBeInTheDocument();
    expect(screen.getByText("folio")).toBeInTheDocument();

    const checkbox = document.querySelector<HTMLInputElement>("input.md-task-checkbox");
    expect(checkbox).not.toBeNull();
    fireEvent.click(checkbox!);
    await waitFor(() => {
      expect(getEditorValue(screen.getByLabelText("文件编辑器"))).toContain("- [x] Check task");
    });

    // 2. Ctrl+B inside Markdown CodeMirror bolds text without collapsing the sidebar
    const liveEditor = screen.getByLabelText("文件编辑器");
    setEditorValue(liveEditor, "hello world");
    setEditorSelection(liveEditor, 6, 11);
    fireEvent.keyDown(liveEditor, { key: "b", ctrlKey: true });
    expect(getEditorValue(liveEditor)).toBe("hello **world**");
    expect(document.querySelector(".sidebar-drawer")).toHaveClass("is-open");

    // 3. Star a document via context menu -> appears in Favorites section above file tree
    const readmeBtn = screen.getByRole("button", { name: "README.md" });
    fireEvent.contextMenu(readmeBtn);
    fireEvent.click(screen.getByRole("menuitem", { name: "收藏文档" }));
    const favSection = screen.getByLabelText("收藏文档");
    expect(within(favSection).getByText("README.md")).toBeInTheDocument();

    // 4. Open JSON tree view and test live JSONPath query
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "树形" }));
    const filterInput = await screen.findByLabelText("筛选键或值…");
    fireEvent.change(filterInput, { target: { value: "$.features.singleWindowFlow" } });
    expect(screen.getByText("JSONPath")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "复制结果" })).toBeInTheDocument();
  });

  it("opens external Markdown links via openExternalUrl instead of navigating the app window", async () => {
    const extSpy = vi.spyOn(desktop, "openExternalUrl").mockResolvedValue(undefined);
    try {
      render(<App />);
      const editorEl = await screen.findByLabelText("文件编辑器");
      setEditorValue(editorEl, "Visit [Folio Repo](https://github.com/silen2/folio)");

      const link = screen.getByRole("link", { name: "Folio Repo" });
      fireEvent.click(link);
      expect(extSpy).toHaveBeenCalledWith("https://github.com/silen2/folio");
    } finally {
      extSpy.mockRestore();
    }
  });

  it("persists and restores pinned tab state across workspace sessions", async () => {
    const dirSpy = vi.spyOn(desktop, "directoryExists").mockResolvedValue(true);
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "a.md", path: "D:\\ws\\a.md", is_dir: false, extension: "md" },
      { name: "b.md", path: "D:\\ws\\b.md", is_dir: false, extension: "md" },
    ]);
    const readSpy = vi.spyOn(desktop, "readTextFile").mockImplementation(async (p) =>
      p.endsWith("a.md") ? "# A" : "# B",
    );
    window.localStorage.setItem(
      preferenceKeys.lastSession,
      JSON.stringify({
        root: "D:\\ws",
        tabPaths: ["D:\\ws\\a.md", "D:\\ws\\b.md"],
        pinnedPaths: ["D:\\ws\\b.md"],
        activeTabPath: "D:\\ws\\a.md",
      }),
    );
    window.history.pushState({}, "", "/");

    try {
      render(<App />);
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "b.md" })).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "a.md" })).toBeInTheDocument();
      });
      // Pinned tab b.md is restored grouped first with pin indicator
      const allTabs = screen.getAllByRole("tab");
      expect(allTabs[0]).toHaveAccessibleName("b.md");
      expect(allTabs[0].closest(".tab-item")).toHaveClass("is-pinned");
      expect(allTabs[1]).toHaveAccessibleName("a.md");
      expect(allTabs[1].closest(".tab-item")).not.toHaveClass("is-pinned");
    } finally {
      dirSpy.mockRestore();
      scanSpy.mockRestore();
      readSpy.mockRestore();
    }
  });

  it("opens interactive format sample sandbox from Welcome without polluting recent history", async () => {
    window.history.pushState({}, "", "/");
    render(<App />);

    // Click JSON sample tile on WelcomeView
    fireEvent.click(screen.getByRole("button", { name: /JSON/ }));

    await waitFor(
      () => {
        expect(screen.getByRole("tab", { name: "dialogue.json" })).toBeInTheDocument();
        expect(screen.getByText(/示例沙盒 · 仅内存运行/)).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    // All 5 sample files are browsable in the sandbox sidebar
    expect(screen.getByRole("button", { name: "welcome.md" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "showcase.csv" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "server.log" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "app.properties" })).toBeInTheDocument();

    // Virtual sandbox never pollutes recentFolders, recentFiles, or lastSession
    expect(JSON.parse(window.localStorage.getItem(preferenceKeys.recentFolders) ?? "[]")).toEqual(
      [],
    );
    expect(JSON.parse(window.localStorage.getItem(preferenceKeys.recentFiles) ?? "[]")).toEqual([]);
    expect(window.localStorage.getItem(preferenceKeys.lastSession)).toBeNull();

    // Return cleanly to WelcomeView
    fireEvent.click(screen.getByRole("button", { name: "返回开始页" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /打开文件夹/ })).toBeInTheDocument();
    });
  });

  it("advances single replace when replacement contains search needle (id -> user_id) without looping", async () => {
    render(<App />);
    const editorEl = await screen.findByLabelText("文件编辑器");
    setEditorValue(editorEl, "id first, id second");

    // Open Ctrl+H Replace bar and set find="id", replace="user_id"
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    const findRegion = await screen.findByRole("search", { name: "文件内搜索" });
    fireEvent.change(within(findRegion).getByPlaceholderText("查找…"), { target: { value: "id" } });
    fireEvent.change(within(findRegion).getByPlaceholderText("替换为…"), {
      target: { value: "user_id" },
    });

    await waitFor(() => {
      expect(within(findRegion).getByText("1 / 2")).toBeInTheDocument();
    });

    // Replace first match -> must advance past the newly inserted "user_id" onto the second "id"
    fireEvent.click(within(findRegion).getByRole("button", { name: "替换" }));
    await waitFor(() => {
      expect(editorEl.textContent).toBe("user_id first, id second");
      expect(within(findRegion).getByText("2 / 2")).toBeInTheDocument();
    });

    // Replace second match -> both replaced cleanly without infinite loop on match 0
    fireEvent.click(within(findRegion).getByRole("button", { name: "替换" }));
    await waitFor(() => {
      expect(editorEl.textContent).toBe("user_id first, user_id second");
    });

    // Zero-length regex replace ($ -> ;) also advances across lines without looping on line 1
    setEditorValue(editorEl, "aaa\nbbb");
    fireEvent.click(within(findRegion).getByRole("button", { name: "正则表达式" }));
    fireEvent.change(within(findRegion).getByPlaceholderText("查找…"), { target: { value: "$" } });
    fireEvent.change(within(findRegion).getByPlaceholderText("替换为…"), { target: { value: ";" } });
    await waitFor(() => {
      expect(within(findRegion).getByText("1 / 2")).toBeInTheDocument();
    });
    fireEvent.click(within(findRegion).getByRole("button", { name: "替换" }));
    await waitFor(() => {
      expect(editorEl.textContent).toBe("aaa;bbb");
      expect(within(findRegion).getByText("2 / 2")).toBeInTheDocument();
    });
    fireEvent.click(within(findRegion).getByRole("button", { name: "替换" }));
    await waitFor(() => {
      expect(editorEl.textContent).toBe("aaa;bbb;");
    });

    // Narrowing a query from a higher findActiveIndex must reset cleanly to 1 / N (not clamp & wedge)
    setEditorValue(editorEl, "a1 a2 a3 a4 a5 ab1 ab2 ab3");
    fireEvent.click(within(findRegion).getByRole("button", { name: "正则表达式" }));
    fireEvent.change(within(findRegion).getByPlaceholderText("查找…"), { target: { value: "a" } });
    await waitFor(() => {
      expect(within(findRegion).getByText("1 / 8")).toBeInTheDocument();
    });
    for (let step = 0; step < 5; step += 1) {
      fireEvent.click(within(findRegion).getByRole("button", { name: "下一个匹配 (Enter)" }));
    }
    await waitFor(() => {
      expect(within(findRegion).getByText("6 / 8")).toBeInTheDocument();
    });
    fireEvent.change(within(findRegion).getByPlaceholderText("查找…"), { target: { value: "ab" } });
    await waitFor(() => {
      expect(within(findRegion).getByText("1 / 3")).toBeInTheDocument();
    });
  });

  it("switches plain-text Analyze mode back to Edit on Ctrl+F and supports whitespace-only find queries", async () => {
    window.history.pushState({}, "", "/");
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /JSON/ }));
    const logBtn = await screen.findByRole("button", { name: "server.log" });
    fireEvent.click(logBtn);

    // Switch to Analyze mode
    const analyzeBtn = await screen.findByRole("button", { name: "分析阅读" });
    fireEvent.click(analyzeBtn);

    // Press Ctrl+F -> must automatically return to Edit mode and open Find bar
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const findRegion = await screen.findByRole("search", { name: "文件内搜索" });

    // Whitespace-only query (" ") must be treated as an active query (not empty)
    const findInput = within(findRegion).getByPlaceholderText("查找…");
    fireEvent.change(findInput, { target: { value: " " } });
    await waitFor(() => {
      expect(within(findRegion).getByText(/\d+ \/ \d+/)).toBeInTheDocument();
    });
  });

  it("resets FindReplaceBar Replace state on Ctrl+F and exits Compare mode when jumping from Project Search to MD Preview", async () => {
    const dirSpy = vi.spyOn(desktop, "directoryExists").mockResolvedValue(true);
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "alpha.md", path: "D:\\ws\\alpha.md", is_dir: false, extension: "md" },
      { name: "beta.md", path: "D:\\ws\\beta.md", is_dir: false, extension: "md" },
    ]);
    const readSpy = vi.spyOn(desktop, "readTextFile").mockImplementation(async (p) =>
      p.endsWith("alpha.md")
        ? "# Alpha\n\nTarget alpha line"
        : "# Beta\n\nUnique beta needle here",
    );
    const searchSpy = vi.spyOn(desktop, "searchWorkspace").mockResolvedValue([
      { path: "D:\\ws\\beta.md", line: 3, text: "Unique beta needle here" },
    ]);
    window.localStorage.setItem(
      preferenceKeys.lastSession,
      JSON.stringify({
        root: "D:\\ws",
        tabPaths: ["D:\\ws\\alpha.md", "D:\\ws\\beta.md"],
        activeTabPath: "D:\\ws\\alpha.md",
      }),
    );
    window.history.pushState({}, "", "/");

    try {
      render(<App />);
      await screen.findByRole("tab", { name: "alpha.md" });

      // Item 11: Open Ctrl+H Replace bar, close it, then press Ctrl+F -> Replace row must stay collapsed
      fireEvent.keyDown(window, { key: "h", ctrlKey: true });
      const replaceRegion = await screen.findByRole("search", { name: "文件内搜索" });
      expect(within(replaceRegion).getByPlaceholderText("替换为…")).toBeInTheDocument();
      fireEvent.click(within(replaceRegion).getByRole("button", { name: "关闭" }));
      await waitFor(() => {
        expect(screen.queryByRole("search", { name: "文件内搜索" })).toBeNull();
      });

      fireEvent.keyDown(window, { key: "f", ctrlKey: true });
      const findRegion = await screen.findByRole("search", { name: "文件内搜索" });
      expect(within(findRegion).queryByPlaceholderText("替换为…")).toBeNull();
      fireEvent.click(within(findRegion).getByRole("button", { name: "关闭" }));

      // Item 4: Switch beta.md and alpha.md to Preview mode, enter Compare mode, then jump via Project Search to beta.md
      fireEvent.click(screen.getByRole("tab", { name: "beta.md" }));
      fireEvent.click(screen.getByRole("button", { name: "阅读" }));
      fireEvent.click(screen.getByRole("tab", { name: "alpha.md" }));
      fireEvent.click(screen.getByRole("button", { name: "阅读" }));
      fireEvent.contextMenu(screen.getByRole("tab", { name: "alpha.md" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "分页对比" }));
      expect(await screen.findByTestId("split-compare-view")).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
      const searchDialog = await screen.findByRole("dialog", { name: "全项目搜索" });
      const projInput = within(searchDialog).getByRole("textbox");
      fireEvent.change(projInput, { target: { value: "needle" } });
      fireEvent.keyDown(projInput, { key: "Enter" });
      const jumpBtn = await within(searchDialog).findByRole("button", { name: "跳转" });
      fireEvent.click(jumpBtn);

      // Must exit Compare mode so Preview search highlight mounts cleanly (not 0 / 0 under SplitCompareView)
      await waitFor(() => {
        expect(screen.queryByTestId("split-compare-view")).not.toBeInTheDocument();
        const bar = screen.getByRole("search", { name: "文件内搜索" });
        expect(within(bar).getByText("1 / 1")).toBeInTheDocument();
        expect(within(bar).queryByPlaceholderText("替换为…")).toBeNull();
      });
    } finally {
      dirSpy.mockRestore();
      scanSpy.mockRestore();
      readSpy.mockRestore();
      searchSpy.mockRestore();
    }
  });

  it("verifies Round-12 App/Watcher fixes #1, #3, #4, #7, #8: findInSelection reset, ASCII GB18030 equivalence, dismissed banner persistence, CSV highlight clear & workspace switch reset", async () => {
    // 1. #1: Multi-line Ctrl+H sets findInSelection=true; pressing Ctrl+F resets it so whole-file matches are found
    window.history.pushState({}, "", "/?demo=1&open=1");
    const { unmount } = render(<App />);
    const editorEl = await screen.findByLabelText("文件编辑器");
    setEditorValue(editorEl, "alpha line1\nalpha line2\nalpha line3");
    // Select first two lines (0..23) and press Ctrl+H -> enables inSelection
    setEditorSelection(editorEl, 0, 23);
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    const replaceRegion = await screen.findByRole("search", { name: "文件内搜索" });
    fireEvent.change(within(replaceRegion).getByPlaceholderText("查找…"), {
      target: { value: "alpha" },
    });
    await waitFor(() => {
      expect(within(replaceRegion).getByText("1 / 2")).toBeInTheDocument();
    });
    // Now press Ctrl+F -> must reset findInSelection so all 3 occurrences across the file match
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    await waitFor(() => {
      expect(within(replaceRegion).getByText("1 / 3")).toBeInTheDocument();
    });

    // #7: Clearing CSV Find matches (0 / 0) clears stale .csv-search-hit highlight
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "metrics.csv" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "metrics.csv" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    await screen.findByRole("button", { name: "首行表头" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const csvFindRegion = await screen.findByRole("search", { name: "文件内搜索" });
    const csvFindInput = within(csvFindRegion).getByPlaceholderText("查找…");
    fireEvent.change(csvFindInput, { target: { value: "not_in_csv_xyz_999" } });
    await waitFor(() => {
      expect(document.querySelector(".csv-search-hit")).toBeNull();
    });
    unmount();

    // 2. #3, #4, #8: Desktop watcher tests (ASCII GB18030 equivalence, dismissed external banner stays dismissed, workspace switch clears stale tree)
    let diskContent = "hello ascii";
    let diskDeleted = false;
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    let resolveSecondScan: ((nodes: never[]) => void) | null = null;
    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const chooseSpy = vi.spyOn(desktop, "chooseWorkspaceDirectory").mockResolvedValue("D:\\ws2");
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockImplementation(async (dir) => {
      if (dir === "D:\\ws2") {
        return new Promise((resolve) => {
          resolveSecondScan = resolve as (nodes: never[]) => void;
        });
      }
      return [{ name: "note.txt", path: "D:\\ws\\note.txt", is_dir: false, extension: "text" }];
    });
    const readEncSpy = vi.spyOn(desktop, "readTextFileWithEncoding").mockImplementation(async () => {
      if (diskDeleted) throw new Error("ENOENT: no such file");
      return { content: diskContent, encoding: "utf-8", byteSize: diskContent.length };
    });
    const writeEncSpy = vi.spyOn(desktop, "writeWorkspaceTextFile").mockResolvedValue(undefined);

    let fakeNow = Date.now();
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cnote.txt");
      render(<App />);
      const txtEditor = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(txtEditor)).toBe("hello ascii"));

      // #3: Switch encoding to GB18030 and save -> watcher focus poll reading ASCII as utf-8 must NOT revert to UTF-8 or show reload toast
      fireEvent.click(screen.getByRole("button", { name: "文件编码" }));
      fireEvent.click(screen.getByRole("menuitemradio", { name: /GB18030/ }));
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await waitFor(() => expect(writeEncSpy).toHaveBeenCalledTimes(1));

      fakeNow += 3000; // advance past recentSelfSaves debounce
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(readEncSpy.mock.calls.length).toBeGreaterThanOrEqual(2));
      expect(screen.getByRole("button", { name: "文件编码" })).toHaveTextContent("GB18030");
      expect(screen.queryByText("文件已在外部更新，已自动刷新")).not.toBeInTheDocument();

      // #4a: Dirty tab + external modification -> dismiss ("保留当前") -> subsequent focus with same diskContent must NOT re-open banner
      setEditorValue(txtEditor, "local unsaved edit");
      diskContent = "external v1";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留当前" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();

      // New external change (external v2) SHOULD alert again!
      diskContent = "external v2";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();

      // #4b: External deletion -> dismiss ("保留内容") -> subsequent focus must NOT re-open deleted banner
      diskDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();

      // Save dirty tab clean so switching workspace proceeds immediately without dirty confirm
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await waitFor(() => expect(writeEncSpy).toHaveBeenCalledTimes(2));

      // #8: Switching workspace immediately clears stale tree before new workspace scan finishes
      expect(screen.getByRole("button", { name: "note.txt" })).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText("主菜单"));
      fireEvent.click(screen.getByRole("menuitem", { name: "打开文件夹…" }));
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "note.txt" })).not.toBeInTheDocument();
      });
      if (resolveSecondScan) {
        (resolveSecondScan as (nodes: never[]) => void)([]);
      }
    } finally {
      nowSpy.mockRestore();
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      chooseSpy.mockRestore();
      scanSpy.mockRestore();
      readEncSpy.mockRestore();
      writeEncSpy.mockRestore();
    }
  });

  it("verifies Round-13 App/Watcher fixes #8, #9, #10, #12, P2 #10, #12, #14: selection edit invalidation, preview reset, concurrent watcher ordering, rename self-save, recreate missingOnDisk & Zen Mode menus", async () => {
    // 1. #8, #9, P2 #12, P2 #14: findInSelection invalidated on edit & preview switch; Zen Mode closes MainMenu; CSV header hit clears highlight
    window.history.pushState({}, "", "/?demo=1&open=1");
    const { unmount } = render(<App />);
    const editorEl = await screen.findByLabelText("文件编辑器");
    setEditorValue(editorEl, "alpha line1\nalpha line2\nalpha line3");
    setEditorSelection(editorEl, 0, 23);
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    const replaceRegion = await screen.findByRole("search", { name: "文件内搜索" });
    fireEvent.change(within(replaceRegion).getByPlaceholderText("查找…"), {
      target: { value: "alpha" },
    });
    await waitFor(() => {
      expect(within(replaceRegion).getByText("1 / 2")).toBeInTheDocument();
    });
    // #8: External edit invalidates findInSelection so all 3 matches are now shown (no stale selection range)
    setEditorValue(editorEl, "PREFIX alpha line1\nalpha line2\nalpha line3");
    await waitFor(() => {
      expect(within(replaceRegion).getByText("1 / 3")).toBeInTheDocument();
    });

    // #9: Switching to Preview clears findInSelection
    setEditorSelection(editorEl, 0, 25);
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    await waitFor(() => {
      expect(within(replaceRegion).getByText("1 / 2")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "阅读" }));
    await waitFor(() => {
      expect(within(replaceRegion).queryByText("1 / 2")).not.toBeInTheDocument();
    });

    // P2 #12: Opening MainMenu then pressing F11 (Zen Mode) closes MainMenu immediately
    fireEvent.click(screen.getByLabelText("主菜单"));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "F11" });
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: "F11" });
    unmount();

    // 2. #10 & P2 #10: Out-of-order concurrent watcher reads cannot revert V2 -> V1, and recreate clears missingOnDisk
    let readCallIdx = 0;
    let resolveSlowV1: ((res: { content: string; encoding: "utf-8" }) => void) | null = null;
    let diskContent = "initial";
    let diskDeleted = false;
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "race.txt", path: "D:\\ws\\race.txt", is_dir: false, extension: "text" },
    ]);
    const readEncSpy = vi.spyOn(desktop, "readTextFileWithEncoding").mockImplementation(async () => {
      readCallIdx += 1;
      if (diskDeleted) throw new Error("ENOENT: no such file");
      // Call 1 = initial open; Call 2 = slow V1 read; Call 3 = fast V2 read
      if (readCallIdx === 2) {
        return new Promise((resolve) => {
          resolveSlowV1 = resolve as (res: { content: string; encoding: "utf-8" }) => void;
        });
      }
      return { content: diskContent, encoding: "utf-8" as const, byteSize: diskContent.length };
    });

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Crace.txt");
      render(<App />);
      const txtEditor = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(txtEditor)).toBe("initial"));

      // Trigger first watcher refresh (slow V1) then immediately second refresh (fast V2)
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(resolveSlowV1).not.toBeNull());
      diskContent = "fresh V2";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(getEditorValue(txtEditor)).toBe("fresh V2"));

      // Now stale slow V1 resolves late -> must NOT overwrite fresh V2!
      await act(async () => {
        (resolveSlowV1 as unknown as (res: { content: string; encoding: "utf-8"; byteSize: number }) => void)?.({
          content: "stale V1",
          encoding: "utf-8",
          byteSize: 8,
        });
        await Promise.resolve();
      });
      await new Promise((r) => setTimeout(r, 25));
      expect(getEditorValue(txtEditor)).toBe("fresh V2");

      // P2 #10: Make dirty -> delete -> dismiss -> recreate & modify -> delete again MUST alert again!
      setEditorValue(txtEditor, "local dirty");
      diskDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });
      // File recreated on disk -> watcher reads successfully & clears missingOnDisk
      diskDeleted = false;
      diskContent = "recreated on disk";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      // Delete a second time -> deleted banner MUST reappear!
      diskDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
    } finally {
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readEncSpy.mockRestore();
    }
  });

  it("P1-4: preserves dirty state and Save/Ctrl+S when clean text or .xlsx tab is deleted, kept, and recreated with different content, while clearing cleanly on identical content", async () => {
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    let textDisk = "ORIGINAL";
    let textDeleted = false;
    const origXlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "colA,colB\n1,2" }]);
    const extXlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "colA,colB\n9,9" }]);
    let xlsxDisk = origXlsx;
    let xlsxDeleted = false;
    let fakeNow = Date.now();

    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "doc.txt", path: "D:\\ws\\doc.txt", is_dir: false, extension: "text" },
      { name: "book.xlsx", path: "D:\\ws\\book.xlsx", is_dir: false, extension: "csv" },
    ]);
    const readEncSpy = vi.spyOn(desktop, "readTextFileWithEncoding").mockImplementation(async () => {
      if (textDeleted) throw new Error("ENOENT: no such file");
      return { content: textDisk, encoding: "utf-8" as const, byteSize: textDisk.length };
    });
    const writeTextSpy = vi
      .spyOn(desktop, "writeWorkspaceTextFile")
      .mockImplementation(async (_root, _p, content) => {
        textDisk = content;
        textDeleted = false;
      });
    const readBinSpy = vi.spyOn(desktop, "readBinaryFileBase64").mockImplementation(async () => {
      if (xlsxDeleted) throw new Error("ENOENT: no such file");
      return xlsxDisk;
    });
    const writeBinSpy = vi
      .spyOn(desktop, "writeWorkspaceBinaryFileBase64")
      .mockImplementation(async (_root, _p, b64) => {
        xlsxDisk = b64;
        xlsxDeleted = false;
      });

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cdoc.txt");
      render(<App />);
      const editor = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(editor)).toBe("ORIGINAL"));
      const saveBtn = screen.getByRole("button", { name: "保存" });
      expect(saveBtn).toBeDisabled();

      // 1a. Text tab: delete on disk -> click "保留内容" -> missingOnDisk=true -> Save enabled
      textDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });
      expect(saveBtn).toBeEnabled();

      // 1b. Recreate with DIFFERENT content "EXTERNAL_NEW" -> modified banner appears, Save STAYS enabled
      textDeleted = false;
      textDisk = "EXTERNAL_NEW";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(saveBtn).toBeEnabled();

      // Another focus while banner is open must NOT auto-dismiss the banner or overwrite buffer
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(getEditorValue(editor)).toBe("ORIGINAL");

      // Click "保留当前" -> Save MUST stay enabled, and subsequent focus MUST NOT overwrite "ORIGINAL"!
      fireEvent.click(screen.getByRole("button", { name: "保留当前" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });
      expect(saveBtn).toBeEnabled();
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(getEditorValue(editor)).toBe("ORIGINAL");
      expect(saveBtn).toBeEnabled();

      // Ctrl+S MUST actually write "ORIGINAL" (not return early!)
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await waitFor(() => expect(writeTextSpy).toHaveBeenCalledTimes(1));
      expect(writeTextSpy).toHaveBeenCalledWith("D:\\ws", "D:\\ws\\doc.txt", "ORIGINAL", "utf-8");
      await waitFor(() => expect(saveBtn).toBeDisabled());

      // 1c. Delete again -> "保留内容" -> recreate with IDENTICAL "ORIGINAL" -> becomes clean cleanly!
      fakeNow += 3000;
      textDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => expect(saveBtn).toBeEnabled());

      textDeleted = false;
      textDisk = "ORIGINAL";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(saveBtn).toBeDisabled());
      expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();

      // 2. Binary .xlsx tab: delete -> "保留内容" -> recreate with different .xlsx -> Save stays enabled & Ctrl+S saves ORIGINAL workbook
      fireEvent.click(screen.getByRole("button", { name: "book.xlsx" }));
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "book.xlsx" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeDisabled());

      xlsxDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeEnabled());

      xlsxDeleted = false;
      xlsxDisk = extXlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

      fireEvent.click(screen.getByRole("button", { name: "保留当前" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

      // Focus again -> must NOT overwrite with extXlsx!
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

      // Ctrl+S saves original workbook ("1,2"), NOT "9,9"
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await waitFor(() => expect(writeBinSpy).toHaveBeenCalledTimes(1));
      const savedParsed = parseXlsxBase64(writeBinSpy.mock.calls[0][2]);
      expect(savedParsed.sheets[0].csv).toContain("1,2");
      expect(savedParsed.sheets[0].csv).not.toContain("9,9");
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeDisabled());

      // Delete .xlsx again -> "保留内容" -> recreate with IDENTICAL workbook -> clean again
      fakeNow += 3000;
      xlsxDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeEnabled());

      xlsxDeleted = false;
      xlsxDisk = origXlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeDisabled());
    } finally {
      nowSpy.mockRestore();
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readEncSpy.mockRestore();
      writeTextSpy.mockRestore();
      readBinSpy.mockRestore();
      writeBinSpy.mockRestore();
    }
  }, 20_000);

  it("P1-5: clears stale modified (Path A: V1 dismissed -> V2 -> V1) and deleted (Path B: V1 dismissed -> deleted -> V1) banners for both text and .xlsx tabs", async () => {
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    let textDisk = "BASE";
    let textDeleted = false;
    const baseXlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "k,v\na,1" }]);
    const v1Xlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "k,v\na,10" }]);
    const v2Xlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "k,v\na,20" }]);
    let xlsxDisk = baseXlsx;
    let xlsxDeleted = false;

    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "p15.txt", path: "D:\\ws\\p15.txt", is_dir: false, extension: "text" },
      { name: "p15.xlsx", path: "D:\\ws\\p15.xlsx", is_dir: false, extension: "csv" },
    ]);
    const readEncSpy = vi.spyOn(desktop, "readTextFileWithEncoding").mockImplementation(async () => {
      if (textDeleted) throw new Error("ENOENT: no such file");
      return { content: textDisk, encoding: "utf-8" as const, byteSize: textDisk.length };
    });
    const readBinSpy = vi.spyOn(desktop, "readBinaryFileBase64").mockImplementation(async () => {
      if (xlsxDeleted) throw new Error("ENOENT: no such file");
      return xlsxDisk;
    });

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cp15.txt");
      render(<App />);
      const editor = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(editor)).toBe("BASE"));

      // Make text tab dirty -> disk V1 -> dismiss V1
      setEditorValue(editor, "LOCAL_EDIT");
      textDisk = "V1";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留当前" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });

      // Path A (text): disk changes to V2 (banner opens) -> reverts to dismissed V1 -> stale V2 banner clears!
      textDisk = "V2";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();

      textDisk = "V1";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });
      expect(getEditorValue(editor)).toBe("LOCAL_EDIT");
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

      // Path B (text): disk deleted (red banner opens) -> recreated as dismissed V1 -> red banner clears!
      textDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();

      textDeleted = false;
      textDisk = "V1";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });
      expect(getEditorValue(editor)).toBe("LOCAL_EDIT");
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

      // Now verify BOTH Path A and Path B on a binary .xlsx tab
      fireEvent.click(screen.getByRole("button", { name: "p15.xlsx" }));
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "p15.xlsx" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });
      // Switch to raw text view briefly to edit .xlsx content cleanly (making it dirty)
      fireEvent.click(await screen.findByRole("button", { name: "源码" }));
      const xlsxEditor = await screen.findByLabelText("文件编辑器");
      setEditorValue(xlsxEditor, "k,v\na,999");

      xlsxDisk = v1Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留当前" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });

      // Path A (.xlsx): v2Xlsx opens banner -> revert to dismissed v1Xlsx clears banner
      xlsxDisk = v2Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      xlsxDisk = v1Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
      });

      // Path B (.xlsx): deleted opens red banner -> recreated as dismissed v1Xlsx clears red banner
      xlsxDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      xlsxDeleted = false;
      xlsxDisk = v1Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
    } finally {
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readEncSpy.mockRestore();
      readBinSpy.mockRestore();
    }
  }, 20_000);

  it("P1-6, P2-10, P2-12, P2-13, P2-14: menu dismissal on shortcuts, JSON replace auto-switch, IME/find-bar/preview selection guards, CSV edit flush, and modal/lightbox z-index layering", async () => {
    render(<App />);
    const editorEl = await screen.findByLabelText("文件编辑器", {}, { timeout: 5000 });

    // --- P2-12a: IME composition guard blocks global shortcuts mid-composition ---
    fireEvent.keyDown(window, { key: "p", ctrlKey: true, isComposing: true });
    expect(screen.queryByRole("dialog", { name: "快速切换文件" })).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "f", ctrlKey: true, keyCode: 229 });
    expect(screen.queryByRole("search", { name: "文件内搜索" })).not.toBeInTheDocument();

    // --- P1-6: Context menu & tab menu dismissed on Ctrl+B and all modal/find/goto shortcuts ---
    const openTreeContextMenu = () => {
      fireEvent.contextMenu(screen.getByRole("button", { name: "README.md" }));
      expect(document.querySelector(".context-menu")).toBeInTheDocument();
    };
    const openTabContextMenu = () => {
      fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
      expect(document.querySelector(".context-menu")).toBeInTheDocument();
    };

    openTreeContextMenu();
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    // Restore sidebar
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });

    // Ctrl+P
    openTabContextMenu();
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    await screen.findByRole("dialog", { name: "快速切换文件" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "快速切换文件" })).not.toBeInTheDocument(),
    );

    // Ctrl+/
    openTabContextMenu();
    fireEvent.keyDown(window, { key: "/", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    await screen.findByRole("dialog", { name: "快捷键速查" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "快捷键速查" })).not.toBeInTheDocument(),
    );

    // Ctrl+,
    openTabContextMenu();
    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    await screen.findByRole("dialog", { name: "偏好设置" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "偏好设置" })).not.toBeInTheDocument(),
    );

    // Ctrl+Shift+F
    openTabContextMenu();
    fireEvent.keyDown(window, { key: "F", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    await screen.findByRole("dialog", { name: "全项目搜索" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "全项目搜索" })).not.toBeInTheDocument(),
    );

    // Ctrl+F
    openTabContextMenu();
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());

    // Ctrl+H
    openTabContextMenu();
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());

    // Ctrl+G
    openTabContextMenu();
    fireEvent.keyDown(window, { key: "g", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    await screen.findByRole("dialog", { name: "跳转到行" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "跳转到行" })).not.toBeInTheDocument(),
    );

    // --- P2-12b: Selecting text inside .find-bar Replace input does NOT overwrite findQuery on Ctrl+F/Ctrl+H ---
    const findRegion = screen.getByRole("search", { name: "文件内搜索" });
    const findInput = within(findRegion).getByPlaceholderText("查找…") as HTMLInputElement;
    const replaceInput = within(findRegion).getByPlaceholderText("替换为…") as HTMLInputElement;
    fireEvent.change(findInput, { target: { value: "Folio" } });
    fireEvent.change(replaceInput, { target: { value: "SHOULD_NOT_COPY" } });
    replaceInput.focus();
    replaceInput.setSelectionRange(0, replaceInput.value.length);
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(findInput.value).toBe("Folio");
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    expect(findInput.value).toBe("Folio");

    // --- P2-12c: Markdown Split mode preview multi-line DOM selection must NOT lock stale CodeMirror findSelectionRange ---
    setEditorValue(editorEl, "alpha line1\nalpha line2\nalpha line3");
    setEditorSelection(editorEl, 0, 23);
    // Blur CodeMirror (focus something outside the editor) and simulate a multi-line preview DOM selection
    (document.activeElement as HTMLElement | null)?.blur?.();
    const getSelSpy = vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "preview line1\npreview line2",
    } as unknown as Selection);
    try {
      fireEvent.keyDown(window, { key: "h", ctrlKey: true });
      const inSelBtn = within(findRegion).getByRole("button", { name: "仅选区" });
      expect(inSelBtn).toHaveAttribute("aria-pressed", "false");
    } finally {
      getSelSpy.mockRestore();
    }
    fireEvent.click(within(findRegion).getByRole("button", { name: "关闭" }));

    // --- P2-10: JSON tree/table view auto-switches to code on Ctrl+H, Replace toggle, Replace, Replace All ---
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    // 1. Ctrl+H in JSON Tree -> switches to code
    fireEvent.click(screen.getByRole("button", { name: "树形" }));
    expect(await screen.findByRole("tree", { name: "树形" }, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "h", ctrlKey: true });
    await waitFor(() => {
      expect(screen.queryByRole("tree", { name: "树形" })).not.toBeInTheDocument();
      expect(screen.getByRole("toolbar", { name: "JSON 工具" })).toBeInTheDocument();
    });
    const jsonFindRegion = screen.getByRole("search", { name: "文件内搜索" });
    fireEvent.click(within(jsonFindRegion).getByRole("button", { name: "关闭" }));

    // 2. Replace toggle button in JSON Table -> switches to code
    fireEvent.click(screen.getByRole("button", { name: "表格" }));
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: "JSON 工具" })).not.toBeInTheDocument(),
    );
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const jsonFindBar2 = await screen.findByRole("search", { name: "文件内搜索" });
    fireEvent.click(within(jsonFindBar2).getByRole("button", { name: "切换替换" }));
    await waitFor(() => {
      expect(screen.getByRole("toolbar", { name: "JSON 工具" })).toBeInTheDocument();
    });

    // 3. handleReplaceCurrent & handleReplaceAll when JSON is switched back to Tree/Table while Replace bar is open
    fireEvent.change(within(jsonFindBar2).getByPlaceholderText("查找…"), {
      target: { value: "Folio" },
    });
    fireEvent.change(within(jsonFindBar2).getByPlaceholderText("替换为…"), {
      target: { value: "Folio2" },
    });
    fireEvent.click(screen.getByRole("button", { name: "树形" }));
    expect(await screen.findByRole("tree", { name: "树形" })).toBeInTheDocument();
    fireEvent.click(within(jsonFindBar2).getByRole("button", { name: "替换" }));
    await waitFor(() =>
      expect(screen.getByRole("toolbar", { name: "JSON 工具" })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "表格" }));
    await waitFor(() =>
      expect(screen.queryByRole("toolbar", { name: "JSON 工具" })).not.toBeInTheDocument(),
    );
    fireEvent.click(within(jsonFindBar2).getByRole("button", { name: "全部替换" }));
    await waitFor(() =>
      expect(screen.getByRole("toolbar", { name: "JSON 工具" })).toBeInTheDocument(),
    );
    fireEvent.click(within(jsonFindBar2).getByRole("button", { name: "关闭" }));

    // --- P2-13: flushActiveCsvEdit fires folio:flush-csv-edit on onCsvViewMode, TabBar onSelectTab, and handleToggleCompareTab ---
    fireEvent.click(screen.getByRole("button", { name: "metrics.csv" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "metrics.csv" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    await screen.findByRole("button", { name: "首行表头" }, { timeout: 5000 });
    const flushSpy = vi.fn();
    window.addEventListener("folio:flush-csv-edit", flushSpy);
    try {
      // onCsvViewMode (table -> text)
      fireEvent.click(screen.getByRole("button", { name: "源码" }));
      expect(flushSpy).toHaveBeenCalledTimes(1);
      // onCsvViewMode (text -> table)
      fireEvent.click(screen.getByRole("button", { name: "表格" }));
      expect(flushSpy).toHaveBeenCalledTimes(2);
      // TabBar onSelectTab
      fireEvent.click(screen.getByRole("tab", { name: "settings.json" }));
      expect(flushSpy).toHaveBeenCalledTimes(3);
      // Switch back to metrics.csv and trigger handleToggleCompareTab
      fireEvent.click(screen.getByRole("tab", { name: "metrics.csv" }));
      expect(flushSpy).toHaveBeenCalledTimes(4);
      fireEvent.contextMenu(screen.getByRole("tab", { name: "metrics.csv" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "分页对比" }));
      expect(flushSpy).toHaveBeenCalledTimes(5);
      expect(await screen.findByTestId("split-compare-view")).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("button", { name: "退出对比" })[0]);
    } finally {
      window.removeEventListener("folio:flush-csv-edit", flushSpy);
    }

    // --- P2-14: Z-index layering invariant & ImageLightbox yields Escape/wheel when .modal-backdrop is open ---
    const readZ = (relPath: string, selector: string): number => {
      const css = readFileSync(path.resolve(process.cwd(), relPath), "utf8");
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`${escaped}\\s*\\{[^}]*?z-index:\\s*(\\d+)`, "m");
      const match = re.exec(css);
      if (!match) throw new Error(`Missing z-index for ${selector} in ${relPath}`);
      return Number(match[1]);
    };
    const modalZ = readZ("src/styles/overlays.css", ".modal-backdrop");
    const lightboxZ = readZ("src/styles/overlays.css", ".lightbox-backdrop");
    const dropOverlayZ = readZ("src/styles/overlays.css", ".drop-overlay");
    const contextMenuZ = readZ("src/styles/workspace.css", ".context-menu");
    const toastStackZ = readZ("src/styles/chrome.css", ".toast-stack");
    expect(modalZ).toBeGreaterThan(lightboxZ);
    expect(modalZ).toBeGreaterThan(contextMenuZ);
    expect(toastStackZ).toBeGreaterThan(modalZ);
    expect(dropOverlayZ).toBeGreaterThan(toastStackZ);

    const onCloseLightbox = vi.fn();
    const tIdentity = (key: string) => key;
    const lb = render(
      <>
        <ImageLightbox src="data:image/png;base64,iVBORw0KGgo=" alt="img" onClose={onCloseLightbox} t={tIdentity} />
        <div className="modal-backdrop" />
      </>,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCloseLightbox).not.toHaveBeenCalled();
    fireEvent.wheel(lb.container.querySelector(".lightbox-backdrop")!, { deltaY: -100 });
    expect(lb.container.querySelector(".lightbox-zoom-pill")).toHaveTextContent("100%");
    lb.unmount();
  }, 45_000);

  it("P2-9: clears csvSearchCell on FindReplaceBar close (without re-highlighting), header toggle, delimiter change/convert, compare toggle, and sandbox reset", async () => {
    // Open CSV sample sandbox directly so we can test all CSV actions + sandbox reset
    window.history.pushState({}, "", "/");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: /CSV/i }));
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "首行表头" })).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    const triggerCsvFindHit = async (query: string) => {
      fireEvent.keyDown(window, { key: "f", ctrlKey: true });
      const bar = await screen.findByRole("search", { name: "文件内搜索" });
      const input = within(bar).getByPlaceholderText("查找…");
      fireEvent.change(input, { target: { value: query } });
      await waitFor(() => {
        expect(document.querySelector(".csv-search-hit")).not.toBeNull();
      });
      return bar;
    };

    // Use a token unique to showcase.csv body cells so Project Search jumps directly to the CSV cell
    const bodyCellToken = "UI_SNOWFLAKE_NOTE";

    // 1. Closing FindReplaceBar MUST clear .csv-search-hit and NOT re-set it during focus restoration
    const bar1 = await triggerCsvFindHit(bodyCellToken);
    fireEvent.click(within(bar1).getByRole("button", { name: "关闭" }));
    await waitFor(() => {
      expect(document.querySelector(".csv-search-hit")).toBeNull();
    });

    // Re-open FindReplaceBar so Next Match deterministically re-highlights the CSV cell
    const findBar = await triggerCsvFindHit(bodyCellToken);
    const reHighlightCell = async () => {
      fireEvent.click(within(findBar).getByRole("button", { name: "下一个匹配 (Enter)" }));
      await waitFor(() => {
        expect(document.querySelector(".csv-search-hit")).not.toBeNull();
      });
    };

    // 2. onToggleHeader clears csvSearchCell
    const headerBtn = () => screen.getByText("首行表头").closest("button")!;
    fireEvent.click(headerBtn());
    await waitFor(() => expect(document.querySelector(".csv-search-hit")).toBeNull());
    fireEvent.click(headerBtn());

    // 3. onChangeDelimiter clears csvSearchCell
    await reHighlightCell();
    const delimSelect = document.querySelector(".csv-delimiter-select") as HTMLSelectElement;
    expect(delimSelect).not.toBeNull();
    fireEvent.change(delimSelect, { target: { value: ";" } });
    await waitFor(() => expect(document.querySelector(".csv-search-hit")).toBeNull());

    // 4. onConvertDelimiter clears csvSearchCell
    fireEvent.change(delimSelect, { target: { value: "," } });
    await reHighlightCell();
    fireEvent.click(screen.getByText("转换为当前分隔符").closest("button")!);
    await waitFor(() => expect(document.querySelector(".csv-search-hit")).toBeNull());

    // 5. handleResetSandbox clears csvSearchCell
    await reHighlightCell();
    fireEvent.click(screen.getByText("重置示例").closest("button")!);
    await waitFor(() => expect(document.querySelector(".csv-search-hit")).toBeNull());

    // 6. Active tab switch & handleToggleCompareTab clear csvSearchCell (never set while comparing)
    const sidebarEl = document.querySelector(".sidebar") as HTMLElement;
    const secondFileBtn = within(sidebarEl).getByText("dialogue.json").closest("button")!;
    fireEvent.click(secondFileBtn);
    const tabBarEl = document.querySelector(".tab-bar") as HTMLElement;
    await within(tabBarEl).findByRole("tab", { name: "dialogue.json" }, { timeout: 5000 });
    const csvTab = within(tabBarEl).getByText("showcase.csv").closest('[role="tab"]')!;
    fireEvent.click(csvTab);
    await reHighlightCell();

    // Enter compare mode -> clears csvSearchCell; closing FindReplaceBar while comparing must never re-set it
    fireEvent.contextMenu(csvTab);
    fireEvent.click(await screen.findByRole("menuitem", { name: "分页对比" }));
    const compareView = await screen.findByTestId("split-compare-view", {}, { timeout: 5000 });
    expect(compareView).toBeInTheDocument();
    // Clicking the other compare pane (onFocusPane) keeps csvSearchCell cleared
    const panes = compareView.querySelectorAll<HTMLElement>(".compare-pane");
    if (panes[1]) fireEvent.mouseDown(panes[1]);
    fireEvent.click(within(findBar).getByRole("button", { name: "关闭" }));
    fireEvent.click(screen.getAllByRole("button", { name: "退出对比" })[0]);
    await waitFor(() => {
      expect(screen.queryByTestId("split-compare-view")).not.toBeInTheDocument();
      expect(document.querySelector(".csv-search-hit")).toBeNull();
    });
  }, 60_000);

  it("R15 P1-4: never rebases savedContent/savedXlsxWorkbook on recreate (Path A V2->V3->V2 + Auto-Save safety, Path B V2->delete->V2, Path C V2->V1 clean restore)", async () => {
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    let textDisk = "V1";
    let textDeleted = false;
    const v1Xlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "k,v\na,1" }]);
    const v2Xlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "k,v\na,2" }]);
    const v3Xlsx = buildXlsxBase64FromWorkbookSheets([{ name: "Sheet1", csv: "k,v\na,3" }]);
    let xlsxDisk = v1Xlsx;
    let xlsxDeleted = false;

    // Enable fast Auto-Save (50ms) so any bug that clears externalChange would immediately clobber disk!
    window.localStorage.setItem(
      preferenceKeys.textTypes,
      JSON.stringify({
        markdownView: "split",
        markdownSyncScroll: true,
        autoSave: true,
        autoSaveDelayMs: 50,
      }),
    );

    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "r15.txt", path: "D:\\ws\\r15.txt", is_dir: false, extension: "text" },
      { name: "r15.xlsx", path: "D:\\ws\\r15.xlsx", is_dir: false, extension: "csv" },
    ]);
    const readEncSpy = vi.spyOn(desktop, "readTextFileWithEncoding").mockImplementation(async () => {
      if (textDeleted) throw new Error("ENOENT: no such file");
      return { content: textDisk, encoding: "utf-8" as const, byteSize: textDisk.length };
    });
    const writeTextSpy = vi
      .spyOn(desktop, "writeWorkspaceTextFile")
      .mockImplementation(async (_root, _p, nextContent) => {
        textDisk = nextContent;
        textDeleted = false;
      });
    const readBinSpy = vi.spyOn(desktop, "readBinaryFileBase64").mockImplementation(async () => {
      if (xlsxDeleted) throw new Error("ENOENT: no such file");
      return xlsxDisk;
    });
    const writeBinSpy = vi
      .spyOn(desktop, "writeWorkspaceBinaryFileBase64")
      .mockImplementation(async (_root, _p, b64) => {
        xlsxDisk = b64;
        xlsxDeleted = false;
      });

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cr15.txt");
      render(<App />);
      const editor = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(editor)).toBe("V1"));
      const saveBtn = screen.getByRole("button", { name: "保存" });
      expect(saveBtn).toBeDisabled();

      // --- Text tab: clean V1 -> delete -> "保留内容" -> recreate V2 (before Auto-Save timer elapses) ---
      textDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });

      textDeleted = false;
      textDisk = "V2";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(saveBtn).toBeEnabled();

      // Path A (text): V2 -> V3 -> V2 MUST keep modified banner open and keep Auto-Save blocked!
      textDisk = "V3";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 80));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();

      textDisk = "V2";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 120));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(writeTextSpy).not.toHaveBeenCalled();
      expect(textDisk).toBe("V2");
      expect(getEditorValue(editor)).toBe("V1");

      // Path B (text): V2 -> delete -> V2 MUST keep modified banner open and keep Auto-Save blocked!
      textDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();

      textDeleted = false;
      textDisk = "V2";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 120));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(writeTextSpy).not.toHaveBeenCalled();
      expect(textDisk).toBe("V2");

      // Path C (text): V2 -> restore original V1 MUST clear banner & restore clean state!
      textDisk = "V1";
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
        expect(saveBtn).toBeDisabled();
      });
      expect(writeTextSpy).not.toHaveBeenCalled();

      // --- Binary .xlsx tab: Paths A, B, and C ---
      fireEvent.click(screen.getByRole("button", { name: "r15.xlsx" }));
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "r15.xlsx" })).toHaveAttribute(
          "aria-selected",
          "true",
        );
      });
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeDisabled());

      xlsxDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保留内容" }));
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在磁盘上被删除或移动/)).not.toBeInTheDocument();
      });

      xlsxDeleted = false;
      xlsxDisk = v2Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();

      // Path A (.xlsx): V2 -> V3 -> V2
      xlsxDisk = v3Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 80));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();

      xlsxDisk = v2Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await new Promise((r) => setTimeout(r, 120));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(writeBinSpy).not.toHaveBeenCalled();

      // Path B (.xlsx): V2 -> delete -> V2
      xlsxDeleted = true;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在磁盘上被删除或移动/)).toBeInTheDocument();

      xlsxDeleted = false;
      xlsxDisk = v2Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(await screen.findByText(/此文件已在外部被修改/)).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 120));
      expect(screen.getByText(/此文件已在外部被修改/)).toBeInTheDocument();
      expect(writeBinSpy).not.toHaveBeenCalled();

      // Path C (.xlsx): V2 -> restore V1 clears banner & becomes clean
      xlsxDisk = v1Xlsx;
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      await waitFor(() => {
        expect(screen.queryByText(/此文件已在外部被修改/)).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
      });
      expect(writeBinSpy).not.toHaveBeenCalled();
    } finally {
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readEncSpy.mockRestore();
      writeTextSpy.mockRestore();
      readBinSpy.mockRestore();
      writeBinSpy.mockRestore();
    }
  }, 20_000);

  it("R15 P2-5: renaming an open .xlsx tab to .csv clears stale xlsxWorkbook so Save clears dirty state cleanly (and .csv -> .xlsx initializes workbook)", async () => {
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    const origXlsx = buildXlsxBase64FromWorkbookSheets([
      { name: "Sheet1", csv: "id,val\n1,alpha" },
      { name: "Sheet2", csv: "id,val\n2,beta" },
    ]);
    let currentFiles: FileNode[] = [
      { name: "sheet.xlsx", path: "D:\\ws\\sheet.xlsx", is_dir: false, extension: "csv" },
    ];
    let textContent = "id,val\n1,alpha";

    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockResolvedValue(() => {});
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockImplementation(async () => currentFiles);
    const readBinSpy = vi.spyOn(desktop, "readBinaryFileBase64").mockResolvedValue(origXlsx);
    const renameSpy = vi
      .spyOn(desktop, "renameWorkspaceEntry")
      .mockImplementation(async (_root, _oldPath, nextName) => {
        const nextPath = `D:\\ws\\${nextName}`;
        currentFiles = [{ name: nextName, path: nextPath, is_dir: false, extension: "csv" }];
        return nextPath;
      });
    const writeTextSpy = vi
      .spyOn(desktop, "writeWorkspaceTextFile")
      .mockImplementation(async (_root, _p, next) => {
        textContent = next;
      });
    const writeBinSpy = vi
      .spyOn(desktop, "writeWorkspaceBinaryFileBase64")
      .mockResolvedValue(undefined);

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Csheet.xlsx");
      render(<App />);
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "sheet.xlsx" })).toBeInTheDocument();
      });
      // Sheet2 tab button should be present while it is an .xlsx workbook
      await screen.findByRole("tab", { name: "Sheet2" }, { timeout: 5000 });

      // Rename sheet.xlsx -> sheet.csv via sidebar context menu
      fireEvent.contextMenu(screen.getByRole("button", { name: "sheet.xlsx" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "重命名" }));
      const renameDialog = await screen.findByRole("dialog");
      const nameInput = within(renameDialog).getByLabelText("名称");
      fireEvent.change(nameInput, { target: { value: "sheet.csv" } });
      fireEvent.click(within(renameDialog).getByRole("button", { name: "重命名" }));

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "sheet.csv" })).toBeInTheDocument();
      });
      expect(screen.queryByRole("tab", { name: "Sheet2" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();

      // Switch to raw source view, edit, and save -> MUST write text and clear dirty state!
      fireEvent.click(screen.getByRole("button", { name: "源码" }));
      const editor = await screen.findByLabelText("文件编辑器");
      setEditorValue(editor, "id,val\n1,updated");
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();

      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await waitFor(() => expect(writeTextSpy).toHaveBeenCalledTimes(1));
      expect(writeBinSpy).not.toHaveBeenCalled();
      expect(textContent.replace(/\r\n/g, "\n")).toBe("id,val\n1,updated");
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeDisabled());

      // Now rename sheet.csv -> book2.xlsx -> edit & save writes binary .xlsx and clears dirty state!
      fireEvent.contextMenu(screen.getByRole("button", { name: "sheet.csv" }));
      fireEvent.click(await screen.findByRole("menuitem", { name: "重命名" }));
      const renameDialog2 = await screen.findByRole("dialog");
      const nameInput2 = within(renameDialog2).getByLabelText("名称");
      fireEvent.change(nameInput2, { target: { value: "book2.xlsx" } });
      fireEvent.click(within(renameDialog2).getByRole("button", { name: "重命名" }));

      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "book2.xlsx" })).toBeInTheDocument();
      });
      expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
      setEditorValue(await screen.findByLabelText("文件编辑器"), "id,val\n1,xlsx_saved");
      expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
      fireEvent.keyDown(window, { key: "s", ctrlKey: true });
      await waitFor(() => expect(writeBinSpy).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toBeDisabled());
    } finally {
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readBinSpy.mockRestore();
      renameSpy.mockRestore();
      writeTextSpy.mockRestore();
      writeBinSpy.mockRestore();
    }
  }, 20_000);

  it("R15 P2-6, P2-9, P2-10: non-MD compare reports 0 matches, openProjectSearchModal clears csvSearchCell, context menu Escape doesn't close FindReplaceBar, and tab shortcuts dismiss menus", async () => {
    render(<App />);
    await screen.findByLabelText("文件编辑器", {}, { timeout: 5000 });

    // Open data/settings.json and data/metrics.csv alongside README.md
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    fireEvent.click(screen.getByRole("button", { name: "metrics.csv" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "metrics.csv" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
    await screen.findByRole("button", { name: "首行表头" }, { timeout: 5000 });

    // --- P2-9: openProjectSearchModal (Sidebar search button) clears .csv-search-hit ---
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const csvFindBar = await screen.findByRole("search", { name: "文件内搜索" });
    fireEvent.change(within(csvFindBar).getByPlaceholderText("查找…"), {
      target: { value: "已完成" },
    });
    await waitFor(() => expect(document.querySelector(".csv-search-hit")).not.toBeNull());
    // Click Sidebar search button (invokes openProjectSearchModal)
    fireEvent.click(screen.getByRole("button", { name: "搜索" }));
    await screen.findByRole("dialog", { name: "全项目搜索" }, { timeout: 5000 });
    await waitFor(() => expect(document.querySelector(".csv-search-hit")).toBeNull());
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "全项目搜索" })).not.toBeInTheDocument(),
    );

    // --- P2-6: Non-Markdown SplitCompareView (split & diff modes) shows 0 matches & disabled Prev/Next ---
    fireEvent.click(screen.getByRole("tab", { name: "settings.json" }));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "settings.json" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "分页对比" }));
    const compareStage = await screen.findByTestId("split-compare-view", {}, { timeout: 5000 });
    expect(compareStage).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    const cmpFindBar = await screen.findByRole("search", { name: "文件内搜索" });
    fireEvent.change(within(cmpFindBar).getByPlaceholderText("查找…"), {
      target: { value: "true" },
    });
    expect(within(cmpFindBar).getByText("无结果")).toBeInTheDocument();
    expect(within(cmpFindBar).getByRole("button", { name: "上一个匹配 (Shift+Enter)" })).toBeDisabled();
    expect(within(cmpFindBar).getByRole("button", { name: "下一个匹配 (Enter)" })).toBeDisabled();

    // Switch to 文本 Diff -> still 0 matches & disabled Prev/Next
    fireEvent.click(within(compareStage).getByRole("button", { name: "文本 Diff" }));
    expect(within(cmpFindBar).getByText("无结果")).toBeInTheDocument();
    expect(within(cmpFindBar).getByRole("button", { name: "下一个匹配 (Enter)" })).toBeDisabled();

    // Exit compare -> immediately shows real matches & enables Next
    fireEvent.click(screen.getAllByRole("button", { name: "退出对比" })[0]);
    await waitFor(() => {
      expect(within(cmpFindBar).queryByText("无结果")).not.toBeInTheDocument();
      expect(within(cmpFindBar).getByRole("button", { name: "下一个匹配 (Enter)" })).toBeEnabled();
    });

    // Verify Markdown compare split-preview STILL finds and highlights matches
    fireEvent.click(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.click(screen.getByRole("button", { name: "阅读" }));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "分页对比" }));
    await screen.findByTestId("split-compare-view", {}, { timeout: 5000 });
    fireEvent.change(within(cmpFindBar).getByPlaceholderText("查找…"), {
      target: { value: "Folio" },
    });
    await waitFor(() => {
      expect(within(cmpFindBar).getByText(/\d+\s*\/\s*\d+/)).toBeInTheDocument();
      expect(within(cmpFindBar).getByRole("button", { name: "下一个匹配 (Enter)" })).toBeEnabled();
    });
    fireEvent.click(screen.getAllByRole("button", { name: "退出对比" })[0]);
    await waitFor(() =>
      expect(screen.queryByTestId("split-compare-view")).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("tab", { name: "settings.json" }));

    // --- P2-10a: Single Escape closes ONLY ContextMenu / TabContextMenu, never FindReplaceBar ---
    const findInput = within(cmpFindBar).getByPlaceholderText("查找…") as HTMLInputElement;
    findInput.focus();

    // 1. Sidebar ContextMenu + Escape dispatched from findInput -> closes ONLY ContextMenu
    fireEvent.contextMenu(screen.getByRole("button", { name: "README.md" }));
    expect(document.querySelector(".context-menu")).toBeInTheDocument();
    fireEvent.keyDown(findInput, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
    expect(screen.getByRole("search", { name: "文件内搜索" })).toBeInTheDocument();

    // 2. TabContextMenu + Escape dispatched from replaceInput -> closes ONLY TabContextMenu
    fireEvent.click(within(cmpFindBar).getByRole("button", { name: "切换替换" }));
    const replaceInput = within(cmpFindBar).getByPlaceholderText("替换为…") as HTMLInputElement;
    replaceInput.focus();
    fireEvent.contextMenu(screen.getByRole("tab", { name: "settings.json" }));
    expect(document.querySelector(".tab-context-menu")).toBeInTheDocument();
    fireEvent.keyDown(replaceInput, { key: "Escape" });
    await waitFor(() => expect(document.querySelector(".tab-context-menu")).toBeNull());
    expect(screen.getByRole("search", { name: "文件内搜索" })).toBeInTheDocument();

    // 3. Second Escape (no menu open) now closes FindReplaceBar!
    fireEvent.keyDown(replaceInput, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByRole("search", { name: "文件内搜索" })).not.toBeInTheDocument(),
    );

    // --- P2-10b: Tab shortcuts (Ctrl+1, Ctrl+Tab, Ctrl+Shift+Tab, Ctrl+W, Ctrl+Shift+T) dismiss open menus ---
    fireEvent.contextMenu(screen.getByRole("tab", { name: "settings.json" }));
    expect(document.querySelector(".tab-context-menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".tab-context-menu")).toBeNull());

    fireEvent.contextMenu(screen.getByRole("button", { name: "README.md" }));
    expect(document.querySelector(".context-menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Tab", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());

    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    expect(document.querySelector(".tab-context-menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Tab", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(document.querySelector(".tab-context-menu")).toBeNull());

    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    expect(document.querySelector(".tab-context-menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    await waitFor(() => expect(document.querySelector(".tab-context-menu")).toBeNull());

    fireEvent.contextMenu(screen.getByRole("button", { name: "README.md" }));
    expect(document.querySelector(".context-menu")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "T", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(document.querySelector(".context-menu")).toBeNull());
  }, 45_000);

  it("R15 P1-5, P2-7, P2-8, P2-11: mermaid lightbox z-index, Zen Mode find-bar offset, anchored responsive filter-popover, and localized CHANGELOG headings with 100% i18n parity", async () => {
    const readCss = (relPath: string) =>
      readFileSync(path.resolve(process.cwd(), relPath), "utf8");
    const readRule = (css: string, selector: string): string => {
      const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css);
      if (!match) throw new Error(`Missing CSS rule for ${selector}`);
      return match[1];
    };

    // --- P1-5: .mermaid-lightbox-backdrop z-index strictly below modal/toast/drop ---
    const mdCss = readCss("src/styles/editor-markdown.css");
    const overlaysCss = readCss("src/styles/overlays.css");
    const chromeCss = readCss("src/styles/chrome.css");
    const wsCss = readCss("src/styles/workspace.css");

    const zOf = (body: string) => Number(/z-index:\s*(\d+)/.exec(body)?.[1]);
    const mermaidZ = zOf(readRule(mdCss, ".mermaid-lightbox-backdrop"));
    const lightboxZ = zOf(readRule(overlaysCss, ".lightbox-backdrop"));
    const modalZ = zOf(readRule(overlaysCss, ".modal-backdrop"));
    const toastZ = zOf(readRule(chromeCss, ".toast-stack"));
    const dropZ = zOf(readRule(overlaysCss, ".drop-overlay"));
    expect(mermaidZ).toBe(lightboxZ);
    expect(mermaidZ).toBeLessThan(modalZ);
    expect(mermaidZ).toBeLessThan(toastZ);
    expect(mermaidZ).toBeLessThan(dropZ);

    // --- P2-7: Zen Mode .zen-exit-pill docks at bottom-right so it never overlaps top toolbars or .find-bar ---
    const zenPillRule = readRule(wsCss, ".zen-exit-pill");
    expect(zenPillRule).toMatch(/bottom:\s*\d+px/);
    expect(zenPillRule).not.toMatch(/top:\s*\d+px/);
    const zenFindRule = readRule(wsCss, ".app-shell.is-zen-mode .find-bar");
    expect(zenFindRule).toMatch(/top:\s*\d+px/);

    // --- P2-8: .filter-popover anchored inside .sidebar-section-bar with responsive width ---
    const sectionBarRule = readRule(wsCss, ".sidebar-section-bar");
    const filterPopoverRule = readRule(wsCss, ".filter-popover");
    expect(sectionBarRule).toMatch(/position:\s*relative/);
    expect(filterPopoverRule).toMatch(/top:\s*calc\(100%\s*\+\s*4px\)/);
    expect(filterPopoverRule).toMatch(/width:\s*min\(\d+px,\s*calc\(100%\s*-\s*16px\)\)/);

    // Verify in live DOM that opening filter popover with Favorites present anchors inside .sidebar-section-bar
    render(<App />);
    await screen.findByLabelText("文件编辑器", {}, { timeout: 5000 });
    fireEvent.contextMenu(screen.getByRole("button", { name: "README.md" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "收藏文档" }));
    await waitFor(() => {
      expect(document.querySelector(".sidebar-favorites")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "筛选文件类型" }));
    const sectionBar = document.querySelector(".sidebar-section-bar") as HTMLElement;
    expect(sectionBar.querySelector(".filter-popover")).toBeInTheDocument();

    // --- P2-11: Every ### section heading in CHANGELOG.md is translated in en-US, ja-JP, ko-KR with 100% key parity ---
    const changelogMd = readFileSync(path.resolve(process.cwd(), "CHANGELOG.md"), "utf8");
    const parsedReleases = parseChangelogDocument(changelogMd);
    const uniqueHeadings = Array.from(
      new Set(parsedReleases.flatMap((entry) => entry.sections.map((s) => s.title))),
    );
    expect(uniqueHeadings).toEqual(
      expect.arrayContaining([
        "新增功能",
        "体验与视觉优化",
        "Bug 修复",
        "性能与体验优化",
        "Bug 修复与优化",
      ]),
    );

    const enKeys = Object.keys(LOCALE_DICTIONARIES["en-US"]).sort();
    const jaKeys = Object.keys(LOCALE_DICTIONARIES["ja-JP"]).sort();
    const koKeys = Object.keys(LOCALE_DICTIONARIES["ko-KR"]).sort();
    expect(jaKeys).toEqual(enKeys);
    expect(koKeys).toEqual(enKeys);

    for (const locale of ["en-US", "ja-JP", "ko-KR"] as const) {
      for (const heading of uniqueHeadings) {
        expect(LOCALE_DICTIONARIES[locale][heading]).toBeTruthy();
        expect(translate(locale, heading)).not.toBe(heading);
      }
    }

    const sampleNotice = {
      version: "0.13.8",
      date: "2026-12-14",
      rawBody: "",
      isPostUpdate: false,
      sections: uniqueHeadings.map((title) => ({
        title,
        kind: "fixes" as const,
        items: [{ text: "Sample item" }],
      })),
    };
    const { unmount } = render(
      <WhatsNewModal
        notice={sampleNotice}
        onClose={() => {}}
        t={(key, values) => translate("en-US", key, values)}
      />,
    );
    expect(screen.getByText("New Features")).toBeInTheDocument();
    expect(screen.getByText("Experience & Visual Polish")).toBeInTheDocument();
    expect(screen.getByText("Bug Fixes")).toBeInTheDocument();
    expect(screen.getByText("Performance & Polish")).toBeInTheDocument();
    expect(screen.getByText("Bug Fixes & Improvements")).toBeInTheDocument();
    unmount();
  }, 20_000);

  it("R16 P2-3: workspace shortcuts and context menus dismiss component popovers, and capture-phase Escape guards IME composition", async () => {
    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      },
      { timeout: 5000 },
    );

    // Open a second tab so Ctrl+Tab switches tabs
    fireEvent.click(screen.getByRole("button", { name: "data" }));
    fireEvent.click(screen.getByRole("button", { name: "settings.json" }));
    await waitFor(() => {
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    // 1. Opening .doc-menu-popover and pressing Ctrl+F closes .doc-menu-popover while opening FindReplaceBar
    fireEvent.click(screen.getByRole("button", { name: "文档菜单" }));
    expect(document.querySelector(".doc-menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelector(".doc-menu-popover")).toBeNull();
      expect(screen.getByRole("search", { name: "文件内搜索" })).toBeInTheDocument();
    });
    // Close FindReplaceBar
    fireEvent.keyDown(screen.getByPlaceholderText("查找…"), { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("search", { name: "文件内搜索" })).not.toBeInTheDocument();
    });

    // Opening a tab context menu while .doc-menu-popover is open also dismisses .doc-menu-popover
    fireEvent.click(screen.getByRole("button", { name: "文档菜单" }));
    expect(document.querySelector(".doc-menu-popover")).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    await waitFor(() => {
      expect(document.querySelector(".doc-menu-popover")).toBeNull();
      expect(document.querySelector(".tab-context-menu")).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(document.querySelector(".tab-context-menu")).toBeNull();
    });

    // 2. Opening .filter-popover and pressing Ctrl+P dismisses .filter-popover and opens Quick Open
    fireEvent.click(screen.getByRole("button", { name: "筛选文件类型" }));
    expect(document.querySelector(".filter-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelector(".filter-popover")).toBeNull();
    });
    await screen.findByRole("dialog", { name: "快速切换文件" }, { timeout: 5000 });
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "快速切换文件" })).not.toBeInTheDocument();
    });

    // Opening .filter-popover and pressing Ctrl+Tab dismisses .filter-popover and switches tab
    fireEvent.click(screen.getByRole("button", { name: "筛选文件类型" }));
    expect(document.querySelector(".filter-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Tab", ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelector(".filter-popover")).toBeNull();
      expect(screen.getByRole("tab", { name: "README.md" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    // Opening .zoom-popover and pressing Ctrl+Tab / Ctrl+B dismisses .zoom-popover cleanly
    const zoomBtn = document.querySelector(".statusbar-button.is-zoom[aria-haspopup='dialog']") as HTMLButtonElement;
    expect(zoomBtn).toBeInTheDocument();

    fireEvent.click(zoomBtn);
    expect(document.querySelector(".zoom-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Tab", ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelector(".zoom-popover")).toBeNull();
      expect(screen.getByRole("tab", { name: "settings.json" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });

    fireEvent.click(zoomBtn);
    expect(document.querySelector(".zoom-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelector(".zoom-popover")).toBeNull();
    });
    // Restore sidebar for filter-popover IME test below
    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "筛选文件类型" })).toBeVisible();
    });

    // Opening .encoding-popover and pressing Ctrl+F dismisses it cleanly
    fireEvent.click(screen.getByRole("button", { name: "文件编码" }));
    expect(document.querySelector(".encoding-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    await waitFor(() => {
      expect(document.querySelector(".encoding-popover")).toBeNull();
      expect(screen.getByRole("search", { name: "文件内搜索" })).toBeInTheDocument();
    });
    fireEvent.keyDown(screen.getByPlaceholderText("查找…"), { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("search", { name: "文件内搜索" })).not.toBeInTheDocument();
    });

    // 3. Capture-phase Escape with IME composition (isComposing: true or keyCode: 229) must NOT close popovers
    // 3a. .doc-menu-popover
    fireEvent.click(screen.getByRole("button", { name: "文档菜单" }));
    expect(document.querySelector(".doc-menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(document.querySelector(".doc-menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(document.querySelector(".doc-menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(document.querySelector(".doc-menu-popover")).toBeNull();
    });

    // 3b. .filter-popover
    fireEvent.click(screen.getByRole("button", { name: "筛选文件类型" }));
    expect(document.querySelector(".filter-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(document.querySelector(".filter-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(document.querySelector(".filter-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(document.querySelector(".filter-popover")).toBeNull();
    });

    // 3c. .menu-popover
    fireEvent.click(screen.getByRole("button", { name: "主菜单" }));
    expect(document.querySelector(".menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(document.querySelector(".menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(document.querySelector(".menu-popover")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(document.querySelector(".menu-popover")).toBeNull();
    });
  }, 20_000);

  it("R16 P2-4: @media print CSS resets .canvas-frame and hides live chrome/overlay classes without dead selectors", () => {
    const baseCss = readFileSync(path.resolve(process.cwd(), "src/styles/base.css"), "utf8");
    const printIdx = baseCss.indexOf("@media print");
    expect(printIdx).toBeGreaterThan(-1);

    const openBraceIdx = baseCss.indexOf("{", printIdx);
    let depth = 0;
    let endIdx = -1;
    for (let i = openBraceIdx; i < baseCss.length; i += 1) {
      if (baseCss[i] === "{") depth += 1;
      else if (baseCss[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
    expect(endIdx).toBeGreaterThan(openBraceIdx);
    const printBlock = baseCss.slice(openBraceIdx + 1, endIdx);

    // Must NOT contain dead selectors
    expect(printBlock).not.toMatch(/\.workspace-main\b/);
    expect(printBlock).not.toMatch(/\.mermaid-toolbar\b/);

    // Layout reset rule must target .canvas-frame with required print resets
    const layoutResetMatch = /([^{}@]+)\{([^{}]*overflow:\s*visible\s*!important[^{}]*)\}/.exec(
      printBlock,
    );
    expect(layoutResetMatch).not.toBeNull();
    const layoutSelectors = layoutResetMatch![1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const layoutDecls = layoutResetMatch![2];
    expect(layoutSelectors).toContain(".canvas-frame");
    expect(layoutDecls).toMatch(/display:\s*block\s*!important/);
    expect(layoutDecls).toMatch(/padding:\s*0\s*!important/);
    expect(layoutDecls).toMatch(/min-height:\s*0\s*!important/);
    expect(layoutDecls).toMatch(/height:\s*auto\s*!important/);
    expect(layoutDecls).toMatch(/overflow:\s*visible\s*!important/);

    // Hide rule must target live chrome, banners, popovers, lightbox & mermaid toggle without duplicates
    const hideMatch = /([^{}@]+)\{\s*display:\s*none\s*!important;\s*\}/.exec(printBlock);
    expect(hideMatch).not.toBeNull();
    const hiddenSelectors = hideMatch![1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    expect(new Set(hiddenSelectors).size).toBe(hiddenSelectors.length);
    for (const required of [
      ".md-mermaid-toggle",
      ".large-file-banner",
      ".zen-exit-pill",
      ".mermaid-lightbox-backdrop",
      ".lightbox-backdrop",
      ".toast-stack",
      ".drop-overlay",
      ".context-menu",
      ".find-bar",
    ]) {
      expect(hiddenSelectors).toContain(required);
    }
  });

  it("R17 P1-3: @media print resets [data-theme='dark'] custom properties and callout tokens to crisp light paper", () => {
    const baseCss = readFileSync(path.resolve(process.cwd(), "src/styles/base.css"), "utf8");
    const tokensCss = readFileSync(path.resolve(process.cwd(), "src/styles/tokens.css"), "utf8");

    const extractBlock = (css: string, needle: string): string => {
      const start = css.indexOf(needle);
      expect(start).toBeGreaterThan(-1);
      const open = css.indexOf("{", start);
      let depth = 0;
      for (let i = open; i < css.length; i += 1) {
        if (css[i] === "{") depth += 1;
        else if (css[i] === "}") {
          depth -= 1;
          if (depth === 0) return css.slice(open + 1, i);
        }
      }
      throw new Error(`Unclosed block for ${needle}`);
    };

    const printBlock = extractBlock(baseCss, "@media print");
    const darkTokensBlock = extractBlock(tokensCss, '[data-theme="dark"]');

    // Extract the light-paper token reset rule inside @media print
    const tokenResetMatch = /([^{}@]+)\{([^{}]*color-scheme:\s*light\s*!important[^{}]*)\}/.exec(
      printBlock,
    );
    expect(tokenResetMatch).not.toBeNull();
    const tokenSelectors = tokenResetMatch![1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const tokenDecls = tokenResetMatch![2];

    for (const requiredSel of [
      ":root",
      '[data-theme="dark"]',
      ".app-shell",
      '.app-shell[data-theme="dark"]',
    ]) {
      expect(tokenSelectors).toContain(requiredSel);
    }

    // Core dark-theme variables must be overridden with dark ink on light paper
    expect(tokenDecls).toMatch(/color-scheme:\s*light\s*!important/);
    expect(tokenDecls).toMatch(/--text-primary:\s*#14171f\b/i);
    expect(tokenDecls).not.toMatch(/--text-primary:\s*#eef0f4\b/i);
    expect(tokenDecls).toMatch(/--text-secondary:\s*#/);
    expect(tokenDecls).toMatch(/--bg-canvas:\s*#ffffff\b/i);
    expect(tokenDecls).toMatch(/--bg-surface:\s*#/);
    expect(tokenDecls).toMatch(/--bg-code:\s*#/);
    expect(tokenDecls).toMatch(/--border-subtle:\s*/);

    // Every content-affecting variable defined under [data-theme="dark"] in tokens.css
    // (excluding scrollbar & welcome mesh) must be reset inside @media print
    const darkVarMatches = [...darkTokensBlock.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
    const ignoredPrintVars = new Set([
      "--bg-welcome-mesh",
      "--scrollbar-thumb",
      "--scrollbar-thumb-hover",
    ]);
    for (const varName of darkVarMatches) {
      if (ignoredPrintVars.has(varName)) continue;
      expect(tokenDecls, `Expected @media print to reset ${varName}`).toContain(`${varName}:`);
    }

    // Dark-mode GitHub callout alerts (defined later in editor-markdown.css) must also be reset
    for (const kind of ["note", "tip", "important", "warning", "caution"]) {
      expect(printBlock).toContain(`[data-theme="dark"] .markdown-article .md-alert.is-${kind}`);
    }
    expect(printBlock).toMatch(/print-color-adjust:\s*exact/);
  });

  it("R17 P1-4: MarkdownHealthModal audits standalone files outside workspaceRoot against docDir instead of active workspaceTree", async () => {
    const t = (key: string, params?: Record<string, string | number>) => translate("zh-CN", key, params);
    const wsATree: FileNode[] = [
      {
        name: "other.md",
        path: "D:\\wsA\\other.md",
        is_dir: false,
        extension: "md",
      },
    ];
    const wsBTree: FileNode[] = [
      {
        name: "guide.md",
        path: "D:\\wsB\\guide.md",
        is_dir: false,
        extension: "md",
      },
      {
        name: "sibling.md",
        path: "D:\\wsB\\sibling.md",
        is_dir: false,
        extension: "md",
      },
    ];

    const listAssetsSpy = vi
      .spyOn(desktop, "listWorkspaceAssets")
      .mockImplementation(async (rootArg, dirArg) => {
        expect(rootArg).toBe("D:\\wsB");
        if (dirArg.toLowerCase().endsWith("\\assets")) {
          return ["D:\\wsB\\assets\\hero.png", "D:\\wsB\\assets\\chart.png"];
        }
        return ["D:\\wsB\\assets\\hero.png", "D:\\wsB\\assets\\chart.png"];
      });
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue(wsBTree);
    const readSpy = vi.spyOn(desktop, "readTextFile").mockImplementation(async (filePath) => {
      if (filePath === "D:\\wsB\\sibling.md") {
        return "# Sibling\n\n![Chart](./assets/chart.png)\n";
      }
      throw new Error(`Unexpected readTextFile(${filePath})`);
    });

    const { unmount } = render(
      <MarkdownHealthModal
        docContent="# Guide\n\nSee [Sibling](./sibling.md) and ![Hero](./assets/hero.png)\n"
        docPath="D:\\wsB\\guide.md"
        docName="guide.md"
        workspaceRoot="D:\\wsA"
        workspaceTree={wsATree}
        openTabs={[]}
        onClose={vi.fn()}
        t={t}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText("状态良好：未发现失效链接、缺失图片或冗余 ./assets/ 资源。"),
      ).toBeInTheDocument();
    });

    expect(scanSpy).toHaveBeenCalledWith("D:\\wsB", ["md", "json", "csv", "text"]);
    expect(readSpy).toHaveBeenCalledWith("D:\\wsB\\sibling.md");
    expect(readSpy).not.toHaveBeenCalledWith("D:\\wsA\\other.md");
    expect(listAssetsSpy).toHaveBeenCalled();
    expect(screen.getByText("失效链接 0")).toBeInTheDocument();
    expect(screen.getByText("缺失图片 0")).toBeInTheDocument();
    expect(screen.getByText("冗余孤儿图片 0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "移至回收站" })).not.toBeInTheDocument();

    unmount();

    // Fallback: when scanWorkspace(docDir) fails, never fall back to wsA's tree and never flag unverified orphans
    scanSpy.mockRejectedValueOnce(new Error("Directory unreadable"));
    readSpy.mockClear();

    render(
      <MarkdownHealthModal
        docContent="# Guide\n\nSee [Other](./other.md) and ![Hero](./assets/hero.png)\n"
        docPath="D:\\wsB\\guide.md"
        docName="guide.md"
        workspaceRoot="D:\\wsA"
        workspaceTree={wsATree}
        openTabs={[]}
        onClose={vi.fn()}
        t={t}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("失效链接 1")).toBeInTheDocument();
    });
    expect(readSpy).not.toHaveBeenCalledWith("D:\\wsA\\other.md");
    expect(screen.getByText("缺失图片 0")).toBeInTheDocument();
    expect(screen.getByText("冗余孤儿图片 0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "移至回收站" })).not.toBeInTheDocument();
  });

  it("R17 P2-7: LocalHistoryModal delegates Escape to Modal with IME and topmost-modal stack guards", async () => {
    const t = (key: string, params?: Record<string, string | number>) => translate("zh-CN", key, params);
    const onClose = vi.fn();

    render(
      <LocalHistoryModal
        filePath="D:\\ws\\notes.md"
        fileName="notes.md"
        currentContent="# Hello"
        onRestore={vi.fn()}
        onClose={onClose}
        t={t}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "本地修改历史" })).toBeInTheDocument();
    });

    // IME composition Escape must NOT close LocalHistoryModal
    fireEvent.keyDown(window, { key: "Escape", isComposing: true });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "Escape", keyCode: 229 });
    expect(onClose).not.toHaveBeenCalled();

    // When another modal-backdrop sits on top of LocalHistoryModal, Escape must NOT close the underlying modal
    const topBackdrop = document.createElement("div");
    topBackdrop.className = "modal-backdrop";
    document.body.appendChild(topBackdrop);
    try {
      fireEvent.keyDown(window, { key: "Escape" });
      expect(onClose).not.toHaveBeenCalled();
    } finally {
      topBackdrop.remove();
    }

    // Plain Escape when LocalHistoryModal is topmost DOES close it via Modal
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("R17 P2-8: StatusBar omits misleading 'JSON 格式有效' badge for invalid JSON larger than 2 MB", () => {
    const t = (key: string, params?: Record<string, string | number>) => translate("zh-CN", key, params);
    const hugeInvalidJson = `{"broken": ${"x".repeat(2 * 1024 * 1024 + 64)}`;

    const { rerender } = render(
      <StatusBar
        fileKind="json"
        filePath="D:\\ws\\huge.json"
        content={hugeInvalidJson}
        isDirty={false}
        saveState="idle"
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );

    expect(screen.queryByText("JSON 格式有效")).not.toBeInTheDocument();
    expect(screen.queryByText("JSON 语法有误")).not.toBeInTheDocument();

    // Normal-sized valid and invalid JSON still report accurate status
    rerender(
      <StatusBar
        fileKind="json"
        filePath="D:\\ws\\small.json"
        content='{"ok": true}'
        isDirty={false}
        saveState="idle"
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    expect(screen.getByText("JSON 格式有效")).toBeInTheDocument();

    rerender(
      <StatusBar
        fileKind="json"
        filePath="D:\\ws\\small.json"
        content='{"broken": }'
        isDirty={false}
        saveState="idle"
        showQuickControls={false}
        themePreference="light"
        locale="zh-CN"
        onCycleTheme={vi.fn()}
        onToggleLocale={vi.fn()}
        t={t}
      />,
    );
    expect(screen.getByText("JSON 语法有误")).toBeInTheDocument();
  });

  it("R17 P2-9: Workspace delete ConfirmDialog enforces busy re-entrancy lock on double-click", async () => {
    let resolveDelete!: () => void;
    const deleteSpy = vi.spyOn(desktop, "deleteWorkspaceEntry").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );

    render(<App />);

    await waitFor(
      () => {
        expect(screen.getByLabelText("文件编辑器")).toBeInTheDocument();
      },
      { timeout: 4000 },
    );

    // Open context menu on README.md in the file tree and click 删除
    const readmeNode = screen.getByRole("button", { name: "README.md" });
    fireEvent.contextMenu(readmeNode);
    const contextMenu = document.querySelector(".context-menu") as HTMLElement;
    expect(contextMenu).toBeInTheDocument();
    fireEvent.click(within(contextMenu).getByRole("menuitem", { name: "删除" }));

    const confirmDialog = await screen.findByRole("alertdialog");
    expect(within(confirmDialog).getByText(/确定将文件「README\.md」移至系统回收站吗/)).toBeInTheDocument();

    const confirmBtn = within(confirmDialog).getByRole("button", { name: "删除" });
    const cancelBtn = within(confirmDialog).getByRole("button", { name: "取消" });

    // Rapid double-click while deleteWorkspaceEntry IPC is still in flight
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(deleteSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(confirmBtn).toBeDisabled();
      expect(cancelBtn).toBeDisabled();
    });

    // Escape and Cancel must not dismiss the dialog while delete is in flight
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();

    // Complete IPC and verify clean completion with zero ErrorDialog
    await act(async () => {
      resolveDelete();
    });

    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(deleteSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/文件操作失败/)).not.toBeInTheDocument();
  }, 15_000);

  it("R18 P1: Auto-Save never overwrites disk or resurrects externally deleted file after dismissing ExternalChangeBanner, and CSV Ctrl+H switches to text view", async () => {
    const mockWin = {
      isMaximized: vi.fn().mockResolvedValue(false),
      isAlwaysOnTop: vi.fn().mockResolvedValue(false),
      onResized: vi.fn().mockResolvedValue(() => {}),
      onCloseRequested: vi.fn().mockResolvedValue(() => {}),
      onDragDropEvent: vi.fn().mockResolvedValue(() => {}),
      setTitle: vi.fn().mockResolvedValue(undefined),
      destroy: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    let textDeleted = false;
    let watcherHandler: ((ev: { root: string; paths: string[] }) => void) | undefined;

    window.localStorage.setItem(
      preferenceKeys.textTypes,
      JSON.stringify({
        markdownView: "split",
        markdownSyncScroll: true,
        autoSave: true,
        autoSaveDelayMs: 60,
      }),
    );

    const runtimeSpy = vi.spyOn(desktop, "isDesktopRuntime").mockReturnValue(true);
    const nativeSpy = vi.spyOn(desktop, "hasNativeTauriInvoke").mockReturnValue(true);
    const winSpy = vi.spyOn(desktop, "currentDesktopWindow").mockReturnValue(mockWin as never);
    const startupSpy = vi.spyOn(desktop, "getStartupFile").mockResolvedValue(null);
    const filterSpy = vi.spyOn(desktop, "filterExistingDirectories").mockResolvedValue([]);
    const watchSpy = vi.spyOn(desktop, "watchWorkspace").mockResolvedValue(undefined);
    const unwatchSpy = vi.spyOn(desktop, "unwatchWorkspace").mockResolvedValue(undefined);
    const listenSpy = vi.spyOn(desktop, "onWorkspaceChanged").mockImplementation(async (cb) => {
      watcherHandler = cb;
      return () => {};
    });
    const scanSpy = vi.spyOn(desktop, "scanWorkspace").mockResolvedValue([
      { name: "r18.txt", path: "D:\\ws\\r18.txt", is_dir: false, extension: "text" },
      { name: "r18.csv", path: "D:\\ws\\r18.csv", is_dir: false, extension: "csv" },
    ]);
    const readEncSpy = vi.spyOn(desktop, "readTextFileWithEncoding").mockImplementation(async (p) => {
      if (p.endsWith("r18.csv")) {
        return { content: "id,name\n1,Alice\n2,Bob", encoding: "utf-8" as const, byteSize: 21 };
      }
      if (textDeleted) throw new Error("ENOENT: no such file");
      return { content: "V1", encoding: "utf-8" as const, byteSize: 2 };
    });
    const writeTextSpy = vi.spyOn(desktop, "writeWorkspaceTextFile").mockResolvedValue(undefined);

    try {
      window.history.pushState({}, "", "/?workspace=D%3A%5Cws&file=D%3A%5Cws%5Cr18.txt");
      render(<App />);
      const editor = await screen.findByLabelText("文件编辑器");
      await waitFor(() => expect(getEditorValue(editor)).toBe("V1"));

      // Externally delete r18.txt and dismiss the banner with "保留内容"
      textDeleted = true;
      await act(async () => {
        watcherHandler?.({ root: "D:\\ws", paths: ["D:\\ws\\r18.txt"] });
      });
      const keepBtn = await screen.findByRole("button", { name: "保留内容" });
      fireEvent.click(keepBtn);
      await waitFor(() => {
        expect(screen.queryByRole("button", { name: "保留内容" })).not.toBeInTheDocument();
      });

      // Wait well past autoSaveDelayMs (60ms): Auto-Save MUST NOT resurrect the deleted file
      writeTextSpy.mockClear();
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect(writeTextSpy).not.toHaveBeenCalled();

      // Switch to r18.csv (Table mode) and press Ctrl+H -> auto-switches to Text mode to protect CSV structure
      fireEvent.click(screen.getByRole("button", { name: "r18.csv" }));
      await waitFor(() => {
        expect(screen.getByRole("tab", { name: "r18.csv" })).toHaveAttribute("aria-selected", "true");
      });
      fireEvent.keyDown(window, { key: "h", ctrlKey: true });
      await waitFor(() => {
        expect(screen.getByRole("search", { name: "文件内搜索" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "源码" })).toHaveClass("is-selected");
      });

      // Ctrl+\ toggles Split Compare ON and OFF cleanly with 2 open tabs
      fireEvent.keyDown(window, { key: "\\", code: "Backslash", ctrlKey: true });
      expect(await screen.findByTestId("split-compare-view")).toBeInTheDocument();
      expect(screen.getByTestId("tab-split-group")).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "\\", code: "Backslash", ctrlKey: true });
      await waitFor(() => {
        expect(screen.queryByTestId("split-compare-view")).not.toBeInTheDocument();
        expect(screen.queryByTestId("tab-split-group")).not.toBeInTheDocument();
      });
    } finally {
      runtimeSpy.mockRestore();
      nativeSpy.mockRestore();
      winSpy.mockRestore();
      startupSpy.mockRestore();
      filterSpy.mockRestore();
      watchSpy.mockRestore();
      unwatchSpy.mockRestore();
      listenSpy.mockRestore();
      scanSpy.mockRestore();
      readEncSpy.mockRestore();
      writeTextSpy.mockRestore();
    }
  }, 15_000);
});
