import {
  colorSchemeDark,
  colorSchemeLight,
  colorSchemeLightWarm,
  themeQuartz,
} from "ag-grid-community";
import type { ResolvedTheme } from "../types/workspace";

export function buildFolioGridTheme(
  resolvedTheme: ResolvedTheme,
  fontFamily: string,
  fontSize: number,
  options?: {
    rowHeightMultiplier?: number;
    headerHeightMultiplier?: number;
    minRowHeight?: number;
    minHeaderHeight?: number;
  },
) {
  const fontStack = `${fontFamily}, "JetBrains Mono", Consolas, monospace`;
  const rowHeight = Math.round(
    Math.max(
      options?.minRowHeight ?? 28,
      fontSize * (options?.rowHeightMultiplier ?? 2.55),
    ),
  );
  const headerHeight = Math.round(
    Math.max(
      options?.minHeaderHeight ?? 32,
      fontSize * (options?.headerHeightMultiplier ?? 2.7),
    ),
  );
  const headerFontSize = Math.max(11, Math.round(fontSize * 0.92));

  if (resolvedTheme === "dark") {
    return themeQuartz.withPart(colorSchemeDark).withParams({
      fontFamily: fontStack,
      fontSize,
      headerFontSize,
      rowHeight,
      headerHeight,
      backgroundColor: "#14171c",
      foregroundColor: "#eef0f4",
      headerBackgroundColor: "#101318",
      headerTextColor: "#c5cbd6",
      borderColor: "rgba(255, 255, 255, 0.075)",
      oddRowBackgroundColor: "#171b21",
      rowHoverColor: "rgba(96, 165, 250, 0.09)",
      selectedRowBackgroundColor: "rgba(96, 165, 250, 0.16)",
      accentColor: "#60a5fa",
      browserColorScheme: "dark",
      wrapperBorderRadius: 0,
    });
  }

  if (resolvedTheme === "paper") {
    return themeQuartz.withPart(colorSchemeLightWarm).withParams({
      fontFamily: fontStack,
      fontSize,
      headerFontSize,
      rowHeight,
      headerHeight,
      backgroundColor: "#faf7f1",
      foregroundColor: "#241f19",
      headerBackgroundColor: "#f4efe5",
      headerTextColor: "#4a4238",
      borderColor: "rgba(66, 51, 32, 0.09)",
      oddRowBackgroundColor: "#f6f2e9",
      rowHoverColor: "rgba(42, 91, 140, 0.06)",
      selectedRowBackgroundColor: "rgba(42, 91, 140, 0.11)",
      accentColor: "#2a5b8c",
      browserColorScheme: "light",
      wrapperBorderRadius: 0,
    });
  }

  return themeQuartz.withPart(colorSchemeLight).withParams({
    fontFamily: fontStack,
    fontSize,
    headerFontSize,
    rowHeight,
    headerHeight,
    backgroundColor: "#ffffff",
    foregroundColor: "#1c1f23",
    headerBackgroundColor: "#f6f7f9",
    headerTextColor: "#3a4049",
    borderColor: "rgba(18, 22, 28, 0.08)",
    oddRowBackgroundColor: "#fbfcfd",
    rowHoverColor: "rgba(42, 91, 140, 0.05)",
    selectedRowBackgroundColor: "rgba(42, 91, 140, 0.1)",
    accentColor: "#2a5b8c",
    browserColorScheme: "light",
    wrapperBorderRadius: 0,
  });
}
