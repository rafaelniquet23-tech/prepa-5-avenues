// Copie la logique partagée, la configuration et les bibliothèques d'écran dans l'application
// (le .exe n'embarque que src/). Lancé automatiquement avant start, test et dist.
import { cpSync, rmSync, mkdirSync } from "node:fs";
const racine = new URL("../../", import.meta.url), src = new URL("../src/", import.meta.url);
for (const d of ["shared", "config"]) {
  rmSync(new URL(d, src), { recursive: true, force: true });
  cpSync(new URL(d, racine), new URL(d, src), { recursive: true });
}
mkdirSync(new URL("renderer/vendor/", src), { recursive: true });
cpSync(new URL("../node_modules/qrcode-generator/dist/qrcode.js", import.meta.url), new URL("renderer/vendor/qrcode.js", src));
console.log("shared/, config/ et vendor/ copiés dans tablette/src/");
