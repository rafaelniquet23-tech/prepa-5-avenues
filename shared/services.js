/* Services : midi 7 j/7, soir du mardi au samedi (repris de la référence, en heure de Paris). */
import { paris, ajouterJours, jourSemaine, dateLongue } from "./temps.js";

export const REGLES_DEFAUT = { basculeMidi: 12, basculeSoir: 19, joursSoir: [2, 3, 4, 5, 6] };

export const aSoir = (date, r = REGLES_DEFAUT) => r.joursSoir.includes(jourSemaine(date));
export const existe = (date, s, r = REGLES_DEFAUT) => s === "midi" || (s === "soir" && aSoir(date, r));

/** Service : { date, s: "midi"|"soir", id: "AAAA-MM-JJ-1|2" } */
export const mk = (date, s) => ({ date, s, id: date + "-" + (s === "midi" ? 1 : 2) });
export const depuisId = (id) => mk(id.slice(0, 10), id.endsWith("-1") ? "midi" : "soir");

export function suivant(x, r = REGLES_DEFAUT) {
  return x.s === "midi" && aSoir(x.date, r) ? mk(x.date, "soir") : mk(ajouterJours(x.date, 1), "midi");
}
export function precedent(x, r = REGLES_DEFAUT) {
  if (x.s === "soir") return mk(x.date, "midi");
  const d = ajouterJours(x.date, -1);
  return mk(d, aSoir(d, r) ? "soir" : "midi");
}

/** Service visé par défaut : avant 12 h midi du jour ; de 12 h à 19 h soir du jour s'il existe ; sinon midi du lendemain. */
export function serviceVise(now, r = REGLES_DEFAUT) {
  const p = paris(now), h = p.h + p.min / 60;
  if (h < r.basculeMidi) return mk(p.date, "midi");
  if (aSoir(p.date, r) && h < r.basculeSoir) return mk(p.date, "soir");
  return mk(ajouterJours(p.date, 1), "midi");
}

/** Onglet « Demain » : toujours le midi du jour calendaire suivant (heure de Paris). */
export const cibleDemain = (now) => mk(ajouterJours(paris(now).date, 1), "midi");

/** Bornes de navigation de la référence : du service précédent à deux services après. */
export function bornes(now, r = REGLES_DEFAUT) {
  const up = serviceVise(now, r);
  return { min: precedent(up, r).id, max: suivant(suivant(up, r), r).id, vise: up.id };
}

/** Jeu de seuils : dimanche-lundi ("dimLun") ou mardi-samedi ("marSam") */
export const jeu = (date) => (jourSemaine(date) <= 1 ? "dimLun" : "marSam");

export function titre(x) {
  const t = dateLongue(x.date) + " · " + x.s;
  return t[0].toUpperCase() + t.slice(1);
}
