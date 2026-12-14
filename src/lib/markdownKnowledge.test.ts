import { describe, expect, it } from "vitest";
import {
  interpolateReverseScrollLine,
  interpolateScrollAnchor,
  sanitizeImageSubdir,
} from "./markdownCore";
import type { FileNode } from "../types/workspace";
import {
  auditMarkdownDocumentHealth,
  findWorkspaceBacklinks,
  insertOrUpdateMarkdownToc,
  parseWikiLinkHref,
  preprocessWikiLinks,
  resolveWikiLinkTarget,
} from "./markdownKnowledge";
import { applyRichTextPresetHtml, buildStandaloneHtmlDocument } from "./exportDoc";

describe("Markdown knowledge-base tools (WikiLinks, Backlinks, TOC, Health Audit & Export)", () => {
  const tree: FileNode[] = [
    {
      name: "docs",
      path: "D:\\ws\\docs",
      is_dir: true,
      children: [
        { name: "design.md", path: "D:\\ws\\docs\\design.md", is_dir: false, extension: "md" },
        { name: "combat.md", path: "D:\\ws\\docs\\combat.md", is_dir: false, extension: "md" },
      ],
    },
  ];

  it("preprocesses [[WikiLinks]] outside code blocks and resolves targets & headings", () => {
    const md = "See [[combat#Boss AI|战斗系统]] and `[[ignored]]`.\n```\n[[also-ignored]]\n```";
    const out = preprocessWikiLinks(md);
    expect(out).toContain("[战斗系统](folio-wikilink://combat%23Boss%20AI)");
    expect(out).toContain("`[[ignored]]`");
    expect(out).toContain("[[also-ignored]]");

    const parsed = parseWikiLinkHref("folio-wikilink://combat%23Boss%20AI");
    expect(parsed).toEqual({ target: "combat", heading: "Boss AI" });

    const target = resolveWikiLinkTarget("combat", tree, "D:\\ws\\docs\\design.md");
    expect(target?.path).toBe("D:\\ws\\docs\\combat.md");
  });

  it("inserts and updates [[TOC]] blocks cleanly", () => {
    const md = "# Guide\n\n## Intro\nHello\n\n### Details\nMore\n";
    const first = insertOrUpdateMarkdownToc(md);
    expect(first.headingCount).toBe(2);
    expect(first.text).toContain("<!-- FOLIO-TOC-START -->");
    expect(first.text).toContain("- [Intro](#intro)");
    expect(first.text).toContain("  - [Details](#details)");

    // Updating refreshes in-place without duplicating markers
    const edited = `${first.text}\n## Summary\nEnd`;
    const second = insertOrUpdateMarkdownToc(edited);
    expect(second.headingCount).toBe(3);
    expect(second.text.match(/FOLIO-TOC-START/g)).toHaveLength(1);
    expect(second.text).toContain("- [Summary](#summary)");
  });

  it("audits broken links, missing images, orphan ./assets/ images, and workspace Backlinks", () => {
    const designMd = [
      "# Design",
      "Link ok: [Combat](./combat.md)",
      "Link bad: [Missing](./ghost.md)",
      "Wiki bad: [[no-such-note]]",
      "Img ok: ![Hero](./assets/hero.png)",
      "Img bad: ![Missing](./assets/deleted.png)",
    ].join("\n");

    const combatMd = "# Combat\nReferenced from [[design]] with ![Shared](./assets/shared.png)\n";

    const report = auditMarkdownDocumentHealth({
      doc: designMd,
      docPath: "D:\\ws\\docs\\design.md",
      workspaceRoot: "D:\\ws",
      workspaceTree: tree,
      assetsFiles: [
        "D:\\ws\\docs\\assets\\hero.png",
        "D:\\ws\\docs\\assets\\shared.png",
        "D:\\ws\\docs\\assets\\orphan.png",
      ],
      siblingDocs: [{ path: "D:\\ws\\docs\\combat.md", content: combatMd }],
    });

    expect(report.brokenLinks).toHaveLength(2);
    expect(report.missingImages).toHaveLength(1);
    expect(report.missingImages[0].target).toBe("./assets/deleted.png");
    // shared.png is used by combat.md so only orphan.png is flagged!
    expect(report.orphanAssets).toEqual(["D:\\ws\\docs\\assets\\orphan.png"]);

    const backlinks = findWorkspaceBacklinks("D:\\ws\\docs\\design.md", "D:\\ws", [
      { path: "D:\\ws\\docs\\design.md", name: "design.md", content: designMd },
      { path: "D:\\ws\\docs\\combat.md", name: "combat.md", content: combatMd },
    ]);
    expect(backlinks).toHaveLength(1);
    expect(backlinks[0].sourceName).toBe("combat.md");
  });

  it("injects interactive TOC into standalone HTML and applies Rich-Text style presets", () => {
    const html = buildStandaloneHtmlDocument(
      "Spec",
      "<h1>Title</h1><h2>Overview</h2><h3>Details</h3>",
      "light",
      "zh-CN",
    );
    expect(html).toContain('class="folio-toc"');
    expect(html).toContain('href="#overview"');
    expect(html).toContain("break-after: avoid");

    const wechat = applyRichTextPresetHtml("<h2>Section</h2><blockquote>Quote</blockquote>", "wechat");
    expect(wechat).toMatch(/#07c160|rgb\(7,\s*193,\s*96\)/);
    const feishu = applyRichTextPresetHtml("<h2>Section</h2>", "feishu");
    expect(feishu).toMatch(/#3370ff|rgb\(51,\s*112,\s*255\)/);
  });

  it("interpolates block-level scroll anchors accurately and sanitizes custom image subdirs", () => {
    const anchors = [
      { line: 1, top: 0 },
      { line: 10, top: 600 }, // e.g., tall Mermaid diagram between lines 1 and 10
      { line: 20, top: 800 },
    ];
    expect(interpolateScrollAnchor(anchors, 15, 20, 800)).toBe(700);
    expect(interpolateReverseScrollLine(anchors, 700, 20, 800)).toBe(15);

    expect(sanitizeImageSubdir("./images/shots")).toBe("images/shots");
    expect(sanitizeImageSubdir("../../etc/passwd")).toBe("etc/passwd");
    expect(sanitizeImageSubdir("   ")).toBe("assets");
  });

  it("protects WikiLinks in raw HTML attributes, autolinks, even-backslash math, and inline HTML comments", () => {
    const md = [
      '<a title="[[AttrSkip]]">[[LinkOk]]</a>',
      "<https://example.com/[[UrlSkip]]>",
      "\\\\$[[MathSkip]]$",
      "> Hello <!--",
      "> [[QuoteCommentSkip]]",
      "> --> [[AfterComment]]",
    ].join("\n");
    const out = preprocessWikiLinks(md);
    expect(out).toContain('<a title="[[AttrSkip]]">[LinkOk](folio-wikilink://LinkOk)</a>');
    expect(out).toContain("<https://example.com/[[UrlSkip]]>");
    expect(out).toContain("\\\\$[[MathSkip]]$");
    expect(out).toContain("> [[QuoteCommentSkip]]");
    expect(out).toContain("> --> [AfterComment](folio-wikilink://AfterComment)");

    const tocDoc = "# Title\n\nIntro <!--\n[[TOC]]\n-->\n\n## Real Section";
    const tocRes = insertOrUpdateMarkdownToc(tocDoc);
    expect(tocRes.text).toContain("Intro <!--\n[[TOC]]\n-->");
    expect(tocRes.text).toContain("- [Real Section](#real-section)");
  });
});
