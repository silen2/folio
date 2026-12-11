/**
 * Single source of truth for Markdown frontmatter skipping, fenced code block
 * tracking, heading extraction, and heading slug generation.
 * Shared across MarkdownEditor, markdownKnowledge, markdownHelpers, and exportDoc
 * so TOC links, preview heading IDs, outline jumps, and HTML export anchors always match.
 */

export interface MarkdownHeadingItem {
  level: number;
  text: string;
  slug: string;
  line: number;
}

export interface FenceState {
  inFence: boolean;
  char: "" | "`" | "~";
  length: number;
}

export function createFenceState(): FenceState {
  return { inFence: false, char: "", length: 0 };
}

/**
 * Updates fenced code block state per CommonMark rules (closing fence must match
 * fence char and have at least as many characters, with only optional trailing whitespace).
 * Returns true if this line opened or closed a fence.
 */
export function updateFenceState(line: string, state: FenceState): boolean {
  const trimmed = line.trim();
  if (!state.inFence) {
    const open = trimmed.match(/^(`{3,}|~{3,})/);
    if (open) {
      const ch = open[1][0] as "`" | "~";
      // Backtick info strings cannot contain backticks in CommonMark
      if (ch === "`" && trimmed.slice(open[1].length).includes("`")) {
        return false;
      }
      state.inFence = true;
      state.char = ch;
      state.length = open[1].length;
      return true;
    }
    return false;
  }

  const closeRe = state.char === "`" ? /^(`{3,})\s*$/ : /^(~{3,})\s*$/;
  const close = trimmed.match(closeRe);
  if (close && close[1].length >= state.length) {
    state.inFence = false;
    state.char = "";
    state.length = 0;
    return true;
  }
  return false;
}

/**
 * Returns the 0-based line index immediately after valid YAML frontmatter if present, else 0.
 * Validates that at least one YAML `key:` line exists before closing `---`/`...` so leading
 * horizontal rules (`---\n- [ ] task\n---`) are not mistakenly treated as frontmatter.
 */
export function findFrontmatterEndLine(lines: readonly string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  let hasYamlKey = false;
  for (let i = 1; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t === "---" || t === "...") {
      return hasYamlKey ? i + 1 : 0;
    }
    if (!t || t.startsWith("#")) continue;
    if (/^[A-Za-z0-9_.\-\u4e00-\u9fa5]+\s*:/.test(t)) {
      hasYamlKey = true;
    }
  }
  return 0;
}

/**
 * Strips inline Markdown syntax (links, emphasis, code spans) to produce clean heading plain text.
 */
export function stripMarkdownHeadingInline(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^|\]]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim();
}

/**
 * Deterministic, Unicode-friendly heading slugifier.
 * Matches GitHub/VitePress-style anchor generation consistently across TOC, preview, and HTML export.
 */
export function slugifyHeading(text: string): string {
  return stripMarkdownHeadingInline(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Tracks duplicate heading slugs in document order (`setup`, `setup-1`, `setup-2`)
 * so identical heading texts still resolve to unique IDs.
 */
export function createSlugAllocator(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = slugifyHeading(text) || "section";
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

/**
 * Extracts ATX headings (`#` .. `######`) outside YAML frontmatter and fenced code blocks.
 * Per CommonMark, optional closing `#` sequence must be preceded by whitespace so `## C#` stays `C#`.
 */
export function extractMarkdownHeadingsCore(markdown: string): MarkdownHeadingItem[] {
  const lines = markdown.split(/\r?\n/);
  const headings: MarkdownHeadingItem[] = [];
  const fence = createFenceState();
  const allocSlug = createSlugAllocator();
  const startLine = findFrontmatterEndLine(lines);

  for (let i = startLine; i < lines.length; i += 1) {
    const raw = lines[i];
    if (updateFenceState(raw, fence)) continue;
    if (fence.inFence) continue;

    // CommonMark ATX heading: up to 3 leading spaces, 1-6 '#', whitespace, content, optional space + closing '#'s
    const m = raw.match(/^\s{0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/);
    if (m) {
      const text = m[2].trim();
      if (!text) continue;
      headings.push({
        level: m[1].length,
        text,
        slug: allocSlug(text),
        line: i + 1,
      });
    }
  }
  return headings;
}

export interface ScrollLineAnchor {
  line: number;
  top: number;
}

export function sanitizeImageSubdir(raw?: string): string {
  if (!raw) return "assets";
  const segments = raw
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.?\//, "")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => s && s !== "." && s !== ".." && !/[<>:"|?*]/.test(s));
  return segments.length > 0 ? segments.join("/") : "assets";
}

export function interpolateScrollAnchor(
  anchors: ScrollLineAnchor[],
  targetLine: number,
  maxLine: number,
  maxScrollTop: number,
): number {
  if (maxScrollTop <= 0 || maxLine <= 1) return 0;
  const clampedLine = Math.max(1, Math.min(targetLine, maxLine));
  if (anchors.length === 0) {
    return ((clampedLine - 1) / Math.max(1, maxLine - 1)) * maxScrollTop;
  }

  let prev: ScrollLineAnchor = { line: 1, top: 0 };
  let next: ScrollLineAnchor = { line: maxLine, top: maxScrollTop };

  for (const anchor of anchors) {
    if (anchor.line <= clampedLine && anchor.line >= prev.line) {
      prev = anchor;
    }
    if (anchor.line >= clampedLine && anchor.line <= next.line) {
      next = anchor;
      break;
    }
  }

  if (next.line <= prev.line) {
    return Math.max(0, Math.min(maxScrollTop, prev.top));
  }
  const ratio = (clampedLine - prev.line) / (next.line - prev.line);
  return Math.max(0, Math.min(maxScrollTop, prev.top + ratio * (next.top - prev.top)));
}

export function interpolateReverseScrollLine(
  anchors: ScrollLineAnchor[],
  targetScrollTop: number,
  maxLine: number,
  maxScrollTop: number,
): number {
  if (maxScrollTop <= 0 || maxLine <= 1) return 1;
  const clampedTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
  if (anchors.length === 0) {
    return 1 + (clampedTop / maxScrollTop) * (maxLine - 1);
  }

  let prev: ScrollLineAnchor = { line: 1, top: 0 };
  let next: ScrollLineAnchor = { line: maxLine, top: maxScrollTop };

  for (const anchor of anchors) {
    if (anchor.top <= clampedTop && anchor.top >= prev.top) {
      prev = anchor;
    }
    if (anchor.top >= clampedTop && anchor.top <= next.top) {
      next = anchor;
      break;
    }
  }

  if (next.top <= prev.top) {
    return Math.max(1, Math.min(maxLine, prev.line));
  }
  const ratio = (clampedTop - prev.top) / (next.top - prev.top);
  return Math.max(1, Math.min(maxLine, prev.line + ratio * (next.line - prev.line)));
}
