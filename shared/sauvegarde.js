/* Sauvegarde / restauration (format maison, lisible). Contient l'état (toutes les journées) et la file d'envoi. */
export const FORMAT = "prepa-5-avenues";

export function exporter(etat, enAttente = []) {
  return { format: FORMAT, version: 2, exporte_le: new Date().toISOString(), jours: etat.jours || {}, enAttente };
}

/** Accepte le format maison v2 (jours). Renvoie { jours, enAttente }. */
export function importer(texte) {
  let d;
  try { d = JSON.parse(texte); } catch { throw new Error("Fichier illisible (JSON invalide)."); }
  if (d && d.format === FORMAT && d.jours && typeof d.jours === "object") {
    return { jours: d.jours, enAttente: Array.isArray(d.enAttente) ? d.enAttente : [] };
  }
  throw new Error("Ce fichier n'est pas une sauvegarde Prépa 5 Avenues.");
}
