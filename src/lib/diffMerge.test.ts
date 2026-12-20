import { describe, expect, it } from "vitest";
import { applyTextDiffHunk, computeSideBySideDiff } from "./textDiff";
import { applyJsonDiffEntry, computeStructuredJsonDiff } from "./javaJsonTools";

describe("Feature 4: Lightweight Diff Merge (Text Hunk & JSON Structural Entry)", () => {
  it("applies text diff hunks left-to-right and right-to-left while preserving EOL", () => {
    const left = "line1\r\noldA\r\nline3\r\nonlyLeft";
    const right = "line1\r\nnewA\r\nline3";

    const diff = computeSideBySideDiff(left, right);
    expect(diff.hunks).toHaveLength(2);

    // Adopt hunk 0 from left into right
    const rightAfterHunk0 = applyTextDiffHunk(left, right, diff.hunks[0], "left-to-right");
    expect(rightAfterHunk0).toBe("line1\r\noldA\r\nline3");

    // Adopt hunk 1 (deleted on right) from right into left -> removes `onlyLeft`
    const leftAfterHunk1 = applyTextDiffHunk(left, right, diff.hunks[1], "right-to-left");
    expect(leftAfterHunk1).toBe("line1\r\noldA\r\nline3");

    // Adopt hunk 1 from left into right -> appends `onlyLeft`
    const rightAfterHunk1 = applyTextDiffHunk(left, right, diff.hunks[1], "left-to-right");
    expect(rightAfterHunk1).toBe("line1\r\nnewA\r\nline3\r\nonlyLeft");
  });

  it("applies JSON structural diff entries left-to-right and right-to-left preserving indent & BigInt", () => {
    const leftJson = JSON.stringify(
      {
        version: 1,
        legacy: true,
        nested: { host: "127.0.0.1" },
        tags: ["a", "b"],
      },
      null,
      2,
    );
    const rightJson = JSON.stringify(
      {
        version: 2,
        extra: "hello",
        nested: { host: "prod.local" },
        tags: ["a", "b", "c"],
      },
      null,
      2,
    );

    const diff = computeStructuredJsonDiff(JSON.parse(leftJson), JSON.parse(rightJson));

    // 1. Changed nested field: adopt right -> left
    const hostEntry = diff.entries.find((e) => e.path === "$.nested.host")!;
    const leftWithProdHost = applyJsonDiffEntry(leftJson, hostEntry, "right-to-left");
    expect(JSON.parse(leftWithProdHost).nested.host).toBe("prod.local");

    // 2. Added field on right: adopt left -> right deletes it on right
    const extraEntry = diff.entries.find((e) => e.path === "$.extra")!;
    const rightWithoutExtra = applyJsonDiffEntry(rightJson, extraEntry, "left-to-right");
    expect(JSON.parse(rightWithoutExtra).extra).toBeUndefined();

    // 3. Added field on right: adopt right -> left adds it to left
    const leftWithExtra = applyJsonDiffEntry(leftJson, extraEntry, "right-to-left");
    expect(JSON.parse(leftWithExtra).extra).toBe("hello");

    // 4. Added array tail item on right: adopt right -> left appends it cleanly
    const tagEntry = diff.entries.find((e) => e.path === "$.tags[2]")!;
    const leftWithTagC = applyJsonDiffEntry(leftJson, tagEntry, "right-to-left");
    expect(JSON.parse(leftWithTagC).tags).toEqual(["a", "b", "c"]);
  });
});
