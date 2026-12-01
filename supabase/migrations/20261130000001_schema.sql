-- =====================================================================
-- Prépa 5 Avenues — schéma, sécurité (RLS) et application des événements.
-- Rôles : « tablette » (utilisateur dont l'adresse est dans parametres.email_tablette)
--         « téléphone » (utilisateur présent dans la table telephones, créé par la fonction appairer).
-- Aucun accès anonyme. Inscriptions publiques désactivées dans le tableau de bord.
-- =====================================================================

create table public.parametres (cle text primary key, valeur text not null);
insert into public.parametres values ('email_tablette', 'tablette@bavards.invalid');

-- ---------- rôles ----------
create function public.est_tablette() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'authenticated'
     and lower(coalesce(auth.jwt() ->> 'email', '')) = lower((select valeur from public.parametres where cle = 'email_tablette'))
$$;

create table public.telephones (
  id uuid primary key references auth.users (id) on delete cascade,
  nom text not null check (char_length(nom) between 1 and 40),
  cree_at timestamptz not null default now(),
  derniere_visite timestamptz,
  mode text not null default 'tout' check (mode in ('tout', 'alertes'))
);

create function public.est_telephone() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.telephones where id = auth.uid())
$$;

create function public.lecteur() returns boolean
language sql stable security definer set search_path = public as $$
  select public.est_tablette() or public.est_telephone()
$$;

-- ---------- données de cuisine (écrites uniquement par le déclencheur) ----------
create table public.services (
  id text primary key check (id ~ '^\d{4}-\d{2}-\d{2}-[12]$'),
  date date not null,
  service text not null check (service in ('midi', 'soir')),
  entree text not null default '', suggestion text not null default '', platjour text not null default '', salade text not null default '',
  nb_produits int not null default 0, nb_comptes int not null default 0, nb_a_faire int not null default 0, nb_faits int not null default 0,
  veille_total int not null default 0, veille_faits int not null default 0, temps_restant int not null default 0,
  manquants text[] not null default '{}', tout_pret boolean not null default false,
  maj_at timestamptz
);

create table public.lignes (
  service_id text not null references public.services (id) on delete cascade,
  pid text not null,
  nom text not null default '', unite text not null default '', rayon text not null default '',
  ordre int not null default 0, rang numeric not null default 99, duree int not null default 0, bloc text not null default '', par numeric not null default 0,
  mini numeric, maxi numeric,
  stock numeric, stock_at timestamptz,
  fait boolean not null default false, fait_at timestamptz, fait_maj_at timestamptz,
  primary key (service_id, pid)
);

create table public.extras (
  service_id text not null references public.services (id) on delete cascade,
  id text not null,
  pid text not null default '', texte text not null default '', unite text not null default '', qte numeric,
  ordre bigint not null default 0, note_at timestamptz,
  fait boolean not null default false, fait_at timestamptz, fait_maj_at timestamptz,
  retire boolean not null default false, retire_at timestamptz,
  primary key (service_id, id)
);

create table public.tablette (
  id int primary key default 1 check (id = 1),
  dernier_signal timestamptz, heure_tablette timestamptz, decalage_ms int, version text
);
insert into public.tablette (id) values (1);

-- ---------- journal des événements (ajout seul) ----------
create table public.evenements (
  id uuid primary key,                       -- créé par la tablette : un renvoi ne crée pas de doublon
  type text not null check (type in ('stock', 'fait', 'note', 'demain_ajout', 'demain_retrait', 'veille_fait', 'stock_complet', 'tout_pret', 'etat_complet')),
  service_id text not null check (service_id ~ '^\d{4}-\d{2}-\d{2}-[12]$'),
  libelle text not null default '' check (char_length(libelle) <= 300),
  quantite text not null default '' check (char_length(quantite) <= 100),
  action_at timestamptz not null,            -- heure de l'action sur la tablette
  recu_at timestamptz not null default now(),-- heure de réception (imposée par le serveur)
  donnees jsonb not null default '{}'::jsonb check (octet_length(donnees::text) < 500000),
  a_notifier boolean not null default false
);
create index evenements_action_idx on public.evenements (action_at desc);
create index evenements_service_idx on public.evenements (service_id);
create index evenements_a_notifier_idx on public.evenements (recu_at) where a_notifier;

