import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { composerLot, alertesAHeureFixe, destinataire } from "../supabase/functions/_shared/notifs.js";
import { PRODUITS } from "../config/produits.js";
import { nouvelEtat, executer } from "../shared/etat.js";

const R = JSON.parse(readFileSync(new URL("../supabase/functions/_shared/reglages.json", import.meta.url), "utf8"));
const ctx = (iso) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid: randomUUID });
/** événements tels que reçus par le serveur (recu_at = action + délai réseau) */
const recus = (evs, retardS = 1) => evs.map((e) => Object.assign({}, e, { recu_at: new Date(Date.parse(e.action_at) + retardS * 1000).toISOString() }));
function cuisine(id = "2026-12-01-1") {
  const e = nouvelEtat();
  for (const [pid, v] of Object.entries({ bechamel: 0, pesto: 0, frites: 0, mayo: 0 })) executer(e, { type: "stock", service_id: id, pid, stock: v }, ctx("2026-12-01T08:00:00Z"));
  return e;
}

test("les fichiers d'heure partagés avec le serveur sont identiques à ceux de la tablette", () => {
  for (const f of ["temps.js", "services.js"])
    assert.equal(readFileSync(new URL("../supabase/functions/_shared/" + f, import.meta.url), "utf8"), readFileSync(new URL("../shared/" + f, import.meta.url), "utf8"), f);
});

test("préparation cochée : nom, quantité, heure de la tablette, progression", () => {
  const e = cuisine();
  const evs = executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: true }, ctx("2026-12-01T09:42:00Z"));
  const [n] = composerLot(recus(evs), R);
  assert.equal(n.titre, "✅ Béchamel faite à 10:42 · midi 1/4");
  assert.equal(n.url, "./#/service/2026-12-01-1");
  // avec quantité
  const e2 = nouvelEtat();
  executer(e2, { type: "stock", service_id: "2026-12-01-1", pid: "poireaux", stock: 200 }, ctx("2026-12-01T08:00:00Z"));
  const [m] = composerLot(recus(executer(e2, { type: "fait", service_id: "2026-12-01-1", pid: "poireaux", fait: true }, ctx("2026-12-01T09:42:00Z"))), R);
  assert.equal(m.titre, "✅ Poireaux (700 g) faite à 10:42 · midi 1/1");
});

test("plusieurs coches rapprochées : une seule alerte", () => {
  const e = cuisine(), evs = [];
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: true }, ctx("2026-12-01T09:42:05Z")));
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "pesto", fait: true }, ctx("2026-12-01T09:42:30Z")));
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "frites", fait: true }, ctx("2026-12-01T09:43:10Z")));
  const out = composerLot(recus(evs), R);
  assert.equal(out.length, 1);
  assert.equal(out[0].titre, "✅ 3 préparations : Béchamel 10:42, Pesto 10:42, Frites 10:43");
});

test("coche annulée avant l'envoi : aucune alerte ; décochée après envoi : ↩️", () => {
  const e = cuisine();
  const a = executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: true }, ctx("2026-12-01T09:42:00Z"));
  const b = executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: false }, ctx("2026-12-01T09:42:08Z"));
  assert.deepEqual(composerLot(recus([...a, ...b]), R), []);
  // lot suivant (après l'envoi de la coche) : décoche seule
  composerLot(recus(executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: true }, ctx("2026-12-01T09:45:00Z"))), R);
  const [n] = composerLot(recus(executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: false }, ctx("2026-12-01T09:50:00Z"))), R);
  assert.equal(n.titre, "↩️ Béchamel décochée à 10:50");
});

test("stock entièrement compté et tout est prêt", () => {
  const e = nouvelEtat(), id = "2026-12-01-1", evs = [];
  for (const p of PRODUITS) evs.push(...executer(e, { type: "stock", service_id: id, pid: p.id, stock: p.id === "pesto" ? 0 : 1e6 }, ctx("2026-12-01T08:12:00Z")));
  const lot1 = recus(evs).filter((x) => x.type === "stock_complet");
  assert.equal(composerLot(lot1, R)[0].titre, "📋 Stock compté à 09:12 · 1 préparation à faire");
  const fin = executer(e, { type: "fait", service_id: id, pid: "pesto", fait: true }, ctx("2026-12-01T10:05:00Z"));
  const out = composerLot(recus(fin), R);
  assert.equal(out.length, 1);
  assert.equal(out[0].titre, "🎉 Tout est prêt à 11:05");
  assert.match(out[0].corps, /1\/1 · dernières : Pesto 11:05/);
});

test("Demain : groupé ; une ligne ajoutée puis retirée dans le même lot ne produit rien", () => {
  const e = nouvelEtat(), d = "2026-12-02-1", evs = [];
  evs.push(...executer(e, { type: "demain_ajout", service_id: d, pid: "bechamel", qte: 500 }, ctx("2026-12-01T14:04:00Z")));
  assert.equal(composerLot(recus(evs), R)[0].titre, "📝 Demain : Béchamel 500 g (noté à 15:04)");
  evs.push(...executer(e, { type: "demain_ajout", service_id: d, pid: "pesto" }, ctx("2026-12-01T14:05:00Z")));
  evs.push(...executer(e, { type: "demain_ajout", service_id: d, texte: "Couper les oignons" }, ctx("2026-12-01T14:05:30Z")));
  const x = executer(e, { type: "demain_ajout", service_id: d, texte: "Erreur" }, ctx("2026-12-01T14:05:40Z"));
  evs.push(...x, ...executer(e, { type: "demain_retrait", service_id: d, xid: x[0].donnees.xid }, ctx("2026-12-01T14:05:50Z")));
  const out = composerLot(recus(evs), R);
  assert.equal(out.length, 1);
  assert.equal(out[0].titre, "📝 Demain : 3 lignes notées (15:04–15:05)");
  assert.equal(out[0].corps, "Béchamel 500 g, Pesto, Couper les oignons");
});

