import { createFenceState, findFrontmatterEndLine, updateFenceState } from "./markdownCore";

export interface PanguResult {
  text: string;
  changes: number;
  changed: boolean;
}

const CJK =
  "[\\u2e80-\\u2eff\\u2f00-\\u2fdf\\u3040-\\u309f\\u30a0-\\u30ff\\u3100-\\u312f\\u3200-\\u32ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff]";

const CJK_BEFORE_ANS = new RegExp(`(${CJK})([A-Za-z0-9])`, "g");
const ANS_BEFORE_CJK = new RegExp(`([A-Za-z0-9%])(${CJK})`, "g");
const CJK_BEFORE_OPEN_PAREN = new RegExp(`(${CJK})(\\([A-Za-z0-9])`, "g");
const CLOSE_PAREN_BEFORE_CJK = new RegExp(`([A-Za-z0-9%]\\))(${CJK})`, "g");

function spacePlainSegment(segment: string): { text: string; changes: number } {
  let changes = 0;
  let out = segment;

  const apply = (pattern: RegExp) => {
    out = out.replace(pattern, (_match, left: string, right: string) => {
      changes += 1;
      return `${left} ${right}`;
    });
  };

  apply(CJK_BEFORE_ANS);
  apply(ANS_BEFORE_CJK);
  apply(CJK_BEFORE_OPEN_PAREN);
  apply(CLOSE_PAREN_BEFORE_CJK);

  return { text: out, changes };
}

// Inline protected constructs inside link labels (code spans, math, bare URLs, raw HTML)
const INLINE_LABEL_RE =
  /(`+)([\s\S]*?)\1|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$|<https?:\/\/[^>\s]+>|https?:\/\/(?:\([^()\s]*\)|[^\s)>\]])+|mailto:[^\s)>\]]+|<\/?[A-Za-z][^>\n]*>/g;

function spaceLabelSegment(label: string): { text: string; changes: number } {
  let result = "";
  let totalChanges = 0;
  let cursor = 0;

  INLINE_LABEL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_LABEL_RE.exec(label)) !== null) {
    if (match.index > cursor) {
      const spaced = spacePlainSegment(label.slice(cursor, match.index));
      result += spaced.text;
      totalChanges += spaced.changes;
    }
    result += match[0];
    cursor = match.index + match[0].length;
  }

  if (cursor < label.length) {
    const spaced = spacePlainSegment(label.slice(cursor));
    result += spaced.text;
    totalChanges += spaced.changes;
  }

  return { text: result, changes: totalChanges };
}

// Inline protected constructs in Markdown:
// 1. Inline code spans (`code` or ``code``)
// 2. Inline KaTeX math ($...$)
// 3. WikiLinks ([[Doc#Heading|Alias]]) & GFM Footnote refs/defs ([^id])
// 4. Linked Markdown images ([![alt](imgUrl)](linkUrl)) -> format inner alt, protect both URLs
// 5. Markdown images / links (![alt](url) or [label](url)) -> format label preserving code/math, protect url (incl. balanced parens)
// 6. Autolinks & bare URLs / emails
// 7. Raw HTML tags (<tag ...>)
const INLINE_TOKEN_RE =
  /(`+)([\s\S]*?)\1|(?<!\\)\$(?!\s)([^$\n]+?)(?<!\s)\$|\[\[[^[\]\n]+\]\]|\[\^[^\]\s]+\]|\[!\[([^\]]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)\]\(((?:[^()\n]|\([^()\n]*\))+)\)|(!?)\[([^\]]*)\]\(((?:[^()\n]|\([^()\n]*\))+)\)|<https?:\/\/[^>\s]+>|https?:\/\/(?:\([^()\s]*\)|[^\s)>\]])+|mailto:[^\s)>\]]+|<\/?[A-Za-z][^>\n]*>/g;

const REFERENCE_LINK_DEF_RE = /^\s{0,3}\[(?!\^)[^\]]+\]:\s*\S/;

