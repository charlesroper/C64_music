import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { formatMarkdownInline, renderMarkdownToHtml } from "../src/markdown.js";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "latin1").replace(/\r/g, "");

test("markdown renderer handles links, nested and numbered lists, and code spans", () => {
  assert.equal(
    formatMarkdownInline("[x](https://example.com/a?b=1&c=2)"),
    '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">x</a>',
  );
  assert.equal(formatMarkdownInline("[x](javascript:alert(1))"), "x");
  assert.equal(
    formatMarkdownInline('`2*"B"` and *it*'),
    "<code>2*&quot;B&quot;</code> and <em>it</em>",
  );
  assert.equal(formatMarkdownInline("[jump](#section-one)"), '<a href="#section-one">jump</a>');
  assert.equal(formatMarkdownInline("[rel](docs/x.md)"), '<a href="docs/x.md">rel</a>');
  assert.equal(formatMarkdownInline("[bad](data:text/html,<script>)"), "bad");

  const html = renderMarkdownToHtml("* a\n  * b\n  * c\n* d\n\n1. one\n2. two\n\ntext");
  assert.match(
    html,
    /<ul>[\s\S]*<li>a[\s\S]*<ul>[\s\S]*<li>b<\/li>[\s\S]*<li>c<\/li>[\s\S]*<\/ul>[\s\S]*<\/li>[\s\S]*<li>d<\/li>[\s\S]*<\/ul>/,
  );
  assert.match(html, /<ol>[\s\S]*<li>one<\/li>[\s\S]*<li>two<\/li>[\s\S]*<\/ol>/);
  assert.match(html, /<p>text<\/p>/);

  const mixed = renderMarkdownToHtml("- one\n1. two");
  assert.match(
    mixed,
    /<ul>[\s\S]*<li>one<\/li>[\s\S]*<\/ul>[\s\S]*<ol>[\s\S]*<li>two<\/li>[\s\S]*<\/ol>/,
  );

  const sameType = renderMarkdownToHtml("- one\n- two");
  assert.match(sameType, /<ul>[\s\S]*<li>one<\/li>[\s\S]*<li>two<\/li>[\s\S]*<\/ul>/);
});

test("markdown renderer supports GFM tables, task lists, strikethrough, autolinks, and details", () => {
  const md = [
    "| Game | Year |",
    "| --- | --- |",
    "| Wizball | 1987 |",
    "",
    "- [x] Done",
    "- [ ] Pending",
    "",
    "~~old~~ https://example.com/guide",
    "",
    "<details>",
    "<summary>Read more</summary>",
    "",
    "Inside **details**.",
    "",
    "</details>",
  ].join("\n");
  const html = renderMarkdownToHtml(md);

  assert.match(
    html,
    /<div class="narrativeProse-tableWrap">\s*<table>[\s\S]*<th>Game<\/th>[\s\S]*<td>Wizball<\/td>[\s\S]*<\/table>\s*<\/div>/,
  );
  assert.match(html, /<input[^>]*checked[^>]*type="checkbox"/);
  assert.match(html, /<del>old<\/del>/);
  assert.match(
    html,
    /<a href="https:\/\/example\.com\/guide" target="_blank" rel="noopener noreferrer">https:\/\/example\.com\/guide<\/a>/,
  );
  assert.match(
    html,
    /<details>[\s\S]*<summary>Read more<\/summary>[\s\S]*<strong>details<\/strong>[\s\S]*<\/details>/,
  );
});

test("markdown renderer emits deterministic GitHub-style heading slug IDs", () => {
  const md = [
    "# Galway 2664: History & Code",
    "## Going deeper?",
    "## Going deeper?",
    "### `DREFRESH` at 200Hz",
  ].join("\n");
  const html = renderMarkdownToHtml(md);

  assert.match(html, /<h1 id="galway-2664-history-code">Galway 2664: History &amp; Code<\/h1>/);
  assert.match(html, /<h2 id="going-deeper">Going deeper\?<\/h2>/);
  assert.match(html, /<h2 id="going-deeper-1">Going deeper\?<\/h2>/);
  assert.match(html, /<h3 id="drefresh-at-200hz"><code>DREFRESH<\/code> at 200Hz<\/h3>/);
});

