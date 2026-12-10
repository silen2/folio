import { describe, expect, it } from "vitest";
import { computeSideBySideDiff } from "./textDiff";

describe("Item 3: Side-by-side line diff engine", () => {
  it("reports identical files cleanly with zero hunks", () => {
    const res = computeSideBySideDiff("line 1\nline 2", "line 1\r\nline 2");
    expect(res.identical).toBe(true);
    expect(res.hunkStartRows).toEqual([]);
    expect(res.rows).toHaveLength(2);
  });

  it("aligns added, removed, and modified lines into navigable hunks", () => {
    const left = ["alpha", "old beta", "gamma", "removed line", "omega"].join("\n");
    const right = ["alpha", "new beta", "gamma", "omega", "appended line"].join("\n");

    const res = computeSideBySideDiff(left, right);
    expect(res.identical).toBe(false);
    expect(res.modified).toBe(1);
    expect(res.removed).toBe(1);
    expect(res.added).toBe(1);
    expect(res.hunkStartRows).toHaveLength(3);

    const modRow = res.rows.find((r) => r.kind === "modified");
    expect(modRow).toMatchObject({
      leftLine: 2,
      leftText: "old beta",
      rightLine: 2,
      rightText: "new beta",
    });
  });
});
