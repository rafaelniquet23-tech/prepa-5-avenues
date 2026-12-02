/* Composition des mails (texte simple, lisible). Trois types : prépas, menu, inventaire.
   Utilisé côté serveur pour envoyer, et côté tablette pour l'aperçu. */
import { dateLongue } from "./temps.js";
import { avec } from "./nombres.js";
import { listeMatin, inventaireVue, menuVue } from "./vues.js";
import { LIBELLE_MENU } from "./modele.js";

const enTete = (titre) => "Les Bavards, 5 Avenues\n" + titre + "\n\n";

/** Liste des préparations à faire pour un matin donné. */
export function mailPrepas(date, jourEtat, produits) {
  const v = listeMatin(jourEtat, produits);
  const sujet = "Prépas à faire — " + dateLongue(date);
  const corps = v.items.length ? v.items.map((it) => "- " + it.libelle).join("\n") : "(aucune préparation)";
  return { sujet, texte: enTete(sujet) + corps + "\n", vide: v.items.length === 0 };
}

/** Menu du jour. */
export function mailMenu(date, jourEtat) {
  const m = menuVue(jourEtat);
  const l = [];
  for (const k of ["entree", "plat", "dessert", "commentaire"]) if (m[k]) l.push(LIBELLE_MENU[k] + " : " + m[k]);
  const sujet = "Menu du jour — " + dateLongue(date);
  return { sujet, texte: enTete(sujet) + (l.length ? l.join("\n") : "(menu vide)") + "\n", vide: m.vide };
}

/** Inventaire : seules les valeurs saisies sont listées. */
export function mailInventaire(date, jourEtat, produits) {
  const v = inventaireVue(jourEtat, produits);
  const l = v.lignes.filter((x) => x.valeur != null).map((x) => "- " + x.nom + " : " + avec(x.valeur, x.unite));
  const sujet = "Inventaire — " + dateLongue(date);
  const corps = (l.length ? l.join("\n") : "(aucune valeur saisie)") + "\n\n" + v.comptes + " / " + v.total + " produits comptés.";
  return { sujet, texte: enTete(sujet) + corps + "\n", comptes: v.comptes };
}