test("critère 5 : après une coupure, un seul résumé avec les heures de la tablette", () => {
  const e = cuisine(), evs = [];
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "bechamel", fait: true }, ctx("2026-12-01T09:10:00Z")));
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "pesto", fait: true }, ctx("2026-12-01T09:20:00Z")));
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "mayo", fait: true }, ctx("2026-12-01T09:25:00Z")));
  evs.push(...executer(e, { type: "fait", service_id: "2026-12-01-1", pid: "mayo", fait: false }, ctx("2026-12-01T09:26:00Z")));
  evs.push(...executer(e, { type: "demain_ajout", service_id: "2026-12-02-1", texte: "Oignons" }, ctx("2026-12-01T09:30:00Z")));
  // tout arrive à 10:40 (Paris) d'un coup
  const lot = evs.map((x) => Object.assign({}, x, { recu_at: "2026-12-01T09:40:00Z" }));
  const out = composerLot(lot, R);
  assert.equal(out.length, 1);
  assert.match(out[0].titre, /^🔄 Connexion rétablie · 3 actions/);
  assert.equal(out[0].corps, "✅ Béchamel faite 10:10 · ✅ Pesto faite 10:20 · 📝 Demain : Oignons 10:30");
});

test("critère 6 : alertes à heure fixe en heure de Paris, jamais pour un service inexistant", () => {
  const vide = { services: {}, lignes: {}, extras: {}, tablette: { dernier_signal: "2026-12-01T08:29:00Z" }, nbProduits: 37 };
  // mardi 1er décembre, 09:30 Paris = 08:30 UTC (heure d'hiver)
  let a = alertesAHeureFixe(new Date("2026-12-01T08:30:00Z"), vide, R);
  assert.deepEqual(a.map((x) => x.cle), ["stock:2026-12-01-1"]);
  assert.equal(a[0].titre, "⚠️ Midi : stock pas entièrement compté à 09:30 (0/37)");
  assert.equal(alertesAHeureFixe(new Date("2026-12-01T08:29:00Z"), vide, R).length, 0, "pas avant l'heure");
  // en été (UTC+2) : 09:30 Paris = 07:30 UTC
  assert.deepEqual(alertesAHeureFixe(new Date("2026-07-07T07:30:00Z"), { ...vide, tablette: { dernier_signal: "2026-07-07T07:29:00Z" } }, R).map((x) => x.cle), ["stock:2026-07-07-1"]);
  // lundi 30 novembre : pas de soir → aucune alerte à 16:30 ni 18:30
  assert.equal(alertesAHeureFixe(new Date("2026-11-30T15:30:00Z"), { ...vide, tablette: { dernier_signal: "2026-11-30T15:29:00Z" } }, R).length, 0);
  // préparations non terminées à 11:15
  const svc = { "2026-12-01-1": { id: "2026-12-01-1", nb_produits: 37, nb_comptes: 37, nb_a_faire: 2, nb_faits: 1, veille_total: 1, veille_faits: 0, manquants: [] } };
  a = alertesAHeureFixe(new Date("2026-12-01T10:15:00Z"), { services: svc, nbProduits: 37, tablette: { dernier_signal: "2026-12-01T10:14:00Z" },
    lignes: { "2026-12-01-1": [{ nom: "Béchamel", stock: 0, mini: 400, maxi: null, fait: true }, { nom: "Pesto", stock: 0, mini: 0.5, maxi: null, fait: false }] },
    extras: { "2026-12-01-1": [{ texte: "Oignons", fait: false, retire: false }, { texte: "Retiré", fait: false, retire: true }] } }, R);
  assert.equal(a.length, 1);
  assert.equal(a[0].titre, "⏳ Midi : 2 préparations non terminées à 11:15");
  assert.equal(a[0].corps, "Pesto, Oignons");
});

test("tablette sans signal depuis 15 min, seulement pendant les plages", () => {
  const d = (signal) => ({ services: {}, lignes: {}, extras: {}, nbProduits: 37, tablette: { dernier_signal: signal } });
  // 10:00 Paris, dernier signal 09:40 → alerte ; 09:50 → rien
  assert.deepEqual(alertesAHeureFixe(new Date("2026-12-01T09:00:00Z"), d("2026-12-01T08:40:00Z"), R).map((x) => x.cle), ["silence:2026-12-01-1"]);
  assert.equal(alertesAHeureFixe(new Date("2026-12-01T09:00:00Z"), d("2026-12-01T08:50:00Z"), R).length, 0);
  // 12:00 Paris : hors plage
  assert.equal(alertesAHeureFixe(new Date("2026-12-01T11:00:00Z"), d("2026-12-01T08:00:00Z"), R).length, 0);
  // lundi 17:00 : pas de service du soir → rien
  assert.equal(alertesAHeureFixe(new Date("2026-11-30T16:00:00Z"), d("2026-11-30T08:00:00Z"), R).length, 0);
});

test("« Tout » ou « Alertes seulement »", () => {
  assert.equal(destinataire("info", "tout"), true);
  assert.equal(destinataire("info", "alertes"), false);
  assert.equal(destinataire("alerte", "alertes"), true);
});
