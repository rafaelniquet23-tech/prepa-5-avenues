/* Logique métier reprise de la référence (Prepa-5-Avenues.html). Module pur, sans dépendance. */
import { jeu } from "./services.js";

export const NOTES = { entree: "Entrée du jour", suggestion: "Suggestion", platjour: "Plat du jour", salade: "Salade du moment" };

const NF = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
export const fmt = (n) => NF.format(n).replace(/ | /g, " ");
export const avec = (n, u) => fmt(n) + (u ? " " + u : "");
export const val = (n, u) => (n == null ? "–" : fmt(n) + (u === "g" ? " g" : ""));
export const bornesTexte = (x) => "Mini " + val(x.mini, x.unite) + " · Maxi " + val(x.maxi, x.unite);

/** Saisie « 1,5 » → 1.5 ; vide → null ; invalide → undefined */
export function lireNombre(v) {
  v = String(v ?? "").trim().replace(",", ".");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Seuils du produit pour le service (jeu dimanche-lundi ou mardi-samedi) ; null si aucun */
export function seuil(p, svc) {
  const v = p[jeu(svc.date)];
  return v ? { mini: v[0] ?? null, maxi: v[1] ?? null } : null;
}
export const actifs = (produits, svc) => produits.filter((p) => seuil(p, svc));

/** Fiche figée au moment de la saisie (seuils de l'époque conservés dans l'historique) */
export function fiche(p, svc, produits) {
  return Object.assign({
    pid: p.id, nom: p.nom, unite: p.unite, rayon: p.rayon, ordre: produits.indexOf(p),
    rang: p.rang, duree: p.duree || 0, bloc: p.bloc || "", par: p.parPortion || 0,
  }, seuil(p, svc));
}

/** À préparer si stock < mini (ou < maxi quand le mini est vide). Un stock égal au mini ne déclenche rien. */
export const besoin = (l) => typeof l.stock === "number" && l.stock < (l.mini ?? l.maxi ?? -Infinity);

/** Quantité = maxi − stock ; null si le maxi est vide ou inférieur au mini (« À faire » sans quantité) */
export const quantite = (l) =>
  l.maxi == null || (l.mini != null && l.maxi < l.mini) ? null : Math.round((l.maxi - l.stock) * 100) / 100;

/** Texte affiché : quantité, portions d'aïoli arrondies au-dessus, ou « À faire » */
export function aFaire(l) {
  const q = quantite(l);
  if (q === null) return { q, grand: "À faire", soit: "" };
  if (!l.par) return { q, grand: avec(q, l.unite), soit: "" };
  const n = Math.ceil(q / l.par - 1e-9);
  return { q, grand: n + (n > 1 ? " portions" : " portion"), soit: avec(n * l.par, l.unite), portions: n };
}

export const libelleExtra = (x) =>
  x.pid ? x.texte + " : " + (typeof x.qte === "number" ? avec(x.qte, x.unite) : "à faire") : String(x.texte || "");

const trierExtras = (extras) => Object.values(extras || {}).filter((x) => !x.retire)
  .sort((a, b) => (a.ordre - b.ordre) || String(a.id).localeCompare(String(b.id)));

/** Temps restant : chaque bloc partagé (aïoli, tranchage) compte une seule fois */
export function tempsRestant(todo) {
  const blocs = new Map();
  for (const l of todo) if (!l.fait && l.duree) blocs.set(l.bloc || l.pid, l.duree);
  return { minutes: [...blocs.values()].reduce((a, b) => a + b, 0), horsDuree: todo.some((l) => !l.fait && !l.duree) };
}
export const duree = (m) => (m >= 60 ? Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") : m + " min");

/** Liste complète d'un service : prévu la veille, préparations dans l'ordre du planning, non comptés */
export function preparation(svcEtat, produits, svc = svcEtat) {
  const lignes = Object.values(svcEtat?.lignes || {});
  const todo = lignes.filter(besoin).sort((a, b) => (a.rang - b.rang) || (a.ordre - b.ordre));
  const veille = trierExtras(svcEtat?.extras);
  const presents = new Map(lignes.map((l) => [l.pid, l]));
  const liste = actifs(produits, svc);
  const manquants = liste.filter((p) => typeof presents.get(p.id)?.stock !== "number").map((p) => p.nom);
  const comptes = liste.length - manquants.length;
  const faits = todo.filter((l) => l.fait).length, veilleFaits = veille.filter((x) => x.fait).length;
  const t = tempsRestant(todo);
  const complet = liste.length > 0 && manquants.length === 0;
  return {
    todo, veille, manquants, comptes, total: liste.length, faits, veilleFaits,
    tempsRestant: t.minutes, horsDuree: t.horsDuree, complet,
    toutPret: complet && faits === todo.length && veilleFaits === veille.length,
  };
}

/** Résumé envoyé au serveur avec chaque événement (affiché sur les téléphones) */
export function resume(svcEtat, produits, svc) {
  const p = preparation(svcEtat, produits, svc);
  return {
    nb_produits: p.total, nb_comptes: p.comptes, nb_a_faire: p.todo.length, nb_faits: p.faits,
    veille_total: p.veille.length, veille_faits: p.veilleFaits, temps_restant: p.tempsRestant,
    manquants: p.manquants, tout_pret: p.toutPret,
  };
}
