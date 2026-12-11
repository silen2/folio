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
 * Returns the 0-based line index immediately after YAML frontmatter if present, else 0.
 */
export function findFrontmatterEndLine(lines: readonly string[]): number {
  if (lines[0]?.trim() !== "---") return 0;
  for (let i = 1; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (t === "---" || t === "...") {
      return i + 1;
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
