/* Processus principal : fenêtre, une seule instance, lancement au démarrage, veille empêchée sur secteur,
   stockage local, synchronisation, et seules opérations sensibles (protégées par le code PIN). */
import { app, BrowserWindow, ipcMain, protocol, net, dialog, powerMonitor, powerSaveBlocker, safeStorage, Menu, session } from "electron";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Stockage, Reglages } from "./stockage.js";
import { Synchro } from "./synchro.js";
import { PRODUITS, SERVICES, TABLETTE } from "../config/produits.js";
import { executer, nouvelEtat } from "../shared/etat.js";
import { resume } from "../shared/logique.js";
import { depuisId } from "../shared/services.js";
import { exporter, importer } from "../shared/sauvegarde.js";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(ICI, "..");
const serveur = JSON.parse(fs.readFileSync(path.join(SRC, "config", "serveur.json"), "utf8"));
// Tests automatiques : serveur volontairement absent (scénario « hors ligne »), sans toucher au vrai projet
if (process.env.PREPA_TEST === "1" && process.env.PREPA_SANS_SERVEUR === "1") Object.assign(serveur, { supabaseUrl: "", clePublique: "" });
const TEST = process.env.PREPA_TEST === "1"; // tests automatiques : dossier de données imposé, pas de démarrage auto

if (process.env.PREPA_DONNEES) app.setPath("userData", process.env.PREPA_DONNEES);

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!TEST && !app.requestSingleInstanceLock()) { app.quit(); }

let fenetre = null, stockage, reglages, synchro, bloqueur = null, quitterAutorise = false, deverrouilleJusqua = 0;

/* ---------- code PIN ---------- */
const hacher = (pin, sel) => crypto.scryptSync(String(pin), sel, 32).toString("hex");
function pinOk(pin) {
  const p = reglages.get("pin");
  if (!p) return false;
  const ok = crypto.timingSafeEqual(Buffer.from(hacher(pin, p.sel), "hex"), Buffer.from(p.hash, "hex"));
  if (ok) deverrouilleJusqua = Date.now() + 5 * 60000;
  return ok;
}
const deverrouille = () => Date.now() < deverrouilleJusqua;
function exigerPin() { if (!deverrouille()) throw new Error("Code PIN requis."); }

/* ---------- session serveur chiffrée par Windows (DPAPI) ---------- */
const coffre = {
  lire() {
    const v = reglages.get("session"); if (!v) return null;
    try { return JSON.parse(v.chiffre && safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(v.donnee, "base64")) : v.donnee); } catch { return null; }
  },
  ecrire(s) {
    if (!s) return reglages.set("session", undefined);
    const txt = JSON.stringify(s), chiffre = safeStorage.isEncryptionAvailable();
    reglages.set("session", { chiffre, donnee: chiffre ? safeStorage.encryptString(txt).toString("base64") : txt });
  },
};

/* ---------- veille : empêchée sur secteur ---------- */
function majVeille() {
  const surSecteur = !powerMonitor.isOnBatteryPower();
  if (surSecteur && bloqueur === null) bloqueur = powerSaveBlocker.start("prevent-display-sleep");
  if (!surSecteur && bloqueur !== null) { powerSaveBlocker.stop(bloqueur); bloqueur = null; }
}

/* ---------- lancement automatique ---------- */
function demarrageAuto(actif = true) {
  if (TEST || process.platform !== "win32" || !app.isPackaged) return false;
  const exe = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  app.setLoginItemSettings({ openAtLogin: actif, path: exe, args: [] });
  return app.getLoginItemSettings({ path: exe }).openAtLogin;
}

function envoyerStatut() { fenetre?.webContents.send("prepa:statut", statutComplet()); }
function statutComplet() {
  const s = synchro.statut;
  return { ...s, attente: stockage.attente.size, rejetes: stockage.rejetes.length, toleranceMs: TABLETTE.toleranceHorlogeMinutes * 60000, configure: synchro.configure(), connecte: synchro.connecte() };
}

