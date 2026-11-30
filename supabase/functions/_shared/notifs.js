/* Textes des notifications et règles de regroupement. Module pur (testé sous Node, utilisé sous Deno). */
import { hhmm, paris, jourSemaine } from "./temps.js";
import { mk, aSoir, depuisId } from "./services.js";

export const TYPES_COCHES = ["fait", "veille_fait", "stock_complet", "tout_pret"];
export const TYPES_DEMAIN = ["demain_ajout", "demain_retrait"];

const url = (serviceId) => "./#/service/" + serviceId;
const progression = (e) => e ? (e.nb_faits + e.veille_faits) + "/" + (e.nb_a_faire + e.veille_total) : "";
const demainTexte = (libelle) => String(libelle || "").replace(/ : à faire$/, "").replace(" : ", " ");
const quand = (iso) => hhmm(iso);

function sousTitre(serviceId) {
  const x = depuisId(serviceId);
  const jours = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  return x.s + " · " + jours[jourSemaine(x.date)] + " " + Number(x.date.slice(8)) + (x.date.slice(8) === "01" ? "er" : "");
}

/** Annule les allers-retours (coche puis décoche dans le même lot = rien) ; renvoie les changements nets */
function nets(evs, cle) {
  const groupes = new Map();
  for (const e of evs) { const k = cle(e); if (!groupes.has(k)) groupes.set(k, []); groupes.get(k).push(e); }
  const out = [];
  for (const g of groupes.values()) {
    const premier = g[0], dernier = g.at(-1);
    const initial = !premier.donnees?.fait; // état avant le premier événement du lot
    if (!!dernier.donnees?.fait !== initial) out.push(dernier);
  }
  return out.sort((a, b) => Date.parse(a.action_at) - Date.parse(b.action_at));
}

/**
 * Compose les notifications d'un lot d'événements réservés (déjà triés par heure d'action).
 * Retour : [{ categorie: "info", titre, corps, url }]
 */
