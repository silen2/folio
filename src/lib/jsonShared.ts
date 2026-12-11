/**
 * Shared low-level JSON helpers unified across json.ts, jsonFormats.ts,
 * jsonTools.ts, jsonSchema.ts, jsonTable.ts, jsonReverseGen.ts,
 * godotLocalization.ts, and csvWorkbench.ts.
 */

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const isPlainRecord = isPlainObject;

export function hasJsoncCommentOutsideString(text: string): boolean {
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "/" && (text[i + 1] === "/" || text[i + 1] === "*")) {
      return true;
    }
  }
  return false;
}

export function isKnownJsoncFilePath(filePath?: string): boolean {
  if (!filePath) return false;
  return (
    /\.jsonc$/i.test(filePath) ||
    /(?:^|[\\/])(?:tsconfig|jsconfig)(?:\.[^\\/.]+)?\.json$/i.test(filePath) ||
    /(?:^|[\\/])\.vscode[\\/][^\\/]+\.json$/i.test(filePath)
  );
}

export function isValidJson(content: string, filePath?: string): boolean {
  if (!content.trim()) return true;
  if (filePath) {
    const lower = filePath.toLowerCase();
    if (lower.endsWith(".jsonl") || lower.endsWith(".ndjson")) {
      for (const rawLine of content.split(/\r?\n/)) {
        const t = rawLine.trim();
        if (!t) continue;
        try {
          JSON.parse(t);
        } catch {
          return false;
        }
      }
      return true;
    }
  }
  if (isKnownJsoncFilePath(filePath) || hasJsoncCommentOutsideString(content)) {
    try {
      JSON.parse(stripJsoncCommentsAndTrailingCommas(content));
      return true;
    } catch {
      return false;
    }
  }
  try {
    JSON.parse(content);
    return true;
  } catch {
    return false;
  }
}

const IDENTIFIER_KEY_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function formatJsonPathSegment(
  parentPath: string,
  segment: string | number,
  isArrayIndex = typeof segment === "number",
): string {
  if (isArrayIndex || typeof segment === "number") {
    return `${parentPath}[${segment}]`;
  }
  if (IDENTIFIER_KEY_RE.test(segment)) {
    return `${parentPath}.${segment}`;
  }
  return `${parentPath}[${JSON.stringify(segment)}]`;
}

export function formatJsonPathSegments(segments: readonly (string | number)[]): string {
  let path = "$";
  for (const seg of segments) {
    path = formatJsonPathSegment(path, seg, typeof seg === "number");
  }
  return path;
}

/**
 * Strips // line comments, /* block comments *\/, and trailing commas before } or ]
 * outside JSON string literals while preserving line count (for accurate line diagnostics).
 */
export function stripJsoncCommentsAndTrailingCommas(input: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    // Single-line comment //
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < input.length && input[i] !== "\n" && input[i] !== "\r") {
        i += 1;
      }
      continue;
    }

    // Block comment /* ... */ (preserve newlines to keep line numbers aligned, never glue adjacent tokens, and reject unterminated comments)
    if (ch === "/" && next === "*") {
      i += 2;
      let sawNewline = false;
      let closed = false;
      while (i < input.length) {
        if (input[i] === "*" && input[i + 1] === "/") {
          closed = true;
          i += 2;
          break;
        }
        if (input[i] === "\n") {
          out += "\n";
          sawNewline = true;
        }
        i += 1;
      }
      if (!closed) {
        // Leave an unclosed comment token so JSON.parse reports a real syntax error
        out += "/*";
      } else if (!sawNewline) {
        // Emit a space so `1/*c*/2` does not silently merge into `12`
        out += " ";
      }
      continue;
    }

    out += ch;
    i += 1;
  }

  // Strip trailing commas before ] or } (outside strings)
  let cleaned = "";
  inString = false;
  escaped = false;
  for (let j = 0; j < out.length; j += 1) {
    const ch = out[j];
    if (inString) {
      cleaned += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      cleaned += ch;
      continue;
    }
    if (ch === ",") {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k += 1;
      if (out[k] === "}" || out[k] === "]") {
        continue;
      }
    }
    cleaned += ch;
  }

  return cleaned;
}

function inferNumericStepBigInt(
  prefix: string,
  width: number,
  siblings: Iterable<string>,
): bigint {
  const nums: bigint[] = [];
  for (const s of siblings) {
    if (!s.startsWith(prefix)) continue;
    const tail = s.slice(prefix.length);
    if (/^\d+$/.test(tail) && tail.length >= Math.min(width, tail.length)) {
      try {
        nums.push(BigInt(tail));
      } catch {
        // ignore unparseable tails
      }
    }
  }
  if (nums.length >= 2) {
    const unique = [...new Set(nums.map((n) => n.toString()))]
      .map((s) => BigInt(s))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const diffs = new Set<string>();
    for (let i = 1; i < unique.length; i += 1) {
      diffs.add((unique[i] - unique[i - 1]).toString());
    }
    if (diffs.size === 1) {
      const step = BigInt([...diffs][0]);
      if (step > 0n && step <= 100n) return step;
    }
  }
  return 1n;
}

/**
 * BigInt-safe smart token incrementer that preserves leading-zero padding
 * AND exact precision on 16-20 digit Snowflake IDs (e.g. "7351982345678901234").
 */
export function incrementSmartTokenBigInt(
  raw: string,
  existing?: ReadonlySet<string>,
): string {
  const match = /^(.*?)(\d+)$/.exec(raw);
  if (match) {
    const prefix = match[1];
    const numStr = match[2];
    const width = numStr.length;
    const step = existing ? inferNumericStepBigInt(prefix, width, existing) : 1n;
    let nextNum = BigInt(numStr) + step;
    let candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
    let guard = 0;
    while (existing && existing.has(candidate) && guard < 128) {
      nextNum += step;
      candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
      guard += 1;
    }
    if (existing && existing.has(candidate)) {
      // Jump past the maximum numeric suffix sharing this prefix so >1,000-entry objects never collide
      let maxNum = nextNum;
      for (const key of existing) {
        if (!key.startsWith(prefix)) continue;
        const tail = key.slice(prefix.length);
        if (/^\d+$/.test(tail)) {
          try {
            const val = BigInt(tail);
            if (val > maxNum) maxNum = val;
          } catch {
            // ignore
          }
        }
      }
      nextNum = maxNum + step;
      candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
      while (existing.has(candidate)) {
        nextNum += 1n;
        candidate = `${prefix}${nextNum.toString().padStart(width, "0")}`;
      }
    }
    return candidate;
  }

  if (!existing) {
    return raw;
  }

  let candidate = `${raw}_copy`;
  let counter = 2;
  while (existing.has(candidate)) {
    candidate = `${raw}_${counter}`;
    counter += 1;
  }
  return candidate;
}
