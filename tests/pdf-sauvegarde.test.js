import { test } from "node:test";
import assert from "node:assert/strict";
import { PRODUITS } from "../config/produits.js";
import { nouvelEtat, executer, jour } from "../shared/modele.js";
import { modele, makePdf, pdfStr, htmlImpression } from "../shared/pdf.js";
import { exporter, importer } from "../shared/sauvegarde.js";

let n = 0;
const ctx = (iso) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid: () => "id-" + ++n });
const textesPdf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, "$1"));
const enc = (t) => pdfStr(t).replace(/\\(.)/g, "$1");
const J = "2026-12-08";

function journee() {
  const e = nouvelEtat();
  const a = executer(e, { type: "prepa_ajout", jour: J, pid: "poireaux", qte: 800 }, ctx("2026-12-07T18:00:00Z"));
  executer(e, { type: "prepa_ajout", jour: J, texte: "Couper (finement) les oignons" }, ctx("2026-12-07T18:01:00Z"));
  executer(e, { type: "prepa_fait", jour: J, iid: a[0].donnees.iid, fait: true }, ctx("2026-12-08T08:42:00Z"));
  executer(e, { type: "menu_champ", jour: J, champ: "plat", texte: "Aïoli « maison » — 12 €" }, ctx("2026-12-08T10:00:00Z"));
  return e;
}

test("critère 10 : le PDF reprend les préparations, quantités et le menu affichés", () => {
  const e = journee();
  const m = modele(jour(e, J), PRODUITS, J);
  const textes = textesPdf(makePdf(m));
  assert.ok(textes.includes(enc("Poireaux")));
  assert.ok(textes.includes(enc("800 g")));
  assert.ok(textes.includes(enc("Couper (finement) les oignons")));
  assert.ok(textes.includes("fait 09:42")); // 08:42 UTC = 09:42 Paris (hiver)
  assert.ok(textes.includes(enc("Menu du jour")));
  assert.ok(textes.includes(enc("Aïoli « maison » — 12 €")));
  const html = htmlImpression(m);
  assert.ok(html.includes("800 g") && html.includes("Aïoli « maison » — 12 €") && html.includes("Couper (finement) les oignons"));
});

test("PDF valide sur plusieurs pages", () => {
  const e = nouvelEtat();
  for (let i = 0; i < 60; i++) executer(e, { type: "prepa_ajout", jour: J, texte: "Préparation numéro " + i }, ctx("2026-12-07T18:00:00Z"));
  const pdf = Buffer.from(makePdf(modele(jour(e, J), PRODUITS, J))).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF"));
  assert.ok(Number(pdf.match(/\/Count (\d+)/)[1]) >= 2);
  const xref = pdf.slice(pdf.lastIndexOf("xref")).split("\n").slice(3).filter((l) => / n $/.test(l));
  xref.forEach((l, i) => assert.ok(pdf.slice(Number(l.slice(0, 10))).startsWith(i + 1 + " 0 obj")));
});

test("sauvegarde : export puis import redonne le même état", () => {
  const e = journee();
  const json = JSON.stringify(exporter(e, [{ id: "x" }]));
  const r = importer(json);
  assert.deepEqual(r.jours, JSON.parse(JSON.stringify(e.jours)));
  assert.deepEqual(r.enAttente, [{ id: "x" }]);
  assert.throws(() => importer(JSON.stringify({ bonjour: 1 })), /n'est pas une sauvegarde/);
  assert.throws(() => importer("{pas du json"), /illisible/);
});