export function composerLot(evs, reglages) {
  if (!evs.length) return [];
  const retard = evs.some((e) => Date.parse(e.recu_at) - Date.parse(e.action_at) > reglages.retardResumeSecondes * 1000);
  const coches = nets(evs.filter((e) => e.type === "fait" || e.type === "veille_fait"), (e) => e.type + "/" + e.service_id + "/" + (e.donnees?.pid || e.donnees?.xid));
  const ajouts = evs.filter((e) => e.type === "demain_ajout");
  const retraits = evs.filter((e) => e.type === "demain_retrait");
  const retiresIds = new Set(retraits.map((e) => e.donnees?.xid));
  const ajoutsNets = ajouts.filter((e) => !retiresIds.has(e.donnees?.xid));
  const ajoutsIds = new Set(ajouts.map((e) => e.donnees?.xid));
  const retraitsNets = retraits.filter((e) => !ajoutsIds.has(e.donnees?.xid));
  const complets = evs.filter((e) => e.type === "stock_complet");
  const prets = evs.filter((e) => e.type === "tout_pret");
  const dernierEtat = (sid) => [...evs].reverse().find((e) => e.service_id === sid && e.donnees?.etat)?.donnees.etat;
  const svc = evs.at(-1).service_id;

  // Après une coupure : un seul résumé, avec les heures de la tablette
  if (retard) {
    const items = [
      ...complets.map((e) => ({ t: e.action_at, x: "Stock compté " + quand(e.action_at) })),
      ...coches.map((e) => ({ t: e.action_at, x: (e.donnees.fait ? "✅ " : "↩️ ") + e.libelle + (e.donnees.fait ? " faite " : " décochée ") + quand(e.action_at) })),
      ...ajoutsNets.map((e) => ({ t: e.action_at, x: "📝 Demain : " + demainTexte(e.libelle) + " " + quand(e.action_at) })),
      ...retraitsNets.map((e) => ({ t: e.action_at, x: "📝 Demain : " + demainTexte(e.libelle) + " retiré " + quand(e.action_at) })),
      ...prets.map((e) => ({ t: e.action_at, x: "🎉 Tout est prêt " + quand(e.action_at) })),
    ].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
    if (!items.length) return [];
    const max = 12, texte = items.slice(0, max).map((i) => i.x).join(" · ") + (items.length > max ? " · … (+" + (items.length - max) + ")" : "");
    return [{ categorie: "info", titre: "🔄 Connexion rétablie · " + items.length + " action" + (items.length > 1 ? "s" : "") + " de la tablette", corps: texte, url: url(svc) }];
  }

  const out = [];
  const faites = coches.filter((e) => e.donnees.fait), defaites = coches.filter((e) => !e.donnees.fait);
  for (const e of complets) {
    const n = e.donnees?.nb_a_faire ?? 0;
    out.push({ categorie: "info", titre: "📋 Stock compté à " + quand(e.action_at) + " · " + n + " préparation" + (n > 1 ? "s" : "") + " à faire", corps: sousTitre(e.service_id), url: url(e.service_id) });
  }
  if (prets.length) {
    const p = prets.at(-1);
    out.push({ categorie: "info", titre: "🎉 Tout est prêt à " + quand(p.action_at), corps: sousTitre(p.service_id) + " · " + progression(p.donnees?.etat) + (faites.length ? " · dernières : " + faites.map((e) => e.libelle + " " + quand(e.action_at)).join(", ") : ""), url: url(p.service_id) });
  } else if (faites.length === 1) {
    const e = faites[0];
    out.push({ categorie: "info", titre: "✅ " + e.libelle + (e.quantite && e.quantite !== "À faire" ? " (" + e.quantite + ")" : "") + " faite à " + quand(e.action_at) + " · " + depuisId(e.service_id).s + " " + progression(dernierEtat(e.service_id)), corps: sousTitre(e.service_id), url: url(e.service_id) });
  } else if (faites.length > 1) {
    out.push({ categorie: "info", titre: "✅ " + faites.length + " préparations : " + faites.map((e) => e.libelle + " " + quand(e.action_at)).join(", "), corps: sousTitre(faites.at(-1).service_id) + " · " + progression(dernierEtat(faites.at(-1).service_id)), url: url(faites.at(-1).service_id) });
  }
  if (defaites.length === 1) out.push({ categorie: "info", titre: "↩️ " + defaites[0].libelle + " décochée à " + quand(defaites[0].action_at), corps: sousTitre(defaites[0].service_id), url: url(defaites[0].service_id) });
  else if (defaites.length > 1) out.push({ categorie: "info", titre: "↩️ " + defaites.length + " décochées : " + defaites.map((e) => e.libelle + " " + quand(e.action_at)).join(", "), corps: sousTitre(defaites.at(-1).service_id), url: url(defaites.at(-1).service_id) });
  if (ajoutsNets.length === 1) out.push({ categorie: "info", titre: "📝 Demain : " + demainTexte(ajoutsNets[0].libelle) + " (noté à " + quand(ajoutsNets[0].action_at) + ")", corps: sousTitre(ajoutsNets[0].service_id), url: url(ajoutsNets[0].service_id) });
  else if (ajoutsNets.length > 1) out.push({ categorie: "info", titre: "📝 Demain : " + ajoutsNets.length + " lignes notées (" + quand(ajoutsNets[0].action_at) + "–" + quand(ajoutsNets.at(-1).action_at) + ")", corps: ajoutsNets.map((e) => demainTexte(e.libelle)).join(", "), url: url(ajoutsNets[0].service_id) });
  if (retraitsNets.length) out.push({ categorie: "info", titre: "📝 Demain : " + retraitsNets.map((e) => demainTexte(e.libelle)).join(", ") + " retiré" + (retraitsNets.length > 1 ? "s" : "") + " (" + quand(retraitsNets.at(-1).action_at) + ")", corps: sousTitre(retraitsNets[0].service_id), url: url(retraitsNets[0].service_id) });
  return out;
}

