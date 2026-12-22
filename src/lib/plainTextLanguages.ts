import { HighlightStyle, StreamLanguage, type StringStream, syntaxHighlighting } from "@codemirror/language";
import { EditorSelection, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { ResolvedTheme } from "../types/workspace";
import type { TextSyntaxFlavor } from "./paths";

const SQL_KEYWORDS = new Set([
  "select", "from", "where", "join", "inner", "left", "right", "full", "outer", "cross",
  "on", "as", "and", "or", "not", "in", "is", "null", "true", "false", "exists", "between",
  "like", "ilike", "group", "order", "by", "having", "limit", "offset", "distinct", "union",
  "all", "insert", "into", "values", "update", "set", "delete", "create", "alter", "drop",
  "truncate", "table", "index", "view", "database", "schema", "primary", "foreign", "key",
  "references", "unique", "default", "constraint", "check", "auto_increment", "not", "if",
  "case", "when", "then", "else", "end", "cast", "coalesce", "count", "sum", "avg", "min",
  "max", "begin", "commit", "rollback", "transaction", "explain", "analyze", "with", "asc",
  "desc", "returning", "conflict", "duplicate", "replace", "use", "show", "describe",
]);

const SQL_TYPES = new Set([
  "int", "integer", "bigint", "smallint", "tinyint", "decimal", "numeric", "float", "double",
  "varchar", "char", "text", "longtext", "mediumtext", "blob", "boolean", "bool", "date",
  "datetime", "timestamp", "time", "json", "jsonb", "uuid",
]);

const logStreamLanguage = StreamLanguage.define({
  name: "folio-log",
  token(stream) {
    if (stream.sol()) {
      // Java / stack trace lines: `    at com.example.Foo.bar(Foo.java:42)`
      if (stream.match(/^\s+at\s+\S+/)) return "comment";
      if (stream.match(/^Caused by:/)) return "invalid";
    }
    if (stream.eatSpace()) return null;

    // Timestamps: 2026-12-11 20:15:01.123 or 2026-12-11T20:15:01Z or 20:15:01.123
    if (
      stream.match(/^\d{4}[-/]\d{2}[-/]\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,6})?(?:Z|[+-]\d{2}:?\d{2})?)?/) ||
      stream.match(/^\d{2}:\d{2}:\d{2}(?:[.,]\d{1,6})?/)
    ) {
      return "meta";
    }

    // Severity levels
    if (stream.match(/^(?:FATAL|ERROR|SEVERE|CRITICAL|EXCEPTION|PANIC)\b/)) return "invalid";
    if (stream.match(/^(?:WARN|WARNING)\b/)) return "keyword";
    if (stream.match(/^(?:INFO|NOTICE|OK|SUCCESS)\b/)) return "atom";
    if (stream.match(/^(?:DEBUG|TRACE|FINE|FINER|FINEST|VERBOSE)\b/)) return "comment";

    // URLs
    if (stream.match(/^https?:\/\/[^\s"'<>)\]]+/)) return "link";

    // Quoted strings
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'(?:[^'\\]|\\.)*'/)) {
      return "string";
    }

    // IPv4 / port
    if (stream.match(/^\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/)) return "number";

    // Key=Value prefix inside log lines
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_.-]*(?==)/)) return "propertyName";

    // Numbers / durations / HTTP statuses
    if (stream.match(/^\b\d+(?:\.\d+)?(?:ms|s|us|ns|KB|MB|GB|%)?\b/)) return "number";

    // Bracketed logger/thread tag
    if (stream.match(/^\[[^\]]{1,48}\]/)) return "tagName";

    stream.next();
    return null;
  },
});

interface IniState {
  afterEq: boolean;
}

