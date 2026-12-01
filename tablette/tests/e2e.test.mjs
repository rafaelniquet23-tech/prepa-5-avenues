// Essai de bout en bout de la vraie application Electron (hors ligne, serveur non configuré).
// Captures d'écran dans PREPA_CAPTURES (sinon dossier temporaire).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { _electron as electron } from "playwright-core";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ICI = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(ICI, "..");
const donnees = fs.mkdtempSync(path.join(os.tmpdir(), "prepa-e2e-"));
const captures = process.env.PREPA_CAPTURES || fs.mkdtempSync(path.join(os.tmpdir(), "prepa-cap-"));
fs.mkdirSync(captures, { recursive: true });

const ouvertes = new Set();
function tuer(a) {
  try { const pid = a.process().pid; if (process.platform === "win32") execSync(`taskkill /pid ${pid} /T /F`, { stdio: "ignore" }); else a.process().kill("SIGKILL"); } catch { /* déjà arrêtée */ }
}
process.on("exit", () => { for (const a of ouvertes) tuer(a); });
const lancer = async () => { const a = await electron.launch({ executablePath: require("electron"), args: [APP], env: { ...process.env, PREPA_TEST: "1", PREPA_SANS_SERVEUR: "1", PREPA_DONNEES: donnees } }); ouvertes.add(a); a.on("close", () => ouvertes.delete(a)); return a; };
const photo = (page, nom) => page.screenshot({ path: path.join(captures, nom + ".png") });

import { after } from "node:test";
after(() => {
  for (const a of ouvertes) tuer(a);
  setTimeout(() => process.exit(0), 3000).unref(); // ne jamais laisser le fichier de test bloqué
});

