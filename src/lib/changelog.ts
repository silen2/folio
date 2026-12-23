import type { Locale } from "../types/workspace";
import { preferenceKeys, savePreference } from "./preferences";

export type ChangelogSectionKind = "features" | "improvements" | "fixes" | "other";

export interface ChangelogItem {
  text: string;
  children?: string[];
}

export interface ChangelogSection {
  title: string;
  kind: ChangelogSectionKind;
  items: ChangelogItem[];
}

export interface ReleaseNoteEntry {
  version: string;
  date?: string;
  rawBody: string;
  sections: ChangelogSection[];
}

export interface PendingUpdateRecord {
  version: string;
  fromVersion?: string;
  notes?: string;
}

export interface PostUpdateNotice {
  version: string;
  fromVersion?: string;
  date?: string;
  sections: ChangelogSection[];
  rawBody: string;
  isPostUpdate: boolean;
}

export const APP_VERSION =
  typeof __APP_VERSION__ === "string" && __APP_VERSION__.trim() ? __APP_VERSION__.trim() : "0.0.0";

const BUNDLED_CHANGELOG = typeof __APP_CHANGELOG__ === "string" ? __APP_CHANGELOG__ : "";
const BUNDLED_CHANGELOGS: Record<string, string> =
  typeof __APP_CHANGELOGS__ === "object" && __APP_CHANGELOGS__ !== null ? __APP_CHANGELOGS__ : {};

export function getBundledChangelogForLocale(locale?: Locale): string {
  if (locale && typeof BUNDLED_CHANGELOGS[locale] === "string" && BUNDLED_CHANGELOGS[locale].trim()) {
    return BUNDLED_CHANGELOGS[locale];
  }
  return BUNDLED_CHANGELOG;
}

const LEGACY_USER_PREF_KEYS: readonly string[] = [
  preferenceKeys.appearance,
  preferenceKeys.recentFolders,
  preferenceKeys.locale,
  preferenceKeys.shortcuts,
  preferenceKeys.textTypes,
  preferenceKeys.sidebarWidth,
  preferenceKeys.contentZoom,
  preferenceKeys.updateProxy,
];

export function normalizeVersion(version: string): string {
  return version.trim().replace(/^app-v/i, "").replace(/^v/i, "").trim();
}

function parseSemverParts(version: string): { core: [number, number, number]; prerelease: string } {
  const normalized = normalizeVersion(version).split("+")[0] ?? "";
  const hyphenIdx = normalized.indexOf("-");
  const corePart = hyphenIdx >= 0 ? normalized.slice(0, hyphenIdx) : normalized;
  const prerelease = hyphenIdx >= 0 ? normalized.slice(hyphenIdx + 1) : "";
  const nums = corePart.split(".").map((part) => {
    const parsed = Number.parseInt(part, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });
  return {
    core: [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0],
    prerelease,
  };
}

function comparePrerelease(a: string, b: string): number {
  const partsA = a.split(".");
  const partsB = b.split(".");
  const maxLen = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < maxLen; i += 1) {
    if (i >= partsA.length) return -1;
    if (i >= partsB.length) return 1;
    const pa = partsA[i];
    const pb = partsB[i];
    if (pa === pb) continue;
    const numA = /^\d+$/.test(pa);
    const numB = /^\d+$/.test(pb);
    if (numA && numB) {
      const diff = Number(pa) - Number(pb);
      if (diff !== 0) return diff;
    } else if (numA !== numB) {
      return numA ? -1 : 1;
    } else {
      return pa < pb ? -1 : 1;
    }
  }
  return 0;
}

