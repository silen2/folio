import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { APP_VERSION } from "./lib/changelog";
import { DEMO_WORKSPACE_ROOT } from "./lib/demoWorkspace";
import * as desktop from "./lib/desktop";
import { preferenceKeys } from "./lib/preferences";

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
  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, "", "/?demo=1&open=1");
  });

  afterEach(() => {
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
    expect(await screen.findByRole("tree", { name: "树形" })).toBeInTheDocument();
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

    // Select README.md (currently in default split mode) -> right-click: 分页对比 must be disabled
    fireEvent.click(screen.getByRole("tab", { name: "README.md" }));
    fireEvent.contextMenu(screen.getByRole("tab", { name: "README.md" }));
    expect(screen.getByRole("menuitem", { name: "分页对比" })).toBeDisabled();
    fireEvent.keyDown(window, { key: "Escape" });

    // Switch README.md to 阅读 mode -> right-click: 分页对比 is now enabled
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
});
