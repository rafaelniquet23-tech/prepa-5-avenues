/* Écran de la tablette. Aucune donnée n'est gardée ici : tout passe par window.prepa (processus principal). */
import { serviceVise, suivant, precedent, bornes, titre, cibleDemain, depuisId } from "../shared/services.js";
import { preparation, besoin, aFaire, seuil, actifs, fmt, avec, val, bornesTexte, libelleExtra, duree, NOTES, lireNombre } from "../shared/logique.js";
import { modele, makePdf, htmlImpression } from "../shared/pdf.js";
import { hhmm } from "../shared/temps.js";

const P = window.prepa;
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function bouton(cls, text, fn) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }

let INIT, produits, regles, cur, manual = false, tab = "stock", svcEtat = null, statut = {}, histOpen = null, demainEtat = null;
const ctxCanvas = document.createElement("canvas").getContext("2d");
const mesure = (t, size) => { ctxCanvas.font = size + "px Helvetica, Arial, sans-serif"; return ctxCanvas.measureText(t).width; };

function toast(t, ms = 3500) { const x = el("div", "toast", t); document.body.append(x); setTimeout(() => x.remove(), ms); }
async function sur(fn, msg) { try { return await fn(); } catch (e) { toast((msg ? msg + " : " : "") + e.message, 5000); return undefined; } }

/* ---------- indicateur de synchronisation ---------- */
function afficherStatut(s) {
  statut = s || statut;
  const b = $("sync"), t = $("syncTxt");
  const envoi = statut.dernierEnvoi ? " · " + hhmm(statut.dernierEnvoi) : "";
  b.className = "sync";
  t.replaceChildren();
  if (!statut.configure) { b.classList.add("off"); t.append("Hors ligne" + (statut.attente ? " · En attente (" + statut.attente + ")" : ""), el("small", "", " · serveur non configuré")); }
  else if (statut.attente > 0) { b.classList.add(statut.etat === "synchronise" ? "attente" : "off"); t.append((statut.etat === "hors_ligne" ? "Hors ligne · " : "") + "En attente (" + statut.attente + ")", el("small", "", envoi ? " · dernier envoi" + envoi : "")); }
  else if (statut.etat === "synchronise") { b.classList.add("ok"); t.append("Synchronisé", el("small", "", envoi)); }
  else if (statut.etat === "deconnecte") { b.classList.add("off"); t.append("Hors ligne", el("small", "", " · reconnexion requise (Réglages)")); }
  else { b.classList.add("off"); t.append("Hors ligne", el("small", "", envoi ? " · dernier envoi" + envoi : "")); }
  const a = $("alertes"); a.replaceChildren();
  if (statut.decalageMs != null && Math.abs(statut.decalageMs) > statut.toleranceMs) {
    const m = Math.round(Math.abs(statut.decalageMs) / 60000);
    a.append(el("div", "msg grave", `Horloge de la tablette décalée de ${m} min (${statut.decalageMs > 0 ? "en retard" : "en avance"}) par rapport au serveur : les heures envoyées seront fausses. Corrigez l'heure de Windows (Paramètres > Heure et langue > Régler l'heure automatiquement).`));
  }
  if (statut.rejetes > 0) a.append(el("div", "msg", statut.rejetes + " action(s) refusée(s) par le serveur (conservées sur la tablette, voir Réglages)."));
}

/* ---------- pavé numérique intégré ---------- */
let pave = null;
function ouvrirPave(o) {
  // o = { titre, sous, valeur, pas, onValider(v|null), suivant?: () => void, mode: "stock"|"qte"|"pin", masque? }
  pave = Object.assign({ saisie: o.valeur == null ? "" : String(o.valeur).replace(".", ",") , neuf: true }, o);
  dessinerPave();
}
/* garde la ligne en cours de saisie visible au-dessus du pavé */
function aligner(row) {
  const h = $("pave").getBoundingClientRect().height;
  document.querySelector(".wrap").style.paddingBottom = h + 40 + "px";
  const haut = document.querySelector("header").getBoundingClientRect().bottom + 8;
  window.scrollBy(0, row.getBoundingClientRect().top - haut);
}
function fermerPave() {
  document.querySelector(".wrap").style.paddingBottom = ""; pave = null; $("pave").hidden = true; document.querySelectorAll(".valeur.actif").forEach((x) => x.classList.remove("actif")); }
