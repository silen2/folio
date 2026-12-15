import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import Papa from "papaparse";
import type { CsvGridRow, CsvTable, XlsxWorkbookSheet } from "../types/workspace";
import { isSnowflakeLikeId } from "./csvWorkbench";
import { sanitizeWorksheetTitle } from "./csv";

export interface XlsxWorkbookParseResult {
  sheets: XlsxWorkbookSheet[];
}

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

function colLetterToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    index = index * 26 + (upper.charCodeAt(i) - 64);
  }
  return index - 1;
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
  // Strip Japanese/CJK phonetic ruby runs (<rPh>...</rPh>) so furigana isn't concatenated into cell text
  const withoutPhonetic = fragment.replace(
    new RegExp(`<${XML_NS}rPh\\b[^>]*?(?:\\/>|>[\\s\\S]*?<\\/${XML_NS}rPh>)`, "g"),
    "",
  );
  // Match both self-closing <t/> and <t ...>text</t> (including namespace-prefixed <x:t>)
  const tPattern = new RegExp(`<${XML_NS}t\\b[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/${XML_NS}t>)`, "g");
  let combined = "";
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tPattern.exec(withoutPhonetic)) !== null) {
    if (tMatch[1] !== undefined) {
      combined += unescapeXml(tMatch[1]);
    }
  }
  return combined;
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siPattern = new RegExp(`<${XML_NS}si\\b[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/${XML_NS}si>)`, "g");
  let match: RegExpExecArray | null;
  while ((match = siPattern.exec(xml)) !== null) {
    strings.push(match[1] !== undefined ? extractTextRunsXml(match[1]) : "");
  }
  return strings;
}

export type ExcelTemporalKind = "date" | "time" | "duration";
export type ExcelGuardOp = "=" | "<=" | "<" | ">=" | ">" | "<>";

export interface ExcelTemporalGuard {
  op: ExcelGuardOp;
  threshold: number;
  literal: string;
}

