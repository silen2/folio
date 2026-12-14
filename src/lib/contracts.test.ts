import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../..");
const SRC_DIR = path.join(REPO_ROOT, "src");
const DOCS_DIR = path.join(REPO_ROOT, "docs-site");
const WORKSPACE_RS_PATH = path.join(REPO_ROOT, "src-tauri/src/workspace.rs");
const TAURI_CONF_PATH = path.join(REPO_ROOT, "src-tauri/tauri.conf.json");
const DESKTOP_TS_PATH = path.join(SRC_DIR, "lib/desktop.ts");
const DOCS_YML_PATH = path.join(REPO_ROOT, ".github/workflows/docs.yml");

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
});