const iniStreamLanguage = StreamLanguage.define<IniState>({
  name: "folio-ini",
  startState() {
    return { afterEq: false };
  },
  token(stream, state) {
    if (stream.sol()) {
      state.afterEq = false;
      stream.eatSpace();
      if (stream.peek() === "#" || stream.peek() === ";") {
        stream.skipToEnd();
        return "comment";
      }
      if (stream.match(/^\[[^\]\r\n]+\]/)) {
        return "heading";
      }
      if (stream.match(/^[^=:\r\n]+(?=[=:])/)) {
        return "propertyName";
      }
    }
    if (stream.eatSpace()) return null;
    if (!state.afterEq && (stream.eat("=") || stream.eat(":"))) {
      state.afterEq = true;
      return "operator";
    }
    if (stream.match(/^\\u[0-9a-fA-F]{4}/)) return "escape";
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'(?:[^'\\]|\\.)*'/)) {
      return "string";
    }
    if (state.afterEq) {
      if (stream.match(/^(?:true|false|yes|no|on|off|null)\b/i)) return "bool";
      if (stream.match(/^-?\d+(?:\.\d+)?\b/)) return "number";
      if (stream.match(/^https?:\/\/[^\s"'<>]+/)) return "link";
      if (stream.peek() === "#" || stream.peek() === ";") {
        stream.skipToEnd();
        return "comment";
      }
    }
    stream.next();
    return null;
  },
});

interface SqlState {
  inBlockComment: boolean;
}

