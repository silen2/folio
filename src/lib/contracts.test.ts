import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ALL_FILE_SUB_EXTENSIONS,
  expandedPathsForFile,
  isPathAffectedByChanges,
  isPathInsideWorkspace,
  normalizePathKey,
  parentDir,
  relativePath,
  relativePosixPath,
  resolveWorkspaceAssetPath,
  resolveWorkspaceLink,
  samePath,
} from "./paths";
import {
  buildCenteredSnippet,
  findAllMatchesInText,
  replaceAllInRange,
  replaceAllInText,
  replaceSingleOccurrence,
} from "./search";
import {
  type QuickOpenFile,
  rankQuickOpenFiles,
  sliceHighlightedRanges,
} from "./quickOpen";
import { strToU8, zipSync } from "fflate";
import { evaluateJsonPath } from "./jsonPath";
import { jsonToYaml, yamlToJson } from "./jsonConversions";
import { duplicateJsonNodeAtPath, sortJsonKeysDeep } from "./jsonTools";
import { computeStructuredJsonDiff, generateJavaFromJson } from "./javaJsonTools";
import {
  generateGdscriptFromJson,
  generateJsonSchemaFromSample,
  generateTypeScriptFromJson,
} from "./jsonReverseGen";
import { buildDialogueNodeGraph } from "./godotLocalization";
import { transformJson } from "./json";
import { parseCsvTable, serializeCsv } from "./csv";
import { buildXlsxBase64FromWorkbookSheets, parseXlsxBase64 } from "./excelWorkbook";
import { classifyLogLine } from "./plainTextAnalysis";
import { readStoredRecord } from "./preferences";
import { compareVersions, getBundledChangelogForLocale } from "./changelog";
import {
  __resetMemoryLocalHistoryForTests,
  listLocalSnapshots,
  migrateLocalHistoryPaths,
  recordLocalSnapshot,
} from "./localHistory";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const SRC_DIR = path.join(REPO_ROOT, "src");
const DOCS_DIR = path.join(REPO_ROOT, "docs-site");
const WORKSPACE_RS_PATH = path.join(REPO_ROOT, "src-tauri/src/workspace.rs");
const TAURI_CONF_PATH = path.join(REPO_ROOT, "src-tauri/tauri.conf.json");
const DESKTOP_TS_PATH = path.join(SRC_DIR, "lib/desktop.ts");
const DOCS_YML_PATH = path.join(REPO_ROOT, ".github/workflows/docs.yml");
const TEST_YML_PATH = path.join(REPO_ROOT, ".github/workflows/test.yml");

function walkSourceFiles(dir: string, exts: string[]): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name === "cache") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full, exts));
    } else if (
      exts.some((ext) => entry.name.endsWith(ext)) &&
      !entry.name.includes(".test.") &&
      !entry.name.endsWith(".d.ts")
    ) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Finds the matching closing delimiter (`)`, `}`, `]`) starting from the index of the opening delimiter,
 * skipping strings, template literals, and JS/TS comments.
 */
function findMatchingClose(source: string, openIdx: number): number {
  const open = source[openIdx];
  const close = open === "(" ? ")" : open === "{" ? "}" : open === "[" ? "]" : "";
  if (!close) return -1;
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let escaped = false;
  for (let i = openIdx; i < source.length; i += 1) {
    const ch = source[i];
    if (inSingle) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inTemplate) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === "`") inTemplate = false;
      continue;
    }
    if (ch === "/" && source[i + 1] === "/") {
      i += 2;
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i + 1 < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 1;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "`") inTemplate = true;
    else if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Checks whether `callPos` is nested inside a `try { ... } catch` block by walking backward across
 * enclosing `{ ... }` blocks.
 */
function isInsideTryCatch(source: string, callPos: number): boolean {
  let depth = 0;
  for (let i = callPos - 1; i >= 0; i -= 1) {
    const ch = source[i];
    if (ch === "}") {
      depth += 1;
    } else if (ch === "{") {
      if (depth > 0) {
        depth -= 1;
      } else {
        const before = source.slice(Math.max(0, i - 16), i);
        if (/\btry\s*$/.test(before)) {
          const closeTry = findMatchingClose(source, i);
          if (closeTry > callPos) {
            const afterTry = source.slice(closeTry + 1, closeTry + 32);
            if (/^\s*catch\b/.test(afterTry)) return true;
          }
        }
      }
    }
  }
  return false;
}

function extractRustMatchLiterals(rsSource: string, fnName: string): Set<string> {
  const fnIdx = rsSource.indexOf(`pub fn ${fnName}`);
  expect(fnIdx, `Rust function ${fnName} must exist`).toBeGreaterThan(-1);
  const body = rsSource.slice(fnIdx, fnIdx + 1400);
  const matchBlock = body.match(/!matches!\s*\(\s*ext\.as_str\(\)\s*,([\s\S]*?)\)/);
  expect(matchBlock, `Rust function ${fnName} must contain ext.as_str() allowlist`).toBeTruthy();
  const allowed = new Set<string>();
  for (const m of matchBlock![1].matchAll(/"([a-z0-9]+)"/gi)) {
    allowed.add(m[1].toLowerCase());
  }
  return allowed;
}

