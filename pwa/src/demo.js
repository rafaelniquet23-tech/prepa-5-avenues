/* Mode démonstration (?demo) : données fictives générées avec la vraie logique, sans serveur. */
import { PRODUITS } from "./config/produits.js";
import { nouvelEtat, executer } from "./shared/etat.js";
import { serviceVise, cibleDemain } from "./shared/services.js";
import { resume } from "./shared/logique.js";
import { paris } from "./shared/temps.js";

export function sourceDemo() {
  const now = Date.now(), e = nouvelEtat(), evs = [];
  const at = (minAvant) => ({ produits: PRODUITS, maintenant: new Date(now - minAvant * 60000), uuid: () => crypto.randomUUID() });
  const svc = serviceVise(new Date()), demain = cibleDemain(new Date());
  const stocks = { bechamel: 100, carottes: 20, pdt: 52, pesto: 0, frites: 0.5, mousse: 9, poireaux: 300, croutons: 1, chorizo: 150 };
  for (const p of PRODUITS) if (!["jus", "speculoos"].includes(p.id)) evs.push(...executer(e, { type: "stock", service_id: svc.id, pid: p.id, stock: stocks[p.id] ?? 1e3 }, at(95)));
  for (const [pid, m] of [["bechamel", 40], ["pesto", 22], ["frites", 6]]) evs.push(...executer(e, { type: "fait", service_id: svc.id, pid, fait: true }, at(m)));
  evs.push(...executer(e, { type: "note", service_id: svc.id, champ: "platjour", texte: "Aïoli de cabillaud" }, at(80)));
  evs.push(...executer(e, { type: "note", service_id: svc.id, champ: "entree", texte: "Velouté de potiron" }, at(80)));
  const dem = (a, m) => executer(e, Object.assign({ service_id: demain.id }, a), at(m));
  evs.push(...dem({ type: "demain_ajout", pid: "bechamel", qte: 500 }, 3), ...dem({ type: "demain_ajout", texte: "Couper les oignons" }, 2));
  const rows = (id) => {
    const s = e.services[id];
    if (!s) return { row: null, lignes: [], extras: [] };
    const r = resume(s, PRODUITS, s);
    return { row: Object.assign({ id, ...s.notes }, r), lignes: Object.values(s.lignes).map((l) => ({ service_id: id, ...l })), extras: Object.values(s.extras).map((x) => ({ service_id: id, ...x })) };
  };
  const lent = (v) => new Promise((ok) => setTimeout(() => ok(structuredClone(v)), 50));
  return {
    service: (id) => lent(rows(id)),
    tablette: () => lent({ dernier_signal: new Date(now - 60000).toISOString(), decalage_ms: 1200, version: "1.0.0" }),
    evenements: (date) => lent(evs.filter((x) => paris(x.action_at).date === date).map((x) => ({ ...x, recu_at: x.action_at, pid: x.donnees.pid, fait: x.donnees.fait })).reverse()),
    historique: () => lent(Object.values(e.services).map((s) => ({ id: s.id, ...resume(s, PRODUITS, s) })).sort((a, b) => b.id.localeCompare(a.id))),
    moi: () => lent({ id: "demo", nom: "Démo", mode: "tout" }),
  };
}
