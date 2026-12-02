// La fonction serveur « courriel » utilise des copies de la logique partagée (Deno ne lit pas hors de son dossier).
// Ce test garantit que ces copies restent identiques à la source, pour une seule vérité tablette / serveur.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const lire = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("les fichiers partagés avec le serveur sont identiques à la source", () => {
  for (const f of ["temps.js", "nombres.js", "modele.js", "vues.js", "courriel.js"])
    assert.equal(lire("supabase/functions/_shared/" + f), lire("shared/" + f), f);
  assert.equal(lire("supabase/functions/_shared/produits.js"), lire("config/produits.js"), "produits.js");
});
