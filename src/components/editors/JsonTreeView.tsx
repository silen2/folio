import { useMemo, useState } from "react";
import {
  AlertCircle,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Download,
  Hash,
  Search,
  X,
} from "lucide-react";
import type { Translator } from "../../lib/i18n";
import { evaluateJsonPath } from "../../lib/json";

export interface JsonTreeViewProps {
  value: string;
  onSwitchToCode: () => void;
  onExportCsv?: () => void;
  onNotify: (message: string) => void;
  t: Translator;
}

export function formatJsonPath(
  parentPath: string,
  key: string | number,
  isArrayItem: boolean,
): string {
  if (isArrayItem) return `${parentPath}[${key}]`;
  const strKey = String(key);
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(strKey)) {
    return `${parentPath}.${strKey}`;
  }
  return `${parentPath}[${JSON.stringify(strKey)}]`;
}

function isContainer(val: unknown): val is Record<string, unknown> | unknown[] {
  return val !== null && typeof val === "object";
}

function countNodes(val: unknown): number {
  if (!isContainer(val)) return 1;
  const values = Array.isArray(val) ? val : Object.values(val);
  return 1 + values.reduce<number>((sum, item) => sum + countNodes(item), 0);
}

function collectContainerPaths(
  val: unknown,
  path: string,
  maxDepth: number,
  depth = 0,
  out = new Set<string>(),
): Set<string> {
  if (!isContainer(val) || depth > maxDepth) return out;
  out.add(path);
  if (Array.isArray(val)) {
    val.forEach((item, idx) => {
      collectContainerPaths(item, formatJsonPath(path, idx, true), maxDepth, depth + 1, out);
    });
  } else {
    Object.entries(val).forEach(([k, item]) => {
      collectContainerPaths(item, formatJsonPath(path, k, false), maxDepth, depth + 1, out);
    });
  }
  return out;
}

function subtreeMatchesQuery(key: string | number | undefined, val: unknown, needle: string): boolean {
  if (!needle) return true;
  if (key !== undefined && String(key).toLocaleLowerCase().includes(needle)) {
    return true;
  }
  if (!isContainer(val)) {
    return String(val).toLocaleLowerCase().includes(needle);
  }
  if (Array.isArray(val)) {
    return val.some((item, idx) => subtreeMatchesQuery(idx, item, needle));
  }
  return Object.entries(val).some(([k, item]) => subtreeMatchesQuery(k, item, needle));
}

function copyText(text: string): void {
  try {
    void navigator.clipboard?.writeText(text);
  } catch {
    // Ignore clipboard restrictions
  }
}

interface TreeNodeProps {
  label?: string | number;
  isArrayItem?: boolean;
  val: unknown;
  path: string;
  depth: number;
  expanded: Set<string>;
  needle: string;
  onToggle: (path: string) => void;
  onCopyPath: (path: string) => void;
  onCopyValue: (val: unknown) => void;
  t: Translator;
}

