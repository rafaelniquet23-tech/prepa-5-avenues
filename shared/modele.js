/* Nouveau modèle : chaque journée a trois parties indépendantes
     preps  : liste des préparations à faire ce matin-là (décidée la veille)
     inv    : inventaire (comptage libre des produits), sans effet sur les preps
     menu   : entrée / plat / dessert / commentaire du jour
   État = résultat de l'application des événements, dans n'importe quel ordre
   (chaque champ garde l'heure de sa dernière modification). Même règle tablette et serveur. */
import { avec } from "./nombres.js";

export const CHAMPS_MENU = ["entree", "plat", "dessert", "commentaire"];
export const LIBELLE_MENU = {
  entree: "Entrée du jour", plat: "Plat / suggestion du jour",
  dessert: "Dessert du jour", commentaire: "Commentaire",
};

export const section = (type) =>
  type.startsWith("prepa_") ? "prepas" : type.startsWith("inv_") ? "inventaire" : type.startsWith("menu_") ? "menu" : "";

export const nouvelEtat = () => ({ jours: {} });

export function jour(etat, d) {
  if (!etat.jours[d]) etat.jours[d] = { date: d, preps: {}, inv: {}, menu: { at: {} } };
  return etat.jours[d];
}

const t = (iso) => Date.parse(iso || 0) || 0;

export function libellePrepa(x) {
  if (typeof x.qte === "number") return x.texte + " : " + avec(x.qte, x.unite);
  return x.pid ? x.texte + " : à faire" : String(x.texte || "");
}

/** Applique un événement { id, type, jour, action_at, donnees }. Renvoie true si l'état a changé. */
export function appliquer(etat, ev) {
  const d = ev.donnees || {}, at = ev.action_at;
  if (ev.type === "jour_complet") { etat.jours[ev.jour] = structuredClone(d.jour); return true; }
  const j = jour(etat, ev.jour);
  switch (ev.type) {
    case "prepa_ajout":
      if (j.preps[d.iid]) return false;
      j.preps[d.iid] = {
        id: d.iid, pid: d.pid || "", texte: d.texte, unite: d.unite || "", qte: d.qte ?? null,
        ordre: d.ordre ?? t(at), qte_maj_at: at,
        fait: false, fait_at: null, fait_maj_at: at, retire: false, retire_at: null,
      };
      return true;
    case "prepa_qte": {
      const x = j.preps[d.iid];
      if (!x || t(x.qte_maj_at) > t(at)) return false;
      x.qte = typeof d.qte === "number" ? d.qte : null; x.qte_maj_at = at;
      return true;
    }
    case "prepa_retrait": {
      const x = j.preps[d.iid];
      if (!x || x.retire) return false;
      Object.assign(x, { retire: true, retire_at: at });
      return true;
    }
    case "prepa_fait": {
      const x = j.preps[d.iid];
      if (!x || t(x.fait_maj_at) > t(at)) return false;
      Object.assign(x, { fait: !!d.fait, fait_at: d.fait ? at : null, fait_maj_at: at });
      return true;
    }
    case "inv_valeur": {
      const c = j.inv[d.pid];
      if (c && t(c.at) > t(at)) return false;
      j.inv[d.pid] = { valeur: typeof d.valeur === "number" ? d.valeur : null, at };
      return true;
    }
    case "menu_champ": {
      if (!CHAMPS_MENU.includes(d.champ)) return false;
      if (j.menu.at[d.champ] && t(j.menu.at[d.champ]) > t(at)) return false;
      j.menu[d.champ] = String(d.texte || ""); j.menu.at[d.champ] = at;
      return true;
    }
    default:
      return false;
  }
}

/**
 * Transforme une action de l'écran en événement (identifiant unique + heure de l'appareil) et l'applique.
 * ctx = { produits, maintenant: Date, uuid: () => string }
 */
export function executer(etat, action, ctx) {
  const { produits, maintenant, uuid } = ctx;
  const at = maintenant.toISOString();
  const j = jour(etat, action.jour);
  const ev = { id: uuid(), type: action.type, jour: action.jour, section: section(action.type), action_at: at, libelle: "", quantite: "", donnees: {} };
  const p = action.pid ? produits.find((x) => x.id === action.pid) : null;

  switch (action.type) {
    case "prepa_ajout": {
      const base = p
        ? { pid: p.id, texte: p.nom, unite: p.unite }
        : { pid: "", texte: String(action.texte || "").trim().slice(0, 200), unite: "" };
      if (!base.texte) return [];
      ev.donnees = Object.assign({ iid: uuid(), ordre: maintenant.getTime(), qte: typeof action.qte === "number" ? action.qte : null }, base);
      ev.libelle = libellePrepa(ev.donnees);
      break;
    }
    case "prepa_qte": {
      const x = j.preps[action.iid];
      const q = typeof action.qte === "number" ? action.qte : null;
      if (!x || x.retire || (x.qte ?? null) === q) return [];
      ev.donnees = { iid: x.id, qte: q }; ev.libelle = libellePrepa(x);
      break;
    }
    case "prepa_retrait": {
      const x = j.preps[action.iid];
      if (!x || x.retire) return [];
      ev.donnees = { iid: x.id }; ev.libelle = libellePrepa(x);
      break;
    }
    case "prepa_fait": {
      const x = j.preps[action.iid];
      if (!x || x.retire || !!x.fait === !!action.fait) return [];
      ev.donnees = { iid: x.id, fait: !!action.fait }; ev.libelle = libellePrepa(x);
      break;
    }
    case "inv_valeur": {
      if (!p) return [];
      const ancien = j.inv[p.id]?.valeur ?? null;
      const v = typeof action.valeur === "number" ? action.valeur : null;
      if (ancien === v) return [];
      ev.donnees = { pid: p.id, valeur: v };
      ev.libelle = p.nom; ev.quantite = v == null ? "non compté" : String(v);
      break;
    }
    case "menu_champ": {
      if (!CHAMPS_MENU.includes(action.champ)) return [];
      const v = String(action.texte || "").trim().slice(0, 500);
      if ((j.menu[action.champ] || "") === v) return [];
      ev.donnees = { champ: action.champ, texte: v }; ev.libelle = LIBELLE_MENU[action.champ];
      break;
    }
    default:
      return [];
  }
  appliquer(etat, ev);
  return [ev];
}
