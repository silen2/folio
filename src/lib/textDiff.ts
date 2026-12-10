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

function computeRawLineOps(leftLines: string[], rightLines: string[]): RawOp[] {
  let prefix = 0;
  const minLen = Math.min(leftLines.length, rightLines.length);
  while (prefix < minLen && leftLines[prefix] === rightLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    leftLines[leftLines.length - 1 - suffix] === rightLines[rightLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops: RawOp[] = [];
  for (let i = 0; i < prefix; i += 1) {
    ops.push({ type: "equal", leftLine: i + 1, rightLine: i + 1, text: leftLines[i] });
  }

  const midLeft = leftLines.slice(prefix, leftLines.length - suffix);
  const midRight = rightLines.slice(prefix, rightLines.length - suffix);
  const m = midLeft.length;
  const n = midRight.length;

  if (m === 0 && n > 0) {
    for (let j = 0; j < n; j += 1) {
      ops.push({ type: "insert", rightLine: prefix + j + 1, text: midRight[j] });
    }
  } else if (n === 0 && m > 0) {
    for (let i = 0; i < m; i += 1) {
      ops.push({ type: "delete", leftLine: prefix + i + 1, text: midLeft[i] });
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
          if (midLeft[i] === midRight[j]) {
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
        if (midLeft[i] === midRight[j]) {
          ops.push({
            type: "equal",
            leftLine: prefix + i + 1,
            rightLine: prefix + j + 1,
            text: midLeft[i],
          });
          i += 1;
          j += 1;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
          ops.push({ type: "delete", leftLine: prefix + i + 1, text: midLeft[i] });
          i += 1;
        } else {
          ops.push({ type: "insert", rightLine: prefix + j + 1, text: midRight[j] });
          j += 1;
        }
      }
      while (i < m) {
        ops.push({ type: "delete", leftLine: prefix + i + 1, text: midLeft[i] });
        i += 1;
      }
      while (j < n) {
        ops.push({ type: "insert", rightLine: prefix + j + 1, text: midRight[j] });
        j += 1;
      }
    } else {
      // Fast linear fallback for enormous files (>1,200 x 1,200 changed lines)
      for (let i = 0; i < m; i += 1) {
        ops.push({ type: "delete", leftLine: prefix + i + 1, text: midLeft[i] });
      }
      for (let j = 0; j < n; j += 1) {
        ops.push({ type: "insert", rightLine: prefix + j + 1, text: midRight[j] });
      }
    }
  }

  for (let k = 0; k < suffix; k += 1) {
    const lIdx = leftLines.length - suffix + k;
    const rIdx = rightLines.length - suffix + k;
    ops.push({ type: "equal", leftLine: lIdx + 1, rightLine: rIdx + 1, text: leftLines[lIdx] });
  }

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
