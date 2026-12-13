import { execSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = process.cwd();

function detectVersion(cliArg = process.argv[2]) {
  if (typeof cliArg === "string" && cliArg.trim()) {
    return cliArg.trim().replace(/^app-v/i, "").replace(/^v/i, "");
  }
  const refName = process.env.GITHUB_REF_NAME || "";
  const tagMatch = /^app-v(.+)$/.exec(refName);
  if (tagMatch) return tagMatch[1];
  const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"));
  return pkg.version;
}

export function extractFromChangelogText(content, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match horizontal whitespace only ([ \t]+) so date-less headings never consume the next line
  const headingRe = new RegExp(`^##[ \\t]+\\[?v?${escaped}\\]?(?:[ \\t]+.*)?$`);
  const nextSectionRe = /^##[ \t]+/;
  const lines = content.replace(/\r\n/g, "\n").split("\n");

  let startIdx = -1;
  let fenceChar = "";
  let fenceLen = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      continue;
    }
    if (!fenceChar && headingRe.test(line)) {
      startIdx = i + 1;
      break;
    }
  }

  if (startIdx < 0) return "";

  const collected = [];
  fenceChar = "";
  fenceLen = 0;
  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!fenceChar) {
        fenceChar = marker[0];
        fenceLen = marker.length;
      } else if (marker[0] === fenceChar && marker.length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      collected.push(line);
      continue;
    }
    if (!fenceChar && nextSectionRe.test(line)) {
      break;
    }
    collected.push(line);
  }

  return collected.join("\n").replace(/\n---\s*$/, "").trim();
}

function extractFromChangelog(version) {
  let content = "";
  try {
    content = readFileSync(resolve(rootDir, "CHANGELOG.md"), "utf8");
  } catch {
    return "";
  }
  return extractFromChangelogText(content, version);
}

function fallbackFromGitLog() {
  try {
    const tags = execSync("git tag --list app-v* --sort=-v:refname", { encoding: "utf8" })
      .split(/\r?\n/)
      .filter(Boolean);
    const range = tags.length >= 2 ? `${tags[1]}..HEAD` : "-n 10";
    const log = execSync(`git log ${range} --pretty=format:"- %s"`, { encoding: "utf8" }).trim();
    if (log) {
      return `### 更新内容\n${log}`;
    }
  } catch {
    // Ignore git lookup errors
  }
  return "Folio 自动构建发布。";
}

const isDirectRun =
  Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const version = detectVersion();
  const body = extractFromChangelog(version) || fallbackFromGitLog();

  if (process.env.GITHUB_OUTPUT) {
    const delimiter = `FOLIO_RELEASE_NOTES_${Date.now()}`;
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `body<<${delimiter}\n${body}\n${delimiter}\n`,
      "utf8",
    );
  } else {
    process.stdout.write(`=== Extracted Release Notes for v${version} ===\n${body}\n`);
  }
}