function dessinerPave() {
  const box = $("pave"); box.hidden = false; box.replaceChildren();
  const p = pave, inner = el("div", "pave-in"), tete = el("div", "pave-tete"), info = el("div", "info");
  info.append(el("div", "nom", p.titre), el("div", "sub", p.sous || ""));
  const ecran = el("div", "pave-ecran" + (p.saisie ? "" : " vide"), p.saisie ? (p.masque ? "•".repeat(p.saisie.length) : p.saisie) : (p.mode === "stock" ? "non compté" : "—"));
  tete.append(info, ecran, bouton("second", "✕", fermerPave));
  const touches = el("div", "touches");
  const taper = (c) => { if (p.neuf) { p.saisie = ""; p.neuf = false; } if (c === "," && (p.saisie.includes(",") || p.mode === "pin")) return; if (p.saisie.length >= 8) return; p.saisie += c; dessinerPave(); };
  for (const c of ["7", "8", "9", "4", "5", "6", "1", "2", "3", ",", "0"]) touches.append(bouton("", c, () => taper(c)));
  touches.append(bouton("", "⌫", () => { p.neuf = false; p.saisie = p.saisie.slice(0, -1); dessinerPave(); }));
  const actions = el("div", "actions");
  const lu = () => lireNombre(p.saisie);
  if (p.pas) {
    const pas = (d) => { const v = lu() ?? 0; const n = Math.max(0, Math.round(((v ?? 0) + d) * 100) / 100); p.saisie = String(n).replace(".", ","); p.neuf = false; dessinerPave(); };
    actions.append(bouton("", "− " + fmt(p.pas), () => pas(-p.pas)), bouton("", "+ " + fmt(p.pas), () => pas(p.pas)));
  }
  if (p.mode === "stock") actions.append(bouton("large", "Non compté", () => { p.onValider(null); fermerPave(); }));
  const valider = (ensuite) => {
    if (p.mode === "pin") { const s = p.saisie; fermerPave(); p.onValider(s); return; }
    const v = lu();
    if (v === undefined) { toast("Saisissez un nombre."); return; }
    p.onValider(v); fermerPave(); if (ensuite) ensuite();
  };
  actions.append(bouton("ok large", "Valider", () => valider()));
  if (p.suivant) actions.append(bouton("ok large", "Valider et suivant ›", () => valider(p.suivant)));
  inner.append(tete, touches, actions); box.append(inner);
}
function demanderPin(titreTxt) {
  return new Promise((ok) => ouvrirPave({ titre: titreTxt, sous: "Code PIN de la tablette", mode: "pin", masque: true, onValider: ok }));
}

/* ---------- navigation entre services ---------- */
function rendreEntete() {
  const b = bornes(new Date(), regles);
  $("svcName").textContent = titre(cur);
  $("svcLabel").textContent = cur.id === b.vise ? "Pour le service suivant" : cur.id < b.vise ? "Service passé" : "Service à venir";
  $("auto").hidden = cur.id === b.vise || ["demain", "hist", "reglages"].includes(tab);
  $("prev").disabled = cur.id <= b.min; $("next").disabled = cur.id >= b.max;
  $("svcBar").style.display = ["demain", "hist", "reglages"].includes(tab) ? "none" : "flex";
  document.querySelectorAll("nav button").forEach((x) => x.setAttribute("aria-selected", x.dataset.tab === tab));
}
async function choisir(x, estManuel) {
  cur = x; manual = estManuel; fermerPave();
  svcEtat = await P.service(cur.id);
  rendre();
}
function vide(id) { const x = depuisId(id); return { id, date: x.date, s: x.s, notes: {}, lignes: {}, extras: {} }; }

async function agir(action) {
  const r = await sur(() => P.action(action), "Non enregistré");
  if (!r) return;
  if (action.service_id === cur.id) svcEtat = r.service;
  if (demainEtat && action.service_id === demainEtat.id) demainEtat = r.service;
}