function spaceMarkdownLine(line: string): { text: string; changes: number } {
  let result = "";
  let totalChanges = 0;
  let cursor = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = INLINE_TOKEN_RE.exec(line)) !== null) {
    if (match.index > cursor) {
      const spaced = spacePlainSegment(line.slice(cursor, match.index));
      result += spaced.text;
      totalChanges += spaced.changes;
    }

    const full = match[0];
    if (match[4] !== undefined && match[5] !== undefined && match[6] !== undefined) {
      const spacedAlt = spaceLabelSegment(match[4]);
      result += `[![${spacedAlt.text}](${match[5]})](${match[6]})`;
      totalChanges += spacedAlt.changes;
    } else if (match[8] !== undefined && match[9] !== undefined) {
      const bang = match[7] ?? "";
      const label = match[8];
      const href = match[9];
      const spacedLabel = spaceLabelSegment(label);
      result += `${bang}[${spacedLabel.text}](${href})`;
      totalChanges += spacedLabel.changes;
    } else {
      // Code span, inline math, URL, or HTML tag -> keep verbatim
      result += full;
    }

    cursor = match.index + full.length;
  }

  if (cursor < line.length) {
    const spaced = spacePlainSegment(line.slice(cursor));
    result += spaced.text;
    totalChanges += spaced.changes;
  }

  return { text: result, changes: totalChanges };
}

/**
 * Formats CJK-Latin/digit spacing ("盘古之白").
 * When `markdownAware` is true, automatically preserves YAML frontmatter,
 * fenced code blocks (``` / ~~~), block math ($$...$$), inline code, inline math,
 * URLs, and raw HTML tags.
 */
export function formatPanguSpacing(
  content: string,
  markdownAware = true,
): PanguResult {
  if (!content) {
    return { text: content, changes: 0, changed: false };
  }

  if (!markdownAware) {
    const spaced = spacePlainSegment(content);
    return {
      text: spaced.text,
      changes: spaced.changes,
      changed: spaced.changes > 0,
    };
  }

  const lineEnding = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/);
  const outLines: string[] = [];
  let totalChanges = 0;

  let index = 0;

  // 1. Preserve YAML frontmatter at top of document (including trailing-space delimiters)
  const fmEnd = findFrontmatterEndLine(lines);
  if (fmEnd > 0) {
    for (let i = 0; i < fmEnd; i += 1) {
      outLines.push(lines[i]);
    }
    index = fmEnd;
  }

  const fence = createFenceState();
  let inBlockMath = false;

  for (; index < lines.length; index += 1) {
    const line = lines[index];

    // 2. Track fenced code blocks (``` or ~~~) per CommonMark rules
    if (!inBlockMath) {
      if (updateFenceState(line, fence)) {
        outLines.push(line);
        continue;
      }
    }

    if (fence.inFence) {
      outLines.push(line);
      continue;
    }

    // 3. Track display math blocks ($$ ... $$)
    const trimmed = line.trim();
    if (trimmed === "$$") {
      inBlockMath = !inBlockMath;
      outLines.push(line);
      continue;
    }
    if (trimmed.startsWith("$$") && trimmed.endsWith("$$") && trimmed.length > 2) {
      outLines.push(line);
      continue;
    }
    if (inBlockMath) {
      outLines.push(line);
      continue;
    }

    // 4. Preserve Markdown reference link definitions ([id]: https://... "title")
    if (REFERENCE_LINK_DEF_RE.test(line)) {
      outLines.push(line);
      continue;
    }

    // 5. Format normal Markdown prose line
    const spaced = spaceMarkdownLine(line);
    outLines.push(spaced.text);
    totalChanges += spaced.changes;
  }

  const nextText = outLines.join(lineEnding);
  return {
    text: nextText,
    changes: totalChanges,
    changed: totalChanges > 0 && nextText !== content,
  };
}
