/* Mode démonstration (?demo) : données fictives générées avec la vraie logique, sans serveur. */
import { PRODUITS } from "./config/produits.js";
import { nouvelEtat, executer, jour } from "./shared/modele.js";
import { aujourdhui, demain } from "./shared/jour.js";

export function sourceDemo() {
  const now = Date.now(), e = nouvelEtat();
  const at = (minAvant) => ({ produits: PRODUITS, maintenant: new Date(now - minAvant * 60000), uuid: () => crypto.randomUUID() });
  const auj = aujourdhui(new Date()), dem = demain(new Date());

  // Prépas décidées hier pour ce matin
  const p1 = executer(e, { type: "prepa_ajout", jour: auj, pid: "suggestion", qte: 20 }, at(800));
  executer(e, { type: "prepa_ajout", jour: auj, pid: "poireaux", qte: 800 }, at(800));
  executer(e, { type: "prepa_ajout", jour: auj, pid: "mousse", qte: 16 }, at(800));
  executer(e, { type: "prepa_ajout", jour: auj, texte: "Couper les oignons" }, at(800));
  executer(e, { type: "prepa_fait", jour: auj, iid: p1[0].donnees.iid, fait: true }, at(40));
  // Inventaire du jour
  for (const [pid, v] of Object.entries({ bechamel: 100, carottes: 20, pdt: 52, chorizo: 150 })) executer(e, { type: "inv_valeur", jour: auj, pid, valeur: v }, at(60));
  // Menu du jour
  executer(e, { type: "menu_champ", jour: auj, champ: "entree", texte: "Velouté de potiron" }, at(50));
  executer(e, { type: "menu_champ", jour: auj, champ: "plat", texte: "Aïoli de cabillaud" }, at(50));
  // Prépas pour demain
  executer(e, { type: "prepa_ajout", jour: dem, pid: "bechamel", qte: 500 }, at(3));
  executer(e, { type: "prepa_ajout", jour: dem, texte: "Éplucher les pommes de terre" }, at(2));

  const lent = (v) => new Promise((ok) => setTimeout(() => ok(structuredClone(v)), 50));
  return {
    jour: (d) => lent(jour(e, d)),
    tablette: () => lent({ dernier_signal: new Date(now - 60000).toISOString(), decalage_ms: 1200, version: "2.0.0" }),
    moi: () => lent({ id: "demo", nom: "iPhone de démonstration" }),
  };
}