test("markdown renderer handles all five GitHub-spec alert callouts", () => {
  const types = [
    ["NOTE", "note", "Note"],
    ["TIP", "tip", "Tip"],
    ["IMPORTANT", "important", "Important"],
    ["WARNING", "warning", "Warning"],
    ["CAUTION", "caution", "Caution"],
  ];
  for (const [token, variant, label] of types) {
    const html = renderMarkdownToHtml(`> [!${token}]\n> Body with **bold** text.`);
    assert.match(
      html,
      new RegExp(
        `<div class="narrativeAlert narrativeAlert--${variant}" role="note">[\\s\\S]*<p class="narrativeAlert-title">${label}<\\/p>[\\s\\S]*<p>Body with <strong>bold<\\/strong> text\\.<\\/p>[\\s\\S]*<\\/div>`,
      ),
      `alert ${token} did not render as expected: ${html}`,
    );
  }
});

test("markdown renderer wraps standalone images and pairs italic caption paragraphs", () => {
  const captioned = renderMarkdownToHtml(
    "![Wizball live monitor](assets/screenshots/monitor.png)\n\n*The `$0400` monitor during playback.*",
  );
  assert.match(
    captioned,
    /<figure class="narrativeFigure">\s*<img class="narrativeFigure-image" src="assets\/screenshots\/monitor\.png" alt="Wizball live monitor">\s*<figcaption class="narrativeFigure-caption">The <code>\$0400<\/code> monitor during playback\.<\/figcaption>\s*<\/figure>/,
  );

  const uncaptioned = renderMarkdownToHtml("![Plain](assets/plain.png)");
  assert.match(
    uncaptioned,
    /<figure class="narrativeFigure">\s*<img class="narrativeFigure-image" src="assets\/plain\.png" alt="Plain">\s*<\/figure>/,
  );

  const unsafeImg = renderMarkdownToHtml("![Unsafe](javascript:alert(1))");
  assert.ok(!unsafeImg.includes("<img"), `unsafe image URL must be blocked: ${unsafeImg}`);
  assert.ok(
    !unsafeImg.includes("javascript:"),
    `unsafe image scheme must not appear: ${unsafeImg}`,
  );
});

test("NARRATIVE.md renders cleanly for the overlay", () => {
  const md = read("NARRATIVE.md");
  const html = renderMarkdownToHtml(md);
  assert.ok(!md.includes("\u2014"), "no em-dashes");
  assert.ok(!/\]\(/.test(html), "no raw markdown links left in HTML");
  assert.match(html, /href="https:\/\/github\.com\/MartinGalway\/C64_music"/);
  assert.match(html, /href="https:\/\/github\.com\/charlesroper\/C64_music"/);
  assert.ok(!/<p>\s*[*-] /.test(html), "no unparsed bullet paragraphs");
  assert.ok(!/\bC13\b|NARRATIFE/.test(md));

  const lines = md.split("\n");
  let inCode = false;
  const isBlockStart = (line) => /^(#{1,6}\s|```|>|---|\||\s*<|!\[|\s*([*-]|\d+\.)\s|$)/.test(line);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    assert.ok(!/^#{4,}\s/.test(line), `disallowed H4+ heading on line ${i + 1}: ${line}`);
    if (i > 0 && !lines[i - 1].startsWith("```")) {
      assert.ok(
        isBlockStart(lines[i - 1]) || isBlockStart(line),
        `wrapped multi-line paragraph at line ${i + 1}: ${line}`,
      );
    }
    const stripped = line
      .replace(/`[^`]+`/g, "")
      .replace(/\*\*[^*]+\*\*/g, "")
      .replace(/\*[^*]+\*/g, "")
      .replace(/^\s*\*\s+/, "");
    assert.ok(!/\*/.test(stripped), `unescaped '*' outside code span on line ${i + 1}: ${line}`);
  }

  assert.equal(renderMarkdownToHtml("#### Too deep").trim(), '<h4 id="too-deep">Too deep</h4>');
  assert.equal(
    renderMarkdownToHtml("[rel](docs/x.md)").trim(),
    '<p><a href="docs/x.md">rel</a></p>',
  );
});

test("NARRATIVE.md local images exist with non-empty alt text and internal anchors resolve", () => {
  const md = read("NARRATIVE.md");
  const html = renderMarkdownToHtml(md);

  const imgTags = Array.from(html.matchAll(/<img\b([^>]*)>/g));
  assert.ok(
    imgTags.length >= 5,
    `expected at least 5 embedded screenshots, found ${imgTags.length}`,
  );
  for (const [, attrs] of imgTags) {
    const srcMatch = attrs.match(/\bsrc="([^"]+)"/);
    const altMatch = attrs.match(/\balt="([^"]*)"/);
    assert.ok(srcMatch, `image tag missing src attribute: <img${attrs}>`);
    assert.ok(
      altMatch && altMatch[1].trim().length > 0,
      `image missing non-empty alt text: ${srcMatch[1]}`,
    );
    const src = srcMatch[1];
    if (!/^https?:/i.test(src)) {
      const assetPath = path.join(ROOT, decodeURIComponent(src));
      assert.ok(fs.existsSync(assetPath), `local image asset does not exist: ${src}`);
    }
  }

  const figures = Array.from(
    html.matchAll(/<figure class="narrativeFigure">([\s\S]*?)<\/figure>/g),
  );
  assert.equal(
    figures.length,
    imgTags.length,
    "every standalone image should render inside a figure",
  );
  for (const [, inner] of figures) {
    const altMatch = inner.match(/\balt="([^"]*)"/);
    const capMatch = inner.match(
      /<figcaption class="narrativeFigure-caption">([\s\S]*?)<\/figcaption>/,
    );
    assert.ok(
      capMatch && capMatch[1].trim().length > 0,
      "every figure needs a visible italic caption",
    );
    const capText = capMatch[1].replace(/<[^>]+>/g, "").trim();
    assert.notEqual(
      altMatch[1].trim(),
      capText,
      `alt text must be distinct from visible caption: ${capText}`,
    );
  }

  const headingIds = new Set(Array.from(html.matchAll(/<h[1-6]\s+id="([^"]+)"/g), (m) => m[1]));
  const anchorLinks = Array.from(html.matchAll(/<a\s+href="#([^"]+)"/g), (m) => m[1]);
  assert.ok(anchorLinks.length >= 1, "expected at least one internal #anchor link in NARRATIVE.md");
  for (const target of anchorLinks) {
    assert.ok(
      headingIds.has(target),
      `internal anchor #${target} does not match any rendered heading ID`,
    );
  }
});