/* ---------- 1. Stock ---------- */
function vueStock(m) {
  const s = svcEtat || vide(cur.id), liste = actifs(produits, cur);
  const p = preparation(s, produits, cur);
  m.append(el("p", "compteur", p.comptes + " / " + liste.length + " produits comptés" + (p.manquants.length ? " · " + p.manquants.length + " non compté(s)" : "")));
  let rayon = null, grille = null;
  const ordre = liste.map((x) => x.id);
  for (const prod of liste) {
    if (prod.rayon !== rayon) { rayon = prod.rayon; m.append(el("h2", "", rayon)); grille = el("div", "grille deux"); m.append(grille); }
    const t = seuil(prod, cur), l = s.lignes[prod.id], stock = typeof l?.stock === "number" ? l.stock : null;
    const bas = besoin(Object.assign({ stock }, t));
    const r = el("div", "row" + (bas ? " low" : "") + (stock === null ? " nc" : "")); r.dataset.pid = prod.id;
    const info = el("div", "info");
    info.append(el("div", "nom", prod.nom), el("div", "sub", prod.unite + (prod.note ? " · " + prod.note : "")), el("div", "sub", bornesTexte(Object.assign({ unite: prod.unite }, t))));
    const ouvrir = () => {
      r.querySelector(".valeur").classList.add("actif");
      const i = ordre.indexOf(prod.id), apres = ordre[i + 1];
      ouvrirPave({ titre: prod.nom, sous: prod.unite + " · " + bornesTexte(Object.assign({ unite: prod.unite }, t)), valeur: stock, pas: prod.pas, mode: "stock",
        onValider: (v) => agir({ type: "stock", service_id: cur.id, pid: prod.id, stock: v }).then(rendre),
        suivant: apres ? () => setTimeout(() => document.querySelector(`.row[data-pid="${apres}"] .valeur`)?.click(), 60) : null });
      aligner(r);
    };
    const bump = (d) => { const n = Math.max(0, Math.round(((stock ?? 0) + (stock == null && d > 0 ? 0 : d)) * 100) / 100); agir({ type: "stock", service_id: cur.id, pid: prod.id, stock: n }).then(rendre); };
    const st = el("div", "step");
    st.append(bouton("", "−", () => bump(-prod.pas)), bouton("valeur", stock === null ? "?" : fmt(stock), ouvrir), bouton("", "+", () => bump(prod.pas)));
    st.children[0].setAttribute("aria-label", "Retirer " + fmt(prod.pas)); st.children[2].setAttribute("aria-label", "Ajouter " + fmt(prod.pas));
    r.append(info, st); grille.append(r);
  }
  m.append(bouton("primary", "Voir la liste à préparer", () => montrer("prep")));
}

