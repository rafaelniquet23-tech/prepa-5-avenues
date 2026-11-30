/* Application téléphone (PWA) : lecture seule, en direct, notifications. */
import { serviceVise, suivant, precedent, bornes, titre, cibleDemain, depuisId, mk } from "./shared/services.js";
import { besoin, aFaire, avec, val, libelleExtra, tempsRestant, duree, NOTES } from "./shared/logique.js";
import { hhmm, paris, ajouterJours, dateLongue } from "./shared/temps.js";
import { sourceDemo } from "./demo.js";

const CFG = window.PREPA_CONFIG || {};
const DEMO = new URLSearchParams(location.search).has("demo");
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function bouton(cls, text, fn) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ios = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

let sb = null, vue = "accueil", cur = serviceVise(new Date()), manuel = false, enDirect = false, majAt = null, moi = null, jourFil = paris(new Date()).date, filtreFil = "tout";

/* ---------- accès aux données (Supabase, avec copie locale pour l'affichage hors ligne) ---------- */
const memo = (cle, v) => { try { localStorage.setItem("c:" + cle, JSON.stringify({ t: Date.now(), v })); } catch { /* plein */ } return v; };
const relire = (cle) => { try { return JSON.parse(localStorage.getItem("c:" + cle)); } catch { return null; } };
async function lire(cle, fn) {
  try { const v = await fn(); majAt = Date.now(); return { v: memo(cle, v), frais: true }; }
  catch (e) { const c = relire(cle); if (!c) throw e; return { v: c.v, frais: false, t: c.t }; }
}
const verifier = ({ data, error }) => { if (error) throw error; return data; };
const source = DEMO ? sourceDemo() : {
  service: (id) => Promise.all([
    sb.from("services").select("*").eq("id", id).maybeSingle().then(verifier),
    sb.from("lignes").select("*").eq("service_id", id).then(verifier),
    sb.from("extras").select("*").eq("service_id", id).then(verifier),
  ]).then(([row, lignes, extras]) => ({ row, lignes, extras })),
  tablette: () => sb.from("tablette").select("*").eq("id", 1).maybeSingle().then(verifier),
  evenements: (date) => sb.from("evenements").select("id,type,service_id,libelle,quantite,action_at,recu_at,donnees->pid,donnees->fait")
    .gte("action_at", new Date(Date.parse(date + "T00:00:00Z") - 3 * 3600e3).toISOString())
    .lt("action_at", new Date(Date.parse(ajouterJours(date, 1) + "T00:00:00Z") + 3600e3).toISOString())
    .order("action_at", { ascending: false }).limit(1000).then(verifier).then((l) => l.filter((e) => paris(e.action_at).date === date)),
  historique: () => sb.from("services").select("id,nb_produits,nb_comptes,nb_a_faire,nb_faits,veille_total,veille_faits,tout_pret").order("id", { ascending: false }).limit(90).then(verifier),
  moi: () => sb.from("telephones").select("*").maybeSingle().then(verifier),
};

/* ---------- bandeau : âge des données, jamais présentées comme actuelles si elles ne le sont pas ---------- */
function bandeau(age) {
  const b = $("bandeau"); b.replaceChildren();
  if (DEMO) b.append(el("div", "demo", "DÉMONSTRATION — données fictives"));
  const horsLigne = !navigator.onLine || (!DEMO && sb && !enDirect);
  if (horsLigne || age) {
    const t = age || majAt;
    const min = t ? Math.round((Date.now() - t) / 60000) : null;
    b.append(el("div", "msg grave", "Hors ligne · " + (t ? "données de " + hhmm(new Date(t).toISOString()) + " (il y a " + min + " min) — peut-être plus à jour" : "aucune donnée")));
  }
}

/* ---------- navigation entre services ---------- */
function barreService() {
  const b = bornes(new Date()), d = el("div", "svc");
  const p = bouton("", "‹", () => { cur = precedent(cur); manuel = cur.id !== b.vise; rendre(); });
  const n = bouton("", "›", () => { cur = suivant(cur); manuel = cur.id !== b.vise; rendre(); });
  p.disabled = cur.id <= b.min; n.disabled = cur.id >= b.max;
  const c = el("div"); c.append(el("small", "", cur.id === b.vise ? "Service en cours" : cur.id < b.vise ? "Service passé" : "Service à venir"), el("strong", "", titre(cur)));
  if (cur.id !== b.vise) c.onclick = () => { cur = serviceVise(new Date()); manuel = false; rendre(); };
  d.append(p, c, n); return d;
}

