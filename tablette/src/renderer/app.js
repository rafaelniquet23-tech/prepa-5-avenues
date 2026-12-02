/* Écran de la tablette. Aucune donnée n'est gardée ici : tout passe par window.prepa (processus principal). */
import { listeMatin, inventaireVue, menuVue } from "../shared/vues.js";
import { LIBELLE_MENU } from "../shared/modele.js";
import { fmt, avec, lireNombre } from "../shared/nombres.js";
import { aujourdhui, demain } from "../shared/jour.js";
import { hhmm, dateLongue, ajouterJours } from "../shared/temps.js";
import { modele, makePdf, htmlImpression } from "../shared/pdf.js";

const P = window.prepa;
const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function bouton(cls, text, fn) { const b = el("button", cls, text); b.type = "button"; b.onclick = fn; return b; }

let INIT, produits, tab = "matin", statut = {};
let jourMatin, jourLendemain;              // dates (AAAA-MM-JJ) des onglets Matin et Lendemain
const etats = {};                          // cache des journées { date → état }
let histOpen = null;
const videJour = (d) => ({ date: d, preps: {}, inv: {}, menu: { at: {} } });
const dateActive = () => tab === "lendemain" ? jourLendemain : tab === "matin" ? jourMatin : aujourdhui(new Date());

function toast(t, ms = 3500) { const x = el("div", "toast", t); document.body.append(x); setTimeout(() => x.remove(), ms); }
async function sur(fn, msg) { try { return await fn(); } catch (e) { toast((msg ? msg + " : " : "") + e.message, 5000); return undefined; } }

