// Conformité de la configuration à la référence, et heure de Paris. La logique du nouveau modèle
// (prépas, inventaire, menu) est testée dans nouveau-modele.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { PRODUITS } from "../config/produits.js";
import { paris, hhmm } from "../shared/temps.js";
import { lireNombre } from "../shared/nombres.js";
import { aujourdhui, demain } from "../shared/jour.js";

test("les 37 produits sont identiques au logiciel actuel", () => {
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

test("heure de Paris, changements d'heure compris", () => {
  assert.equal(hhmm("2026-03-29T00:59:00Z"), "01:59"); // juste avant le passage à l'heure d'été
  assert.equal(hhmm("2026-03-29T01:00:00Z"), "03:00");
  assert.equal(hhmm("2026-10-25T00:59:00Z"), "02:59"); // retour à l'heure d'hiver
  assert.equal(hhmm("2026-10-25T01:00:00Z"), "02:00");
  assert.equal(paris("2026-12-31T23:30:00Z").date, "2027-01-01");
});

test("journée du jour et du lendemain (heure de Paris)", () => {
  assert.equal(aujourdhui(new Date("2026-12-31T23:30:00Z")), "2027-01-01"); // minuit passé à Paris
  assert.equal(demain(new Date("2026-12-31T23:30:00Z")), "2027-01-02");
  assert.equal(lireNombre("2,5"), 2.5);
  assert.equal(lireNombre("x"), undefined);
});