/* ---------- calculs d'affichage (mêmes règles que la tablette) ---------- */
function preparer(data) {
  const lignes = (data.lignes || []).map((l) => ({ ...l, stock: l.stock == null ? null : Number(l.stock), mini: l.mini == null ? null : Number(l.mini), maxi: l.maxi == null ? null : Number(l.maxi), par: Number(l.par || 0), rang: Number(l.rang) }));
  const todo = lignes.filter(besoin).sort((a, b) => (a.rang - b.rang) || (a.ordre - b.ordre));
  const veille = (data.extras || []).filter((x) => !x.retire).sort((a, b) => (a.ordre - b.ordre) || String(a.id).localeCompare(String(b.id)));
  return { lignes, todo, veille, temps: tempsRestant(todo) };
}
function statutTablette(t) {
  const d = el("div", "carte etat"), dernier = t?.dernier_signal ? Date.parse(t.dernier_signal) : 0, ok = dernier && Date.now() - dernier < 5 * 60000;
  const info = el("div");
  info.append(el("div", "nom", ok ? "Tablette en ligne" : "Tablette sans signal"), el("div", "sub", dernier ? "Dernier signal à " + hhmm(t.dernier_signal) + (paris(t.dernier_signal).date !== paris(new Date()).date ? " le " + dateLongue(paris(t.dernier_signal).date) : "") : "Aucun signal reçu"));
  d.append(el("span", "pastille " + (ok ? "ok" : "ko")), info);
  const frag = document.createDocumentFragment(); frag.append(d);
  if (t?.decalage_ms != null && Math.abs(t.decalage_ms) > 120000) frag.append(el("div", "msg", "L'horloge de la tablette est décalée de " + Math.round(Math.abs(t.decalage_ms) / 60000) + " min : les heures affichées peuvent être fausses."));
  return frag;
}

/* ---------- vues ---------- */
async function vueAccueil(m) {
  m.append(el("h1", "", "Les Bavards · 5 Avenues"), barreService());
  const [s, t] = await Promise.all([lire("svc:" + cur.id, () => source.service(cur.id)), lire("tablette", () => source.tablette())]);
  if (!s.frais) bandeau(s.t);
  const r = s.v.row, p = preparer(s.v);
  const total = r ? r.nb_produits : 0, comptes = r ? r.nb_comptes : 0;
  const z = r ? r.nb_a_faire + r.veille_total : 0, y = r ? r.nb_faits + r.veille_faits : 0;
  const ch = el("div", "chiffres");
  const c1 = el("div", "chiffre" + (total && comptes < total ? " alerte" : "")); c1.append(el("b", "", total ? comptes + "/" + total : "—"), el("span", "", "produits comptés"));
  const c2 = el("div", "chiffre"); c2.append(el("b", "", z ? y + "/" + z : "—"), el("span", "", "préparations faites"));
  if (z) { const bar = el("div", "bar"), i = el("i"); i.style.width = (100 * y / z) + "%"; bar.append(i); c2.append(bar); }
  const c3 = el("div", "chiffre"); c3.append(el("b", "", r ? duree(p.temps.minutes) : "—"), el("span", "", "temps prévu restant"));
  const c4 = el("div", "chiffre"); c4.append(el("b", "", r && r.veille_total ? r.veille_faits + "/" + r.veille_total : "—"), el("span", "", "prévu la veille"));
  ch.append(c1, c2, c3, c4); m.append(ch);
  if (!r) m.append(el("div", "msg", "Rien n'a encore été saisi sur la tablette pour ce service."));
  else if (r.tout_pret) m.append(el("div", "msg", "🎉 Tout est prêt."));
  else if (r.manquants?.length) m.append(el("div", "msg grave", r.manquants.length + " produit(s) non compté(s) : " + r.manquants.join(", ")));
  m.append(statutTablette(t.v));
  m.append(bouton("principal", "Voir le détail", () => aller("detail")));
}

