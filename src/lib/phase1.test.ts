import { describe, expect, it, beforeEach } from "vitest";
import {
  isImageFilePath,
  isJsoncPath,
  isJsonlPath,
  isTsvPath,
  isXlsxPath,
  supportedFileKind,
} from "./paths";
import {
  LARGE_FILE_FAST_BYTES,
  LARGE_FILE_WARN_BYTES,
  estimateUtf8Bytes,
  evaluateLargeFileGuard,
  formatByteSize,
} from "./largeFile";
import {
  __resetMemoryLocalHistoryForTests,
  clearLocalSnapshots,
  deleteLocalSnapshot,
  listLocalSnapshots,
  recordLocalSnapshot,
} from "./localHistory";

describe("Phase 1 foundation (extended formats, large file guard, local history)", () => {
  beforeEach(() => {
    __resetMemoryLocalHistoryForTests();
  });

  it("recognizes extended formats (.tsv, .xlsx, .jsonl, .ndjson, .jsonc, .markdown)", () => {
    expect(supportedFileKind("export.tsv")).toBe("csv");
    expect(supportedFileKind("report.xlsx")).toBe("csv");
    expect(supportedFileKind("logs.jsonl")).toBe("json");
    expect(supportedFileKind("bulk.ndjson")).toBe("json");
    expect(supportedFileKind("tsconfig.jsonc")).toBe("json");
    expect(supportedFileKind("readme.markdown")).toBe("md");
    expect(isTsvPath("a.TSV")).toBe(true);
    expect(isXlsxPath("a.xlsx")).toBe(true);
    expect(isJsonlPath("a.ndjson")).toBe(true);
    expect(isJsoncPath("a.jsonc")).toBe(true);
    expect(isImageFilePath("shot.webp")).toBe(true);
    expect(isImageFilePath("notes.md")).toBe(false);
  });

  it("evaluates large-file protection tiers and manual overrides", () => {
    expect(formatByteSize(512)).toBe("512 B");
    expect(formatByteSize(1536)).toBe("1.5 KB");
    expect(formatByteSize(3 * 1024 * 1024)).toBe("3.00 MB");
    expect(estimateUtf8Bytes("abc中文")).toBe(3 + 6);

    const normal = evaluateLargeFileGuard(50_000);
    expect(normal.tier).toBe("normal");
    expect(normal.fastModeActive).toBe(false);

    const large = evaluateLargeFileGuard(LARGE_FILE_WARN_BYTES + 10);
    expect(large.tier).toBe("large");
    expect(large.fastModeActive).toBe(false);
    expect(evaluateLargeFileGuard(LARGE_FILE_WARN_BYTES + 10, false).fastModeActive).toBe(true);

    const huge = evaluateLargeFileGuard(LARGE_FILE_FAST_BYTES + 10);
    expect(huge.tier).toBe("huge");
    expect(huge.fastModeActive).toBe(true);
    expect(evaluateLargeFileGuard(LARGE_FILE_FAST_BYTES + 10, true).fastModeActive).toBe(false);
  });

  it("records, deduplicates, caps, deletes, and clears local history snapshots", async () => {
    const file = "D:\\ws\\note.md";
    const s1 = await recordLocalSnapshot(file, "v1", "save");
    expect(s1).not.toBeNull();
    // Duplicate content does not create a second snapshot
    const dup = await recordLocalSnapshot(file, "v1", "autosave");
    expect(dup?.id).toBe(s1?.id);

    const s2 = await recordLocalSnapshot(file, "v2", "autosave");
    expect(s2?.id).not.toBe(s1?.id);

    let list = await listLocalSnapshots(file);
    expect(list.map((e) => e.content)).toEqual(["v2", "v1"]);

    await deleteLocalSnapshot(file, list[0].id);
    list = await listLocalSnapshots(file);
    expect(list.map((e) => e.content)).toEqual(["v1"]);

    await clearLocalSnapshots(file);
    expect(await listLocalSnapshots(file)).toEqual([]);
  });
});