-- état des notifications (séparé, pour garder le journal en ajout seul)
create table public.notifs_traitees (evenement_id uuid primary key references public.evenements (id), lot uuid not null, at timestamptz not null default now());

create function public.evenements_avant() returns trigger
language plpgsql set search_path = public as $$
begin
  new.recu_at := now();
  new.a_notifier := new.type in ('fait', 'veille_fait', 'stock_complet', 'demain_ajout', 'demain_retrait', 'tout_pret');
  return new;
end $$;
create trigger evenements_avant before insert on public.evenements for each row execute function public.evenements_avant();

create function public.interdit_modification() returns trigger
language plpgsql as $$ begin raise exception 'Le journal des événements est en ajout seul.'; end $$;
create trigger evenements_ajout_seul before update or delete on public.evenements for each row execute function public.interdit_modification();

-- ---------- application d'un événement à l'état (même règle que shared/etat.js) ----------
create function public.appliquer_evenement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d jsonb := new.donnees;
  f jsonb := new.donnees -> 'fiche';
  e jsonb := new.donnees -> 'etat';
  s jsonb;
  nouveau boolean;
begin
  insert into services (id, date, service)
  values (new.service_id, left(new.service_id, 10)::date, case when right(new.service_id, 1) = '1' then 'midi' else 'soir' end)
  on conflict (id) do nothing;

  if new.type = 'stock' then
    insert into lignes as l (service_id, pid, nom, unite, rayon, ordre, rang, duree, bloc, par, mini, maxi, stock, stock_at, fait, fait_at, fait_maj_at)
    values (new.service_id, d ->> 'pid', coalesce(f ->> 'nom', d ->> 'pid'), coalesce(f ->> 'unite', ''), coalesce(f ->> 'rayon', ''),
            coalesce((f ->> 'ordre')::int, 0), coalesce((f ->> 'rang')::numeric, 99), coalesce((f ->> 'duree')::int, 0), coalesce(f ->> 'bloc', ''),
            coalesce((f ->> 'par')::numeric, 0), (f ->> 'mini')::numeric, (f ->> 'maxi')::numeric,
            (d ->> 'stock')::numeric, new.action_at, false, null, new.action_at)
    on conflict (service_id, pid) do update set
      nom = excluded.nom, unite = excluded.unite, rayon = excluded.rayon, ordre = excluded.ordre, rang = excluded.rang,
      duree = excluded.duree, bloc = excluded.bloc, par = excluded.par, mini = excluded.mini, maxi = excluded.maxi,
      stock = excluded.stock, stock_at = excluded.stock_at,
      -- modifier un stock décoche le « fait »
      fait = case when l.fait_maj_at is null or l.fait_maj_at <= excluded.stock_at then false else l.fait end,
      fait_at = case when l.fait_maj_at is null or l.fait_maj_at <= excluded.stock_at then null else l.fait_at end,
      fait_maj_at = case when l.fait_maj_at is null or l.fait_maj_at <= excluded.stock_at then excluded.stock_at else l.fait_maj_at end
    where l.stock_at is null or l.stock_at <= excluded.stock_at;

  elsif new.type = 'fait' then
    -- (ligne créée si l'événement arrive avant le stock : l'ordre d'arrivée ne change pas le résultat)
    insert into lignes as l (service_id, pid, nom, fait, fait_at, fait_maj_at)
    values (new.service_id, d ->> 'pid', coalesce(nullif(new.libelle, ''), d ->> 'pid'), (d ->> 'fait')::boolean,
            case when (d ->> 'fait')::boolean then new.action_at end, new.action_at)
    on conflict (service_id, pid) do update set fait = excluded.fait, fait_at = excluded.fait_at, fait_maj_at = excluded.fait_maj_at
    where l.fait_maj_at is null or l.fait_maj_at <= excluded.fait_maj_at;

  elsif new.type = 'note' then
    update services set
      entree = case when d ->> 'champ' = 'entree' then coalesce(d ->> 'texte', '') else entree end,
      suggestion = case when d ->> 'champ' = 'suggestion' then coalesce(d ->> 'texte', '') else suggestion end,
      platjour = case when d ->> 'champ' = 'platjour' then coalesce(d ->> 'texte', '') else platjour end,
      salade = case when d ->> 'champ' = 'salade' then coalesce(d ->> 'texte', '') else salade end
    where id = new.service_id;

  elsif new.type = 'demain_ajout' then
    insert into extras as x (service_id, id, pid, texte, unite, qte, ordre, note_at)
    values (new.service_id, d ->> 'xid', coalesce(d ->> 'pid', ''), coalesce(d ->> 'texte', ''), coalesce(d ->> 'unite', ''),
            (d ->> 'qte')::numeric, coalesce((d ->> 'ordre')::bigint, 0), new.action_at)
    on conflict (service_id, id) do update set pid = excluded.pid, texte = excluded.texte, unite = excluded.unite,
      qte = excluded.qte, ordre = excluded.ordre, note_at = excluded.note_at
    where x.note_at is null;

  elsif new.type = 'demain_retrait' then
    insert into extras as x (service_id, id, retire, retire_at) values (new.service_id, d ->> 'xid', true, new.action_at)
    on conflict (service_id, id) do update set retire = true, retire_at = excluded.retire_at where not x.retire;

  elsif new.type = 'veille_fait' then
    insert into extras as x (service_id, id, fait, fait_at, fait_maj_at)
    values (new.service_id, d ->> 'xid', (d ->> 'fait')::boolean, case when (d ->> 'fait')::boolean then new.action_at end, new.action_at)
    on conflict (service_id, id) do update set fait = excluded.fait, fait_at = excluded.fait_at, fait_maj_at = excluded.fait_maj_at
    where x.fait_maj_at is null or x.fait_maj_at <= excluded.fait_maj_at;

  elsif new.type = 'etat_complet' then
    s := d -> 'service';
    delete from lignes where service_id = new.service_id;
    delete from extras where service_id = new.service_id;
    update services set entree = coalesce(s -> 'notes' ->> 'entree', ''), suggestion = coalesce(s -> 'notes' ->> 'suggestion', ''),
      platjour = coalesce(s -> 'notes' ->> 'platjour', ''), salade = coalesce(s -> 'notes' ->> 'salade', '')
    where id = new.service_id;
    insert into lignes (service_id, pid, nom, unite, rayon, ordre, rang, duree, bloc, par, mini, maxi, stock, stock_at, fait, fait_at, fait_maj_at)
    select new.service_id, k, coalesce(v ->> 'nom', k), coalesce(v ->> 'unite', ''), coalesce(v ->> 'rayon', ''), coalesce((v ->> 'ordre')::int, 0),
           coalesce((v ->> 'rang')::numeric, 99), coalesce((v ->> 'duree')::int, 0), coalesce(v ->> 'bloc', ''), coalesce((v ->> 'par')::numeric, 0),
           (v ->> 'mini')::numeric, (v ->> 'maxi')::numeric, (v ->> 'stock')::numeric, (v ->> 'stock_at')::timestamptz,
           coalesce((v ->> 'fait')::boolean, false), (v ->> 'fait_at')::timestamptz, (v ->> 'fait_maj_at')::timestamptz
    from jsonb_each(coalesce(s -> 'lignes', '{}'::jsonb)) as x (k, v);
    insert into extras (service_id, id, pid, texte, unite, qte, ordre, note_at, fait, fait_at, fait_maj_at, retire, retire_at)
    select new.service_id, k, coalesce(v ->> 'pid', ''), coalesce(v ->> 'texte', ''), coalesce(v ->> 'unite', ''), (v ->> 'qte')::numeric,
           coalesce((v ->> 'ordre')::bigint, 0), (v ->> 'note_at')::timestamptz, coalesce((v ->> 'fait')::boolean, false),
           (v ->> 'fait_at')::timestamptz, (v ->> 'fait_maj_at')::timestamptz, coalesce((v ->> 'retire')::boolean, false), (v ->> 'retire_at')::timestamptz
    from jsonb_each(coalesce(s -> 'extras', '{}'::jsonb)) as x (k, v);
  end if;

  -- résumé calculé par la tablette au moment de l'action (le plus récent l'emporte)
  if e is not null and jsonb_typeof(e) = 'object' then
    update services set
      nb_produits = coalesce((e ->> 'nb_produits')::int, 0), nb_comptes = coalesce((e ->> 'nb_comptes')::int, 0),
      nb_a_faire = coalesce((e ->> 'nb_a_faire')::int, 0), nb_faits = coalesce((e ->> 'nb_faits')::int, 0),
      veille_total = coalesce((e ->> 'veille_total')::int, 0), veille_faits = coalesce((e ->> 'veille_faits')::int, 0),
      temps_restant = coalesce((e ->> 'temps_restant')::int, 0),
      manquants = coalesce(array(select jsonb_array_elements_text(case when jsonb_typeof(e -> 'manquants') = 'array' then e -> 'manquants' else '[]'::jsonb end)), '{}'),
      tout_pret = coalesce((e ->> 'tout_pret')::boolean, false),
      maj_at = new.action_at
    where id = new.service_id and (maj_at is null or maj_at <= new.action_at);
  end if;
  return null;
