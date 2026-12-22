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

function updateFence(line, state) {
  if (!state.char) {
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!open) return false;
    const marker = open[1];
    // CommonMark §4.5: backtick fence info strings cannot contain backticks (rejects inline ```js```)
    if (marker[0] === "`" && open[2].includes("`")) return false;
    state.char = marker[0];
    state.len = marker.length;
    return true;
  }
  const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (close && close[1][0] === state.char && close[1].length >= state.len) {
    state.char = "";
    state.len = 0;
    return true;
  }
  return false;
}

export function extractFromChangelogText(content, version) {
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Match both `## v0.13.6 (date)` and Keep-a-Changelog `## [0.13.6](https://...)`
  const headingRe = new RegExp(
    `^##[ \\t]+(?:\\[v?${escaped}\\](?:\\([^)]*\\))?|v?${escaped})(?:[ \\t]+.*)?$`,
  );
  const nextSectionRe = /^##[ \t]+/;
  const lines = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");

  let startIdx = -1;
  const fence = { char: "", len: 0 };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (updateFence(line, fence)) continue;
    if (!fence.char && headingRe.test(line)) {
      startIdx = i + 1;
      break;
    }
  }

  if (startIdx < 0) return "";

  const collected = [];
  fence.char = "";
  fence.len = 0;
  for (let i = startIdx; i < lines.length; i += 1) {
    const line = lines[i];
    if (updateFence(line, fence)) {
      collected.push(line);
      continue;
    }
    if (!fence.char && nextSectionRe.test(line)) {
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
    let range = "-n 10";
    try {
      const prevTag = execSync('git describe --tags --abbrev=0 --match "app-v*" HEAD^', {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (prevTag) {
        range = `${prevTag}..HEAD`;
      }
    } catch {
      const tags = execSync("git tag --list app-v* --sort=-v:refname", { encoding: "utf8" })
        .split(/\r?\n/)
        .filter(Boolean);
      if (tags.length >= 2) {
        range = `${tags[1]}..HEAD`;
      }
    }
    const log = execSync(`git log ${range} --pretty=format:"- %s"`, { encoding: "utf8" }).trim();
    if (log) {
      return `### 更新内容\n${log}`;
    }
  } catch {
    // Ignore git lookup errors
  }
  return "Folio 自动构建发布。";
}

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  const a = resolve(process.argv[1]);
  const b = fileURLToPath(import.meta.url);
  return process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
})();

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
