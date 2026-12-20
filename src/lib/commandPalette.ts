import { mergeIndices, scoreSingleTarget } from "./quickOpen";

export interface PaletteCommand {
  id: string;
  title: string;
  category: string;
  shortcut?: string;
  keywords?: string[];
  badge?: string;
  disabled?: boolean;
  run: () => void;
}

export interface CommandPaletteRankedItem {
  command: PaletteCommand;
  score: number;
  titleMatches: number[];
  categoryMatches: number[];
  isRecent: boolean;
}

export function rankPaletteCommands(
  commands: PaletteCommand[],
  query: string,
  recentIds: string[] = [],
  limit = 80,
): CommandPaletteRankedItem[] {
  const enabled = commands.filter((cmd) => !cmd.disabled);
  const recentOrder = new Map<string, number>();
  recentIds.forEach((id, idx) => {
    if (!recentOrder.has(id)) recentOrder.set(id, idx);
  });

  const tokens = query.trim().split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return enabled
      .map((command, originalIdx) => {
        const recentRank = recentOrder.get(command.id);
        const isRecent = recentRank !== undefined;
        const score = isRecent ? 1000 - Math.min(500, recentRank * 10) : -originalIdx;
        return {
          command,
          score,
          titleMatches: [],
          categoryMatches: [],
          isRecent,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  const ranked: CommandPaletteRankedItem[] = [];

  for (const command of enabled) {
    let totalScore = 0;
    let titleMatches: number[] = [];
    let categoryMatches: number[] = [];
    let allTokensMatched = true;

    for (const token of tokens) {
      const titleHit = scoreSingleTarget(command.title, token, 60);
      const categoryHit = scoreSingleTarget(command.category, token, 22);

      let bestKeywordScore = -Infinity;
      if (command.keywords && command.keywords.length > 0) {
        for (const kw of command.keywords) {
          const hit = scoreSingleTarget(kw, token, 18);
          if (hit && hit.score > bestKeywordScore) {
            bestKeywordScore = hit.score;
          }
        }
      }

      const shortcutHit = command.shortcut
        ? scoreSingleTarget(command.shortcut, token, 10)
        : null;

      let bestKind: "title" | "category" | "keyword" | "shortcut" | null = null;
      let bestScore = -Infinity;

      if (titleHit && titleHit.score > bestScore) {
        bestScore = titleHit.score;
        bestKind = "title";
      }
      if (categoryHit && categoryHit.score > bestScore) {
        bestScore = categoryHit.score;
        bestKind = "category";
      }
      if (bestKeywordScore > bestScore) {
        bestScore = bestKeywordScore;
        bestKind = "keyword";
      }
      if (shortcutHit && shortcutHit.score > bestScore) {
        bestScore = shortcutHit.score;
        bestKind = "shortcut";
      }

      if (!bestKind) {
        allTokensMatched = false;
        break;
      }

      totalScore += bestScore;
      if (titleHit) {
        titleMatches = mergeIndices(titleMatches, titleHit.indices);
      }
      if (categoryHit && (bestKind === "category" || !titleHit)) {
        categoryMatches = mergeIndices(categoryMatches, categoryHit.indices);
      }
    }

    if (!allTokensMatched) continue;

    const recentRank = recentOrder.get(command.id);
    const isRecent = recentRank !== undefined;
    if (isRecent) {
      totalScore += Math.max(2, 16 - recentRank * 2);
    }

    ranked.push({
      command,
      score: totalScore,
      titleMatches,
      categoryMatches,
      isRecent,
    });
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.command.title.length - b.command.title.length;
  });

  return ranked.slice(0, limit);
}