const ICONES = { fait: "✅", veille_fait: "✅", stock_complet: "📋", tout_pret: "🎉", demain_ajout: "📝", demain_retrait: "📝", stock: "🔢", note: "🗒️", etat_complet: "💾" };
function texteEvenement(e) {
  const s = depuisId(e.service_id).s;
  switch (e.type) {
    case "fait": return e.fait === false || e.fait === "false" ? "↩️ " + e.libelle + " décochée" : e.libelle + (e.quantite && e.quantite !== "À faire" ? " (" + e.quantite + ")" : "") + " faite · " + s;
    case "veille_fait": return (e.fait === false ? "↩️ " : "") + e.libelle + (e.fait === false ? " décochée" : " faite") + " (prévu la veille)";
    case "stock_complet": return "Stock entièrement compté · " + s;
    case "tout_pret": return "Tout est prêt · " + s;
    case "demain_ajout": return "Demain : " + e.libelle;
    case "demain_retrait": return "Demain : " + e.libelle + " retiré";
    case "stock": return "Stock " + e.libelle + " : " + e.quantite + " · " + s;
    case "note": return "Note « " + e.libelle + " » · " + s;
    default: return "Sauvegarde importée · " + s;
  }
}
async function vueFil(m) {
  m.append(el("h1", "", "Fil d'activité"));
  const auj = paris(new Date()).date, puces = el("div", "puces");
  for (const [d, nom] of [[auj, "Aujourd'hui"], [ajouterJours(auj, -1), "Hier"], [ajouterJours(auj, -2), dateLongue(ajouterJours(auj, -2))]]) {
    const b = bouton("", nom, () => { jourFil = d; rendre(); }); b.setAttribute("aria-pressed", jourFil === d); puces.append(b);
  }
  const choix = el("input"); choix.type = "date"; choix.value = jourFil; choix.max = auj; choix.onchange = () => { if (choix.value) { jourFil = choix.value; rendre(); } };
  const filtres = el("div", "puces");
  for (const [f, nom] of [["tout", "Tout"], ["prep", "Préparations"], ["stock", "Stock"], ["demain", "Demain"]]) {
    const b = bouton("", nom, () => { filtreFil = f; rendre(); }); b.setAttribute("aria-pressed", filtreFil === f); filtres.append(b);
  }
  m.append(puces, choix, filtres);
  const r = await lire("fil:" + jourFil, () => source.evenements(jourFil));
  if (!r.frais) bandeau(r.t);
  const garder = { tout: () => true, prep: (e) => ["fait", "veille_fait", "tout_pret"].includes(e.type), stock: (e) => ["stock", "stock_complet"].includes(e.type), demain: (e) => e.type.startsWith("demain") }[filtreFil];
  const l = r.v.filter(garder).sort((x, y) => Date.parse(y.action_at) - Date.parse(x.action_at)); // du plus récent au plus ancien
  if (!l.length) m.append(el("div", "vide", "Rien pour ce jour."));
  for (const e of l) {
    const d = el("div", "ligne"), info = el("div", "info");
    info.append(el("div", "nom", (ICONES[e.type] || "") + " " + texteEvenement(e)));
    if (Date.parse(e.recu_at) - Date.parse(e.action_at) > 60000) info.append(el("div", "sub", "reçu à " + hhmm(e.recu_at) + " (tablette hors ligne)"));
    d.append(el("span", "heure", hhmm(e.action_at)), info);
    d.onclick = () => { cur = depuisId(e.service_id); aller("detail"); };
    m.append(d);
  }
}
function ligneStatut(texte, sous, fait, heure, qte) {
  const d = el("div", "ligne" + (fait ? " fait" : "")), info = el("div", "info");
  info.append(el("div", "nom", texte));
  for (const s of sous) if (s) info.append(el("div", "sub", s));
  if (fait) info.append(el("div", "sub", "Fait à " + heure));
  d.append(el("span", "statut", fait ? "✓" : ""), info); if (qte) d.append(el("div", "qte", qte));
  return d;
}
async function vueDetail(m) {
  m.append(el("h1", "", "Détail du service"), barreService());
  const s = await lire("svc:" + cur.id, () => source.service(cur.id));
  if (!s.frais) bandeau(s.t);
  const r = s.v.row, p = preparer(s.v);
  if (!r) { m.append(el("div", "vide", "Rien n'a été saisi pour ce service.")); return; }
  if (p.veille.length) {
    m.append(el("h2", "", "Prévu la veille (" + p.veille.filter((x) => x.fait).length + "/" + p.veille.length + ")"));
    for (const x of p.veille) m.append(ligneStatut(libelleExtra({ ...x, qte: x.qte == null ? null : Number(x.qte) }), [], x.fait, x.fait_at && hhmm(x.fait_at), ""));
  }
  m.append(el("h2", "", "D'après le stock · dans l'ordre du planning"));
  if (r.manquants?.length) m.append(el("div", "msg grave", r.manquants.length + " produit(s) non compté(s) : " + r.manquants.join(", ")));
  if (!p.todo.length) m.append(el("div", "vide", r.manquants?.length ? "Rien à préparer parmi les produits comptés." : "Tout est au niveau."));
  for (const l of p.todo) {
    const a = aFaire(l);
    m.append(ligneStatut(l.nom, [a.soit ? "soit " + a.soit : "", "Stock " + val(l.stock, l.unite) + " · mini " + val(l.mini, l.unite) + " · maxi " + val(l.maxi, l.unite), l.duree ? "⏱ " + l.duree + " min" + (l.bloc ? " (bloc " + l.bloc + ")" : "") : "Hors planning"], l.fait, l.fait_at && hhmm(l.fait_at), a.grand));
  }
  m.append(el("h2", "", "Notes du service"));
  const notes = el("div", "carte");
  for (const [f, nom] of Object.entries(NOTES)) { const n = el("p", "note"); n.append(el("b", "", nom), document.createTextNode(r[f] || "—")); notes.append(n); }
  m.append(notes, el("h2", "", "Stocks comptés"));
  const comptes = p.lignes.filter((l) => l.stock != null).sort((a, b) => a.ordre - b.ordre);
  for (const l of comptes) { const d = el("div", "ligne"), i = el("div", "info"); i.append(el("div", "nom", l.nom), el("div", "sub", "Saisi à " + (l.stock_at ? hhmm(l.stock_at) : "—"))); d.append(i, el("div", "qte", avec(l.stock, l.unite))); m.append(d); }
}
async function vueDemain(m) {
  const cible = cibleDemain(new Date()), auj = mk(paris(new Date()).date, "midi");
  m.append(el("h1", "", "Préparations du lendemain"), el("h2", "", "Noté pour " + titre(cible)));
  const [d, a] = await Promise.all([lire("svc:" + cible.id, () => source.service(cible.id)), lire("svc:" + auj.id, () => source.service(auj.id))]);
  if (!d.frais) bandeau(d.t);
  const l = preparer(d.v).veille;
  if (!l.length) m.append(el("div", "vide", "Rien de noté pour le moment."));
  for (const x of l) m.append(ligneStatut(libelleExtra({ ...x, qte: x.qte == null ? null : Number(x.qte) }), ["Noté à " + hhmm(x.note_at)], false, "", ""));
  const v = preparer(a.v).veille;
  m.append(el("h2", "", "Ce midi · prévu la veille (" + v.filter((x) => x.fait).length + "/" + v.length + ")"));
  if (!v.length) m.append(el("div", "vide", "Rien n'était prévu."));
  for (const x of v) m.append(ligneStatut(libelleExtra({ ...x, qte: x.qte == null ? null : Number(x.qte) }), [], x.fait, x.fait_at && hhmm(x.fait_at), ""));
}
async function vuePlus(m) {
  m.append(el("h1", "", "Notifications et réglages"));
  const c = el("div", "carte");
  if (DEMO) c.append(el("p", "", "Démonstration : les notifications ne sont pas disponibles."));
  else {
    const perm = "Notification" in window ? Notification.permission : "absent";
    const abo = "serviceWorker" in navigator ? await (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
    c.append(el("p", "", perm === "granted" && abo ? "✅ Notifications activées sur ce téléphone." : perm === "denied" ? "🚫 Notifications refusées : autorisez-les dans les réglages du téléphone (voir guide)." : perm === "absent" ? (ios() && !standalone() ? "Sur iPhone, ajoutez d'abord la page à l'écran d'accueil." : "Ce navigateur ne gère pas les notifications.") : "Notifications pas encore activées."));
    if (perm !== "absent" && perm !== "denied") c.append(bouton("principal", perm === "granted" && abo ? "Envoyer une notification test" : "Activer les notifications", activerNotifications));
    const modes = el("div", "puces");
    for (const [mo, nom] of [["tout", "Tout"], ["alertes", "Alertes seulement"]]) {
      const b = bouton("", nom, async () => { await sb.from("telephones").update({ mode: mo }).eq("id", moi.id); moi.mode = mo; rendre(); });
      b.setAttribute("aria-pressed", (moi?.mode || "tout") === mo); modes.append(b);
    }
    c.append(el("h2", "", "Recevoir"), modes, el("p", "sub", "« Alertes seulement » : stock non compté, préparations non terminées, tablette sans signal."));
    const nom = el("input"); nom.type = "text"; nom.maxLength = 40; nom.value = moi?.nom || "";
    c.append(el("h2", "", "Nom de ce téléphone"), nom, bouton("second", "Enregistrer le nom", async () => { const v = nom.value.trim(); if (v) { await sb.from("telephones").update({ nom: v }).eq("id", moi.id); moi.nom = v; message("Nom enregistré."); } }));
  }
  m.append(c, el("h2", "", "Historique"));
  const h = await lire("historique", () => source.historique());
  for (const s of h.v) {
    const d = el("div", "ligne"), i = el("div", "info");
    i.append(el("div", "nom", titre(depuisId(s.id))), el("div", "sub", s.nb_comptes + "/" + s.nb_produits + " comptés · " + (s.nb_faits + s.veille_faits) + "/" + (s.nb_a_faire + s.veille_total) + " faites" + (s.tout_pret ? " · tout prêt" : "")));
    d.append(i, el("span", "", "›")); d.onclick = () => { cur = depuisId(s.id); manuel = true; aller("detail"); }; m.append(d);
  }
  m.append(el("p", "sub", "Notification absente ? Vérifiez : mode Concentration / Ne pas déranger, économie de batterie, notifications autorisées pour « Prépa 5 Av. », connexion internet. Le retrait du téléphone se fait sur la tablette."));
}

/* ---------- notifications ---------- */
const b64 = (s) => Uint8Array.from(atob((s + "=".repeat((4 - s.length % 4) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
function message(t) { const b = $("bandeau"); const x = el("div", "msg", t); b.append(x); setTimeout(() => x.remove(), 4000); }
async function activerNotifications() {
  try {
    // la permission est demandée directement après le toucher (obligatoire sur iPhone)
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { message("Notifications refusées. Autorisez-les dans les réglages du téléphone."); rendre(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.vapidPublique) }));
    await enregistrerAbonnement(sub);
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(CFG.supabaseUrl + "/functions/v1/notifier", { method: "POST", headers: { "Content-Type": "application/json", apikey: CFG.clePublique, Authorization: "Bearer " + session.access_token }, body: JSON.stringify({ mode: "test" }) });
    message(r.ok ? "Notification test envoyée : elle doit apparaître dans quelques secondes." : "Abonnement enregistré, mais l'envoi test a échoué.");
  } catch (e) { message("Impossible d'activer les notifications : " + (e.message || e)); }
  rendre();
}
async function enregistrerAbonnement(sub) {
  const j = sub.toJSON();
  const { error } = await sb.from("abonnements").insert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
  if (error && error.code !== "23505") throw error; // déjà enregistré : rien à faire
}

/* ---------- appairage et installation ---------- */
function vueInstaller(m) {
  m.append(el("h1", "", "Prépa 5 Avenues"));
  const c = el("div", "carte"), ol = el("ol", "etapes");
  c.append(el("p", "nom", "Installez d'abord l'application sur ce téléphone :"));
  if (ios()) for (const t of ["Touchez le bouton Partager (carré avec une flèche) en bas de Safari.", "Choisissez « Sur l'écran d'accueil », puis « Ajouter ».", "Fermez Safari et ouvrez l'icône « Prépa 5 Av. » sur l'écran d'accueil.", "Saisissez le code affiché sur la tablette dans l'application installée."]) ol.append(el("li", "", t));
  else for (const t of ["Dans Chrome, touchez ⋮ (en haut à droite).", "Choisissez « Ajouter à l'écran d'accueil » ou « Installer l'application ».", "Ouvrez l'icône « Prépa 5 Av. » sur l'écran d'accueil.", "Saisissez le code affiché sur la tablette."]) ol.append(el("li", "", t));
  c.append(ol);
  if (ios()) c.append(el("p", "sub", "iPhone : iOS 16.4 ou plus récent est nécessaire pour les notifications (Réglages > Général > Informations)."));
  else c.append(bouton("second", "Continuer dans le navigateur", () => { sessionStorage.setItem("sansInstall", "1"); demarrer(); }));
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
const VUES = { accueil: vueAccueil, fil: vueFil, detail: vueDetail, demain: vueDemain, plus: vuePlus };
let rendu = 0;
async function rendre() {
  const n = ++rendu, m = el("main"); m.id = "ecran";
  bandeau();
  document.querySelectorAll("nav button").forEach((b) => b.setAttribute("aria-current", b.dataset.v === vue));
  try { await VUES[vue](m); } catch (e) { m.append(el("div", "msg grave", "Données indisponibles : " + (e.message || e))); }
  if (n !== rendu) return; // un rendu plus récent a déjà eu lieu
  const garde = scrollY; $("ecran").replaceWith(m); scrollTo(0, garde);
}
function aller(v) { vue = v; scrollTo(0, 0); rendre(); }
let minuteur = null;
const plusTard = () => { clearTimeout(minuteur); minuteur = setTimeout(rendre, 250); };

function routeHash() {
  const m = /^#\/service\/(\d{4}-\d{2}-\d{2}-[12])$/.exec(location.hash);
  if (m) { cur = depuisId(m[1]); manuel = true; vue = "detail"; history.replaceState(null, "", location.pathname + location.search); }
}

async function demarrer() {
  routeHash();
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
      if (!s2 || e?.code === "42501") retire = true; // identité supprimée par la tablette
      else moi = relire("moi")?.v ?? null;         // simplement hors ligne
    }
    if (retire) { // téléphone retiré depuis la tablette
      await sb.auth.signOut().catch(() => {});
      m.replaceChildren(); vueAppairage(m, "Ce téléphone a été retiré. Demandez un nouveau code sur la tablette.");
      return;
    }
    if (moi) memo("moi", moi);
    sb.from("telephones").update({ derniere_visite: new Date().toISOString() }).eq("id", moi?.id).then(() => {}, () => {});
    sb.channel("cuisine")
      .on("postgres_changes", { event: "*", schema: "public", table: "services" }, plusTard)
      .on("postgres_changes", { event: "*", schema: "public", table: "lignes" }, plusTard)
      .on("postgres_changes", { event: "*", schema: "public", table: "extras" }, plusTard)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "evenements" }, plusTard)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tablette" }, plusTard)
      .subscribe((statut) => { const avant = enDirect; enDirect = statut === "SUBSCRIBED"; if (avant !== enDirect) rendre(); });
    // l'abonnement push existant est (ré)enregistré à chaque ouverture
    if ("Notification" in window && Notification.permission === "granted")
      navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => s && enregistrerAbonnement(s)).catch(() => {});
  }
  $("onglets").hidden = false;
  rendre();
}

document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => aller(b.dataset.v)));
addEventListener("hashchange", () => { routeHash(); rendre(); });
addEventListener("online", rendre); addEventListener("offline", () => bandeau());
document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("onglets").hidden) { if (!manuel) cur = serviceVise(new Date()); rendre(); } });
setInterval(() => { if (!$("onglets").hidden) { if (!manuel) cur = serviceVise(new Date()); bandeau(); if (!enDirect) rendre(); } }, 60000);
if ("serviceWorker" in navigator && !DEMO) navigator.serviceWorker.register("sw.js");
demarrer();
