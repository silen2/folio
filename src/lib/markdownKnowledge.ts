import type { FileNode } from "../types/workspace";
import {
  baseName,
  normalizePathKey,
  parentDir,
  relativePath,
  resolveWorkspaceAssetPath,
  resolveWorkspaceLink,
} from "./paths";
import {
  createFenceState,
  extractMarkdownHeadingsCore,
  findFrontmatterEndLine,
  slugifyHeading,
  stripMarkdownHeadingInline,
  updateFenceState,
  type MarkdownHeadingItem,
} from "./markdownCore";

export { slugifyHeading };

export const WIKILINK_PROTOCOL = "folio-wikilink://";
const TOC_START_MARKER = "<!-- FOLIO-TOC-START -->";
const TOC_END_MARKER = "<!-- FOLIO-TOC-END -->";

export type ExtractedHeading = MarkdownHeadingItem;

export interface ExtractedReference {
  kind: "link" | "image" | "wikilink";
  target: string;
  line: number;
  raw: string;
}

export interface BacklinkHit {
  sourcePath: string;
  sourceName: string;
  line: number;
  excerpt: string;
}

export interface MarkdownHealthIssue {
  kind: "broken-link" | "missing-image";
  target: string;
  line: number;
}

export interface MarkdownHealthReport {
  brokenLinks: MarkdownHealthIssue[];
  missingImages: MarkdownHealthIssue[];
  orphanAssets: string[];
  totalLinks: number;
  totalImages: number;
}

// slugifyHeading is re-exported from ./markdownCore

export function listWorkspaceMarkdownFiles(tree: FileNode[]): FileNode[] {
  const out: FileNode[] = [];
  const walk = (nodes: FileNode[]) => {
    for (const node of nodes) {
      if (node.is_dir) {
        if (node.children) walk(node.children);
      } else if (
        node.extension === "md" ||
        node.name.toLowerCase().endsWith(".md") ||
        node.name.toLowerCase().endsWith(".markdown")
      ) {
        out.push(node);
      }
    }
  };
  walk(tree);
  return out;
}

function listAllWorkspaceFilePaths(tree: FileNode[]): Set<string> {
  const set = new Set<string>();
  const walk = (nodes: FileNode[]) => {
    for (const node of nodes) {
      if (node.is_dir) {
        if (node.children) walk(node.children);
      } else {
        set.add(normalizePathKey(node.path));
      }
    }
  };
  walk(tree);
  return set;
}

export function extractMarkdownHeadings(markdown: string): ExtractedHeading[] {
  return extractMarkdownHeadingsCore(markdown);
}

export function insertOrUpdateMarkdownToc(markdown: string): {
  text: string;
  headingCount: number;
} {
  const headings = extractMarkdownHeadings(markdown).filter((h) => h.level >= 2 && h.level <= 4);
  const effective = headings.length > 0 ? headings : extractMarkdownHeadings(markdown);
  if (effective.length === 0) {
    return { text: markdown, headingCount: 0 };
  }
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const minLevel = Math.min(...effective.map((h) => h.level));
  const tocLines = effective.map((h) => {
    const indent = "  ".repeat(Math.max(0, h.level - minLevel));
    const safeLabel = stripMarkdownHeadingInline(h.text).replace(/([[\]])/g, "\\$1");
    const anchor = h.slug || encodeURIComponent(safeLabel);
    return `${indent}- [${safeLabel}](#${anchor})`;
  });
  const block = `${TOC_START_MARKER}${eol}${tocLines.join(eol)}${eol}${TOC_END_MARKER}`;

  // Scan lines skipping fenced code blocks for existing TOC markers or [[TOC]] placeholder
  const lines = markdown.split(/\r?\n/);
  const fmEnd = findFrontmatterEndLine(lines);
  const fence = createFenceState();
  let tocStartLine = -1;
  let tocEndLine = -1;
  let placeholderLine = -1;

  for (let i = fmEnd; i < lines.length; i += 1) {
    const line = lines[i];
    if (updateFenceState(line, fence)) continue;
    if (fence.inFence) continue;
    if (tocStartLine < 0 && line.includes(TOC_START_MARKER)) {
      tocStartLine = i;
    } else if (tocStartLine >= 0 && tocEndLine < 0 && line.includes(TOC_END_MARKER)) {
      tocEndLine = i;
      break;
    }
    if (placeholderLine < 0 && /^[ \t]*\[\[TOC\]\][ \t]*$/i.test(line)) {
      placeholderLine = i;
    }
  }

  if (tocStartLine >= 0 && tocEndLine >= tocStartLine) {
    const nextLines = [...lines.slice(0, tocStartLine), block, ...lines.slice(tocEndLine + 1)];
    return { text: nextLines.join(eol), headingCount: effective.length };
  }

  if (placeholderLine >= 0) {
    const nextLines = [...lines.slice(0, placeholderLine), block, ...lines.slice(placeholderLine + 1)];
    return { text: nextLines.join(eol), headingCount: effective.length };
  }

  // Otherwise insert right after frontmatter & first H1 (if any)
  let insertLine = fmEnd;
  while (insertLine < lines.length && lines[insertLine].trim() === "") {
    insertLine += 1;
  }
  if (lines[insertLine]?.startsWith("# ")) {
    insertLine += 1;
  }

  const before = lines.slice(0, insertLine).join(eol);
  const after = lines.slice(insertLine).join(eol);
  const prefix = before ? `${before}${eol}${eol}` : "";
  const suffix = after ? `${eol}${eol}${after.replace(/^(?:\r?\n)+/, "")}` : eol;
  return { text: `${prefix}${block}${suffix}`, headingCount: effective.length };
}

