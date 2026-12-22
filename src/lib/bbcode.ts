/**
 * Unified Godot RichTextLabel BBCode parser and tag validator.
 * Shared by both godotLocalization.ts (JSON preview) and csvWorkbench.ts (CSV QA)
 * so game key prompts like [E], [Shift], [1] are never falsely flagged as unclosed BBCode.
 */

export type BbcodeNode =
  | { type: "text"; text: string }
  | { type: "var"; raw: string }
  | { type: "linebreak" }
  | { type: "hr" }
  | { type: "tab" }
  | { type: "tag"; tag: string; arg?: string; attrs?: string; children: BbcodeNode[] };

export const SUPPORTED_BBCODE_TAGS = new Set([
  "b",
  "i",
  "u",
  "s",
  "code",
  "color",
  "bgcolor",
  "fgcolor",
  "font",
  "font_size",
  "opentype_features",
  "outline_size",
  "outline_color",
  "center",
  "right",
  "left",
  "fill",
  "indent",
  "ul",
  "ol",
  "table",
  "cell",
  "shake",
  "wave",
  "tornado",
  "pulse",
  "fade",
  "rainbow",
  "url",
  "hint",
  "p",
  "dropcap",
  "lang",
  "img",
]);

export const BBCODE_SELF_CLOSING_TAGS = new Set([
  "lb",
  "rb",
  "br",
  "hr",
  "tab",
]);

export const BBCODE_EFFECT_TAGS = new Set([
  "shake",
  "wave",
  "tornado",
  "pulse",
  "fade",
  "rainbow",
]);

export const SAFE_CSS_COLOR_RE = /^(#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,24})$/;

/**
 * Strips recognized Godot RichTextLabel BBCode tags while preserving literal game key prompts
 * like `[Shift]`, `[E]`, `[1]` and mapping self-closing glyphs (`[lb]`->`[`, `[rb]`->`]`, `[br]`->`\n`, `[tab]`->`\t`).
 */
export function stripGodotBbcodeToPlainText(input: string): string {
  if (!input || !input.includes("[")) return input;
  return input.replace(
    /\[(\/?)([a-zA-Z_][a-zA-Z0-9_]*)(?:=[^\]\[]*|\s+[^\]\[]*)?\]/g,
    (whole, slash: string, rawTag: string) => {
      const tag = rawTag.toLowerCase();
      if (!slash && BBCODE_SELF_CLOSING_TAGS.has(tag)) {
        if (tag === "lb") return "[";
        if (tag === "rb") return "]";
        if (tag === "br") return "\n";
        if (tag === "tab") return "\t";
        return "";
      }
      if (SUPPORTED_BBCODE_TAGS.has(tag)) {
        return "";
      }
      return whole;
    },
  );
}

export function sanitizeBbcodeColor(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/^["']|["']$/g, "");
  return SAFE_CSS_COLOR_RE.test(cleaned) ? cleaned : undefined;
}

function tokenizeInlineText(text: string): BbcodeNode[] {
  const out: BbcodeNode[] = [];
  // Matches literal \n, actual newline, {var_name}, or %s / %d / %.2f
  const tokenRe = /(\\n|\r?\n|\{[A-Za-z0-9_.-]+\}|%(?:\.\d+)?[sdfx])/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIdx) {
      out.push({ type: "text", text: text.slice(lastIdx, match.index) });
    }
    const raw = match[0];
    if (raw === "\\n" || raw === "\n" || raw === "\r\n") {
      out.push({ type: "linebreak" });
    } else {
      out.push({ type: "var", raw });
    }
    lastIdx = match.index + raw.length;
  }

  if (lastIdx < text.length) {
    out.push({ type: "text", text: text.slice(lastIdx) });
  }
  return out;
}

export interface BbcodeParseResult {
  nodes: BbcodeNode[];
  errors: string[];
  hasBbcode: boolean;
}

