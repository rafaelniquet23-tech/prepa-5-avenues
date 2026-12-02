/* Mise en forme des nombres en français. Module pur, partagé tablette / téléphone / serveur. */
const NF = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
export const fmt = (n) => NF.format(n).replace(/ | /g, " ");
export const avec = (n, u) => fmt(n) + (u ? " " + u : "");

/** Saisie « 1,5 » → 1.5 ; vide → null ; invalide → undefined */
export function lireNombre(v) {
  v = String(v ?? "").trim().replace(",", ".");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}