/**
 * Rewrites [[DocName]], [[DocName#Heading]], and [[DocName|Alias]] outside code blocks
 * into standard Markdown links using the internal `folio-wikilink://` scheme.
 */
export function preprocessWikiLinks(markdown: string): string {
  if (!markdown) return "";
  const lines = markdown.split("\n");
  const fence = createFenceState();

  return lines
    .map((line) => {
      if (updateFenceState(line, fence)) return line;
      if (fence.inFence || !line.includes("[[")) return line;

      // Split by multi-backtick inline code spans so ``[[foo]]`` stays untouched
      const codeSpanRe = /(`+)[\s\S]*?\1/g;
      let out = "";
      let cursor = 0;
      let match: RegExpExecArray | null;
      const rewriteSegment = (seg: string) =>
        seg.replace(/\[\[([^[\]\r\n]+)\]\]/g, (whole, body: string) => {
          const clean = body.trim();
          if (!clean || clean.toUpperCase() === "TOC") return whole;
          const pipeIdx = clean.indexOf("|");
          const targetPart = (
            pipeIdx >= 0 ? clean.slice(0, pipeIdx).replace(/\\$/, "") : clean
          ).trim();
          const aliasPart = (pipeIdx >= 0 ? clean.slice(pipeIdx + 1) : "").trim();
          if (!targetPart) return whole;
          const display = aliasPart || targetPart;
          const encodedTarget = encodeURIComponent(targetPart)
            .replace(/\(/g, "%28")
            .replace(/\)/g, "%29");
          return `[${display}](${WIKILINK_PROTOCOL}${encodedTarget})`;
        });
      while ((match = codeSpanRe.exec(line)) !== null) {
        if (match.index > cursor) {
          out += rewriteSegment(line.slice(cursor, match.index));
        }
        out += match[0];
        cursor = match.index + match[0].length;
      }
      if (cursor < line.length) {
        out += rewriteSegment(line.slice(cursor));
      }
      return out;
    })
    .join("\n");
}

export function parseWikiLinkHref(href: string): { target: string; heading?: string } | null {
  if (!href.startsWith(WIKILINK_PROTOCOL)) return null;
  const raw = href.slice(WIKILINK_PROTOCOL.length);
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // Keep raw target when percent-encoding is malformed
  }
  decoded = decoded.trim();
  if (!decoded) return null;
  const hashIdx = decoded.indexOf("#");
  if (hashIdx >= 0) {
    return {
      target: decoded.slice(0, hashIdx).trim(),
      heading: decoded.slice(hashIdx + 1).trim() || undefined,
    };
  }
  return { target: decoded };
}

export function resolveWikiLinkTarget(
  target: string,
  tree: FileNode[],
  currentPath?: string,
): FileNode | null {
  const clean = target.trim().replace(/\\/g, "/");
  if (!clean) return null;
  const mdFiles = listWorkspaceMarkdownFiles(tree);
  const lower = clean.toLowerCase();
  const withMd = lower.endsWith(".md") || lower.endsWith(".markdown") ? lower : `${lower}.md`;

  // 1. Exact basename match (with or without .md)
  const exactMatches = mdFiles.filter((f) => {
    const nameLower = f.name.toLowerCase();
    const stemLower = nameLower.replace(/\.(md|markdown)$/, "");
    return nameLower === lower || nameLower === withMd || stemLower === lower;
  });
  if (exactMatches.length === 1) return exactMatches[0];
  if (exactMatches.length > 1 && currentPath) {
    const curDir = normalizePathKey(parentDir(currentPath));
    const sameDir = exactMatches.find((f) => normalizePathKey(parentDir(f.path)) === curDir);
    if (sameDir) return sameDir;
    return exactMatches[0];
  }

  // 2. Relative path suffix match (e.g. "guide/setup")
  const suffixMatch = mdFiles.find((f) => {
    const norm = f.path.replace(/\\/g, "/").toLowerCase();
    return norm.endsWith(`/${lower}`) || norm.endsWith(`/${withMd}`);
  });
  return suffixMatch ?? null;
}

export function extractMarkdownLinksAndImages(markdown: string): ExtractedReference[] {
  const lines = markdown.split(/\r?\n/);
  const refs: ExtractedReference[] = [];
  const fence = createFenceState();

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    if (updateFenceState(rawLine, fence)) continue;
    if (fence.inFence) continue;

    // Mask single- and multi-backtick inline code spans
    const cleanLine = rawLine.replace(/(`+)[\s\S]*?\1/g, (m) => " ".repeat(m.length));

    // Images & standard links: ![alt](<path with spaces>) or ![alt](target "title")
    const linkPattern =
      /(!?)\[[^\]]*\]\(\s*(?:<([^>\r\n]+)>|([^)\s]+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
    let m: RegExpExecArray | null;
    while ((m = linkPattern.exec(cleanLine)) !== null) {
      const target = (m[2] ?? m[3] ?? "").trim();
      if (!target) continue;
      refs.push({
        kind: m[1] === "!" ? "image" : "link",
        target,
        line: i + 1,
        raw: m[0],
      });
    }

    // HTML <img src="..."> tags
    const htmlImgPattern = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)')[^>]*>/gi;
    while ((m = htmlImgPattern.exec(cleanLine)) !== null) {
      const target = (m[1] ?? m[2] ?? "").trim();
      if (!target) continue;
      refs.push({
        kind: "image",
        target,
        line: i + 1,
        raw: m[0],
      });
    }

    // WikiLinks: [[Target]] / [[Target#Heading]] / [[Target|Alias]]
    const wikiPattern = /\[\[([^[\]\r\n]+)\]\]/g;
    while ((m = wikiPattern.exec(cleanLine)) !== null) {
      const body = m[1].trim();
      if (!body || body.toUpperCase() === "TOC") continue;
      const target = body.split("|")[0].replace(/\\$/, "").split("#")[0].trim();
      if (target) {
        refs.push({
          kind: "wikilink",
          target,
          line: i + 1,
          raw: m[0],
        });
      }
    }
  }
  return refs;
}

