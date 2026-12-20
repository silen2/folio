import { useCallback, useEffect, useRef, useState } from "react";
import type { UpdateStatus } from "../types/workspace";
import type { Translator } from "../lib/i18n";
import { APP_VERSION, clearPendingUpdate, savePendingUpdate } from "../lib/changelog";
import {
  checkForDesktopUpdate,
  isDesktopRuntime,
  UPDATE_CHECK_TIMEOUT_MS,
  UPDATE_DOWNLOAD_TIMEOUT_MS,
} from "../lib/desktop";
import { preferenceKeys, savePreference } from "../lib/preferences";

function loadUpdateProxy(): string {
  try {
    return window.localStorage.getItem(preferenceKeys.updateProxy) ?? "";
  } catch {
    return "";
  }
}

function formatUpdateError(detail: string, t: Translator): string {
  if (/error sending request/i.test(detail)) {
    return t("无法连接 GitHub 更新服务器，请检查网络或填写下方代理地址后重试。");
  }
  return t("检查更新失败：{reason}", { reason: detail });
}

interface TimeoutHandle<T> {
  promise: Promise<T>;
  cancel: () => void;
}

function withTimeout<T>(
  source: Promise<T>,
  ms: number,
  timeoutMessage: string,
  onLateResolve?: (value: T) => void,
): TimeoutHandle<T> {
  let settled = false;
  let timer: number | undefined;
  let resolveOuter!: (value: T) => void;
  let rejectOuter!: (reason?: unknown) => void;

  const promise = new Promise<T>((resolve, reject) => {
    resolveOuter = resolve;
    rejectOuter = reject;
    timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      timer = undefined;
      reject(new Error(timeoutMessage));
    }, ms);
  });

  const clearTimer = () => {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
  };

  source.then(
    (value) => {
      clearTimer();
      if (settled) {
        onLateResolve?.(value);
        return;
      }
      settled = true;
      resolveOuter(value);
    },
    (err) => {
      clearTimer();
      if (settled) return;
      settled = true;
      rejectOuter(err);
    },
  );

  const cancel = () => {
    clearTimer();
    if (settled) return;
    settled = true;
    rejectOuter(new DOMException("Aborted", "AbortError"));
  };

  return { promise, cancel };
}