export function parseGodotBbcode(input: string): BbcodeParseResult {
  const root: BbcodeNode[] = [];
  const stack: { tag: string; node: Extract<BbcodeNode, { type: "tag" }> }[] = [];
  const errors: string[] = [];
  let hasBbcode = false;

  const pushText = (chunk: string) => {
    if (!chunk) return;
    const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
    target.push(...tokenizeInlineText(chunk));
  };

  const tagRe = /\[(\/?)([a-zA-Z_][a-zA-Z0-9_]*)(?:=([^\]\[]*)|(\s+[^\]\[]*))?\]/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(input)) !== null) {
    const [full, slash, rawName, eqArg, spaceAttrs] = match;
    const tag = rawName.toLowerCase();
    const hasTrailingArgs = eqArg !== undefined || spaceAttrs !== undefined;

    if (BBCODE_SELF_CLOSING_TAGS.has(tag)) {
      if (slash) {
        hasBbcode = true;
        pushText(input.slice(lastIdx, match.index));
        lastIdx = match.index + full.length;
        errors.push(`Invalid closing tag [/${tag}]`);
        continue;
      }
      if (tag === "lb") {
        pushText(input.slice(lastIdx, match.index));
        pushText("[");
        lastIdx = match.index + full.length;
        hasBbcode = true;
      } else if (tag === "rb") {
        pushText(input.slice(lastIdx, match.index));
        pushText("]");
        lastIdx = match.index + full.length;
        hasBbcode = true;
      } else if (tag === "br") {
        pushText(input.slice(lastIdx, match.index));
        const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
        target.push({ type: "linebreak" });
        lastIdx = match.index + full.length;
        hasBbcode = true;
      } else if (tag === "hr") {
        pushText(input.slice(lastIdx, match.index));
        const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
        target.push({ type: "hr" });
        lastIdx = match.index + full.length;
        hasBbcode = true;
      } else if (tag === "tab") {
        pushText(input.slice(lastIdx, match.index));
        const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
        target.push({ type: "tab" });
        lastIdx = match.index + full.length;
        hasBbcode = true;
      }
      continue;
    }

    if (!SUPPORTED_BBCODE_TAGS.has(tag)) {
      continue;
    }

    hasBbcode = true;
    pushText(input.slice(lastIdx, match.index));
    lastIdx = match.index + full.length;

    if (slash && hasTrailingArgs) {
      errors.push(`Invalid closing tag ${full}`);
      continue;
    }
    if (!slash && eqArg !== undefined && !eqArg.trim()) {
      errors.push(`Empty argument in tag ${full}`);
      continue;
    }

    if (!slash) {
      const tagNode: Extract<BbcodeNode, { type: "tag" }> = {
        type: "tag",
        tag,
        arg: eqArg?.trim(),
        attrs: spaceAttrs?.trim(),
        children: [],
      };
      const target = stack.length > 0 ? stack[stack.length - 1].node.children : root;
      target.push(tagNode);
      stack.push({ tag, node: tagNode });
    } else {
      let foundIdx = -1;
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          foundIdx = i;
          break;
        }
      }
      if (foundIdx < 0) {
        errors.push(`Unmatched closing tag [/${tag}]`);
      } else {
        for (let i = stack.length - 1; i > foundIdx; i -= 1) {
          errors.push(`Unclosed tag [${stack[i].tag}] before [/${tag}]`);
        }
        stack.length = foundIdx;
      }
    }
  }

  if (lastIdx < input.length) {
    pushText(input.slice(lastIdx));
  }

  for (let i = stack.length - 1; i >= 0; i -= 1) {
    errors.push(`Unclosed tag [${stack[i].tag}]`);
  }

  return { nodes: root, errors, hasBbcode };
}

/**
 * Validates Godot BBCode tags in a localization cell string.
 * Only validates known Godot RichTextLabel BBCode tags (ignoring game prompts like [E], [Shift]).
 * Returns the first offending tag token (e.g. "[color]" or "[/b]") or null when valid.
 */
export function validateGodotBbcodeTags(text: string): string | null {
  if (!text.includes("[")) return null;
  const stack: string[] = [];
  const tokenRe = /\[(\/?)([a-zA-Z_][a-zA-Z0-9_]*)(?:=([^\]\[]*)|(\s+[^\]\[]*))?\]/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    const [full, slash, rawName, eqArg, spaceAttrs] = match;
    const isClose = slash === "/";
    const tag = rawName.toLowerCase();
    const hasTrailingArgs = eqArg !== undefined || spaceAttrs !== undefined;
    if (BBCODE_SELF_CLOSING_TAGS.has(tag)) {
      if (isClose) return `[/${tag}]`;
      continue;
    }
    if (!SUPPORTED_BBCODE_TAGS.has(tag)) continue;

    if (isClose && hasTrailingArgs) {
      return full;
    }
    if (!isClose && eqArg !== undefined && !eqArg.trim()) {
      return full;
    }

    if (!isClose) {
      stack.push(tag);
    } else {
      const top = stack.at(-1);
      if (top === tag) {
        stack.pop();
      } else {
        return `[/${tag}]`;
      }
    }
  }
  if (stack.length > 0) {
    return `[${stack[stack.length - 1]}]`;
  }
  return null;
}