const minutes = (hm) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const besoin = (l) => typeof l.stock === "number" && l.stock < (l.mini ?? l.maxi ?? -Infinity);

/**
 * Alertes à heure fixe et silence de la tablette, calculées en heure de Paris.
 * donnees = { services: {id: row}, lignes: {id: [rows]}, extras: {id: [rows]}, tablette: row, nbProduits }
 * Retour : [{ cle, categorie: "alerte", titre, corps, url }] — la clé sert à n'envoyer qu'une fois.
 */
export function alertesAHeureFixe(maintenant, donnees, reglages) {
  const p = paris(maintenant), m = p.h * 60 + p.min, out = [];
  const dansFenetre = (hm) => m >= minutes(hm) && m < minutes(hm) + reglages.alertes.fenetreMinutes;
  for (const s of ["midi", "soir"]) {
    if (s === "soir" && !aSoir(p.date)) continue; // jamais d'alerte pour un service inexistant
    const x = mk(p.date, s), row = donnees.services[x.id];
    const S = s[0].toUpperCase() + s.slice(1);
    const hStock = reglages.alertes.stockNonCompte[s];
    if (hStock && dansFenetre(hStock)) {
      const total = row?.nb_produits || donnees.nbProduits || 0, comptes = row?.nb_comptes || 0;
      if (!row || comptes < total || total === 0)
        out.push({ cle: "stock:" + x.id, categorie: "alerte", titre: "⚠️ " + S + " : stock pas entièrement compté à " + hStock + (total ? " (" + comptes + "/" + total + ")" : ""), corps: row?.manquants?.length ? "Non comptés : " + row.manquants.slice(0, 8).join(", ") + (row.manquants.length > 8 ? "…" : "") : "Rien n'a encore été compté sur la tablette.", url: url(x.id) });
    }
    const hPrep = reglages.alertes.preparationsNonTerminees[s];
    if (hPrep && dansFenetre(hPrep)) {
      const reste = [...(donnees.lignes[x.id] || []).filter((l) => besoin(l) && !l.fait).map((l) => l.nom),
        ...(donnees.extras[x.id] || []).filter((e) => !e.retire && !e.fait).map((e) => e.texte)];
      if (!row) out.push({ cle: "prep:" + x.id, categorie: "alerte", titre: "⏳ " + S + " : rien n'est saisi sur la tablette à " + hPrep, corps: "Aucune préparation enregistrée pour ce service.", url: url(x.id) });
      else if (reste.length) out.push({ cle: "prep:" + x.id, categorie: "alerte", titre: "⏳ " + S + " : " + reste.length + " préparation" + (reste.length > 1 ? "s" : "") + " non terminée" + (reste.length > 1 ? "s" : "") + " à " + hPrep, corps: reste.slice(0, 8).join(", ") + (reste.length > 8 ? "…" : ""), url: url(x.id) });
    }
    const [deb, fin] = reglages.silenceTablette.plages[s] || [];
    if (deb && m >= minutes(deb) && m < minutes(fin)) {
      const dernier = donnees.tablette?.dernier_signal ? Date.parse(donnees.tablette.dernier_signal) : 0;
      if (maintenant.getTime() - dernier > reglages.silenceTablette.minutes * 60000)
        out.push({ cle: "silence:" + x.id, categorie: "alerte", titre: "📵 Tablette sans signal depuis " + (dernier ? hhmm(new Date(dernier).toISOString()) : "longtemps"), corps: "Vérifiez qu'elle est allumée, l'application ouverte et le wifi connecté.", url: "./" });
    }
  }
  return out;
}

/** Choix des téléphones : « Tout » reçoit tout, « Alertes seulement » ne reçoit que les alertes */
export const destinataire = (categorie, mode) => categorie === "alerte" || mode !== "alertes";
