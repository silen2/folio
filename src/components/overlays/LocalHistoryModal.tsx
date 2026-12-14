import { useEffect, useMemo, useState } from "react";
import { Clock, RotateCcw, Trash2, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";
import { computeSideBySideDiff } from "../../lib/textDiff";
import { formatByteSize } from "../../lib/largeFile";
import {
  clearLocalSnapshots,
  deleteLocalSnapshot,
  listLocalSnapshots,
  type LocalHistoryEntry,
  type LocalSnapshotReason,
} from "../../lib/localHistory";
import { Modal } from "./Modal";

export interface LocalHistoryModalProps {
  filePath: string;
  fileName: string;
  currentContent: string;
  onRestore: (content: string) => void;
  onClose: () => void;
  t: Translator;
}

function reasonLabel(reason: LocalSnapshotReason, t: Translator): string {
  switch (reason) {
    case "autosave":
      return t("自动保存");
    case "before-clean":
      return t("清洗前备份");
    case "before-reload":
      return t("重载前备份");
    case "restore":
      return t("恢复前备份");
    default:
      return t("手动保存");
  }
}

function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function LocalHistoryModal({
  filePath,
  fileName,
  currentContent,
  onRestore,
  onClose,
  t,
}: LocalHistoryModalProps) {
  const [entries, setEntries] = useState<LocalHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string>("");
  const [diffOnly, setDiffOnly] = useState(false);

  const reload = async () => {
    setLoading(true);
    const list = await listLocalSnapshots(filePath);
    setEntries(list);
    setSelectedId((prev) =>
      prev && list.some((item) => item.id === prev) ? prev : (list[0]?.id ?? ""),
    );
    setLoading(false);
  };

  useEffect(() => {
    void reload();
  }, [filePath]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const selected = useMemo(
    () => entries.find((item) => item.id === selectedId) ?? entries[0],
    [entries, selectedId],
  );

  const diff = useMemo(() => {
    if (!selected) return null;
    return computeSideBySideDiff(selected.content, currentContent);
  }, [currentContent, selected]);

  const visibleRows = useMemo(() => {
    if (!diff) return [];
    const list = diffOnly ? diff.rows.filter((r) => r.kind !== "equal") : diff.rows;
    return list.slice(0, 600);
  }, [diff, diffOnly]);

  const handleDelete = async (id: string) => {
    await deleteLocalSnapshot(filePath, id);
    await reload();
  };

  const handleClear = async () => {
    await clearLocalSnapshots(filePath);
    await reload();
  };

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card local-history-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("本地修改历史")}
      >
        <div className="modal-header">
          <div className="local-history-title">
            <Clock size={15} strokeWidth={2} />
            <h3>{t("本地修改历史")}</h3>
            <span className="local-history-filename">{fileName}</span>
          </div>
          <div className="local-history-header-actions">
            {entries.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleClear()}
              >
                <Trash2 size={13} strokeWidth={1.85} />
                <span>{t("清空历史")}</span>
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              aria-label={t("关闭")}
              onClick={onClose}
            >
              <X size={15} strokeWidth={2} />
            </button>
          </div>
        </div>

        <div className="local-history-body">
          <aside className="local-history-sidebar">
            {loading ? (
              <div className="local-history-empty">{t("正在读取本地快照…")}</div>
            ) : entries.length === 0 ? (
              <div className="local-history-empty">
                {t("暂无本地快照。每次保存文档时会自动记录历史版本。")}
              </div>
            ) : (
              entries.map((entry) => {
                const active = entry.id === selected?.id;
                return (
                  <div
                    key={entry.id}
                    className={`local-history-item${active ? " active" : ""}`}
                    onClick={() => setSelectedId(entry.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedId(entry.id);
                      }
                    }}
                  >
                    <div className="local-history-item-top">
                      <span className="local-history-badge">{reasonLabel(entry.reason, t)}</span>
                      <button
                        type="button"
                        className="local-history-del"
                        title={t("删除此快照")}
                        aria-label={t("删除此快照")}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(entry.id);
                        }}
                      >
                        <Trash2 size={12} strokeWidth={1.85} />
                      </button>
                    </div>
                    <div className="local-history-time">{formatTimestamp(entry.createdAt)}</div>
                    <div className="local-history-size">{formatByteSize(entry.byteSize)}</div>
                  </div>
                );
              })
            )}
          </aside>

          <section className="local-history-diff-pane">
            {!selected || !diff ? (
              <div className="local-history-empty">
                {t("选择左侧任意快照以对比当前内容")}
              </div>
            ) : (
              <>
                <div className="local-history-diff-bar">
                  <span className="local-history-diff-stats">
                    {selected.content === currentContent
                      ? t("与当前编辑器内容完全一致")
                      : diff.identical
                        ? t("仅换行符差异 (CRLF / LF)")
                        : t("差异：+{added} / -{removed} / ~{modified}", {
                            added: diff.added,
                            removed: diff.removed,
                            modified: diff.modified,
                          })}
                  </span>
                  <div className="local-history-diff-controls">
                    <label className="local-history-toggle">
                      <input
                        type="checkbox"
                        checked={diffOnly}
                        onChange={(e) => setDiffOnly(e.target.checked)}
                      />
                      <span>{t("仅看差异")}</span>
                    </label>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={selected.content === currentContent}
                      onClick={() => {
                        onRestore(selected.content);
                        onClose();
                      }}
                    >
                      <RotateCcw size={13} strokeWidth={2} />
                      <span>{t("恢复此版本")}</span>
                    </button>
                  </div>
                </div>

                <div className="local-history-diff-table">
                  <div className="local-history-diff-head">
                    <span>{t("历史快照")} ({formatTimestamp(selected.createdAt)})</span>
                    <span>{t("当前文档")}</span>
                  </div>
                  <div className="local-history-diff-scroll">
                    {visibleRows.map((row, index) => (
                      <div key={index} className={`lh-row lh-${row.kind}`}>
                        <div className="lh-cell">
                          <span className="lh-ln">{row.leftLine ?? ""}</span>
                          <span className="lh-code">{row.leftText ?? ""}</span>
                        </div>
                        <div className="lh-cell">
                          <span className="lh-ln">{row.rightLine ?? ""}</span>
                          <span className="lh-code">{row.rightText ?? ""}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </Modal>
  );
}