export interface ExcelTemporalRule {
  kind: ExcelTemporalKind;
  guards?: ExcelTemporalGuard[];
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

function parseExcelConditionalGuard(
  rawSection: string,
  withoutQuoted: string,
): ExcelTemporalGuard | null {
  const condMatch = EXCEL_CONDITIONAL_BRACKET_RE.exec(withoutQuoted);
  if (!condMatch) return null;
  const threshold = Number(condMatch[2]);
  if (!Number.isFinite(threshold)) return null;
  const bare = withoutQuoted.replace(/\[[^\]]*\]/g, " ").replace(/[_*]./g, " ");
  if (/[0#?@]/.test(bare) || /\b(?:general|standard)\b/i.test(bare)) {
    return null;
  }
  return {
    op: condMatch[1] as ExcelGuardOp,
    threshold,
    literal: extractExcelGuardLiteral(rawSection),
  };
}

function invertExcelGuardOp(op: ExcelGuardOp): ExcelGuardOp {
  switch (op) {
    case "=":
      return "<>";
    case "<>":
      return "=";
    case "<":
      return ">=";
    case "<=":
      return ">";
    case ">":
      return "<=";
    case ">=":
      return "<";
  }
}

function matchesExcelGuard(num: number, guard: ExcelTemporalGuard): boolean {
  switch (guard.op) {
    case "=":
      return num === guard.threshold;
    case "<=":
      return num <= guard.threshold;
    case "<":
      return num < guard.threshold;
    case ">=":
      return num >= guard.threshold;
    case ">":
      return num > guard.threshold;
    case "<>":
      return num !== guard.threshold;
  }
}

export function parseExcelTemporalRule(rawCode: string): ExcelTemporalRule | null {
  const sections = splitExcelFormatSections(rawCode);
  if (sections.length === 0) return null;

  const firstWithoutQuoted = stripExcelQuotedAndEscaped(sections[0]);
  const firstKind = classifyExcelTemporalSection(firstWithoutQuoted);
  if (firstKind) {
    // If section 1 is a conditional temporal section followed by a static literal else section
    // (e.g. `[>0]yyyy-mm-dd;""` or `[>0]yyyy-mm-dd;"N/A"`), capture the inverted guard so
    // non-matching numbers render the literal instead of fabricating 1899-12-30.
    if (sections.length >= 2) {
      const firstCond = EXCEL_CONDITIONAL_BRACKET_RE.exec(firstWithoutQuoted);
      if (firstCond) {
        const threshold = Number(firstCond[2]);
        const sec2WithoutQuoted = stripExcelQuotedAndEscaped(sections[1]);
        const sec2HasCond = EXCEL_CONDITIONAL_BRACKET_RE.test(sec2WithoutQuoted);
        const sec2Bare = sec2WithoutQuoted.replace(/\[[^\]]*\]/g, " ").replace(/[_*]./g, " ");
        if (
          Number.isFinite(threshold) &&
          !sec2HasCond &&
          !/[0#?@]/.test(sec2Bare) &&
          !/\b(?:general|standard)\b/i.test(sec2Bare) &&
          classifyExcelTemporalSection(sec2WithoutQuoted) === null
        ) {
          return {
            kind: firstKind,
            guards: [
              {
                op: invertExcelGuardOp(firstCond[1] as ExcelGuardOp),
                threshold,
                literal: extractExcelGuardLiteral(sections[1]),
              },
            ],
          };
        }
      }
    }
    return { kind: firstKind };
  }

  // If section 1 is a conditional zero/negative suppression guard (e.g. `[=0]"";yyyy-mm-dd`,
  // `[<=0]"N/A";yyyy/mm/dd`, `[<0]"";[=0]"-";hh:mm:ss;@`), collect each preceding conditional
  // guard section and inspect subsequent non-text value sections (2..3) for the temporal format.
  const firstGuard = parseExcelConditionalGuard(sections[0], firstWithoutQuoted);
  if (!firstGuard) {
    return null;
  }

  const guards: ExcelTemporalGuard[] = [firstGuard];
  const maxSections = Math.min(sections.length, 3);
  for (let i = 1; i < maxSections; i += 1) {
    const secWithoutQuoted = stripExcelQuotedAndEscaped(sections[i]);
    // Skip text sections containing unquoted `@`
    if (secWithoutQuoted.includes("@")) continue;
    const kind = classifyExcelTemporalSection(secWithoutQuoted);
    if (kind) {
      return { kind, guards };
    }
    const nextGuard = parseExcelConditionalGuard(sections[i], secWithoutQuoted);
    if (nextGuard) {
      guards.push(nextGuard);
      continue;
    }
    return null;
  }
  return null;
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

  const customFormats = new Map<number, ExcelTemporalRule>();
  const numFmtPattern = new RegExp(`<${XML_NS}numFmt\\b(${XML_ATTRS})\\/?>`, "g");
  let m: RegExpExecArray | null;
  while ((m = numFmtPattern.exec(stylesXml)) !== null) {
    const idStr = parseXmlAttr(m[1], "numFmtId");
    const code = parseXmlAttr(m[1], "formatCode") ?? "";
    const id = idStr ? Number.parseInt(idStr, 10) : NaN;
    if (Number.isFinite(id)) {
      const rule = parseExcelTemporalRule(code);
      if (rule) customFormats.set(id, rule);
    }
  }

  const cellXfsMatch = stylesXml.match(
    new RegExp(`<${XML_NS}cellXfs\\b${XML_ATTRS}>([\\s\\S]*?)<\\/${XML_NS}cellXfs>`),
  );
  if (!cellXfsMatch) return styleMap;
  const xfPattern = new RegExp(`<${XML_NS}xf\\b(${XML_ATTRS}?)(?:\\/>|>[\\s\\S]*?<\\/${XML_NS}xf>)`, "g");
  let idx = 0;
  while ((m = xfPattern.exec(cellXfsMatch[1])) !== null) {
    const numFmtId = Number.parseInt(parseXmlAttr(m[1], "numFmtId") ?? "0", 10);
    let rule: ExcelTemporalRule | undefined = customFormats.get(numFmtId);
    if (!rule) {
      if (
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
    }
    if (rule) {
      styleMap.set(idx, rule);
    }
    idx += 1;
  }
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

function formatExcelTemporalWithRule(
  serial: number,
  rule: ExcelTemporalRule,
  date1904 = false,
): string {
  if (rule.guards) {
    for (const guard of rule.guards) {
      if (matchesExcelGuard(serial, guard)) {
        return guard.literal;
      }
    }
  }
  return formatExcelTemporalValue(serial, rule.kind, date1904);
}

function parseWorksheetMatrix(
  sheetXml: string,
  sharedStrings: string[],
  temporalStyleMap: Map<number, ExcelTemporalRule>,
  date1904 = false,
): string[][] {
  const rows: string[][] = [];
  let maxCols = 0;

  // Handle both self-closing <row .../> and populated <row ...>...</row> (including namespace prefixes)
  const rowPattern = new RegExp(`<${XML_NS}row\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${XML_NS}row>)`, "g");
  const cellPattern = new RegExp(`<${XML_NS}c\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${XML_NS}c>)`, "g");
  const vPattern = new RegExp(`<${XML_NS}v\\b[^>]*>([\\s\\S]*?)<\\/${XML_NS}v>`);
  const MAX_SPARSE_BLANK_GAP = 2000;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowPattern.exec(sheetXml)) !== null) {
    const rowAttrs = rowMatch[1] ?? "";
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
    const rowBody = rowMatch[2] ?? "";
    const rowCells: string[] = [];
    let fallbackCol = 0;

    cellPattern.lastIndex = 0;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellPattern.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const ref = parseXmlAttr(attrs, "r");
      let colIdx = fallbackCol;
      if (ref) {
        const colLetters = ref.replace(/\d+$/, "");
        if (colLetters) colIdx = colLetterToIndex(colLetters);
      }
      fallbackCol = colIdx + 1;

      const cellType = parseXmlAttr(attrs, "t") ?? "n";
      const styleIdx = Number.parseInt(parseXmlAttr(attrs, "s") ?? "-1", 10);
      let val = "";

      if (cellType === "inlineStr") {
        val = extractTextRunsXml(body);
      } else {
        const vMatch = body.match(vPattern);
        const rawV = vMatch ? unescapeXml(vMatch[1]) : "";
        if (cellType === "s") {
          const sIdx = Number.parseInt(rawV, 10);
          val = Number.isFinite(sIdx) ? (sharedStrings[sIdx] ?? "") : "";
        } else if (cellType === "b") {
          val = rawV === "" ? "" : rawV === "1" ? "TRUE" : "FALSE";
        } else if (cellType === "str" || cellType === "e") {
          val = rawV;
        } else if (rawV !== "" && temporalStyleMap.has(styleIdx)) {
          const num = Number(rawV);
          const temporalRule = temporalStyleMap.get(styleIdx)!;
          val = Number.isFinite(num)
            ? formatExcelTemporalWithRule(num, temporalRule, date1904)
            : rawV;
        } else {
          val = rawV;
        }
      }

      if (val !== "") {
        while (rowCells.length < colIdx) rowCells.push("");
        rowCells[colIdx] = val;
        if (colIdx + 1 > maxCols) maxCols = colIdx + 1;
      }
    }
    rows.push(rowCells);
  }

