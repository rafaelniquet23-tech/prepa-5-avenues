/* Stockage sur la tablette, résistant aux coupures de courant.
   - journal.jsonl : une ligne par fait (événement, accusé d'envoi), écrite puis fsync AVANT de répondre à l'écran ;
   - etat.json : photo compacte (état + file d'envoi), réécrite de façon atomique (fichier temporaire + renommage).
   Au démarrage : photo + relecture du journal ; une dernière ligne tronquée (coupure pendant l'écriture) est ignorée. */
import fs from "node:fs";
import path from "node:path";
import { nouvelEtat, appliquer } from "../shared/etat.js";

const LIMITE_JOURNAL = 3000;

export function ecrireAtomique(fichier, texte) {
  const tmp = fichier + ".tmp";
  const fd = fs.openSync(tmp, "w");
  try { fs.writeSync(fd, texte); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, fichier);
  try { const d = fs.openSync(path.dirname(fichier), "r"); fs.fsyncSync(d); fs.closeSync(d); } catch { /* Windows : sans objet */ }
}

export class Stockage {
  constructor(dossier) {
    this.dossier = dossier;
    fs.mkdirSync(dossier, { recursive: true });
    this.fPhoto = path.join(dossier, "etat.json");
    this.fJournal = path.join(dossier, "journal.jsonl");
    this.etat = nouvelEtat();
    this.attente = new Map(); // id → événement non confirmé par le serveur (ordre d'insertion conservé)
    this.rejetes = [];
    this.lignes = 0;
    this.charger();
    this.fd = fs.openSync(this.fJournal, "a");
  }

  charger() {
    if (fs.existsSync(this.fPhoto)) {
      const p = JSON.parse(fs.readFileSync(this.fPhoto, "utf8"));
      this.etat = p.etat || nouvelEtat();
      for (const ev of p.attente || []) this.attente.set(ev.id, ev);
      this.rejetes = p.rejetes || [];
    }
    if (!fs.existsSync(this.fJournal)) return;
    const brut = fs.readFileSync(this.fJournal, "utf8");
    let valide = 0;
    for (const ligne of brut.split("\n")) {
      if (!ligne) { valide += 1; continue; }
      let x;
      try { x = JSON.parse(ligne); } catch { break; } // ligne tronquée par une coupure : on s'arrête là
      valide += Buffer.byteLength(ligne) + 1;
      this.rejouer(x);
      this.lignes++;
    }
    if (valide < Buffer.byteLength(brut)) fs.truncateSync(this.fJournal, Math.min(valide, Buffer.byteLength(brut)));
  }

  rejouer(x) {
    if (x.e) { appliquer(this.etat, x.e); this.attente.set(x.e.id, x.e); }
    if (x.a) for (const id of x.a) this.attente.delete(id);
    if (x.r) for (const ev of x.r) { this.attente.delete(ev.id); this.rejetes.push(ev); }
    if (x.c) { this.etat.services[x.c.id] = x.c; } // service restauré (serveur), sans envoi
  }

  ecrire(x) {
    fs.writeSync(this.fd, JSON.stringify(x) + "\n");
    fs.fsyncSync(this.fd);
    this.lignes++;
  }

  /** Enregistre des événements (déjà appliqués à this.etat par l'appelant) */
  ajouter(evenements) {
    for (const e of evenements) { this.ecrire({ e }); this.attente.set(e.id, e); }
    this.compacterSiBesoin();
  }
  /** Ajoute un événement venant d'ailleurs (import) : l'applique puis l'enregistre */
  appliquerEtAjouter(evenements) { for (const e of evenements) appliquer(this.etat, e); this.ajouter(evenements); }
  accuser(ids) { if (!ids.length) return; this.ecrire({ a: ids }); for (const id of ids) this.attente.delete(id); this.compacterSiBesoin(); }
  rejeter(ev) { this.ecrire({ r: [ev] }); this.attente.delete(ev.id); this.rejetes.push(ev); }
  restaurerService(svc) { this.ecrire({ c: svc }); this.etat.services[svc.id] = svc; }

  enAttente() { return [...this.attente.values()]; }

  compacterSiBesoin(force = false) {
    if (!force && this.lignes < LIMITE_JOURNAL) return;
    ecrireAtomique(this.fPhoto, JSON.stringify({ version: 1, etat: this.etat, attente: this.enAttente(), rejetes: this.rejetes.slice(-200) }));
    fs.closeSync(this.fd);
    fs.writeFileSync(this.fJournal, "");
    this.fd = fs.openSync(this.fJournal, "a");
    this.lignes = 0;
  }

  fermer() { try { this.compacterSiBesoin(true); fs.closeSync(this.fd); } catch { /* déjà fermé */ } }
}

/** Petits réglages (code PIN haché, session du serveur chiffrée par Windows) */
export class Reglages {
  constructor(fichier) { this.fichier = fichier; this.v = fs.existsSync(fichier) ? JSON.parse(fs.readFileSync(fichier, "utf8")) : {}; }
  get(k) { return this.v[k]; }
  set(k, val) { if (val === undefined) delete this.v[k]; else this.v[k] = val; ecrireAtomique(this.fichier, JSON.stringify(this.v)); }
}
