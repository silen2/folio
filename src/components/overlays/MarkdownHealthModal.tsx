import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ImageOff, Link2, RefreshCw, Trash2, X } from "lucide-react";
import type { FileNode, OpenTab } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import {
  deleteWorkspaceEntry,
  listWorkspaceAssets,
  readTextFile,
  scanWorkspace,
} from "../../lib/desktop";
import {
  baseName,
  isPathInsideWorkspace,
  normalizePathKey,
  parentDir,
  relativePath,
} from "../../lib/paths";
import {
  auditMarkdownDocumentHealth,
  listWorkspaceMarkdownFiles,
  type MarkdownHealthReport,
} from "../../lib/markdownKnowledge";
import { sanitizeImageSubdir } from "../../lib/markdownCore";
import { Modal } from "./Modal";

export interface MarkdownHealthModalProps {
  docContent: string;
  docPath: string;
  docName: string;
  workspaceRoot: string;
  workspaceTree: FileNode[];
  openTabs: OpenTab[];
  markdownImageDir?: string;
  onJumpToLine?: (line: number) => void;
  onNotify?: (message: string, tone?: "info" | "success" | "warning") => void;
  onClose: () => void;
  t: Translator;
}

export function MarkdownHealthModal({
  docContent,
  docPath,
  docName,
  workspaceRoot,
  workspaceTree,
  openTabs,
  markdownImageDir,
  onJumpToLine,
  onNotify,
  onClose,
  t,
}: MarkdownHealthModalProps) {
  const [report, setReport] = useState<MarkdownHealthReport | null>(null);
  const [scanning, setScanning] = useState(true);
  const [scanError, setScanError] = useState<string | null>(null);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [canDeleteOrphans, setCanDeleteOrphans] = useState(true);
  const mountedRef = useRef(true);
  const scanSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const runAudit = useCallback(async (isCancelled?: () => boolean) => {
    const seq = ++scanSeqRef.current;
    const cancelled = () => !mountedRef.current || Boolean(isCancelled?.()) || scanSeqRef.current !== seq;
    setScanning(true);
    setScanError(null);
    try {
      const docDir = parentDir(docPath);
      const isInsideActiveWorkspace =
        Boolean(workspaceRoot) && isPathInsideWorkspace(workspaceRoot, docPath);
      const effectiveRoot = isInsideActiveWorkspace ? workspaceRoot : docDir;
      const separator = effectiveRoot.includes("\\") ? "\\" : "/";
      const imageSubdir = sanitizeImageSubdir(markdownImageDir).replace(/\//g, separator);
      const assetsDir = `${docDir.replace(/[\\/]+$/, "")}${separator}${imageSubdir}`;
      let siblingDocsVerified = true;
      const [assetsFiles, allWorkspaceImages, effectiveTree] = await Promise.all([
        listWorkspaceAssets(effectiveRoot, assetsDir).catch(() => [] as string[]),
        listWorkspaceAssets(effectiveRoot, effectiveRoot).catch(() => [] as string[]),
        isInsideActiveWorkspace
          ? Promise.resolve(workspaceTree)
          : effectiveRoot
            ? scanWorkspace(effectiveRoot, ["md", "json", "csv", "text"]).catch(() => {
                siblingDocsVerified = false;
                return [] as FileNode[];
              })
            : (() => {
                siblingDocsVerified = false;
                return Promise.resolve([] as FileNode[]);
              })(),
      ]);
      if (cancelled()) return;

      // Scan workspace Markdown files across folders so assets referenced by parent/child/sibling docs
      // are NOT falsely flagged as orphans!
      const openMap = new Map<string, string>();
      for (const tab of openTabs) {
        if (tab.node.extension === "md") {
          openMap.set(normalizePathKey(tab.node.path), tab.content);
        }
      }
      const docDirKey = normalizePathKey(docDir);
      const otherMdNodes = listWorkspaceMarkdownFiles(effectiveTree)
        .filter((n) => normalizePathKey(n.path) !== normalizePathKey(docPath))
        .sort((a, b) => {
          const aSame = normalizePathKey(parentDir(a.path)) === docDirKey ? 0 : 1;
          const bSame = normalizePathKey(parentDir(b.path)) === docDirKey ? 0 : 1;
          return aSame - bSame;
        });
      const MAX_SIBLING_SCAN = 300;
      if (otherMdNodes.length > MAX_SIBLING_SCAN) {
        // Cannot prove an asset is unused when workspace contains more sibling docs than scanned
        siblingDocsVerified = false;
      }
      const siblingDocs: { path: string; content: string }[] = [];
      for (const sib of otherMdNodes.slice(0, MAX_SIBLING_SCAN)) {
        if (cancelled()) return;
        const draft = openMap.get(normalizePathKey(sib.path));
        if (draft !== undefined) {
          siblingDocs.push({ path: sib.path, content: draft });
        } else {
          try {
            siblingDocs.push({ path: sib.path, content: await readTextFile(sib.path) });
          } catch {
            // If any sibling doc could not be read, suppress orphan-asset deletion to avoid false positives
            siblingDocsVerified = false;
          }
        }
      }
      if (cancelled()) return;

      const next = auditMarkdownDocumentHealth({
        doc: docContent,
        docPath,
        workspaceRoot: effectiveRoot,
        workspaceTree: effectiveTree,
        assetsFiles,
        allWorkspaceImages,
        siblingDocs,
      });
      setCanDeleteOrphans(siblingDocsVerified);
      setReport(siblingDocsVerified ? next : { ...next, orphanAssets: [] });
    } catch (reason) {
      if (!cancelled()) {
        setScanError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      if (!cancelled()) {
        setScanning(false);
      }
    }
  }, [docContent, docPath, markdownImageDir, openTabs, workspaceRoot, workspaceTree]);

  useEffect(() => {
    let cancelled = false;
    void runAudit(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [runAudit]);

  const handleTrashAsset = async (assetPath: string) => {
    if (!canDeleteOrphans || deletingPath) return;
    setDeletingPath(assetPath);
    try {
      const effectiveRoot = isPathInsideWorkspace(workspaceRoot, docPath)
        ? workspaceRoot
        : parentDir(docPath);
      await deleteWorkspaceEntry(effectiveRoot, assetPath);
      onNotify?.(t("已移至回收站：{name}", { name: baseName(assetPath) }), "success");
      await runAudit();
    } catch (reason) {
      onNotify?.(t("删除失败：{reason}", { reason: String(reason) }), "warning");
    } finally {
      if (mountedRef.current) {
        setDeletingPath(null);
      }
    }
  };

  const totalProblems = report
    ? report.brokenLinks.length + report.missingImages.length + report.orphanAssets.length
    : 0;

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card md-health-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("文档链接与图片体检")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Link2 size={16} strokeWidth={2} />
            <h2>{t("文档链接与图片体检")}</h2>
            <span className="local-history-filename">{docName}</span>
          </div>
          <div className="local-history-header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={scanning}
              onClick={() => void runAudit()}
            >
              <RefreshCw size={13} strokeWidth={2} />
              <span>{t("重新扫描")}</span>
            </button>
            <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
              <X size={15} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="md-health-body">
          {scanError ? (
            <div className="local-history-empty" role="alert">
              <AlertTriangle size={16} strokeWidth={2} />
              <span>{scanError}</span>
            </div>
          ) : scanning || !report ? (
            <div className="local-history-empty">{t("正在检查文档链接与 ./assets/ 图片资源…")}</div>
          ) : (
            <>
              <div className="md-health-summary">
                <span className="csv-stat-chip">
                  {t("共检查 {links} 条链接 / {images} 张图片", {
                    links: report.totalLinks,
                    images: report.totalImages,
                  })}
                </span>
                <span className={`csv-stat-chip ${report.brokenLinks.length > 0 ? "is-danger" : ""}`}>
                  {t("失效链接")} {report.brokenLinks.length}
                </span>
                <span className={`csv-stat-chip ${report.missingImages.length > 0 ? "is-danger" : ""}`}>
                  {t("缺失图片")} {report.missingImages.length}
                </span>
                <span className={`csv-stat-chip ${report.orphanAssets.length > 0 ? "is-warn" : ""}`}>
                  {t("冗余孤儿图片")} {report.orphanAssets.length}
                </span>
              </div>

              {totalProblems === 0 ? (
                <div className="md-health-clean">
                  <CheckCircle2 size={24} strokeWidth={1.9} />
                  <p>{t("状态良好：未发现失效链接、缺失图片或冗余 ./assets/ 资源。")}</p>
                </div>
              ) : (
                <div className="md-health-sections">
                  {report.brokenLinks.length > 0 && (
                    <section className="md-health-section">
                      <h4>
                        <AlertTriangle size={13} strokeWidth={2} />
                        <span>{t("失效链接")} ({report.brokenLinks.length})</span>
                      </h4>
                      {report.brokenLinks.map((item, idx) => (
                        <button
                          key={`${item.target}-${item.line}-${idx}`}
                          type="button"
                          className="md-health-row"
                          onClick={() => {
                            onJumpToLine?.(item.line);
                            onClose();
                          }}
                        >
                          <span className="md-health-target">{item.target}</span>
                          <span className="md-health-line">L{item.line}</span>
                        </button>
                      ))}
                    </section>
                  )}

                  {report.missingImages.length > 0 && (
                    <section className="md-health-section">
                      <h4>
                        <ImageOff size={13} strokeWidth={2} />
                        <span>{t("缺失图片")} ({report.missingImages.length})</span>
                      </h4>
                      {report.missingImages.map((item, idx) => (
                        <button
                          key={`${item.target}-${item.line}-${idx}`}
                          type="button"
                          className="md-health-row"
                          onClick={() => {
                            onJumpToLine?.(item.line);
                            onClose();
                          }}
                        >
                          <span className="md-health-target">{item.target}</span>
                          <span className="md-health-line">L{item.line}</span>
                        </button>
                      ))}
                    </section>
                  )}

                  {report.orphanAssets.length > 0 && (
                    <section className="md-health-section">
                      <h4>
                        <Trash2 size={13} strokeWidth={2} />
                        <span>
                          {t("未被引用的 ./assets/ 图片")} ({report.orphanAssets.length})
                        </span>
                      </h4>
                      {report.orphanAssets.map((assetPath) => {
                        const relAsset = relativePath(parentDir(docPath), assetPath);
                        const displayAsset = relAsset.startsWith(".") ? relAsset : `./${relAsset}`;
                        return (
                        <div key={assetPath} className="md-health-row is-static">
                          <span className="md-health-target">{displayAsset}</span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            disabled={deletingPath === assetPath}
                            onClick={() => void handleTrashAsset(assetPath)}
                          >
                            <Trash2 size={12} strokeWidth={1.9} />
                            <span>{t("移至回收站")}</span>
                          </button>
                        </div>
                        );
                      })}
                    </section>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