/* ---------- indicateur de synchronisation ---------- */
function afficherStatut(s) {
  statut = s || statut;
  const b = $("sync"), t = $("syncTxt");
  const envoi = statut.dernierEnvoi ? " · " + hhmm(statut.dernierEnvoi) : "";
  b.className = "sync"; t.replaceChildren();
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
function ouvrirPave(o) { pave = Object.assign({ saisie: o.valeur == null ? "" : String(o.valeur).replace(".", ","), neuf: true }, o); dessinerPave(); }
function aligner(row) {
  const h = $("pave").getBoundingClientRect().height;
  document.querySelector(".wrap").style.paddingBottom = h + 40 + "px";
  const haut = document.querySelector("header").getBoundingClientRect().bottom + 8;
  window.scrollBy(0, row.getBoundingClientRect().top - haut);
}
function fermerPave() { document.querySelector(".wrap").style.paddingBottom = ""; pave = null; $("pave").hidden = true; document.querySelectorAll(".valeur.actif").forEach((x) => x.classList.remove("actif")); }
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
function demanderPin(titreTxt) { return new Promise((ok) => ouvrirPave({ titre: titreTxt, sous: "Code PIN de la tablette", mode: "pin", masque: true, onValider: ok })); }

/* ---------- en-tête et navigation entre jours ---------- */
function rendreEntete() {
  const navDate = tab === "matin" || tab === "lendemain";
  $("svcBar").style.display = ["hist", "reglages"].includes(tab) ? "none" : "flex";
  const d = dateActive();
  $("svcName").textContent = dateLongue(d);
  $("svcLabel").textContent = tab === "lendemain" ? "À préparer pour ce matin-là" : tab === "matin" ? "Liste du matin" : tab === "inventaire" ? "Inventaire du jour" : "Menu du jour";
  $("prev").style.visibility = $("next").style.visibility = navDate ? "visible" : "hidden";
  const defaut = tab === "lendemain" ? demain(new Date()) : aujourdhui(new Date());
  $("auto").hidden = !navDate || d === defaut;
  $("auto").textContent = tab === "lendemain" ? "Revenir à demain" : "Revenir à aujourd'hui";
  document.querySelectorAll("nav button").forEach((x) => x.setAttribute("aria-selected", x.dataset.tab === tab));
}
function decaler(n) {
  if (tab === "matin") jourMatin = ajouterJours(jourMatin, n);
  else if (tab === "lendemain") jourLendemain = ajouterJours(jourLendemain, n);
  rendre();
}

async function agir(action) {
  const r = await sur(() => P.action(action), "Non enregistré");
  if (r && r.jour) etats[action.jour] = r.jour;
  return r;
}

/* ---------- lignes à cocher ---------- */
function ligneCoche(texte, sousLignes, fait, heure, qte, onChange, lectureSeule) {
  const r = el("label", "row" + (fait ? " done" : "")), c = el("div", "coche", fait ? "✓" : ""), info = el("div", "info");
  info.append(el("div", "nom", texte));
  for (const s of sousLignes) if (s) info.append(el("div", "sub", s));
  if (fait && heure) info.append(el("div", "heure", "Fait à " + heure));
  r.append(c, info); if (qte) r.append(el("div", "qty", qte));
  if (!lectureSeule) { r.setAttribute("role", "checkbox"); r.setAttribute("aria-checked", fait); r.onclick = () => onChange(!fait); }
  return r;
}

/* ---------- 1. Matin (liste à préparer, décidée la veille) ---------- */
function vueMatin(m, date, lectureSeule) {
  const v = listeMatin(etats[date], produits);
  if (!v.total) { m.append(el("div", "empty", "Rien de prévu pour ce matin. La liste se prépare la veille dans l'onglet « Lendemain ».")); return; }
  const bar = el("div", "bar"), i = el("i"); i.style.width = (100 * v.faits / v.total) + "%"; bar.append(i);
  m.append(bar, el("p", "compteur", v.faits + " / " + v.total + " faite(s) · temps prévu restant : " + dureeTxt(v.minutes) + (v.horsDuree ? " (hors lignes sans durée)" : "")));
  const g = el("div", "grille");
  for (const it of v.items) {
    const sous = [it.duree ? "⏱ " + it.duree + " min" + (it.bloc ? " pour tout le bloc " + it.bloc : "") : ""];
    const q = typeof it.qte === "number" ? avec(it.qte, it.unite) : "";
    g.append(ligneCoche(it.texte, sous, it.fait, it.fait_at && hhmm(it.fait_at), q, (val) => agir({ type: "prepa_fait", jour: date, iid: it.id, fait: val }).then(rendre), lectureSeule));
  }
  m.append(g);
  if (v.toutPret) m.append(el("div", "msg", "✓ Tout est prêt."));
  if (!lectureSeule) m.append(boutonsDocument(date));
}
const dureeTxt = (mn) => (mn >= 60 ? Math.floor(mn / 60) + " h " + String(mn % 60).padStart(2, "0") : mn + " min");

function boutonsDocument(date) {
  const b = el("div", "boutons");
  const mo = () => modele(etats[date], produits, date);
  b.append(bouton("primary", "Enregistrer en PDF", async () => {
    const f = await sur(() => P.enregistrerPdf("prepas_" + date + ".pdf", makePdf(mo(), mesure)), "PDF");
    if (f) toast("PDF enregistré : " + f);
  }), bouton("primary", "Imprimer", () => sur(() => P.imprimer(htmlImpression(mo())), "Impression")));
  return b;
}
const ctxCanvas = document.createElement("canvas").getContext("2d");
const mesure = (t, size) => { ctxCanvas.font = size + "px Helvetica, Arial, sans-serif"; return ctxCanvas.measureText(t).width; };

/* ---------- 2. Lendemain (composer la liste) ---------- */
let choix = { pid: "", qte: null };
function vueLendemain(m, date) {
  const f1 = el("div", "card"), sel = el("select");
  sel.setAttribute("aria-label", "Produit");
  const o0 = el("option", "", "Choisir un produit…"); o0.value = ""; sel.append(o0);
  let rayon = null, g = null;
  for (const p of produits) { if (p.rayon !== rayon) { rayon = p.rayon; g = el("optgroup"); g.label = rayon; sel.append(g); } const o = el("option", "", p.nom + " (" + p.unite + ")"); o.value = p.id; g.append(o); }
  sel.value = choix.pid; sel.onchange = () => { choix.pid = sel.value; };
  const q = el("button", "champ-qte" + (choix.qte != null ? " rempli" : ""), choix.qte != null ? "Quantité : " + fmt(choix.qte) : "Quantité (facultatif)");
  q.type = "button";
  q.onclick = () => { const p = produits.find((x) => x.id === sel.value); ouvrirPave({ titre: "Quantité", sous: p ? p.nom + " (" + p.unite + ")" : "", valeur: choix.qte, mode: "qte", pas: p?.pas, onValider: (v) => { choix.qte = v; rendre(); } }); };
  f1.append(sel, q, bouton("primary", "Ajouter ce produit", async () => {
    if (!sel.value) { toast("Choisissez un produit."); return; }
    await agir({ type: "prepa_ajout", jour: date, pid: sel.value, qte: choix.qte });
    choix = { pid: "", qte: null }; rendre();
  }));
  const f2 = el("div", "card"), t = el("input"); t.type = "text"; t.maxLength = 200; t.placeholder = "Autre préparation (texte libre)"; t.setAttribute("aria-label", "Autre préparation");
  f2.append(t, bouton("primary", "Ajouter cette ligne", async () => { const val = t.value.trim(); if (!val) return; await agir({ type: "prepa_ajout", jour: date, texte: val }); rendre(); }));
  m.append(f1, f2, el("h2", "", "À préparer ce matin-là"));
  const v = listeMatin(etats[date], produits);
  if (!v.items.length) { m.append(el("div", "empty", "Rien pour le moment.")); return; }
  const grille = el("div", "grille");
  for (const it of v.items) {
    const r = el("div", "row"), info = el("div", "info");
    info.append(el("div", "nom", it.texte + (typeof it.qte === "number" ? " — " + avec(it.qte, it.unite) : "")));
    const del = bouton("second danger", "Retirer", () => {
      if (del.dataset.sur) { agir({ type: "prepa_retrait", jour: date, iid: it.id }).then(rendre); return; }
      del.dataset.sur = "1"; del.textContent = "Confirmer le retrait ?"; setTimeout(() => { if (del.isConnected) { delete del.dataset.sur; del.textContent = "Retirer"; } }, 4000);
    });
    r.append(info, del); grille.append(r);
  }
  m.append(grille);
}

/* ---------- 3. Inventaire ---------- */
function vueInventaire(m, date) {
  const v = inventaireVue(etats[date], produits);
  m.append(el("p", "compteur", v.comptes + " / " + v.total + " produits comptés"));
  let rayon = null, grille = null;
  const ids = produits.map((p) => p.id);
  for (const prod of produits) {
    if (prod.rayon !== rayon) { rayon = prod.rayon; m.append(el("h2", "", rayon)); grille = el("div", "grille deux"); m.append(grille); }
    const valeur = v.lignes.find((l) => l.pid === prod.id)?.valeur ?? null;
    const r = el("div", "row" + (valeur === null ? " nc" : "")); r.dataset.pid = prod.id;
    const info = el("div", "info");
    info.append(el("div", "nom", prod.nom), el("div", "sub", prod.unite + (prod.note ? " · " + prod.note : "")));
    const ouvrir = () => {
      r.querySelector(".valeur").classList.add("actif");
      const i = ids.indexOf(prod.id), apres = ids[i + 1];
      ouvrirPave({ titre: prod.nom, sous: prod.unite, valeur, pas: prod.pas, mode: "stock",
        onValider: (val) => agir({ type: "inv_valeur", jour: date, pid: prod.id, valeur: val }).then(rendre),
        suivant: apres ? () => setTimeout(() => document.querySelector(`.row[data-pid="${apres}"] .valeur`)?.click(), 60) : null });
      aligner(r);
    };
    const bump = (d) => { const n = Math.max(0, Math.round(((valeur ?? 0) + (valeur == null && d > 0 ? 0 : d)) * 100) / 100); agir({ type: "inv_valeur", jour: date, pid: prod.id, valeur: n }).then(rendre); };
    const st = el("div", "step");
    st.append(bouton("", "−", () => bump(-prod.pas)), bouton("valeur", valeur === null ? "?" : fmt(valeur), ouvrir), bouton("", "+", () => bump(prod.pas)));
    r.append(info, st); grille.append(r);
  }
}

/* ---------- 4. Menu ---------- */
const minuteursMenu = {};
function vueMenu(m, date) {
  const mv = menuVue(etats[date]);
  const box = el("div", "card");
  for (const champ of ["entree", "plat", "dessert", "commentaire"]) {
    const lab = el("label", "note", LIBELLE_MENU[champ]), t = el("textarea"); t.rows = champ === "commentaire" ? 3 : 2; t.maxLength = 500; t.value = mv[champ] || "";
    t.placeholder = champ === "commentaire" ? "Remarque (facultatif)" : "Laisser vide si rien";
    const commit = () => { clearTimeout(minuteursMenu[champ]); agir({ type: "menu_champ", jour: date, champ, texte: t.value.trim() }); };
    t.oninput = () => { clearTimeout(minuteursMenu[champ]); minuteursMenu[champ] = setTimeout(commit, 900); };
    t.onblur = commit;
    lab.append(t); box.append(lab);
  }
  m.append(box, el("p", "sub", "Un mail du menu part automatiquement 3 min après la dernière modification (si des destinataires sont configurés)."));
}

/* ---------- Historique ---------- */
async function vueHist(m) {
  if (!histOpen) {
    const l = await P.historique();
    if (!l.length) { m.append(el("div", "empty", "Aucune journée enregistrée pour le moment.")); return; }
    const g = el("div", "grille");
    for (const h of l) {
      const r = h.resume, b = el("button", "row hist");
      const info = el("div", "info");
      info.append(el("div", "nom", dateLongue(h.date)), el("div", "sub", `${r.faits}/${r.preps} préparées · inventaire ${r.inventaire} · menu ${r.menu ? "rempli" : "—"}`));
      b.append(info, el("span", "", "›")); b.onclick = () => { histOpen = h.date; rendre(); }; g.append(b);
    }
    m.append(g); return;
  }
  etats[histOpen] = (await P.jour(histOpen)) || videJour(histOpen);
  m.append(bouton("second", "‹ Toutes les journées", () => { histOpen = null; rendre(); }), el("h2", "", dateLongue(histOpen)));
  vueMatin(m, histOpen, true);
  const mv = menuVue(etats[histOpen]);
  if (!mv.vide) { m.append(el("h2", "", "Menu du jour")); for (const k of ["entree", "plat", "dessert", "commentaire"]) if (mv[k]) { const r = el("div", "row"), i = el("div", "info"); i.append(el("div", "sub", LIBELLE_MENU[k]), el("div", "nom", mv[k])); r.append(i); m.append(r); } }
  const iv = inventaireVue(etats[histOpen], produits);
  const comptes = iv.lignes.filter((l) => l.valeur != null);
  if (comptes.length) { m.append(el("h2", "", "Inventaire (" + comptes.length + ")")); for (const l of comptes) { const r = el("div", "row"), i = el("div", "info"); i.append(el("div", "nom", l.nom)); r.append(i, el("div", "qty", avec(l.valeur, l.unite))); m.append(r); } }
}

/* ---------- Réglages ---------- */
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
  m.append(bouton("second", "‹ Verrouiller et revenir", async () => { await P.verrouiller(); tab = "matin"; rendre(); }));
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
  const c2 = el("div", "card"); c2.append(el("h2", "", "Téléphones des managers"));
  if (s.configure && s.connecte) {
    c2.append(bouton("primary", "Ajouter un téléphone", ajouterTelephone));
    const liste = el("div", "grille"); c2.append(liste);
    sur(() => P.telephones(), "Téléphones").then((tels) => {
      if (!tels) return;
      if (!tels.length) liste.append(el("p", "sub", "Aucun téléphone relié."));
      for (const t of tels) {
        const r = el("div", "row"), i = el("div", "info");
        i.append(el("div", "nom", t.nom), el("div", "sub", "Dernière visite : " + (t.derniere_visite ? new Date(t.derniere_visite).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : "jamais")));
        const del = bouton("second danger", "Retirer", async () => {
          if (!del.dataset.sur) { del.dataset.sur = 1; del.textContent = "Confirmer ?"; return; }
          await sur(() => P.retirerTelephone(t.id), "Retrait"); rendre();
        });
        r.append(i, del); liste.append(r);
      }
    });
  } else c2.append(el("p", "sub", "Connectez d'abord la tablette au serveur."));
  // Destinataires des mails
  const cd = el("div", "card"); cd.append(el("h2", "", "Destinataires des mails"));
  if (s.configure && s.connecte) {
    const liste = el("div", "grille"); cd.append(liste);
    const champ = el("input"); champ.type = "email"; champ.placeholder = "adresse@exemple.fr"; champ.autocomplete = "off";
    cd.append(champ, bouton("primary", "Ajouter cette adresse", async () => {
      const email = champ.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { toast("Adresse e-mail invalide."); return; }
      await sur(() => P.ajouterDestinataire(email), "Ajout"); champ.value = ""; rendre();
    }));
    sur(() => P.destinataires(), "Destinataires").then((ds) => {
      if (!ds) return;
      if (!ds.length) liste.append(el("p", "sub", "Aucun destinataire : aucun mail ne partira tant qu'il n'y en a pas."));
      for (const d of ds) {
        const r = el("div", "row"), i = el("div", "info"); i.append(el("div", "nom", d.email));
        const del = bouton("second danger", "Retirer", async () => {
          if (!del.dataset.sur) { del.dataset.sur = 1; del.textContent = "Confirmer ?"; return; }
          await sur(() => P.retirerDestinataire(d.email), "Retrait"); rendre();
        });
        r.append(i, del); liste.append(r);
      }
    });
  } else cd.append(el("p", "sub", "Connectez d'abord la tablette au serveur."));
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
    bouton("second", "Importer une sauvegarde", async () => { const n = await sur(() => P.importer(), "Import"); if (n) toast(n + " journée(s) importée(s)."); }),
    bouton("second", "Récupérer depuis le serveur", async () => { const n = await sur(() => P.recupererServeur(), "Récupération"); if (n !== undefined) toast(n + " journée(s) récupérée(s)."); }));
  c4.append(z4);
  // Tablette
  const c5 = el("div", "card"); c5.append(el("h2", "", "Tablette"));
  c5.append(el("p", "sub", `Version ${infos.version} · Electron ${infos.electron} · Mémoire utilisée ${infos.memoireMo} Mo · En attente d'envoi : ${s.attente} · Refusées : ${s.rejetes} · Données : ${infos.dossier}`));
  const z5 = el("div", "boutons");
  z5.append(bouton("second", "Changer le code PIN", async () => { const ancien = await demanderPin("Code PIN actuel"); if (ancien) await choisirPin(ancien); }),
    bouton("second danger", "Quitter l'application", async () => { const pin = await demanderPin("Quitter : code PIN"); if (pin) sur(() => P.quitter(pin)); }));
  c5.append(z5);
  m.append(c1, c2, cd, c3, c4, c5);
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
  const tic = () => { const sec = Math.max(0, Math.round((fin - Date.now()) / 1000)); reste.textContent = sec ? "Valable encore " + Math.floor(sec / 60) + " min " + String(sec % 60).padStart(2, "0") : "Code expiré : fermez et recommencez."; if (sec && v.isConnected) setTimeout(tic, 1000); };
  tic();
}

