/* État de la cuisine = résultat de l'application des événements, dans l'ordre.
   Même règle côté tablette (ce fichier) et côté serveur (déclencheur SQL). */
import { depuisId, cibleDemain } from "./services.js";
import { fiche, resume, aFaire, libelleExtra, NOTES } from "./logique.js";

export const nouvelEtat = () => ({ services: {} });

export function service(etat, id) {
  if (!etat.services[id]) {
    const x = depuisId(id);
    etat.services[id] = { id, date: x.date, s: x.s, notes: {}, lignes: {}, extras: {} };
  }
  return etat.services[id];
}

const t = (iso) => Date.parse(iso || 0) || 0;

/** Applique un événement { id, type, service_id, action_at, donnees }. Renvoie true si l'état a changé. */
export function appliquer(etat, ev) {
  const d = ev.donnees || {}, at = ev.action_at;
  if (ev.type === "etat_complet") { etat.services[ev.service_id] = structuredClone(d.service); return true; }
  const s = service(etat, ev.service_id);
  switch (ev.type) {
    case "stock": {
      const l = s.lignes[d.pid];
      if (l && t(l.stock_at) > t(at)) return false;
      const nl = Object.assign({}, l, d.fiche || {}, { pid: d.pid, stock: d.stock, stock_at: at });
      // Modifier un stock décoche le « fait » du produit
      if (!l || t(l.fait_maj_at) <= t(at)) Object.assign(nl, { fait: false, fait_at: null, fait_maj_at: at });
      s.lignes[d.pid] = nl;
      return true;
    }
    case "fait": {
      const l = s.lignes[d.pid];
      if (!l || t(l.fait_maj_at) > t(at)) return false;
      Object.assign(l, { fait: !!d.fait, fait_at: d.fait ? at : null, fait_maj_at: at });
      return true;
    }
    case "note":
      if (!(d.champ in NOTES)) return false;
      s.notes[d.champ] = String(d.texte || "");
      return true;
    case "demain_ajout":
      if (s.extras[d.xid]) return false;
      s.extras[d.xid] = { id: d.xid, pid: d.pid || "", texte: d.texte, unite: d.unite || "", qte: d.qte ?? null,
        ordre: d.ordre ?? t(at), note_at: at, fait: false, fait_at: null, fait_maj_at: at, retire: false, retire_at: null };
      return true;
    case "demain_retrait": {
      const x = s.extras[d.xid];
      if (!x || x.retire) return false;
      Object.assign(x, { retire: true, retire_at: at });
      return true;
    }
    case "veille_fait": {
      const x = s.extras[d.xid];
      if (!x || t(x.fait_maj_at) > t(at)) return false;
      Object.assign(x, { fait: !!d.fait, fait_at: d.fait ? at : null, fait_maj_at: at });
      return true;
    }
    default:
      return false; // stock_complet, tout_pret : purement informatifs
  }
}

/**
 * Transforme une action de l'écran en événements (avec identifiant unique et heure de la tablette),
 * les applique à l'état et ajoute « stock compté » / « tout est prêt » au bon moment.
 * ctx = { produits, maintenant: Date, uuid: () => string }
 */
export function executer(etat, action, ctx) {
  const { produits, maintenant, uuid } = ctx;
  const at = maintenant.toISOString();
  const svc = depuisId(action.service_id);
  const s = service(etat, svc.id);
  const avant = resume(s, produits, svc);
  const ev = { id: uuid(), type: action.type, service_id: svc.id, action_at: at, libelle: "", quantite: "", donnees: {} };
  const p = action.pid ? produits.find((x) => x.id === action.pid) : null;

  switch (action.type) {
    case "stock": {
      if (!p) return [];
      const ancien = s.lignes[p.id]?.stock ?? null;
      if (ancien === action.stock) return [];
      ev.donnees = { pid: p.id, stock: action.stock, fiche: fiche(p, svc, produits) };
      ev.libelle = p.nom;
      ev.quantite = action.stock == null ? "non compté" : String(action.stock);
      break;
    }
    case "fait": {
      const l = s.lignes[action.pid];
      if (!l || !!l.fait === !!action.fait) return [];
      ev.donnees = { pid: l.pid, fait: !!action.fait };
      ev.libelle = l.nom; ev.quantite = aFaire(l).grand;
      break;
    }
    case "note":
      if (!(action.champ in NOTES) || (s.notes[action.champ] || "") === action.texte) return [];
      ev.donnees = { champ: action.champ, texte: action.texte };
      ev.libelle = NOTES[action.champ];
      break;
    case "demain_ajout": {
      // l'onglet « Demain » vise toujours le midi du jour calendaire suivant
      if (svc.id !== cibleDemain(maintenant).id) return [];
      const x = p ? { pid: p.id, texte: p.nom, unite: p.unite, qte: action.qte ?? null }
        : { pid: "", texte: String(action.texte || "").trim().slice(0, 200), unite: "", qte: null };
      if (!x.texte) return [];
      ev.donnees = Object.assign({ xid: uuid(), ordre: maintenant.getTime() }, x);
      ev.libelle = libelleExtra(x);
      break;
    }
    case "demain_retrait": {
      const x = s.extras[action.xid];
      if (!x || x.retire) return [];
      ev.donnees = { xid: x.id }; ev.libelle = libelleExtra(x);
      break;
    }
    case "veille_fait": {
      const x = s.extras[action.xid];
      if (!x || x.retire || !!x.fait === !!action.fait) return [];
      ev.donnees = { xid: x.id, fait: !!action.fait }; ev.libelle = libelleExtra(x);
      break;
    }
    default:
      return [];
  }
  appliquer(etat, ev);
  const apres = resume(s, produits, svc);
  ev.donnees.etat = apres;
  const out = [ev];
  const info = (type, extra) => out.push({ id: uuid(), type, service_id: svc.id, action_at: at, libelle: "", quantite: "",
    donnees: Object.assign({ etat: apres }, extra) });
  if (apres.nb_comptes === apres.nb_produits && avant.nb_comptes < avant.nb_produits && action.type === "stock")
    info("stock_complet", { nb_a_faire: apres.nb_a_faire + apres.veille_total });
  if (!avant.tout_pret && apres.tout_pret) info("tout_pret", {});
  return out;
}
