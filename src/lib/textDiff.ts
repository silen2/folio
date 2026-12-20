export type LineDiffRowKind = "equal" | "added" | "removed" | "modified";

export interface SideBySideDiffRow {
  kind: LineDiffRowKind;
  leftLine?: number;
  leftText?: string;
  rightLine?: number;
  rightText?: string;
  hunkIndex?: number;
}

export interface TextDiffHunk {
  index: number;
  leftStart: number;
  leftCount: number;
  leftLines: string[];
  rightStart: number;
  rightCount: number;
  rightLines: string[];
}

export interface TextDiffResult {
  rows: SideBySideDiffRow[];
  hunkStartRows: number[];
  hunks: TextDiffHunk[];
  added: number;
  removed: number;
  modified: number;
  identical: boolean;
}

type RawOp =
  | { type: "equal"; leftLine: number; rightLine: number; text: string }
  | { type: "delete"; leftLine: number; text: string }
  | { type: "insert"; rightLine: number; text: string };

const MAX_DP_CELLS = 500_000;
const MAX_MYERS_D = 1_500;
const MAX_TOTAL_WORK_BUDGET = 2_500_000;

interface DiffBudget {
  remaining: number;
}

/**
 * Myers O((M + N) * D) shortest edit script over `[l0..midL1)` vs `[r0..midR1)`.
 * Returns `true` if solved within `maxD` and `budget`, appending ops in order.
 * Handles large repeated files (e.g. 4,000 repeated lines with D=2 edits) in <1 ms instead of
 * degrading to index-aligned false-modified output.
 */
function tryMyersDiffRange(
  leftLines: string[],
  l0: number,
  m: number,
  rightLines: string[],
  r0: number,
  n: number,
  ops: RawOp[],
  budget: DiffBudget,
): boolean {
  const maxD = Math.min(m + n, MAX_MYERS_D);
  const offset = maxD;
  const vSize = 2 * maxD + 1;
  const v = new Int32Array(vSize);
  const trace: Int32Array[] = [];
  let foundD = -1;

  for (let d = 0; d <= maxD; d += 1) {
    budget.remaining -= 2 * d + 1;
    if (budget.remaining < 0) return false;
    // Save compact snapshot of active diagonals [-d..d] for backtracking
    const snap = new Int32Array(2 * d + 1);
    for (let k = -d; k <= d; k += 2) {
      let x: number;
      if (k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1])) {
        x = v[offset + k + 1];
      } else {
        x = v[offset + k - 1] + 1;
      }
      let y = x - k;
      while (x < m && y < n && leftLines[l0 + x] === rightLines[r0 + y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      snap[k + d] = x;
      if (x >= m && y >= n) {
        trace.push(snap);
        foundD = d;
        break;
      }
    }
    if (foundD >= 0) break;
    trace.push(snap);
  }

  if (foundD < 0) return false;

  const reversed: RawOp[] = [];
  let x = m;
  let y = n;
  for (let d = foundD; d > 0; d -= 1) {
    const prevSnap = trace[d - 1];
    const prevD = d - 1;
    const k = x - y;
    const prevK =
      k === -d ||
      (k !== d && prevSnap[k - 1 + prevD] < prevSnap[k + 1 + prevD])
        ? k + 1
        : k - 1;
    const prevX = prevSnap[prevK + prevD];
    const prevY = prevX - prevK;

    while (x > prevX && y > prevY) {
      x -= 1;
      y -= 1;
      reversed.push({
        type: "equal",
        leftLine: l0 + x + 1,
        rightLine: r0 + y + 1,
        text: leftLines[l0 + x],
      });
    }

    if (prevK === k + 1) {
      y -= 1;
      reversed.push({ type: "insert", rightLine: r0 + y + 1, text: rightLines[r0 + y] });
    } else {
      x -= 1;
      reversed.push({ type: "delete", leftLine: l0 + x + 1, text: leftLines[l0 + x] });
    }
  }

  while (x > 0 && y > 0) {
    x -= 1;
    y -= 1;
    reversed.push({
      type: "equal",
      leftLine: l0 + x + 1,
      rightLine: r0 + y + 1,
      text: leftLines[l0 + x],
    });
  }

  for (let i = reversed.length - 1; i >= 0; i -= 1) {
    ops.push(reversed[i]);
  }
  return true;
}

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
  budget: DiffBudget,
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
    // 1. Patience unique-line anchors break large slices into semantic sub-ranges first
    const anchors =
      depth < 8 && m * n > 200_000
        ? findUniqueLineAnchors(leftLines, l0, midL1, rightLines, r0, midR1)
        : [];
    if (anchors.length > 0) {
      let curL = l0;
      let curR = r0;
      for (const [al, ar] of anchors) {
        diffLineRange(leftLines, curL, al, rightLines, curR, ar, ops, budget, depth + 1);
        ops.push({ type: "equal", leftLine: al + 1, rightLine: ar + 1, text: leftLines[al] });
        curL = al + 1;
        curR = ar + 1;
      }
      diffLineRange(leftLines, curL, midL1, rightLines, curR, midR1, ops, budget, depth + 1);
    } else if (tryMyersDiffRange(leftLines, l0, m, rightLines, r0, n, ops, budget)) {
      // Solved cleanly via Myers O((M+N)D)
    } else if (m * n <= MAX_DP_CELLS && budget.remaining >= m * n) {
      budget.remaining -= m * n;
      // Exact LCS DP fallback when Myers D exceeded cap on small/medium slices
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
      // Global work budget exhausted on completely unrelated massive files: index-aligned fallback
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

  for (let k = 0; k < suffix; k += 1) {
    const lIdx = midL1 + k;
    const rIdx = midR1 + k;
    ops.push({ type: "equal", leftLine: lIdx + 1, rightLine: rIdx + 1, text: leftLines[lIdx] });
  }
}

