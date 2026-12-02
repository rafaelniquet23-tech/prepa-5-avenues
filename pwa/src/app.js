/* Application téléphone (PWA) des managers : consulte ET modifie (prépas, inventaire, menu), en direct.
   Les modifications passent par le même journal d'événements que la tablette ; une file locale évite toute perte hors ligne. */
import { nouvelEtat, appliquer, executer, LIBELLE_MENU } from "./shared/modele.js";
import { listeMatin, inventaireVue, menuVue } from "./shared/vues.js";
import { fmt, avec, lireNombre } from "./shared/nombres.js";
import { aujourdhui, demain } from "./shared/jour.js";
import { hhmm, dateLongue, ajouterJours } from "./shared/temps.js";
import { PRODUITS } from "./config/produits.js";
import { sourceDemo } from "./demo.js";

const CFG = window.PREPA_CONFIG || {};
const DEMO = new URLSearchParams(location.search).has("demo");
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function bouton(cls, text, fn) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

let sb = null, vue = "matin", enDirect = false, majAt = null, moi = null;
let jourMatin = aujourdhui(new Date()), jourLendemain = demain(new Date());
const etat = nouvelEtat();
const videJour = (d) => ({ date: d, preps: {}, inv: {}, menu: { at: {} } });
const dateActive = () => vue === "lendemain" ? jourLendemain : aujourdhui(new Date());

/* ---------- file d'envoi locale (ne rien perdre si le réseau coupe) ---------- */
let file = []; try { file = JSON.parse(localStorage.getItem("prepa-file") || "[]"); } catch { file = []; }
const sauverFile = () => { try { localStorage.setItem("prepa-file", JSON.stringify(file)); } catch { /* plein */ } };
async function poster() {
  if (!sb || DEMO || !file.length) return;
  const envoi = file.slice(0, 200);
  const { error } = await sb.from("evenements").upsert(
    envoi.map((e) => ({ id: e.id, type: e.type, jour: e.jour, libelle: e.libelle || "", quantite: e.quantite || "", action_at: e.action_at, donnees: e.donnees || {} })),
    { onConflict: "id", ignoreDuplicates: true });
  if (error) return; // hors ligne : on réessaiera (online / realtime / minuteur)
  file = file.slice(envoi.length); sauverFile();
  if (file.length) return poster();
}

/* ---------- lecture de l'état d'une journée (3 tables → forme du modèle) ---------- */
const memo = (cle, v) => { try { localStorage.setItem("c:" + cle, JSON.stringify({ t: Date.now(), v })); } catch { /* plein */ } return v; };
const relire = (cle) => { try { return JSON.parse(localStorage.getItem("c:" + cle)); } catch { return null; } };
const verifier = ({ data, error }) => { if (error) throw error; return data; };
const num = (v) => (v == null ? null : Number(v));

const source = DEMO ? sourceDemo() : {
  jour: (d) => Promise.all([
    sb.from("preparations").select("*").eq("jour", d).then(verifier),
    sb.from("inventaire").select("*").eq("jour", d).then(verifier),
    sb.from("menu").select("*").eq("jour", d).maybeSingle().then(verifier),
  ]).then(([preps, inv, menu]) => construireJour(d, preps, inv, menu)),
  tablette: () => sb.from("tablette").select("*").eq("id", 1).maybeSingle().then(verifier),
  moi: () => sb.from("telephones").select("*").maybeSingle().then(verifier),
};

function construireJour(d, preps, inv, menu) {
  const j = videJour(d);
  for (const p of preps || []) j.preps[p.id] = { id: p.id, pid: p.pid, texte: p.texte, unite: p.unite, qte: num(p.qte), qte_maj_at: p.qte_maj_at, ordre: Number(p.ordre), fait: p.fait, fait_at: p.fait_at, fait_maj_at: p.fait_maj_at, retire: p.retire, retire_at: p.retire_at };
  for (const i of inv || []) j.inv[i.pid] = { valeur: num(i.valeur), at: i.at };
  if (menu) j.menu = { entree: menu.entree || "", plat: menu.plat || "", dessert: menu.dessert || "", commentaire: menu.commentaire || "", at: menu.at || {} };
  return j;
}

