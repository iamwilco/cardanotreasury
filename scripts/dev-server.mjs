#!/usr/bin/env node
// Local static development server for treasury.cardanodefi.io (strictly bound to 127.0.0.1).
import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const accountApi = require("../api/account.js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 8000);
const HOST = "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${HOST}:${PORT}`);
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === "/api/account") {
      if (req.method !== "GET") {
        res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ ok: false, error: "Method not allowed." }));
      }
      try {
        const result = await accountApi.lookupAddress(url.searchParams.get("address"));
        res.writeHead(result.statusCode, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        });
        return res.end(JSON.stringify(result.body));
      } catch {
        res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
        return res.end(JSON.stringify({ ok: false, error: "Unable to query Koios right now." }));
      }
    }
    if (pathname.endsWith("/")) pathname += "index.html";
    const resolved = path.resolve(ROOT, "." + pathname);
    if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      return res.end("Forbidden");
    }
    let filePath = resolved;
    const st = await stat(filePath).catch(() => null);
    if (st?.isDirectory()) filePath = path.join(filePath, "index.html");
    const buf = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "content-type": MIME[ext] || "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(buf);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    res.end("Not found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`treasury.cardanodefi.io dev server running at http://${HOST}:${PORT}/`);
});