end $$;
create trigger evenements_appliquer after insert on public.evenements for each row execute function public.appliquer_evenement();

-- ---------- appel de la fonction « notifier » (asynchrone, après validation) ----------
create function public.url_fonctions() returns text
language sql stable security definer set search_path = public as $$ select valeur from public.parametres where cle = 'url_fonctions' $$;

create function public.cle_notifier() returns text
language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'cle_notifier' limit 1
$$;

create function public.appeler_notifier(p_mode text) returns void
language plpgsql security definer set search_path = public as $$
declare u text := public.url_fonctions();
begin
  if u is null then return; end if;
  perform net.http_post(
    url := u || '/notifier',
    body := jsonb_build_object('mode', p_mode),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cle-notifier', public.cle_notifier()),
    timeout_milliseconds := 10000);
exception when others then
  raise warning 'appel notifier impossible : %', sqlerrm; -- ne jamais bloquer l'enregistrement d'un événement
end $$;

create function public.evenements_apres_lot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from nouveaux where a_notifier) then perform public.appeler_notifier('evenement'); end if;
  return null;
end $$;
create trigger evenements_notifier after insert on public.evenements
  referencing new table as nouveaux for each statement execute function public.evenements_apres_lot();

-- ---------- fonctions appelées par la tablette ----------
create function public.signal_de_vie(heure_tablette timestamptz, version text default '') returns timestamptz
language plpgsql security definer set search_path = public as $$
begin
  if not public.est_tablette() then raise exception 'interdit' using errcode = '42501'; end if;
  update tablette set dernier_signal = now(), heure_tablette = signal_de_vie.heure_tablette,
    decalage_ms = round(extract(epoch from (now() - signal_de_vie.heure_tablette)) * 1000)::int, version = left(signal_de_vie.version, 40)
  where id = 1;
  return now();
