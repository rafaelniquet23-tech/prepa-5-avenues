// Stockage local : aucune perte après coupure, redémarrage ou ligne tronquée.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Stockage } from "../src/main/stockage.js";
import { executer } from "../src/shared/etat.js";
import { PRODUITS } from "../src/config/produits.js";

const dossier = () => fs.mkdtempSync(path.join(os.tmpdir(), "prepa-"));
let n = 0;
const ctx = () => ({ produits: PRODUITS, maintenant: new Date("2026-12-01T08:00:00Z"), uuid: () => "u" + ++n });
function agir(st, a) { const evs = executer(st.etat, a, ctx()); st.ajouter(evs); return evs; }

test("tout est relu après redémarrage, la file d'envoi aussi", () => {
  const d = dossier();
  let st = new Stockage(d);
  agir(st, { type: "stock", service_id: "2026-12-01-1", pid: "carottes", stock: 20 });
  const evs = agir(st, { type: "stock", service_id: "2026-12-01-1", pid: "bechamel", stock: 100 });
  st.accuser([evs[0].id]);
  // pas de fermeture propre (coupure brutale) : on relit tel quel
  st = new Stockage(d);
  assert.equal(st.etat.services["2026-12-01-1"].lignes.carottes.stock, 20);
  assert.equal(st.attente.size, 1);
  assert.ok(st.attente.has([...st.attente.keys()][0]));
});

test("une dernière ligne tronquée (batterie vide pendant l'écriture) est ignorée sans rien perdre d'autre", () => {
  const d = dossier();
  const st = new Stockage(d);
  agir(st, { type: "stock", service_id: "2026-12-01-1", pid: "carottes", stock: 20 });
  fs.appendFileSync(path.join(d, "journal.jsonl"), '{"e":{"id":"x","type":"stock","serv');
  const st2 = new Stockage(d);
  assert.equal(st2.etat.services["2026-12-01-1"].lignes.carottes.stock, 20);
  assert.equal(st2.attente.size, 1);
  agir(st2, { type: "stock", service_id: "2026-12-01-1", pid: "pdt", stock: 3 });
  const st3 = new Stockage(d);
  assert.equal(st3.etat.services["2026-12-01-1"].lignes.pdt.stock, 3);
  assert.equal(st3.attente.size, 2);
});

test("compactage : photo atomique + journal vidé, rien de perdu", () => {
  const d = dossier();
  const st = new Stockage(d);
  for (let i = 0; i < 40; i++) agir(st, { type: "stock", service_id: "2026-12-01-1", pid: "carottes", stock: i });
  st.compacterSiBesoin(true);
  assert.equal(fs.readFileSync(path.join(d, "journal.jsonl"), "utf8"), "");
  agir(st, { type: "stock", service_id: "2026-12-01-1", pid: "pdt", stock: 7 });
  const st2 = new Stockage(d);
  assert.equal(st2.etat.services["2026-12-01-1"].lignes.carottes.stock, 39);
  assert.equal(st2.etat.services["2026-12-01-1"].lignes.pdt.stock, 7);
  assert.equal(st2.attente.size, 41);
  // ordre d'envoi conservé (celui des actions)
  assert.equal(st2.enAttente().at(-1).donnees.pid, "pdt");
});

test("événement refusé par le serveur : retiré de la file, conservé à part", () => {
  const d = dossier();
  const st = new Stockage(d);
  const [ev] = agir(st, { type: "stock", service_id: "2026-12-01-1", pid: "carottes", stock: 1 });
  st.rejeter(Object.assign({}, ev, { erreur: "test" }));
  const st2 = new Stockage(d);
  assert.equal(st2.attente.size, 0);
  assert.equal(st2.rejetes.length, 1);
});
