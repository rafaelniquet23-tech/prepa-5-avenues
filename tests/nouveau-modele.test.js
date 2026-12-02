import { test } from "node:test";
import assert from "node:assert/strict";
import { PRODUITS } from "../config/produits.js";
import { nouvelEtat, appliquer, executer, jour } from "../shared/modele.js";
import { listeMatin, inventaireVue, menuVue } from "../shared/vues.js";
import { mailPrepas, mailMenu, mailInventaire } from "../shared/courriel.js";
import { lireNombre } from "../shared/nombres.js";
import { aujourdhui, demain } from "../shared/jour.js";

let n = 0;
const ctx = (iso) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid: () => "id" + (++n) });
const JOUR = "2026-12-02";

function rejouer(evs) {
  const e = nouvelEtat();
  for (const ev of evs) appliquer(e, ev);
  return e;
}

test("prépas : produit + ligne libre, ordre du planning et lignes libres à la fin", () => {
  const e = nouvelEtat();
  const evs = [];
  // suggestion (rang 1), poireaux (rang 5), croutons (rang 10), puis une ligne libre
  for (const [pid, qte] of [["poireaux", 800], ["suggestion", 20]])
    evs.push(...executer(e, { type: "prepa_ajout", jour: JOUR, pid, qte }, ctx("2026-12-01T18:00:00Z")));
  evs.push(...executer(e, { type: "prepa_ajout", jour: JOUR, texte: "Nettoyer la plonge" }, ctx("2026-12-01T18:05:00Z")));
  const v = listeMatin(jour(e, JOUR), PRODUITS);
  assert.deepEqual(v.items.map((i) => i.pid || i.texte), ["suggestion", "poireaux", "Nettoyer la plonge"]);
  assert.equal(v.total, 3);
  assert.equal(v.items[0].libelle, "Plats mijotés / Suggestion — 20 portions");
  assert.equal(v.items[2].libelle, "Nettoyer la plonge");
});

test("prépas : durée additionne, un bloc aïoli compte une fois", () => {
  const e = nouvelEtat();
  // suggestion 30 min + deux produits du bloc aïoli (15 min, comptés une fois)
  for (const pid of ["suggestion", "carottes", "pdt"])
    executer(e, { type: "prepa_ajout", jour: JOUR, pid, qte: 10 }, ctx("2026-12-01T18:00:00Z"));
  const v = listeMatin(jour(e, JOUR), PRODUITS);
  assert.equal(v.minutes, 30 + 15); // aïoli (carottes+pdt) = 15 une seule fois
});

test("prépas : cocher « fait » réversible, application dans le désordre", () => {
  const e = nouvelEtat();
  const [ajout] = executer(e, { type: "prepa_ajout", jour: JOUR, pid: "poireaux", qte: 800 }, ctx("2026-12-01T18:00:00Z"));
  const iid = ajout.donnees.iid;
  const [f1] = executer(e, { type: "prepa_fait", jour: JOUR, iid, fait: true }, ctx("2026-12-02T08:00:00Z"));
  const [f2] = executer(e, { type: "prepa_fait", jour: JOUR, iid, fait: false }, ctx("2026-12-02T08:05:00Z"));
  // rejoué à l'envers : le résultat ne change pas (la plus récente gagne)
  const e2 = rejouer([f2, f1, ajout]);
  assert.equal(listeMatin(jour(e2, JOUR), PRODUITS).faits, 0);
});

test("inventaire : comptage et résumé, sans effet sur les prépas", () => {
  const e = nouvelEtat();
  executer(e, { type: "inv_valeur", jour: JOUR, pid: "carottes", valeur: 12 }, ctx("2026-12-02T09:00:00Z"));
  executer(e, { type: "inv_valeur", jour: JOUR, pid: "poireaux", valeur: 500 }, ctx("2026-12-02T09:01:00Z"));
  const v = inventaireVue(jour(e, JOUR), PRODUITS);
  assert.equal(v.comptes, 2);
  assert.equal(v.total, PRODUITS.length);
  assert.equal(listeMatin(jour(e, JOUR), PRODUITS).total, 0); // aucune prépa créée
});

test("menu : quatre champs facultatifs", () => {
  const e = nouvelEtat();
  executer(e, { type: "menu_champ", jour: JOUR, champ: "entree", texte: "Velouté de potimarron" }, ctx("2026-12-02T10:00:00Z"));
  executer(e, { type: "menu_champ", jour: JOUR, champ: "plat", texte: "Blanquette" }, ctx("2026-12-02T10:01:00Z"));
  const m = menuVue(jour(e, JOUR));
  assert.equal(m.entree, "Velouté de potimarron");
  assert.equal(m.dessert, "");
  assert.equal(m.vide, false);
});

test("mails : sujets et contenus", () => {
  const e = nouvelEtat();
  executer(e, { type: "prepa_ajout", jour: JOUR, pid: "poireaux", qte: 800 }, ctx("2026-12-01T18:00:00Z"));
  executer(e, { type: "menu_champ", jour: JOUR, champ: "plat", texte: "Blanquette" }, ctx("2026-12-02T10:00:00Z"));
  executer(e, { type: "inv_valeur", jour: JOUR, pid: "carottes", valeur: 12 }, ctx("2026-12-02T09:00:00Z"));
  const j = jour(e, JOUR);
  const mp = mailPrepas(JOUR, j, PRODUITS);
  assert.match(mp.sujet, /^Prépas à faire — /);
  assert.match(mp.texte, /Poireaux — 800 g/);
  const mm = mailMenu(JOUR, j);
  assert.match(mm.texte, /Plat \/ suggestion du jour : Blanquette/);
  assert.equal(mm.vide, false);
  const mi = mailInventaire(JOUR, j, PRODUITS);
  assert.match(mi.texte, /Carottes aïoli : 12 pièces/);
  assert.match(mi.texte, /1 \/ 37 produits comptés/);
});

test("lireNombre et jour", () => {
  assert.equal(lireNombre("1,5"), 1.5);
  assert.equal(lireNombre(""), null);
  assert.equal(lireNombre("abc"), undefined);
  assert.equal(aujourdhui(new Date("2026-12-02T09:00:00Z")), "2026-12-02");
  assert.equal(demain(new Date("2026-12-02T09:00:00Z")), "2026-12-03");
});
