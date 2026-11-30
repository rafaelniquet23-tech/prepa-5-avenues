/* Document d'un service (PDF A4 noir et blanc + impression), repris de la référence.
   Le même « modèle » sert au PDF et à l'impression : les deux affichent exactement la même chose. */
import { titre, depuisId } from "./services.js";
import { preparation, aFaire, libelleExtra, NOTES } from "./logique.js";
import { hhmm } from "./temps.js";

export function modele(svcEtat, produits, id = svcEtat.id) {
  const svc = depuisId(id);
  const p = preparation(svcEtat, produits, svc);
  return {
    id, titre: titre(svc),
    veille: p.veille.map((x) => ({ texte: libelleExtra(x), fait: !!x.fait, heure: x.fait_at ? hhmm(x.fait_at) : "" })),
    todo: p.todo.map((l) => { const a = aFaire(l); return { nom: l.nom, grand: a.grand, soit: a.soit, fait: !!l.fait, heure: l.fait_at ? hhmm(l.fait_at) : "" }; }),
    manquants: p.manquants,
    notes: Object.entries(NOTES).map(([f, nom]) => ({ nom, texte: (svcEtat.notes || {})[f] || "" })),
  };
}

const WIN = { "€": 128, "…": 133, "Œ": 140, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "œ": 156, "−": 45, "½": 189 };
export function pdfStr(t) {
  let out = "";
  for (const ch of String(t).normalize("NFC").replace(/\s/g, " ")) {
    let c = WIN[ch] || ch.codePointAt(0);
    if (c > 255 || c < 32) c = 63;
    const x = String.fromCharCode(c); out += x === "(" || x === ")" || x === "\\" ? "\\" + x : x;
  }
  return out;
}

/** Largeur approchée Helvetica (0,5 em par caractère, 0,28 pour les espaces et lettres fines) si aucune mesure fournie */
export const mesureApprochee = (t, size) => [...String(t)].reduce((w, c) => w + (" iltfjr.,;:'!|".includes(c) ? 0.28 : /[A-ZÀ-ÖØ-Þmw]/.test(c) ? 0.72 : 0.55) * size, 0);

function couper(t, size, max, mesure) {
  const out = []; let line = "";
  for (let w of String(t).split(/\s+/).filter(Boolean)) {
    const essai = line ? line + " " + w : w;
    if (mesure(essai, size) <= max) { line = essai; continue; }
    if (line) out.push(line);
    while (mesure(w, size) > max) { let n = w.length - 1; while (n > 1 && mesure(w.slice(0, n), size) > max) n--; out.push(w.slice(0, n)); w = w.slice(n); }
    line = w;
  }
  if (line) out.push(line);
  return out;
}