export function compareVersions(a: string, b: string): number {
  const left = parseSemverParts(a);
  const right = parseSemverParts(b);
  for (let i = 0; i < 3; i += 1) {
    if (left.core[i] !== right.core[i]) {
      return left.core[i] - right.core[i];
    }
  }
  if (left.prerelease === right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return comparePrerelease(left.prerelease, right.prerelease);
}

function detectSectionKind(heading: string): ChangelogSectionKind {
  if (/新增|功能|新機能|새\s*기능|feat|feature|new/i.test(heading)) return "features";
  if (/修复|修正|バグ|수정|버그|bug|fix/i.test(heading)) return "fixes";
  if (
    /优化|视觉|体验|体験|改善|最適化|ビジュアル|사용성|개선|최적화|시각|improv|polish|perf|experience/i.test(
      heading,
    )
  ) {
    return "improvements";
  }
  return "other";
}

function cleanSectionTitle(rawHeading: string): string {
  // Strip leading decorative emoji / symbol prefix so UI icons stay crisp and never double up.
  const stripped = rawHeading
    .trim()
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .trim();
  return stripped || rawHeading.trim();
}

export function parseChangelogSections(body: string): ChangelogSection[] {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const sections: ChangelogSection[] = [];
  let currentSection: ChangelogSection | null = null;
  const looseParagraphs: string[] = [];

  const pushSection = (title: string, kind: ChangelogSectionKind): ChangelogSection => {
    const section: ChangelogSection = { title, kind, items: [] };
    sections.push(section);
    return section;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || /^---+$/.test(trimmed)) continue;

    const headingMatch = /^###\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const headingText = headingMatch[1].trim();
      currentSection = pushSection(cleanSectionTitle(headingText), detectSectionKind(headingText));
      continue;
    }

    const subBulletMatch = /^(?: {2,}|\t+)[-*]\s+(.+)$/.exec(rawLine);
    if (subBulletMatch) {
      if (!currentSection) {
        currentSection = pushSection("更新内容", "other");
      }
      const lastItem = currentSection.items[currentSection.items.length - 1];
      if (lastItem) {
        if (!lastItem.children) lastItem.children = [];
        lastItem.children.push(subBulletMatch[1].trim());
      } else {
        currentSection.items.push({ text: subBulletMatch[1].trim() });
      }
      continue;
    }

    const bulletMatch = /^[-*]\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      if (!currentSection) {
        currentSection = pushSection("更新内容", "other");
      }
      currentSection.items.push({ text: bulletMatch[1].trim() });
      continue;
    }

    if (currentSection && currentSection.items.length > 0) {
      const lastItem = currentSection.items[currentSection.items.length - 1];
      if (lastItem.children && lastItem.children.length > 0 && /^(?: {2,}|\t+)/.test(rawLine)) {
        const lastChildIdx = lastItem.children.length - 1;
        lastItem.children[lastChildIdx] = `${lastItem.children[lastChildIdx]} ${trimmed}`;
      } else {
        lastItem.text = `${lastItem.text} ${trimmed}`;
      }
    } else {
      looseParagraphs.push(trimmed);
    }
  }

  const nonEmptySections = sections.filter((section) => section.items.length > 0);
  if (nonEmptySections.length > 0) {
    return nonEmptySections;
  }

  if (looseParagraphs.length > 0) {
    return [
      {
        title: "更新内容",
        kind: "other",
        items: looseParagraphs.map((text) => ({ text })),
      },
    ];
  }

  return [];
}

export function parseChangelogDocument(markdown: string): ReleaseNoteEntry[] {
  const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const entries: ReleaseNoteEntry[] = [];
  const headingPattern = /^##\s+v?(\d+\.\d+\.\d+[^\s(]*)(?:\s*\(([^)]+)\))?/;

  let currentVersion: string | null = null;
  let currentDate: string | undefined;
  let buffer: string[] = [];
  let fenceChar = "";
  let fenceLen = 0;

  const flush = () => {
    if (!currentVersion) return;
    const rawBody = buffer
      .join("\n")
      .replace(/(?:\n\s*---+\s*)+$/, "")
      .trim();
    entries.push({
      version: normalizeVersion(currentVersion),
      date: currentDate?.trim() || undefined,
      rawBody,
      sections: parseChangelogSections(rawBody),
    });
    currentVersion = null;
    currentDate = undefined;
    buffer = [];
  };

  for (const line of lines) {
    if (!fenceChar) {
      const openFence = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (openFence && !(openFence[1][0] === "`" && openFence[2].includes("`"))) {
        fenceChar = openFence[1][0];
        fenceLen = openFence[1].length;
        if (currentVersion) buffer.push(line);
        continue;
      }
    } else {
      const closeFence = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closeFence && closeFence[1][0] === fenceChar && closeFence[1].length >= fenceLen) {
        fenceChar = "";
        fenceLen = 0;
      }
      if (currentVersion) buffer.push(line);
      continue;
    }
    const match = headingPattern.exec(line.trim());
    if (match) {
      flush();
      currentVersion = match[1];
      currentDate = match[2];
      continue;
    }
    if (currentVersion) {
      buffer.push(line);
    }
  }
  flush();

  return entries;
}

export function getReleaseNoteForVersion(
  version: string,
  markdown: string = BUNDLED_CHANGELOG,
  fallbackNotes?: string,
): ReleaseNoteEntry {
  const target = normalizeVersion(version);
  const entries = parseChangelogDocument(markdown);
  const exact = entries.find((entry) => entry.version === target);
  if (exact) return exact;

  const trimmedFallback = fallbackNotes?.trim();
  if (trimmedFallback) {
    return {
      version: target,
      rawBody: trimmedFallback,
      sections: parseChangelogSections(trimmedFallback),
    };
  }

  if (entries.length > 0) {
    return {
      ...entries[0],
      version: target,
    };
  }

  return {
    version: target,
    rawBody: "",
    sections: [],
  };
}