test("every quotation in NARRATIVE.md appears verbatim in Galway's sources", () => {
  const md = read("NARRATIVE.md");
  const sources = ["ocean_assembler_directives.txt", "wizball.asm", "gameover.asm"]
    .map(read)
    .join("\n")
    .replace(/\s+/g, " ")
    .replace(/"/g, "'");
  const quotes = md
    .split("\n")
    .filter((l) => l.startsWith('> "'))
    .map((l) => l.slice(3, l.lastIndexOf('"')).replace(/\s+/g, " ").replace(/"/g, "'"));
  assert.ok(quotes.length >= 6);
  for (const q of quotes) {
    assert.ok(sources.includes(q), `quotation not found in sources: ${q}`);
  }
});

test("narrative facts match the source files", () => {
  const wiz = read("wizball.asm").split("\n");
  assert.match(wiz[607], /^DREFRESH\s+LDA #32/);
  assert.match(wiz[417], /^DREFCOLOUR\s+EQU 15/);
  assert.match(wiz[3772], /^refsp\s+EQU \$100/);
  assert.match(read("gameover.asm"), /refsp\s+EQU \$0040/);
  assert.match(read("arkanoid.asm"), /refsp\s+EQU \$080;.*100Hz P\.A\.L\./);
  const ram = read("rambload.asm").split("\n");
  assert.match(ram[1231], /^STARTMC/);
  assert.match(read("arkadrum.asm").split("\n")[137], /^HIHAT/);

  const gameover = read("gameover.asm").split("\n");
  assert.match(gameover[372], /^DREFRESH\s+LDA #32/);
  const arkanoid = read("arkanoid.asm").split("\n");
  assert.match(arkanoid[542], /^DREFRESH\s+LDA #57/);

  const html = read("index.html");
  const slider = html.match(/id="slider-digi-boost"[\s\S]*?max="([0-9.]+)"/);
  assert.ok(slider, "digi boost slider must declare a max value");
  const narrative = read("NARRATIVE.md");
  assert.ok(
    narrative.includes(`${slider[1]}x`),
    `NARRATIVE.md must cite the slider max of ${slider[1]}x`,
  );
});