/* ---------- rendu ---------- */
async function rendre() {
  rendreEntete();
  const d = dateActive();
  if (["matin", "lendemain", "inventaire", "menu"].includes(tab)) etats[d] = (await P.jour(d)) || videJour(d);
  const m = $("main"), garde = window.scrollY;
  const nouveau = document.createElement("main"); nouveau.id = "main";
  if (tab === "matin") vueMatin(nouveau, d, false);
  else if (tab === "lendemain") vueLendemain(nouveau, d);
  else if (tab === "inventaire") vueInventaire(nouveau, d);
  else if (tab === "menu") vueMenu(nouveau, d);
  else if (tab === "hist") await vueHist(nouveau);
  else if (tab === "reglages") await vueReglages(nouveau);
  if (document.activeElement && m.contains(document.activeElement) && document.activeElement.matches("textarea, input[type=text], input[type=password], input[type=email]")) return;
  m.replaceWith(nouveau); window.scrollTo(0, garde);
}
function montrer(t) { fermerPave(); tab = t; histOpen = null; if (t === "matin") jourMatin = aujourdhui(new Date()); if (t === "lendemain") jourLendemain = demain(new Date()); rendre().then(() => window.scrollTo(0, 0)); }

async function tic() { rendreEntete(); afficherStatut(); }

(async () => {
  INIT = await P.init();
  produits = INIT.produits;
  jourMatin = aujourdhui(new Date());
  jourLendemain = demain(new Date());
  afficherStatut(INIT.statut);
  P.surStatut(afficherStatut);
  P.surSortieRefusee(() => toast("Pour quitter : Réglages ⚙ > Quitter l'application (code PIN).", 5000));
  $("prev").onclick = () => decaler(-1);
  $("next").onclick = () => decaler(1);
  $("auto").onclick = () => montrer(tab);
  $("gear").onclick = ouvrirReglages;
  document.querySelectorAll("nav button").forEach((b) => (b.onclick = () => montrer(b.dataset.tab)));
  document.addEventListener("contextmenu", (e) => e.preventDefault());
  await rendre();
  if (!INIT.pinDefini) setTimeout(() => toast("Première utilisation : choisissez un code PIN dans Réglages ⚙.", 6000), 800);
  setInterval(tic, 30000);
})();
