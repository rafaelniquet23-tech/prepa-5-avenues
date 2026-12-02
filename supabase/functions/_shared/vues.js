/* Vues calculées à partir de l'état d'une journée (lecture seule, pures). */
import { avec } from "./nombres.js";

function libelleItem(x) {
  if (typeof x.qte === "number") return x.texte + " — " + avec(x.qte, x.unite);
  return x.pid ? x.texte + " — à faire" : String(x.texte || "");
}

/**
 * Liste du matin, dans l'ordre du planning.
 * Les produits connus gardent leur rang et leur durée ; les lignes libres passent à la fin.
 * Les blocs partagés (aïoli, tranchage) ne comptent qu'une fois dans la durée.
 */
export function listeMatin(jourEtat, produits) {
  const idx = new Map(produits.map((p, i) => [p.id, { p, i }]));
  const items = Object.values(jourEtat?.preps || {}).filter((x) => !x.retire).map((x) => {
    const ref = x.pid ? idx.get(x.pid) : null;
    const p = ref?.p;
    return {
      id: x.id, pid: x.pid, texte: x.texte, unite: x.unite, qte: x.qte,
      fait: x.fait, fait_at: x.fait_at, libre: !p,
      rang: p ? p.rang : 99, pos: p ? ref.i : x.ordre, duree: p ? (p.duree || 0) : 0, bloc: p?.bloc || "",
      libelle: libelleItem(x),
    };
  });
  items.sort((a, b) => (a.rang - b.rang) || (a.pos - b.pos) || String(a.id).localeCompare(String(b.id)));

  const blocs = new Map(); let horsDuree = false;
  for (const it of items) if (!it.fait) { if (it.duree) blocs.set(it.bloc || it.id, it.duree); else horsDuree = true; }
  const minutes = [...blocs.values()].reduce((a, b) => a + b, 0);
  const faits = items.filter((i) => i.fait).length;
  return { items, faits, total: items.length, minutes, horsDuree, toutPret: items.length > 0 && faits === items.length };
}

/** Inventaire : les 37 produits avec leur valeur comptée (ou null). */
export function inventaireVue(jourEtat, produits) {
  const inv = jourEtat?.inv || {};
  const lignes = produits.map((p) => ({
    pid: p.id, nom: p.nom, unite: p.unite, rayon: p.rayon,
    valeur: typeof inv[p.id]?.valeur === "number" ? inv[p.id].valeur : null,
  }));
  const comptes = lignes.filter((l) => l.valeur != null).length;
  return { lignes, comptes, total: produits.length, complet: produits.length > 0 && comptes === produits.length };
}

/** Menu du jour (quatre champs, tous facultatifs). */
export function menuVue(jourEtat) {
  const m = jourEtat?.menu || {};
  const champ = (k) => String(m[k] || "").trim();
  const v = { entree: champ("entree"), plat: champ("plat"), dessert: champ("dessert"), commentaire: champ("commentaire") };
  v.vide = !(v.entree || v.plat || v.dessert || v.commentaire);
  return v;
}
