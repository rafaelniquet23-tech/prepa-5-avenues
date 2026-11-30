import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { PRODUITS } from "../config/produits.js";
import { serviceVise, cibleDemain, suivant, precedent, mk, jeu, titre, bornes } from "../shared/services.js";
import { paris, hhmm } from "../shared/temps.js";
import { preparation, aFaire, besoin, quantite, seuil, lireNombre } from "../shared/logique.js";
import { nouvelEtat, executer, appliquer } from "../shared/etat.js";

/* ---------- outils ---------- */
let n = 0;
const uuid = () => "00000000-0000-4000-8000-" + String(++n).padStart(12, "0");
const ctx = (iso) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid });
function saisir(etat, svcId, stocks, iso = "2026-11-30T08:00:00Z") {
  const evs = [];
  for (const [pid, v] of Object.entries(stocks)) evs.push(...executer(etat, { type: "stock", service_id: svcId, pid, stock: v }, ctx(iso)));
  return evs;
}
const toutCompter = (etat, svcId, sauf = {}) =>
  saisir(etat, svcId, Object.fromEntries(PRODUITS.map((p) => [p.id, p.id in sauf ? sauf[p.id] : 1e6])));

/* ---------- configuration = référence ---------- */
test("les 37 produits et leurs seuils sont identiques au logiciel actuel", () => {
  const html = readFileSync(new URL("../reference/Prepa-5-Avenues.html", import.meta.url), "utf8");
  const src = html.match(/const RAYONS = (\{[\s\S]*?\n\});/)[1];
  const ref = JSON.parse(JSON.stringify(vm.runInNewContext("(" + src + ")")));
  const plats = Object.entries(ref).flatMap(([cat, l]) => l.map((r) => ({ cat, r })));
  assert.equal(PRODUITS.length, 37);
  assert.equal(plats.length, 37);
  plats.forEach(({ cat, r }, i) => {
    const [id, nom, unite, note, pas, dl, ms, rang, duree, bloc, par] = r, p = PRODUITS[i];
    assert.deepEqual(
      [p.rayon, p.id, p.nom, p.unite, p.note, p.pas, p.dimLun, p.marSam, p.rang, p.duree, p.bloc || "", p.parPortion || 0],
      [cat, id, nom, unite, note, pas, dl, ms, rang, duree, bloc || "", par || 0], id);
  });
});

/* ---------- fuseau et services ---------- */
test("heure de Paris, changements d'heure compris", () => {
  assert.equal(hhmm("2026-03-29T00:59:00Z"), "01:59"); // juste avant le passage à l'heure d'été
  assert.equal(hhmm("2026-03-29T01:00:00Z"), "03:00");
  assert.equal(hhmm("2026-10-25T00:59:00Z"), "02:59"); // retour à l'heure d'hiver
  assert.equal(hhmm("2026-10-25T01:00:00Z"), "02:00");
  assert.equal(paris("2026-12-31T23:30:00Z").date, "2027-01-01");
});

test("service visé par défaut", () => {
  const v = (iso) => serviceVise(new Date(iso)).id;
  // mardi 1er décembre 2026 (hiver, UTC+1)
  assert.equal(v("2026-12-01T10:59:00Z"), "2026-12-01-1"); // 11:59 → midi
  assert.equal(v("2026-12-01T11:00:00Z"), "2026-12-01-2"); // 12:00 → soir
  assert.equal(v("2026-12-01T17:59:00Z"), "2026-12-01-2"); // 18:59 → soir
  assert.equal(v("2026-12-01T18:00:00Z"), "2026-12-02-1"); // 19:00 → midi du lendemain
  // dimanche et lundi : pas de soir
  assert.equal(v("2026-11-29T11:30:00Z"), "2026-11-30-1"); // dimanche 12:30 → lundi midi
  assert.equal(v("2026-11-30T11:30:00Z"), "2026-12-01-1"); // lundi 12:30 → mardi midi
  assert.equal(v("2026-12-05T13:00:00Z"), "2026-12-05-2"); // samedi 14:00 → soir
});

test("changements d'heure : bascule de 12 h calculée en heure locale", () => {
  const v = (iso) => serviceVise(new Date(iso)).id;
  assert.equal(v("2026-03-28T10:30:00Z"), "2026-03-28-1"); // samedi 11:30 (UTC+1) → midi
  assert.equal(v("2026-03-29T10:30:00Z"), "2026-03-30-1"); // dimanche 12:30 (UTC+2) → lundi midi
  assert.equal(v("2026-10-25T10:30:00Z"), "2026-10-25-1"); // dimanche 11:30 (UTC+1) → midi
  assert.equal(v("2026-10-24T09:59:00Z"), "2026-10-24-1"); // samedi 11:59 (UTC+2) → midi
  assert.equal(v("2026-10-24T10:00:00Z"), "2026-10-24-2"); // samedi 12:00 (UTC+2) → soir
});

