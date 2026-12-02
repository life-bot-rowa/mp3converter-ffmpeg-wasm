// Minimal static file server for the smoke test.
// isolated=true adds the headers that make the page crossOriginIsolated
// (needed for SharedArrayBuffer, i.e. for the multi-thread core).

import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".map": "application/json",
};

/**
 * @param {{ mounts: Record<string,string>, isolated: boolean }} opts
 *   mounts: URL prefix ("/core/") -> directory on disk
 * @returns {Promise<{ url: string, close: () => Promise<void> }>}
 */
export function startServer({ mounts, isolated }) {
  const prefixes = Object.keys(mounts).sort((a, b) => b.length - a.length);
  const server = http.createServer((req, res) => {
    const headers = { "Cache-Control": "no-store" };
    if (isolated) {
      headers["Cross-Origin-Opener-Policy"] = "same-origin";
      headers["Cross-Origin-Embedder-Policy"] = "require-corp";
      headers["Cross-Origin-Resource-Policy"] = "same-origin";
    }
    const urlPath = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const prefix = prefixes.find((p) => urlPath.startsWith(p));
    if (!prefix) {
      res.writeHead(404, headers).end("not found");
      return;
    }
    const root = path.resolve(mounts[prefix]);
    const file = path.resolve(root, "." + urlPath.slice(prefix.length - 1));
    if (!file.startsWith(root + path.sep) && file !== root) {
      res.writeHead(403, headers).end("forbidden");
      return;
    }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, headers).end("not found");
        return;
      }
      headers["Content-Type"] = MIME[path.extname(file)] || "application/octet-stream";
      headers["Content-Length"] = st.size;
      res.writeHead(200, headers);
      fs.createReadStream(file).pipe(res);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections();
            server.close(() => r());
          }),
      });
    });
  });
}
