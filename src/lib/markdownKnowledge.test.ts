import { describe, expect, it } from "vitest";
import {
  interpolateReverseScrollLine,
  interpolateScrollAnchor,
  sanitizeImageSubdir,
} from "./markdownCore";
import type { FileNode } from "../types/workspace";
import {
  auditMarkdownDocumentHealth,
  extractMarkdownLinksAndImages,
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

  it("handles quote-aware HTML <img> extraction, escaped \\<img, defined ref labels, and export TOC safety in linear time", () => {
    // P0-1: quote-aware <img> with `>` in alt, escaped `\<img` (standalone & inline), and adversarial linear timing
    const imgDoc = [
      '<img alt="a > b" src="./real.png">',
      "",
      '\\<img src="./nope.png">',
      'See \\<img src="./nope2.png"> and [<img alt="x > y" src="./inner.png">](https://example.com)',
    ].join("\n");
    expect(
      extractMarkdownLinksAndImages(imgDoc)
        .filter((r) => r.kind === "image")
        .map((r) => r.target),
    ).toEqual(["./real.png", "./inner.png"]);
    expect(extractMarkdownLinksAndImages('\\<img src="./nope.png">')).toEqual([]);

    const t0 = performance.now();
    expect(extractMarkdownLinksAndImages('<img src="a" '.repeat(3000))).toEqual([]);
    const htmlPerf = buildStandaloneHtmlDocument(
      "Perf",
      `<h1>${'<img alt="a" '.repeat(3000)}</h1><h2>End</h2>`,
    );
    expect(htmlPerf).toContain("End");
    expect(performance.now() - t0).toBeLessThan(100);

    // P2-19: defined reference link labels protect inner [[WikiLinks]]
    const refWikiDoc = [
      "[ [[W]] ][id]",
      "[ [[W]] ][undef]",
      "",
      "[id]: https://example.com",
    ].join("\n");
    const pre = preprocessWikiLinks(refWikiDoc);
    expect(pre).toContain("[ [[W]] ][id]");
    expect(pre).toContain("[ [W](folio-wikilink://W) ][undef]");

    // P2-21: exportDoc handles `>` inside <img> attributes and ignores Mermaid <foreignObject> headings
    const exported = buildStandaloneHtmlDocument(
      "Doc",
      '<h1><img src="x.png" alt="Logo" title="a > b"> Title</h1>' +
        '<div class="md-mermaid-canvas"><svg><foreignObject><h2>Mermaid Node</h2></foreignObject></svg></div>' +
        "<h2>Section</h2>",
    );
    const tocSlice = exported.match(/<aside class="folio-toc"[\s\S]*?<\/aside>/)?.[0] ?? "";
    expect(tocSlice).toContain(">Logo Title</a>");
    expect(tocSlice).not.toContain("b&quot;&gt;");
    expect(tocSlice).not.toContain('b">');
    expect(tocSlice).not.toContain("Mermaid Node");
    expect(exported).toContain("<h2>Mermaid Node</h2>");
  });

  it("handles Round-16 multiline HTML <img>, escaped \\$$...$, empty angle links, TOC backslash escape, and linear unclosed headings", () => {
    // Multiline <img> in <figure> (ignoring commented/scripted <img>) and standalone
    const md = [
      "<figure>",
      "<!--",
      '<img src="./hidden.png">',
      "-->",
      "<img",
      '  src="./fig.png"',
      '  alt="fig">',
      "</figure>",
      "",
      "<img",
      '  src="./alone.png"',
      '  alt="alone">',
      "",
      "[a](<>) [ref] [lbl <!-- ![no](./no.png) -->](./yes.md)",
      "",
      "[ref]: ./doc\\)1.md",
    ].join("\n");
    expect(extractMarkdownLinksAndImages(md).map((r) => [r.kind, r.target, r.line])).toEqual([
      ["image", "./fig.png", 5],
      ["image", "./alone.png", 10],
      ["link", "./doc)1.md", 14],
      ["link", "./yes.md", 14],
    ]);

    // Escaped \$$...$ & spaced single-dollar inline math
    expect(preprocessWikiLinks("Text \\$$[[Note]]$ and $$y$$")).toBe(
      "Text \\$$[[Note]]$ and $$y$$",
    );
    expect(preprocessWikiLinks("See $ a [[Note]] b $ end")).toBe("See $ a [[Note]] b $ end");

    // TOC escaping backslash before brackets
    expect(insertOrUpdateMarkdownToc("## Path `C:\\`").text).toContain("- [Path C:\\\\](#path-c)");

    // Linear unclosed <h1> timing in exportDoc
    const t0 = performance.now();
    const out = buildStandaloneHtmlDocument("H1", `${"<h1>".repeat(10000)}<h2>A</h2><h2>B</h2>`);
    expect(performance.now() - t0).toBeLessThan(400);
    expect(out).toContain('href="#a"');
  });

  it("handles Round-17 linear multiline <img>, multiline tags/math, heading entities, nested links, and multiline ref-def titles", () => {
    const t0 = performance.now();
    const manyImgs = '<img\n  src="a.png">\n'.repeat(4000);
    expect(extractMarkdownLinksAndImages(manyImgs)).toHaveLength(4000);
    expect(performance.now() - t0).toBeLessThan(400);

    expect(
      extractMarkdownLinksAndImages('<img bad\n<img\n  src="./real.png"\n  alt="ok">').map(
        (r) => r.target,
      ),
    ).toEqual(["./real.png"]);
    expect(
      extractMarkdownLinksAndImages(
        '> <img\n>   src="./first.png"> <img\n>   src="./second.png">',
      ).map((r) => r.target),
    ).toEqual(["./first.png", "./second.png"]);
    expect(
      extractMarkdownLinksAndImages('- > <img\n  >   src="./lbq.png"\n  >   alt="ok">').map(
        (r) => r.target,
      ),
    ).toEqual(["./lbq.png"]);

    expect(preprocessWikiLinks('<img\n  src="./中文v2.png"\n  alt="see [[NotWiki]]">')).toBe(
      '<img\n  src="./中文v2.png"\n  alt="see [[NotWiki]]">',
    );
    expect(
      extractMarkdownLinksAndImages("$a `b$ [real](./r.md) [[RealWiki]] c`").map((r) => r.target),
    ).toEqual(["./r.md", "RealWiki"]);
    expect(
      extractMarkdownLinksAndImages("$a +\n[notlink](./a.md) [[NotWiki]] +\nb$").map(
        (r) => r.target,
      ),
    ).toEqual([]);

    expect(insertOrUpdateMarkdownToc("## A &amp; B &lt;C&gt; &#35;1").text).toContain(
      "- [A & B \\<C> #1](#a-b-c-1)",
    );
    expect(
      extractMarkdownLinksAndImages("[a [b](./inner.md) c](./outer.md)").map((r) => r.target),
    ).toEqual(["./inner.md"]);
    expect(
      extractMarkdownLinksAndImages('[a]: ./a.md\n  "title\n  [fake](./f.md)"\n\n[a]').map(
        (r) => r.target,
      ),
    ).toEqual(["./a.md"]);
  });
});