function isExternalHref(href: string): boolean {
  return /^(https?:|mailto:|tel:|data:|blob:|#)/i.test(href.trim());
}

export function auditMarkdownDocumentHealth(options: {
  doc: string;
  docPath: string;
  workspaceRoot: string;
  workspaceTree: FileNode[];
  assetsFiles: string[];
  allWorkspaceImages?: string[];
  siblingDocs?: { path: string; content: string }[];
}): MarkdownHealthReport {
  const {
    doc,
    docPath,
    workspaceRoot,
    workspaceTree,
    assetsFiles,
    allWorkspaceImages = [],
    siblingDocs = [],
  } = options;
  const refs = extractMarkdownLinksAndImages(doc);
  const allFileKeys = listAllWorkspaceFilePaths(workspaceTree);
  const assetKeySet = new Set([
    ...assetsFiles.map((p) => normalizePathKey(p)),
    ...allWorkspaceImages.map((p) => normalizePathKey(p)),
  ]);

  const brokenLinks: MarkdownHealthIssue[] = [];
  const missingImages: MarkdownHealthIssue[] = [];
  let totalLinks = 0;
  let totalImages = 0;

  const referencedAssets = new Set<string>();
  const collectAssetRefs = (content: string, fromPath: string) => {
    for (const ref of extractMarkdownLinksAndImages(content)) {
      if (ref.kind !== "image" || isExternalHref(ref.target)) continue;
      const resolved = resolveWorkspaceAssetPath(workspaceRoot, fromPath, ref.target);
      if (resolved) referencedAssets.add(normalizePathKey(resolved));
    }
  };

  collectAssetRefs(doc, docPath);
  for (const sib of siblingDocs) {
    if (normalizePathKey(sib.path) === normalizePathKey(docPath)) continue;
    collectAssetRefs(sib.content, sib.path);
  }

  for (const ref of refs) {
    if (ref.kind === "image") {
      totalImages += 1;
      if (isExternalHref(ref.target)) continue;
      const resolved = resolveWorkspaceAssetPath(workspaceRoot, docPath, ref.target);
      const norm = resolved ? normalizePathKey(resolved) : "";
      if (!norm || (!assetKeySet.has(norm) && !allFileKeys.has(norm))) {
        missingImages.push({ kind: "missing-image", target: ref.target, line: ref.line });
      }
    } else if (ref.kind === "wikilink") {
      totalLinks += 1;
      const resolved = resolveWikiLinkTarget(ref.target, workspaceTree, docPath);
      if (!resolved) {
        brokenLinks.push({ kind: "broken-link", target: `[[${ref.target}]]`, line: ref.line });
      }
    } else {
      totalLinks += 1;
      if (isExternalHref(ref.target)) continue;
      const cleanTarget = ref.target.split("#")[0].split("?")[0];
      if (!cleanTarget) continue;
      const resolved = resolveWorkspaceLink(docPath, cleanTarget, workspaceRoot);
      const norm = resolved ? normalizePathKey(resolved) : "";
      if (!norm || (!allFileKeys.has(norm) && !assetKeySet.has(norm))) {
        brokenLinks.push({ kind: "broken-link", target: ref.target, line: ref.line });
      }
    }
  }

  const orphanAssets = assetsFiles.filter((p) => !referencedAssets.has(normalizePathKey(p)));

  return {
    brokenLinks,
    missingImages,
    orphanAssets,
    totalLinks,
    totalImages,
  };
}

export function findWorkspaceBacklinks(
  targetPath: string,
  workspaceRoot: string,
  docs: { path: string; name: string; content: string }[],
): BacklinkHit[] {
  const targetNorm = normalizePathKey(targetPath);
  const targetBase = baseName(targetPath).toLowerCase();
  const targetStem = targetBase.replace(/\.(md|markdown)$/, "");
  const targetRel = relativePath(workspaceRoot, targetPath).replace(/\\/g, "/").toLowerCase();
  const targetRelNoExt = targetRel.replace(/\.(md|markdown)$/, "");
  const hits: BacklinkHit[] = [];

  for (const doc of docs) {
    if (normalizePathKey(doc.path) === targetNorm) continue;
    const refs = extractMarkdownLinksAndImages(doc.content);
    const lines = doc.content.split(/\r?\n/);

    for (const ref of refs) {
      if (ref.kind === "image") continue;
      let matched = false;
      if (ref.kind === "wikilink") {
        const clean = ref.target.replace(/\\/g, "/").toLowerCase();
        matched =
          clean === targetStem ||
          clean === targetBase ||
          clean === targetRel ||
          clean === targetRelNoExt;
      } else if (!isExternalHref(ref.target)) {
        const cleanTarget = ref.target.split("#")[0].split("?")[0];
        if (cleanTarget) {
          const resolved = resolveWorkspaceLink(doc.path, cleanTarget, workspaceRoot);
          if (resolved && normalizePathKey(resolved) === targetNorm) {
            matched = true;
          }
        }
      }

      if (matched) {
        const rawLine = (lines[ref.line - 1] ?? "").trim();
        hits.push({
          sourcePath: doc.path,
          sourceName: doc.name,
          line: ref.line,
          excerpt: rawLine.length > 90 ? `${rawLine.slice(0, 90)}…` : rawLine,
        });
        break; // One representative hit per file keeps Backlinks concise
      }
    }
  }

  return hits;
}
