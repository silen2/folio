import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import Papa from "papaparse";
import type { CsvGridRow, CsvTable, XlsxWorkbookSheet } from "../types/workspace";
import { isSnowflakeLikeId } from "./csvWorkbench";
import { sanitizeWorksheetTitle } from "./csv";
import { tLib } from "./i18n";

export interface XlsxWorkbookParseResult {
  sheets: XlsxWorkbookSheet[];
  hasFormulas?: boolean;
  hasRichFeatures?: boolean;
}

const MAX_EXCEL_COLS = 16_384; // Excel hard limit: XFD (16,384 columns)
const MAX_UNZIPPED_XLSX_BYTES = 128 * 1024 * 1024; // 128 MB decompressed budget against ZIP bombs

function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/\s+/g, "");
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    bin += String.fromCharCode(...sub);
  }
  return btoa(bin);
}

// Strip XML 1.0 illegal control characters (keeping tab \x09, LF \x0A, CR \x0D)
// eslint-disable-next-line no-control-regex
const XML_INVALID_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function escapeXml(value: string): string {
  return value
    .replace(XML_INVALID_CTRL_RE, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * ECMA-376 Part 1 §22.9.2.19 (ST_Xstring): decode `_xHHHH_` escapes in a single pass
 * so `_x005F_x000D_` -> `_x000D_` and Windows Excel multiline `_x000D_\n` -> `\r\n`.
 */
function decodeOoxmlXstring(value: string): string {
  if (!value.includes("_x")) return value;
  return value.replace(/_x([0-9a-fA-F]{4})_/g, (_full, hex: string) => {
    const code = Number.parseInt(hex, 16);
    if (code === 0) return "";
    return String.fromCharCode(code);
  });
}

/**
 * ECMA-376 Part 1 §22.9.2.19 (ST_Xstring): escape literal `_xHHHH_` sequences so Excel
 * never misinterprets user text like `_x000D_` as a control character upon open.
 */
function encodeOoxmlXstring(value: string): string {
  if (!value.includes("_x")) return value;
  return value.replace(/_x(?=[0-9a-fA-F]{4}_)/g, "_x005F_x");
}

function unescapeXml(value: string): string {
  return value.replace(
    /&(?:#x([0-9a-fA-F]+)|#(\d+)|(apos|quot|gt|lt|amp));/g,
    (full, hex?: string, dec?: string, named?: string) => {
      if (hex) {
        const cp = Number.parseInt(hex, 16);
        return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      if (dec) {
        const cp = Number.parseInt(dec, 10);
        return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : full;
      }
      if (named === "apos") return "'";
      if (named === "quot") return '"';
      if (named === "gt") return ">";
      if (named === "lt") return "<";
      if (named === "amp") return "&";
      return full;
    },
  );
}

function colIndexToLetter(colIndex: number): string {
  let n = colIndex + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function colLetterToIndex(raw: string): number {
  const cleaned = raw.replace(/\$/g, "").trim().toUpperCase();
  if (!/^[A-Z]{1,4}$/.test(cleaned)) return -1;
  let index = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    index = index * 26 + (cleaned.charCodeAt(i) - 64);
  }
  const zeroBased = index - 1;
  return zeroBased >= 0 && zeroBased < MAX_EXCEL_COLS ? zeroBased : -1;
}

/**
 * Strictly O(N) quote-aware, namespace-aware XML element scanner.
 * Immune to quadratic ReDoS on malformed / unclosed tags (`<row r="1">...`).
 */
function forEachXmlElement(
  xml: string,
  localTag: string,
  cb: (attrs: string, body: string, start: number, end: number) => void,
): void {
  const len = xml.length;
  let pos = 0;
  while (pos < len) {
    const lt = xml.indexOf("<", pos);
    if (lt < 0) break;
    const nextCh = xml[lt + 1];
    if (nextCh === "/" || nextCh === "!" || nextCh === "?") {
      const close = xml.indexOf(">", lt + 2);
      if (close < 0) break;
      pos = close + 1;
      continue;
    }
    let nameEnd = lt + 1;
    while (nameEnd < len && /[A-Za-z0-9_:-]/.test(xml[nameEnd])) nameEnd += 1;
    const rawName = xml.slice(lt + 1, nameEnd);
    const colon = rawName.indexOf(":");
    const tagLocal = colon >= 0 ? rawName.slice(colon + 1) : rawName;
    const afterName = xml[nameEnd];
    const validBoundary =
      afterName === undefined ||
      afterName === ">" ||
      afterName === "/" ||
      afterName === " " ||
      afterName === "\t" ||
      afterName === "\r" ||
      afterName === "\n";

    let gt = nameEnd;
    let quote: string | null = null;
    while (gt < len) {
      const ch = xml[gt];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      gt += 1;
    }
    if (gt >= len) break;

    if (!validBoundary || tagLocal !== localTag) {
      pos = gt + 1;
      continue;
    }

    const selfClosing = xml[gt - 1] === "/";
    const attrs = xml.slice(nameEnd, selfClosing ? gt - 1 : gt);
    if (selfClosing) {
      cb(attrs, "", lt, gt + 1);
      pos = gt + 1;
      continue;
    }

    const closeToken = `</${rawName}`;
    let searchFrom = gt + 1;
    let closeStart = -1;
    let closeEnd = -1;
    while (searchFrom < len) {
      const cand = xml.indexOf(closeToken, searchFrom);
      if (cand < 0) break;
      const afterClose = cand + closeToken.length;
      const wsOrGt = xml[afterClose];
      if (wsOrGt === ">" || wsOrGt === " " || wsOrGt === "\t" || wsOrGt === "\r" || wsOrGt === "\n") {
        const cgt = xml.indexOf(">", afterClose);
        if (cgt >= 0) {
          closeStart = cand;
          closeEnd = cgt + 1;
        }
        break;
      }
      searchFrom = afterClose;
    }
    if (closeStart < 0) break;
    cb(attrs, xml.slice(gt + 1, closeStart), lt, closeEnd);
    pos = closeEnd;
  }
}

function stripXmlElements(xml: string, localTag: string): string {
  const ranges: Array<[number, number]> = [];
  forEachXmlElement(xml, localTag, (_attrs, _body, start, end) => {
    ranges.push([start, end]);
  });
  if (ranges.length === 0) return xml;
  let out = "";
  let cursor = 0;
  for (const [start, end] of ranges) {
    out += xml.slice(cursor, start);
    cursor = end;
  }
  out += xml.slice(cursor);
  return out;
}

function parseXmlAttributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(tag)) !== null) {
    if (!attrs.has(m[1])) {
      attrs.set(m[1], unescapeXml(m[2] ?? m[3] ?? ""));
    }
  }
  return attrs;
}

function parseXmlAttr(tag: string, name: string): string | undefined {
  return parseXmlAttributes(tag).get(name);
}

function parseXmlNamespacedAttr(tag: string, localName: string): string | undefined {
  const attrs = parseXmlAttributes(tag);
  for (const [k, v] of attrs.entries()) {
    const colonIdx = k.indexOf(":");
    if (colonIdx > 0 && k.slice(colonIdx + 1) === localName) {
      return v;
    }
  }
  return attrs.get(localName);
}

const XML_NS = "(?:[A-Za-z0-9_-]+:)?";

function extractTextRunsXml(fragment: string): string {
  // Strip Japanese/CJK phonetic ruby runs (<rPh>...</rPh>) linearly so furigana isn't concatenated
  const withoutPhonetic = fragment.includes("rPh") ? stripXmlElements(fragment, "rPh") : fragment;
  let combined = "";
  forEachXmlElement(withoutPhonetic, "t", (_attrs, body) => {
    if (body) {
      combined += decodeOoxmlXstring(unescapeXml(body));
    }
  });
  return combined;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  forEachXmlElement(xml, "si", (_attrs, body) => {
    strings.push(body ? extractTextRunsXml(body) : "");
  });
  return strings;
}

export type ExcelTemporalKind = "date" | "time" | "duration";
export type ExcelGuardOp = "=" | "<=" | "<" | ">=" | ">" | "<>";

export type ExcelSectionOutcome =
  | { type: "temporal"; kind: ExcelTemporalKind }
  | { type: "literal"; value: string }
  | { type: "numeric" };

export interface ExcelTemporalBranch {
  op: ExcelGuardOp;
  threshold: number;
  outcome: ExcelSectionOutcome;
}

export interface ExcelTemporalRule {
  kind: ExcelTemporalKind;
  branches?: ExcelTemporalBranch[];
  fallback?: ExcelSectionOutcome;
}

const EXCEL_CONDITIONAL_BRACKET_RE =
  /\[(<=|>=|<>|=|<|>)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\]/i;

function splitExcelFormatSections(rawCode: string): string[] {
  const sections: string[] = [];
  let start = 0;
  let inQuotes = false;
  let esc = false;
  for (let i = 0; i < rawCode.length; i += 1) {
    const ch = rawCode[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (ch === "\\" && !inQuotes) {
      esc = true;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ";" && !inQuotes) {
      sections.push(rawCode.slice(start, i));
      start = i + 1;
    }
  }
  sections.push(rawCode.slice(start));
  return sections;
}

/**
 * Strip backslash-escaped single literal chars (`\.`) and unescaped `"..."` quoted string
 * literals from an Excel number format section, replacing each removed literal with a space
 * so adjacent tokens (e.g. `mm"分"ss"秒"`, `\"yyyy-mm-dd\"`) stay cleanly separated.
 */
function stripExcelQuotedAndEscaped(section: string): string {
  let out = "";
  let inQuotes = false;
  for (let i = 0; i < section.length; i += 1) {
    const ch = section[i];
    if (inQuotes) {
      if (ch === '"') {
        inQuotes = false;
        out += " ";
      }
      continue;
    }
    if (ch === "\\") {
      if (i + 1 < section.length) {
        i += 1;
      }
      out += " ";
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    out += ch;
  }
  return out;
}

function classifyExcelTemporalSection(withoutQuoted: string): ExcelTemporalKind | null {
  if (/\[(?:h+|m+|s+)\]/i.test(withoutQuoted)) {
    return "duration";
  }
  // Strip [Color]/[Locale]/[Condition] brackets,
  // Excel width-padding/repeat tokens (_x / *x like `#,##0_s` or `0.00_m`),
  // fractional-second placeholders (e.g. `s.0`, `ss.000`),
  // and non-temporal General/Standard keywords (e.g. `Standard` contains `d`).
  const stripped = withoutQuoted
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/[_*]./g, " ")
    .toLowerCase()
    .replace(/\b(?:general|standard)\b/g, " ");
  const withoutFracSec = stripped.replace(/\bs+\.(?:0+|#+)/g, "s");
  if (!/[ymdhs]/.test(withoutFracSec) || /^[0#.,%\s+-/()*_@;?]+$/.test(withoutFracSec)) {
    return null;
  }
  if (/[yd]/.test(withoutFracSec)) {
    return "date";
  }
  if (
    /h|:|am\/pm|a\/p|\bss\b|\bm{1,2}ss\b/.test(withoutFracSec) ||
    (/\bs\b/.test(withoutFracSec) && !/[0#]/.test(withoutFracSec))
  ) {
    return "time";
  }
  if (/\bm+\b/.test(withoutFracSec) && !/[0#]/.test(withoutFracSec)) {
    return "date";
  }
  return null;
}

function extractExcelGuardLiteral(section: string): string {
  let out = "";
  let inQuotes = false;
  for (let i = 0; i < section.length; i += 1) {
    const ch = section[i];
    if (inQuotes) {
      if (ch === '"') {
        inQuotes = false;
      } else {
        out += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      continue;
    }
    if (ch === "\\") {
      if (i + 1 < section.length) {
        out += section[i + 1];
        i += 1;
      }
      continue;
    }
    if (ch === "[") {
      const closeIdx = section.indexOf("]", i + 1);
      if (closeIdx !== -1) {
        i = closeIdx;
        continue;
      }
    }
    if (ch === "*" || ch === "_") {
      if (i + 1 < section.length) {
        i += 1;
      }
      continue;
    }
    out += ch;
  }
  return out;
}

interface ParsedExcelValueSection {
  condition: { op: ExcelGuardOp; threshold: number } | null;
  outcome: ExcelSectionOutcome;
}

function classifyExcelSectionOutcome(
  rawSection: string,
  withoutQuoted: string,
): ExcelSectionOutcome {
  // Sections containing an unquoted `@` text placeholder are never temporal or static literals.
  if (withoutQuoted.includes("@")) {
    return { type: "numeric" };
  }
  const temporalKind = classifyExcelTemporalSection(withoutQuoted);
  if (temporalKind !== null) {
    return { type: "temporal", kind: temporalKind };
  }
  const bare = withoutQuoted.replace(/\[[^\]]*\]/g, " ").replace(/[_*]./g, " ");
  if (/[0#?@]/.test(bare) || /\b(?:general|standard)\b/i.test(bare)) {
    return { type: "numeric" };
  }
  return { type: "literal", value: extractExcelGuardLiteral(rawSection) };
}

function parseExcelValueSection(rawSection: string): ParsedExcelValueSection {
  const withoutQuoted = stripExcelQuotedAndEscaped(rawSection);
  const condMatch = EXCEL_CONDITIONAL_BRACKET_RE.exec(withoutQuoted);
  let condition: { op: ExcelGuardOp; threshold: number } | null = null;
  if (condMatch) {
    const threshold = Number(condMatch[2]);
    if (Number.isFinite(threshold)) {
      condition = { op: condMatch[1] as ExcelGuardOp, threshold };
    }
  }
  return {
    condition,
    outcome: classifyExcelSectionOutcome(rawSection, withoutQuoted),
  };
}

function matchesExcelCondition(num: number, op: ExcelGuardOp, threshold: number): boolean {
  switch (op) {
    case "=":
      return num === threshold;
    case "<=":
      return num <= threshold;
    case "<":
      return num < threshold;
    case ">=":
      return num >= threshold;
    case ">":
      return num > threshold;
    case "<>":
      return num !== threshold;
  }
}

export function parseExcelTemporalRule(rawCode: string): ExcelTemporalRule | null {
  const sections = splitExcelFormatSections(rawCode);
  if (sections.length === 0) return null;

  // Per ECMA-376 §18.8.31, at most the first 3 sections govern numeric values;
  // section 4 (index 3) applies exclusively to text values.
  const valueSections = sections.slice(0, 3).map(parseExcelValueSection);
  const hasCondition = valueSections.some((sec) => sec.condition !== null);

  let branches: ExcelTemporalBranch[] | undefined;
  let fallback: ExcelSectionOutcome;

  if (hasCondition) {
    branches = [];
    let firstUnconditioned: ExcelSectionOutcome | null = null;
    for (const sec of valueSections) {
      if (sec.condition) {
        branches.push({
          op: sec.condition.op,
          threshold: sec.condition.threshold,
          outcome: sec.outcome,
        });
      } else if (firstUnconditioned === null) {
        firstUnconditioned = sec.outcome;
      }
    }
    fallback = firstUnconditioned ?? { type: "numeric" };
  } else if (valueSections.length === 1) {
    fallback = valueSections[0].outcome;
  } else if (valueSections.length === 2) {
    // 2 unconditional sections: section 1 = positive & zero (>= 0), section 2 = negative (< 0).
    branches = [{ op: ">=", threshold: 0, outcome: valueSections[0].outcome }];
    fallback = valueSections[1].outcome;
  } else {
    // 3+ unconditional sections: section 1 = positive (> 0), section 2 = negative (< 0), section 3 = zero (= 0).
    branches = [
      { op: ">", threshold: 0, outcome: valueSections[0].outcome },
      { op: "<", threshold: 0, outcome: valueSections[1].outcome },
    ];
    fallback = valueSections[2].outcome;
  }

  let primaryKind: ExcelTemporalKind | null = null;
  if (branches) {
    for (const branch of branches) {
      if (branch.outcome.type === "temporal") {
        primaryKind = branch.outcome.kind;
        break;
      }
    }
  }
  if (primaryKind === null && fallback.type === "temporal") {
    primaryKind = fallback.kind;
  }
  if (primaryKind === null) {
    return null;
  }

  if (!branches || branches.length === 0) {
    return { kind: primaryKind };
  }
  return { kind: primaryKind, branches, fallback };
}

export function classifyExcelTemporalFormat(rawCode: string): ExcelTemporalKind | null {
  return parseExcelTemporalRule(rawCode)?.kind ?? null;
}

// Quote-aware XML attribute list matcher so legal XML 1.0 literal `>` inside quoted attribute values
// (e.g. formatCode="[>0]yyyy-mm-dd;0" or sheet name="Sales > 100") never truncates tag matching.
const XML_ATTRS = '(?:"[^"]*"|\'[^\']*\'|[^>"\'])*';

function parseTemporalStyleMap(stylesXml?: string): Map<number, ExcelTemporalRule> {
  const styleMap = new Map<number, ExcelTemporalRule>();
  if (!stylesXml) return styleMap;

  const customFormats = new Map<number, ExcelTemporalRule | null>();
  const numFmtPattern = new RegExp(`<${XML_NS}numFmt\\b(${XML_ATTRS})\\/?>`, "g");
  let m: RegExpExecArray | null;
  while ((m = numFmtPattern.exec(stylesXml)) !== null) {
    const idStr = parseXmlAttr(m[1], "numFmtId");
    const code = parseXmlAttr(m[1], "formatCode") ?? "";
    const id = idStr ? Number.parseInt(idStr, 10) : NaN;
    if (Number.isFinite(id)) {
      customFormats.set(id, parseExcelTemporalRule(code));
    }
  }

  let cellXfsBody = "";
  forEachXmlElement(stylesXml, "cellXfs", (_attrs, body) => {
    if (!cellXfsBody) cellXfsBody = body;
  });
  if (!cellXfsBody) return styleMap;
  let idx = 0;
  forEachXmlElement(cellXfsBody, "xf", (attrs) => {
    const numFmtId = Number.parseInt(parseXmlAttr(attrs, "numFmtId") ?? "0", 10);
    let rule: ExcelTemporalRule | undefined;
    if (customFormats.has(numFmtId)) {
      rule = customFormats.get(numFmtId) ?? undefined;
    } else if (
      (numFmtId >= 14 && numFmtId <= 17) ||
      numFmtId === 22 ||
      (numFmtId >= 27 && numFmtId <= 31) ||
      (numFmtId >= 34 && numFmtId <= 36) ||
      (numFmtId >= 50 && numFmtId <= 58)
    ) {
      rule = { kind: "date" };
    } else if (
      (numFmtId >= 18 && numFmtId <= 21) ||
      numFmtId === 32 ||
      numFmtId === 33 ||
      numFmtId === 45 ||
      numFmtId === 47
    ) {
      rule = { kind: "time" };
    } else if (numFmtId === 46) {
      rule = { kind: "duration" };
    }
    if (rule) {
      styleMap.set(idx, rule);
    }
    idx += 1;
  });
  return styleMap;
}

function formatExcelSerialDate(serial: number, date1904 = false): string {
  // 1904 system (classic Mac Excel): epoch is 1904-01-01 UTC (24107 days before 1970-01-01).
  // 1900 system: Excel treats 1900 as a leap year (serial 60 = fake 1900-02-29), so
  // serials 1..59 use 1899-12-31 (25568) while serials >= 60 use 1899-12-30 (25569).
  const epochOffset = date1904 ? 24107 : serial >= 1 && serial < 60 ? 25568 : 25569;
  const utcMs = Math.round((serial - epochOffset) * 86400 * 1000);
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return String(serial);
  const pad = (n: number) => String(n).padStart(2, "0");
  const datePart = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const hasTime = Math.abs(serial % 1) > 1e-6;
  if (!hasTime) return datePart;
  return `${datePart} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

function formatExcelSerialTime(serial: number): string {
  const frac = ((serial % 1) + 1) % 1;
  const totalSec = Math.round(frac * 86400) % 86400;
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function formatExcelSerialDuration(serial: number): string {
  const totalSec = Math.round(Math.abs(serial) * 86400);
  const sign = serial < 0 && totalSec > 0 ? "-" : "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${sign}${pad(h)}:${pad(m)}:${pad(s)}`;
}

function formatExcelTemporalValue(
  serial: number,
  kind: ExcelTemporalKind,
  date1904 = false,
): string {
  if (kind === "time") return formatExcelSerialTime(serial);
  if (kind === "duration") return formatExcelSerialDuration(serial);
  return formatExcelSerialDate(serial, date1904);
}

function formatExcelSectionOutcome(
  serial: number,
  outcome: ExcelSectionOutcome,
  date1904 = false,
): string {
  if (outcome.type === "literal") return outcome.value;
  if (outcome.type === "numeric") return String(serial);
  return formatExcelTemporalValue(serial, outcome.kind, date1904);
}

function formatExcelTemporalWithRule(
  serial: number,
  rule: ExcelTemporalRule,
  date1904 = false,
): string {
  if (rule.branches) {
    for (const branch of rule.branches) {
      if (matchesExcelCondition(serial, branch.op, branch.threshold)) {
        return formatExcelSectionOutcome(serial, branch.outcome, date1904);
      }
    }
  }
  if (rule.fallback) {
    return formatExcelSectionOutcome(serial, rule.fallback, date1904);
  }
  return formatExcelTemporalValue(serial, rule.kind, date1904);
}

/**
 * Translates relative A1 cell references in an OOXML shared formula by `(dRow, dCol)`,
 * preserving `$` absolute anchors (`$A$1`, `$A1`, `A$1`), quoted string literals (`"A1"`),
 * single-quoted sheet prefixes (`'Sheet A1'!B2`), and function names (`LOG10(`, `ATAN2(`).
 */
export function translateExcelSharedFormula(
  formula: string,
  dRow: number,
  dCol: number,
): string {
  if (dRow === 0 && dCol === 0) return formula;
  let out = "";
  let i = 0;
  const len = formula.length;
  while (i < len) {
    const ch = formula[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < len) {
        if (formula[j] === '"') {
          if (formula[j + 1] === '"') {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out += formula.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (formula[j] === "'") {
          if (formula[j + 1] === "'") {
            j += 2;
            continue;
          }
          j += 1;
          break;
        }
        j += 1;
      }
      out += formula.slice(i, j);
      i = j;
      continue;
    }

    if (ch === "[") {
      let j = i + 1;
      let depth = 1;
      while (j < len && depth > 0) {
        if (formula[j] === "'" && j + 1 < len) {
          j += 2;
          continue;
        }
        if (formula[j] === "[") depth += 1;
        else if (formula[j] === "]") depth -= 1;
        j += 1;
      }
      out += formula.slice(i, j);
      i = j;
      continue;
    }

    const prevCh = i > 0 ? formula[i - 1] : "";
    const validStart = !prevCh || !/[\p{L}\p{N}_.]/u.test(prevCh);
    const MAX_EXCEL_ROWS = 1_048_576;
    if (validStart) {
      const slice = formula.slice(i);
      // Preserve unquoted single-sheet (`Sheet1!`, `表A1!`) and 3D-sheet (`Q1:Q4!`, `表A1:表A3!`) prefixes verbatim
      const unquotedSheetPrefix = /^[\p{L}\p{N}_.]+(?::[\p{L}\p{N}_.]+)?!/u.exec(slice);
      if (unquotedSheetPrefix) {
        out += unquotedSheetPrefix[0];
        i += unquotedSheetPrefix[0].length;
        continue;
      }
      if (ch === "$" || /[A-Za-z]/.test(ch)) {
        const m = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d*)(?![\p{L}\p{N}_(!])/u.exec(slice);
        if (m) {
          const colAbs = m[1];
          const colLetters = m[2];
          const rowAbs = m[3];
          const rowNum = Number.parseInt(m[4], 10);
          const colIdx = colLetterToIndex(colLetters);
          if (colIdx >= 0 && Number.isFinite(rowNum) && rowNum <= MAX_EXCEL_ROWS) {
            const nextCol = colAbs === "$" ? colIdx : colIdx + dCol;
            const nextRow = rowAbs === "$" ? rowNum : rowNum + dRow;
            if (nextCol >= 0 && nextCol < MAX_EXCEL_COLS && nextRow >= 1 && nextRow <= MAX_EXCEL_ROWS) {
              out += `${colAbs}${colIndexToLetter(nextCol)}${rowAbs}${nextRow}`;
            } else {
              out += "#REF!";
            }
            i += m[0].length;
            continue;
          }
        }
        const colRange = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\p{L}\p{N}_(!])/u.exec(slice);
        if (colRange) {
          const c1 = colLetterToIndex(colRange[2]);
          const c2 = colLetterToIndex(colRange[4]);
          if (c1 >= 0 && c2 >= 0) {
            const nextC1 = colRange[1] === "$" ? c1 : c1 + dCol;
            const nextC2 = colRange[3] === "$" ? c2 : c2 + dCol;
            if (nextC1 >= 0 && nextC1 < MAX_EXCEL_COLS && nextC2 >= 0 && nextC2 < MAX_EXCEL_COLS) {
              out += `${colRange[1]}${colIndexToLetter(nextC1)}:${colRange[3]}${colIndexToLetter(nextC2)}`;
            } else {
              out += "#REF!";
            }
            i += colRange[0].length;
            continue;
          }
        }
      }
      if (prevCh !== ":" && (ch === "$" || /[1-9]/.test(ch))) {
        const rowRange = /^(\$?)([1-9]\d*):(\$?)([1-9]\d*)(?![\p{L}\p{N}_(!.])/u.exec(slice);
        if (rowRange) {
          const r1 = Number.parseInt(rowRange[2], 10);
          const r2 = Number.parseInt(rowRange[4], 10);
          if (
            Number.isFinite(r1) &&
            Number.isFinite(r2) &&
            r1 <= MAX_EXCEL_ROWS &&
            r2 <= MAX_EXCEL_ROWS
          ) {
            const nextR1 = rowRange[1] === "$" ? r1 : r1 + dRow;
            const nextR2 = rowRange[3] === "$" ? r2 : r2 + dRow;
            if (
              nextR1 >= 1 &&
              nextR1 <= MAX_EXCEL_ROWS &&
              nextR2 >= 1 &&
              nextR2 <= MAX_EXCEL_ROWS
            ) {
              out += `${rowRange[1]}${nextR1}:${rowRange[3]}${nextR2}`;
            } else {
              out += "#REF!";
            }
            i += rowRange[0].length;
            continue;
          }
        }
      }
    }

    out += ch;
    i += 1;
  }
  return out;
}

function parseWorksheetMatrix(
  sheetXml: string,
  sharedStrings: string[],
  temporalStyleMap: Map<number, ExcelTemporalRule>,
  date1904 = false,
): {
  matrix: string[][];
  formulas: Record<string, string>;
  hasFormulas: boolean;
  hasRichFeatures: boolean;
} {
  const rows: string[][] = [];
  const formulas: Record<string, string> = {};
  const sharedMasters = new Map<string, { formula: string; baseRow: number; baseCol: number }>();
  const pendingSharedFollowers: Array<{ si: string; rowIdx: number; colIdx: number }> = [];
  let maxCols = 0;
  let hasFormulas = false;
  let hasRichFeatures =
    /<(?:[A-Za-z0-9_-]+:)?(?:mergeCells|conditionalFormatting|dataValidations|drawing|tableParts)\b/.test(
      sheetXml,
    );

  const MAX_SPARSE_BLANK_GAP = 2000;
  forEachXmlElement(sheetXml, "row", (rowAttrs, rowBody) => {
    const rowNumRaw = parseXmlAttr(rowAttrs, "r");
    const explicitRowNum = rowNumRaw ? Number.parseInt(rowNumRaw, 10) : NaN;
    if (
      Number.isFinite(explicitRowNum) &&
      explicitRowNum > rows.length + 1 &&
      explicitRowNum - rows.length - 1 <= MAX_SPARSE_BLANK_GAP
    ) {
      while (rows.length < explicitRowNum - 1) {
        rows.push([]);
      }
    }
    const rowCells: string[] = [];
    let fallbackCol = 0;

    forEachXmlElement(rowBody, "c", (attrs, body) => {
      const ref = parseXmlAttr(attrs, "r");
      let colIdx = fallbackCol;
      if (ref) {
        const cleanedRef = ref.replace(/\$/g, "");
        const colMatch = /^([A-Za-z]+)\d*$/.exec(cleanedRef);
        if (colMatch) {
          const parsedCol = colLetterToIndex(colMatch[1]);
          if (parsedCol < 0) return; // Ignore out-of-range Excel columns (> XFD) to prevent OOM
          colIdx = parsedCol;
        }
      }
      if (colIdx < 0 || colIdx >= MAX_EXCEL_COLS) return;
      fallbackCol = colIdx + 1;

      const cellHasFormula = body.includes("<") && /<(?:[A-Za-z0-9_-]+:)?f\b/.test(body);
      if (cellHasFormula) {
        hasFormulas = true;
        hasRichFeatures = true;
        let formulaText = "";
        let sharedIndex: string | undefined;
        let isShared = false;
        forEachXmlElement(body, "f", (fAttrs, fBody) => {
          const fType = parseXmlAttr(fAttrs, "t");
          const si = parseXmlAttr(fAttrs, "si");
          const bodyTrim = fBody ? unescapeXml(fBody).trim() : "";
          if (fType === "shared" && si !== undefined) {
            isShared = true;
            sharedIndex = si;
          }
          if (!formulaText && bodyTrim) {
            formulaText = bodyTrim;
          }
        });
        const curRowIdx = rows.length;
        if (formulaText) {
          formulas[`${curRowIdx}:${colIdx}`] = formulaText;
          if (isShared && sharedIndex !== undefined) {
            sharedMasters.set(sharedIndex, {
              formula: formulaText,
              baseRow: curRowIdx,
              baseCol: colIdx,
            });
          }
        } else if (isShared && sharedIndex !== undefined) {
          const master = sharedMasters.get(sharedIndex);
          if (master) {
            formulas[`${curRowIdx}:${colIdx}`] = translateExcelSharedFormula(
              master.formula,
              curRowIdx - master.baseRow,
              colIdx - master.baseCol,
            );
          } else {
            pendingSharedFollowers.push({ si: sharedIndex, rowIdx: curRowIdx, colIdx });
          }
        }
      }

      const cellType = parseXmlAttr(attrs, "t") ?? "n";
      const styleIdx = Number.parseInt(parseXmlAttr(attrs, "s") ?? "-1", 10);
      let val = "";

      if (cellType === "inlineStr") {
        val = extractTextRunsXml(body);
      } else {
        let rawV = "";
        forEachXmlElement(body, "v", (_vAttrs, vBody) => {
          if (!rawV && vBody) rawV = unescapeXml(vBody);
        });
        if (cellType === "s") {
          const sIdx = Number.parseInt(rawV, 10);
          val = Number.isFinite(sIdx) ? (sharedStrings[sIdx] ?? "") : "";
        } else if (cellType === "b") {
          const lower = rawV.trim().toLowerCase();
          val = lower === "" ? "" : lower === "1" || lower === "true" ? "TRUE" : "FALSE";
        } else if (cellType === "str") {
          val = decodeOoxmlXstring(rawV);
        } else if (cellType === "e") {
          val = rawV;
        } else if (rawV !== "" && temporalStyleMap.has(styleIdx)) {
          hasRichFeatures = true;
          const num = Number(rawV);
          const temporalRule = temporalStyleMap.get(styleIdx)!;
          val = Number.isFinite(num)
            ? formatExcelTemporalWithRule(num, temporalRule, date1904)
            : rawV;
        } else {
          val = rawV;
        }
      }

      if (val !== "" || cellHasFormula) {
        while (rowCells.length < colIdx) rowCells.push("");
        if (val !== "") {
          rowCells[colIdx] = val;
        } else if (rowCells.length <= colIdx) {
          rowCells[colIdx] = "";
        }
        if (colIdx + 1 > maxCols) maxCols = colIdx + 1;
      }
    });
    rows.push(rowCells);
  });

  for (const follower of pendingSharedFollowers) {
    const master = sharedMasters.get(follower.si);
    if (master) {
      formulas[`${follower.rowIdx}:${follower.colIdx}`] = translateExcelSharedFormula(
        master.formula,
        follower.rowIdx - master.baseRow,
        follower.colIdx - master.baseCol,
      );
    }
  }

  const matrix = rows.map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push("");
    return padded;
  });
  return { matrix, formulas, hasFormulas, hasRichFeatures };
}

export function parseXlsxBase64(base64: string): XlsxWorkbookParseResult {
  const bytes = base64ToBytes(base64);
  let declaredUnzippedBytes = 0;
  const archive = unzipSync(bytes, {
    filter: (file) => {
      declaredUnzippedBytes += Math.max(0, file.originalSize || 0);
      if (declaredUnzippedBytes > MAX_UNZIPPED_XLSX_BYTES) {
        throw new Error(
          tLib("Excel 工作簿解压后体积超过安全上限（{mb} MB）", {
            mb: Math.round(MAX_UNZIPPED_XLSX_BYTES / (1024 * 1024)),
          }),
        );
      }
      return true;
    },
  });
  let actualUnzippedBytes = 0;
  for (const data of Object.values(archive)) {
    actualUnzippedBytes += data.byteLength;
    if (actualUnzippedBytes > MAX_UNZIPPED_XLSX_BYTES) {
      throw new Error(
        tLib("Excel 工作簿解压后体积超过安全上限（{mb} MB）", {
          mb: Math.round(MAX_UNZIPPED_XLSX_BYTES / (1024 * 1024)),
        }),
      );
    }
  }
  const readText = (path: string): string | undefined => {
    const key = Object.keys(archive).find((k) => k.toLowerCase() === path.toLowerCase());
    return key ? strFromU8(archive[key]) : undefined;
  };

  const sharedStringsXml = readText("xl/sharedStrings.xml");
  const sharedStrings = sharedStringsXml ? parseSharedStrings(sharedStringsXml) : [];
  const temporalStyleMap = parseTemporalStyleMap(readText("xl/styles.xml"));

  const workbookXml = readText("xl/workbook.xml") ?? "";
  const relsXml = readText("xl/_rels/workbook.xml.rels") ?? "";
  const workbookPrMatch = workbookXml.match(new RegExp(`<${XML_NS}workbookPr\\b(${XML_ATTRS})\\/?>`));
  const date1904Attr = workbookPrMatch ? parseXmlAttr(workbookPrMatch[1], "date1904") : undefined;
  const isDate1904 = date1904Attr === "1" || date1904Attr?.toLowerCase() === "true";

  const resolveZipTarget = (rawTarget: string): string => {
    const slashNorm = rawTarget.replace(/\\/g, "/");
    const baseParts = slashNorm.startsWith("/") ? [] : ["xl"];
    for (const seg of slashNorm.split("/")) {
      if (!seg || seg === ".") continue;
      if (seg === "..") {
        baseParts.pop();
      } else {
        let decoded = seg;
        try {
          decoded = decodeURIComponent(seg);
        } catch {
          // Keep raw segment if percent-encoding is malformed
        }
        baseParts.push(decoded);
      }
    }
    return baseParts.join("/");
  };

  const relTargets = new Map<string, string>();
  const relPattern = new RegExp(`<${XML_NS}Relationship\\b(${XML_ATTRS})\\/?>`, "g");
  let m: RegExpExecArray | null;
  while ((m = relPattern.exec(relsXml)) !== null) {
    const id = parseXmlAttr(m[1], "Id");
    const target = parseXmlAttr(m[1], "Target");
    if (id && target) {
      relTargets.set(id, resolveZipTarget(target));
    }
  }

  const sheets: XlsxWorkbookSheet[] = [];
  let hasFormulas = false;
  let hasRichFeatures = false;
  const sheetPattern = new RegExp(`<${XML_NS}sheet\\b(${XML_ATTRS})\\/?>`, "g");
  while ((m = sheetPattern.exec(workbookXml)) !== null) {
    const name = parseXmlAttr(m[1], "name") || `Sheet${sheets.length + 1}`;
    const rId = parseXmlNamespacedAttr(m[1], "id");
    const target = (rId ? relTargets.get(rId) : undefined) ?? `xl/worksheets/sheet${sheets.length + 1}.xml`;
    const sheetXml = readText(target);
    if (!sheetXml) continue;
    const parsedSheet = parseWorksheetMatrix(sheetXml, sharedStrings, temporalStyleMap, isDate1904);
    if (parsedSheet.hasFormulas) hasFormulas = true;
    if (parsedSheet.hasRichFeatures) hasRichFeatures = true;
    const matrix = parsedSheet.matrix;
    let csv = matrix.length > 0 ? Papa.unparse(matrix) : "";
    if (matrix.length > 1 && matrix[0].length === 1 && matrix[matrix.length - 1][0] === "") {
      const eol = csv.includes("\r\n") ? "\r\n" : "\n";
      if (csv.endsWith(eol)) {
        csv = `${csv}""`;
      }
    }
    const sheetFormulas =
      Object.keys(parsedSheet.formulas).length > 0 ? parsedSheet.formulas : undefined;
    sheets.push({
      name,
      csv,
      ...(sheetFormulas ? { formulas: sheetFormulas } : {}),
    });
  }

  if (sheets.length === 0) {
    sheets.push({ name: "Sheet1", csv: "" });
  }
  return { sheets, hasFormulas, hasRichFeatures };
}

function sanitizeSheetName(name: string, index: number, used: Set<string>): string {
  const cleaned = sanitizeWorksheetTitle(name || `Sheet${index + 1}`) || `Sheet${index + 1}`;
  const codePoints = Array.from(cleaned);
  let candidate = cleaned;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`;
    const prefix = codePoints
      .slice(0, Math.max(0, 31 - suffix.length))
      .join("")
      .replace(/'+$/, "");
    candidate = `${prefix}${suffix}`;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function visualWidthUnits(text: string): number {
  let maxLine = 0;
  for (const line of text.split(/\r?\n/)) {
    let units = 0;
    for (const ch of line) {
      units += /[^\u0000-\u00ff]/.test(ch) ? 2 : 1;
    }
    if (units > maxLine) maxLine = units;
  }
  return maxLine;
}

function countSignificantDigits(numStr: string): number {
  const unsigned = numStr.replace(/^[+-]/, "").replace(".", "");
  const stripped = unsigned.replace(/^0+/, "").replace(/0+$/, "");
  return stripped.length;
}

function isSafeExcelNumeric(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed !== raw) return false;
  // Leading zeros like "00123", negative/positive >=16-digit IDs, or >15 significant digits MUST stay text
  // because Excel IEEE-754 numeric cells silently truncate beyond 15 significant digits!
  if (isSnowflakeLikeId(trimmed) || /^-?\d{16,}$/.test(trimmed)) return false;
  if (/^-?0\d+/.test(trimmed)) return false;
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed)) return false;
  if (countSignificantDigits(trimmed) > 15) return false;
  const n = Number(trimmed);
  return Number.isFinite(n);
}

function buildWorksheetXml(
  matrix: string[][],
  options: { freezeHeader: boolean; autoWidth: boolean; isFirstSheet: boolean },
): string {
  const colCount = matrix.reduce((max, row) => Math.max(max, row.length), 0);

  let colsXml = "";
  if (options.autoWidth && colCount > 0) {
    const colWidths = Array.from({ length: colCount }, (_, colIdx) => {
      let maxU = 8;
      const sampleLimit = Math.min(matrix.length, 300);
      for (let r = 0; r < sampleLimit; r += 1) {
        const u = visualWidthUnits(matrix[r]?.[colIdx] ?? "");
        if (u > maxU) maxU = u;
      }
      return Math.min(54, Math.max(10, maxU + 3));
    });
    colsXml = `<cols>${colWidths
      .map(
        (w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`,
      )
      .join("")}</cols>`;
  }

  const tabSelectedAttr = options.isFirstSheet ? ' tabSelected="1"' : "";
  const sheetViewsXml = options.freezeHeader && matrix.length > 0
    ? `<sheetViews><sheetView${tabSelectedAttr} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView${tabSelectedAttr} workbookViewId="0"/></sheetViews>`;

  const rowsXml = matrix
    .map((row, rowIdx) => {
      const rowNum = rowIdx + 1;
      const isHeader = options.freezeHeader && rowIdx === 0;
      const cells = row
        .map((cellVal, colIdx) => {
          const ref = `${colIndexToLetter(colIdx)}${rowNum}`;
          if (isHeader) {
            return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(encodeOoxmlXstring(cellVal))}</t></is></c>`;
          }
          if (cellVal === "") return "";
          if (cellVal === "TRUE" || cellVal === "FALSE") {
            return `<c r="${ref}" t="b"><v>${cellVal === "TRUE" ? "1" : "0"}</v></c>`;
          }
          if (isSafeExcelNumeric(cellVal)) {
            return `<c r="${ref}" t="n"><v>${cellVal}</v></c>`;
          }
          // Style 2 = explicit '@' text format so long IDs, >15-digit decimals, and leading-zero codes never corrupt in Excel
          const trimmedCell = cellVal.trim();
          const styleAttr =
            isSnowflakeLikeId(trimmedCell) ||
            /^-?\d{16,}$/.test(trimmedCell) ||
            /^-?0\d+$/.test(trimmedCell)
              ? ' s="2"'
              : "";
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(encodeOoxmlXstring(cellVal))}</t></is></c>`;
        })
        .filter(Boolean)
        .join("");
      return `<row r="${rowNum}">${cells}</row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViewsXml}
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
</worksheet>`;
}

export function buildXlsxBase64(
  sheets: { name: string; matrix: string[][] }[],
  options?: { freezeHeader?: boolean; autoWidth?: boolean },
): string {
  const freezeHeader = options?.freezeHeader ?? true;
  const autoWidth = options?.autoWidth ?? true;
  const safeSheets = sheets.length > 0 ? sheets : [{ name: "Sheet1", matrix: [] }];
  const usedNames = new Set<string>();
  const normalized = safeSheets.map((s, idx) => ({
    name: sanitizeSheetName(s.name, idx, usedNames),
    matrix: s.matrix,
  }));

  const files: Record<string, Uint8Array> = {};

  const overridesXml = normalized
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");

  files["[Content_Types].xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overridesXml}
</Types>`);

  files["_rels/.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);

  const workbookSheetsXml = normalized
    .map(
      (s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join("");

  files["xl/workbook.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheetsXml}</sheets>
</workbook>`);

  const wbRelsXml = [
    ...normalized.map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    ),
    `<Relationship Id="rId${normalized.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
  ].join("");

  files["xl/_rels/workbook.xml.rels"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelsXml}
</Relationships>`);

  // Style 0 = General, Style 1 = Bold tinted header, Style 2 = '@' Text (Snowflake ID safe!)
  files["xl/styles.xml"] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="2">
    <font><sz val="11"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`);

  normalized.forEach((s, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      buildWorksheetXml(s.matrix, { freezeHeader, autoWidth, isFirstSheet: i === 0 }),
    );
  });

  const zipped = zipSync(files, { level: 6 });
  return bytesToBase64(zipped);
}

export function buildXlsxBase64FromCsvTable(
  table: CsvTable,
  rows: CsvGridRow[],
  options?: { sheetName?: string; includeKeys?: string[]; hasHeader?: boolean },
): string {
  const keys =
    options?.includeKeys && options.includeKeys.length > 0 ? options.includeKeys : table.keys;
  const headers = keys.map((k) => {
    const idx = table.keys.indexOf(k);
    return idx >= 0 ? table.headers[idx] : k;
  });
  const matrix: string[][] = [];
  if (options?.hasHeader !== false) {
    matrix.push(headers);
  }
  for (const row of rows) {
    matrix.push(keys.map((k) => row[k] ?? ""));
  }
  return buildXlsxBase64([{ name: options?.sheetName ?? "Sheet1", matrix }], {
    freezeHeader: options?.hasHeader !== false,
    autoWidth: true,
  });
}

export function buildXlsxBase64FromWorkbookSheets(
  sheets: XlsxWorkbookSheet[],
  options?: { freezeHeader?: boolean; autoWidth?: boolean },
): string {
  return buildXlsxBase64(
    sheets.map((s) => {
      // Every worksheet is serialized internally using comma `,` by parseXlsxBase64, so force `,` here
      // to prevent 1-column sheets containing `;`, `|`, or `\t` from splitting into corrupted columns!
      const normalizedCsv = s.csv.replace(/\r?\n$/, "");
      const parsed =
        normalizedCsv.length === 0
          ? { data: [] as string[][] }
          : Papa.parse<string[]>(normalizedCsv, { delimiter: ",", skipEmptyLines: false });
      const rows = parsed.data.map((row) => row.map((cell) => cell ?? ""));
      return { name: s.name, matrix: rows };
    }),
    { freezeHeader: options?.freezeHeader ?? false, autoWidth: options?.autoWidth ?? true },
  );
}