function JsonTreeNode({
  label,
  isArrayItem = false,
  val,
  path,
  depth,
  expanded,
  needle,
  onToggle,
  onCopyPath,
  onCopyValue,
  t,
}: TreeNodeProps) {
  const container = isContainer(val);
  const isArr = Array.isArray(val);
  const entries = container
    ? isArr
      ? val.map((item, index) => [index, item] as const)
      : Object.entries(val)
    : [];

  const isExpanded = Boolean(needle) || expanded.has(path);

  const labelMatches =
    Boolean(needle) &&
    label !== undefined &&
    String(label).toLocaleLowerCase().includes(needle);
  const primitiveMatches =
    Boolean(needle) &&
    !container &&
    String(val).toLocaleLowerCase().includes(needle);

  const renderPrimitive = () => {
    if (val === null) return <span className="json-val is-null">null</span>;
    if (typeof val === "string") {
      return (
        <span className={`json-val is-string ${primitiveMatches ? "is-hit" : ""}`}>
          {JSON.stringify(val)}
        </span>
      );
    }
    if (typeof val === "number") {
      return (
        <span className={`json-val is-number ${primitiveMatches ? "is-hit" : ""}`}>
          {String(val)}
        </span>
      );
    }
    if (typeof val === "boolean") {
      return (
        <span className={`json-val is-bool ${primitiveMatches ? "is-hit" : ""}`}>
          {String(val)}
        </span>
      );
    }
    return <span className="json-val">{String(val)}</span>;
  };

  return (
    <div className="json-tree-branch">
      <div
        className={`json-tree-row ${labelMatches || primitiveMatches ? "is-match" : ""}`}
        style={{ paddingLeft: 12 + depth * 18 }}
      >
        {container ? (
          <button
            type="button"
            className="json-tree-toggle"
            aria-expanded={isExpanded}
            onClick={() => onToggle(path)}
          >
            <span className={`tree-chevron ${isExpanded ? "is-open" : ""}`}>
              <ChevronRight size={13} strokeWidth={2} />
            </span>
          </button>
        ) : (
          <span className="json-tree-spacer" aria-hidden="true" />
        )}

        <div
          className="json-tree-main"
          onClick={container ? () => onToggle(path) : undefined}
        >
          {label !== undefined && (
            <>
              <span
                className={`json-key ${isArrayItem ? "is-index" : ""} ${labelMatches ? "is-hit" : ""}`}
              >
                {isArrayItem ? `[${label}]` : label}
              </span>
              <span className="json-colon">:</span>
            </>
          )}

          {container ? (
            <span className="json-summary">
              {isArr ? `[ ${entries.length} ]` : `{ ${entries.length} }`}
            </span>
          ) : (
            renderPrimitive()
          )}
        </div>

        <div className="json-tree-actions">
          <button
            type="button"
            className="json-action-pill"
            title={`${t("复制路径")}: ${path}`}
            onClick={() => onCopyPath(path)}
          >
            <Hash size={11} strokeWidth={2} />
            <span>{t("复制路径")}</span>
          </button>
          <button
            type="button"
            className="json-action-pill"
            title={t("复制值")}
            onClick={() => onCopyValue(val)}
          >
            <Copy size={11} strokeWidth={2} />
            <span>{t("复制值")}</span>
          </button>
        </div>
      </div>

      {container && isExpanded && entries.length > 0 && (
        <div className="json-tree-children">
          {entries.map(([childKey, childVal]) => {
            const childPath = formatJsonPath(path, childKey, isArr);
            if (needle && !subtreeMatchesQuery(childKey, childVal, needle)) {
              return null;
            }
            return (
              <JsonTreeNode
                key={childPath}
                label={childKey}
                isArrayItem={isArr}
                val={childVal}
                path={childPath}
                depth={depth + 1}
                expanded={expanded}
                needle={needle}
                onToggle={onToggle}
                onCopyPath={onCopyPath}
                onCopyValue={onCopyValue}
                t={t}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

export function JsonTreeView({
  value,
  onSwitchToCode,
  onExportCsv,
  onNotify,
  t,
}: JsonTreeViewProps) {
  const [filter, setFilter] = useState("");

  const parsed = useMemo(() => {
    try {
      const data: unknown = JSON.parse(value);
      return { ok: true as const, data, count: countNodes(data) };
    } catch (err) {
      return { ok: false as const, error: String(err) };
    }
  }, [value]);

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    parsed.ok ? collectContainerPaths(parsed.data, "$", 2) : new Set(["$"]),
  );

  if (!parsed.ok) {
    return (
      <div className="editor-empty">
        <div className="editor-empty-icon">
          <AlertCircle size={24} strokeWidth={1.7} />
        </div>
        <h2>{t("JSON 无法解析为树形结构")}</h2>
        <p>{parsed.error}</p>
        <div className="editor-empty-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onSwitchToCode}>
            {t("返回源码修复")}
          </button>
        </div>
      </div>
    );
  }

  const jsonPathEval = useMemo(
    () => (parsed.ok ? evaluateJsonPath(parsed.data, filter) : { active: false, found: false }),
    [filter, parsed],
  );
  const needle = jsonPathEval.active ? "" : filter.trim().toLocaleLowerCase();

  const toggleNode = (path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const expandAll = () => {
    setExpanded(collectContainerPaths(parsed.data, "$", 64));
  };

  const collapseAll = () => {
    setExpanded(new Set(["$"]));
  };

  const handleCopyPath = (path: string) => {
    copyText(path);
    onNotify(t("已复制路径"));
  };

  const handleCopyValue = (val: unknown) => {
    copyText(typeof val === "string" ? val : JSON.stringify(val, null, 2));
    onNotify(t("已复制值"));
  };

  return (
    <div className="json-tree-wrapper">
      <div className="csv-filter-bar">
        <Search size={13.5} strokeWidth={2} className="csv-filter-icon" />
        <input
          type="text"
          className="csv-filter-input"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder={t("筛选键或值，或输入 JSONPath（如 $.items[0]）…")}
          aria-label={t("筛选键或值…")}
        />
        {filter && (
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            title={t("清空筛选")}
            aria-label={t("清空筛选")}
            onClick={() => setFilter("")}
          >
            <X size={13} strokeWidth={2} />
          </button>
        )}
        <span className="json-node-count">{t("共 {count} 个节点", { count: parsed.count })}</span>
        <span className="topbar-divider" aria-hidden="true" />
        <div className="tool-group">
          <button type="button" className="tool-btn" onClick={expandAll}>
            <ChevronsUpDown size={13} strokeWidth={1.9} />
            <span>{t("全部展开")}</span>
          </button>
          <button type="button" className="tool-btn" onClick={collapseAll}>
            <ChevronsDownUp size={13} strokeWidth={1.9} />
            <span>{t("全部折叠")}</span>
          </button>
          {onExportCsv && (
            <button
              type="button"
              className="tool-btn"
              title={t("将当前 JSON 转换为 CSV 表格导出")}
              onClick={onExportCsv}
            >
              <Download size={13} strokeWidth={1.9} />
              <span>{t("导出 CSV")}</span>
            </button>
          )}
        </div>
      </div>

      {jsonPathEval.active && (
        <div className="json-path-result-bar" role="status">
          <span className="json-path-tag">JSONPath</span>
          {jsonPathEval.error ? (
            <span className="json-path-error">{t(jsonPathEval.error)}</span>
          ) : jsonPathEval.found ? (
            <>
              <code className="json-path-preview">
                {typeof jsonPathEval.value === "string"
                  ? JSON.stringify(jsonPathEval.value)
                  : JSON.stringify(jsonPathEval.value)}
              </code>
              <button
                type="button"
                className="json-action-pill"
                onClick={() => handleCopyValue(jsonPathEval.value)}
              >
                <Copy size={11} strokeWidth={2} />
                <span>{t("复制结果")}</span>
              </button>
            </>
          ) : (
            <span className="json-path-miss">{t("未命中节点")}</span>
          )}
        </div>
      )}

      <div className="json-tree-scroll" role="tree" aria-label={t("树形")}>
        <JsonTreeNode
          val={parsed.data}
          path="$"
          depth={0}
          expanded={expanded}
          needle={needle}
          onToggle={toggleNode}
          onCopyPath={handleCopyPath}
          onCopyValue={handleCopyValue}
          t={t}
        />
      </div>
    </div>
  );
}