export function loadPendingUpdate(storage: Storage = window.localStorage): PendingUpdateRecord | null {
  try {
    const raw = storage.getItem(preferenceKeys.pendingUpdate);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const candidate = parsed as Partial<PendingUpdateRecord>;
    if (typeof candidate.version !== "string" || !candidate.version.trim()) return null;
    return {
      version: normalizeVersion(candidate.version),
      fromVersion:
        typeof candidate.fromVersion === "string" && candidate.fromVersion.trim()
          ? normalizeVersion(candidate.fromVersion)
          : undefined,
      notes: typeof candidate.notes === "string" ? candidate.notes : undefined,
    };
  } catch {
    return null;
  }
}

export function savePendingUpdate(record: PendingUpdateRecord): void {
  savePreference(preferenceKeys.pendingUpdate, {
    version: normalizeVersion(record.version),
    fromVersion: record.fromVersion ? normalizeVersion(record.fromVersion) : undefined,
    notes: record.notes,
  });
}

export function clearPendingUpdate(storage: Storage = window.localStorage): void {
  try {
    storage.removeItem(preferenceKeys.pendingUpdate);
  } catch {
    // Ignore storage restriction errors.
  }
}

export function hasExistingUserPreferences(storage: Storage = window.localStorage): boolean {
  try {
    return LEGACY_USER_PREF_KEYS.some((key) => storage.getItem(key) !== null);
  } catch {
    return false;
  }
}

function writeLastSeenVersion(version: string, storage: Storage): void {
  try {
    storage.setItem(preferenceKeys.lastSeenVersion, normalizeVersion(version));
  } catch {
    // Ignore storage restriction errors.
  }
}

export function buildReleaseNotice(
  version: string = APP_VERSION,
  options?: {
    fromVersion?: string;
    isPostUpdate?: boolean;
    locale?: Locale;
    markdown?: string;
    fallbackNotes?: string;
  },
): PostUpdateNotice {
  const markdown = options?.markdown ?? getBundledChangelogForLocale(options?.locale);
  const entry = getReleaseNoteForVersion(version, markdown, options?.fallbackNotes);
  return {
    version: entry.version,
    fromVersion: options?.fromVersion ? normalizeVersion(options.fromVersion) : undefined,
    date: entry.date,
    sections: entry.sections,
    rawBody: entry.rawBody,
    isPostUpdate: Boolean(options?.isPostUpdate),
  };
}

export function evaluateStartupUpdateNotice(options: {
  currentVersion?: string;
  isDesktop: boolean;
  isPrimaryWindow: boolean;
  locale?: Locale;
  storage?: Storage;
  changelogMarkdown?: string;
}): PostUpdateNotice | null {
  if (!options.isPrimaryWindow) return null;

  const storage = options.storage ?? window.localStorage;
  const current = normalizeVersion(options.currentVersion ?? APP_VERSION);
  if (!current || current === "0.0.0") return null;

  let lastSeenRaw: string | null = null;
  try {
    lastSeenRaw = storage.getItem(preferenceKeys.lastSeenVersion);
  } catch {
    return null;
  }

  const lastSeen = lastSeenRaw ? normalizeVersion(lastSeenRaw) : null;
  const pending = loadPendingUpdate(storage);

  // Case 1: Explicit pending update recorded right before silent installer relaunch.
  if (pending && pending.version === current) {
    clearPendingUpdate(storage);
    writeLastSeenVersion(current, storage);
    return buildReleaseNotice(current, {
      fromVersion: pending.fromVersion ?? (lastSeen && lastSeen !== current ? lastSeen : undefined),
      isPostUpdate: true,
      locale: options.locale,
      markdown: options.changelogMarkdown,
      fallbackNotes: pending.notes,
    });
  }

  // Case 2: Recorded previous version exists — show popup strictly when upgraded.
  if (lastSeen) {
    if (pending) {
      clearPendingUpdate(storage);
    }
    if (compareVersions(current, lastSeen) > 0) {
      writeLastSeenVersion(current, storage);
      return buildReleaseNotice(current, {
        fromVersion: lastSeen,
        isPostUpdate: true,
        locale: options.locale,
        markdown: options.changelogMarkdown,
      });
    }
    if (lastSeen !== current) {
      writeLastSeenVersion(current, storage);
    }
    return null;
  }

  // Case 3: First launch with version tracking enabled.
  // Existing desktop users upgrading from v0.6.0 or earlier already have saved preferences;
  // brand-new fresh installs have an empty storage and should land cleanly on Welcome.
  writeLastSeenVersion(current, storage);
  if (options.isDesktop && hasExistingUserPreferences(storage)) {
    return buildReleaseNotice(current, {
      isPostUpdate: true,
      locale: options.locale,
      markdown: options.changelogMarkdown,
    });
  }

  return null;
}