/* ---------- 2. À préparer ---------- */
function ligneCoche(texte, sousLignes, fait, heure, qte, onChange, lectureSeule) {
  const r = el("label", "row" + (fait ? " done" : "")), c = el("div", "coche", fait ? "✓" : ""), info = el("div", "info");
  info.append(el("div", "nom", texte));
  for (const s of sousLignes) if (s) info.append(el("div", "sub", s));
  if (fait && heure) info.append(el("div", "heure", "Fait à " + heure));
  r.append(c, info); if (qte) r.append(el("div", "qty", qte));
  if (!lectureSeule) { r.setAttribute("role", "checkbox"); r.setAttribute("aria-checked", fait); r.onclick = () => onChange(!fait); }
  return r;
}
function listePrep(m, s, svc, lectureSeule) {
  const p = preparation(s, produits, svc);
  if (p.veille.length) {
    m.append(el("h2", "", "Prévu la veille (" + p.veilleFaits + " / " + p.veille.length + " fait)"));
    const g = el("div", "grille");
    for (const x of p.veille) g.append(ligneCoche(libelleExtra(x), [], x.fait, x.fait_at && hhmm(x.fait_at), "", (v) => agir({ type: "veille_fait", service_id: svc.id, xid: x.id, fait: v }).then(rendre), lectureSeule));
    m.append(g, el("h2", "", "D'après le stock"));
  }
  if (p.manquants.length) m.append(el("div", "msg grave", p.manquants.length + " produit(s) non compté(s), absent(s) de la liste : " + p.manquants.join(", ") + "."));
  const total = p.todo.length + p.veille.length, faits = p.faits + p.veilleFaits;
  if (total) {
    const bar = el("div", "bar"), i = el("i"); i.style.width = (100 * faits / total) + "%"; bar.append(i);
    m.append(bar, el("p", "compteur", faits + " / " + total + " faite(s) · temps prévu restant : " + duree(p.tempsRestant) + (p.horsDuree ? " (hors produits sans durée)" : "")));
  }
  const g = el("div", "grille");
  for (const l of p.todo) {
    const a = aFaire(l);
    const sous = [a.soit ? "soit " + a.soit + " · manque " + avec(a.q, l.unite) + " pour le maxi" : "",
      "Stock " + val(l.stock, l.unite) + " · " + bornesTexte(l).toLowerCase(),
      l.duree ? "⏱ " + l.duree + " min" + (l.bloc ? " pour tout le bloc " + l.bloc : "") : "Hors planning"];
    g.append(ligneCoche(l.nom, sous, l.fait, l.fait_at && hhmm(l.fait_at), a.grand, (v) => agir({ type: "fait", service_id: svc.id, pid: l.pid, fait: v }).then(rendre), lectureSeule));
  }
  m.append(g);
  if (!p.todo.length) m.append(el("div", "empty", p.manquants.length ? "Rien à préparer parmi les produits comptés." : p.total ? "Tout est au niveau : rien à préparer." : "Aucun produit pour ce service."));
  if (p.toutPret && total) m.append(el("div", "msg", "✓ Tout est prêt."));
  return p;
}
const minuteursNotes = {};
function vuePrep(m) {
  const s = svcEtat || vide(cur.id);
  listePrep(m, s, cur, false);
  m.append(el("h2", "", "À noter pour ce service"));
  const box = el("div", "card");
  for (const [f, nom] of Object.entries(NOTES)) {
    const lab = el("label", "note", nom), t = el("textarea"); t.rows = 2; t.maxLength = 300; t.value = s.notes?.[f] || "";
    const svcId = cur.id;
    const commit = () => { clearTimeout(minuteursNotes[f]); agir({ type: "note", service_id: svcId, champ: f, texte: t.value.trim() }); };
    t.oninput = () => { clearTimeout(minuteursNotes[f]); minuteursNotes[f] = setTimeout(commit, 900); };
    t.onblur = commit;
    lab.append(t); box.append(lab);
  }
  m.append(box, boutonsDocument(s));
}
function boutonsDocument(s) {
  const b = el("div", "boutons");
  b.append(bouton("primary", "Enregistrer en PDF", async () => {
    const mo = modele(s, produits, s.id), x = depuisId(s.id);
    const f = await sur(() => P.enregistrerPdf("prepa-5-avenues_" + x.date + "_" + x.s + ".pdf", makePdf(mo, mesure)), "PDF");
    if (f) toast("PDF enregistré : " + f);
  }), bouton("primary", "Imprimer", () => sur(() => P.imprimer(htmlImpression(modele(s, produits, s.id))), "Impression")));
  return b;
}

/* ---------- 3. Demain ---------- */
let demainChoix = { pid: "", qte: null };
async function vueDemain(m) {
  const cible = cibleDemain(new Date());
  if (!demainEtat || demainEtat.id !== cible.id) demainEtat = (await P.service(cible.id)) || vide(cible.id);
  m.append(el("h2", "", "Pour demain : " + titre(cible)));
  const f1 = el("div", "card"), sel = el("select");
  sel.setAttribute("aria-label", "Produit");
  const o0 = el("option", "", "Choisir un produit…"); o0.value = ""; sel.append(o0);
  let rayon = null, g = null;
  for (const p of produits) { if (p.rayon !== rayon) { rayon = p.rayon; g = el("optgroup"); g.label = rayon; sel.append(g); } const o = el("option", "", p.nom + " (" + p.unite + ")"); o.value = p.id; g.append(o); }
  sel.value = demainChoix.pid; sel.onchange = () => { demainChoix.pid = sel.value; };
  const q = el("button", "champ-qte" + (demainChoix.qte != null ? " rempli" : ""), demainChoix.qte != null ? "Quantité : " + fmt(demainChoix.qte) : "Quantité (facultatif)");
  q.type = "button";
  q.onclick = () => { const p = produits.find((x) => x.id === sel.value); ouvrirPave({ titre: "Quantité pour demain", sous: p ? p.nom + " (" + p.unite + ")" : "", valeur: demainChoix.qte, mode: "qte", pas: p?.pas, onValider: (v) => { demainChoix.qte = v; rendre(); } }); };
  f1.append(sel, q, bouton("primary", "Ajouter ce produit", async () => {
    if (!sel.value) { toast("Choisissez un produit."); return; }
    await agir({ type: "demain_ajout", service_id: cible.id, pid: sel.value, qte: demainChoix.qte });
    demainChoix = { pid: "", qte: null }; rendre();
  }));
  const f2 = el("div", "card"), t = el("input"); t.type = "text"; t.maxLength = 200; t.placeholder = "Autre préparation (texte libre)"; t.setAttribute("aria-label", "Autre préparation");
  f2.append(t, bouton("primary", "Ajouter cette ligne", async () => { const v = t.value.trim(); if (!v) return; await agir({ type: "demain_ajout", service_id: cible.id, texte: v }); rendre(); }));
  m.append(f1, f2, el("h2", "", "Noté pour demain"));
  const l = preparation(demainEtat, produits, cible).veille;
  if (!l.length) m.append(el("div", "empty", "Rien de noté pour le moment."));
  const grille = el("div", "grille");
  for (const x of l) {
    const r = el("div", "row"), info = el("div", "info");
    info.append(el("div", "nom", libelleExtra(x)), el("div", "sub", "Noté à " + hhmm(x.note_at)));
    const del = bouton("second danger", "Retirer", () => {
      if (del.dataset.sur) { agir({ type: "demain_retrait", service_id: cible.id, xid: x.id }).then(rendre); return; }
      del.dataset.sur = "1"; del.textContent = "Confirmer le retrait ?"; setTimeout(() => { if (del.isConnected) { delete del.dataset.sur; del.textContent = "Retirer"; } }, 4000);
    });
    r.append(info, del); grille.append(r);
  }
  m.append(grille);
}

