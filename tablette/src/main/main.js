/* Processus principal : fenêtre, une seule instance, lancement au démarrage, veille empêchée sur secteur,
   stockage local, synchronisation, et seules opérations sensibles (protégées par le code PIN). */
import { app, BrowserWindow, ipcMain, protocol, net, dialog, powerMonitor, powerSaveBlocker, safeStorage, Menu, session } from "electron";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Stockage, Reglages } from "./stockage.js";
import { Synchro } from "./synchro.js";
import { PRODUITS, TABLETTE } from "../config/produits.js";
import { executer, nouvelEtat } from "../shared/modele.js";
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

gerer("init", () => ({ produits: PRODUITS, tablette: TABLETTE, statut: statutComplet(), pinDefini: !!reglages.get("pin"), urlPwa: serveur.urlPwa, version: app.getVersion() }));
gerer("jour", (d) => stockage.etat.jours[d] || null);
gerer("action", (action) => {
  const evs = executer(stockage.etat, action, { produits: PRODUITS, maintenant: new Date(), uuid });
  if (evs.length) { stockage.ajouter(evs); synchro.planifier(300); envoyerStatut(); }
  return { jour: stockage.etat.jours[action.jour] || null, evenements: evs.length };
});
gerer("historique", () => Object.values(stockage.etat.jours).map((j) => {
  const preps = Object.values(j.preps || {}).filter((x) => !x.retire);
  const inv = Object.values(j.inv || {}).filter((x) => x.valeur != null);
  const m = j.menu || {};
  return { date: j.date, resume: { preps: preps.length, faits: preps.filter((x) => x.fait).length, inventaire: inv.length,
    menu: ["entree", "plat", "dessert", "commentaire"].some((k) => (m[k] || "").trim()) } };
}).sort((a, b) => b.date.localeCompare(a.date)));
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
gerer("telephones", async () => { exigerPin(); return synchro.get("telephones?select=id,nom,cree_at,derniere_visite&order=cree_at"); });
gerer("retirerTelephone", async (id) => { exigerPin(); await synchro.rpc("retirer_telephone", { p_id: id }); });

// Destinataires des mails (modifiables dans l'app ; nécessite la connexion au serveur)
gerer("destinataires", async () => { exigerPin(); return synchro.get("destinataires?select=email&order=email"); });
gerer("ajouterDestinataire", async (email) => {
  exigerPin();
  await synchro.requete("/rest/v1/destinataires", { methode: "POST", corps: { email: String(email).trim() }, entetes: { Prefer: "resolution=ignore-duplicates,return=minimal" } });
});
gerer("retirerDestinataire", async (email) => {
  exigerPin();
  await synchro.requete("/rest/v1/destinataires?email=eq." + encodeURIComponent(email), { methode: "DELETE" });
});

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
  const { jours, enAttente } = importer(fs.readFileSync(r.filePaths[0], "utf8"));
  const maintenant = new Date().toISOString(), evs = [];
  for (const j of Object.values(jours))
    evs.push({ id: uuid(), type: "jour_complet", jour: j.date, action_at: maintenant, libelle: "Import", quantite: "", donnees: { jour: j } });
  stockage.appliquerEtAjouter(evs);
  // les actions non envoyées de l'ancienne tablette repartent avec leurs identifiants (pas de doublon)
  const inconnus = enAttente.filter((e) => e && e.id && !stockage.attente.has(e.id));
  if (inconnus.length) stockage.ajouter(inconnus);
  synchro.planifier(0); envoyerStatut();
  return Object.keys(jours).length;
});
gerer("recupererServeur", async () => {
  exigerPin();
  const depuis = new Date(Date.now() - 120 * 86400000).toISOString().slice(0, 10);
  const [preps, inv, menus] = await Promise.all([
    synchro.get(`preparations?select=*&jour=gte.${depuis}`), synchro.get(`inventaire?select=*&jour=gte.${depuis}`), synchro.get(`menu?select=*&jour=gte.${depuis}`)]);
  const etat = nouvelEtat();
  const num = (v) => (v == null ? null : Number(v));
  const J = (d) => etat.jours[d] || (etat.jours[d] = { date: d, preps: {}, inv: {}, menu: { at: {} } });
  for (const p of preps) J(p.jour).preps[p.id] = { id: p.id, pid: p.pid, texte: p.texte, unite: p.unite, qte: num(p.qte), qte_maj_at: p.qte_maj_at, ordre: Number(p.ordre), fait: p.fait, fait_at: p.fait_at, fait_maj_at: p.fait_maj_at, retire: p.retire, retire_at: p.retire_at };
  for (const i of inv) J(i.jour).inv[i.pid] = { valeur: num(i.valeur), at: i.at };
  for (const mu of menus) J(mu.jour).menu = { entree: mu.entree || "", plat: mu.plat || "", dessert: mu.dessert || "", commentaire: mu.commentaire || "", at: mu.at || {} };
  let n = 0;
  for (const j of Object.values(etat.jours)) if (!stockage.etat.jours[j.date]) { stockage.restaurerJour(j); n++; }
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