test("navigation : suivant / précédent / bornes", () => {
  assert.equal(suivant(mk("2026-12-05", "soir")).id, "2026-12-06-1"); // samedi soir → dimanche midi
  assert.equal(suivant(mk("2026-12-06", "midi")).id, "2026-12-07-1"); // dimanche midi → lundi midi
  assert.equal(suivant(mk("2026-12-07", "midi")).id, "2026-12-08-1"); // lundi midi → mardi midi
  assert.equal(precedent(mk("2026-12-08", "midi")).id, "2026-12-07-1"); // mardi midi → lundi midi
  assert.equal(precedent(mk("2026-12-06", "midi")).id, "2026-12-05-2"); // dimanche midi → samedi soir
  const b = bornes(new Date("2026-12-01T09:00:00Z"));
  assert.deepEqual(b, { min: "2026-11-30-1", max: "2026-12-02-1", vise: "2026-12-01-1" });
  assert.equal(titre(mk("2026-12-01", "midi")), "Mardi 1er décembre · midi");
});

test("« Demain » vise le midi du jour calendaire suivant", () => {
  assert.equal(cibleDemain(new Date("2026-12-01T14:00:00Z")).id, "2026-12-02-1"); // 15:00
  assert.equal(cibleDemain(new Date("2026-12-31T22:30:00Z")).id, "2027-01-01-1"); // 23:30
  assert.equal(cibleDemain(new Date("2026-12-01T23:30:00Z")).id, "2026-12-03-1"); // 00:30 le 2 → le 3
});

test("deux jeux de seuils : dimanche-lundi et mardi-samedi", () => {
  const p = PRODUITS.find((x) => x.id === "carottes");
  assert.equal(jeu("2026-11-29"), "dimLun"); // dimanche
  assert.equal(jeu("2026-11-30"), "dimLun"); // lundi
  for (const d of ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]) assert.equal(jeu(d), "marSam");
  assert.deepEqual(seuil(p, mk("2026-11-30", "midi")), { mini: 24, maxi: 30 });
  assert.deepEqual(seuil(p, mk("2026-12-01", "soir")), { mini: 30, maxi: 36 });
});

/* ---------- calculs ---------- */
test("critère 1 : lundi midi, 20 carottes → 4 portions", () => {
  const e = nouvelEtat();
  saisir(e, "2026-11-30-1", { carottes: 20 });
  const l = preparation(e.services["2026-11-30-1"], PRODUITS).todo.find((x) => x.pid === "carottes");
  assert.equal(aFaire(l).grand, "4 portions");
  assert.equal(aFaire(l).soit, "12 pièces");
});

test("aïoli : une ligne par légume, portions arrondies au-dessus", () => {
  const e = nouvelEtat(), id = "2026-12-01-1"; // mardi : carottes 30/36, pdt 50/60, chou-fleur 20/24, haricots 600/720
  saisir(e, id, { carottes: 29, pdt: 44, choufleur: 19, haricots: 599 });
  const todo = preparation(e.services[id], PRODUITS).todo;
  const g = (pid) => aFaire(todo.find((x) => x.pid === pid)).grand;
  assert.equal(g("carottes"), "3 portions"); // 7/3 = 2,33 → 3
  assert.equal(g("pdt"), "4 portions"); // 16/5 = 3,2 → 4
  assert.equal(g("choufleur"), "3 portions"); // 5/2 = 2,5 → 3
  assert.equal(g("haricots"), "3 portions"); // 121/60 = 2,02 → 3
  assert.equal(aFaire(todo.find((x) => x.pid === "haricots")).soit, "180 g");
  assert.equal(aFaire({ stock: 33, mini: 34, maxi: 36, par: 3 }).grand, "1 portion"); // 3/3 = 1 exactement
});

test("seuils : stock < mini ; égal au mini → rien ; mini vide → stock < maxi", () => {
  assert.equal(besoin({ stock: 24, mini: 24, maxi: 30 }), false);
  assert.equal(besoin({ stock: 23, mini: 24, maxi: 30 }), true);
  assert.equal(besoin({ stock: 0.4, mini: null, maxi: 0.5 }), true);
  assert.equal(besoin({ stock: 0.5, mini: null, maxi: 0.5 }), false);
  assert.equal(besoin({ stock: null, mini: 24, maxi: 30 }), false);
  assert.equal(quantite({ stock: 20, mini: 24, maxi: 30 }), 10);
  assert.equal(quantite({ stock: 0.2, mini: 0.5, maxi: 1 }), 0.8);
});