function creerFenetre() {
  fenetre = new BrowserWindow({
    width: 1280, height: 800, minWidth: 600, minHeight: 600, backgroundColor: "#f4f3ef", show: false,
    fullscreen: !!reglages.get("pleinEcran"), autoHideMenuBar: true, title: "Prépa 5 Avenues",
    webPreferences: { preload: path.join(ICI, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  fenetre.loadURL("app://prepa/renderer/index.html");
  fenetre.once("ready-to-show", () => fenetre.show());
  fenetre.webContents.setVisualZoomLevelLimits(1, 1);
  fenetre.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  fenetre.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("app://prepa/")) e.preventDefault(); });
  // Sortie protégée : la croix et Alt+F4 ne ferment pas ; on quitte par Réglages (code PIN)
  fenetre.on("close", (e) => { if (!quitterAutorise) { e.preventDefault(); fenetre.webContents.send("prepa:sortie-refusee"); } });
}

app.on("second-instance", () => { if (fenetre) { if (fenetre.isMinimized()) fenetre.restore(); fenetre.focus(); } });
app.on("before-quit", () => { quitterAutorise = true; stockage?.fermer(); });
app.on("web-contents-created", (_e, wc) => wc.on("will-attach-webview", (ev) => ev.preventDefault()));

app.whenReady().then(() => {
  // Aucun contenu distant : seul le protocole app:// sert les fichiers de l'application
  protocol.handle("app", (req) => {
    const p = path.normalize(path.join(SRC, decodeURIComponent(new URL(req.url).pathname)));
    if (!p.startsWith(SRC + path.sep)) return new Response("", { status: 403 });
    return net.fetch(pathToFileURL(p).toString());
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (_d, cb) => cb({ cancel: true }));

  const donnees = path.join(app.getPath("userData"), "donnees");
  stockage = new Stockage(donnees);
  reglages = new Reglages(path.join(donnees, "reglages.json"));
  synchro = new Synchro({ serveur, stockage, session: coffre, version: app.getVersion(), signalMs: TABLETTE.signalDeVieMinutes * 60000, onStatut: envoyerStatut });

  majVeille();
  powerMonitor.on("on-ac", majVeille); powerMonitor.on("on-battery", majVeille);
  powerMonitor.on("resume", () => synchro.planifier(0));
  if (reglages.get("demarrageAuto") !== false) demarrageAuto(true);
  creerFenetre();
  synchro.planifier(500);
});

/* ---------- API exposée à l'écran (via preload) ---------- */
const uuid = () => crypto.randomUUID();
const gerer = (nom, fn) => ipcMain.handle("prepa:" + nom, async (_e, ...a) => {
  try { return { ok: true, v: await fn(...a) }; } catch (e) { return { ok: false, erreur: e.message || String(e) }; }
});

gerer("init", () => ({ produits: PRODUITS, services: SERVICES, tablette: TABLETTE, statut: statutComplet(), pinDefini: !!reglages.get("pin"), urlPwa: serveur.urlPwa, version: app.getVersion() }));
gerer("service", (id) => stockage.etat.services[id] || null);
gerer("action", (action) => {
  const evs = executer(stockage.etat, action, { produits: PRODUITS, maintenant: new Date(), uuid });
  if (evs.length) { stockage.ajouter(evs); synchro.planifier(300); envoyerStatut(); }
  return { service: stockage.etat.services[action.service_id] || null, evenements: evs.length };
});
gerer("historique", () => Object.values(stockage.etat.services)
  .map((s) => ({ id: s.id, resume: resume(s, PRODUITS, depuisId(s.id)) })).sort((a, b) => b.id.localeCompare(a.id)));
gerer("statut", () => statutComplet());
gerer("synchroniser", () => synchro.planifier(0));

gerer("definirPin", (ancien, nouveau) => {
  if (!/^\d{4,8}$/.test(String(nouveau))) throw new Error("Le code doit faire de 4 à 8 chiffres.");
  if (reglages.get("pin") && !pinOk(ancien)) throw new Error("Ancien code incorrect.");
  const sel = crypto.randomBytes(16).toString("hex");
  reglages.set("pin", { sel, hash: hacher(nouveau, sel) });
  deverrouilleJusqua = Date.now() + 5 * 60000;
});
gerer("verifierPin", (pin) => { if (!pinOk(pin)) throw new Error("Code incorrect."); });
gerer("verrouiller", () => { deverrouilleJusqua = 0; });

gerer("connexion", async (motDePasse) => { exigerPin(); await synchro.connexion(motDePasse); });
gerer("deconnexion", () => { exigerPin(); synchro.deconnexion(); });
gerer("creerCode", async () => {
  exigerPin();
  const r = await synchro.rpc("creer_code_appairage");
  return { code: r.code, expire_at: r.expire_at, urlPwa: serveur.urlPwa };
});
gerer("telephones", async () => { exigerPin(); return synchro.get("telephones?select=id,nom,cree_at,derniere_visite,mode&order=cree_at"); });
gerer("retirerTelephone", async (id) => { exigerPin(); await synchro.rpc("retirer_telephone", { p_id: id }); });

gerer("enregistrerPdf", async (nom, octets) => {
  const r = await dialog.showSaveDialog(fenetre, { defaultPath: path.join(app.getPath("documents"), nom), filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, Buffer.from(octets)); return r.filePath;
});
gerer("imprimer", async (html) => {
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true } });
  await w.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  return new Promise((ok) => w.webContents.print({ silent: false, printBackground: false, color: false }, (succes, raison) => { w.destroy(); ok(succes ? true : raison); }));
});

