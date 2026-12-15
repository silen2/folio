import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  isPathAffectedByChanges,
  isPathInsideWorkspace,
  normalizePathKey,
  relativePath,
  relativePosixPath,
  resolveWorkspaceAssetPath,
  resolveWorkspaceLink,
  samePath,
} from "./paths";
import {
  findAllMatchesInText,
  replaceAllInRange,
  replaceAllInText,
  replaceSingleOccurrence,
} from "./search";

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
    const slice = desktopSource.slice(chooseIdx, chooseIdx + 600);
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

  it("expands capture groups in replaceSingleOccurrence when selection regex uses lookahead ending at rangeTo", () => {
    const content = "foo barbaz";
    const query = "(foo)(?= bar\\b)";
    const opts = { regex: true };
    const { matches } = findAllMatchesInText(content, query, opts, 2000, { from: 0, to: 7 });
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({ start: 0, end: 3, text: "foo" });

    const single = replaceSingleOccurrence(content, query, matches[0], "[$1]", opts, 7);
    const bulk = replaceAllInRange(content, 0, 7, query, "[$1]", opts);
    expect(single).toBe("[foo] barbaz");
    expect(bulk.content).toBe("[foo] barbaz");

    // Capture group inside lookahead respects bounded rangeTo instead of over-capturing past selection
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
    ).toBe("[foo:123]123bar");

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
});