test("tablette hors ligne : saisie, pavé, liste, Demain, coupure brutale, redémarrage", async () => {
  let app = await lancer();
  let page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector(".row[data-pid]");
  assert.match(await page.textContent(".compteur"), /^0 \/ 37 produits comptés/);
  await photo(page, "1-stock");

  // Service précédent = lundi midi (borne de navigation de la référence), si on est mardi ou plus tard on recule
  const nomService = async () => page.textContent("#svcName");
  for (let i = 0; i < 3 && !/^Lundi .* midi$/.test(await nomService()); i++) { if (await page.isDisabled("#prev")) break; await page.click("#prev"); }
  const lundi = /^Lundi .* midi$/.test(await nomService());

  // Pavé numérique : carottes = 20
  await page.click('.row[data-pid="carottes"] .valeur');
  await page.waitForSelector("#pave:not([hidden])");
  await photo(page, "2-pave");
  for (const c of ["2", "0"]) await page.click(`#pave .touches button:text-is("${c}")`);
  await page.click('#pave button:text-is("Valider")');
  await page.waitForSelector('.row[data-pid="carottes"] .valeur:text-is("20")');
  // boutons + et − : béchamel
  await page.click('.row[data-pid="bechamel"] .step button:first-child'); // − sur « non compté » → 0
  await page.click('.row[data-pid="bechamel"] .step button:last-child'); // + 50
  assert.equal(await page.textContent('.row[data-pid="bechamel"] .valeur'), "50");

  await page.click('nav button[data-tab="prep"]');
  await page.waitForSelector(".coche");
  const texte = await page.textContent("main");
  if (lundi) assert.match(texte, /Carottes aïoli.*4 portions/s, "critère 1");
  assert.match(texte, /35 produit\(s\) non compté\(s\)/);
  await page.click('label.row:has-text("Béchamel")');
  await page.waitForSelector('label.row.done:has-text("Béchamel") .heure');
  assert.match(await page.textContent('label.row.done:has-text("Béchamel") .heure'), /^Fait à \d\d:\d\d$/);
  // modifier le stock décoche
  await page.click('nav button[data-tab="stock"]');
  await page.click('.row[data-pid="bechamel"] .step button:last-child');
  await page.click('nav button[data-tab="prep"]');
  assert.equal(await page.locator('label.row.done:has-text("Béchamel")').count(), 0);
  // note
  await page.fill("textarea >> nth=2", "Aïoli du vendredi");
  await page.click("h2 >> nth=0");
  await page.waitForTimeout(300);
  await photo(page, "3-a-preparer");

  // Demain : produit avec quantité + ligne libre, retrait avec confirmation
  await page.click('nav button[data-tab="demain"]');
  await page.selectOption("select", "pesto");
  await page.click(".champ-qte");
  await page.click('#pave .touches button:text-is("2")');
  await page.click('#pave button:text-is("Valider")');
  await page.click('button:text-is("Ajouter ce produit")');
  await page.fill('input[type="text"]', "Couper les oignons");
  await page.click('button:text-is("Ajouter cette ligne")');
  await page.fill('input[type="text"]', "À retirer");
  await page.click('button:text-is("Ajouter cette ligne")');
  await page.waitForSelector('.row:has-text("À retirer")');
  await page.click('.row:has-text("À retirer") button:text-is("Retirer")');
  assert.equal(await page.locator('.row:has-text("À retirer")').count(), 1, "un seul appui ne retire pas");
  await page.click('.row:has-text("À retirer") button:text-is("Confirmer le retrait ?")');
  await page.waitForSelector('.row:has-text("À retirer")', { state: "detached" });
  assert.match(await page.textContent("main"), /Pesto : 2 petit biberon.*Couper les oignons/s);
  await photo(page, "4-demain");

  // indicateur : hors ligne avec file d'attente
  assert.match(await page.textContent("#sync"), /Hors ligne · En attente \(\d+\)/);

  // la croix ne ferme pas l'application
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await page.waitForSelector('.toast:has-text("Pour quitter")');

  // mémoire
  const mo = await app.evaluate(async ({ app }) => Math.round((await app.getAppMetrics()).reduce((a, m) => a + m.memory.workingSetSize, 0) / 1024));
  console.log("Mémoire totale (Mo) :", mo);
  fs.writeFileSync(path.join(captures, "memoire.txt"), String(mo));

  // portrait
  await page.setViewportSize({ width: 800, height: 1280 });
  await page.click('nav button[data-tab="stock"]');
  await photo(page, "5-portrait");

  // coupure brutale (pas de fermeture propre) puis redémarrage
  tuer(app); // coupure brutale de toute l'application
  app = await lancer();
  page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector(".row[data-pid]");
  for (let i = 0; i < 3 && !/^Lundi .* midi$/.test(await page.textContent("#svcName")); i++) { if (await page.isDisabled("#prev")) break; await page.click("#prev"); }
  assert.equal(await page.textContent('.row[data-pid="carottes"] .valeur'), "20");
  assert.equal(await page.textContent('.row[data-pid="bechamel"] .valeur'), "100");
  assert.match(await page.textContent("#sync"), /En attente \(\d+\)/);
  await page.click('nav button[data-tab="hist"]');
  await page.waitForSelector(".hist");
  await photo(page, "6-historique");
  await app.evaluate(({ app }) => app.exit(0));
});

test("réglages protégés par code PIN, sortie protégée", async () => {
  const app = await lancer();
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector(".row[data-pid]");
  const taper = async (code) => { for (const c of code) await page.click(`#pave .touches button:text-is("${c}")`); await page.click('#pave button:text-is("Valider")'); };
  await page.click("#gear");
  await taper("2468"); await taper("2468");
  await page.waitForSelector('h2:text-is("Téléphones reliés")');
  assert.match(await page.textContent("main"), /Serveur non configuré/);
  await page.screenshot({ path: path.join(captures, "7-reglages.png"), fullPage: true });
  await page.click('button:text-is("‹ Verrouiller et revenir")');
  await page.click("#gear");
  await taper("1111");
  await page.waitForSelector('.toast:has-text("Code incorrect")');
  assert.equal(await page.locator('h2:text-is("Téléphones reliés")').count(), 0);
  await page.click("#gear");
  await taper("2468");
  await page.click('button:text-is("Quitter l\'application")');
  const fin = app.waitForEvent("close");
  await taper("2468");
  await fin;
});