export function useUpdater(t: Translator, onError: (message: string) => void) {
  const pendingUpdate = useRef<Awaited<ReturnType<typeof checkForDesktopUpdate>>>(null);
  const requestIdRef = useRef(0);
  const installingRef = useRef(false);
  const mountedRef = useRef(true);
  const activeTimeoutCancelRef = useRef<(() => void) | null>(null);
  const [status, setStatusState] = useState<UpdateStatus>("idle");
  const statusRef = useRef<UpdateStatus>(status);
  const updateStatus = useCallback((next: UpdateStatus) => {
    statusRef.current = next;
    setStatusState(next);
  }, []);
  const [version, setVersion] = useState<string>();
  const [notes, setNotes] = useState<string>();
  const [downloadProgress, setDownloadProgress] = useState<number>();
  const [errorDetail, setErrorDetail] = useState<string>();
  const [proxy, setProxyState] = useState<string>(loadUpdateProxy);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
      activeTimeoutCancelRef.current?.();
      activeTimeoutCancelRef.current = null;
      if (!installingRef.current) {
        const pending = pendingUpdate.current;
        pendingUpdate.current = null;
        if (pending) {
          void pending.close().catch(() => {});
        }
      }
    };
  }, []);

  const setProxy = useCallback((value: string) => {
    setProxyState(value);
    savePreference(preferenceKeys.updateProxy, value);
  }, []);

  const cancelCheck = useCallback(() => {
    if (installingRef.current) return;
    requestIdRef.current += 1;
    activeTimeoutCancelRef.current?.();
    activeTimeoutCancelRef.current = null;
    updateStatus("idle");
    setErrorDetail(undefined);
  }, [updateStatus]);

  const checkForUpdates = useCallback(
    async (options?: { silent?: boolean }) => {
      if (installingRef.current) return;
      const silent = Boolean(options?.silent);
      if (!isDesktopRuntime()) {
        if (silent) return;
        const msg = t("检查更新仅在已安装的 Folio 桌面应用中可用。");
        updateStatus("error");
        setErrorDetail(msg);
        onError(msg);
        return;
      }

      // Never let a background startup silent check clobber an in-flight manual check,
      // an already discovered update (destroying pendingUpdate), or an active installation.
      if (
        silent &&
        (statusRef.current === "checking" ||
          statusRef.current === "available" ||
          statusRef.current === "installing" ||
          pendingUpdate.current !== null)
      ) {
        return;
      }

      const requestId = ++requestIdRef.current;
      activeTimeoutCancelRef.current?.();
      activeTimeoutCancelRef.current = null;
      if (!silent) {
        updateStatus("checking");
        setVersion(undefined);
        setErrorDetail(undefined);
        setDownloadProgress(undefined);
        setNotes(undefined);
      }

      let timeoutHandle: TimeoutHandle<Awaited<ReturnType<typeof checkForDesktopUpdate>>> | null =
        null;
      try {
        const previous = pendingUpdate.current;
        pendingUpdate.current = null;
        if (previous) {
          void previous.close().catch(() => {});
        }

        timeoutHandle = withTimeout(
          checkForDesktopUpdate(proxy),
          UPDATE_CHECK_TIMEOUT_MS + 3_000,
          t("请求超时，请检查网络连接或代理设置后重试。"),
          (lateUpdate) => {
            if (lateUpdate) {
              void lateUpdate.close().catch(() => {});
            }
          },
        );
        activeTimeoutCancelRef.current = timeoutHandle.cancel;
        const update = await timeoutHandle.promise;

        if (!mountedRef.current || requestId !== requestIdRef.current) {
          if (update) void update.close().catch(() => {});
          return;
        }

        pendingUpdate.current = update;
        if (update) {
          setVersion(update.version);
          setNotes(update.body ?? undefined);
          updateStatus("available");
        } else if (!silent) {
          setVersion(undefined);
          setNotes(undefined);
          updateStatus("current");
        }
      } catch (reason) {
        if (!mountedRef.current || requestId !== requestIdRef.current || silent) return;
        const detail = reason instanceof Error ? reason.message : String(reason);
        const message = formatUpdateError(detail, t);
        updateStatus("error");
        setErrorDetail(message);
        onError(message);
      } finally {
        if (timeoutHandle && activeTimeoutCancelRef.current === timeoutHandle.cancel) {
          activeTimeoutCancelRef.current = null;
        }
      }
    },
    [onError, proxy, t, updateStatus],
  );

  const installUpdate = useCallback(async () => {
    const update = pendingUpdate.current;
    if (!update || installingRef.current) return;
    installingRef.current = true;
    updateStatus("installing");
    setErrorDetail(undefined);
    setDownloadProgress(0);
    let totalBytes = 0;
    let downloadedBytes = 0;

    try {
      await update.downloadAndInstall(
        (event) => {
          if (!mountedRef.current) return;
          if (event.event === "Started") {
            totalBytes = event.data.contentLength ?? 0;
            downloadedBytes = 0;
            setDownloadProgress(0);
          } else if (event.event === "Progress") {
            downloadedBytes += event.data.chunkLength;
            if (totalBytes > 0) {
              setDownloadProgress(Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)));
            }
          } else if (event.event === "Finished") {
            setDownloadProgress(100);
            savePendingUpdate({
              version: update.version,
              fromVersion: APP_VERSION,
              notes: update.body ?? undefined,
            });
          }
        },
        { timeout: UPDATE_DOWNLOAD_TIMEOUT_MS },
      );
      // If downloadAndInstall resolves without terminating the process, exit "installing"
      // cleanly back to "available" (keeping pendingUpdate alive for retry/cleanup on unmount).
      if (mountedRef.current) {
        updateStatus("available");
        setDownloadProgress(100);
      }
    } catch (reason) {
      clearPendingUpdate();
      if (!mountedRef.current) return;
      const detail = reason instanceof Error ? reason.message : String(reason);
      const message = t("下载更新失败：{reason}", { reason: detail });
      updateStatus("error");
      setDownloadProgress(undefined);
      setErrorDetail(message);
      onError(message);
    } finally {
      installingRef.current = false;
      if (!mountedRef.current) {
        const pending = pendingUpdate.current;
        pendingUpdate.current = null;
        if (pending) {
          void pending.close().catch(() => {});
        }
      }
    }
  }, [onError, t, updateStatus]);

  return {
    status,
    version,
    notes,
    downloadProgress,
    errorDetail,
    proxy,
    setProxy,
    checkForUpdates,
    cancelCheck,
    installUpdate,
  };
}
