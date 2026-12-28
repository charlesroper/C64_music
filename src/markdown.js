// Markdown renderer seam for the in-app "The Story" overlay.
// Wraps the vendored zero-dependency `marked` ES module (GFM enabled) with
// deterministic heading slugs, safe link/image handling, GitHub-spec alert
// callouts, table scroll wrappers, and figure-caption pairing.

import { Lexer, Marked, Renderer } from "./vendor/marked/marked.esm.js";

const ALERT_HEADER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\r?\n|$)/i;
const ALERT_LABELS = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
};
const URL_SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ALLOWED_SCHEME = /^https?:/i;

const baseRenderer = new Renderer();

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sanitizeUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (URL_SCHEME.test(trimmed) && !ALLOWED_SCHEME.test(trimmed)) return null;
  return trimmed;
}

function slugifyHeading(text, seen) {
  const base =
    String(text || "")
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s+/g, "-")
      .replace(/^-+|-+$/g, "") || "section";
  const count = seen.get(base) || 0;
  if (count === 0) {
    seen.set(base, 1);
    return base;
  }
  let n = count;
  while (seen.has(`${base}-${n}`)) n += 1;
  seen.set(base, n + 1);
  seen.set(`${base}-${n}`, 1);
  return `${base}-${n}`;
}

function isStandaloneToken(paragraphToken, expectedType) {
  if (paragraphToken?.type !== "paragraph" || !paragraphToken.tokens) {
    return null;
  }
  const meaningful = paragraphToken.tokens.filter(
    (tok) => !(tok.type === "text" && !tok.text.trim()),
  );
  if (meaningful.length === 1 && meaningful[0].type === expectedType) {
    return meaningful[0];
  }
  return null;
}

function pairFigures(tokens) {
  if (!Array.isArray(tokens)) return tokens;
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const img = isStandaloneToken(tok, "image");
    if (img) {
      let nextIdx = i + 1;
      while (nextIdx < tokens.length && tokens[nextIdx].type === "space") {
        nextIdx += 1;
      }
      const em = nextIdx < tokens.length ? isStandaloneToken(tokens[nextIdx], "em") : null;
      if (em) {
        out.push({
          type: "figure",
          raw: `${tok.raw}\n${em.raw}`,
          image: img,
          captionTokens: em.tokens || [],
        });
        i = nextIdx;
      } else {
        out.push({
          type: "figure",
          raw: tok.raw,
          image: img,
          captionTokens: null,
        });
      }
      continue;
    }
    if (tok.tokens) {
      out.push({ ...tok, tokens: pairFigures(tok.tokens) });
    } else {
      out.push(tok);
    }
  }
  return out;
}

function createMarkedInstance(seenSlugs) {
  const renderer = {
    heading(token) {
      const innerHtml = this.parser.parseInline(token.tokens);
      const plainText = this.parser.parseInline(token.tokens, this.parser.textRenderer);
      const id = slugifyHeading(plainText, seenSlugs);
      return `<h${token.depth} id="${escapeHtml(id)}">${innerHtml}</h${token.depth}>\n`;
    },

    link(token) {
      const text = token.autolink ? escapeHtml(token.text) : this.parser.parseInline(token.tokens);
      const safeHref = sanitizeUrl(token.href);
      if (safeHref === null) return text;
      const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : "";
      const externalAttrs = ALLOWED_SCHEME.test(safeHref)
        ? ' target="_blank" rel="noopener noreferrer"'
        : "";
      return `<a href="${escapeHtml(safeHref)}"${titleAttr}${externalAttrs}>${text}</a>`;
    },

    image(token) {
      const safeSrc = sanitizeUrl(token.href);
      if (safeSrc === null) return escapeHtml(token.text || "");
      const titleAttr = token.title ? ` title="${escapeHtml(token.title)}"` : "";
      return `<img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(token.text || "")}"${titleAttr}>`;
    },

    table(token) {
      return `<div class="narrativeProse-tableWrap">\n${baseRenderer.table.call(this, token)}</div>\n`;
    },

    blockquote(token) {
      const children = token.tokens || [];
      if (children.length > 0 && children[0].type === "paragraph") {
        const match = ALERT_HEADER.exec(children[0].text || "");
        if (match) {
          const kind = match[1].toLowerCase();
          const label = ALERT_LABELS[kind];
          const rest = children[0].text.slice(match[0].length);
          const bodyTokens = [];
          if (rest.trim().length > 0) {
            bodyTokens.push({
              type: "paragraph",
              raw: rest,
              text: rest,
              tokens: Lexer.lexInline(rest),
            });
          }
          bodyTokens.push(...children.slice(1));
          const bodyHtml = this.parser.parse(bodyTokens);
          return `<div class="narrativeAlert narrativeAlert--${kind}" role="note">\n<p class="narrativeAlert-title">${label}</p>\n${bodyHtml}</div>\n`;
        }
      }
      return `<blockquote>\n${this.parser.parse(children)}</blockquote>\n`;
    },
  };

  const figureExtension = {
    name: "figure",
    level: "block",
    renderer(token) {
      const img = token.image;
      const safeSrc = sanitizeUrl(img.href);
      if (safeSrc === null) {
        return `<p>${escapeHtml(img.text || "")}</p>\n`;
      }
      const titleAttr = img.title ? ` title="${escapeHtml(img.title)}"` : "";
      const captionHtml = token.captionTokens
        ? `<figcaption class="narrativeFigure-caption">${this.parser.parseInline(token.captionTokens)}</figcaption>\n`
        : "";
      return `<figure class="narrativeFigure">\n<img class="narrativeFigure-image" src="${escapeHtml(safeSrc)}" alt="${escapeHtml(img.text || "")}"${titleAttr}>\n${captionHtml}</figure>\n`;
    },
  };

  return new Marked({
    gfm: true,
    breaks: false,
    renderer,
    extensions: [figureExtension],
    hooks: {
      processAllTokens: pairFigures,
    },
  });
}

const inlineMarked = createMarkedInstance(new Map());

export function formatMarkdownInline(str) {
  if (!str) return "";
  return inlineMarked.parseInline(String(str));
}

export function renderMarkdownToHtml(md) {
  if (!md) return "";
  const seenSlugs = new Map();
  const instance = createMarkedInstance(seenSlugs);
  return instance.parse(String(md));
}