/** Charge la journée d, repart d'une base serveur (ou du cache) et rejoue les événements encore en attente. */
async function chargerJour(d) {
  if (DEMO) { if (!etat.jours[d]) etat.jours[d] = await source.jour(d); return true; } // démo : on garde les éditions de la session
  let base, frais = true;
  try { base = await source.jour(d); memo("j:" + d, base); majAt = Date.now(); }
  catch { base = relire("j:" + d)?.v || videJour(d); frais = false; }
  etat.jours[d] = base;
  for (const e of file) if (e.jour === d) appliquer(etat, e);
  return frais;
}

async function agir(action) {
  const evs = executer(etat, action, { produits: PRODUITS, maintenant: new Date(), uuid: () => crypto.randomUUID() });
  if (!evs.length) return;
  if (!DEMO) { file.push(...evs); sauverFile(); }
  rendre();        // optimiste : l'état local est déjà à jour
  if (!DEMO) poster();
}

/* ---------- bandeau : âge des données ---------- */
function bandeau() {
  const b = $("bandeau"); b.replaceChildren();
  if (DEMO) { b.append(el("div", "demo", "DÉMONSTRATION — données fictives")); return; }
  if (file.length) b.append(el("div", "msg", file.length + " modification(s) en attente d'envoi…"));
  const horsLigne = !navigator.onLine || (sb && !enDirect);
  if (horsLigne) {
    const min = majAt ? Math.round((Date.now() - majAt) / 60000) : null;
    b.append(el("div", "msg grave", "Hors ligne · " + (majAt ? "données de " + hhmm(new Date(majAt).toISOString()) + " (il y a " + min + " min)" : "aucune donnée")));
  }
}

/* ---------- barre de navigation entre jours ---------- */
function barreJour(get, set) {
  const d = el("div", "svc");
  d.append(bouton("", "‹", () => { set(ajouterJours(get(), -1)); rendre(); }));
  const c = el("div"); c.append(el("small", "", vue === "lendemain" ? "À préparer pour ce matin-là" : "Liste du matin"), el("strong", "", dateLongue(get())));
  const defaut = vue === "lendemain" ? demain(new Date()) : aujourdhui(new Date());
  if (get() !== defaut) c.onclick = () => { set(defaut); rendre(); };
  d.append(c, bouton("", "›", () => { set(ajouterJours(get(), 1)); rendre(); }));
  return d;
}

function statutTablette(t) {
  const d = el("div", "carte etat"), dernier = t?.dernier_signal ? Date.parse(t.dernier_signal) : 0, ok = dernier && Date.now() - dernier < 5 * 60000;
  const info = el("div");
  info.append(el("div", "nom", ok ? "Tablette en ligne" : "Tablette sans signal"), el("div", "sub", dernier ? "Dernier signal à " + hhmm(t.dernier_signal) : "Aucun signal reçu"));
  d.append(el("span", "pastille " + (ok ? "ok" : "ko")), info);
  return d;
}

/* ---------- lignes ---------- */
function ligneCoche(texte, sous, fait, heure, qte, onTap) {
  const d = el("div", "ligne" + (fait ? " fait" : "")), info = el("div", "info");
  info.append(el("div", "nom", texte));
  for (const s of sous) if (s) info.append(el("div", "sub", s));
  if (fait && heure) info.append(el("div", "sub", "Fait à " + heure));
  d.append(el("span", "statut", fait ? "✓" : ""), info); if (qte) d.append(el("div", "qte", qte));
  if (onTap) d.onclick = onTap;
  return d;
}

/* ---------- 1. Matin ---------- */
async function vueMatin(m) {
  const d = jourMatin;
  m.append(el("h1", "", "Liste du matin"), barreJour(() => jourMatin, (x) => (jourMatin = x)));
  await chargerJour(d);
  const v = listeMatin(etat.jours[d], PRODUITS);
  if (!v.total) { m.append(el("div", "vide", "Rien de prévu pour ce matin. La liste se prépare la veille (onglet « Lendemain »).")); return; }
  const bar = el("div", "bar"), i = el("i"); i.style.width = (100 * v.faits / v.total) + "%"; bar.append(i);
  m.append(bar, el("p", "compteur", v.faits + " / " + v.total + " faite(s)"));
  for (const it of v.items) {
    const q = typeof it.qte === "number" ? avec(it.qte, it.unite) : "";
    m.append(ligneCoche(it.texte, [it.duree ? "⏱ " + it.duree + " min" + (it.bloc ? " (bloc " + it.bloc + ")" : "") : ""], it.fait, it.fait_at && hhmm(it.fait_at), q,
      () => agir({ type: "prepa_fait", jour: d, iid: it.id, fait: !it.fait })));
  }
  if (v.toutPret) m.append(el("div", "msg", "✓ Tout est prêt."));
}

