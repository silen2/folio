import { useCallback, useRef, useState } from "react";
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

function withTimeout<T>(promise: Promise<T>, ms: number, timeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(timeoutMessage)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export function useUpdater(t: Translator, onError: (message: string) => void) {
  const pendingUpdate = useRef<Awaited<ReturnType<typeof checkForDesktopUpdate>>>(null);
  const requestIdRef = useRef(0);
  const [status, setStatus] = useState<UpdateStatus>("idle");
  const statusRef = useRef<UpdateStatus>(status);
  statusRef.current = status;
  const [version, setVersion] = useState<string>();
  const [notes, setNotes] = useState<string>();
  const [downloadProgress, setDownloadProgress] = useState<number>();
  const [errorDetail, setErrorDetail] = useState<string>();
  const [proxy, setProxyState] = useState<string>(loadUpdateProxy);

  const setProxy = useCallback((value: string) => {
    setProxyState(value);
    savePreference(preferenceKeys.updateProxy, value);
  }, []);

  const cancelCheck = useCallback(() => {
    requestIdRef.current += 1;
    setStatus("idle");
    setErrorDetail(undefined);
  }, []);

  const checkForUpdates = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = Boolean(options?.silent);
      if (!isDesktopRuntime()) {
        if (silent) return;
        const msg = t("检查更新仅在已安装的 Folio 桌面应用中可用。");
        setStatus("error");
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
      if (!silent) {
        setStatus("checking");
        setErrorDetail(undefined);
        setDownloadProgress(undefined);
        setNotes(undefined);
      }

      try {
        const previous = pendingUpdate.current;
        pendingUpdate.current = null;
        if (previous) {
          void previous.close().catch(() => {});
        }

        const update = await withTimeout(
          checkForDesktopUpdate(proxy),
          UPDATE_CHECK_TIMEOUT_MS + 3_000,
          t("请求超时，请检查网络连接或代理设置后重试。"),
        );

        if (requestId !== requestIdRef.current) {
          if (update) void update.close().catch(() => {});
          return;
        }

        pendingUpdate.current = update;
        if (update) {
          setVersion(update.version);
          setNotes(update.body ?? undefined);
          setStatus("available");
        } else if (!silent) {
          setVersion(undefined);
          setNotes(undefined);
          setStatus("current");
        }
      } catch (reason) {
        if (requestId !== requestIdRef.current || silent) return;
        const detail = reason instanceof Error ? reason.message : String(reason);
        const message = formatUpdateError(detail, t);
        setStatus("error");
        setErrorDetail(message);
        onError(message);
      }
    },
    [onError, proxy, t],
  );

  const installingRef = useRef(false);

  const installUpdate = useCallback(async () => {
    const update = pendingUpdate.current;
    if (!update || installingRef.current) return;
    installingRef.current = true;
    setStatus("installing");
    setErrorDetail(undefined);
    setDownloadProgress(0);
    let totalBytes = 0;
    let downloadedBytes = 0;

    try {
      await update.downloadAndInstall(
        (event) => {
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
    } catch (reason) {
      clearPendingUpdate();
      const detail = reason instanceof Error ? reason.message : String(reason);
      const message = t("下载更新失败：{reason}", { reason: detail });
      setStatus("error");
      setDownloadProgress(undefined);
      setErrorDetail(message);
      onError(message);
    } finally {
      installingRef.current = false;
    }
  }, [onError, t]);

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