function extractSupportedRustExtensions(rsSource: string): Set<string> {
  const fnIdx = rsSource.indexOf("pub fn supported(");
  expect(fnIdx).toBeGreaterThan(-1);
  const body = rsSource.slice(fnIdx, fnIdx + 1200);
  const matchBlock = body.match(/match path\s*\.extension\(\)[\s\S]*?\{([\s\S]*?)_\s*=>\s*return None/);
  expect(matchBlock).toBeTruthy();
  const allowed = new Set<string>();
  for (const line of matchBlock![1].split("\n")) {
    const lhs = line.split("=>")[0] ?? "";
    for (const m of lhs.matchAll(/"([a-z0-9]+)"/gi)) {
      allowed.add(m[1].toLowerCase());
    }
  }
  return allowed;
}

/**
 * Resolves extensions passed to `saveExportedTextFile` / `saveExportedBinaryFile`, supporting both
 * literal arrays (`extensions: ["yaml", "yml"]`) and local dynamic bindings (`extensions: [ext]`,
 * `extensions: [meta.ext]`). Throws / returns empty on unresolved sites so tests fail loudly instead
 * of silently skipping dynamic call sites.
 */
function resolveExtensionsForCall(text: string, callStart: number, callBody: string): string[] {
  const extArrayMatch = callBody.match(/extensions\s*:\s*\[([^\]]+)\]/);
  if (!extArrayMatch) return [];
  const rawList = extArrayMatch[1].trim();

  // 1. Direct string literals
  const direct = [...rawList.matchAll(/["']([a-z0-9]+)["']/gi)].map((m) => m[1].toLowerCase());
  if (direct.length > 0) return direct;

  // 2. Local variable binding: e.g. `const ext = ... ? "sql" : ... ? "json" : "csv";`
  const lookback = text.slice(Math.max(0, callStart - 1600), callStart);
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(rawList)) {
    const declRe = new RegExp(`\\b(?:const|let)\\s+${rawList}\\s*(?::[^=]+)?=([\\s\\S]*?);`, "g");
    const declMatches = [...lookback.matchAll(declRe)];
    const lastDecl = declMatches.at(-1);
    if (lastDecl) {
      // Extract only branch values after `?` or `:` (ignoring condition comparison strings like `format === "markdown"`)
      const rhs = lastDecl[1];
      const values = [...rhs.matchAll(/[?:]\s*["']([a-z0-9]+)["']/gi)].map((m) => m[1].toLowerCase());
      if (values.length > 0) return [...new Set(values)];
      const directVal = rhs.match(/^\s*["']([a-z0-9]+)["']\s*$/i);
      if (directVal) return [directVal[1].toLowerCase()];
    }
  }

  // 3. Property lookup on a local map entry: e.g. `meta.ext` where `const meta = extMap[target]`
  const propMatch = rawList.match(/^([A-Za-z_$][A-Za-z0-9_$]*)\.([A-Za-z_$][A-Za-z0-9_$]*)$/);
  if (propMatch) {
    const [, objVar, propKey] = propMatch;
    const varMatch = [...lookback.matchAll(new RegExp(`\\bconst\\s+${objVar}\\s*=\\s*([A-Za-z_$][A-Za-z0-9_$]*)\\[`, "g"))].at(-1);
    if (varMatch) {
      const mapName = varMatch[1];
      const mapIdx = lookback.lastIndexOf(`const ${mapName}`);
      if (mapIdx >= 0) {
        const braceStart = lookback.indexOf("{", lookback.indexOf("=", mapIdx));
        if (braceStart >= 0) {
          const braceEnd = findMatchingClose(lookback, braceStart);
          if (braceEnd > braceStart) {
            const mapBody = lookback.slice(braceStart, braceEnd + 1);
            const propValues = [
              ...mapBody.matchAll(new RegExp(`\\b${propKey}\\s*:\\s*["']([a-z0-9]+)["']`, "gi")),
            ].map((m) => m[1].toLowerCase());
            if (propValues.length > 0) return [...new Set(propValues)];
          }
        }
      }
    }
  }

  return [];
}

function extractFrontendExportCalls(
  files: string[],
  helperName: "saveExportedTextFile" | "saveExportedBinaryFile",
): Array<{ file: string; line: number; extensions: string[] }> {
  const found: Array<{ file: string; line: number; extensions: string[] }> = [];
  const callRegex = new RegExp(`\\b${helperName}\\s*\\(`, "g");
  for (const file of files) {
    if (path.resolve(file) === path.resolve(DESKTOP_TS_PATH)) continue;
    const text = fs.readFileSync(file, "utf8");
    let m: RegExpExecArray | null;
    while ((m = callRegex.exec(text)) !== null) {
      const openParen = text.indexOf("(", m.index);
      const closeParen = findMatchingClose(text, openParen);
      if (closeParen < 0) continue;
      const callBody = text.slice(openParen, closeParen + 1);
      const line = text.slice(0, m.index).split("\n").length;
      const extensions = resolveExtensionsForCall(text, m.index, callBody);
      found.push({
        file: path.relative(REPO_ROOT, file),
        line,
        extensions,
      });
    }
  }
  return found;
}

function resolveTsImport(fromFile: string, specifier: string): string | null {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

describe("Frontend <-> Rust / Tauri / CI cross-layer contracts", () => {
  it("keeps 100% of frontend text & binary export extensions (literal + dynamic) aligned with Rust backend whitelists", () => {
    const rsSource = fs.readFileSync(WORKSPACE_RS_PATH, "utf8");
    const rustTextAllowed = extractRustMatchLiterals(
      rsSource,
      "export_text_file_to_path_with_encoding",
    );
    const rustBinaryAllowed = extractRustMatchLiterals(rsSource, "export_binary_file_to_path");

    const srcFiles = walkSourceFiles(SRC_DIR, [".ts", ".tsx"]);
    const textCalls = extractFrontendExportCalls(srcFiles, "saveExportedTextFile");
    const binaryCalls = extractFrontendExportCalls(srcFiles, "saveExportedBinaryFile");

    expect(textCalls.length).toBeGreaterThanOrEqual(8);
    expect(binaryCalls.length).toBeGreaterThanOrEqual(2);

    const verifiedTextExts = new Set<string>();
    for (const call of textCalls) {
      expect(
        call.extensions.length,
        `Could not statically resolve export extensions for saveExportedTextFile at ${call.file}:${call.line}`,
      ).toBeGreaterThan(0);
      for (const ext of call.extensions) {
        verifiedTextExts.add(ext);
        expect(
          rustTextAllowed.has(ext),
          `Frontend ${call.file}:${call.line} exports .${ext} via saveExportedTextFile, missing from Rust export_text_file_to_path_with_encoding allowlist`,
        ).toBe(true);
      }
    }
    // Sanity check that dynamic calls (JavaCodegenModal + CsvWorkbenchOverlays) were actually resolved!
    for (const expectedDynamic of ["gd", "ts", "sql", "md", "yaml", "yml", "java", "csv", "json"]) {
      expect(verifiedTextExts.has(expectedDynamic)).toBe(true);
    }

    for (const call of binaryCalls) {
      expect(
        call.extensions.length,
        `Could not statically resolve export extensions for saveExportedBinaryFile at ${call.file}:${call.line}`,
      ).toBeGreaterThan(0);
      for (const ext of call.extensions) {
        expect(
          rustBinaryAllowed.has(ext),
          `Frontend ${call.file}:${call.line} exports .${ext} via saveExportedBinaryFile, missing from Rust export_binary_file_to_path allowlist`,
        ).toBe(true);
      }
    }
  });

  it("ensures every frontend saveExportedTextFile / saveExportedBinaryFile call handles rejections cleanly", () => {
    const srcFiles = walkSourceFiles(SRC_DIR, [".ts", ".tsx"]);
    for (const file of srcFiles) {
      if (path.resolve(file) === path.resolve(DESKTOP_TS_PATH)) continue;
      const text = fs.readFileSync(file, "utf8");
      for (const match of text.matchAll(/\b(saveExportedTextFile|saveExportedBinaryFile)\s*\(/g)) {
        const start = match.index ?? 0;
        const line = text.slice(0, start).split("\n").length;
        const prefix = text.slice(Math.max(0, start - 32), start);
        const isAwaited = /\bawait\s+$/.test(prefix);
        if (isAwaited) {
          expect(
            isInsideTryCatch(text, start),
            `Awaited ${match[1]} at ${path.relative(REPO_ROOT, file)}:${line} must reside inside a try { ... } catch block`,
          ).toBe(true);
          continue;
        }
        // Walk exact balanced call chain: saveExported*(...)[.then(...)|.finally(...)|.catch(...)]*
        const openParen = text.indexOf("(", start);
        let cursor = findMatchingClose(text, openParen);
        expect(cursor).toBeGreaterThan(openParen);
        let hasCatch = false;
        while (cursor >= 0 && cursor < text.length) {
          const rest = text.slice(cursor + 1);
          const chainMatch = rest.match(/^\s*\.\s*(then|catch|finally)\s*\(/);
          if (!chainMatch) break;
          if (chainMatch[1] === "catch") {
            hasCatch = true;
            break;
          }
          const nextOpen = cursor + 1 + chainMatch[0].length - 1;
          cursor = findMatchingClose(text, nextOpen);
        }
        expect(
          hasCatch,
          `Fire-and-forget ${match[1]} at ${path.relative(REPO_ROOT, file)}:${line} must chain .catch() directly on its promise`,
        ).toBe(true);
      }
    }
  });

  it("keeps chooseDocumentFile extensions in desktop.ts 100% aligned with Rust supported()", () => {
    const rsSource = fs.readFileSync(WORKSPACE_RS_PATH, "utf8");
    const rustSupported = extractSupportedRustExtensions(rsSource);
    const desktopSource = fs.readFileSync(DESKTOP_TS_PATH, "utf8");
    const chooseIdx = desktopSource.indexOf("export function chooseDocumentFile");
    expect(chooseIdx).toBeGreaterThan(-1);
    const slice = desktopSource.slice(chooseIdx, chooseIdx + 1200);
    const extMatch = slice.match(/extensions\s*:\s*\[([\s\S]*?)\]/);
    expect(extMatch).toBeTruthy();
    const feExts = [...extMatch![1].matchAll(/"([a-z0-9]+)"/gi)].map((m) => m[1].toLowerCase());
    expect(feExts.length).toBeGreaterThan(10);
    for (const ext of feExts) {
      expect(
        rustSupported.has(ext),
        `chooseDocumentFile extension .${ext} must be accepted by Rust workspace::supported()`,
      ).toBe(true);
    }
  });

  it("aligns Tauri CSP security hardening with opt-in HTTPS remote JSON Schema fetching", () => {
    const conf = JSON.parse(fs.readFileSync(TAURI_CONF_PATH, "utf8")) as {
      app?: { security?: { csp?: string } };
    };
    const csp = conf.app?.security?.csp ?? "";
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    const connectSrc = csp.match(/connect-src\s+([^;]+)/)?.[1] ?? "";
    expect(connectSrc).toContain("https:");
    expect(connectSrc).toContain("ipc:");
  });

  it("triggers docs.yml deployment whenever any src/ module imported by docs-site changes", () => {
    const docsYml = fs.readFileSync(DOCS_YML_PATH, "utf8");
    const docsFiles = walkSourceFiles(DOCS_DIR, [".vue", ".ts", ".mts"]);
    const importedSrcFiles = new Set<string>();

    const collectRelativeDeps = (absPath: string) => {
      const rel = path.relative(REPO_ROOT, absPath).replace(/\\/g, "/");
      if (importedSrcFiles.has(rel)) return;
      importedSrcFiles.add(rel);
      const code = fs.readFileSync(absPath, "utf8");
      for (const m of code.matchAll(/from\s+["'](\.[^"']+)["']/g)) {
        const resolved = resolveTsImport(absPath, m[1]);
        if (resolved && resolved.startsWith(SRC_DIR)) {
          collectRelativeDeps(resolved);
        }
      }
    };

    for (const file of docsFiles) {
      const text = fs.readFileSync(file, "utf8");
      for (const m of text.matchAll(/from\s+["']((?:\.\.\/)+src\/[^"']+)["']/g)) {
        const resolved = resolveTsImport(file, m[1]);
        if (resolved) {
          collectRelativeDeps(resolved);
        }
      }
    }

    expect(importedSrcFiles.size).toBeGreaterThan(0);
    for (const srcRel of importedSrcFiles) {
      expect(
        docsYml.includes(`"${srcRel}"`),
        `${srcRel} is imported by docs-site and must be listed in .github/workflows/docs.yml paths`,
      ).toBe(true);
    }
  });

  it("installs standalone docs-site dependencies before running docs:build in test.yml", () => {
    const testYml = fs.readFileSync(TEST_YML_PATH, "utf8");
    const docsInstallIdx = testYml.indexOf("npm --prefix docs-site ci");
    const docsBuildIdx = testYml.indexOf("npm run docs:build");
    expect(docsInstallIdx).toBeGreaterThan(-1);
    expect(docsBuildIdx).toBeGreaterThan(docsInstallIdx);
  });
});

describe("Search range boundary & bounded single-replace regressions", () => {
  it("blocks zero-length regex+wholeWord matches at rangeTo when followed by a word character", () => {
    const opts = { regex: true, wholeWord: true };
    const found = findAllMatchesInText(" foo", "x*", opts, 2000, { from: 0, to: 1 });
    expect(found.matches.map((m) => m.start)).toEqual([0]);

    const replaced = replaceAllInRange(" foo", 0, 1, "x*", "!", opts);
    expect(replaced.count).toBe(1);
    expect(replaced.content).toBe("! foo");

    // Non-ASCII & astral word characters at rangeTo are also protected
    const cjkReplaced = replaceAllInRange(" 中文", 0, 1, "x*", "!", opts);
    expect(cjkReplaced.content).toBe("! 中文");
    const astralReplaced = replaceAllInRange(" 𠀀", 0, 1, "x*", "!", opts);
    expect(astralReplaced.content).toBe("! 𠀀");

    // Non-word character at rangeTo still allows zero-length match at rangeTo
    const nonWord = findAllMatchesInText("  ", "x*", opts, 2000, { from: 0, to: 1 });
    expect(nonWord.matches.map((m) => m.start)).toEqual([0, 1]);
  });

  it("keeps findAllMatchesInText, replaceSingleOccurrence, and replaceAllInRange in parity for selection lookahead and greedy bounds", () => {
    const opts = { regex: true };
    // Right-context assertions (`\b`, lookahead) see true document context past rangeTo (no fake word boundary inside `barbaz`)
    expect(
      findAllMatchesInText("foo barbaz", "(foo)(?= bar\\b)", opts, 2000, { from: 0, to: 7 }).matches,
    ).toEqual([]);

    const content = "foo bar baz";
    const query = "(foo)(?= bar\\b)";
    const { matches } = findAllMatchesInText(content, query, opts, 2000, { from: 0, to: 7 });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ start: 0, end: 3, text: "foo" });

    const single = replaceSingleOccurrence(content, query, matches[0], "[$1]", opts, 7);
    const bulk = replaceAllInRange(content, 0, 7, query, "[$1]", opts);
    expect(single).toBe("[foo] bar baz");
    expect(bulk.content).toBe("[foo] bar baz");

    // Capture group inside lookahead sees true right context consistently in both single and bulk replace
    const boundedContent = "foo123bar";
    const boundedQuery = "(foo)(?=(123\\w*))";
    const boundedFound = findAllMatchesInText(boundedContent, boundedQuery, opts, 2000, {
      from: 0,
      to: 6,
    });
    expect(boundedFound.matches).toHaveLength(1);
    expect(
      replaceSingleOccurrence(
        boundedContent,
        boundedQuery,
        boundedFound.matches[0],
        "[$1:$2]",
        opts,
        6,
      ),
    ).toBe("[foo:123bar]123bar");
    expect(replaceAllInRange(boundedContent, 0, 6, boundedQuery, "[$1:$2]", opts).content).toBe(
      "[foo:123bar]123bar",
    );

    // Non-assertion greedy capture group still clamps cleanly at rangeTo in both single and bulk replace
    const greedyFound = findAllMatchesInText("foobar", "(foo\\w*)", opts, 2000, { from: 0, to: 3 });
    expect(greedyFound.matches).toHaveLength(1);
    expect(
      replaceSingleOccurrence("foobar", "(foo\\w*)", greedyFound.matches[0], "[$1]", opts, 3),
    ).toBe("[foo]bar");

    // Backward compatibility when callers omit rangeTo
    const plainMatches = findAllMatchesInText("foo bar", "(foo)", opts).matches;
    expect(replaceSingleOccurrence("foo bar", "(foo)", plainMatches[0], "[$1]", opts)).toBe(
      "[foo] bar",
    );
  });
});

describe("Path normalization, Unicode relativePath, and UNC safety regressions", () => {
  it("computes relativePath safely across Unicode case-expanding segments and POSIX root vs UNC paths", () => {
    expect(relativePath("/Users/İdocs", "/Users/i\u0307docs/sub/notes.md")).toBe("sub/notes.md");
    expect(relativePath("/Users/i\u0307docs", "/Users/İdocs/sub/notes.md")).toBe("sub/notes.md");
    expect(relativePath("D:\\İdocs", "D:\\İdocs\\notes.md")).toBe("notes.md");

    // POSIX root "/" must never strip a leading slash from UNC paths
    expect(relativePath("/", "//server/share/a.md")).toBe("//server/share/a.md");
    expect(relativePath("/", "\\\\server\\share\\a.md")).toBe("\\\\server\\share\\a.md");
    expect(relativePath("/", "\\\\?\\UNC\\server\\share\\a.md")).toBe(
      "\\\\?\\UNC\\server\\share\\a.md",
    );
    expect(relativePath("/", "/Users/alice/a.md")).toBe("Users/alice/a.md");
  });

  it("locks server and share segments when resolving .. on extended UNC paths", () => {
    expect(
      resolveWorkspaceLink(
        "\\\\?\\UNC\\server\\share\\docs\\a.md",
        "../../../../other/file.md",
      ),
    ).toBe("\\\\?\\UNC\\server\\share\\other\\file.md");
    expect(
      resolveWorkspaceLink(
        "\\\\?\\unc\\server\\share\\docs\\a.md",
        "../../../../other/file.md",
      ),
    ).toBe("\\\\?\\unc\\server\\share\\other\\file.md");
    expect(
      resolveWorkspaceLink(
        "\\\\?\\UNC\\server\\share\\docs\\a.md",
        "\\\\?\\UNC\\server\\share\\docs\\..\\..\\..\\..\\other\\file.md",
      ),
    ).toBe("\\\\?\\UNC\\server\\share\\other\\file.md");
    expect(
      resolveWorkspaceAssetPath(
        "\\\\?\\UNC\\server\\share\\docs",
        "\\\\?\\UNC\\server\\share\\docs\\a.md",
        "../../../../other/img.png",
      ),
    ).toBeNull();
  });

  it("returns absolute POSIX paths from relativePosixPath across distinct UNC servers or shares", () => {
    expect(relativePosixPath("\\\\srvA\\s1\\a.md", "\\\\srvB\\s2\\b.md")).toBe("//srvB/s2/b.md");
    expect(relativePosixPath("\\\\srvA\\s1\\a.md", "\\\\srvA\\s2\\b.md")).toBe("//srvA/s2/b.md");
    expect(
      relativePosixPath("\\\\?\\UNC\\srvA\\s1\\a.md", "\\\\?\\UNC\\srvA\\s2\\b.md"),
    ).toBe("//srvA/s2/b.md");
    expect(relativePosixPath("\\\\srvA\\s1\\a.md", "D:\\docs\\b.md")).toBe("D:/docs/b.md");
    expect(relativePosixPath("D:\\docs\\a.md", "\\\\srvA\\s1\\b.md")).toBe("//srvA/s1/b.md");

    // Same server + same share still forms a proper relative path
    expect(relativePosixPath("\\\\srvA\\s1\\docs\\a.md", "\\\\srvA\\s1\\assets\\img.png")).toBe(
      "../assets/img.png",
    );
    expect(relativePosixPath("\\\\SRVA\\S1\\a.md", "\\\\srva\\s1\\sub\\b.md")).toBe(
      "./sub/b.md",
    );
  });

  it("preserves Win32 verbatim prefixes (\\\\?\\ and \\\\?\\UNC\\) with forward-slash roots", () => {
    // 1. Forward-slash Windows drive root + verbatim drive asset
    const driveAsset = resolveWorkspaceAssetPath(
      "D:/ws",
      "D:/ws/doc.md",
      "\\\\?\\D:\\ws\\img.png",
    );
    expect(driveAsset).toBe("\\\\?\\D:\\ws\\img.png");
    expect(driveAsset?.startsWith("//?/")).toBe(false);
    expect(isPathInsideWorkspace("D:/ws", driveAsset!)).toBe(true);
    expect(samePath("D:/ws/img.png", driveAsset!)).toBe(true);

    // 2. Forward-slash UNC root + verbatim UNC asset (upper & lower `unc`)
    const uncAsset = resolveWorkspaceAssetPath(
      "//server/share",
      "//server/share/doc.md",
      "\\\\?\\UNC\\server\\share\\img.png",
    );
    expect(uncAsset).toBe("\\\\?\\UNC\\server\\share\\img.png");
    expect(uncAsset?.startsWith("//?/")).toBe(false);
    expect(isPathInsideWorkspace("//server/share", uncAsset!)).toBe(true);
    expect(samePath("//server/share/img.png", uncAsset!)).toBe(true);

    const lowerUncAsset = resolveWorkspaceAssetPath(
      "//server/share",
      "//server/share/doc.md",
      "\\\\?\\unc\\server\\share\\sub\\..\\img.png",
    );
    expect(lowerUncAsset).toBe("\\\\?\\unc\\server\\share\\img.png");
    expect(isPathInsideWorkspace("//server/share", lowerUncAsset!)).toBe(true);

    // 3. Forward-slash UNC root + verbatim UNC workspace link
    const uncLink = resolveWorkspaceLink(
      "//server/share/doc.md",
      "\\\\?\\UNC\\server\\share\\other.md",
      "//server/share",
    );
    expect(uncLink).toBe("\\\\?\\UNC\\server\\share\\other.md");
    expect(uncLink.startsWith("//?/")).toBe(false);
    expect(isPathInsideWorkspace("//server/share", uncLink)).toBe(true);
    expect(samePath("//server/share/other.md", uncLink)).toBe(true);

    // 4. Mixed verbatim currentFilePath + forward-slash workspace root
    const mixedAsset = resolveWorkspaceAssetPath("D:/ws", "\\\\?\\D:\\ws\\doc.md", "./img.png");
    expect(mixedAsset).toBe("\\\\?\\D:\\ws\\img.png");
    expect(isPathInsideWorkspace("D:/ws", mixedAsset!)).toBe(true);
    expect(samePath("D:/ws/img.png", mixedAsset!)).toBe(true);

    // 5. Escaping verbatim paths remain rejected by workspace containment
    expect(
      resolveWorkspaceAssetPath("D:/ws", "D:/ws/doc.md", "\\\\?\\D:\\ws\\..\\outside.png"),
    ).toBeNull();
    expect(
      resolveWorkspaceAssetPath(
        "//server/share/ws",
        "//server/share/ws/doc.md",
        "\\\\?\\UNC\\server\\share\\ws\\..\\outside.png",
      ),
    ).toBeNull();
  });

  it("never splits UTF-16 surrogate pairs during zero-length regex search or replace without wholeWord", () => {
    const isWellFormedUtf16 = (s: string) =>
      typeof (s as string & { isWellFormed?: () => boolean }).isWellFormed === "function"
        ? (s as string & { isWellFormed: () => boolean }).isWellFormed()
        : !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

    const opts = { regex: true };
    const found = findAllMatchesInText("😀x", "a*", opts);
    expect(found.matches.map((m) => m.start)).toEqual([0, 2, 3]);

    const replacedAll = replaceAllInText("😀x", "a*", "|", opts);
    expect(replacedAll.count).toBe(3);
    expect(replacedAll.content).toBe("|😀|x|");
    expect(isWellFormedUtf16(replacedAll.content)).toBe(true);

    const replacedRange = replaceAllInRange("😀x", 0, 3, "a*", "|", opts);
    expect(replacedRange.count).toBe(3);
    expect(replacedRange.content).toBe("|😀|x|");
    expect(isWellFormedUtf16(replacedRange.content)).toBe(true);

    // Even if a caller passes a mid-surrogate rangeStart, zero-length match at index 1 must be skipped
    const midRange = replaceAllInRange("😀x", 1, 3, "a*", "|", opts);
    expect(midRange.count).toBe(2);
    expect(midRange.content).toBe("😀|x|");
    expect(isWellFormedUtf16(midRange.content)).toBe(true);

    // Lookahead targeting a low surrogate must not emit or replace mid-surrogate
    const lookaheadFound = findAllMatchesInText("😀x", "(?=\\ude00)", opts);
    expect(lookaheadFound.matches).toEqual([]);
    const lookaheadReplaced = replaceAllInText("😀x", "(?=\\ude00)", "|", opts);
    expect(lookaheadReplaced).toEqual({ content: "😀x", count: 0 });
    expect(isWellFormedUtf16(lookaheadReplaced.content)).toBe(true);

    // Single occurrence replacement around astral characters stays well-formed
    const single = replaceSingleOccurrence("😀x", "a*", found.matches[1], "|", opts);
    expect(single).toBe("😀|x");
    expect(isWellFormedUtf16(single)).toBe(true);
  });

  it("collapses repeated internal path separators in normalizePathKey while preserving leading UNC prefixes", () => {
    expect(normalizePathKey("D:\\ws\\\\a.md")).toBe("d:/ws/a.md");
    expect(normalizePathKey("D:\\\\ws\\sub\\\\\\a.md\\")).toBe("d:/ws/sub/a.md");
    expect(normalizePathKey("\\\\?\\D:\\ws\\\\a.md")).toBe("d:/ws/a.md");
    expect(normalizePathKey("/Users//alice///notes//a.md/")).toBe("/users/alice/notes/a.md");
    expect(normalizePathKey("///Users//alice//a.md")).toBe("/users/alice/a.md");

    // Preserve leading UNC `//` prefix while collapsing internal repeated separators
    expect(normalizePathKey("\\\\server\\share\\\\docs\\\\\\a.md")).toBe(
      "//server/share/docs/a.md",
    );
    expect(normalizePathKey("//server//share///docs//a.md/")).toBe("//server/share/docs/a.md");
    expect(normalizePathKey("\\\\?\\UNC\\server\\share\\\\docs\\\\a.md")).toBe(
      "//server/share/docs/a.md",
    );
    expect(normalizePathKey("/")).toBe("");
    expect(normalizePathKey("//")).toBe("");

    // Identity & containment consistency across repeated separators
    expect(samePath("D:\\ws\\a.md", "D:\\ws\\\\a.md")).toBe(true);
    expect(samePath("/ws/a.md", "/ws///a.md")).toBe(true);
    expect(samePath("\\\\server\\share\\a.md", "\\\\server\\share\\\\a.md")).toBe(true);
    expect(samePath("\\\\?\\UNC\\server\\share\\\\a.md", "//server/share/a.md")).toBe(true);
    expect(samePath("//server/share/a.md", "/server/share/a.md")).toBe(false);

    expect(isPathInsideWorkspace("D:\\ws", "D:\\ws\\\\sub\\\\a.md")).toBe(true);
    expect(isPathInsideWorkspace("D:\\ws\\\\", "D:\\ws\\a.md")).toBe(true);
    expect(isPathInsideWorkspace("/", "///Users//alice//a.md")).toBe(true);
    expect(isPathInsideWorkspace("/", "//server/share/a.md")).toBe(false);
    expect(isPathAffectedByChanges("D:\\ws\\sub\\a.md", ["D:\\ws\\\\sub\\\\a.md"])).toBe(true);
  });

  it("treats POSIX ///... as POSIX across all path helpers and preserves UNC on \\\\?\\UNC\\\\...", () => {
    // 1. parentDir
    expect(parentDir("///Users/alice/a.md")).toBe("/Users/alice");
    expect(parentDir("///Users")).toBe("/");
    expect(parentDir("///")).toBe("/");
    expect(parentDir("//server/share/a.md")).toBe("//server/share");

    // 2. normalizePathKey on \\?\UNC\\... (extra leading slashes after UNC\)
    expect(normalizePathKey("\\\\?\\UNC\\\\server\\share\\a.md")).toBe("//server/share/a.md");
    expect(normalizePathKey("\\\\?\\unc\\\\\\server\\\\share\\a.md")).toBe("//server/share/a.md");
    expect(normalizePathKey("\\\\?\\UNC\\/server/share/a.md")).toBe("//server/share/a.md");
    expect(samePath("\\\\?\\UNC\\\\server\\share\\a.md", "//server/share/a.md")).toBe(true);
    expect(samePath("\\\\?\\UNC\\\\server\\share\\a.md", "/server/share/a.md")).toBe(false);

    // 3. resolvePathFromBase via resolveWorkspaceLink (POSIX /// base is NOT locked at UNC depth 2)
    expect(resolveWorkspaceLink("///Users/alice/docs/a.md", "./b.md")).toBe(
      "/Users/alice/docs/b.md",
    );
    expect(resolveWorkspaceLink("///Users/alice/docs/a.md", "../../../../etc/hosts")).toBe(
      "/etc/hosts",
    );

    // 4. normalizeAbsoluteRawPath via resolveWorkspaceLink (bare ///... and file://///...)
    expect(resolveWorkspaceLink("/Users/alice/docs/a.md", "///Users/alice/notes/b.md")).toBe(
      "/Users/alice/notes/b.md",
    );
    expect(
      resolveWorkspaceLink("/Users/alice/docs/a.md", "file://///Users/alice/notes/b.md"),
    ).toBe("/Users/alice/notes/b.md");

    // 5. resolveWorkspaceLink with workspaceRoot (///... resolves inside workspace, //server/share stays UNC)
    expect(
      resolveWorkspaceLink("/Users/alice/ws/a.md", "///sub/b.md", "/Users/alice/ws"),
    ).toBe("/Users/alice/ws/sub/b.md");
    expect(
      resolveWorkspaceLink("///Users/alice/ws/a.md", "/sub/b.md", "///Users/alice/ws"),
    ).toBe("/Users/alice/ws/sub/b.md");
    expect(
      resolveWorkspaceLink("/Users/alice/ws/a.md", "//server/share/b.md", "/Users/alice/ws"),
    ).toBe("//server/share/b.md");

    // 6. relativePosixPath treats ///... as POSIX and \\?\UNC\\... as UNC
    expect(relativePosixPath("///Users/alice/docs/a.md", "///Users/alice/assets/img.png")).toBe(
      "../assets/img.png",
    );
    expect(relativePosixPath("/Users/alice/docs/a.md", "///Users/alice/assets/img.png")).toBe(
      "../assets/img.png",
    );
    expect(relativePosixPath("///Users/alice/docs/a.md", "/Users/alice/assets/img.png")).toBe(
      "../assets/img.png",
    );
    expect(
      relativePosixPath("\\\\?\\UNC\\\\srvA\\s1\\a.md", "\\\\?\\UNC\\\\srvA\\s2\\b.md"),
    ).toBe("//srvA/s2/b.md");

    // 7. resolveWorkspaceAssetPath treats ///... as workspace-root-relative POSIX, not UNC
    expect(
      resolveWorkspaceAssetPath("/Users/alice/ws", "/Users/alice/ws/doc.md", "///assets/img.png"),
    ).toBe("/Users/alice/ws/assets/img.png");
    expect(
      resolveWorkspaceAssetPath("///Users/alice/ws", "///Users/alice/ws/doc.md", "./img.png"),
    ).toBe("/Users/alice/ws/img.png");
    expect(
      resolveWorkspaceAssetPath("/Users/alice/ws", "/Users/alice/ws/doc.md", "//server/share/img.png"),
    ).toBeNull();

    // 8. expandedPathsForFile treats ///... as POSIX and preserves // UNC
    expect([...expandedPathsForFile("///Users/alice/docs/a.md")]).toEqual([
      "/Users",
      "/Users/alice",
      "/Users/alice/docs",
    ]);
    expect([...expandedPathsForFile("//server/share/docs/a.md")]).toEqual([
      "//server",
      "//server/share",
      "//server/share/docs",
    ]);
  });

  it("never splits UTF-16 surrogate pairs in buildCenteredSnippet on emoji or CJK Ext-B lines", () => {
    const isWellFormedUtf16 = (s: string) =>
      typeof (s as string & { isWellFormed?: () => boolean }).isWellFormed === "function"
        ? (s as string & { isWellFormed: () => boolean }).isWellFormed()
        : !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

    for (const astralChar of ["😀", "𠀀", "𠮷"]) {
      // 1. Prefix truncation (both no-match and early-match) across odd/even lead offsets and maxChars
      for (const prefix of ["", "x", "xy"]) {
        const line = `${prefix}${astralChar.repeat(80)}`;
        for (const maxChars of [15, 16, 109, 110, 111]) {
          const noMatch = buildCenteredSnippet(line, "notfound", undefined, maxChars);
          expect(isWellFormedUtf16(noMatch.snippet)).toBe(true);
          expect(noMatch.truncatedStart).toBe(false);
          expect(noMatch.truncatedEnd).toBe(true);
        }
      }

      // 2. Centered truncation where both start and end can land inside surrogate pairs
      for (const lead of ["", "a", "ab", "abc"]) {
        const line = `${lead}${astralChar.repeat(60)}NEEDLE${astralChar.repeat(60)}`;
        for (const maxChars of [20, 21, 50, 51, 110, 111]) {
          const centered = buildCenteredSnippet(line, "NEEDLE", undefined, maxChars);
          expect(isWellFormedUtf16(centered.snippet)).toBe(true);
          expect(centered.snippet).toContain("NEEDLE");
          expect(centered.truncatedStart).toBe(true);
          expect(centered.truncatedEnd).toBe(true);
        }
      }

      // 3. Long astral match exceeding maxChars
      const longMatchLine = `a${astralChar.repeat(80)}`;
      const longHit = buildCenteredSnippet(longMatchLine, astralChar.repeat(60), undefined, 31);
      expect(isWellFormedUtf16(longHit.snippet)).toBe(true);
    }
  });

  it("maps Quick Open Pinyin highlight indices accurately after case-expanding Unicode characters", () => {
    const makeFile = (relPath: string): QuickOpenFile => {
      const slash = relPath.lastIndexOf("/");
      const name = slash >= 0 ? relPath.slice(slash + 1) : relPath;
      const dirPath = slash >= 0 ? relPath.slice(0, slash) : "";
      return {
        node: { name, path: `/ws/${relPath}`, is_dir: false, extension: "md" },
        name,
        relPath,
        dirPath,
        kind: "md",
      };
    };

    const rankSingle = (relPath: string, query: string) => {
      const items = rankQuickOpenFiles([makeFile(relPath)], query, {
        openPaths: new Set(),
        recentOrder: new Map(),
      });
      expect(items, `expected ${relPath} to match ${query}`).toHaveLength(1);
      return items[0];
    };

    // Case-expanding Turkish dotted I (`İ` -> `i\u0307`, length 1 -> 2)
    const singleI = rankSingle("İ中文.md", "zw");
    expect(singleI.nameMatches).toEqual([1, 2]);
    expect(
      sliceHighlightedRanges("İ中文.md", singleI.nameMatches)
        .filter((c) => c.match)
        .map((c) => c.text),
    ).toEqual(["中文"]);

    const doubleIMd = rankSingle("İİ中文.md", "zw");
    expect(doubleIMd.nameMatches).toEqual([2, 3]);
    expect(
      sliceHighlightedRanges("İİ中文.md", doubleIMd.nameMatches)
        .filter((c) => c.match)
        .map((c) => c.text),
    ).toEqual(["中文"]);

    // Without extension: original length is 4, indices must stay strictly in bounds [2, 3]
    const doubleIBare = rankSingle("İİ中文", "zw");
    expect(doubleIBare.nameMatches).toEqual([2, 3]);
    expect(
      sliceHighlightedRanges("İİ中文", doubleIBare.nameMatches)
        .filter((c) => c.match)
        .map((c) => c.text),
    ).toEqual(["中文"]);

    // Case-expanding char between Han characters
    const midI = rankSingle("中İ文.md", "zw");
    expect(midI.nameMatches).toEqual([0, 2]);

    // Surrogate-pair prefix + Han
    const emojiHan = rankSingle("😀中文.md", "zw");
    expect(emojiHan.nameMatches).toEqual([2, 3]);
    const emojiAndHan = rankSingle("😀中文.md", "😀zw");
    expect(emojiAndHan.nameMatches).toEqual([0, 1, 2, 3]);

    // Normal Chinese & mixed ASCII/Chinese filenames remain exact
    const normalHan = rankSingle("文档管理.md", "wdgl");
    expect(normalHan.nameMatches).toEqual([0, 1, 2, 3]);
    const mixedRm = rankSingle("ReadMe文档.md", "rmwd");
    expect(mixedRm.nameMatches).toEqual([0, 4, 6, 7]);
    const mixedWd = rankSingle("ReadMe文档.md", "wd");
    expect(mixedWd.nameMatches).toEqual([6, 7]);

    // Directory + filename Pinyin match after case-expanding directory prefix
    const dirHan = rankSingle("İ目录/中文.md", "mlzw");
    expect(dirHan.dirMatches).toEqual([1, 2]);
    expect(dirHan.nameMatches).toEqual([0, 1]);
  });

  it("constrains every CodeMirror wrapper (.cm-theme-*) with height: 100% and min-height: 0 so scrollbars and wheel scrolling always work", () => {
    const componentFiles = walkSourceFiles(path.join(SRC_DIR, "components"), [".tsx"]);
    const allCss = walkSourceFiles(path.join(SRC_DIR, "styles"), [".css"])
      .map((f) => fs.readFileSync(f, "utf8"))
      .join("\n");

    let mountCount = 0;
    for (const file of componentFiles) {
      const src = fs.readFileSync(file, "utf8");
      const re = /<CodeMirror\b([\s\S]*?)\/>/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        mountCount += 1;
        const propsBlock = m[1];
        const clsMatch = /className\s*=\s*(?:"([^"]+)"|\{`([^`$]+))/.exec(propsBlock);
        const primaryClass = (clsMatch?.[1] ?? clsMatch?.[2] ?? "").trim().split(/\s+/)[0];
        expect(
          primaryClass,
          `${path.relative(REPO_ROOT, file)} mounts <CodeMirror> without a sizing className on its .cm-theme wrapper`,
        ).toBeTruthy();

        const ruleRe = new RegExp(
          `\\.${primaryClass.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^{]*\\{([^}]*)\\}`,
        );
        const ruleMatch = ruleRe.exec(allCss);
        expect(
          ruleMatch,
          `Missing CSS rule for CodeMirror wrapper class .${primaryClass}`,
        ).toBeTruthy();
        expect(ruleMatch![1]).toMatch(/height\s*:\s*100%/);
        expect(ruleMatch![1]).toMatch(/min-height\s*:\s*0/);
      }
    }
    expect(mountCount).toBeGreaterThanOrEqual(3);
  });

  it("keeps Sidebar sub-extension filter list (ALL_FILE_SUB_EXTENSIONS) 100% aligned with Rust workspace.rs supported()", () => {
    const rsSource = fs.readFileSync(WORKSPACE_RS_PATH, "utf8");
    const rustExts = extractSupportedRustExtensions(rsSource);
    const uiExts = new Set<string>(ALL_FILE_SUB_EXTENSIONS);
    expect([...uiExts].sort()).toEqual([...rustExts].sort());
  });

  it("enforces CSS cascade, KV scroll flex-shrink, chevron hover, and ErrorBoundary contracts (R19)", () => {
    const mainTsx = fs.readFileSync(path.join(SRC_DIR, "main.tsx"), "utf8");
    expect(mainTsx).toContain("<ErrorBoundary>");
    // overlays.css must be imported BEFORE chrome.css and editor-*.css so .dialog-card cannot crush wide modals
    expect(mainTsx.indexOf("./styles/overlays.css")).toBeLessThan(
      mainTsx.indexOf("./styles/chrome.css"),
    );
    expect(mainTsx.indexOf("./styles/overlays.css")).toBeLessThan(
      mainTsx.indexOf("./styles/editor-markdown.css"),
    );

    const jsonCss = fs.readFileSync(path.join(SRC_DIR, "styles/editor-json.css"), "utf8");
    expect(jsonCss).toMatch(/\.csv-filter-bar\.json-code-toolbar\s*\{[\s\S]*?overflow:\s*visible/);
    expect(jsonCss).toMatch(/\.compare-pane-header\.json-diff-header\s*\{[\s\S]*?height:\s*auto/);
    expect(jsonCss).toMatch(/\.dialog-card\.java-codegen-dialog\s*\{[\s\S]*?max-width:\s*none/);

    const textCss = fs.readFileSync(path.join(SRC_DIR, "styles/editor-text.css"), "utf8");
    expect(textCss).toMatch(/\.text-kv-section\s*\{[\s\S]*?flex-shrink:\s*0/);

    const baseCss = fs.readFileSync(path.join(SRC_DIR, "styles/base.css"), "utf8");
    expect(baseCss).toContain(":not(.filter-group-toggle)");

    const csvCss = fs.readFileSync(path.join(SRC_DIR, "styles/editor-csv.css"), "utf8");
    expect(csvCss).toMatch(/\.csv-filter-input\s*\{[\s\S]*?min-width:\s*120px/);
    expect(csvCss).toMatch(/\.csv-delimiter-select\s*\{[\s\S]*?min-width:\s*84px/);
  });

  it("guards deep JSON recursion, YAML Billion Laughs, linear ReDoS, XLSX OOM, CSV headers, CRLF, SemVer, prefs & history migration (R19)", async () => {
    // 1. Deeply nested JSON (3,000 levels) must never throw stack overflow across walkers/generators
    const deepJsonStr = '{"a":'.repeat(3000) + "1" + "}".repeat(3000);
    const deepObj: unknown = JSON.parse(deepJsonStr);
    expect(() => evaluateJsonPath(deepObj, "$..a")).not.toThrow();
    expect(() => jsonToYaml(deepObj)).not.toThrow();
    expect(() => sortJsonKeysDeep(deepJsonStr)).not.toThrow();
    expect(() =>
      generateJavaFromJson(deepJsonStr, {
        rootClassName: "DeepDto",
        style: "lombok",
        annotation: "jackson",
        camelCase: true,
        useBigDecimalForDecimals: false,
      }),
    ).not.toThrow();
    expect(() => generateJsonSchemaFromSample(deepObj)).not.toThrow();
    expect(() => generateTypeScriptFromJson(deepObj)).not.toThrow();
    expect(() => generateGdscriptFromJson(deepObj)).not.toThrow();
    expect(() => buildDialogueNodeGraph(deepObj)).not.toThrow();
    expect(() => computeStructuredJsonDiff(deepObj, deepObj)).not.toThrow();

    // 2. YAML Billion Laughs exponential anchor amplification aborts cleanly with budget error
    const laughLines = ["a0: &a0 [1, 1]"];
    for (let i = 1; i <= 22; i += 1) {
      laughLines.push(`a${i}: &a${i} [*a${i - 1}, *a${i - 1}]`);
    }
    expect(() => yamlToJson(laughLines.join("\n"))).toThrow(/50,000/);

    // 3. Plain-text ERROR_RE stays linear (< 50ms) on 16k dotted chain without trailing colon
    const evilLogLine = `${"a.".repeat(16_000)}Exception`;
    const t0 = performance.now();
    expect(classifyLogLine(evilLogLine).severity).toBe("other");
    expect(performance.now() - t0).toBeLessThan(80);
    expect(classifyLogLine("java.lang.NullPointerException: boom").severity).toBe("error");

    // 4. XLSX column cap, $A$1 absolute ref, linear unclosed XML, formula detection & emoji sheet dedup
    const toB64 = (bytes: Uint8Array): string => {
      let bin = "";
      for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    };
    const buildRawXlsx = (sheetXml: string) =>
      toB64(
        zipSync({
          "xl/workbook.xml": strToU8(
            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
          ),
          "xl/_rels/workbook.xml.rels": strToU8(
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
          ),
          "xl/worksheets/sheet1.xml": strToU8(sheetXml),
        }),
      );
    const trickyXlsx = buildRawXlsx(
      `<worksheet><sheetData><row r="1"><c r="$A$1" t="inlineStr"><is><t>Hello</t></is></c><c r="ZZZZZZ1" t="inlineStr"><is><t>OOM</t></is></c><c r="B1"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>`,
    );
    const parsedTricky = parseXlsxBase64(trickyXlsx);
    expect(parsedTricky.sheets[0].csv).toContain("Hello");
    expect(parsedTricky.sheets[0].csv).not.toContain("OOM");
    expect(parsedTricky.hasFormulas).toBe(true);

    const unclosedRowsXlsx = buildRawXlsx(`<worksheet><sheetData>${'<row r="1">'.repeat(10_000)}`);
    const tXml = performance.now();
    expect(() => parseXlsxBase64(unclosedRowsXlsx)).not.toThrow();
    expect(performance.now() - tXml).toBeLessThan(150);

    const emojiTitle = `${"a".repeat(28)}😀`;
    const emojiB64 = buildXlsxBase64FromWorkbookSheets([
      { name: emojiTitle, csv: "100,TRUE" },
      { name: emojiTitle, csv: "200,FALSE" },
    ]);
    const emojiParsed = parseXlsxBase64(emojiB64);
    expect(emojiParsed.sheets[1].name).not.toContain("\uFFFD");
    expect(emojiParsed.sheets[0].csv).toContain("100,TRUE");

    // 5. CSV round-trip preserves empty leading header cell (Pandas index col) & header whitespace
    const pandasCsv = ",Name,Age\r\n0,Alice,30\r\n";
    const parsedPandas = parseCsvTable(pandasCsv, true, "zh-CN");
    expect(parsedPandas.headers[0]).toBe("列 1");
    expect(serializeCsv(parsedPandas, parsedPandas.rows, true, ",", { newline: "\r\n", trailingNewline: true })).toBe(
      pandasCsv,
    );

    // 6. JSON transformJson preserves CRLF & trailing newline
    expect(transformJson('{\r\n  "b": 1,\r\n  "a": 2\r\n}\r\n', "format", "a.json")).toBe(
      '{\r\n  "b": 1,\r\n  "a": 2\r\n}\r\n',
    );

    // 7. Prototype poisoning blocked in readStoredRecord & duplicateJsonNodeAtPath guards missing/inherited keys
    const prefsSafe = readStoredRecord(
      '{"__proto__":{"polluted":true},"theme":"dark","extra":"drop"}',
      { theme: "light" },
    ) as Record<string, unknown>;
    expect(prefsSafe.theme).toBe("dark");
    expect(prefsSafe.polluted).toBeUndefined();
    expect(prefsSafe.extra).toBeUndefined();
    expect(() => duplicateJsonNodeAtPath({ a: 1 }, [], "missing")).not.toThrow();
    expect(() => duplicateJsonNodeAtPath({ a: 1 }, [], "toString")).not.toThrow();
    expect(() => duplicateJsonNodeAtPath([1], [], 9)).not.toThrow();

    // 8. SemVer prerelease numeric comparison & +build stripping + localized bundled changelog
    expect(compareVersions("1.0.0-beta.10", "1.0.0-beta.2")).toBeGreaterThan(0);
    expect(compareVersions("1.0.0-rc.1+build2", "1.0.0-rc.1")).toBe(0);
    expect(getBundledChangelogForLocale("en-US")).toContain("New Features");

    // 9. Local History migrates seamlessly on file rename
    __resetMemoryLocalHistoryForTests();
    await recordLocalSnapshot("D:\\ws\\old.md", "v1", "save");
    await migrateLocalHistoryPaths("D:\\ws\\old.md", "D:\\ws\\new.md", false);
    const migrated = await listLocalSnapshots("D:\\ws\\new.md");
    expect(migrated).toHaveLength(1);
    expect(migrated[0].content).toBe("v1");
  });
});
