/* Envoi vers Supabase (HTTPS, API REST) : file d'attente persistante, reprise automatique, signal de vie.
   Aucune clé secrète ici : uniquement l'adresse du projet et la clé publique ; la tablette se connecte
   avec son propre compte (mot de passe saisi une fois dans Réglages, jamais stocké en clair). */

const LOT = 200;

export class Synchro {
  /** opts = { serveur, stockage, session: {lire(), ecrire(v)}, version, signalMs, onStatut(statut) } */
  constructor(opts) {
    Object.assign(this, opts);
    this.statut = { etat: "hors_ligne", attente: 0, dernierEnvoi: null, dernierSignal: null, decalageMs: null, message: "" };
    this.attenteMs = 2000;
    this.enCours = null;
    this.minuteur = null;
  }
  configure() { return !!(this.serveur.supabaseUrl && this.serveur.clePublique); }
  connecte() { return !!this.session.lire()?.refresh_token; }

  maj(p) { Object.assign(this.statut, p, { attente: this.stockage.attente.size }); this.onStatut?.(this.statut); }

  async requete(chemin, { methode = "GET", corps, entetes = {}, auth = true } = {}) {
    const h = { apikey: this.serveur.clePublique, "Content-Type": "application/json", ...entetes };
    if (auth) h.Authorization = "Bearer " + (await this.jeton());
    const r = await fetch(this.serveur.supabaseUrl + chemin, { method: methode, headers: h, body: corps === undefined ? undefined : JSON.stringify(corps), signal: AbortSignal.timeout(20000) });
    if (r.status === 401 && auth && !this._reessai) { this._reessai = true; try { this.sessionCourante = null; await this.rafraichir(); return await this.requete(chemin, { methode, corps, entetes, auth }); } finally { this._reessai = false; } }
    const texte = await r.text();
    const json = texte ? (() => { try { return JSON.parse(texte); } catch { return texte; } })() : null;
    if (!r.ok) { const e = new Error("HTTP " + r.status); e.status = r.status; e.corps = json; throw e; }
    return json;
  }

  async connexion(motDePasse) {
    const r = await fetch(this.serveur.supabaseUrl + "/auth/v1/token?grant_type=password", {
      method: "POST", headers: { apikey: this.serveur.clePublique, "Content-Type": "application/json" },
      body: JSON.stringify({ email: this.serveur.emailTablette, password: motDePasse }), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error("Connexion refusée"), { status: r.status });
    this.garder(await r.json());
    this.planifier(0);
  }
  deconnexion() { this.session.ecrire(null); this.sessionCourante = null; this.maj({ etat: "deconnecte" }); }

  garder(s) {
    this.sessionCourante = { access_token: s.access_token, expire: Date.now() + (s.expires_in || 3600) * 1000 - 60000 };
    this.session.ecrire({ refresh_token: s.refresh_token });
  }
  async rafraichir() {
    const rt = this.session.lire()?.refresh_token;
    if (!rt) throw Object.assign(new Error("Non connecté"), { status: 401 });
    const r = await fetch(this.serveur.supabaseUrl + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST", headers: { apikey: this.serveur.clePublique, "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: rt }), signal: AbortSignal.timeout(20000) });
    if (r.status === 400 || r.status === 401) { this.session.ecrire(null); throw Object.assign(new Error("Session expirée"), { status: 401 }); }
    if (!r.ok) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
    this.garder(await r.json());
  }
  async jeton() {
    if (!this.sessionCourante || Date.now() > this.sessionCourante.expire) await this.rafraichir();
    return this.sessionCourante.access_token;
  }

  /** Programme un passage (0 = tout de suite) */
  planifier(ms = 300) { clearTimeout(this.minuteur); this.minuteur = setTimeout(() => this.passer(), ms); }

  async passer() {
    if (this.enCours) return this.enCours;
    this.enCours = (async () => {
      if (!this.configure()) return this.maj({ etat: "non_configure" });
      if (!this.connecte()) return this.maj({ etat: "deconnecte" });
      try {
        while (this.stockage.attente.size) await this.envoyerLot(this.stockage.enAttente().slice(0, LOT));
        if (!this.statut.dernierSignal || Date.now() - Date.parse(this.statut.dernierSignal) >= this.signalMs - 1000) await this.signalDeVie();
        this.attenteMs = 2000;
        this.maj({ etat: "synchronise", message: "" });
        this.planifier(this.signalMs);
      } catch (e) {
        const etat = e.status === 401 && !this.connecte() ? "deconnecte" : "hors_ligne";
        this.maj({ etat, message: e.status ? "Serveur : erreur " + e.status : "Pas de connexion internet" });
        this.planifier(this.attenteMs);
        this.attenteMs = Math.min(this.attenteMs * 2, 60000);
      }
    })();
    try { await this.enCours; } finally { this.enCours = null; }
  }

  async envoyerLot(lot) {
    const lignes = lot.map((e) => ({ id: e.id, type: e.type, service_id: e.service_id, libelle: e.libelle || "", quantite: e.quantite || "", action_at: e.action_at, donnees: e.donnees || {} }));
    try {
      await this.requete("/rest/v1/evenements", { methode: "POST", corps: lignes, entetes: { Prefer: "resolution=ignore-duplicates,return=minimal" } });
      this.stockage.accuser(lot.map((e) => e.id));
      this.maj({ dernierEnvoi: new Date().toISOString() });
    } catch (e) {
      // Donnée refusée par le serveur (et non panne réseau) : isoler l'événement fautif pour ne pas bloquer la file
      if (e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 429) {
        if (lot.length === 1) { this.stockage.rejeter(Object.assign({}, lot[0], { erreur: e.corps })); return; }
        const m = Math.ceil(lot.length / 2);
        await this.envoyerLot(lot.slice(0, m)); await this.envoyerLot(lot.slice(m));
        return;
      }
      throw e;
    }
  }

  async signalDeVie() {
    const t0 = Date.now();
    const serveur = await this.requete("/rest/v1/rpc/signal_de_vie", { methode: "POST", corps: { heure_tablette: new Date(t0).toISOString(), version: this.version } });
    const t1 = Date.now();
    const decalageMs = Date.parse(serveur) - (t0 + t1) / 2; // > 0 : la tablette retarde
    this.maj({ dernierSignal: new Date(t1).toISOString(), decalageMs: Math.round(decalageMs) });
  }

  rpc(nom, corps = {}) { return this.requete("/rest/v1/rpc/" + nom, { methode: "POST", corps }); }
  get(chemin) { return this.requete("/rest/v1/" + chemin); }
}
