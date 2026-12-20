import { describe, expect, it } from "vitest";
import { rankPaletteCommands, type PaletteCommand } from "./commandPalette";

const sampleCommands: PaletteCommand[] = [
  {
    id: "view.zen",
    title: "进入专注模式",
    category: "阅读与视图",
    shortcut: "F11",
    keywords: ["zen", "focus", "fullscreen"],
    run: () => {},
  },
  {
    id: "theme.dark",
    title: "切换主题：深邃暗",
    category: "外观",
    keywords: ["theme", "dark", "night"],
    run: () => {},
  },
  {
    id: "md.pangu",
    title: "中英文排版空格优化",
    category: "Markdown",
    keywords: ["pangu", "spacing"],
    run: () => {},
  },
  {
    id: "file.save",
    title: "保存当前文档",
    category: "文件与标签页",
    shortcut: "Ctrl+S",
    keywords: ["save"],
    run: () => {},
  },
  {
    id: "file.disabled",
    title: "已禁用的命令",
    category: "文件与标签页",
    disabled: true,
    run: () => {},
  },
];

describe("rankPaletteCommands", () => {
  it("filters out disabled commands and prioritizes recent commands on empty query", () => {
    const ranked = rankPaletteCommands(sampleCommands, "", ["theme.dark", "file.save"]);
    expect(ranked.map((item) => item.command.id)).toEqual([
      "theme.dark",
      "file.save",
      "view.zen",
      "md.pangu",
    ]);
    expect(ranked[0].isRecent).toBe(true);
    expect(ranked[2].isRecent).toBe(false);
  });

  it("matches Chinese Pinyin initials and full pinyin", () => {
    const byInitials = rankPaletteCommands(sampleCommands, "zzms");
    expect(byInitials[0]?.command.id).toBe("view.zen");
    expect(byInitials[0]?.titleMatches.length).toBeGreaterThan(0);

    const byFullPinyin = rankPaletteCommands(sampleCommands, "shensuian");
    expect(byFullPinyin[0]?.command.id).toBe("theme.dark");
  });

  it("matches English aliases and multi-token queries across category and title", () => {
    const byEnglish = rankPaletteCommands(sampleCommands, "pangu");
    expect(byEnglish[0]?.command.id).toBe("md.pangu");

    const multiToken = rankPaletteCommands(sampleCommands, "外观 dark");
    expect(multiToken).toHaveLength(1);
    expect(multiToken[0]?.command.id).toBe("theme.dark");
  });

  it("matches shortcut tokens", () => {
    const byShortcut = rankPaletteCommands(sampleCommands, "F11");
    expect(byShortcut[0]?.command.id).toBe("view.zen");
  });
});
