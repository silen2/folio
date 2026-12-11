export type LineDiffRowKind = "equal" | "added" | "removed" | "modified";

export interface SideBySideDiffRow {
  kind: LineDiffRowKind;
  leftLine?: number;
  leftText?: string;
  rightLine?: number;
  rightText?: string;
  hunkIndex?: number;
}

export interface TextDiffResult {
  rows: SideBySideDiffRow[];
  hunkStartRows: number[];
  added: number;
  removed: number;
  modified: number;
  identical: boolean;
}

type RawOp =
  | { type: "equal"; leftLine: number; rightLine: number; text: string }
  | { type: "delete"; leftLine: number; text: string }
  | { type: "insert"; rightLine: number; text: string };

const MAX_DP_CELLS = 1_500_000;

function findUniqueLineAnchors(
  leftLines: string[],
  l0: number,
  l1: number,
  rightLines: string[],
  r0: number,
  r1: number,
): Array<[number, number]> {
  const leftPos = new Map<string, number>();
  for (let i = l0; i < l1; i += 1) {
    const line = leftLines[i];
    leftPos.set(line, leftPos.has(line) ? -1 : i);
  }
  const rightPos = new Map<string, number>();
  for (let j = r0; j < r1; j += 1) {
    const line = rightLines[j];
    const lp = leftPos.get(line);
    if (lp !== undefined && lp >= 0) {
      rightPos.set(line, rightPos.has(line) ? -1 : j);
    }
  }
  const pairs: Array<[number, number]> = [];
  for (let i = l0; i < l1; i += 1) {
    const line = leftLines[i];
    if (leftPos.get(line) !== i) continue;
    const rp = rightPos.get(line);
    if (rp !== undefined && rp >= 0) {
      pairs.push([i, rp]);
    }
  }
  if (pairs.length === 0) return [];

  // Longest Increasing Subsequence by right index (O(K log K))
  const tails: number[] = [];
  const prev = new Int32Array(pairs.length).fill(-1);
  for (let idx = 0; idx < pairs.length; idx += 1) {
    const rVal = pairs[idx][1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]][1] < rVal) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[idx] = tails[lo - 1];
    tails[lo] = idx;
  }
  const lis: Array<[number, number]> = [];
  let cur = tails[tails.length - 1];
  while (cur >= 0) {
    lis.push(pairs[cur]);
    cur = prev[cur];
  }
  lis.reverse();
  return lis;
}

function diffLineRange(
  leftLines: string[],
  leftStart: number,
  leftEnd: number,
  rightLines: string[],
  rightStart: number,
  rightEnd: number,
  ops: RawOp[],
  depth = 0,
): void {
  let l0 = leftStart;
  let r0 = rightStart;
  while (l0 < leftEnd && r0 < rightEnd && leftLines[l0] === rightLines[r0]) {
    ops.push({ type: "equal", leftLine: l0 + 1, rightLine: r0 + 1, text: leftLines[l0] });
    l0 += 1;
    r0 += 1;
  }

  let suffix = 0;
  while (
    leftEnd - suffix > l0 &&
    rightEnd - suffix > r0 &&
    leftLines[leftEnd - 1 - suffix] === rightLines[rightEnd - 1 - suffix]
  ) {
    suffix += 1;
  }

  const midL1 = leftEnd - suffix;
  const midR1 = rightEnd - suffix;
  const m = midL1 - l0;
  const n = midR1 - r0;

  if (m === 0 && n > 0) {
    for (let j = r0; j < midR1; j += 1) {
      ops.push({ type: "insert", rightLine: j + 1, text: rightLines[j] });
    }
  } else if (n === 0 && m > 0) {
    for (let i = l0; i < midL1; i += 1) {
      ops.push({ type: "delete", leftLine: i + 1, text: leftLines[i] });
    }
  } else if (m > 0 && n > 0) {
    if (m * n <= MAX_DP_CELLS) {
      // Exact LCS DP table (flat Int32Array for speed and tiny memory footprint)
      const cols = n + 1;
      const dp = new Int32Array((m + 1) * cols);
      for (let i = m - 1; i >= 0; i -= 1) {
        const rowOff = i * cols;
        const nextRowOff = (i + 1) * cols;
        for (let j = n - 1; j >= 0; j -= 1) {
          if (leftLines[l0 + i] === rightLines[r0 + j]) {
            dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
          } else {
            const down = dp[nextRowOff + j];
            const right = dp[rowOff + j + 1];
            dp[rowOff + j] = down >= right ? down : right;
          }
        }
      }

      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        if (leftLines[l0 + i] === rightLines[r0 + j]) {
          ops.push({
            type: "equal",
            leftLine: l0 + i + 1,
            rightLine: r0 + j + 1,
            text: leftLines[l0 + i],
          });
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
          ops.push({ type: "delete", leftLine: l0 + i + 1, text: leftLines[l0 + i] });
          i += 1;
        } else {
          ops.push({ type: "insert", rightLine: r0 + j + 1, text: rightLines[r0 + j] });
          j += 1;
        }
      }
      while (i < m) {
        ops.push({ type: "delete", leftLine: l0 + i + 1, text: leftLines[l0 + i] });
        i += 1;
      }
      while (j < n) {
        ops.push({ type: "insert", rightLine: r0 + j + 1, text: rightLines[r0 + j] });
        j += 1;
      }
    } else {
      // Patience-style unique-line anchors break large diffs into small exact-DP slices
      const anchors =
        depth < 8 ? findUniqueLineAnchors(leftLines, l0, midL1, rightLines, r0, midR1) : [];
      if (anchors.length > 0) {
        let curL = l0;
        let curR = r0;
        for (const [al, ar] of anchors) {
          diffLineRange(leftLines, curL, al, rightLines, curR, ar, ops, depth + 1);
          ops.push({ type: "equal", leftLine: al + 1, rightLine: ar + 1, text: leftLines[al] });
          curL = al + 1;
          curR = ar + 1;
        }
        diffLineRange(leftLines, curL, midL1, rightLines, curR, midR1, ops, depth + 1);
      } else {
        // Fallback for non-unique large files: preserve equal aligned lines instead of marking all modified
        const common = Math.min(m, n);
        for (let k = 0; k < common; k += 1) {
          if (leftLines[l0 + k] === rightLines[r0 + k]) {
            ops.push({
              type: "equal",
              leftLine: l0 + k + 1,
              rightLine: r0 + k + 1,
              text: leftLines[l0 + k],
            });
          } else {
            ops.push({ type: "delete", leftLine: l0 + k + 1, text: leftLines[l0 + k] });
            ops.push({ type: "insert", rightLine: r0 + k + 1, text: rightLines[r0 + k] });
          }
        }
        for (let k = common; k < m; k += 1) {
          ops.push({ type: "delete", leftLine: l0 + k + 1, text: leftLines[l0 + k] });
        }
        for (let k = common; k < n; k += 1) {
          ops.push({ type: "insert", rightLine: r0 + k + 1, text: rightLines[r0 + k] });
        }
      }
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    const lIdx = midL1 + k;
    const rIdx = midR1 + k;
    ops.push({ type: "equal", leftLine: lIdx + 1, rightLine: rIdx + 1, text: leftLines[lIdx] });
  }
}