/* ---------- 2. Lendemain (composer) ---------- */
let choix = { qte: "" };
async function vueLendemain(m) {
  const d = jourLendemain;
  m.append(el("h1", "", "Préparer pour le lendemain"), barreJour(() => jourLendemain, (x) => (jourLendemain = x)));
  await chargerJour(d);
  const c = el("div", "carte"), sel = el("select");
  const o0 = el("option", "", "Choisir un produit…"); o0.value = ""; sel.append(o0);
  let rayon = null, g = null;
  for (const p of PRODUITS) { if (p.rayon !== rayon) { rayon = p.rayon; g = el("optgroup"); g.label = rayon; sel.append(g); } const o = el("option", "", p.nom + " (" + p.unite + ")"); o.value = p.id; g.append(o); }
  const q = el("input"); q.type = "text"; q.inputMode = "decimal"; q.placeholder = "Quantité (facultatif)"; q.value = choix.qte; q.oninput = () => { choix.qte = q.value; };
  c.append(sel, q, bouton("principal", "Ajouter ce produit", async () => {
    if (!sel.value) { message("Choisissez un produit."); return; }
    const qte = lireNombre(q.value); if (qte === undefined) { message("Quantité invalide."); return; }
    choix = { qte: "" }; await agir({ type: "prepa_ajout", jour: d, pid: sel.value, qte });
  }));
  const t = el("input"); t.type = "text"; t.maxLength = 200; t.placeholder = "Autre préparation (texte libre)";
  const c2 = el("div", "carte"); c2.append(t, bouton("principal", "Ajouter cette ligne", async () => { const val = t.value.trim(); if (!val) return; await agir({ type: "prepa_ajout", jour: d, texte: val }); }));
  m.append(c, c2, el("h2", "", "À préparer ce matin-là"));
  const v = listeMatin(etat.jours[d], PRODUITS);
  if (!v.items.length) { m.append(el("div", "vide", "Rien pour le moment.")); return; }
  for (const it of v.items) {
    const d2 = el("div", "ligne"), info = el("div", "info");
    info.append(el("div", "nom", it.texte + (typeof it.qte === "number" ? " — " + avec(it.qte, it.unite) : "")));
    const del = bouton("second danger", "Retirer", () => {
      if (del.dataset.sur) { agir({ type: "prepa_retrait", jour: d, iid: it.id }); return; }
      del.dataset.sur = "1"; del.textContent = "Confirmer ?"; setTimeout(() => { if (del.isConnected) { delete del.dataset.sur; del.textContent = "Retirer"; } }, 4000);
    });
    d2.append(info, del); m.append(d2);
  }
}

/* ---------- 3. Inventaire ---------- */
async function vueInventaire(m) {
  const d = aujourdhui(new Date());
  m.append(el("h1", "", "Inventaire"), el("p", "sub", dateLongue(d)));
  await chargerJour(d);
  const v = inventaireVue(etat.jours[d], PRODUITS);
  m.append(el("p", "compteur", v.comptes + " / " + v.total + " produits comptés"));
  let rayon = null;
  for (const prod of PRODUITS) {
    if (prod.rayon !== rayon) { rayon = prod.rayon; m.append(el("h2", "", rayon)); }
    const valeur = v.lignes.find((l) => l.pid === prod.id)?.valeur ?? null;
    const ligne = el("div", "ligne" + (valeur === null ? " nc" : "")), info = el("div", "info");
    info.append(el("div", "nom", prod.nom), el("div", "sub", prod.unite + (prod.note ? " · " + prod.note : "")));
    const step = el("div", "step");
    const champ = el("input"); champ.type = "text"; champ.inputMode = "decimal"; champ.value = valeur === null ? "" : fmt(valeur); champ.placeholder = "—";
    const poser = (val) => agir({ type: "inv_valeur", jour: d, pid: prod.id, valeur: val });
    champ.onchange = () => { const n = lireNombre(champ.value); if (n !== undefined) poser(n); };
    const bump = (dir) => { const n = Math.max(0, Math.round(((valeur ?? 0) + (valeur == null && dir > 0 ? 0 : dir)) * 100) / 100); poser(n); };
    step.append(bouton("", "−", () => bump(-prod.pas)), champ, bouton("", "+", () => bump(prod.pas)));
    ligne.append(info, step); m.append(ligne);
  }
}