function computeRawLineOps(leftLines: string[], rightLines: string[]): RawOp[] {
  const ops: RawOp[] = [];
  const budget: DiffBudget = { remaining: MAX_TOTAL_WORK_BUDGET };
  diffLineRange(leftLines, 0, leftLines.length, rightLines, 0, rightLines.length, ops, budget, 0);
  return ops;
}

export function computeSideBySideDiff(leftText: string, rightText: string): TextDiffResult {
  const leftLines = leftText === "" ? [] : leftText.split(/\r?\n/);
  const rightLines = rightText === "" ? [] : rightText.split(/\r?\n/);

  const ops = computeRawLineOps(leftLines, rightLines);
  const rows: SideBySideDiffRow[] = [];
  const hunkStartRows: number[] = [];
  const hunks: TextDiffHunk[] = [];

  let added = 0;
  let removed = 0;
  let modified = 0;
  let leftCursor = 0;
  let rightCursor = 0;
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
      leftCursor += 1;
      rightCursor += 1;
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

    hunks.push({
      index: hunkId,
      leftStart: leftCursor,
      leftCount: dels.length,
      leftLines: dels.map((d) => d.text),
      rightStart: rightCursor,
      rightCount: ins.length,
      rightLines: ins.map((a) => a.text),
    });
    leftCursor += dels.length;
    rightCursor += ins.length;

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
    hunks,
    added,
    removed,
    modified,
    identical: hunkStartRows.length === 0,
  };
}

export function applyTextDiffHunk(
  leftText: string,
  rightText: string,
  hunk: TextDiffHunk,
  direction: "left-to-right" | "right-to-left",
): string {
  const sourceText = direction === "left-to-right" ? leftText : rightText;
  const targetText = direction === "left-to-right" ? rightText : leftText;
  const eol = targetText.includes("\r\n")
    ? "\r\n"
    : targetText.includes("\n")
      ? "\n"
      : sourceText.includes("\r\n")
        ? "\r\n"
        : "\n";
  const targetLines = targetText === "" ? [] : targetText.split(/\r?\n/);

  if (direction === "left-to-right") {
    targetLines.splice(hunk.rightStart, hunk.rightCount, ...hunk.leftLines);
  } else {
    targetLines.splice(hunk.leftStart, hunk.leftCount, ...hunk.rightLines);
  }

  if (targetLines.length === 1 && targetLines[0] === "") {
    return eol;
  }
  return targetLines.join(eol);
}
