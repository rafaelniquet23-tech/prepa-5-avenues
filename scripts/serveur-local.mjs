// Petit serveur local pour prévisualiser la PWA (pwa/dist) : node scripts/serveur-local.mjs [port]
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "pwa", "dist");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json" };
const port = Number(process.argv[2] || 5180);
http.createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.normalize(path.join(DIST, p));
  if (!f.startsWith(DIST)) { res.writeHead(403).end(); return; }
  try { const b = await readFile(f); res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }).end(b); }
  catch { res.writeHead(404).end("introuvable"); }
}).listen(port, "127.0.0.1", () => console.log("PWA sur http://localhost:" + port + "/?demo"));
