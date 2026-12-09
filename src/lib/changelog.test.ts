import { beforeEach, describe, expect, it } from "vitest";
import {
  APP_VERSION,
  compareVersions,
  evaluateStartupUpdateNotice,
  loadPendingUpdate,
  parseChangelogDocument,
  parseChangelogSections,
  savePendingUpdate,
} from "./changelog";
import { preferenceKeys } from "./preferences";

const SAMPLE_CHANGELOG = `# 更新日志（Changelog）

## v0.7.0 (2026-12-08)

### ✨ 新增功能
- **静默自动更新**：下载完成后自动关闭并静默安装重启，不再弹出安装向导框。
  - 支持 \`currentUser\` 模式无 UAC 弹窗静默覆盖。
- **更新完成后首次启动弹窗**：更新重启后自动展示本次改动亮点。

### 🎨 体验与视觉优化
- 设置页展示当前版本号与更新日志预览。

### 🐛 Bug 修复
- 修复更新过程中存在未保存文档可能丢失的问题。

---

## v0.6.0 (2026-12-07)

### ✨ 新增功能
- 实时热重载与搜索重构。
`;

describe("changelog parser and post-update detection", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("compares semver strings accurately regardless of v/app-v prefixes", () => {
    expect(compareVersions("0.7.0", "0.6.0")).toBeGreaterThan(0);
    expect(compareVersions("0.10.0", "0.6.9")).toBeGreaterThan(0);
    expect(compareVersions("app-v0.6.0", "v0.6.0")).toBe(0);
    expect(compareVersions("0.6.0", "0.6.1")).toBeLessThan(0);
    expect(compareVersions("0.7.0", "0.7.0-beta.1")).toBeGreaterThan(0);
  });

  it("parses release entries, section kinds, and nested sub-bullets cleanly", () => {
    const entries = parseChangelogDocument(SAMPLE_CHANGELOG);
    expect(entries).toHaveLength(2);
    expect(entries[0].version).toBe("0.7.0");
    expect(entries[0].date).toBe("2026-12-08");
    expect(entries[0].sections.map((s) => s.kind)).toEqual(["features", "improvements", "fixes"]);
    expect(entries[0].sections[0].title).toBe("新增功能");
    expect(entries[0].sections[0].items[0].children).toEqual([
      "支持 `currentUser` 模式无 UAC 弹窗静默覆盖。",
    ]);
  });

  it("handles plain fallback notes without headings gracefully", () => {
    const sections = parseChangelogSections("- 提升了启动速度\n- 修复若干小问题");
    expect(sections).toHaveLength(1);
    expect(sections[0].kind).toBe("other");
    expect(sections[0].items).toHaveLength(2);
  });

  it("stays silent on a brand-new fresh install and records lastSeenVersion", () => {
    const notice = evaluateStartupUpdateNotice({
      currentVersion: "0.7.0",
      isDesktop: true,
      isPrimaryWindow: true,
      changelogMarkdown: SAMPLE_CHANGELOG,
    });
    expect(notice).toBeNull();
    expect(window.localStorage.getItem(preferenceKeys.lastSeenVersion)).toBe("0.7.0");
  });

  it("shows post-update notice exactly once when upgrading from an older version", () => {
    window.localStorage.setItem(preferenceKeys.lastSeenVersion, "0.6.0");

    const first = evaluateStartupUpdateNotice({
      currentVersion: "0.7.0",
      isDesktop: true,
      isPrimaryWindow: true,
      changelogMarkdown: SAMPLE_CHANGELOG,
    });
    expect(first).not.toBeNull();
    expect(first?.isPostUpdate).toBe(true);
    expect(first?.version).toBe("0.7.0");
    expect(first?.fromVersion).toBe("0.6.0");
    expect(first?.sections).toHaveLength(3);
    expect(window.localStorage.getItem(preferenceKeys.lastSeenVersion)).toBe("0.7.0");

    // Second launch on the same version must stay silent
    const second = evaluateStartupUpdateNotice({
      currentVersion: "0.7.0",
      isDesktop: true,
      isPrimaryWindow: true,
      changelogMarkdown: SAMPLE_CHANGELOG,
    });
    expect(second).toBeNull();
  });

  it("shows notice for existing desktop users upgrading from pre-tracking versions", () => {
    window.localStorage.setItem(preferenceKeys.appearance, JSON.stringify({ theme: "paper" }));

    const notice = evaluateStartupUpdateNotice({
      currentVersion: "0.7.0",
      isDesktop: true,
      isPrimaryWindow: true,
      changelogMarkdown: SAMPLE_CHANGELOG,
    });
    expect(notice).not.toBeNull();
    expect(notice?.isPostUpdate).toBe(true);
    expect(notice?.version).toBe("0.7.0");
    expect(window.localStorage.getItem(preferenceKeys.lastSeenVersion)).toBe("0.7.0");
  });

  it("consumes pendingUpdate notes as fallback and ignores secondary windows", () => {
    savePendingUpdate({
      version: "0.8.0",
      fromVersion: "0.7.0",
      notes: "### ✨ 新增功能\n- 远端下发的新功能说明。",
    });

    // Secondary window must neither show the popup nor clear pendingUpdate
    const secondary = evaluateStartupUpdateNotice({
      currentVersion: "0.8.0",
      isDesktop: true,
      isPrimaryWindow: false,
      changelogMarkdown: SAMPLE_CHANGELOG,
    });
    expect(secondary).toBeNull();
    expect(loadPendingUpdate()?.version).toBe("0.8.0");

    // Primary window consumes pendingUpdate and displays fallback notes
    const primary = evaluateStartupUpdateNotice({
      currentVersion: "0.8.0",
      isDesktop: true,
      isPrimaryWindow: true,
      changelogMarkdown: SAMPLE_CHANGELOG,
    });
    expect(primary).not.toBeNull();
    expect(primary?.version).toBe("0.8.0");
    expect(primary?.fromVersion).toBe("0.7.0");
    expect(primary?.sections[0].items[0].text).toContain("远端下发的新功能说明");
    expect(loadPendingUpdate()).toBeNull();
  });

  it("bundles the current package version and CHANGELOG.md at build time", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
    const notice = evaluateStartupUpdateNotice({
      currentVersion: APP_VERSION,
      isDesktop: false,
      isPrimaryWindow: true,
    });
    expect(notice).toBeNull();
  });
});
