#!/usr/bin/env node
import { createStaticServer, ROOT } from "./browser_harness.mjs";

const port = Number(process.argv[2] || process.env.PORT || 8080);
const server = createStaticServer(ROOT, { noCache: true });

server.listen(port, "0.0.0.0", () => {
  console.log(`Serving Galway 2664 (no-cache) on http://localhost:${port}/`);
});