gerer("exporter", async () => {
  exigerPin();
  const nom = "sauvegarde-prepa-" + new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-") + ".json";
  const r = await dialog.showSaveDialog(fenetre, { defaultPath: path.join(app.getPath("documents"), nom), filters: [{ name: "Sauvegarde", extensions: ["json"] }] });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, JSON.stringify(exporter(stockage.etat, stockage.enAttente()), null, 1)); return r.filePath;
});
gerer("importer", async () => {
  exigerPin();
  const r = await dialog.showOpenDialog(fenetre, { properties: ["openFile"], filters: [{ name: "Sauvegarde", extensions: ["json"] }] });
  if (r.canceled) return false;
  const { services, enAttente } = importer(fs.readFileSync(r.filePaths[0], "utf8"));
  const maintenant = new Date().toISOString(), evs = [];
  for (const s of Object.values(services))
    evs.push({ id: uuid(), type: "etat_complet", service_id: s.id, action_at: maintenant, libelle: "Import", quantite: "", donnees: { service: s, etat: resume(s, PRODUITS, depuisId(s.id)) } });
  stockage.appliquerEtAjouter(evs);
  // les actions non envoyées de l'ancienne tablette repartent avec leurs identifiants (pas de doublon)
  const inconnus = enAttente.filter((e) => e && e.id && !stockage.attente.has(e.id));
  if (inconnus.length) stockage.ajouter(inconnus);
  synchro.planifier(0); envoyerStatut();
  return Object.keys(services).length;
});
gerer("recupererServeur", async () => {
  exigerPin();
  const depuis = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const [svcs, lignes, extras] = await Promise.all([
    synchro.get(`services?select=*&date=gte.${depuis}`), synchro.get(`lignes?select=*&service_id=gte.${depuis}`), synchro.get(`extras?select=*&service_id=gte.${depuis}`)]);
  const etat = nouvelEtat();
  for (const s of svcs) { const x = depuisId(s.id); etat.services[s.id] = { id: s.id, date: x.date, s: x.s, notes: { entree: s.entree || "", suggestion: s.suggestion || "", platjour: s.platjour || "", salade: s.salade || "" }, lignes: {}, extras: {} }; }
  const num = (v) => (v == null ? null : Number(v));
  for (const l of lignes) if (etat.services[l.service_id]) etat.services[l.service_id].lignes[l.pid] = { pid: l.pid, nom: l.nom, unite: l.unite, rayon: l.rayon, ordre: l.ordre, rang: num(l.rang), duree: l.duree, bloc: l.bloc, par: num(l.par), mini: num(l.mini), maxi: num(l.maxi), stock: num(l.stock), stock_at: l.stock_at, fait: l.fait, fait_at: l.fait_at, fait_maj_at: l.fait_maj_at };
  for (const x of extras) if (etat.services[x.service_id]) etat.services[x.service_id].extras[x.id] = { id: x.id, pid: x.pid, texte: x.texte, unite: x.unite, qte: num(x.qte), ordre: Number(x.ordre), note_at: x.note_at, fait: x.fait, fait_at: x.fait_at, fait_maj_at: x.fait_maj_at, retire: x.retire, retire_at: x.retire_at };
  let n = 0;
  for (const s of Object.values(etat.services)) if (!stockage.etat.services[s.id]) { stockage.restaurerService(s); n++; }
  return n;
});

gerer("pleinEcran", (actif) => { reglages.set("pleinEcran", !!actif); fenetre.setFullScreen(!!actif); });
gerer("infos", async () => {
  const mem = (await app.getAppMetrics()).reduce((a, m) => a + (m.memory?.workingSetSize || 0), 0);
  return { version: app.getVersion(), electron: process.versions.electron, memoireMo: Math.round(mem / 1024), dossier: app.getPath("userData"),
    demarrageAuto: reglages.get("demarrageAuto") !== false, pleinEcran: !!reglages.get("pleinEcran"), surSecteur: !powerMonitor.isOnBatteryPower(), veilleBloquee: bloqueur !== null };
});
gerer("demarrageAuto", (actif) => { exigerPin(); reglages.set("demarrageAuto", !!actif); return demarrageAuto(!!actif); });
gerer("quitter", (pin) => { if (!pinOk(pin)) throw new Error("Code incorrect."); quitterAutorise = true; setTimeout(() => app.quit(), 50); });
