import { describe, expect, it } from "vitest";
import {
  buildDialogueNodeGraph,
  buildLocalizationIndex,
  extractPlaythroughStep,
  listWorkspaceCsvTargets,
  looksLikeLocalizationCode,
  parseGodotBbcode,
  resolveBoundCsvPaths,
  updateCsvLocalizationCell,
} from "./godotLocalization";
import type { FileNode } from "../types/workspace";

describe("JSON Module 3: Godot localization CSV, BBCode & dialogue graph", () => {
  it("discovers workspace CSV files/folders and aggregates multi-CSV bindings with duplicate code detection", () => {
    const tree: FileNode[] = [
      {
        name: "localization",
        path: "D:\\game\\localization",
        is_dir: true,
        children: [
          {
            name: "chapter1.csv",
            path: "D:\\game\\localization\\chapter1.csv",
            is_dir: false,
            extension: "csv",
          },
          {
            name: "chapter2.csv",
            path: "D:\\game\\localization\\chapter2.csv",
            is_dir: false,
            extension: "csv",
          },
        ],
      },
      { name: "dialogue.json", path: "D:\\game\\dialogue.json", is_dir: false, extension: "json" },
    ];

    const { csvFiles, csvFolders } = listWorkspaceCsvTargets(tree);
    expect(csvFiles).toHaveLength(2);
    expect(csvFolders).toEqual([
      { path: "D:\\game\\localization", name: "localization", csvCount: 2 },
    ]);

    const resolved = resolveBoundCsvPaths(
      { files: [], folders: ["D:\\game\\localization"], bbcodeMode: "rendered" },
      csvFiles,
    );
    expect(resolved.map((f) => f.name)).toEqual(["chapter1.csv", "chapter2.csv"]);

    const index = buildLocalizationIndex([
      {
        path: csvFiles[0].path,
        name: "chapter1.csv",
        content: "keys,zh,en,ja\nDLG_001,[b]你好[/b]{name},Hello {name},こんにちは\nDLG_DUP,甲,A,あ",
      },
      {
        path: csvFiles[1].path,
        name: "chapter2.csv",
        content: "keys,zh,en\nDLG_002,[shake]小心！[/shake],Watch out!\nDLG_DUP,乙,B",
      },
    ]);

    expect(index.keyColumn).toBe("keys");
    expect(index.langColumns).toEqual(["zh", "en", "ja"]);
    expect(index.entries.get("DLG_001")?.translations.zh).toBe("[b]你好[/b]{name}");
    expect(index.entries.get("DLG_002")?.fileName).toBe("chapter2.csv");
    expect(index.conflicts).toHaveLength(1);
    expect(index.conflicts[0].code).toBe("DLG_DUP");
    expect(index.conflicts[0].sources).toHaveLength(2);
  });

  it("updates existing rows and appends new rows losslessly in CSV files", () => {
    const csv = "keys,zh,en\nDLG_001,旧台词,Old line\nDLG_002,再见,Bye";
    const updated = updateCsvLocalizationCell(csv, {
      keyColumn: "keys",
      code: "DLG_001",
      updates: { zh: "新台词", en: "New line" },
    });
    expect(updated.created).toBe(false);
    expect(updated.content).toContain("DLG_001,新台词,New line");
    expect(updated.content).toContain("DLG_002,再见,Bye");

    const appended = updateCsvLocalizationCell(updated.content, {
      keyColumn: "keys",
      code: "DLG_003",
      updates: { zh: "新增台词", en: "Added line" },
      createIfMissing: true,
    });
    expect(appended.created).toBe(true);
    expect(appended.content).toContain("DLG_003,新增台词,Added line");
  });

  it("parses Godot BBCode tags, effects, placeholders, and flags unclosed tags", () => {
    const ok = parseGodotBbcode(
      "[color=#FFD700][b]{hero}[/b][/color]: [shake rate=20]快跑！[/shake]\\n剩余 %d 秒",
    );
    expect(ok.errors).toEqual([]);
    expect(ok.hasBbcode).toBe(true);
    expect(ok.nodes[0].type).toBe("tag");

    const broken = parseGodotBbcode("[color=red][b]忘记闭合标签");
    expect(broken.errors.length).toBe(2);
    expect(broken.errors.join(" ")).toContain("Unclosed tag [b]");
    expect(broken.errors.join(" ")).toContain("Unclosed tag [color]");

    expect(looksLikeLocalizationCode("DLG_CH1_099", "text_code")).toBe(true);
    expect(looksLikeLocalizationCode("normal sentence with spaces", "text")).toBe(false);
  });

  it("builds dialogue node graph with cross-references, dead links, orphans, and playthrough steps", () => {
    const dialogue = {
      start_node: "intro",
      nodes: {
        intro: {
          speaker: "NPC_GUIDE",
          text_code: "DLG_INTRO",
          choices: [
            { text_code: "OPT_YES", next_id: "accept" },
            { text_code: "OPT_BROKEN", next_id: "missing_node" },
          ],
        },
        accept: {
          speaker: "NPC_GUIDE",
          text_code: "DLG_ACCEPT",
          next_id: "END",
        },
        unused_secret: {
          speaker: "NPC_GUIDE",
          text_code: "DLG_SECRET",
        },
      },
    };

    const graph = buildDialogueNodeGraph(dialogue);
    expect(graph.startNodeId).toBe("intro");
    expect(graph.nodesById.size).toBe(3);
    expect(graph.refsByFieldPath.get("$.nodes.intro.choices[0].next_id")?.valid).toBe(true);
    expect(graph.deadLinks).toHaveLength(1);
    expect(graph.deadLinks[0].targetId).toBe("missing_node");
    expect(graph.orphanNodeIds.has("unused_secret")).toBe(true);
    expect(graph.orphanNodeIds.has("intro")).toBe(false);

    const locIndex = buildLocalizationIndex([
      {
        path: "D:\\game\\loc.csv",
        name: "loc.csv",
        content: "keys,zh,en\nNPC_GUIDE,向导,Guide\nDLG_INTRO,欢迎来到城镇,Welcome\nOPT_YES,出发！,Let's go!",
      },
    ]);
    const step = extractPlaythroughStep(graph.nodesById.get("intro")!, locIndex, "zh");
    expect(step.speaker).toBe("向导");
    expect(step.lines[0].text).toBe("欢迎来到城镇");
    expect(step.choices[0].labelResolved).toBe("出发！");
    expect(step.choices[0].nextId).toBe("accept");
  });
});
