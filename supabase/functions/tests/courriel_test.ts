// Vérifie que la composition des mails fonctionne sous Deno (mêmes modules que la fonction « courriel »).
import { PRODUITS } from "../_shared/produits.js";
import { nouvelEtat, executer, jour } from "../_shared/modele.js";
import { mailPrepas, mailMenu, mailInventaire } from "../_shared/courriel.js";

const egal = (a: unknown, b: unknown, m: string) => { if (a !== b) throw new Error(`${m} : attendu ${b}, obtenu ${a}`); };
const contient = (t: string, s: string) => { if (!t.includes(s)) throw new Error(`manque « ${s} » dans :\n${t}`); };

Deno.test("composition des trois mails", () => {
  const e = nouvelEtat(), j = "2026-12-08";
  const ctx = (iso: string) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid: () => crypto.randomUUID() });
  executer(e, { type: "prepa_ajout", jour: j, pid: "poireaux", qte: 800 }, ctx("2026-12-07T18:00:00Z"));
  executer(e, { type: "prepa_ajout", jour: j, texte: "Nettoyer la plonge" }, ctx("2026-12-07T18:01:00Z"));
  executer(e, { type: "menu_champ", jour: j, champ: "plat", texte: "Blanquette" }, ctx("2026-12-08T10:00:00Z"));
  executer(e, { type: "inv_valeur", jour: j, pid: "carottes", valeur: 12 }, ctx("2026-12-08T09:00:00Z"));
  const g = jour(e, j);
  contient(mailPrepas(j, g, PRODUITS).texte, "Poireaux — 800 g");
  contient(mailPrepas(j, g, PRODUITS).texte, "Nettoyer la plonge");
  contient(mailMenu(j, g).texte, "Plat / suggestion du jour : Blanquette");
  contient(mailInventaire(j, g, PRODUITS).texte, "Carottes aïoli : 12 pièces");
  egal(mailMenu(j, g).vide, false, "menu non vide");
});