function computeRawLineOps(leftLines: string[], rightLines: string[]): RawOp[] {
  const ops: RawOp[] = [];
  diffLineRange(leftLines, 0, leftLines.length, rightLines, 0, rightLines.length, ops, 0);
  return ops;
}

export function computeSideBySideDiff(leftText: string, rightText: string): TextDiffResult {
  const leftLines = leftText === "" ? [] : leftText.split(/\r?\n/);
  const rightLines = rightText === "" ? [] : rightText.split(/\r?\n/);

  const ops = computeRawLineOps(leftLines, rightLines);
  const rows: SideBySideDiffRow[] = [];
  const hunkStartRows: number[] = [];

  let added = 0;
  let removed = 0;
  let modified = 0;
  let idx = 0;

  while (idx < ops.length) {
    const op = ops[idx];
    if (op.type === "equal") {
      rows.push({
        kind: "equal",
        leftLine: op.leftLine,
        leftText: op.text,
        rightLine: op.rightLine,
        rightText: op.text,
      });
      idx += 1;
      continue;
    }

    // Collect contiguous delete/insert block into one diff hunk and align pairs as "modified"
    const hunkId = hunkStartRows.length;
    hunkStartRows.push(rows.length);

    const dels: Extract<RawOp, { type: "delete" }>[] = [];
    const ins: Extract<RawOp, { type: "insert" }>[] = [];
    while (idx < ops.length && ops[idx].type !== "equal") {
      const cur = ops[idx];
      if (cur.type === "delete") dels.push(cur);
      else if (cur.type === "insert") ins.push(cur);
      idx += 1;
    }

    const pairCount = Math.min(dels.length, ins.length);
    for (let p = 0; p < pairCount; p += 1) {
      modified += 1;
      rows.push({
        kind: "modified",
        leftLine: dels[p].leftLine,
        leftText: dels[p].text,
        rightLine: ins[p].rightLine,
        rightText: ins[p].text,
        hunkIndex: hunkId,
      });
    }
    for (let d = pairCount; d < dels.length; d += 1) {
      removed += 1;
      rows.push({
        kind: "removed",
        leftLine: dels[d].leftLine,
        leftText: dels[d].text,
        hunkIndex: hunkId,
      });
    }
    for (let a = pairCount; a < ins.length; a += 1) {
      added += 1;
      rows.push({
        kind: "added",
        rightLine: ins[a].rightLine,
        rightText: ins[a].text,
        hunkIndex: hunkId,
      });
    }
  }

  return {
    rows,
    hunkStartRows,
    added,
    removed,
    modified,
    identical: hunkStartRows.length === 0,
  };
}
