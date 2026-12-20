import { match as matchPinyin } from "pinyin-pro";
import type { FileKind, FileNode } from "../types/workspace";
import { normalizePathKey, relativePath, samePath } from "./paths";

export interface QuickOpenFile {
  node: FileNode;
  name: string;
  relPath: string;
  dirPath: string;
  kind?: FileKind;
}

export interface QuickOpenRankedItem {
  file: QuickOpenFile;
  score: number;
  nameMatches: number[];
  dirMatches: number[];
  isActive: boolean;
  isOpen: boolean;
}

export interface TextHighlightChunk {
  text: string;
  match: boolean;
}

const HAN_REGEX = /[\u3400-\u9fff]/;
const ASCII_LETTER_REGEX = /[a-z]/i;

export function flattenWorkspaceFiles(
  nodes: FileNode[],
  workspaceRoot?: string,
  out: QuickOpenFile[] = [],
): QuickOpenFile[] {
  for (const node of nodes) {
    if (node.is_dir) {
      if (node.children && node.children.length > 0) {
        flattenWorkspaceFiles(node.children, workspaceRoot, out);
      }
    } else {
      const rel = relativePath(workspaceRoot, node.path);
      const slashIdx = rel.lastIndexOf("/");
      out.push({
        node,
        name: node.name,
        relPath: rel,
        dirPath: slashIdx >= 0 ? rel.slice(0, slashIdx) : "",
        kind: node.extension,
      });
    }
  }
  return out;
}

function isWordBoundary(text: string, index: number): boolean {
  if (index === 0) return true;
  const prev = text[index - 1];
  const curr = text[index];
  if (prev === "/" || prev === "\\" || prev === "-" || prev === "_" || prev === "." || prev === " ") {
    return true;
  }
  return prev >= "a" && prev <= "z" && curr >= "A" && curr <= "Z";
}

function buildLowerMap(text: string): { lower: string; toOrigIndex: number[] } {
  let lower = "";
  const toOrigIndex: number[] = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const rawChar = text.slice(i, i + step);
    const lowChar = rawChar.toLowerCase();
    for (let k = 0; k < lowChar.length; k += 1) {
      toOrigIndex.push(i);
    }
    lower += lowChar;
    i += step;
  }
  return { lower, toOrigIndex };
}

function pushCodePointIndices(out: number[], text: string, startIdx: number): void {
  const cp = text.codePointAt(startIdx);
  out.push(startIdx);
  if (cp !== undefined && cp > 0xffff && startIdx + 1 < text.length) {
    out.push(startIdx + 1);
  }
}

export function scoreSingleTarget(
  text: string,
  token: string,
  baseBoost: number,
): { score: number; indices: number[] } | null {
  if (!text || !token) return null;
  const { lower: lowerText, toOrigIndex } = buildLowerMap(text);
  const lowerToken = token.toLowerCase();

  // 1. Exact substring match (prefix gets extra boost)
  const subIdx = lowerText.indexOf(lowerToken);
  if (subIdx >= 0) {
    const origSet = new Set<number>();
    const indices: number[] = [];
    for (let i = 0; i < lowerToken.length; i += 1) {
      const orig = toOrigIndex[subIdx + i];
      if (orig !== undefined && !origSet.has(orig)) {
        origSet.add(orig);
        pushCodePointIndices(indices, text, orig);
      }
    }
    const firstOrig = toOrigIndex[subIdx] ?? 0;
    const prefixBonus = firstOrig === 0 ? 35 : isWordBoundary(text, firstOrig) ? 20 : 0;
    const tightness = Math.max(0, 24 - Math.min(24, text.length - lowerToken.length));
    return {
      score: baseBoost + 90 + prefixBonus + tightness - firstOrig * 0.5,
      indices,
    };
  }

  // 2. Chinese Pinyin match (supports full pinyin, initials, and mixed strings)
  if (HAN_REGEX.test(text) && ASCII_LETTER_REGEX.test(token)) {
    const pyIndices = matchPinyin(lowerText, lowerToken, {
      precision: "start",
      insensitive: false,
    });
    if (pyIndices && pyIndices.length > 0) {
      const origSet = new Set<number>();
      const indices: number[] = [];
      for (const pyIdx of pyIndices) {
        const orig = toOrigIndex[pyIdx];
        if (orig !== undefined && !origSet.has(orig)) {
          origSet.add(orig);
          pushCodePointIndices(indices, text, orig);
        }
      }
      if (indices.length > 0) {
        const firstIdx = indices[0];
        const span = indices[indices.length - 1] - firstIdx + 1;
        const contiguousBonus = span === indices.length ? 22 : 8;
        const startBonus = firstIdx === 0 ? 18 : 0;
        return {
          score: baseBoost + 78 + contiguousBonus + startBonus - firstIdx * 0.4,
          indices,
        };
      }
    }
  }

  // 3. Fuzzy subsequence match by Unicode code points (never splits surrogate pairs!)
  const tokenPoints = Array.from(lowerToken);
  const indices: number[] = [];
  let cursor = 0;
  let score = baseBoost + 36;
  let prevMatchOrig = -2;

  for (const ch of tokenPoints) {
    const found = lowerText.indexOf(ch, cursor);
    if (found < 0) return null;
    const orig = toOrigIndex[found] ?? found;
    pushCodePointIndices(indices, text, orig);

    if (orig === prevMatchOrig + 1) {
      score += 12; // consecutive character run
    } else if (isWordBoundary(text, orig)) {
      score += 10; // word boundary hit
    } else {
      score -= Math.min(6, (found - cursor) * 0.4);
    }
    prevMatchOrig = orig;
    cursor = found + ch.length;
  }

  score += Math.max(0, 14 - Math.min(14, text.length - lowerToken.length));
  return { score, indices };
}