const sqlStreamLanguage = StreamLanguage.define<SqlState>({
  name: "folio-sql",
  startState() {
    return { inBlockComment: false };
  },
  token(stream, state) {
    if (state.inBlockComment) {
      if (stream.match(/^[\s\S]*?\*\//)) {
        state.inBlockComment = false;
      } else {
        stream.skipToEnd();
      }
      return "comment";
    }
    if (stream.eatSpace()) return null;
    if (stream.match(/^--.*/)) return "comment";
    if (stream.match(/^\/\*/)) {
      state.inBlockComment = true;
      return "comment";
    }
    if (stream.match(/^'(?:''|[^'])*'/)) return "string";
    if (stream.match(/^`[^`]*`/) || stream.match(/^"[^"]*"/)) return "propertyName";
    if (stream.match(/^-?\d+(?:\.\d+)?\b/)) return "number";
    if (stream.match(/^[A-Za-z_][A-Za-z0-9_$]*/)) {
      const lower = stream.current().toLowerCase();
      if (SQL_KEYWORDS.has(lower)) return "keyword";
      if (SQL_TYPES.has(lower)) return "typeName";
      return null;
    }
    if (stream.match(/^[=<>!+\-*/,;()]+/)) return "operator";
    stream.next();
    return null;
  },
});

interface YamlState {
  afterColon: boolean;
  afterSeqDash: boolean;
}

const yamlStreamLanguage = StreamLanguage.define<YamlState>({
  name: "folio-yaml",
  startState() {
    return { afterColon: false, afterSeqDash: false };
  },
  token(stream, state) {
    if (stream.sol()) {
      state.afterColon = false;
      state.afterSeqDash = false;
      stream.eatSpace();
      if (stream.match(/^(?:---|\.\.\.)(?=\s|$)/)) return "meta";
      if (stream.peek() === "#") {
        stream.skipToEnd();
        return "comment";
      }
      if (stream.match(/^-\s+/)) {
        state.afterSeqDash = true;
        return "operator";
      }
      if (stream.match(/^(?:"(?:[^"\\]|\\.)*"|'(?:''|[^'])*'|[^:#\r\n]+?)(?=:(?:\s|$))/)) {
        return "propertyName";
      }
    }
    if (state.afterSeqDash) {
      state.afterSeqDash = false;
      if (stream.match(/^(?:"(?:[^"\\]|\\.)*"|'(?:''|[^'])*'|[^:#\r\n]+?)(?=:(?:\s|$))/)) {
        return "propertyName";
      }
    }
    if (stream.eatSpace()) return null;
    const prevCh = stream.pos > 0 ? stream.string[stream.pos - 1] : "";
    if (stream.peek() === "#" && (!prevCh || /\s/.test(prevCh))) {
      stream.skipToEnd();
      return "comment";
    }
    if (!state.afterColon && stream.eat(":")) {
      state.afterColon = true;
      return "operator";
    }
    if (stream.match(/^[&*][A-Za-z0-9_.-]+/) || stream.match(/^!![A-Za-z0-9_/:.-]+/)) {
      return "atom";
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'(?:''|[^'])*'/)) {
      return "string";
    }
    const atTokenBoundary = !prevCh || /[\s,:\[{]/.test(prevCh);
    if (atTokenBoundary) {
      if (stream.match(/^(?:true|false|yes|no|on|off|null|~)(?=$|\s|[,\]}])/i)) {
        return "bool";
      }
      if (stream.match(/^-?(?:0x[0-9a-fA-F]+|0o[0-7]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?=$|\s|[,\]}])/)) {
        return "number";
      }
      if (stream.match(/^https?:\/\/[^\s"'<>]+/)) return "link";
    }
    if (stream.match(/^[[\]{},|>]/)) return "operator";
    stream.next();
    return null;
  },
});

interface TomlState {
  multiline: '"""' | "'''" | null;
  afterEq: boolean;
}

function consumeTomlMultilineChunk(stream: StringStream, state: TomlState): void {
  const delim = state.multiline;
  if (!delim) return;
  const qChar = delim[0];
  while (!stream.eol()) {
    if (delim === '"""' && stream.peek() === "\\") {
      stream.next();
      if (!stream.eol()) stream.next();
      continue;
    }
    if (stream.match(delim)) {
      let extra = 0;
      while (extra < 2 && stream.peek() === qChar) {
        stream.next();
        extra += 1;
      }
      state.multiline = null;
      return;
    }
    stream.next();
  }
}

const tomlStreamLanguage = StreamLanguage.define<TomlState>({
  name: "folio-toml",
  startState() {
    return { multiline: null, afterEq: false };
  },
  token(stream, state) {
    if (state.multiline) {
      consumeTomlMultilineChunk(stream, state);
      return "string";
    }
    if (stream.sol()) {
      state.afterEq = false;
      stream.eatSpace();
      if (stream.peek() === "#") {
        stream.skipToEnd();
        return "comment";
      }
      if (
        stream.match(/^\[\[(?:[^\]"'\r\n]|"(?:[^"\\]|\\.)*"|'[^']*')+\]\]/) ||
        stream.match(/^\[(?:[^\]"'\r\n]|"(?:[^"\\]|\\.)*"|'[^']*')+\]/)
      ) {
        return "heading";
      }
      if (
        stream.match(
          /^(?:(?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+)(?:\s*\.\s*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_-]+))*)(?=\s*=)/,
        )
      ) {
        return "propertyName";
      }
    }
    if (stream.eatSpace()) return null;
    if (stream.peek() === "#") {
      stream.skipToEnd();
      return "comment";
    }
    if (!state.afterEq && stream.eat("=")) {
      state.afterEq = true;
      return "operator";
    }
    if (stream.match(/^"""/)) {
      state.multiline = '"""';
      consumeTomlMultilineChunk(stream, state);
      return "string";
    }
    if (stream.match(/^'''/)) {
      state.multiline = "'''";
      consumeTomlMultilineChunk(stream, state);
      return "string";
    }
    if (stream.match(/^"(?:[^"\\]|\\.)*"/) || stream.match(/^'[^']*'/)) {
      return "string";
    }
    if (stream.match(/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?/)) {
      return "meta";
    }
    if (stream.match(/^(?:true|false)\b/)) return "bool";
    if (stream.match(/^[+-]?(?:0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d[\d_]*)?|inf|nan)\b/)) {
      return "number";
    }
    if (stream.match(/^[[\]{},=]/)) return "operator";
    stream.next();
    return null;
  },
});

interface XmlState {
  mode: "text" | "tag" | "comment" | "cdata" | "doctype" | "doctype-comment";
  attrQuote: '"' | "'" | null;
  doctypeDepth: number;
}

const xmlStreamLanguage = StreamLanguage.define<XmlState>({
  name: "folio-xml",
  startState() {
    return { mode: "text", attrQuote: null, doctypeDepth: 0 };
  },
  token(stream, state) {
    if (state.mode === "comment") {
      if (stream.match(/^[\s\S]*?-->/)) {
        state.mode = "text";
      } else {
        stream.skipToEnd();
      }
      return "comment";
    }
    if (state.mode === "cdata") {
      if (stream.match(/^[\s\S]*?\]\]>/)) {
        state.mode = "text";
      } else {
        stream.skipToEnd();
      }
      return "string";
    }
    if (state.mode === "doctype") {
      if (state.attrQuote) {
        while (!stream.eol()) {
          if (stream.next() === state.attrQuote) {
            state.attrQuote = null;
            break;
          }
        }
        return "string";
      }
      if (stream.eatSpace()) return null;
      if (stream.match(/^<!--/)) {
        if (!stream.match(/^[\s\S]*?-->/)) {
          state.mode = "doctype-comment";
          stream.skipToEnd();
        }
        return "comment";
      }
      const ch = stream.peek();
      if (ch === '"' || ch === "'") {
        state.attrQuote = stream.next() as '"' | "'";
        while (!stream.eol()) {
          if (stream.next() === state.attrQuote) {
            state.attrQuote = null;
            break;
          }
        }
        return "string";
      }
      if (ch === "[") {
        stream.next();
        state.doctypeDepth += 1;
        return "operator";
      }
      if (ch === "]") {
        stream.next();
        state.doctypeDepth = Math.max(0, state.doctypeDepth - 1);
        return "operator";
      }
      if (ch === ">") {
        stream.next();
        if (state.doctypeDepth === 0) {
          state.mode = "text";
        }
        return "operator";
      }
      if (stream.match(/^<![A-Za-z]+/)) return "meta";
      stream.next();
      return "meta";
    }
    if (state.mode === "doctype-comment") {
      if (stream.match(/^[\s\S]*?-->/)) {
        state.mode = "doctype";
      } else {
        stream.skipToEnd();
      }
      return "comment";
    }
    if (state.mode === "tag") {
      if (state.attrQuote) {
        while (!stream.eol()) {
          if (stream.next() === state.attrQuote) {
            state.attrQuote = null;
            break;
          }
        }
        return "string";
      }
      if (stream.eatSpace()) return null;
      if (stream.match(/^(?:\/>|\?>|>)/)) {
        state.mode = "text";
        return "operator";
      }
      const ch = stream.peek();
      if (ch === '"' || ch === "'") {
        state.attrQuote = stream.next() as '"' | "'";
        while (!stream.eol()) {
          if (stream.next() === state.attrQuote) {
            state.attrQuote = null;
            break;
          }
        }
        return "string";
      }
      if (stream.eat("=")) return "operator";
      if (stream.match(/^[\p{L}_:][\p{L}\p{N}_:.-]*/u)) return "propertyName";
      stream.next();
      return null;
    }

    if (stream.match(/^<!--/)) {
      if (!stream.match(/^[\s\S]*?-->/)) {
        state.mode = "comment";
        stream.skipToEnd();
      }
      return "comment";
    }
    if (stream.match(/^<!\[CDATA\[/)) {
      if (!stream.match(/^[\s\S]*?\]\]>/)) {
        state.mode = "cdata";
        stream.skipToEnd();
      }
      return "string";
    }
    if (stream.match(/^<\?[\w:.-]+/)) {
      state.mode = "tag";
      return "meta";
    }
    if (stream.match(/^<![A-Za-z]+/)) {
      state.mode = "doctype";
      state.doctypeDepth = 0;
      return "meta";
    }
    if (stream.match(/^<\/?[\p{L}_:][\p{L}\p{N}_:.-]*/u)) {
      state.mode = "tag";
      return "tagName";
    }
    if (stream.match(/^&(?:#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]+);/)) {
      return "escape";
    }
    stream.next();
    return null;
  },
});

export function getPlainTextLanguageExtension(
  flavor: Exclude<TextSyntaxFlavor, "auto">,
): Extension[] {
  if (flavor === "log") return [logStreamLanguage];
  if (flavor === "ini") return [iniStreamLanguage];
  if (flavor === "sql") return [sqlStreamLanguage];
  if (flavor === "yaml") return [yamlStreamLanguage];
  if (flavor === "toml") return [tomlStreamLanguage];
  if (flavor === "xml") return [xmlStreamLanguage];
  return [];
}

export function buildPlainTextHighlightExtension(theme: ResolvedTheme): Extension {
  const isDark = theme === "dark";
  const isPaper = theme === "paper";
  const style = HighlightStyle.define([
    {
      tag: tags.invalid,
      color: isDark ? "#f87171" : "#dc2626",
      fontWeight: "650",
    },
    {
      tag: tags.keyword,
      color: isDark ? "#fbbf24" : isPaper ? "#b45309" : "#d97706",
      fontWeight: "600",
    },
    {
      tag: tags.atom,
      color: isDark ? "#60a5fa" : "#2563eb",
      fontWeight: "600",
    },
    {
      tag: tags.comment,
      color: isDark ? "#64748b" : "#8b949e",
      fontStyle: "italic",
    },
    {
      tag: tags.meta,
      color: isDark ? "#2dd4bf" : "#0f766e",
    },
    {
      tag: tags.heading,
      color: isDark ? "#c084fc" : "#7c3aed",
      fontWeight: "700",
    },
    {
      tag: tags.propertyName,
      color: isDark ? "#93c5fd" : "#1d4ed8",
      fontWeight: "550",
    },
    {
      tag: tags.typeName,
      color: isDark ? "#38bdf8" : "#0369a1",
      fontWeight: "600",
    },
    {
      tag: tags.string,
      color: isDark ? "#86efac" : "#15803d",
    },
    {
      tag: tags.number,
      color: isDark ? "#fdba74" : "#c2410c",
    },
    {
      tag: tags.bool,
      color: isDark ? "#c4b5fd" : "#6d28d9",
      fontWeight: "600",
    },
    {
      tag: tags.tagName,
      color: isDark ? "#a78bfa" : "#6d28d9",
    },
    {
      tag: tags.escape,
      color: isDark ? "#f472b6" : "#be185d",
      fontWeight: "600",
    },
    {
      tag: tags.link,
      color: isDark ? "#60a5fa" : "#2563eb",
      textDecoration: "underline",
    },
    {
      tag: tags.operator,
      color: isDark ? "#94a3b8" : "#64748b",
    },
  ]);
  return syntaxHighlighting(style);
}

/**
 * Multi-cursor `Ctrl+D` (Select Next Occurrence), implemented directly on
 * `@codemirror/state` so we have zero dependency on `@codemirror/search`.
 */
export function selectNextOccurrence(view: EditorView): boolean {
  const { state } = view;
  const { selection, doc } = state;

  // If the primary selection is empty, select the word at the cursor first.
  if (selection.ranges.length === 1 && selection.main.empty) {
    const word = state.wordAt(selection.main.head);
    if (!word) return false;
    view.dispatch({
      selection: EditorSelection.range(word.from, word.to),
      scrollIntoView: true,
    });
    return true;
  }

  const primary = selection.main;
  const needle = doc.sliceString(primary.from, primary.to);
  if (!needle) return false;

  const fullText = doc.toString();
  const lastRange = selection.ranges[selection.ranges.length - 1];

  const overlapsExisting = (from: number, to: number): boolean =>
    selection.ranges.some((r) => r.from < to && from < r.to);

  const findAfter = (startAt: number, limit: number): number => {
    let idx = fullText.indexOf(needle, startAt);
    while (idx !== -1 && idx + needle.length <= limit) {
      const end = idx + needle.length;
      if (!overlapsExisting(idx, end)) {
        return idx;
      }
      idx = fullText.indexOf(needle, idx + 1);
    }
    return -1;
  };

  let nextIdx = findAfter(lastRange.to, fullText.length);
  if (nextIdx === -1) {
    nextIdx = findAfter(0, lastRange.from);
  }
  if (nextIdx === -1) return false;

  const nextRange = EditorSelection.range(nextIdx, nextIdx + needle.length);
  const ranges = [...selection.ranges, nextRange];
  view.dispatch({
    selection: EditorSelection.create(ranges, ranges.length - 1),
    scrollIntoView: true,
  });
  return true;
}
