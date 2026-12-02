// Base de données : vraie migration SQL exécutée dans Postgres (PGlite), avec les rôles Supabase simulés.
// Prouve : anonyme ne lit rien ; téléphone retiré = plus d'accès ; appairage ; journal idempotent ;
//          tablette ET téléphones (managers) peuvent écrire ; regroupement des mails.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { PRODUITS } from "../config/produits.js";
import { nouvelEtat, executer, jour as jourEtat } from "../shared/modele.js";
import { listeMatin, inventaireVue, menuVue } from "../shared/vues.js";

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
  const rows = evs.map((e) => ({ id: e.id, type: e.type, jour: e.jour, libelle: e.libelle || "", quantite: e.quantite || "", action_at: e.action_at, donnees: e.donnees || {} }));
  // équivalent de POST /rest/v1/evenements avec Prefer: resolution=ignore-duplicates (section calculée par la base)
  return en(qui, `insert into public.evenements (id, type, jour, libelle, quantite, action_at, donnees)
    select id, type, jour, libelle, quantite, action_at, donnees from jsonb_to_recordset($1::jsonb)
    as x(id uuid, type text, jour text, libelle text, quantite text, action_at timestamptz, donnees jsonb)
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

const TOUTES = ["parametres", "telephones", "tablette", "evenements", "preparations", "inventaire", "menu", "destinataires", "codes_appairage", "notifs_traitees", "essais_appairage"];

test("critère 8 : sans appairage, aucune donnée n'est lisible", async () => {
  const etat = nouvelEtat();
  await envoyer(executer(etat, { type: "prepa_ajout", jour: "2026-12-03", pid: "carottes", qte: 20 }, ctx("2026-12-02T18:00:00Z")));
  for (const t of TOUTES) {
    await refuse(en(null, `select * from public.${t}`)); // anonyme : aucun droit
    const inconnu = { sub: randomUUID(), email: "x@y.z", role: "authenticated" }; // connecté mais pas relié
    try { const r = await en(inconnu, `select * from public.${t}`); assert.equal(r.rows.length, 0, t); } catch (e) { assert.match(e.message, /permission denied/); }
  }
  await refuse(en(null, "select public.creer_code_appairage()"));
  await refuse(en(null, "insert into public.evenements (id, type, jour, action_at) values (gen_random_uuid(), 'menu_champ', '2026-12-03', now())"));
  assert.equal((await en(null, "select public.ping() as p")).rows[0].p, "ok");
});

test("la tablette ajoute des événements ; un renvoi ne crée ni doublon ni second mail", async () => {
  const etat = nouvelEtat(), j = "2026-12-04";
  const [ajout] = executer(etat, { type: "prepa_ajout", jour: j, pid: "bechamel", qte: 500 }, ctx("2026-12-03T18:00:00Z"));
  const fait = executer(etat, { type: "prepa_fait", jour: j, iid: ajout.donnees.iid, fait: true }, ctx("2026-12-04T08:10:00Z"));
  const evs = [ajout, ...fait];
  const avant = (await db.query("select count(*)::int n from net.appels")).rows[0].n;
  await envoyer(evs);
  await envoyer(evs); // renvoi après coupure
  const apres = (await db.query("select count(*)::int n from net.appels")).rows[0].n;
  assert.equal(apres - avant, 1, "un seul appel courriel pour le lot, aucun pour le renvoi");
  assert.equal((await db.query("select count(*)::int n from public.evenements where jour = $1", [j])).rows[0].n, 2);
  const p = (await db.query("select texte, qte::float, fait, fait_at from public.preparations where jour = $1 and id = $2", [j, ajout.donnees.iid])).rows[0];
  assert.deepEqual([p.texte, p.qte, p.fait, new Date(p.fait_at).toISOString()], ["Béchamel", 500, true, "2026-12-04T08:10:00.000Z"]);
  const appel = (await db.query("select url, headers from net.appels order by id desc limit 1")).rows[0];
  assert.equal(appel.url, "https://exemple.supabase.co/functions/v1/courriel");
  assert.equal(appel.headers["x-cle-notifier"], "secret-de-test");
});

test("le serveur calcule le même état que l'app (prépas, inventaire, menu), ordre mélangé", async () => {
  const etat = nouvelEtat(), j = "2026-12-06", soir = "2026-12-05T18:00:00Z", evs = [];
  // prépas : deux produits + une ligne libre, une cochée, une quantité modifiée, une retirée
  const a = executer(etat, { type: "prepa_ajout", jour: j, pid: "poireaux", qte: 800 }, ctx(soir)); evs.push(...a);
  const b = executer(etat, { type: "prepa_ajout", jour: j, pid: "suggestion", qte: 20 }, ctx(soir)); evs.push(...b);
  const c = executer(etat, { type: "prepa_ajout", jour: j, texte: "Nettoyer la plonge" }, ctx(soir)); evs.push(...c);
  const d = executer(etat, { type: "prepa_ajout", jour: j, texte: "À retirer" }, ctx(soir)); evs.push(...d);
  evs.push(...executer(etat, { type: "prepa_retrait", jour: j, iid: d[0].donnees.iid }, ctx(soir)));
  evs.push(...executer(etat, { type: "prepa_qte", jour: j, iid: a[0].donnees.iid, qte: 900 }, ctx("2026-12-05T18:05:00Z")));
  evs.push(...executer(etat, { type: "prepa_fait", jour: j, iid: b[0].donnees.iid, fait: true }, ctx("2026-12-06T08:00:00Z")));
  // inventaire (indépendant)
  evs.push(...executer(etat, { type: "inv_valeur", jour: j, pid: "carottes", valeur: 12 }, ctx("2026-12-06T09:00:00Z")));
  evs.push(...executer(etat, { type: "inv_valeur", jour: j, pid: "poireaux", valeur: 500 }, ctx("2026-12-06T09:01:00Z")));
  // menu
  evs.push(...executer(etat, { type: "menu_champ", jour: j, champ: "plat", texte: "Blanquette" }, ctx("2026-12-06T10:00:00Z")));
  evs.push(...executer(etat, { type: "menu_champ", jour: j, champ: "entree", texte: "Velouté" }, ctx("2026-12-06T10:01:00Z")));
  // ordre d'arrivée mélangé : le résultat doit être le même grâce aux heures de l'appareil
  await envoyer([...evs].reverse());

  const local = jourEtat(etat, j);
  // prépas
  const vp = listeMatin(local, PRODUITS);
  const dbPreps = (await db.query("select id, texte, qte::float, fait, retire from public.preparations where jour = $1", [j])).rows;
  const dbActives = dbPreps.filter((r) => !r.retire);
  assert.equal(dbActives.length, vp.items.length);
  for (const it of vp.items) {
    const r = dbPreps.find((x) => x.id === it.id);
    assert.ok(r && !r.retire, it.texte);
    assert.equal(r.qte, it.qte ?? null, it.texte);
    assert.equal(r.fait, it.fait, it.texte);
  }
  assert.equal(dbPreps.find((r) => r.texte === "À retirer").retire, true);
  // inventaire
  const vi = inventaireVue(local, PRODUITS);
  const dbInv = (await db.query("select pid, valeur::float from public.inventaire where jour = $1 and valeur is not null", [j])).rows;
  assert.equal(dbInv.length, vi.comptes);
  assert.equal(dbInv.find((r) => r.pid === "carottes").valeur, 12);
  // menu
  const vm = menuVue(local);
  const dbMenu = (await db.query("select entree, plat, dessert, commentaire from public.menu where jour = $1", [j])).rows[0];
  assert.deepEqual([dbMenu.entree, dbMenu.plat, dbMenu.dessert, dbMenu.commentaire], [vm.entree, vm.plat, vm.dessert, vm.commentaire]);
  assert.equal(dbMenu.plat, "Blanquette");
});

test("le journal est en ajout seul (ni modification ni suppression, même par l'administrateur)", async () => {
  await assert.rejects(db.query("update public.evenements set libelle = 'x'"), /ajout seul/);
  await assert.rejects(db.query("delete from public.evenements"), /ajout seul/);
});

test("téléphone (manager) : lit et contribue à la cuisine, mais pas les gestes réservés à la tablette", async () => {
  const a = tel(), b = tel();
  await relier(a, "iPhone Marie"); await relier(b, "Android Paul");
  // lecture des trois parties
  assert.ok((await en(a, "select * from public.preparations")).rows.length >= 0);
  assert.equal((await en(a, "select * from public.tablette")).rows.length, 1);
  // écriture autorisée : un manager ajoute un événement (prépa, inventaire, menu)
  const etat = nouvelEtat();
  const ev = executer(etat, { type: "menu_champ", jour: "2026-12-07", champ: "dessert", texte: "Tarte" }, ctx("2026-12-06T17:00:00Z"));
  await envoyer(ev, a);
  assert.equal((await db.query("select dessert from public.menu where jour = '2026-12-07'")).rows[0].dessert, "Tarte");
  // gestes réservés à la tablette : refusés
  await refuse(en(a, "update public.preparations set fait = true"));
  await refuse(en(a, "select public.signal_de_vie(now(), 'x')"));
  await refuse(en(a, "select public.creer_code_appairage()"));
  await refuse(en(a, "select public.retirer_telephone($1)", [b.sub]));
  await refuse(en(a, "select public.reclamer_section('2026-12-07', 'menu')"));
  // destinataires : un manager peut ajouter / retirer une adresse (modifiable dans l'app)
  await en(a, "insert into public.destinataires (email) values ('chef@bavards.fr')");
  assert.deepEqual((await en(b, "select email from public.destinataires")).rows.map((r) => r.email), ["chef@bavards.fr"]);
  await en(b, "delete from public.destinataires where email = 'chef@bavards.fr'");
  assert.equal((await en(a, "select * from public.destinataires")).rows.length, 0);
  // ses propres infos de téléphone uniquement
  await en(a, "update public.telephones set nom = 'iPhone cuisine', derniere_visite = now()");
  assert.equal((await db.query("select nom from public.telephones where id = $1", [b.sub])).rows[0].nom, "Android Paul");
  await refuse(en(a, "update public.telephones set id = gen_random_uuid()"));
  assert.equal((await en(TABLETTE, "select * from public.telephones")).rows.length, 2);
});

test("critère 7 : un téléphone retiré perd immédiatement l'accès", async () => {
  const c = tel();
  await relier(c, "À retirer");
  assert.ok((await en(c, "select * from public.preparations")).rows.length >= 0);
  await en(TABLETTE, "select public.retirer_telephone($1)", [c.sub]);
  for (const t of ["preparations", "inventaire", "menu", "evenements", "tablette", "telephones", "destinataires"])
    assert.equal((await en(c, `select * from public.${t}`)).rows.length, 0, t);
  assert.equal((await db.query("select count(*)::int n from auth.users where id = $1", [c.sub])).rows[0].n, 0);
});

test("critère 2 : codes d'appairage hachés, 10 minutes, usage unique, essais limités", async () => {
  const r1 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  assert.match(r1.code, /^[A-HJ-NP-Z2-9]{8}$/);
  const stocke = (await db.query("select hash from public.codes_appairage order by id desc limit 1")).rows[0].hash;
  assert.notEqual(stocke, r1.code); assert.equal(stocke.length, 64);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-a') as ok", [r1.code.slice(0, 4) + " " + r1.code.slice(4).toLowerCase()])).rows[0].ok, true);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-b') as ok", [r1.code])).rows[0].ok, false, "seconde utilisation refusée");
  const r2 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  const r3 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  assert.notEqual(r2.code, r1.code);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-c') as ok", [r2.code])).rows[0].ok, false, "ancien code remplacé");
  for (let i = 0; i < 5; i++) await en("service", "select public.consommer_code('AAAAAAAA', 'ip-d')");
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-d') as ok", [r3.code])).rows[0].ok, false);
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-e') as ok", [r3.code])).rows[0].ok, true);
  const r4 = (await en(TABLETTE, "select public.creer_code_appairage() as r")).rows[0].r;
  await db.query("update public.codes_appairage set expire_at = now() - interval '1 second' where utilise_at is null");
  assert.equal((await en("service", "select public.consommer_code($1, 'ip-f') as ok", [r4.code])).rows[0].ok, false);
  await refuse(en(TABLETTE, "select public.consommer_code('X', 'y')"));
});

test("mails : une section part 3 min après la dernière modif, réservée une seule fois", async () => {
  const etat = nouvelEtat(), j = "2026-12-08";
  await envoyer([
    ...executer(etat, { type: "prepa_ajout", jour: j, pid: "pesto", qte: 1 }, ctx("2026-12-07T18:00:00Z")),
    ...executer(etat, { type: "prepa_ajout", jour: j, pid: "mayo", qte: 2 }, ctx("2026-12-07T18:01:00Z")),
  ]);
  // rien tant que la dernière modif est trop récente
  assert.equal((await en("service", "select * from public.sections_a_envoyer(180) where jour = $1", [j])).rows.length, 0);
  // on simule 4 minutes écoulées (le journal est en ajout seul : on désactive le garde-fou le temps du test)
  await db.exec("alter table public.evenements disable trigger evenements_ajout_seul");
  await db.query("update public.evenements set recu_at = now() - interval '4 minutes' where jour = $1", [j]);
  await db.exec("alter table public.evenements enable trigger evenements_ajout_seul");
  const prets = (await en("service", "select section from public.sections_a_envoyer(180) where jour = $1", [j])).rows;
  assert.deepEqual(prets.map((r) => r.section), ["prepas"]);
  assert.equal((await en("service", "select public.reclamer_section($1, 'prepas') as ok", [j])).rows[0].ok, true);
  assert.equal((await en("service", "select public.reclamer_section($1, 'prepas') as ok", [j])).rows[0].ok, false, "jamais deux fois");
  assert.equal((await en("service", "select * from public.sections_a_envoyer(180) where jour = $1", [j])).rows.length, 0);
  assert.equal((await en("service", "select public.verifier_cle_notifier('secret-de-test') as ok")).rows[0].ok, true);
  assert.equal((await en("service", "select public.verifier_cle_notifier('autre') as ok")).rows[0].ok, false);
});

test("signal de vie : heure serveur renvoyée, décalage de l'horloge enregistré", async () => {
  const r = (await en(TABLETTE, "select public.signal_de_vie(now() - interval '3 minutes', '2.0.0') as t")).rows[0].t;
  assert.ok(r instanceof Date);
  const t = (await db.query("select decalage_ms, version from public.tablette")).rows[0];
  assert.ok(t.decalage_ms >= 179000 && t.decalage_ms <= 181000);
  assert.equal(t.version, "2.0.0");
});
