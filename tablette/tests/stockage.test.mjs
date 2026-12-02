// Stockage local : aucune perte après coupure, redémarrage ou ligne tronquée.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Stockage } from "../src/main/stockage.js";
import { executer } from "../src/shared/modele.js";
import { PRODUITS } from "../src/config/produits.js";

const dossier = () => fs.mkdtempSync(path.join(os.tmpdir(), "prepa-"));
let n = 0;
const ctx = () => ({ produits: PRODUITS, maintenant: new Date("2026-12-01T08:00:00Z"), uuid: () => "u" + ++n });
function agir(st, a) { const evs = executer(st.etat, a, ctx()); st.ajouter(evs); return evs; }
const J = "2026-12-02";

test("tout est relu après redémarrage, la file d'envoi aussi", () => {
  const d = dossier();
  let st = new Stockage(d);
  agir(st, { type: "inv_valeur", jour: J, pid: "carottes", valeur: 20 });
  const evs = agir(st, { type: "inv_valeur", jour: J, pid: "bechamel", valeur: 100 });
  st.accuser([evs[0].id]);
  st = new Stockage(d); // pas de fermeture propre (coupure brutale)
  assert.equal(st.etat.jours[J].inv.carottes.valeur, 20);
  assert.equal(st.attente.size, 1);
});

test("une dernière ligne tronquée (batterie vide pendant l'écriture) est ignorée sans rien perdre d'autre", () => {
  const d = dossier();
  const st = new Stockage(d);
  agir(st, { type: "inv_valeur", jour: J, pid: "carottes", valeur: 20 });
  fs.appendFileSync(path.join(d, "journal.jsonl"), '{"e":{"id":"x","type":"inv_valeur","jo');
  const st2 = new Stockage(d);
  assert.equal(st2.etat.jours[J].inv.carottes.valeur, 20);
  assert.equal(st2.attente.size, 1);
  agir(st2, { type: "prepa_ajout", jour: J, pid: "pdt", qte: 3 });
  const st3 = new Stockage(d);
  assert.equal(Object.values(st3.etat.jours[J].preps)[0].texte, "Pommes de terre aïoli");
  assert.equal(st3.attente.size, 2);
});

test("compactage : photo atomique + journal vidé, rien de perdu", () => {
  const d = dossier();
  const st = new Stockage(d);
  for (let i = 0; i < 40; i++) agir(st, { type: "inv_valeur", jour: J, pid: "carottes", valeur: i });
  st.compacterSiBesoin(true);
  assert.equal(fs.readFileSync(path.join(d, "journal.jsonl"), "utf8"), "");
  agir(st, { type: "inv_valeur", jour: J, pid: "pdt", valeur: 7 });
  const st2 = new Stockage(d);
  assert.equal(st2.etat.jours[J].inv.carottes.valeur, 39);
  assert.equal(st2.etat.jours[J].inv.pdt.valeur, 7);
  assert.equal(st2.attente.size, 41);
  assert.equal(st2.enAttente().at(-1).donnees.pid, "pdt"); // ordre d'envoi conservé
});

test("événement refusé par le serveur : retiré de la file, conservé à part", () => {
  const d = dossier();
  const st = new Stockage(d);
  const [ev] = agir(st, { type: "inv_valeur", jour: J, pid: "carottes", valeur: 1 });
  st.rejeter(Object.assign({}, ev, { erreur: "test" }));
  const st2 = new Stockage(d);
  assert.equal(st2.attente.size, 0);
  assert.equal(st2.rejetes.length, 1);
});

test("une journée récupérée du serveur n'est pas renvoyée", () => {
  const d = dossier();
  const st = new Stockage(d);
  st.restaurerJour({ date: J, preps: {}, inv: { carottes: { valeur: 5, at: "2026-12-02T09:00:00Z" } }, menu: { at: {} } });
  const st2 = new Stockage(d);
  assert.equal(st2.etat.jours[J].inv.carottes.valeur, 5);
  assert.equal(st2.attente.size, 0);
});
