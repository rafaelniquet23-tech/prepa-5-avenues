/* Document de la liste du matin (PDF A4 noir et blanc + impression).
   Le même « modèle » sert au PDF et à l'impression : les deux affichent exactement la même chose. */
import { dateLongue, hhmm } from "./temps.js";
import { avec } from "./nombres.js";
import { listeMatin, menuVue } from "./vues.js";
import { LIBELLE_MENU } from "./modele.js";

export function modele(jourEtat, produits, date) {
  const v = listeMatin(jourEtat, produits);
  const m = menuVue(jourEtat);
  return {
    date, titre: dateLongue(date),
    items: v.items.map((it) => ({
      nom: it.texte,
      qte: typeof it.qte === "number" ? avec(it.qte, it.unite) : (it.pid ? "à faire" : ""),
      fait: !!it.fait, heure: it.fait_at ? hhmm(it.fait_at) : "",
    })),
    menu: ["entree", "plat", "dessert", "commentaire"].map((k) => ({ nom: LIBELLE_MENU[k], texte: m[k] })).filter((x) => x.texte),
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

/** Largeur approchée Helvetica si aucune mesure fournie */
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
  const room = (h) => { if (y - h < 36) { page(); text(40, "Préparations du matin (suite)", 10, true); y -= 22; } };
  const caseFait = (fait) => {
    ops.push("0.8 w 43 " + (y - 1.5) + " 10 10 re S");
    if (fait) ops.push("1.2 w 44.5 " + y + " m 51.5 " + (y + 7) + " l 44.5 " + (y + 7) + " m 51.5 " + y + " l S");
  };
  page();
  text(40, "Les Bavards · 5 Avenues · Préparations du matin", 15, true); y -= 20;
  text(40, m.titre, 12, false); y -= 24;
  text(40, "Fait", 9, true); text(70, "À préparer", 9, true); text(360, "Quantité", 9, true); y -= 5;
  ops.push("1 w 40 " + y + " m 555 " + y + " l S"); y -= 12;
  for (const l of m.items) {
    room(15);
    caseFait(l.fait);
    text(70, l.nom, 10.5, false); if (l.qte) text(360, l.qte, 10.5, true);
    if (l.heure) text(500, "fait " + l.heure, 9, false);
    ops.push("0.3 w 40 " + (y - 4) + " m 555 " + (y - 4) + " l S"); y -= 15;
  }
  if (!m.items.length) { text(70, "Aucune préparation prévue.", 11, false); y -= 16; }
  if (m.menu.length) {
    y -= 10; room(20); text(40, "Menu du jour", 11, true); y -= 16;
    for (const n of m.menu) {
      const rows = couper(n.texte, 10.5, 390, mesure); room(Math.max(1, rows.length) * 13 + 2);
      text(40, n.nom + " :", 10.5, true);
      rows.forEach((r, i) => { if (i) room(13); text(160, r, 10.5, false); y -= 13; });
    }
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
h1{font-size:15pt;margin:0}h2{font-size:12pt;font-weight:400;margin:4px 0 14px}h3{font-size:11pt;margin:14px 0 4px}
table{width:100%;border-collapse:collapse}td,th{border-bottom:.3pt solid #000;padding:3px 4px;text-align:left;vertical-align:top}
th{font-size:9pt;border-bottom:1pt solid #000}.c{display:inline-block;width:10pt;height:10pt;border:.8pt solid #000;text-align:center;line-height:10pt;font-size:9pt}
.q{font-weight:700}.h{font-size:9pt}.n{margin-top:6px}.n b{display:inline-block;width:150pt}
</style></head><body><h1>Les Bavards · 5 Avenues · Préparations du matin</h1><h2>${esc(m.titre)}</h2>
<table><tr><th style="width:18pt">Fait</th><th>À préparer</th><th>Quantité</th><th></th></tr>
${m.items.map((l) => `<tr><td>${caseF(l.fait)}</td><td>${esc(l.nom)}</td><td class="q">${esc(l.qte)}</td><td class="h">${l.heure ? "fait " + l.heure : ""}</td></tr>`).join("")}
${m.items.length ? "" : `<tr><td></td><td colspan="3">Aucune préparation prévue.</td></tr>`}</table>
${m.menu.length ? `<h3>Menu du jour</h3>${m.menu.map((n) => `<div class="n"><b>${esc(n.nom)} :</b> ${esc(n.texte)}</div>`).join("")}` : ""}
</body></html>`;
}
