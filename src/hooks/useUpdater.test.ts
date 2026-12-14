import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mockCheck = vi.fn();
const mockIsDesktop = vi.fn(() => true);

vi.mock("../lib/desktop", () => ({
  UPDATE_CHECK_TIMEOUT_MS: 50,
  UPDATE_DOWNLOAD_TIMEOUT_MS: 1000,
  isDesktopRuntime: () => mockIsDesktop(),
  checkForDesktopUpdate: (proxy?: string) => mockCheck(proxy),
}));

import { useUpdater } from "./useUpdater";
import { loadPendingUpdate } from "../lib/changelog";

const t = (key: string, values?: Record<string, string | number>) =>
  values
    ? Object.entries(values).reduce((acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)), key)
    : key;

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("useUpdater", () => {
  it("resolves to available or current and supports canceling a hung check", async () => {
    const onError = vi.fn();
    const { result } = renderHook(() => useUpdater(t, onError));

    mockCheck.mockResolvedValueOnce(null);
    await act(async () => {
      await result.current.checkForUpdates();
    });
    expect(result.current.status).toBe("current");

    // Simulate a stalled network check that never settles and cancel it
    mockCheck.mockReturnValueOnce(new Promise(() => {}));
    act(() => {
      void result.current.checkForUpdates();
    });
    expect(result.current.status).toBe("checking");

    act(() => {
      result.current.cancelCheck();
    });
    expect(result.current.status).toBe("idle");
  });

  it("times out cleanly instead of hanging forever on checking", async () => {
    vi.useFakeTimers();
    const onError = vi.fn();
    mockCheck.mockReturnValueOnce(new Promise(() => {}));

    const { result } = renderHook(() => useUpdater(t, onError));
    act(() => {
      void result.current.checkForUpdates();
    });
    expect(result.current.status).toBe("checking");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3100);
    });

    expect(result.current.status).toBe("error");
    expect(result.current.errorDetail).toContain("请求超时");
    expect(onError).toHaveBeenCalledOnce();
  });

  it("forwards custom proxy and translates reqwest transport failures cleanly", async () => {
    window.localStorage.clear();
    const onError = vi.fn();
    mockCheck.mockRejectedValueOnce(new Error("error sending request for url (https://github.com/...)"));

    const { result } = renderHook(() => useUpdater(t, onError));
    act(() => {
      result.current.setProxy("http://127.0.0.1:7890");
    });

    await act(async () => {
      await result.current.checkForUpdates();
    });

    expect(mockCheck).toHaveBeenCalledWith("http://127.0.0.1:7890");
    expect(result.current.status).toBe("error");
    expect(result.current.errorDetail).toContain("无法连接 GitHub 更新服务器");
  });

  it("exposes release notes and tracks pendingUpdate across download finish and failure", async () => {
    window.localStorage.clear();
    const onError = vi.fn();
    const downloadAndInstall = vi.fn(
      async (cb: (event: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => {
        cb({ event: "Started", data: { contentLength: 100 } });
        cb({ event: "Progress", data: { chunkLength: 60 } });
        cb({ event: "Finished" });
      },
    );
    mockCheck.mockResolvedValueOnce({
      version: "0.7.0",
      body: "### ✨ 新增功能\n- 无感静默重启更新",
      close: vi.fn().mockResolvedValue(undefined),
      downloadAndInstall,
    });

    const { result } = renderHook(() => useUpdater(t, onError));
    await act(async () => {
      await result.current.checkForUpdates();
    });

    expect(result.current.status).toBe("available");
    expect(result.current.version).toBe("0.7.0");
    expect(result.current.notes).toContain("无感静默重启更新");

    await act(async () => {
      await result.current.installUpdate();
    });

    expect(loadPendingUpdate()).toMatchObject({
      version: "0.7.0",
      notes: "### ✨ 新增功能\n- 无感静默重启更新",
    });

    // If a subsequent install attempt rejects, stale pendingUpdate is cleared
    downloadAndInstall.mockRejectedValueOnce(new Error("signature mismatch"));
    await act(async () => {
      await result.current.installUpdate();
    });
    expect(loadPendingUpdate()).toBeNull();
    expect(result.current.status).toBe("error");
  });

  it("supports silent startup checks without surfacing network errors", async () => {
    const onError = vi.fn();
    mockCheck.mockRejectedValueOnce(new Error("offline"));

    const { result } = renderHook(() => useUpdater(t, onError));
    await act(async () => {
      await result.current.checkForUpdates({ silent: true });
    });

    expect(onError).not.toHaveBeenCalled();
    expect(result.current.status).toBe("idle");

    mockCheck.mockResolvedValueOnce({
      version: "0.7.1",
      body: "### ✨ 新增功能\n- 静默发现新版本",
      close: vi.fn().mockResolvedValue(undefined),
      downloadAndInstall: vi.fn(),
    });
    await act(async () => {
      await result.current.checkForUpdates({ silent: true });
    });

    expect(result.current.status).toBe("available");
    expect(result.current.version).toBe("0.7.1");
  });

  it("never lets a silent background check clobber an active manual check or pending update", async () => {
    const onError = vi.fn();
    let resolveManual: ((val: unknown) => void) | undefined;
    const manualClose = vi.fn().mockResolvedValue(undefined);
    const manualInstall = vi.fn().mockResolvedValue(undefined);
    mockCheck.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveManual = resolve;
        }),
    );

    const { result } = renderHook(() => useUpdater(t, onError));
    let manualPromise: Promise<void>;
    act(() => {
      manualPromise = result.current.checkForUpdates();
    });
    expect(result.current.status).toBe("checking");

    // Silent startup check while manual check is in flight must be a no-op
    await act(async () => {
      await result.current.checkForUpdates({ silent: true });
    });
    expect(mockCheck).toHaveBeenCalledTimes(1);

    // Resolve manual check to an available update
    await act(async () => {
      resolveManual?.({
        version: "0.13.1",
        body: "fixes",
        close: manualClose,
        downloadAndInstall: manualInstall,
      });
      await manualPromise!;
    });
    expect(result.current.status).toBe("available");

    // Another silent check while an update is already available must NOT close/clear pendingUpdate
    await act(async () => {
      await result.current.checkForUpdates({ silent: true });
    });
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(manualClose).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.installUpdate();
    });
    expect(manualInstall).toHaveBeenCalledTimes(1);
  });

  it("blocks concurrent double-click installUpdate calls via synchronous re-entrancy lock (Round-13 P2 #15)", async () => {
    const onError = vi.fn();
    let resolveInstall: (() => void) | undefined;
    const downloadAndInstall = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveInstall = resolve;
        }),
    );
    mockCheck.mockResolvedValueOnce({
      version: "0.14.0",
      body: "notes",
      close: vi.fn().mockResolvedValue(undefined),
      downloadAndInstall,
    });

    const { result } = renderHook(() => useUpdater(t, onError));
    await act(async () => {
      await result.current.checkForUpdates();
    });

    let p1: Promise<void>;
    let p2: Promise<void>;
    act(() => {
      p1 = result.current.installUpdate();
      p2 = result.current.installUpdate();
    });
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveInstall?.();
      await Promise.all([p1!, p2!]);
    });
    expect(downloadAndInstall).toHaveBeenCalledTimes(1);
  });
});