/* ---------- 4. Menu ---------- */
const minuteursMenu = {};
async function vueMenu(m) {
  const d = aujourdhui(new Date());
  m.append(el("h1", "", "Menu du jour"), el("p", "sub", dateLongue(d)));
  await chargerJour(d);
  const mv = menuVue(etat.jours[d]);
  const c = el("div", "carte");
  for (const champ of ["entree", "plat", "dessert", "commentaire"]) {
    const lab = el("label", "note"); lab.append(el("b", "", LIBELLE_MENU[champ]));
    const t = el("textarea"); t.rows = champ === "commentaire" ? 3 : 2; t.maxLength = 500; t.value = mv[champ] || "";
    t.placeholder = champ === "commentaire" ? "Remarque (facultatif)" : "Laisser vide si rien";
    const commit = () => { clearTimeout(minuteursMenu[champ]); agir({ type: "menu_champ", jour: d, champ, texte: t.value.trim() }); };
    t.oninput = () => { clearTimeout(minuteursMenu[champ]); minuteursMenu[champ] = setTimeout(commit, 1200); };
    t.onblur = commit;
    lab.append(t); c.append(lab);
  }
  m.append(c, el("p", "sub", "Un mail du menu part automatiquement 3 min après la dernière modification."));
}

/* ---------- 5. Plus ---------- */
async function vuePlus(m) {
  m.append(el("h1", "", "Réglages"));
  if (!DEMO) {
    const t = await source.tablette().catch(() => null);
    m.append(statutTablette(t));
    const c = el("div", "carte");
    const nom = el("input"); nom.type = "text"; nom.maxLength = 40; nom.value = moi?.nom || "";
    c.append(el("h2", "", "Nom de ce téléphone"), nom, bouton("second", "Enregistrer le nom", async () => {
      const v = nom.value.trim(); if (!v) return;
      await sb.from("telephones").update({ nom: v }).eq("id", moi.id); moi.nom = v; message("Nom enregistré.");
    }));
    m.append(c);
  }
  m.append(el("p", "sub", "Les mails (prépas, menu, inventaire) partent aux destinataires configurés sur la tablette. Le retrait d'un téléphone se fait aussi sur la tablette."));
}

function message(t) { const b = $("bandeau"); const x = el("div", "msg", t); b.append(x); setTimeout(() => x.remove(), 4000); }

