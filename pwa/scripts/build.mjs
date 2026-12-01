// Fabrique pwa/dist : application + logique partagée + configuration publique + liste des fichiers pour le hors ligne.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ICI = path.dirname(fileURLToPath(import.meta.url)), PWA = path.join(ICI, ".."), RACINE = path.join(PWA, "..");
const DIST = path.join(PWA, "dist");
rmSync(DIST, { recursive: true, force: true });
cpSync(path.join(PWA, "src"), DIST, { recursive: true });
mkdirSync(path.join(DIST, "shared"), { recursive: true }); mkdirSync(path.join(DIST, "config"), { recursive: true }); mkdirSync(path.join(DIST, "vendor"), { recursive: true });
for (const f of ["temps.js", "services.js", "logique.js", "etat.js"]) cpSync(path.join(RACINE, "shared", f), path.join(DIST, "shared", f));
cpSync(path.join(RACINE, "config", "produits.js"), path.join(DIST, "config", "produits.js"));
cpSync(path.join(PWA, "node_modules/@supabase/supabase-js/dist/umd/supabase.js"), path.join(DIST, "vendor", "supabase.js"));
cpSync(path.join(RACINE, "icones"), path.join(DIST, "icones"), { recursive: true });
const s = JSON.parse(readFileSync(path.join(RACINE, "config", "serveur.json"), "utf8"));
writeFileSync(path.join(DIST, "config.js"), "window.PREPA_CONFIG = " + JSON.stringify({ supabaseUrl: s.supabaseUrl, clePublique: s.clePublique, vapidPublique: s.vapidPublique }) + ";\n");
// en-têtes Cloudflare Pages : sécurité et service worker toujours à jour
writeFileSync(path.join(DIST, "_headers"), "/*\n  X-Robots-Tag: noindex, nofollow\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  Permissions-Policy: camera=(), microphone=(), geolocation=()\n/sw.js\n  Cache-Control: no-cache\n");
const liste = []; const h = createHash("sha256");
(function parcourir(d) { for (const f of readdirSync(d)) { const p = path.join(d, f); if (statSync(p).isDirectory()) parcourir(p); else if (!["sw.js", "_headers"].includes(f)) { liste.push("./" + path.relative(DIST, p).split(path.sep).join("/")); h.update(readFileSync(p)); } } })(DIST);
liste.push("./");
const sw = readFileSync(path.join(DIST, "sw.js"), "utf8").replace("__VERSION__", h.digest("hex").slice(0, 12)).replace("__FICHIERS__", JSON.stringify(liste.sort()));
writeFileSync(path.join(DIST, "sw.js"), sw);
console.log("pwa/dist prêt (" + liste.length + " fichiers)");