test("maxi vide ou inférieur au mini → « À faire » sans quantité (valeurs à confirmer)", () => {
  const e = nouvelEtat();
  saisir(e, "2026-12-01-1", { croutons: 1, jus: 0, bechamel: 100 }); // mardi
  const todo = preparation(e.services["2026-12-01-1"], PRODUITS).todo;
  assert.equal(aFaire(todo.find((x) => x.pid === "croutons")).grand, "À faire"); // mini 2, maxi 1
  assert.equal(aFaire(todo.find((x) => x.pid === "jus")).grand, "0,5 bac 1/9"); // mini vide, maxi 0,5
  assert.equal(aFaire(todo.find((x) => x.pid === "bechamel")).grand, "À faire"); // maxi vide
});

test("poids en grammes", () => {
  const e = nouvelEtat();
  saisir(e, "2026-12-01-1", { poireaux: 650, compote: 250 });
  const todo = preparation(e.services["2026-12-01-1"], PRODUITS).todo;
  assert.equal(aFaire(todo.find((x) => x.pid === "poireaux")).grand, "250 g");
  assert.equal(aFaire(todo.find((x) => x.pid === "compote")).grand, "750 g");
});

test("un produit non compté est signalé et ne passe jamais pour « au niveau »", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  toutCompter(e, id);
  let p = preparation(e.services[id], PRODUITS);
  assert.equal(p.manquants.length, 0);
  assert.equal(p.toutPret, true);
  executer(e, { type: "stock", service_id: id, pid: "pesto", stock: null }, ctx("2026-12-01T08:00:00Z"));
  p = preparation(e.services[id], PRODUITS);
  assert.deepEqual(p.manquants, ["Pesto"]);
  assert.equal(p.complet, false);
  assert.equal(p.toutPret, false);
  assert.equal(p.todo.some((l) => l.pid === "pesto"), false);
  assert.equal(lireNombre(""), null);
  assert.equal(lireNombre("1,5"), 1.5);
  assert.equal(lireNombre("abc"), undefined);
});

test("modifier un stock décoche le « fait »", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  saisir(e, id, { bechamel: 100 });
  executer(e, { type: "fait", service_id: id, pid: "bechamel", fait: true }, ctx("2026-12-01T09:42:00Z"));
  assert.equal(e.services[id].lignes.bechamel.fait, true);
  assert.equal(e.services[id].lignes.bechamel.fait_at, "2026-12-01T09:42:00.000Z");
  saisir(e, id, { bechamel: 150 }, "2026-12-01T09:50:00Z");
  assert.equal(e.services[id].lignes.bechamel.fait, false);
  assert.equal(e.services[id].lignes.bechamel.fait_at, null);
  // même valeur : aucun événement, la coche reste
  executer(e, { type: "fait", service_id: id, pid: "bechamel", fait: true }, ctx("2026-12-01T09:55:00Z"));
  assert.equal(saisir(e, id, { bechamel: 150 }, "2026-12-01T09:56:00Z").length, 0);
  assert.equal(e.services[id].lignes.bechamel.fait, true);
});

test("ordre du planning, durées, blocs comptés une fois, hors planning à la fin", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  saisir(e, id, { steak: 0, carottes: 0, pdt: 0, oeufs: 0, chorizo: 0, jambon: 0, suggestion: 0, bechamel: 0, speculoos: 0 });
  const p = preparation(e.services[id], PRODUITS);
  assert.deepEqual(p.todo.map((l) => l.pid), ["suggestion", "bechamel", "chorizo", "jambon", "carottes", "pdt", "oeufs", "steak", "speculoos"]);
  // 30 + 10 + tranchage 10 + aïoli 15 = 65 min ; steak et spéculoos sans durée
  assert.equal(p.tempsRestant, 65);
  assert.equal(p.horsDuree, true);
  executer(e, { type: "fait", service_id: id, pid: "carottes", fait: true }, ctx("2026-12-01T09:00:00Z"));
  assert.equal(preparation(e.services[id], PRODUITS).tempsRestant, 65); // il reste pdt et œufs dans le bloc aïoli
  for (const pid of ["pdt", "oeufs"]) executer(e, { type: "fait", service_id: id, pid, fait: true }, ctx("2026-12-01T09:01:00Z"));
  assert.equal(preparation(e.services[id], PRODUITS).tempsRestant, 50);
});

test("quatre notes par service", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  for (const [champ, texte] of [["entree", "Velouté potiron"], ["suggestion", "Daube"], ["platjour", "Aïoli"], ["salade", "Lentilles"]])
    executer(e, { type: "note", service_id: id, champ, texte }, ctx("2026-12-01T08:00:00Z"));
  assert.deepEqual(e.services[id].notes, { entree: "Velouté potiron", suggestion: "Daube", platjour: "Aïoli", salade: "Lentilles" });
  assert.equal(executer(e, { type: "note", service_id: id, champ: "autre", texte: "x" }, ctx("2026-12-01T08:00:00Z")).length, 0);
});

