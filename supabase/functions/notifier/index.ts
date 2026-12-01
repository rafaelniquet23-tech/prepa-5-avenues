// Fonction serveur « notifier » : regroupe les événements, compose les textes, envoie les Web Push.
// Appelée par : la base (après un lot d'événements, et chaque minute via pg_cron) avec le secret du coffre,
//               ou un téléphone (notification test) avec sa propre session.
// Secrets (Supabase > Edge Functions > Secrets) : VAPID_KEYS (JSON), VAPID_CONTACT. Clé de service fournie par Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import * as webpush from "jsr:@negrel/webpush@0.5.0";
import { composerLot, alertesAHeureFixe, destinataire, TYPES_COCHES, TYPES_DEMAIN } from "../_shared/notifs.js";
import { paris } from "../_shared/temps.js";
import { mk } from "../_shared/services.js";
import REGLAGES from "../_shared/reglages.json" with { type: "json" };
import { CORS } from "../_shared/cors.js";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
// VAPID_KEYS : JSON, éventuellement en base64 ou avec des guillemets échappés (selon l'outil qui l'a enregistré)
function lireCles(brut: string) {
  const t = brut.trim();
  if (t.startsWith("{")) {
    try { return JSON.parse(t); } catch { return JSON.parse(t.replace(/\\"/g, '"')); }
  }
  return JSON.parse(atob(t));
}
const vapidKeys = await webpush.importVapidKeys(lireCles(Deno.env.get("VAPID_KEYS") ?? "{}"));
const contact = Deno.env.get("VAPID_CONTACT") ?? "mailto:contact@example.invalid";
const dodo = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Notif = { categorie: string; titre: string; corps: string; url: string };
type Abo = { id: number; endpoint: string; p256dh: string; auth: string; telephone_id: string; telephones: { mode: string } | null };

async function abonnements(telephoneId?: string): Promise<Abo[]> {
  let q = db.from("abonnements").select("id, endpoint, p256dh, auth, telephone_id, telephones(mode)");
  if (telephoneId) q = q.eq("telephone_id", telephoneId);
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as Abo[];
}

/** Envoie chaque notification aux téléphones concernés ; supprime les abonnements expirés (404/410). */
async function envoyer(notifs: Notif[], telephoneId?: string) {
  if (!notifs.length) return 0;
  const abos = await abonnements(telephoneId);
  let n = 0;
  for (const notif of notifs) {
    await Promise.all(abos.filter((a) => destinataire(notif.categorie, a.telephones?.mode ?? "tout")).map(async (a) => {
      // une clé éphémère par message (RFC 8291)
      const serveur = await webpush.ApplicationServer.new({ contactInformation: contact, vapidKeys });
      try {
        await serveur.subscribe({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } })
          .pushTextMessage(JSON.stringify({ titre: notif.titre, corps: notif.corps, url: notif.url }), { ttl: REGLAGES.dureeVieSecondes, urgency: webpush.Urgency.High });
        n++;
      } catch (e) {
        const statut = (e as { response?: Response }).response?.status;
        if (statut === 404 || statut === 410) await db.from("abonnements").delete().eq("id", a.id);
        else console.error("push", statut ?? String(e));
      }
    }));
  }
  return n;
}

async function reclamer(types: string[], ageS: number, force = false) {
  const { data, error } = await db.rpc("reclamer", { p_types: types, p_age_s: ageS, p_force: force });
  if (error) throw error;
  return data ?? [];
}

/** Lots d'événements : « tout est prêt » tout de suite, coches après 20 s, « Demain » après 2 min. */
async function traiterEvenements(attendre: boolean) {
  let envoyes = 0;
  for (let tour = 0; tour < 4; tour++) {
    const pret = await reclamer(["tout_pret"], 0);
    let lot = pret.length ? [...pret, ...(await reclamer(TYPES_COCHES, 0, true))] : await reclamer(TYPES_COCHES, REGLAGES.delaiCochesSecondes);
    if (!lot.length && attendre) {
      const { data: ancien } = await db.rpc("plus_ancien_en_attente", { p_types: TYPES_COCHES });
      if (!ancien) break;
      const reste = Date.parse(ancien) + REGLAGES.delaiCochesSecondes * 1000 - Date.now();
      if (reste > 60000) break;
      await dodo(Math.max(0, reste) + 300);
      continue;
    }
    lot = lot.sort((a: { action_at: string }, b: { action_at: string }) => Date.parse(a.action_at) - Date.parse(b.action_at));
    envoyes += await envoyer(composerLot(lot, REGLAGES));
    if (!attendre) break;
  }
  envoyes += await envoyer(composerLot(await reclamer(TYPES_DEMAIN, REGLAGES.delaiDemainSecondes), REGLAGES));
  return envoyes;
}

/** Alertes à heure fixe et silence de la tablette (heure de Paris, une seule fois chacune). */
async function alertes() {
  const maintenant = new Date(), jour = paris(maintenant).date;
  const ids = [mk(jour, "midi").id, mk(jour, "soir").id];
  const [{ data: svcs }, { data: lignes }, { data: extras }, { data: tab }, { data: dernier }] = await Promise.all([
    db.from("services").select("*").in("id", ids),
    db.from("lignes").select("service_id, nom, stock, mini, maxi, fait").in("service_id", ids),
    db.from("extras").select("service_id, texte, fait, retire").in("service_id", ids),
    db.from("tablette").select("*").eq("id", 1).maybeSingle(),
    db.from("services").select("nb_produits").gt("nb_produits", 0).order("id", { ascending: false }).limit(1),
  ]);
  // (PostgREST renvoie les colonnes numeric comme des nombres JSON)
  const grouper = (rows: { service_id: string }[] | null) => (rows ?? []).reduce((m: Record<string, unknown[]>, r) => ((m[r.service_id] ??= []).push(r), m), {});
  const donnees = {
    services: Object.fromEntries((svcs ?? []).map((s) => [s.id, s])),
    lignes: grouper(lignes), extras: grouper(extras), tablette: tab, nbProduits: dernier?.[0]?.nb_produits ?? 0,
  };
  let n = 0;
  for (const a of alertesAHeureFixe(maintenant, donnees, REGLAGES)) {
    const { data: premiere } = await db.rpc("marquer_alerte", { p_cle: a.cle });
    if (premiere) n += await envoyer([a]);
  }
  return n;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("", { status: 405 });
  const corps = await req.json().catch(() => ({}));
  try {
    if (corps.mode === "test") {
      // notification test demandée par un téléphone relié, envoyée à lui seul
      const jeton = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
      const { data } = await db.auth.getUser(jeton);
      const id = data?.user?.id;
      const { data: tel } = id ? await db.from("telephones").select("id").eq("id", id).maybeSingle() : { data: null };
      if (!tel) return Response.json({ erreur: "non autorisé" }, { status: 401, headers: CORS });
      const n = await envoyer([{ categorie: "alerte", titre: "🔔 Notification test", corps: "Les notifications fonctionnent sur ce téléphone.", url: "./" }], id);
      return Response.json({ envoyees: n }, { headers: CORS });
    }
    const { data: ok } = await db.rpc("verifier_cle_notifier", { p_cle: req.headers.get("x-cle-notifier") ?? "" });
    if (!ok) return Response.json({ erreur: "non autorisé" }, { status: 401 });
    const n = corps.mode === "evenement" ? await traiterEvenements(true) : (await traiterEvenements(false)) + (await alertes());
    return Response.json({ envoyees: n });
  } catch (e) {
    console.error(e);
    return Response.json({ erreur: "échec" }, { status: 500 });
  }
});