  return rows.map((r) => {
    const padded = [...r];
    while (padded.length < maxCols) padded.push("");
    return padded;
  });
}

export function parseXlsxBase64(base64: string): XlsxWorkbookParseResult {
  const bytes = base64ToBytes(base64);
  const archive = unzipSync(bytes);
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
  const sheetPattern = new RegExp(`<${XML_NS}sheet\\b(${XML_ATTRS})\\/?>`, "g");
  while ((m = sheetPattern.exec(workbookXml)) !== null) {
    const name = parseXmlAttr(m[1], "name") || `Sheet${sheets.length + 1}`;
    const rId = parseXmlNamespacedAttr(m[1], "id");
    const target = (rId ? relTargets.get(rId) : undefined) ?? `xl/worksheets/sheet${sheets.length + 1}.xml`;
    const sheetXml = readText(target);
    if (!sheetXml) continue;
    const matrix = parseWorksheetMatrix(sheetXml, sharedStrings, temporalStyleMap, isDate1904);
    let csv = matrix.length > 0 ? Papa.unparse(matrix) : "";
    if (matrix.length > 1 && matrix[0].length === 1 && matrix[matrix.length - 1][0] === "") {
      const eol = csv.includes("\r\n") ? "\r\n" : "\n";
      if (csv.endsWith(eol)) {
        csv = `${csv}""`;
      }
    }
    sheets.push({ name, csv });
  }

  if (sheets.length === 0) {
    sheets.push({ name: "Sheet1", csv: "" });
  }
  return { sheets };
}

function sanitizeSheetName(name: string, index: number, used: Set<string>): string {
  const cleaned = sanitizeWorksheetTitle(name || `Sheet${index + 1}`) || `Sheet${index + 1}`;
  let candidate = cleaned;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${counter}`;
    candidate = `${cleaned.slice(0, 31 - suffix.length).replace(/'+$/, "")}${suffix}`;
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
            return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(cellVal)}</t></is></c>`;
          }
          if (cellVal === "") return "";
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
          return `<c r="${ref}" t="inlineStr"${styleAttr}><is><t xml:space="preserve">${escapeXml(cellVal)}</t></is></c>`;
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

export function buildXlsxBase64FromWorkbookSheets(sheets: XlsxWorkbookSheet[]): string {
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
    { freezeHeader: true, autoWidth: true },
  );
}