test("historique : les seuils en vigueur au moment de la saisie sont conservés", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  saisir(e, id, { carottes: 20 });
  const modifie = PRODUITS.map((p) => (p.id === "carottes" ? Object.assign({}, p, { marSam: [10, 12] }) : p));
  const l = preparation(e.services[id], modifie).todo.find((x) => x.pid === "carottes");
  assert.equal(l.mini, 30); assert.equal(l.maxi, 36);
  assert.equal(aFaire(l).grand, "6 portions");
});

/* ---------- « Demain » et « Prévu la veille » ---------- */
test("Demain : produit avec/sans quantité, texte libre, retrait, puis en tête le lendemain midi", () => {
  const e = nouvelEtat(), quinzeH = ctx("2026-12-01T14:00:00Z"), demain = "2026-12-02-1";
  const a = executer(e, { type: "demain_ajout", service_id: demain, pid: "bechamel", qte: 500 }, quinzeH);
  const b = executer(e, { type: "demain_ajout", service_id: demain, pid: "pesto" }, quinzeH);
  const c = executer(e, { type: "demain_ajout", service_id: demain, texte: "  Couper les oignons " }, quinzeH);
  assert.equal(a[0].libelle, "Béchamel : 500 g");
  assert.equal(b[0].libelle, "Pesto : à faire");
  assert.equal(c[0].libelle, "Couper les oignons");
  // un autre service que le midi du lendemain est refusé
  assert.equal(executer(e, { type: "demain_ajout", service_id: "2026-12-01-2", texte: "x" }, quinzeH).length, 0);
  executer(e, { type: "demain_retrait", service_id: demain, xid: b[0].donnees.xid }, quinzeH);
  // le lendemain midi : en tête, comptent dans la progression ; un produit peut être dans les deux parties
  saisir(e, demain, { bechamel: 100 }, "2026-12-02T08:00:00Z");
  const p = preparation(e.services[demain], PRODUITS);
  assert.deepEqual(p.veille.map((x) => x.texte), ["Béchamel", "Couper les oignons"]);
  assert.equal(p.todo[0].pid, "bechamel");
  assert.equal(p.toutPret, false);
  const ev = executer(e, { type: "veille_fait", service_id: demain, xid: a[0].donnees.xid, fait: true }, ctx("2026-12-02T09:10:00Z"));
  assert.equal(e.services[demain].extras[a[0].donnees.xid].fait_at, "2026-12-02T09:10:00.000Z");
  assert.equal(ev[0].donnees.etat.veille_faits, 1);
  assert.equal(ev[0].donnees.etat.veille_total, 2);
});

/* ---------- événements ---------- */
test("« stock compté » et « tout est prêt » émis une seule fois, au bon moment", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  const evs = toutCompter(e, id, { bechamel: 100, pesto: 0 });
  const types = evs.map((x) => x.type);
  assert.equal(types.filter((t) => t === "stock_complet").length, 1);
  assert.equal(types.at(-1), "stock_complet");
  assert.equal(evs.at(-1).donnees.nb_a_faire, 2);
  executer(e, { type: "fait", service_id: id, pid: "bechamel", fait: true }, ctx("2026-12-01T09:40:00Z"));
  const fin = executer(e, { type: "fait", service_id: id, pid: "pesto", fait: true }, ctx("2026-12-01T10:05:00Z"));
  assert.deepEqual(fin.map((x) => x.type), ["fait", "tout_pret"]);
  assert.equal(fin[0].libelle, "Pesto"); assert.equal(fin[0].quantite, "À faire");
  assert.equal(fin[0].donnees.etat.nb_faits, 2);
  // chaque événement a un identifiant unique et l'heure de la tablette
  const ids = new Set(evs.map((x) => x.id)); assert.equal(ids.size, evs.length);
  assert.equal(fin[0].action_at, "2026-12-01T10:05:00.000Z");
});

test("rejouer les événements donne le même état ; un événement reçu deux fois ne change rien", () => {
  const e = nouvelEtat(), id = "2026-12-01-1", journal = [];
  journal.push(...saisir(e, id, { bechamel: 100, carottes: 3 }));
  journal.push(...executer(e, { type: "fait", service_id: id, pid: "bechamel", fait: true }, ctx("2026-12-01T09:00:00Z")));
  const r = nouvelEtat();
  for (const ev of [...journal, ...journal]) appliquer(r, ev);
  assert.deepEqual(r, e);
});
