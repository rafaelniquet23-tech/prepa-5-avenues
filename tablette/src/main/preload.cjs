// Pont minimal entre l'écran et le processus principal (contextIsolation activé, aucun accès Node à l'écran).
const { contextBridge, ipcRenderer } = require("electron");

const appel = (nom) => async (...a) => {
  const r = await ipcRenderer.invoke("prepa:" + nom, ...a);
  if (!r.ok) throw new Error(r.erreur);
  return r.v;
};
const noms = ["init", "jour", "action", "historique", "statut", "synchroniser", "definirPin", "verifierPin", "verrouiller",
  "connexion", "deconnexion", "creerCode", "telephones", "retirerTelephone", "destinataires", "ajouterDestinataire", "retirerDestinataire",
  "enregistrerPdf", "imprimer", "exporter", "importer", "recupererServeur", "pleinEcran", "infos", "demarrageAuto", "quitter"];

contextBridge.exposeInMainWorld("prepa", Object.assign(Object.fromEntries(noms.map((n) => [n, appel(n)])), {
  surStatut: (fn) => ipcRenderer.on("prepa:statut", (_e, s) => fn(s)),
  surSortieRefusee: (fn) => ipcRenderer.on("prepa:sortie-refusee", () => fn()),
}));