export function mergeIndices(existing: number[], incoming: number[]): number[] {
  if (incoming.length === 0) return existing;
  const set = new Set<number>(existing);
  for (const idx of incoming) set.add(idx);
  return [...set].sort((a, b) => a - b);
}

export function rankQuickOpenFiles(
  files: QuickOpenFile[],
  query: string,
  options: {
    activePath?: string;
    openPaths: Set<string>;
    recentOrder: Map<string, number>;
    limit?: number;
  },
): QuickOpenRankedItem[] {
  const { activePath, openPaths, recentOrder, limit = 80 } = options;
  const tokens = query.trim().split(/\s+/).filter(Boolean);

  const normalizedOpenPaths = new Set<string>();
  openPaths.forEach((p) => normalizedOpenPaths.add(normalizePathKey(p)));
  const normalizedRecentOrder = new Map<string, number>();
  recentOrder.forEach((rank, p) => {
    const key = normalizePathKey(p);
    if (!normalizedRecentOrder.has(key)) normalizedRecentOrder.set(key, rank);
  });

  if (tokens.length === 0) {
    return [...files]
      .map((file) => {
        const key = normalizePathKey(file.node.path);
        const isActive = samePath(activePath, file.node.path);
        const isOpen = normalizedOpenPaths.has(key);
        const recentRank = normalizedRecentOrder.get(key);
        // Active & recently visited / open tabs float right to the top
        let score = 0;
        if (isActive) score += 200;
        if (recentRank !== undefined) score += 120 - Math.min(100, recentRank * 4);
        if (isOpen) score += 60;
        return {
          file,
          score,
          nameMatches: [],
          dirMatches: [],
          isActive,
          isOpen,
        };
      })
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.file.relPath.toLowerCase().localeCompare(b.file.relPath.toLowerCase());
      })
      .slice(0, limit);
  }

  const ranked: QuickOpenRankedItem[] = [];

  for (const file of files) {
    let totalScore = 0;
    let nameMatches: number[] = [];
    let dirMatches: number[] = [];
    let allTokensMatched = true;

    for (const token of tokens) {
      const nameHit = scoreSingleTarget(file.name, token, 50);
      const pathHit = scoreSingleTarget(file.relPath, token, 0);

      if (!nameHit && !pathHit) {
        allTokensMatched = false;
        break;
      }

      if (nameHit && (!pathHit || nameHit.score >= pathHit.score)) {
        totalScore += nameHit.score;
        nameMatches = mergeIndices(nameMatches, nameHit.indices);
      } else if (pathHit) {
        totalScore += pathHit.score;
        const nameOffset = file.dirPath ? file.dirPath.length + 1 : 0;
        const nextDir: number[] = [];
        const nextName: number[] = [];
        for (const idx of pathHit.indices) {
          if (file.dirPath && idx < file.dirPath.length) {
            nextDir.push(idx);
          } else if (idx >= nameOffset) {
            nextName.push(idx - nameOffset);
          }
        }
        dirMatches = mergeIndices(dirMatches, nextDir);
        nameMatches = mergeIndices(nameMatches, nextName);
      }
    }

    if (!allTokensMatched) continue;

    const key = normalizePathKey(file.node.path);
    const isActive = samePath(activePath, file.node.path);
    const isOpen = normalizedOpenPaths.has(key);
    const recentRank = normalizedRecentOrder.get(key);
    if (isOpen) totalScore += 14;
    if (recentRank !== undefined) {
      totalScore += Math.max(2, 16 - recentRank);
    }

    ranked.push({
      file,
      score: totalScore,
      nameMatches,
      dirMatches,
      isActive,
      isOpen,
    });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.file.name.length !== b.file.name.length) {
      return a.file.name.length - b.file.name.length;
    }
    return a.file.relPath.toLowerCase().localeCompare(b.file.relPath.toLowerCase());
  });

  return ranked.slice(0, limit);
}

export function sliceHighlightedRanges(
  text: string,
  indices: number[],
): TextHighlightChunk[] {
  if (!text) return [];
  if (indices.length === 0) return [{ text, match: false }];

  const hitSet = new Set(indices);
  const chunks: TextHighlightChunk[] = [];
  let currentText = "";
  let currentMatch = hitSet.has(0);

  for (let i = 0; i < text.length; i += 1) {
    const isHit = hitSet.has(i);
    if (isHit === currentMatch) {
      currentText += text[i];
    } else {
      if (currentText) chunks.push({ text: currentText, match: currentMatch });
      currentText = text[i];
      currentMatch = isHit;
    }
  }
  if (currentText) chunks.push({ text: currentText, match: currentMatch });
  return chunks;
}
