/* Quelle journée est concernée.
   - Menu du jour et inventaire : la journée en cours.
   - Préparations : le lendemain matin (on les décide en fin de service pour le matin suivant).
   Une « journée » est une chaîne AAAA-MM-JJ en heure de Paris. */
import { paris, ajouterJours } from "./temps.js";

export const aujourdhui = (now) => paris(now).date;
export const demain = (now) => ajouterJours(paris(now).date, 1);
