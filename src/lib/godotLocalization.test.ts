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

  it("ignores structural chapter wrappers (dialogue/lines arrays & dict-mode branches) and nested choice/branch option IDs", () => {
    // (a) Array chapter/scene wrappers using `dialogue` and `lines`
    const chapterDialogue = {
      chapters: [
        {
          id: "ch1",
          title: "Chapter 1",
          dialogue: [
            { id: "n1", speaker: "Hero", text: "Hello", next: "n2" },
            { id: "n2", speaker: "NPC", text: "Hi there", next: "end" },
          ],
        },
      ],
    };
    const chGraph = buildDialogueNodeGraph(chapterDialogue);
    expect([...chGraph.nodesById.keys()]).toEqual(["n1", "n2"]);
    expect(chGraph.nodesById.has("ch1")).toBe(false);
    expect(chGraph.startNodeId).toBe("n1");
    expect(chGraph.orphanNodeIds.size).toBe(0);
    expect(chGraph.deadLinks).toEqual([]);

    const sceneLines = {
      scenes: [
        {
          id: "scene_1",
          lines: [
            { id: "l1", text: "First line", next: "l2" },
            { id: "l2", text: "Second line", next: "end" },
          ],
        },
      ],
    };
    const linesGraph = buildDialogueNodeGraph(sceneLines);
    expect([...linesGraph.nodesById.keys()]).toEqual(["l1", "l2"]);
    expect(linesGraph.nodesById.has("scene_1")).toBe(false);
    expect(linesGraph.startNodeId).toBe("l1");
    expect(linesGraph.orphanNodeIds.size).toBe(0);

    // (b) Dict-mode structural chapter wrappers: { ch1: { branches: [...] }, ch2: { branches: [...] } }
    const dictChapters = {
      ch1: {
        branches: [
          { id: "n1", text: "Chapter 1 start", next: "n2" },
          { id: "n2", text: "Chapter 1 end", next: "n3" },
        ],
      },
      ch2: {
        branches: [
          { id: "n3", text: "Chapter 2 start", next: "end" },
        ],
      },
    };
    const dictChGraph = buildDialogueNodeGraph(dictChapters);
    expect([...dictChGraph.nodesById.keys()]).toEqual(["n1", "n2", "n3"]);
    expect(dictChGraph.nodesById.has("ch1")).toBe(false);
    expect(dictChGraph.nodesById.has("ch2")).toBe(false);
    expect(dictChGraph.startNodeId).toBe("n1");
    expect(dictChGraph.orphanNodeIds.size).toBe(0);
    expect(dictChGraph.deadLinks).toEqual([]);

    // (c) Nested `branches` and `choices` option objects with own `id` inside leaf dialogue nodes
    const nestedOptionsArray = {
      nodes: [
        {
          id: "n1",
          speaker: "Guard",
          text: "Who goes there?",
          branches: [
            { id: "opt_1", text: "Friend", next: "n2" },
            { id: "opt_2", text: "Foe", next: "n3" },
          ],
        },
        {
          id: "n2",
          speaker: "Guard",
          text: "Pass.",
          choices: [{ id: "opt_3", text: "Thanks", next: "end" }],
        },
        { id: "n3", speaker: "Guard", text: "Halt!", next: "end" },
      ],
    };
    const optArrGraph = buildDialogueNodeGraph(nestedOptionsArray);
    expect([...optArrGraph.nodesById.keys()]).toEqual(["n1", "n2", "n3"]);
    expect(optArrGraph.nodesById.has("opt_1")).toBe(false);
    expect(optArrGraph.nodesById.has("opt_2")).toBe(false);
    expect(optArrGraph.nodesById.has("opt_3")).toBe(false);
    expect(optArrGraph.startNodeId).toBe("n1");
    expect(optArrGraph.orphanNodeIds.size).toBe(0);
    expect(optArrGraph.deadLinks).toEqual([]);
    expect(optArrGraph.refsByFieldPath.get("$.nodes[0].branches[0].next")?.valid).toBe(true);
    expect(optArrGraph.refsByFieldPath.get("$.nodes[0].branches[1].next")?.valid).toBe(true);

    // Dict-mode leaf nodes with nested `branches` option objects
    const nestedOptionsDict = {
      nodes: {
        n1: {
          speaker: "Guard",
          text: "Who goes there?",
          branches: [
            { id: "opt_1", text: "Friend", next: "n2" },
            { id: "opt_2", text: "Foe", next: "n3" },
          ],
        },
        n2: { speaker: "Guard", text: "Pass." },
        n3: { speaker: "Guard", text: "Halt!" },
      },
    };
    const optDictGraph = buildDialogueNodeGraph(nestedOptionsDict);
    expect([...optDictGraph.nodesById.keys()]).toEqual(["n1", "n2", "n3"]);
    expect(optDictGraph.orphanNodeIds.size).toBe(0);
    expect(optDictGraph.deadLinks).toEqual([]);
  });

  it("ignores nested custom arrays inside dialogue nodes so cross-chapter node IDs cannot be hijacked", () => {
    const crossChapter = {
      chapters: [
        {
          id: "ch1",
          dialogue: [
            {
              id: "n1",
              speaker: "Hero",
              text: "Boom!",
              next: "n2",
              events: [
                { id: "n2", type: "sfx_cue" },
                { id: "ev_flash", type: "vfx" },
              ],
              fx: {
                cues: [{ id: "n2", kind: "shake" }, { id: "ev_shake", kind: "cam" }],
              },
              choices: [
                { id: "opt_continue", text: "Continue", next: "n2" },
              ],
            },
          ],
        },
        {
          id: "ch2",
          dialogue: [
            {
              id: "n2",
              speaker: "NPC",
              text: "What was that?",
              next: "end",
            },
          ],
        },
      ],
    };

    const graph = buildDialogueNodeGraph(crossChapter);
    expect([...graph.nodesById.keys()]).toEqual(["n1", "n2"]);
    expect(graph.nodesById.has("ev_flash")).toBe(false);
    expect(graph.nodesById.has("ev_shake")).toBe(false);
    expect(graph.nodesById.has("opt_continue")).toBe(false);
    expect(graph.nodesById.get("n2")?.path).toBe("$.chapters[1].dialogue[0]");
    expect(graph.refsByFieldPath.get("$.chapters[0].dialogue[0].next")?.valid).toBe(true);
    expect(graph.refsByFieldPath.get("$.chapters[0].dialogue[0].choices[0].next")?.valid).toBe(true);
    expect(graph.orphanNodeIds.size).toBe(0);
    expect(graph.deadLinks).toEqual([]);
  });

  it("registers shared leaf dialogue nodes alongside multiple structural chapter wrappers in dict mode", () => {
    const mixedRootDict = {
      start_node: "c1_intro",
      ch1: {
        dialogue: [{ id: "c1_intro", speaker: "Hero", text: "Chapter 1", next: "c2_intro" }],
      },
      ch2: {
        dialogue: [{ id: "c2_intro", speaker: "Hero", text: "Chapter 2", next: "c3_intro" }],
      },
      ch3: {
        dialogue: [{ id: "c3_intro", speaker: "Hero", text: "Chapter 3", next: "fallback" }],
      },
      bye: {
        speaker: "NPC",
        text: "Goodbye!",
        next: "end",
      },
      fallback: {
        speaker: "NPC",
        text: "Let's wrap up.",
        next: "bye",
      },
    };

    const graph = buildDialogueNodeGraph(mixedRootDict);
    expect(graph.nodesById.has("bye")).toBe(true);
    expect(graph.nodesById.has("fallback")).toBe(true);
    expect(graph.nodesById.has("ch1")).toBe(false);
    expect(graph.nodesById.has("ch2")).toBe(false);
    expect(graph.nodesById.has("ch3")).toBe(false);
    expect([...graph.nodesById.keys()].sort()).toEqual([
      "bye",
      "c1_intro",
      "c2_intro",
      "c3_intro",
      "fallback",
    ]);
    expect(graph.startNodeId).toBe("c1_intro");
    expect(graph.deadLinks).toEqual([]);
    expect(graph.orphanNodeIds.size).toBe(0);
  });

  it("preserves root start_node over deeper entry / start_node fields and ignores entries inside dialogue nodes", () => {
    const withNestedEntry = {
      start_node: "welcome",
      codex: { entry: "lore_01" },
      chapters: [
        {
          id: "ch1",
          start_node: "lore_01",
          dialogue: [
            {
              id: "welcome",
              speaker: "Guide",
              text: "Welcome!",
              next: "lore_01",
              codex: { entry: "other" },
            },
            {
              id: "lore_01",
              speaker: "Guide",
              text: "Ancient lore.",
              next: "other",
            },
            {
              id: "other",
              speaker: "Guide",
              text: "Farewell.",
              next: "end",
            },
          ],
        },
      ],
    };

    const graph = buildDialogueNodeGraph(withNestedEntry);
    expect(graph.startNodeId).toBe("welcome");
    expect(graph.orphanNodeIds.size).toBe(0);
    expect(graph.deadLinks).toEqual([]);

    // Key ordering: deeper codex.entry appearing BEFORE root start_node still yields root start_node
    const reordered = {
      codex: { entry: "lore_01" },
      start_node: "welcome",
      nodes: [
        { id: "lore_01", speaker: "Guide", text: "Lore", next: "end" },
        { id: "welcome", speaker: "Guide", text: "Welcome", next: "lore_01" },
      ],
    };
    expect(buildDialogueNodeGraph(reordered).startNodeId).toBe("welcome");

    // Without root start_node, a dialogue node's internal codex.entry must NOT hijack startNodeId
    const withoutRootStart = {
      nodes: [
        {
          id: "n1",
          speaker: "Hero",
          text: "First",
          next: "lore_01",
          codex: { entry: "lore_01" },
        },
        { id: "lore_01", speaker: "Hero", text: "Second", next: "end" },
      ],
    };
    expect(buildDialogueNodeGraph(withoutRootStart).startNodeId).toBe("n1");
  });

  it("collects dialogue nodes across multi-level, custom-key, metadata-bearing, and mixed-dict structural wrappers", () => {
    // 1. Multi-level wrappers: chapters[].scenes[].dialogue[]
    const multiLevel = {
      chapters: [
        {
          id: "ch1",
          title: "Act 1",
          scenes: [
            {
              id: "sc1",
              title: "Opening",
              dialogue: [
                {
                  id: "n1",
                  speaker: "Hero",
                  text: "Enter the tavern.",
                  next: "n2",
                  events: [{ id: "n2", type: "sfx_cue" }],
                  choices: [{ id: "opt_1", text: "Proceed", next: "n2" }],
                },
                { id: "n2", speaker: "Keeper", text: "Welcome!", next: "end" },
              ],
            },
          ],
        },
      ],
    };
    const multiGraph = buildDialogueNodeGraph(multiLevel);
    expect([...multiGraph.nodesById.keys()]).toEqual(["n1", "n2"]);
    expect(multiGraph.nodesById.has("ch1")).toBe(false);
    expect(multiGraph.nodesById.has("sc1")).toBe(false);
    expect(multiGraph.nodesById.has("opt_1")).toBe(false);
    expect(multiGraph.nodesById.get("n2")?.path).toBe("$.chapters[0].scenes[0].dialogue[1]");
    expect(multiGraph.startNodeId).toBe("n1");
    expect(multiGraph.orphanNodeIds.size).toBe(0);
    expect(multiGraph.deadLinks).toEqual([]);

    // 2. Custom container keys: quests[].steps[], conversations[].entries[], and arbitrary custom keys
    const questSteps = {
      quests: [
        {
          id: "q1",
          title: "Main Quest",
          steps: [
            { id: "s1", speaker: "Guide", text: "Find the relic.", next: "s2" },
            { id: "s2", speaker: "Guide", text: "Return to camp.", next: "end" },
          ],
        },
      ],
    };
    const questGraph = buildDialogueNodeGraph(questSteps);
    expect([...questGraph.nodesById.keys()]).toEqual(["s1", "s2"]);
    expect(questGraph.nodesById.has("q1")).toBe(false);
    expect(questGraph.startNodeId).toBe("s1");
    expect(questGraph.orphanNodeIds.size).toBe(0);
    expect(questGraph.deadLinks).toEqual([]);

    const conversationEntries = {
      conversations: [
        {
          id: "conv1",
          entries: [
            { id: "e1", speaker: "Alice", text: "Hey!", next: "e2" },
            { id: "e2", speaker: "Bob", text: "Hello!", next: "end" },
          ],
        },
      ],
    };
    const convGraph = buildDialogueNodeGraph(conversationEntries);
    expect([...convGraph.nodesById.keys()]).toEqual(["e1", "e2"]);
    expect(convGraph.nodesById.has("conv1")).toBe(false);
    expect(convGraph.deadLinks).toEqual([]);

    const arbitraryCustom = {
      storylines: [
        {
          id: "arc_1",
          utterances: [
            { id: "u1", speaker: "A", text: "First", next: "u2" },
            { id: "u2", speaker: "B", text: "Second", next: "end" },
          ],
        },
      ],
    };
    const customGraph = buildDialogueNodeGraph(arbitraryCustom);
    expect([...customGraph.nodesById.keys()]).toEqual(["u1", "u2"]);
    expect(customGraph.nodesById.has("arc_1")).toBe(false);

    // 3. Chapter wrappers carrying `next` and/or `text` alongside `dialogue[]`
    const metadataChapters = {
      chapters: [
        {
          id: "ch1",
          next: "ch2",
          text: "Chapter 1 summary",
          dialogue: [
            { id: "n1", speaker: "Hero", text: "Hello", next: "n2" },
            { id: "n2", speaker: "NPC", text: "Hi", next: "n3" },
          ],
        },
        {
          id: "ch2",
          text: "Chapter 2 summary",
          dialogue: [{ id: "n3", speaker: "Hero", text: "Bye", next: "end" }],
        },
      ],
    };
    const metaGraph = buildDialogueNodeGraph(metadataChapters);
    expect([...metaGraph.nodesById.keys()]).toEqual(["n1", "n2", "n3"]);
    expect(metaGraph.nodesById.has("ch1")).toBe(false);
    expect(metaGraph.nodesById.has("ch2")).toBe(false);
    expect(metaGraph.startNodeId).toBe("n1");
    expect(metaGraph.orphanNodeIds.size).toBe(0);
    expect(metaGraph.deadLinks).toEqual([]);

    // 4. Mixed dict containing nested `scenes` wrapper alongside sibling leaf nodes
    const mixedDictWithScenes = {
      start_node: "n1",
      ch1: {
        scenes: [
          {
            id: "s1",
            dialogue: [{ id: "n1", speaker: "Hero", text: "Intro", next: "n2" }],
          },
        ],
      },
      n2: { speaker: "NPC", text: "Middle", next: "n3" },
      n3: { speaker: "NPC", text: "Outro", next: "end" },
    };
    const mixedGraph = buildDialogueNodeGraph(mixedDictWithScenes);
    expect([...mixedGraph.nodesById.keys()].sort()).toEqual(["n1", "n2", "n3"]);
    expect(mixedGraph.nodesById.has("ch1")).toBe(false);
    expect(mixedGraph.nodesById.has("s1")).toBe(false);
    expect(mixedGraph.startNodeId).toBe("n1");
    expect(mixedGraph.orphanNodeIds.size).toBe(0);
    expect(mixedGraph.deadLinks).toEqual([]);
  });

  it("recognizes camelCase entryNode in Pass 1 as the explicit dialogue start node", () => {
    const withEntryNode = {
      entryNode: "welcome",
      codex: { entry: "epilogue" },
      nodes: [
        { id: "epilogue", speaker: "Guide", text: "The end.", next: "end" },
        { id: "welcome", speaker: "Guide", text: "Welcome!", next: "epilogue" },
      ],
    };
    const graph = buildDialogueNodeGraph(withEntryNode);
    expect(graph.startNodeId).toBe("welcome");
    expect(graph.refsByFieldPath.get("$.entryNode")?.valid).toBe(true);
    expect(graph.orphanNodeIds.size).toBe(0);
    expect(graph.deadLinks).toEqual([]);

    const brokenEntryNode = {
      entryNode: "missing_start",
      nodes: [
        { id: "n1", text: "One", next: "n2" },
        { id: "n2", text: "Two", next: "end" },
      ],
    };
    const brokenGraph = buildDialogueNodeGraph(brokenEntryNode);
    expect(brokenGraph.deadLinks.some((d) => d.targetId === "missing_start")).toBe(true);
  });

  it("keeps jump-only nodes with commands/conditions and prose nodes with stages as leaf dialogue nodes", () => {
    // Jump-only command node: `next` + `commands: [{ id, code }]` must not be demoted to a structural container
    const jumpWithCommands = {
      nodes: [
        { id: "n1", speaker: "Hero", text: "Take this.", next: "n2" },
        { id: "n2", next: "n3", commands: [{ id: "cmd_1", code: "GIVE_SWORD" }] },
        { id: "n3", speaker: "NPC", text: "Thank you!", next: "end" },
      ],
    };
    const cmdGraph = buildDialogueNodeGraph(jumpWithCommands);
    expect([...cmdGraph.nodesById.keys()]).toEqual(["n1", "n2", "n3"]);
    expect(cmdGraph.nodesById.has("cmd_1")).toBe(false);
    expect(cmdGraph.startNodeId).toBe("n1");
    expect(cmdGraph.orphanNodeIds.size).toBe(0);
    expect(cmdGraph.deadLinks).toEqual([]);

    // Jump-only condition node: `next` + dict-shaped `conditions: { c1: { code }, c2: { code } }`
    const jumpWithConditions = {
      nodes: [
        { id: "n1", speaker: "Hero", text: "Check the gate.", next: "n2" },
        {
          id: "n2",
          next: "n3",
          conditions: {
            c1: { code: "HAS_KEY" },
            c2: { code: "LEVEL_5" },
          },
        },
        { id: "n3", speaker: "Gate", text: "The door opens.", next: "end" },
      ],
    };
    const condGraph = buildDialogueNodeGraph(jumpWithConditions);
    expect([...condGraph.nodesById.keys()]).toEqual(["n1", "n2", "n3"]);
    expect(condGraph.nodesById.has("c1")).toBe(false);
    expect(condGraph.nodesById.has("c2")).toBe(false);
    expect(condGraph.startNodeId).toBe("n1");
    expect(condGraph.orphanNodeIds.size).toBe(0);
    expect(condGraph.deadLinks).toEqual([]);

    // Prose-bearing leaf node carrying attachment arrays (`stages` / `parts` / `segments`)
    const proseWithStages = {
      nodes: [
        {
          id: "n1",
          speaker: "Mage",
          text: "Charging spell!",
          next: "n2",
          stages: [{ id: "st1", code: "CHARGE_VFX" }],
          parts: [{ id: "pt1", code: "GLOW_HAND" }],
        },
        { id: "n2", speaker: "Mage", text: "Release!", next: "end" },
      ],
    };
    const stageGraph = buildDialogueNodeGraph(proseWithStages);
    expect([...stageGraph.nodesById.keys()]).toEqual(["n1", "n2"]);
    expect(stageGraph.nodesById.has("st1")).toBe(false);
    expect(stageGraph.nodesById.has("pt1")).toBe(false);
    expect(stageGraph.startNodeId).toBe("n1");
    expect(stageGraph.orphanNodeIds.size).toBe(0);
    expect(stageGraph.deadLinks).toEqual([]);
  });

  it("ignores non-dialogue character/item catalogs and dict-mode metadata siblings", () => {
    // Repro A: sibling `characters[]` catalog alongside `dialogue[]`
    const withCharacters = {
      characters: [
        { id: "hero", name: "Arthur", portrait: "res://hero.png" },
        { id: "npc", name: "Merlin", portrait: "res://merlin.png" },
      ],
      dialogue: [
        { id: "n1", speaker: "hero", text: "Hello", next: "n2" },
        { id: "n2", speaker: "npc", text: "Greetings", next: "end" },
      ],
    };
    const charGraph = buildDialogueNodeGraph(withCharacters);
    expect([...charGraph.nodesById.keys()]).toEqual(["n1", "n2"]);
    expect(charGraph.startNodeId).toBe("n1");
    expect(charGraph.orphanNodeIds.size).toBe(0);
    expect(charGraph.deadLinks).toEqual([]);

    // Ordinary non-dialogue item catalog carrying `id`, `name`, `target`, `link`
    const itemCatalog = [
      { id: "item_1", name: "Sword", target: "enemy", link: "https://example.com/sword" },
      { id: "item_2", name: "Potion", target: "self", link: "https://example.com/potion" },
    ];
    const catalogGraph = buildDialogueNodeGraph(itemCatalog);
    expect(catalogGraph.nodesById.size).toBe(0);
    expect(catalogGraph.deadLinks).toEqual([]);

    // Repro B: dict-mode dialogue nodes alongside sibling `meta` object with `link`
    const dictWithMeta = {
      meta: { author: "Alice", version: 1, link: "https://example.com/script" },
      n1: { speaker: "Hero", text: "Hello", next: "n2" },
      n2: { speaker: "NPC", text: "Goodbye", next: "end" },
    };
    const metaDictGraph = buildDialogueNodeGraph(dictWithMeta);
    expect([...metaDictGraph.nodesById.keys()]).toEqual(["n1", "n2"]);
    expect(metaDictGraph.nodesById.has("meta")).toBe(false);
    expect(metaDictGraph.startNodeId).toBe("n1");
    expect(metaDictGraph.orphanNodeIds.size).toBe(0);
    expect(metaDictGraph.deadLinks).toEqual([]);
  });
});
