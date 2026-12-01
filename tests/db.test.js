// Base de données : vraie migration SQL exécutée dans Postgres (PGlite), avec les rôles Supabase simulés.
// Prouve : anonyme ne lit rien ; téléphone en lecture seule ; téléphone retiré = plus d'accès ; appairage ; journal idempotent.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PRODUITS } from "../config/produits.js";
import { nouvelEtat, executer } from "../shared/etat.js";

const STUBS = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;
create schema net; create table net.appels (id serial, url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language sql as $$ insert into net.appels (url, body, headers) values (url, body, headers) returning id $$;
create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('cle_notifier', 'secret-de-test');
`;

let db;
const TABLETTE = { sub: randomUUID(), email: "tablette@bavards.invalid", role: "authenticated" };
const tel = () => ({ sub: randomUUID(), email: "tel-" + randomUUID() + "@telephones.invalid", role: "authenticated" });

/** Exécute une requête sous une identité (null = anonyme, "service" = clé de service) */
async function en(qui, sql, params = []) {
  await db.exec("reset role; select set_config('request.jwt.claims', '', false);");
  if (qui === "service") await db.exec("set role service_role");
  else if (qui) { await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(qui)]); await db.exec("set role authenticated"); }
  else await db.exec("set role anon");
  try { return await db.query(sql, params); } finally { await db.exec("reset role"); }
}
const refuse = async (p) => assert.rejects(p, /permission denied|violates row-level security|interdit|new row violates/);
async function relier(t, nom = "Téléphone") {
  await db.query("insert into auth.users (id, email) values ($1, $2)", [t.sub, t.email]);
  await db.query("insert into public.telephones (id, nom) values ($1, $2)", [t.sub, nom]);
}
async function envoyer(evs, qui = TABLETTE) {
  const rows = evs.map((e) => ({ id: e.id, type: e.type, service_id: e.service_id, libelle: e.libelle || "", quantite: e.quantite || "", action_at: e.action_at, donnees: e.donnees || {} }));
  // équivalent de POST /rest/v1/evenements avec Prefer: resolution=ignore-duplicates
  return en(qui, `insert into public.evenements (id, type, service_id, libelle, quantite, action_at, donnees)
    select id, type, service_id, libelle, quantite, action_at, donnees from jsonb_to_recordset($1::jsonb)
    as x(id uuid, type text, service_id text, libelle text, quantite text, action_at timestamptz, donnees jsonb)
    on conflict (id) do nothing`, [JSON.stringify(rows)]);
}
let n = 0;
const ctx = (iso) => ({ produits: PRODUITS, maintenant: new Date(iso), uuid: randomUUID });

before(async () => {
  db = new PGlite();
  await db.exec(STUBS);
  for (const f of readdirSync(new URL("../supabase/migrations/", import.meta.url)).filter((x) => x.endsWith(".sql")).sort()) {
    if (f.includes("plateforme")) continue; // pg_cron, Realtime : propres à Supabase, non simulés ici
    await db.exec(readFileSync(new URL("../supabase/migrations/" + f, import.meta.url), "utf8"));
  }
  await db.exec("insert into public.parametres values ('url_fonctions', 'https://exemple.supabase.co/functions/v1') on conflict (cle) do update set valeur = excluded.valeur");
});

test("critère 8 : sans appairage, aucune donnée n'est lisible", async () => {
  const etat = nouvelEtat();
  await envoyer(executer(etat, { type: "stock", service_id: "2026-12-01-1", pid: "carottes", stock: 20 }, ctx("2026-12-01T08:00:00Z")));
  for (const t of ["services", "lignes", "extras", "tablette", "evenements", "telephones", "abonnements", "codes_appairage", "parametres", "notifs_traitees", "alertes_envoyees", "essais_appairage"]) {
    await refuse(en(null, `select * from public.${t}`)); // anonyme : aucun droit
    const inconnu = { sub: randomUUID(), email: "x@y.z", role: "authenticated" }; // connecté mais pas relié
    try { const r = await en(inconnu, `select * from public.${t}`); assert.equal(r.rows.length, 0, t); } catch (e) { assert.match(e.message, /permission denied/); }
  }
  await refuse(en(null, "select public.creer_code_appairage()"));
  await refuse(en(null, "insert into public.evenements (id, type, service_id, action_at) values (gen_random_uuid(), 'note', '2026-12-01-1', now())"));
  assert.equal((await en(null, "select public.ping() as p")).rows[0].p, "ok");
});

test("le journal applique chaque action ; un renvoi ne crée ni doublon ni second appel de notification", async () => {
  const etat = nouvelEtat(), id = "2026-12-02-1";
  const evs = [
    ...executer(etat, { type: "stock", service_id: id, pid: "bechamel", stock: 100 }, ctx("2026-12-02T08:00:00Z")),
    ...executer(etat, { type: "fait", service_id: id, pid: "bechamel", fait: true }, ctx("2026-12-02T09:42:00Z")),
  ];
  const avant = (await db.query("select count(*)::int n from net.appels")).rows[0].n;
  await envoyer(evs);
  await envoyer(evs); // renvoi après coupure
  const apres = (await db.query("select count(*)::int n from net.appels")).rows[0].n;
  assert.equal(apres - avant, 1, "un seul appel de notifier pour le lot, aucun pour le renvoi");
  assert.equal((await db.query("select count(*)::int n from public.evenements where service_id = $1", [id])).rows[0].n, 2);
  const l = (await db.query("select stock::float, fait, fait_at from public.lignes where service_id = $1 and pid = 'bechamel'", [id])).rows[0];
  assert.deepEqual([l.stock, l.fait, new Date(l.fait_at).toISOString()], [100, true, "2026-12-02T09:42:00.000Z"]);
  const appel = (await db.query("select url, headers from net.appels order by id desc limit 1")).rows[0];
  assert.equal(appel.url, "https://exemple.supabase.co/functions/v1/notifier");
  assert.equal(appel.headers["x-cle-notifier"], "secret-de-test");
});

test("le serveur calcule le même état que la tablette (stock, coches, notes, Demain, résumé)", async () => {
  const etat = nouvelEtat(), id = "2026-12-04-1", veille = "2026-12-03T14:00:00Z", evs = [];
  evs.push(...executer(etat, { type: "demain_ajout", service_id: id, pid: "pesto", qte: 2 }, ctx(veille)));
  evs.push(...executer(etat, { type: "demain_ajout", service_id: id, texte: "Couper les oignons" }, ctx(veille)));
  const retire = executer(etat, { type: "demain_ajout", service_id: id, texte: "À retirer" }, ctx(veille)); evs.push(...retire);
  evs.push(...executer(etat, { type: "demain_retrait", service_id: id, xid: retire[0].donnees.xid }, ctx(veille)));
  for (const p of PRODUITS) evs.push(...executer(etat, { type: "stock", service_id: id, pid: p.id, stock: p.id === "carottes" ? 20 : 1e6 }, ctx("2026-12-04T08:00:00Z")));
  evs.push(...executer(etat, { type: "fait", service_id: id, pid: "carottes", fait: true }, ctx("2026-12-04T09:00:00Z")));
  evs.push(...executer(etat, { type: "stock", service_id: id, pid: "carottes", stock: 21 }, ctx("2026-12-04T09:05:00Z"))); // décoche
  evs.push(...executer(etat, { type: "fait", service_id: id, pid: "carottes", fait: true }, ctx("2026-12-04T09:10:00Z")));
  evs.push(...executer(etat, { type: "veille_fait", service_id: id, xid: evs[0].donnees.xid, fait: true }, ctx("2026-12-04T09:11:00Z")));
  evs.push(...executer(etat, { type: "note", service_id: id, champ: "salade", texte: "Lentilles" }, ctx("2026-12-04T09:12:00Z")));
  // ordre d'arrivée mélangé : le résultat doit être le même grâce aux heures de la tablette
  await envoyer([...evs].reverse());
  const s = etat.services[id];
  const lignes = (await db.query("select pid, stock::float, fait, fait_at from public.lignes where service_id = $1", [id])).rows;
  assert.equal(lignes.length, 37);
  for (const r of lignes) {
    const l = s.lignes[r.pid];
    assert.equal(r.stock, l.stock, r.pid); assert.equal(r.fait, l.fait, r.pid);
    assert.equal(r.fait_at ? new Date(r.fait_at).toISOString() : null, l.fait_at, r.pid);
  }
  const ex = (await db.query("select id, texte, fait, retire from public.extras where service_id = $1 order by texte", [id])).rows;
  assert.deepEqual(ex.map((x) => [x.texte, x.fait, x.retire]).sort((p, q) => p[0].localeCompare(q[0], "fr")), [["À retirer", false, true], ["Couper les oignons", false, false], ["Pesto", true, false]]);
  const sv = (await db.query("select * from public.services where id = $1", [id])).rows[0];
  const dernier = evs.filter((e) => e.donnees.etat).at(-1).donnees.etat;
  assert.equal(sv.salade, "Lentilles");
  assert.deepEqual([sv.nb_produits, sv.nb_comptes, sv.nb_a_faire, sv.nb_faits, sv.veille_total, sv.veille_faits, sv.tout_pret],
    [dernier.nb_produits, dernier.nb_comptes, dernier.nb_a_faire, dernier.nb_faits, dernier.veille_total, dernier.veille_faits, dernier.tout_pret]);
});

test("le journal est en ajout seul (ni modification ni suppression, même par l'administrateur)", async () => {
  await assert.rejects(db.query("update public.evenements set libelle = 'x'"), /ajout seul/);
  await assert.rejects(db.query("delete from public.evenements"), /ajout seul/);
});

test("téléphone : lit les données de cuisine, ne modifie rien, ne voit pas les abonnements des autres", async () => {
  const a = tel(), b = tel();
  await relier(a, "iPhone Marie"); await relier(b, "Android Paul");
  assert.ok((await en(a, "select * from public.services")).rows.length > 0);
  assert.ok((await en(a, "select * from public.evenements")).rows.length > 0);
  assert.equal((await en(a, "select * from public.tablette")).rows.length, 1);
  // écritures interdites sur la cuisine
  await refuse(en(a, "insert into public.evenements (id, type, service_id, action_at) values (gen_random_uuid(), 'note', '2026-12-01-1', now())"));
  await refuse(en(a, "update public.lignes set stock = 0"));
  await refuse(en(a, "delete from public.services"));
  await refuse(en(a, "update public.tablette set version = 'x'"));
  await refuse(en(a, "select public.signal_de_vie(now(), 'x')"));
  await refuse(en(a, "select public.creer_code_appairage()"));
  await refuse(en(a, "select public.retirer_telephone($1)", [b.sub]));
  await refuse(en(a, "select public.reclamer('{fait}', 0, true)"));
  // ses propres données uniquement
  await en(a, "insert into public.abonnements (endpoint, p256dh, auth) values ('https://push.example/a', 'k', 's')");
  await en(b, "insert into public.abonnements (endpoint, p256dh, auth) values ('https://push.example/b', 'k', 's')");
  assert.deepEqual((await en(a, "select endpoint from public.abonnements")).rows.map((r) => r.endpoint), ["https://push.example/a"]);
  await refuse(en(a, "insert into public.abonnements (telephone_id, endpoint, p256dh, auth) values ($1, 'https://push.example/c', 'k', 's')", [b.sub]));
  assert.equal((await en(a, "delete from public.abonnements where endpoint = 'https://push.example/b'")).affectedRows, 0);
  assert.deepEqual((await en(a, "select nom from public.telephones")).rows.map((r) => r.nom), ["iPhone Marie"]);
  await en(a, "update public.telephones set nom = 'iPhone cuisine', mode = 'alertes', derniere_visite = now()");
  assert.equal((await db.query("select nom from public.telephones where id = $1", [b.sub])).rows[0].nom, "Android Paul");
  await refuse(en(a, "update public.telephones set id = gen_random_uuid()"));
  // la tablette voit la liste des téléphones, pas leurs abonnements
  assert.equal((await en(TABLETTE, "select * from public.telephones")).rows.length, 2);
  assert.equal((await en(TABLETTE, "select * from public.abonnements").catch(() => ({ rows: [] }))).rows.length, 0);
});

test("critère 7 : un téléphone retiré perd immédiatement l'accès et ses abonnements", async () => {
  const c = tel();
  await relier(c, "À retirer");
  await en(c, "insert into public.abonnements (endpoint, p256dh, auth) values ('https://push.example/retire', 'k', 's')");
  assert.ok((await en(c, "select * from public.lignes")).rows.length > 0);
  await en(TABLETTE, "select public.retirer_telephone($1)", [c.sub]);
  // même avec un jeton encore valide, plus rien n'est lisible
  for (const t of ["services", "lignes", "extras", "evenements", "tablette", "telephones", "abonnements"]) assert.equal((await en(c, `select * from public.${t}`)).rows.length, 0, t);
  assert.equal((await db.query("select count(*)::int n from public.abonnements where endpoint = 'https://push.example/retire'")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int n from auth.users where id = $1", [c.sub])).rows[0].n, 0);
});

test("critère 2 : codes d'appairage hachés, 10 minutes, usage unique, essais limités", async () => {
  const r1 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  assert.match(r1.code, /^[A-HJ-NP-Z2-9]{8}$/);
  const stocke = (await db.query("select hash from public.codes_appairage order by id desc limit 1")).rows[0].hash;
  assert.notEqual(stocke, r1.code); assert.equal(stocke.length, 64);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-a') as ok", [r1.code.slice(0, 4) + " " + r1.code.slice(4).toLowerCase()])).rows[0].ok, true);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-b') as ok", [r1.code])).rows[0].ok, false, "seconde utilisation refusée");
  // un nouveau code (second téléphone) est différent et remplace un éventuel code non utilisé
  const r2 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  const r3 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  assert.notEqual(r2.code, r1.code);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-c') as ok", [r2.code])).rows[0].ok, false, "ancien code remplacé");
  // essais limités : 5 échecs depuis la même origine bloquent, même avec le bon code
  for (let i = 0; i < 5; i++) await en("service", "select public.consommer_code('AAAAAAAA', 'ip-d')");
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-d') as ok", [r3.code])).rows[0].ok, false);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-e') as ok", [r3.code])).rows[0].ok, true);
  // expiré
  const r4 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  await db.query("update public.codes_appairage set expire_at = now() - interval '1 second' where utilise_at is null");
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-f') as ok", [r4.code])).rows[0].ok, false);
  await refuse(en(TABLETTE, "select public.consommer_code('X', 'y')"));
});

test("notifications : réservation atomique par lot, une alerte à heure fixe une seule fois", async () => {
  const etat = nouvelEtat(), id = "2026-12-05-1";
  await en("service", "select * from public.reclamer('{fait,veille_fait,stock_complet,tout_pret}', 0, true)"); // vide la file des tests précédents
  executer(etat, { type: "stock", service_id: id, pid: "pesto", stock: 0 }, ctx("2026-12-05T08:00:00Z"));
  executer(etat, { type: "stock", service_id: id, pid: "mayo", stock: 0 }, ctx("2026-12-05T08:00:00Z"));
  const evs = [...executer(etat, { type: "fait", service_id: id, pid: "pesto", fait: true }, ctx("2026-12-05T09:42:00Z")),
    ...executer(etat, { type: "fait", service_id: id, pid: "mayo", fait: true }, ctx("2026-12-05T09:43:00Z"))];
  await envoyer(evs);
  assert.equal((await en("service", "select * from public.reclamer('{fait}', 20)")).rows.length, 0, "pas avant 20 s");
  const lot = (await en("service", "select * from public.reclamer('{fait}', 0)")).rows;
  assert.deepEqual(lot.map((e) => e.libelle), ["Pesto", "Sauce mayonnaise"]);
  assert.equal((await en("service", "select * from public.reclamer('{fait}', 0)")).rows.length, 0, "jamais deux fois");
  assert.equal((await en("service", "select public.marquer_alerte('stock:2026-12-05-1') as ok")).rows[0].ok, true);
  assert.equal((await en("service", "select public.marquer_alerte('stock:2026-12-05-1') as ok")).rows[0].ok, null);
  assert.equal((await en("service", "select public.verifier_cle_notifier('secret-de-test') as ok")).rows[0].ok, true);
  assert.equal((await en("service", "select public.verifier_cle_notifier('autre') as ok")).rows[0].ok, false);
});

test("signal de vie : heure serveur renvoyée, décalage de l'horloge enregistré", async () => {
  const r = (await en(TABLETTE, "select public.signal_de_vie(now() - interval '3 minutes', '1.0.0') as t")).rows[0].t;
  assert.ok(r instanceof Date);
  const t = (await db.query("select decalage_ms, version from public.tablette")).rows[0];
  assert.ok(t.decalage_ms >= 179000 && t.decalage_ms <= 181000);
  assert.equal(t.version, "1.0.0");
});