end $$;

create function public.retirer_telephone(p_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.est_tablette() then raise exception 'interdit' using errcode = '42501'; end if;
  delete from public.telephones where id = p_id;   -- abonnements supprimés en cascade : plus d'alerte
  delete from auth.users where id = p_id;          -- identité et sessions supprimées
end $$;

-- ---------- appairage ----------
create table public.codes_appairage (
  id bigint generated always as identity primary key,
  hash text not null unique,                 -- SHA-256 du code, jamais le code en clair
  expire_at timestamptz not null,
  utilise_at timestamptz,
  echecs int not null default 0,
  cree_at timestamptz not null default now()
);
create table public.essais_appairage (id bigint generated always as identity primary key, at timestamptz not null default now(), origine text not null, reussi boolean not null);
create index essais_appairage_at_idx on public.essais_appairage (at);

create function public.hacher_code(p_code text) returns text
language sql immutable set search_path = public as $$
  select encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex')
$$;

-- 8 caractères parmi 32 (sans 0, O, 1, I) : 32^8 ≈ 10^12 combinaisons, 10 minutes, usage unique
create function public.creer_code_appairage() returns json
language plpgsql security definer set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := uuid_send(gen_random_uuid());
  idx int[] := array[0, 1, 2, 3, 4, 5, 10, 11]; -- octets entièrement aléatoires d'un UUID v4
  code text := '';
  i int;
  fin timestamptz := now() + interval '10 minutes';
begin
  if not public.est_tablette() then raise exception 'interdit' using errcode = '42501'; end if;
  foreach i in array idx loop code := code || substr(alphabet, (get_byte(b, i) % 32) + 1, 1); end loop;
  update codes_appairage set expire_at = now() where utilise_at is null and expire_at > now(); -- un seul code actif
  insert into codes_appairage (hash, expire_at) values (public.hacher_code(code), fin);
  return json_build_object('code', code, 'expire_at', fin);
end $$;

-- appelée uniquement par la fonction serveur « appairer » (clé de service)
create function public.consommer_code(p_code text, p_origine text) returns boolean
language plpgsql security definer set search_path = public as $$
declare ok boolean;
begin
  if (select count(*) from essais_appairage where origine = p_origine and not reussi and at > now() - interval '10 minutes') >= 5
     or (select count(*) from essais_appairage where not reussi and at > now() - interval '10 minutes') >= 20 then
    insert into essais_appairage (origine, reussi) values (p_origine, false);
    return false;
  end if;
  update codes_appairage set utilise_at = now()
  where hash = public.hacher_code(p_code) and utilise_at is null and expire_at > now() and echecs < 10
  returning true into ok;
  if ok then
    insert into essais_appairage (origine, reussi) values (p_origine, true);
    return true;
  end if;
  update codes_appairage set echecs = echecs + 1 where utilise_at is null and expire_at > now();
  insert into essais_appairage (origine, reussi) values (p_origine, false);
  delete from essais_appairage where at < now() - interval '2 days';
  return false;
end $$;

-- ---------- abonnements push ----------
create table public.abonnements (
  id bigint generated always as identity primary key,
  telephone_id uuid not null default auth.uid() references public.telephones (id) on delete cascade,
  endpoint text not null unique check (endpoint like 'https://%' and char_length(endpoint) < 1000),
  p256dh text not null check (char_length(p256dh) < 200),
  auth text not null check (char_length(auth) < 100),
  cree_at timestamptz not null default now()
);

-- ---------- notifications : lots, anti-doublon des alertes ----------
create table public.alertes_envoyees (cle text primary key, at timestamptz not null default now());

-- Réserve atomiquement les événements à notifier (un événement n'est notifié qu'une fois)
create function public.reclamer(p_types text[], p_age_s int, p_force boolean default false) returns setof public.evenements
language plpgsql security definer set search_path = public as $$
declare v_lot uuid := gen_random_uuid();
begin
  if not p_force and not exists (
    select 1 from evenements e
    where e.a_notifier and e.type = any (p_types) and e.recu_at > now() - interval '2 days'
      and e.recu_at <= now() - make_interval(secs => p_age_s)
      and not exists (select 1 from notifs_traitees t where t.evenement_id = e.id)) then
    return;
  end if;
  return query
  with c as (
    insert into notifs_traitees (evenement_id, lot)
    select e.id, v_lot from evenements e
    where e.a_notifier and e.type = any (p_types) and e.recu_at > now() - interval '2 days'
      and not exists (select 1 from notifs_traitees t where t.evenement_id = e.id)
    on conflict do nothing
    returning evenement_id)
  select e.* from evenements e join c on c.evenement_id = e.id order by e.action_at, e.recu_at;
end $$;

-- Première alerte d'une clé donnée → true ; ensuite false (une seule fois par service)
create function public.marquer_alerte(p_cle text) returns boolean
language sql security definer set search_path = public as $$
  insert into alertes_envoyees (cle) values (p_cle) on conflict do nothing returning true
$$;

create function public.verifier_cle_notifier(p_cle text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_cle is not null and p_cle <> '' and p_cle = public.cle_notifier()
$$;

-- pour le ping quotidien (empêche la mise en pause du projet gratuit) : ne lit aucune donnée
create function public.ping() returns text language sql stable as $$ select 'ok' $$;

-- =====================================================================
-- Droits : rien pour anon ; RLS sur toutes les tables
-- =====================================================================
alter table public.parametres enable row level security;
alter table public.telephones enable row level security;
alter table public.services enable row level security;
alter table public.lignes enable row level security;
alter table public.extras enable row level security;
alter table public.tablette enable row level security;
alter table public.evenements enable row level security;
alter table public.notifs_traitees enable row level security;
alter table public.codes_appairage enable row level security;
alter table public.essais_appairage enable row level security;
alter table public.abonnements enable row level security;
alter table public.alertes_envoyees enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

grant select on public.services, public.lignes, public.extras, public.tablette, public.evenements to authenticated;
grant insert on public.evenements to authenticated;
grant select on public.telephones to authenticated;
grant update (nom, mode, derniere_visite) on public.telephones to authenticated;
grant select, insert, delete on public.abonnements to authenticated;
-- Les fonctions serveur (clé service_role, jamais distribuée) : droits explicites, que l'option
-- « Grant API access to new tables automatically » du projet soit cochée ou non.
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

create policy lecture on public.services for select to authenticated using (public.lecteur());
create policy lecture on public.lignes for select to authenticated using (public.lecteur());
create policy lecture on public.extras for select to authenticated using (public.lecteur());
create policy lecture on public.tablette for select to authenticated using (public.lecteur());
create policy lecture on public.evenements for select to authenticated using (public.lecteur());
create policy ecriture_tablette on public.evenements for insert to authenticated with check (public.est_tablette());

create policy lecture on public.telephones for select to authenticated using (public.est_tablette() or id = auth.uid());
create policy soi_meme on public.telephones for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy les_miens on public.abonnements for select to authenticated using (telephone_id = auth.uid() and public.est_telephone());
create policy ajout_mien on public.abonnements for insert to authenticated with check (telephone_id = auth.uid() and public.est_telephone());
create policy retrait_mien on public.abonnements for delete to authenticated using (telephone_id = auth.uid() and public.est_telephone());

grant execute on function public.est_tablette(), public.est_telephone(), public.lecteur() to authenticated;
grant execute on function public.signal_de_vie(timestamptz, text), public.retirer_telephone(uuid), public.creer_code_appairage() to authenticated;
grant execute on function public.ping() to anon, authenticated;
grant execute on function public.consommer_code(text, text), public.reclamer(text[], int, boolean), public.marquer_alerte(text),
  public.verifier_cle_notifier(text) to service_role;

-- plus ancien événement en attente de notification (pour attendre la fin du délai de regroupement)
create function public.plus_ancien_en_attente(p_types text[]) returns timestamptz
language sql stable security definer set search_path = public as $$
  select min(e.recu_at) from evenements e
  where e.a_notifier and e.type = any (p_types) and e.recu_at > now() - interval '2 days'
    and not exists (select 1 from notifs_traitees t where t.evenement_id = e.id)
$$;
grant execute on function public.plus_ancien_en_attente(text[]) to service_role;
