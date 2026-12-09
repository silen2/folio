import { useMemo, type RefObject } from "react";
import { Download } from "lucide-react";
import CodeMirror, {
  oneDarkHighlightStyle,
  type ReactCodeMirrorRef,
} from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";
import {
  bracketMatching,
  defaultHighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
} from "@codemirror/view";
import type { JsonTransform, ResolvedTheme } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";

export interface JsonEditorProps {
  value: string;
  resolvedTheme: ResolvedTheme;
  onChange: (value: string) => void;
  onAction: (action: JsonTransform) => void;
  onExportCsv?: () => void;
  editorRef: RefObject<ReactCodeMirrorRef>;
  t: Translator;
}

const BRACKET_PALETTE_COUNT = 6;

const rainbowBracketsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = this.buildDecorations(view);
    }

    update(update: { docChanged: boolean; view: EditorView }) {
      if (update.docChanged) {
        this.decorations = this.buildDecorations(update.view);
      }
    }

    private buildDecorations(view: EditorView): DecorationSet {
      const stack: { bracket: string; pos: number }[] = [];
      const ranges: { from: number; to: number; depth: number }[] = [];
      const text = view.state.doc.toString();
      let inString = false;
      let escaped = false;

      for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === "\\") escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') {
          inString = true;
          continue;
        }
        if (ch === "{" || ch === "[") {
          stack.push({ bracket: ch, pos: i });
          continue;
        }
        const expected = ch === "}" ? "{" : ch === "]" ? "[" : undefined;
        if (!expected) continue;
        const opening = stack.at(-1);
        if (!opening || opening.bracket !== expected) continue;
        stack.pop();
        const depth = stack.length % BRACKET_PALETTE_COUNT;
        ranges.push({ from: opening.pos, to: opening.pos + 1, depth });
        ranges.push({ from: i, to: i + 1, depth });
      }

      const builder = new RangeSetBuilder<Decoration>();
      ranges
        .sort((a, b) => a.from - b.from)
        .forEach((r) => {
          builder.add(
            r.from,
            r.to,
            Decoration.mark({ class: `cm-rainbow-bracket-${r.depth}` }),
          );
        });
      return builder.finish();
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

const darkChromeTheme = EditorView.theme({}, { dark: true });
const lightChromeTheme = EditorView.theme({}, { dark: false });

export function JsonEditor({
  value,
  resolvedTheme,
  onChange,
  onAction,
  onExportCsv,
  editorRef,
  t,
}: JsonEditorProps) {
  const extensions = useMemo(() => {
    const isDark = resolvedTheme === "dark";
    return [
      json(),
      bracketMatching(),
      rainbowBracketsPlugin,
      isDark ? darkChromeTheme : lightChromeTheme,
      syntaxHighlighting(isDark ? oneDarkHighlightStyle : defaultHighlightStyle),
    ];
  }, [resolvedTheme]);

  return (
    <div className="json-tree-wrapper">
      <div className="csv-filter-bar" role="toolbar" aria-label={t("JSON 工具")}>
        <div className="tool-group">
          <button
            type="button"
            className="tool-btn"
            title={t("格式化 JSON")}
            onClick={() => onAction("format")}
          >
            {t("格式化")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("压缩 JSON")}
            onClick={() => onAction("minify")}
          >
            {t("压缩")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("转义 JSON 文本")}
            onClick={() => onAction("escape")}
          >
            {t("转义")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("去转义 JSON 文本")}
            onClick={() => onAction("unescape")}
          >
            {t("去转义")}
          </button>
          <button
            type="button"
            className="tool-btn"
            title={t("校验 JSON 格式")}
            onClick={() => onAction("validate")}
          >
            {t("校验")}
          </button>
          {onExportCsv && (
            <>
              <span className="topbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="tool-btn"
                title={t("将当前 JSON 转换为 CSV 表格导出")}
                onClick={onExportCsv}
              >
                <Download size={13} strokeWidth={1.9} />
                <span>{t("导出 CSV")}</span>
              </button>
            </>
          )}
        </div>
      </div>
      <div className="json-stage">
        <CodeMirror
          ref={editorRef}
          value={value}
          height="100%"
          theme="none"
          extensions={extensions}
          onChange={onChange}
          basicSetup={{
            lineNumbers: true,
            foldGutter: true,
            highlightActiveLine: true,
            highlightActiveLineGutter: true,
            autocompletion: false,
          }}
        />
      </div>
    </div>
  );
}