/** PDF 1.4, Helvetica WinAnsi, A4 (595 × 842 pt). mesure(texte, taille) → largeur en points. */
export function makePdf(m, mesure = mesureApprochee) {
  const pages = []; let ops, y;
  const text = (x, t, size, bold) => ops.push("BT /F" + (bold ? 2 : 1) + " " + size + " Tf " + x + " " + y + " Td (" + pdfStr(t) + ") Tj ET");
  const page = () => { ops = []; pages.push(ops); y = 802; };
  const room = (h) => { if (y - h < 36) { page(); text(40, m.titre + " (suite)", 10, true); y -= 22; } };
  const caseFait = (fait) => {
    ops.push("0.8 w 43 " + (y - 1.5) + " 10 10 re S");
    if (fait) ops.push("1.2 w 44.5 " + y + " m 51.5 " + (y + 7) + " l 44.5 " + (y + 7) + " m 51.5 " + y + " l S");
  };
  page();
  text(40, "Les Bavards · 5 Avenues · Liste de préparation", 15, true); y -= 20;
  text(40, m.titre, 12, false); y -= 24;
  if (m.veille.length) {
    text(40, "Prévu la veille", 11, true); y -= 17;
    for (const x of m.veille) {
      const rows = couper(x.texte, 10.5, 400, mesure); room(rows.length * 13 + 2);
      caseFait(x.fait);
      if (x.heure) text(500, "fait " + x.heure, 9, false);
      for (const r of rows) { text(70, r, 10.5, false); y -= 13; }
      y -= 2;
    }
    y -= 8; room(40);
  }
  text(40, "Fait", 9, true); text(70, "Produit", 9, true); text(330, "À faire", 9, true); y -= 5;
  ops.push("1 w 40 " + y + " m 555 " + y + " l S"); y -= 12;
  for (const l of m.todo) {
    room(15);
    caseFait(l.fait);
    text(70, l.nom, 10.5, false); text(330, l.grand + (l.soit ? "  (" + l.soit + ")" : ""), 10.5, true);
    if (l.heure) text(500, "fait " + l.heure, 9, false);
    ops.push("0.3 w 40 " + (y - 4) + " m 555 " + (y - 4) + " l S"); y -= 15;
  }
  if (!m.todo.length) { text(70, "Aucune préparation parmi les produits comptés.", 11, false); y -= 16; }
  if (m.manquants.length) {
    y -= 6;
    for (const r of couper("ATTENTION, produits non comptés : " + m.manquants.join(", ") + ".", 9, 500, mesure)) { room(12); text(40, r, 9, true); y -= 12; }
  }
  for (const n of m.notes) {
    const rows = couper(n.texte, 10.5, 390, mesure);
    room(Math.max(1, rows.length) * 13 + 8); y -= 8;
    text(40, n.nom + " :", 10.5, true);
    if (!rows.length) { ops.push("0.3 w 150 " + (y - 2) + " m 555 " + (y - 2) + " l S"); y -= 13; }
    for (const r of rows) { room(13); text(150, r, 10.5, false); y -= 13; }
  }
  const objs = ["<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count " + pages.length + " /Kids [" + pages.map((_, i) => (5 + 2 * i) + " 0 R").join(" ") + "] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"];
  pages.forEach((o, i) => {
    const body = o.join("\n");
    objs.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents " + (6 + 2 * i) + " 0 R >>",
      "<< /Length " + body.length + " >>\nstream\n" + body + "\nendstream");
  });
  let out = "%PDF-1.4\n"; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += (i + 1) + " 0 obj\n" + o + "\nendobj\n"; });
  const xref = out.length;
  out += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + off.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("")
    + "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/** Même contenu que le PDF, en HTML pour l'impression (noir et blanc, A4) */
export function htmlImpression(m) {
  const caseF = (f) => `<span class="c">${f ? "✕" : ""}</span>`;
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(m.titre)}</title><style>
@page{size:A4;margin:14mm}body{font:11pt Helvetica,Arial,sans-serif;color:#000;background:#fff}
h1{font-size:15pt;margin:0}h2{font-size:12pt;font-weight:400;margin:4px 0 14px}h3{font-size:11pt;margin:10px 0 4px}
table{width:100%;border-collapse:collapse}td,th{border-bottom:.3pt solid #000;padding:3px 4px;text-align:left;vertical-align:top}
th{font-size:9pt;border-bottom:1pt solid #000}.c{display:inline-block;width:10pt;height:10pt;border:.8pt solid #000;text-align:center;line-height:10pt;font-size:9pt}
.q{font-weight:700}.h{font-size:9pt}.att{font-weight:700;font-size:9pt;margin-top:8px}.n{margin-top:8px}.n b{display:inline-block;width:110pt}
</style></head><body><h1>Les Bavards · 5 Avenues · Liste de préparation</h1><h2>${esc(m.titre)}</h2>
${m.veille.length ? `<h3>Prévu la veille</h3><table>${m.veille.map((x) => `<tr><td style="width:18pt">${caseF(x.fait)}</td><td>${esc(x.texte)}</td><td class="h">${x.heure ? "fait " + x.heure : ""}</td></tr>`).join("")}</table>` : ""}
<table><tr><th style="width:18pt">Fait</th><th>Produit</th><th>À faire</th><th></th></tr>
${m.todo.map((l) => `<tr><td>${caseF(l.fait)}</td><td>${esc(l.nom)}</td><td class="q">${esc(l.grand)}${l.soit ? " (" + esc(l.soit) + ")" : ""}</td><td class="h">${l.heure ? "fait " + l.heure : ""}</td></tr>`).join("")}
${m.todo.length ? "" : `<tr><td></td><td colspan="3">Aucune préparation parmi les produits comptés.</td></tr>`}</table>
${m.manquants.length ? `<p class="att">ATTENTION, produits non comptés : ${esc(m.manquants.join(", "))}.</p>` : ""}
${m.notes.map((n) => `<div class="n"><b>${esc(n.nom)} :</b> ${esc(n.texte) || "________________________________"}</div>`).join("")}
</body></html>`;
}