/* ---------- Historique ---------- */
async function vueHist(m) {
  if (!histOpen) {
    const l = await P.historique();
    if (!l.length) { m.append(el("div", "empty", "Aucun service enregistré pour le moment.")); return; }
    const g = el("div", "grille");
    for (const h of l) {
      const r = h.resume, b = el("button", "row hist");
      const info = el("div", "info"); info.append(el("div", "nom", titre(depuisId(h.id))), el("div", "sub", `${r.nb_comptes}/${r.nb_produits} comptés · ${r.nb_faits + r.veille_faits}/${r.nb_a_faire + r.veille_total} faites`));
      b.append(info, el("span", "", "›")); b.onclick = () => { histOpen = h.id; rendre(); }; g.append(b);
    }
    m.append(g); return;
  }
  const s = await P.service(histOpen), svc = depuisId(histOpen);
  m.append(bouton("second", "‹ Tous les services", () => { histOpen = null; rendre(); }), el("h2", "", titre(svc)));
  listePrep(m, s, svc, true);
  const notes = Object.entries(NOTES).filter(([f]) => s.notes?.[f]);
  if (notes.length) { m.append(el("h2", "", "Notes du service")); for (const [f, nom] of notes) { const r = el("div", "row"), i = el("div", "info"); i.append(el("div", "sub", nom), el("div", "nom", s.notes[f])); r.append(i); m.append(r); } }
  m.append(boutonsDocument(s));
  const comptes = Object.values(s.lignes).filter((l) => typeof l.stock === "number").sort((a, b) => a.ordre - b.ordre);
  m.append(el("h2", "", "Stock compté (" + comptes.length + ")"));
  for (const l of comptes) { const r = el("div", "row"), i = el("div", "info"); i.append(el("div", "nom", l.nom), el("div", "sub", bornesTexte(l))); r.append(i, el("div", "qty", avec(l.stock, l.unite))); m.append(r); }
}

