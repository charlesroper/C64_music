import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");

export const MIME_TYPES = {
  ".asm": "text/plain",
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".md": "text/markdown",
  ".mjs": "text/javascript",
  ".txt": "text/plain",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** Create a static HTTP server confined to `root` for local browser checks. */
export function createStaticServer(root = ROOT, { noCache = false } = {}) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      const relativePath = url.pathname === "/" ? "/index.html" : url.pathname;
      const filePath = path.resolve(root, `.${decodeURIComponent(relativePath)}`);
      if (filePath !== root && !filePath.startsWith(root + path.sep)) {
        response.writeHead(403);
        response.end("forbidden");
        return;
      }
      const body = await readFile(filePath);
      const headers = {
        "Content-Type": MIME_TYPES[path.extname(filePath)] || "application/octet-stream",
      };
      if (noCache) {
        headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0";
      }
      response.writeHead(200, headers);
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end("not found");
    }
  });
}

/** Wait until Workbench View boot finishes and left/right panes have rendered DOM rows. */
export async function waitForWorkbenchReady(page) {
  await page.waitForFunction(
    () =>
      document.body.dataset.workbenchReady === "true" &&
      document.getElementById("play-label")?.textContent !== "LOADING..." &&
      document.getElementById("game-meta-card")?.textContent.trim().length > 0 &&
      document.querySelectorAll(".tunesPanel-item").length > 0 &&
      document.querySelectorAll(".sourceViewer-line").length > 0,
  );
}

/** Open a context page at an explicit viewport size (Playwright ignores viewport on context.newPage). */
export async function openWorkbenchPage(context, url, viewport) {
  const page = await context.newPage();
  await page.setViewportSize({ width: viewport.width, height: viewport.height });
  await page.goto(url);
  await waitForWorkbenchReady(page);
  return page;
}
