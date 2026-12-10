import { useMemo, useState } from "react";
import { Check, Code2, Copy, X } from "lucide-react";
import type { Translator } from "../../lib/i18n";
import {
  generateJavaFromJson,
  toPascalCase,
  type JavaAnnotationStyle,
  type JavaClassStyle,
} from "../../lib/javaJsonTools";
import { Modal } from "../overlays/Modal";

export interface JavaCodegenModalProps {
  jsonText: string;
  fileName?: string;
  onNotify?: (message: string) => void;
  onClose: () => void;
  t: Translator;
}

export function JavaCodegenModal({
  jsonText,
  fileName,
  onNotify,
  onClose,
  t,
}: JavaCodegenModalProps) {
  const [rootClassName, setRootClassName] = useState(() =>
    fileName ? toPascalCase(fileName) : "RootDto",
  );
  const [style, setStyle] = useState<JavaClassStyle>("lombok");
  const [annotation, setAnnotation] = useState<JavaAnnotationStyle>("fastjson2");
  const [camelCase, setCamelCase] = useState(true);
  const [useBigDecimal, setUseBigDecimal] = useState(true);
  const [copied, setCopied] = useState(false);

  const generated = useMemo(() => {
    try {
      return {
        ok: true as const,
        code: generateJavaFromJson(jsonText, {
          rootClassName,
          style,
          annotation,
          camelCase,
          useBigDecimalForDecimals: useBigDecimal,
        }),
      };
    } catch (err) {
      return { ok: false as const, error: String(err) };
    }
  }, [annotation, camelCase, jsonText, rootClassName, style, useBigDecimal]);

  const handleCopy = async () => {
    if (!generated.ok) return;
    try {
      await navigator.clipboard?.writeText(generated.code);
      setCopied(true);
      onNotify?.(t("已复制 Java 代码"));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  return (
    <Modal onClose={onClose}>
      <div
        className="dialog-card java-codegen-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("生成 Java 实体类")}
      >
        <div className="dialog-header">
          <div className="json-embedded-title">
            <Code2 size={16} strokeWidth={2} />
            <h2>{t("生成 Java 实体类")}</h2>
          </div>
          <button type="button" className="icon-btn" aria-label={t("关闭")} onClick={onClose}>
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="java-codegen-controls">
          <label className="java-control-item">
            <span>{t("根类名")}</span>
            <input
              type="text"
              className="godot-select"
              value={rootClassName}
              onChange={(e) => setRootClassName(e.target.value)}
            />
          </label>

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
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!generated.ok}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={13} strokeWidth={2.2} /> : <Copy size={13} strokeWidth={1.9} />}
              <span>{copied ? t("已复制") : t("复制 Java 代码")}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