/* ---------- Réglages (code PIN) ---------- */
function boite(titreTxt, contenu, boutons = []) {
  const v = el("div", "voile"), b = el("div", "boite");
  b.append(el("h3", "", titreTxt), ...contenu);
  const z = el("div", "boutons"); z.append(...boutons, bouton("second", "Fermer", () => v.remove())); b.append(z);
  v.append(b); document.body.append(v); return v;
}
async function ouvrirReglages() {
  if (!INIT.pinDefini) { if (await choisirPin()) { tab = "reglages"; rendre(); } return; }
  const pin = await demanderPin("Réglages");
  if (!pin) return;
  try { await P.verifierPin(pin); } catch { toast("Code incorrect."); return; }
  tab = "reglages"; rendre();
}
async function choisirPin(ancien) {
  const a = await demanderPin("Choisissez un code PIN (4 à 8 chiffres)");
  if (!a) return;
  const b = await demanderPin("Retapez le code PIN");
  if (a !== b) { toast("Les deux codes sont différents."); return; }
  try { await P.definirPin(ancien || "", a); INIT.pinDefini = true; toast("Code PIN enregistré."); return true; } catch (e) { toast(e.message); return false; }
}
async function vueReglages(m) {
  const infos = await P.infos(), s = await P.statut();
  m.append(bouton("second", "‹ Verrouiller et revenir", async () => { await P.verrouiller(); tab = "stock"; rendre(); }));
  // Serveur
  const c1 = el("div", "card"); c1.append(el("h2", "", "Serveur"));
  if (!s.configure) c1.append(el("p", "", "Serveur non configuré : l'application fonctionne hors ligne (voir README)."));
  else if (!s.connecte) {
    const mdp = el("input"); mdp.type = "password"; mdp.placeholder = "Mot de passe du compte tablette"; mdp.autocomplete = "off";
    c1.append(el("p", "", "Connexion du compte tablette (une seule fois)."), mdp, bouton("primary", "Se connecter", async () => {
      try { await P.connexion(mdp.value); mdp.value = ""; toast("Tablette connectée."); rendre(); }
      catch { toast("Connexion refusée : vérifiez le mot de passe et la connexion internet.", 5000); }
    }));
  } else c1.append(el("p", "", "Connecté. " + (s.dernierSignal ? "Dernier signal de vie : " + hhmm(s.dernierSignal) + "." : "")), bouton("second", "Synchroniser maintenant", () => P.synchroniser()), bouton("second danger", "Déconnecter la tablette", async () => { await sur(() => P.deconnexion()); rendre(); }));
  // Téléphones
  const c2 = el("div", "card"); c2.append(el("h2", "", "Téléphones reliés"));
  if (s.configure && s.connecte) {
    c2.append(bouton("primary", "Ajouter un téléphone", ajouterTelephone));
    const liste = el("div", "grille"); c2.append(liste);
    sur(() => P.telephones(), "Téléphones").then((tels) => {
      if (!tels) return;
      if (!tels.length) liste.append(el("p", "sub", "Aucun téléphone relié."));
      for (const t of tels) {
        const r = el("div", "row"), i = el("div", "info");
        i.append(el("div", "nom", t.nom), el("div", "sub", "Dernière visite : " + (t.derniere_visite ? new Date(t.derniere_visite).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "jamais") + " · " + (t.mode === "alertes" ? "alertes seulement" : "tout")));
        const del = bouton("second danger", "Retirer", async () => {
          if (!del.dataset.sur) { del.dataset.sur = 1; del.textContent = "Confirmer ?"; return; }
          await sur(() => P.retirerTelephone(t.id), "Retrait"); rendre();
        });
        r.append(i, del); liste.append(r);
      }
    });
  } else c2.append(el("p", "sub", "Connectez d'abord la tablette au serveur."));
  // Écran et démarrage
  const c3 = el("div", "card"); c3.append(el("h2", "", "Écran et démarrage"));
  c3.append(el("p", "sub", `Plein écran : ${infos.pleinEcran ? "oui" : "non"} · Lancement au démarrage de Windows : ${infos.demarrageAuto ? "oui" : "non"} · Veille empêchée : ${infos.veilleBloquee ? "oui (sur secteur)" : "non (sur batterie)"}`));
  const z3 = el("div", "boutons");
  z3.append(bouton("second", infos.pleinEcran ? "Quitter le plein écran" : "Passer en plein écran", async () => { await P.pleinEcran(!infos.pleinEcran); rendre(); }),
    bouton("second", infos.demarrageAuto ? "Désactiver le lancement auto" : "Activer le lancement auto", async () => { await sur(() => P.demarrageAuto(!infos.demarrageAuto)); rendre(); }));
  c3.append(z3);
  // Sauvegarde
  const c4 = el("div", "card"); c4.append(el("h2", "", "Sauvegarde"));
  const z4 = el("div", "boutons");
  z4.append(bouton("second", "Exporter une sauvegarde", async () => { const f = await sur(() => P.exporter(), "Export"); if (f) toast("Sauvegarde enregistrée : " + f); }),
    bouton("second", "Importer une sauvegarde", async () => { const n = await sur(() => P.importer(), "Import"); if (n) toast(n + " service(s) importé(s)."); }),
    bouton("second", "Récupérer depuis le serveur", async () => { const n = await sur(() => P.recupererServeur(), "Récupération"); if (n !== undefined) toast(n + " service(s) récupéré(s)."); }));
  c4.append(z4);
  // Code PIN, infos, quitter
  const c5 = el("div", "card"); c5.append(el("h2", "", "Tablette"));
  c5.append(el("p", "sub", `Version ${infos.version} · Electron ${infos.electron} · Mémoire utilisée ${infos.memoireMo} Mo · En attente d'envoi : ${s.attente} · Refusées : ${s.rejetes} · Données : ${infos.dossier}`));
  const z5 = el("div", "boutons");
  z5.append(bouton("second", "Changer le code PIN", async () => { const ancien = await demanderPin("Code PIN actuel"); if (ancien) await choisirPin(ancien); }),
    bouton("second danger", "Quitter l'application", async () => { const pin = await demanderPin("Quitter : code PIN"); if (pin) sur(() => P.quitter(pin)); }));
  c5.append(z5);
  m.append(c1, c2, c3, c4, c5);
}
async function ajouterTelephone() {
  const r = await sur(() => P.creerCode(), "Code");
  if (!r) return;
  const qr = el("div", "qr");
  try { const q = window.qrcode(0, "M"); q.addData(r.urlPwa || ""); q.make(); qr.innerHTML = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch { qr.textContent = r.urlPwa; }
  const reste = el("p", "compteur");
  const v = boite("Ajouter un téléphone", [
    el("p", "", "1. Scannez ce QR code avec l'appareil photo du téléphone."), qr, el("p", "sub", r.urlPwa || ""),
    el("p", "", "2. Ajoutez la page à l'écran d'accueil, ouvrez l'icône, puis saisissez ce code :"),
    el("div", "code", r.code.slice(0, 4) + " " + r.code.slice(4)), reste, el("p", "sub", "Le code ne sert qu'une fois.")]);
  const fin = Date.parse(r.expire_at);
  const tic = () => { const s = Math.max(0, Math.round((fin - Date.now()) / 1000)); reste.textContent = s ? "Valable encore " + Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") : "Code expiré : fermez et recommencez."; if (s && v.isConnected) setTimeout(tic, 1000); };
  tic();
}

/* ---------- rendu ---------- */
async function rendre() {
  rendreEntete();
  const m = $("main"), garde = window.scrollY;
  const nouveau = document.createElement("main"); nouveau.id = "main";
  if (tab === "stock") vueStock(nouveau);
  else if (tab === "prep") vuePrep(nouveau);
  else if (tab === "demain") await vueDemain(nouveau);
  else if (tab === "hist") await vueHist(nouveau);
  else if (tab === "reglages") await vueReglages(nouveau);
  // ne pas écraser une note en cours de saisie
  if (document.activeElement && m.contains(document.activeElement) && document.activeElement.matches("textarea, input[type=text], input[type=password]")) return;
  m.replaceWith(nouveau); window.scrollTo(0, garde);
}
function montrer(t) { fermerPave(); tab = t; histOpen = null; rendre().then(() => window.scrollTo(0, 0)); }

async function tic() {
  const up = serviceVise(new Date(), regles);
  const enSaisie = !$("pave").hidden || (document.activeElement && document.activeElement.matches("textarea, input"));
  if (!manual && up.id !== cur.id && !enSaisie) await choisir(up, false);
  else rendreEntete();
  afficherStatut();
}

(async () => {
  INIT = await P.init();
  produits = INIT.produits; regles = { basculeMidi: INIT.services.basculeMidi, basculeSoir: INIT.services.basculeSoir, joursSoir: INIT.services.joursSoir };
  cur = serviceVise(new Date(), regles);
  afficherStatut(INIT.statut);
  P.surStatut(afficherStatut);
  P.surSortieRefusee(() => toast("Pour quitter : Réglages ⚙ > Quitter l'application (code PIN).", 5000));
  $("prev").onclick = () => { const x = precedent(cur, regles); choisir(x, x.id !== serviceVise(new Date(), regles).id); };
  $("next").onclick = () => { const x = suivant(cur, regles); choisir(x, x.id !== serviceVise(new Date(), regles).id); };
  $("auto").onclick = () => choisir(serviceVise(new Date(), regles), false);
  $("gear").onclick = ouvrirReglages;
  document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => montrer(b.dataset.tab)));
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  await choisir(cur, false);
  if (!INIT.pinDefini) setTimeout(() => toast("Première utilisation : choisissez un code PIN dans Réglages ⚙.", 6000), 800);
  setInterval(tic, 30000);
})();
