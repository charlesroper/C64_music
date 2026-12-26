/** Extract @font-face declarations with their family, local source, format and swap flag. */
export function parseFontFaces(cssText) {
  return Array.from(cssText.matchAll(/@font-face\s*\{([\s\S]*?)\}/g), (match) => {
    const body = match[1];
    const family = body.match(/font-family:\s*"([^"]+)"/)?.[1] ?? null;
    const src = body.match(/url\((["']?)([^"')]+)\1\)(?:\s*format\((["']?)([^"')]+)\3\))?/);
    return {
      family,
      src: src?.[2] ?? null,
      format: src?.[4] ?? null,
      fontDisplaySwap: /font-display:\s*swap\b/.test(body),
    };
  });
}