/* ---------- appairage et installation ---------- */
function vueInstaller(m) {
  m.append(el("h1", "", "Prépa 5 Avenues"));
  const c = el("div", "carte"), ol = el("ol", "etapes");
  c.append(el("p", "nom", "Installez d'abord l'application sur ce téléphone :"));
  if (ios()) for (const t of ["Touchez le bouton Partager (carré avec une flèche) en bas de Safari.", "Choisissez « Sur l'écran d'accueil », puis « Ajouter ».", "Fermez Safari et ouvrez l'icône « Prépa 5 Av. » sur l'écran d'accueil.", "Saisissez le code affiché sur la tablette dans l'application installée."]) ol.append(el("li", "", t));
  else for (const t of ["Dans Chrome, touchez ⋮ (en haut à droite).", "Choisissez « Ajouter à l'écran d'accueil » ou « Installer l'application ».", "Ouvrez l'icône « Prépa 5 Av. » sur l'écran d'accueil.", "Saisissez le code affiché sur la tablette."]) ol.append(el("li", "", t));
  c.append(ol, bouton("second", "Continuer dans le navigateur", () => { sessionStorage.setItem("sansInstall", "1"); demarrer(); }));
  m.append(c);
}
function vueAppairage(m, info) {
  m.append(el("h1", "", "Relier ce téléphone"));
  const c = el("div", "carte"), code = el("input", "code"), nom = el("input"), err = el("p", "sub");
  code.type = "text"; code.maxLength = 9; code.placeholder = "XXXX XXXX"; code.autocomplete = "off"; code.setAttribute("autocapitalize", "characters");
  nom.type = "text"; nom.maxLength = 40; nom.placeholder = "Nom du téléphone (ex. : iPhone de Marie)";
  c.append(el("p", "", "Sur la tablette : Réglages ⚙ > Ajouter un téléphone. Saisissez le code de 8 caractères (valable 10 minutes, une seule fois)."));
  if (info) c.append(el("div", "msg grave", info));
  const go = bouton("principal", "Relier", async () => {
    go.disabled = true; err.textContent = "";
    try {
      const r = await fetch(CFG.supabaseUrl + "/functions/v1/appairer", { method: "POST", headers: { "Content-Type": "application/json", apikey: CFG.clePublique }, body: JSON.stringify({ code: code.value, nom: nom.value }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erreur || "Code refusé.");
      await sb.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
      demarrer();
    } catch (e) { err.textContent = navigator.onLine ? e.message : "Pas de connexion internet."; go.disabled = false; }
  });
  c.append(code, nom, go, err); m.append(c);
}

/* ---------- rendu ---------- */
const VUES = { matin: vueMatin, lendemain: vueLendemain, inventaire: vueInventaire, menu: vueMenu, plus: vuePlus };
let rendu = 0;
async function rendre() {
  const n = ++rendu, m = el("main"); m.id = "ecran";
  bandeau();
  document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.v === vue));
  if (document.activeElement && document.activeElement.matches("textarea, input[type=text]") && $("ecran").contains(document.activeElement)) return; // ne pas écraser une saisie
  try { await VUES[vue](m); } catch (e) { m.append(el("div", "msg grave", "Données indisponibles : " + (e.message || e))); }
  if (n !== rendu) return;
  const garde = scrollY; $("ecran").replaceWith(m); scrollTo(0, garde);
}
function aller(v) { vue = v; scrollTo(0, 0); rendre(); }
let minuteur = null;
const plusTard = () => { clearTimeout(minuteur); minuteur = setTimeout(() => { if (etat.jours[dateActive()]) delete etat.jours[dateActive()]; rendre(); }, 300); };

async function demarrer() {
  $("onglets").hidden = true;
  const m = $("ecran");
  if (!DEMO) {
    if (!CFG.supabaseUrl) { m.replaceChildren(el("div", "vide", "Application non configurée.")); return; }
    sb ??= window.supabase.createClient(CFG.supabaseUrl, CFG.clePublique, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "prepa-session" } });
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      m.replaceChildren();
      if (!standalone() && !sessionStorage.getItem("sansInstall")) vueInstaller(m); else vueAppairage(m);
      return;
    }
    let retire = false;
    try { moi = await source.moi(); retire = !moi; }
    catch (e) {
      const { data: { session: s2 } } = await sb.auth.getSession();
      if (!s2 || e?.code === "42501") retire = true;
      else moi = relire("moi")?.v ?? null;
    }
    if (retire) { await sb.auth.signOut().catch(() => {}); m.replaceChildren(); vueAppairage(m, "Ce téléphone a été retiré. Demandez un nouveau code sur la tablette."); return; }
    if (moi) memo("moi", moi);
    sb.from("telephones").update({ derniere_visite: new Date().toISOString() }).eq("id", moi?.id).then(() => {}, () => {});
    sb.channel("cuisine")
      .on("postgres_changes", { event: "*", schema: "public", table: "preparations" }, plusTard)
      .on("postgres_changes", { event: "*", schema: "public", table: "inventaire" }, plusTard)
      .on("postgres_changes", { event: "*", schema: "public", table: "menu" }, plusTard)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tablette" }, plusTard)
      .subscribe((statut) => { const avant = enDirect; enDirect = statut === "SUBSCRIBED"; if (avant !== enDirect) { if (enDirect) poster(); rendre(); } });
    poster();
  }
  $("onglets").hidden = false;
  rendre();
}

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => aller(b.dataset.v)));
addEventListener("online", () => { poster(); rendre(); });
addEventListener("offline", bandeau);
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("onglets").hidden) { delete etat.jours[dateActive()]; rendre(); } });
setInterval(() => { if (!$("onglets").hidden) { poster(); if (!enDirect) { delete etat.jours[dateActive()]; rendre(); } } }, 60000);
if ("serviceWorker" in navigator && !DEMO) navigator.serviceWorker.register("sw.js");
demarrer();
