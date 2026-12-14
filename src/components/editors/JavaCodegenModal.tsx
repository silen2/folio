import { useMemo, useState } from "react";
import { Check, Code2, Copy, Download, FileCheck2, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";
import {
  generateJavaFromJson,
  toPascalCase,
  type JavaAnnotationStyle,
  type JavaClassStyle,
} from "../../lib/javaJsonTools";
import {
  generateGdscriptFromJson,
  generateJsonSchemaFromSample,
  generateSqlDdlFromJson,
  generateTypeScriptFromJson,
  type SqlDdlDialect,
} from "../../lib/jsonReverseGen";
import { parseJsonFlexible } from "../../lib/jsonFormats";
import { saveExportedTextFile } from "../../lib/desktop";
import { baseName } from "../../lib/paths";
import { Modal } from "../overlays/Modal";

type CodegenTarget = "java" | "schema" | "gdscript" | "typescript" | "sql-ddl";

export interface JavaCodegenModalProps {
  jsonText: string;
  fileName?: string;
  filePath?: string;
  onBindSchemaPath?: (path: string) => void;
  onNotify?: (message: string) => void;
  onClose: () => void;
  t: Translator;
}

export function JavaCodegenModal({
  jsonText,
  fileName,
  filePath,
  onBindSchemaPath,
  onNotify,
  onClose,
  t,
}: JavaCodegenModalProps) {
  const [target, setTarget] = useState<CodegenTarget>("java");
  const [rootClassName, setRootClassName] = useState(() =>
    fileName ? toPascalCase(fileName) : "RootDto",
  );
  const [style, setStyle] = useState<JavaClassStyle>("lombok");
  const [annotation, setAnnotation] = useState<JavaAnnotationStyle>("fastjson2");
  const [camelCase, setCamelCase] = useState(true);
  const [useBigDecimal, setUseBigDecimal] = useState(true);
  const [sqlDialect, setSqlDialect] = useState<SqlDdlDialect>("mysql");
  const [copied, setCopied] = useState(false);

  const generated = useMemo(() => {
    try {
      const parsed = parseJsonFlexible(jsonText, filePath);
      if (!parsed.ok) {
        return { ok: false as const, error: parsed.error };
      }
      if (target === "java") {
        return {
          ok: true as const,
          code: generateJavaFromJson(JSON.stringify(parsed.data), {
            rootClassName,
            style,
            annotation,
            camelCase,
            useBigDecimalForDecimals: useBigDecimal,
          }),
        };
      }
      if (target === "schema") {
        return {
          ok: true as const,
          code: generateJsonSchemaFromSample(parsed.data, { title: rootClassName || undefined }),
        };
      }
      if (target === "gdscript") {
        return {
          ok: true as const,
          code: generateGdscriptFromJson(parsed.data, { className: rootClassName }),
        };
      }
      if (target === "typescript") {
        return {
          ok: true as const,
          code: generateTypeScriptFromJson(parsed.data, { rootName: rootClassName }),
        };
      }
      return {
        ok: true as const,
        code: generateSqlDdlFromJson(parsed.data, {
          tableName: rootClassName,
          dialect: sqlDialect,
        }),
      };
    } catch (err) {
      return { ok: false as const, error: String(err) };
    }
  }, [annotation, camelCase, filePath, jsonText, rootClassName, sqlDialect, style, target, useBigDecimal]);

  const handleCopy = async () => {
    if (!generated.ok) return;
    try {
      await navigator.clipboard?.writeText(generated.code);
      setCopied(true);
      onNotify?.(t("已复制到剪贴板"));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleExportFile = async (bindAsSchema = false) => {
    if (!generated.ok) return;
    const baseStem = (fileName ?? rootClassName ?? "model").replace(/\.[^.]+$/, "");
    const emittedJavaClass =
      generated.code.match(/^\s*public\s+(?:class|record)\s+([A-Za-z_$][A-Za-z0-9_$]*)/m)?.[1] ??
      (rootClassName || "RootDto");
    const extMap: Record<CodegenTarget, { ext: string; name: string; defaultName: string }> = {
      java: { ext: "java", name: "Java", defaultName: `${emittedJavaClass}.java` },
      schema: { ext: "json", name: "JSON Schema", defaultName: `${baseStem}.schema.json` },
      gdscript: { ext: "gd", name: "GDScript", defaultName: `${baseStem}.gd` },
      typescript: { ext: "ts", name: "TypeScript", defaultName: `${baseStem}.ts` },
      "sql-ddl": { ext: "sql", name: "SQL", defaultName: `${baseStem}_schema.sql` },
    };
    const meta = extMap[target];
    try {
      const saved = await saveExportedTextFile({
        title: t("导出生成代码"),
        defaultPath: meta.defaultName,
        filterName: meta.name,
        extensions: [meta.ext],
        content: generated.code,
      });
      if (saved) {
        if (bindAsSchema && target === "schema" && onBindSchemaPath) {
          onBindSchemaPath(saved);
          onNotify?.(t("已保存并绑定 Schema：{name}", { name: baseName(saved) }));
          onClose();
          return;
        }
        onNotify?.(t("已导出文件：{name}", { name: baseName(saved) }));
      }
    } catch (reason) {
      onNotify?.(t("导出失败：{reason}", { reason: String(reason) }));
    }
  };

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card java-codegen-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("生成代码与 Schema")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Code2 size={16} strokeWidth={2} />
            <h2>{t("生成代码与 Schema")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="csv-modal-tabs" role="tablist">
          {(
            [
              ["java", t("Java 实体类")],
              ["schema", "JSON Schema"],
              ["gdscript", "GDScript (Godot 4)"],
              ["typescript", "TypeScript"],
              ["sql-ddl", t("SQL 建表")],
            ] as Array<[CodegenTarget, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={target === id}
              className={`csv-modal-tab ${target === id ? "is-active" : ""}`}
              onClick={() => setTarget(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="java-codegen-controls">
          <label className="java-control-item">
            <span>{target === "sql-ddl" ? t("表名") : t("根类名")}</span>
            <input
              type="text"
              className="godot-select"
              value={rootClassName}
              onChange={(e) => setRootClassName(e.target.value)}
            />
          </label>

          {target === "java" && (
            <>
              <label className="java-control-item">
                <span>{t("代码风格")}</span>
                <select
                  className="godot-select"
                  value={style}
                  onChange={(e) => setStyle(e.target.value as JavaClassStyle)}
                >
                  <option value="lombok">Lombok @Data</option>
                  <option value="record">Java 17 record</option>
                  <option value="pojo">Plain POJO</option>
                </select>
              </label>

              <label className="java-control-item">
                <span>{t("序列化注解")}</span>
                <select
                  className="godot-select"
                  value={annotation}
                  onChange={(e) => setAnnotation(e.target.value as JavaAnnotationStyle)}
                >
                  <option value="fastjson2">Fastjson2 (@JSONField)</option>
                  <option value="fastjson">Fastjson (@JSONField)</option>
                  <option value="jackson">Jackson (@JsonProperty)</option>
                  <option value="none">{t("无注解")}</option>
                </select>
              </label>

              <label className="java-control-check">
                <input
                  type="checkbox"
                  checked={camelCase}
                  onChange={(e) => setCamelCase(e.target.checked)}
                />
                <span>{t("蛇形转驼峰")}</span>
              </label>

              <label className="java-control-check">
                <input
                  type="checkbox"
                  checked={useBigDecimal}
                  onChange={(e) => setUseBigDecimal(e.target.checked)}
                />
                <span>{t("小数用 BigDecimal")}</span>
              </label>
            </>
          )}

          {target === "sql-ddl" && (
            <label className="java-control-item">
              <span>{t("SQL 方言")}</span>
              <select
                className="godot-select"
                value={sqlDialect}
                onChange={(e) => setSqlDialect(e.target.value as SqlDdlDialect)}
              >
                <option value="mysql">MySQL</option>
                <option value="postgres">PostgreSQL</option>
              </select>
            </label>
          )}
        </div>

        {generated.ok ? (
          <pre className="java-codegen-output">
            <code>{generated.code}</code>
          </pre>
        ) : (
          <div className="json-embedded-error" role="alert">
            <span>{generated.error}</span>
          </div>
        )}

        <div className="json-embedded-footer">
          <span />
          <div className="json-embedded-footer-right">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
              {t("关闭")}
            </button>
            {target === "schema" && onBindSchemaPath && (
              <button
                type="button"
                className="btn btn-sm"
                disabled={!generated.ok}
                onClick={() => void handleExportFile(true)}
              >
                <FileCheck2 size={13.5} strokeWidth={1.9} />
                <span>{t("保存并绑定 Schema")}</span>
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm"
              disabled={!generated.ok}
              onClick={() => void handleExportFile(false)}
            >
              <Download size={13.5} strokeWidth={1.9} />
              <span>{t("导出文件…")}</span>
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!generated.ok}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={14} strokeWidth={2.2} /> : <Copy size={14} strokeWidth={1.9} />}
              <span>{copied ? t("已复制") : t("一键复制")}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
