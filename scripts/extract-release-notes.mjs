import { execSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const rootDir = process.cwd();

function detectVersion() {
  const refName = process.env.GITHUB_REF_NAME || "";
  const tagMatch = /^app-v(.+)$/.exec(refName);
  if (tagMatch) return tagMatch[1];
  const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8"));
  return pkg.version;
}

function extractFromChangelog(version) {
  let content = "";
  try {
    content = readFileSync(resolve(rootDir, "CHANGELOG.md"), "utf8");
  } catch {
    return "";
  }
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingRe = new RegExp(`^##\\s+\\[?v?${escaped}\\]?(?:\\s+.*)?$`, "m");
  const match = headingRe.exec(content);
  if (!match) return "";

  const afterHeading = content.slice(match.index + match[0].length).replace(/^\r?\n/, "");
  const nextHeadingIdx = afterHeading.search(/^##\s+/m);
  const section = nextHeadingIdx >= 0 ? afterHeading.slice(0, nextHeadingIdx) : afterHeading;
  return section.replace(/\n---\s*$/, "").trim();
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
