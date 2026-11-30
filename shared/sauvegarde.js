/* Sauvegarde JSON : export complet de la tablette, et import (format de cette application
   ou forme « services / lignes / extras » de l'ancienne base). */
import { depuisId } from "./services.js";
import { NOTES } from "./logique.js";

export const FORMAT = "prepa-5-avenues";

export function exporter(etat, enAttente, maintenant = new Date()) {
  return { format: FORMAT, version: 1, exporte_le: maintenant.toISOString(), etat, en_attente: enAttente || [] };
}

const nombre = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const idValide = (id) => /^\d{4}-\d{2}-\d{2}-[12]$/.test(id);

function versService(id, src) {
  const x = depuisId(id), notes = {}, lignes = {}, extras = {};
  const n = src.notes || src;
  for (const f of Object.keys(NOTES)) if (typeof n[f] === "string") notes[f] = n[f];
  for (const [pid, l] of Object.entries(src.lignes || {})) {
    if (pid.startsWith("ex-") || !l || typeof l !== "object") continue;
    lignes[pid] = {
      pid, nom: String(l.nom || pid), unite: String(l.unite || ""), rayon: l.rayon || l.cat || "", ordre: nombre(l.ordre) ?? 0,
      rang: nombre(l.rang) ?? 99, duree: nombre(l.duree) ?? 0, bloc: l.bloc || "", par: nombre(l.par) ?? 0,
      mini: nombre(l.mini), maxi: nombre(l.maxi), stock: nombre(l.stock), stock_at: l.stock_at || null,
      fait: !!l.fait, fait_at: l.fait_at || null, fait_maj_at: l.fait_maj_at || null,
    };
  }
  for (const [xid, e] of Object.entries(src.extras || {})) {
    if (!e || typeof e !== "object") continue;
    extras[xid] = { id: xid, pid: e.pid || "", texte: String(e.texte || ""), unite: e.unite || "", qte: nombre(e.qte),
      ordre: nombre(e.ordre) ?? 0, note_at: e.note_at || null, fait: !!e.fait, fait_at: e.fait_at || null,
      fait_maj_at: e.fait_maj_at || null, retire: !!e.retire, retire_at: e.retire_at || null };
  }
  return { id, date: x.date, s: x.s, notes, lignes, extras };
}

/** Lit un fichier de sauvegarde → { services: {id: service}, enAttente: [] } ; lève une erreur lisible sinon */
export function importer(json) {
  const d = typeof json === "string" ? JSON.parse(json) : json;
  if (!d || typeof d !== "object") throw new Error("Fichier illisible.");
  let brut;
  if (d.format === FORMAT) brut = d.etat?.services || {};
  else if (Array.isArray(d.services)) brut = Object.fromEntries(d.services.map((s) => [s.id || s.cle, s]));
  else if (d.services && typeof d.services === "object") brut = d.services;
  else throw new Error("Ce fichier n'est pas une sauvegarde de préparation.");
  const services = {};
  for (const [id, s] of Object.entries(brut)) if (idValide(id) && s) services[id] = versService(id, s);
  if (!Object.keys(services).length) throw new Error("Aucun service trouvé dans ce fichier.");
  return { services, enAttente: d.format === FORMAT && Array.isArray(d.en_attente) ? d.en_attente : [] };
}
