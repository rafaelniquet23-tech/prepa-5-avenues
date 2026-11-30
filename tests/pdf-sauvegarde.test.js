import { test } from "node:test";
import assert from "node:assert/strict";
import { PRODUITS } from "../config/produits.js";
import { nouvelEtat, executer } from "../shared/etat.js";
import { modele, makePdf, pdfStr, htmlImpression } from "../shared/pdf.js";
import { exporter, importer } from "../shared/sauvegarde.js";
import { preparation, aFaire } from "../shared/logique.js";

let n = 0;
const ctx = (iso) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid: () => "id-" + ++n });
const textesPdf = (bytes) => [...Buffer.from(bytes).toString("latin1").matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => m[1].replace(/\\(.)/g, "$1"));

const enc = (t) => pdfStr(t).replace(/\\(.)/g, "$1");

function service() {
  const e = nouvelEtat(), id = "2026-12-02-1";
  executer(e, { type: "demain_ajout", service_id: id, pid: "bechamel", qte: 500 }, ctx("2026-12-01T14:00:00Z"));
  executer(e, { type: "demain_ajout", service_id: id, texte: "Couper (finement) les oignons" }, ctx("2026-12-01T14:01:00Z"));
  for (const [pid, v] of Object.entries({ carottes: 20, bechamel: 100, poireaux: 650, croutons: 1 }))
    executer(e, { type: "stock", service_id: id, pid, stock: v }, ctx("2026-12-02T08:00:00Z"));
  executer(e, { type: "fait", service_id: id, pid: "poireaux", fait: true }, ctx("2026-12-02T09:42:00Z"));
  executer(e, { type: "note", service_id: id, champ: "platjour", texte: "Aïoli « maison » — 12 €" }, ctx("2026-12-02T08:00:00Z"));
  return { e, id };
}

test("critère 10 : le PDF reprend exactement les quantités et notes affichées", () => {
  const { e, id } = service();
  const s = e.services[id];
  const m = modele(s, PRODUITS);
  const textes = textesPdf(makePdf(m));
  const affiche = preparation(s, PRODUITS).todo.map((l) => { const a = aFaire(l); return a.grand + (a.soit ? "  (" + a.soit + ")" : ""); });
  for (const q of affiche) assert.ok(textes.includes(enc(q)), "quantité absente du PDF : " + q);
  assert.ok(textes.includes(enc("Aïoli « maison » — 12 €")));
  assert.ok(textes.includes(enc("Prévu la veille")));
  assert.ok(textes.includes(enc("Béchamel : 500 g")));
  assert.ok(textes.includes(enc("Couper (finement) les oignons")));
  assert.ok(textes.includes("fait 10:42"));
  assert.ok(textes.some((t) => t.startsWith(enc("ATTENTION, produits non comptés"))));
  // la même chose dans la page d'impression
  const html = htmlImpression(m);
  for (const l of m.todo) assert.ok(html.includes(l.grand));
  assert.ok(html.includes("Aïoli « maison » — 12 €"));
  assert.ok(html.includes("Couper (finement) les oignons"));
});

test("PDF valide sur plusieurs pages", () => {
  const e = nouvelEtat(), id = "2026-12-01-1";
  for (const p of PRODUITS) executer(e, { type: "stock", service_id: id, pid: p.id, stock: 0 }, ctx("2026-12-01T08:00:00Z"));
  executer(e, { type: "note", service_id: id, champ: "entree", texte: "mot ".repeat(400) }, ctx("2026-12-01T08:00:00Z"));
  const pdf = Buffer.from(makePdf(modele(e.services[id], PRODUITS))).toString("latin1");
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.trimEnd().endsWith("%%EOF"));
  const count = Number(pdf.match(/\/Count (\d+)/)[1]);
  assert.ok(count >= 2);
  // table xref cohérente : chaque décalage pointe sur « n 0 obj »
  const xref = pdf.slice(pdf.lastIndexOf("xref")).split("\n").slice(3).filter((l) => / n $/.test(l));
  xref.forEach((l, i) => assert.ok(pdf.slice(Number(l.slice(0, 10))).startsWith(i + 1 + " 0 obj")));
});

test("sauvegarde : export puis import redonne le même état", () => {
  const { e } = service();
  const json = JSON.stringify(exporter(e, [{ id: "x" }], new Date("2026-12-02T10:00:00Z")));
  const r = importer(json);
  assert.deepEqual(r.services, JSON.parse(JSON.stringify(e.services)));
  assert.deepEqual(r.enAttente, [{ id: "x" }]);
});

test("sauvegarde : import de la forme « services / lignes / extras » de l'ancienne base", () => {
  const ancien = { services: { "2026-11-28-2": { cle: "2026-11-28-2", entree: "Soupe", lignes: {
    carottes: { nom: "Carottes aïoli", unite: "pièces", cat: "Plats", ordre: 6, rang: 18.1, duree: 15, bloc: "aïoli", par: 3, mini: 30, maxi: 36, stock: 20, fait: true },
  }, extras: { a1: { pid: "", texte: "Oignons", fait: false, ordre: 1 } } } } };
  const r = importer(ancien);
  const s = r.services["2026-11-28-2"];
  assert.equal(s.notes.entree, "Soupe");
  assert.equal(s.lignes.carottes.rayon, "Plats");
  assert.equal(aFaire(s.lignes.carottes).grand, "6 portions");
  assert.equal(s.extras.a1.texte, "Oignons");
  assert.throws(() => importer({ bonjour: 1 }), /n'est pas une sauvegarde/);
  assert.throws(() => importer("{pas du json"));
});
