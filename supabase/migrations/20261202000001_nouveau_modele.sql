-- =====================================================================
-- Nouveau modèle : prépas décidées à la main, inventaire séparé, menu du jour, mails.
-- - Les préparations ne dépendent plus du stock.
-- - L'inventaire est un comptage indépendant (n'influence pas les prépas).
-- - Les téléphones (managers) peuvent désormais écrire (prépas, inventaire, menu).
-- - Plus de notifications push : tout passe par mail, regroupé 3 min après la dernière modif.
-- Transformation NON destructive des comptes (auth.users conservés) ; données de test effacées.
-- =====================================================================

-- ---------- 1) retirer l'ancien monde ----------
drop trigger if exists evenements_appliquer on public.evenements;
drop trigger if exists evenements_notifier on public.evenements;
drop function if exists public.appliquer_evenement() cascade;
drop function if exists public.evenements_apres_lot() cascade;
drop function if exists public.appeler_notifier(text) cascade;
drop function if exists public.reclamer(text[], int, boolean) cascade;
drop function if exists public.plus_ancien_en_attente(text[]) cascade;
drop function if exists public.marquer_alerte(text) cascade;
drop table if exists public.abonnements cascade;
drop table if exists public.alertes_envoyees cascade;
drop table if exists public.lignes cascade;
drop table if exists public.extras cascade;
drop table if exists public.services cascade;

-- données de test de l'ancien journal (sinon les nouvelles contraintes refuseraient les anciennes lignes)
-- Le journal est en ajout seul : on désactive le garde-fou le temps du nettoyage, puis on le rétablit.
alter table public.evenements disable trigger evenements_ajout_seul;
delete from public.notifs_traitees;
delete from public.evenements;
alter table public.evenements enable trigger evenements_ajout_seul;

-- ---------- 2) journal des événements : nouveau format ----------
-- service_id (AAAA-MM-JJ-[12]) devient jour (AAAA-MM-JJ) ; nouveaux types ; colonne section (pour le mail)
alter table public.evenements drop constraint evenements_type_check;
alter table public.evenements drop constraint evenements_service_id_check;
alter table public.evenements rename column service_id to jour;
alter table public.evenements add constraint evenements_jour_check check (jour ~ '^\d{4}-\d{2}-\d{2}$');
alter table public.evenements add constraint evenements_type_check
  check (type in ('prepa_ajout', 'prepa_qte', 'prepa_retrait', 'prepa_fait', 'inv_valeur', 'menu_champ', 'jour_complet'));
alter table public.evenements add column section text not null default '';
create index evenements_section_idx on public.evenements (jour, section);

create or replace function public.evenements_avant() returns trigger
language plpgsql set search_path = public as $$
begin
  new.recu_at := now();
  new.section := case
    when new.type like 'prepa\_%' then 'prepas'
    when new.type like 'inv\_%' then 'inventaire'
    when new.type like 'menu\_%' then 'menu'
    else '' end;
  new.a_notifier := new.type <> 'jour_complet';
  return new;
end $$;
-- (le déclencheur before insert existe déjà et pointe sur cette fonction remplacée)

-- ---------- 3) tables d'état (écrites uniquement par le déclencheur) ----------
create table public.preparations (
  jour text not null check (jour ~ '^\d{4}-\d{2}-\d{2}$'),
  id text not null,
  pid text not null default '', texte text not null default '', unite text not null default '', qte numeric, qte_maj_at timestamptz,
  ordre bigint not null default 0,
  fait boolean not null default false, fait_at timestamptz, fait_maj_at timestamptz,
  retire boolean not null default false, retire_at timestamptz,
  primary key (jour, id)
);
create index preparations_jour_idx on public.preparations (jour);

create table public.inventaire (
  jour text not null check (jour ~ '^\d{4}-\d{2}-\d{2}$'),
  pid text not null,
  valeur numeric, at timestamptz,
  primary key (jour, pid)
);

create table public.menu (
  jour text primary key check (jour ~ '^\d{4}-\d{2}-\d{2}$'),
  entree text not null default '', plat text not null default '', dessert text not null default '', commentaire text not null default '',
  at jsonb not null default '{}'::jsonb
);

-- destinataires des mails : modifiables dans l'app (pas un secret)
create table public.destinataires (
  email text primary key check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  cree_at timestamptz not null default now()
);

-- ---------- 4) application d'un événement (même règle que shared/modele.js) ----------
create function public.appliquer_evenement() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d jsonb := new.donnees;
  j jsonb;
  champ text;
  txt text;
  val numeric;
begin
  if new.type = 'prepa_ajout' then
    insert into preparations as p (jour, id, pid, texte, unite, qte, qte_maj_at, ordre, fait, fait_at, fait_maj_at, retire)
    values (new.jour, d ->> 'iid', coalesce(d ->> 'pid', ''), coalesce(d ->> 'texte', ''), coalesce(d ->> 'unite', ''),
            (d ->> 'qte')::numeric, new.action_at, coalesce((d ->> 'ordre')::bigint, 0), false, null, new.action_at, false)
    on conflict (jour, id) do update set         -- (remplit un éventuel stub créé par un prepa_qte arrivé avant)
      pid = excluded.pid, texte = excluded.texte, unite = excluded.unite, ordre = excluded.ordre,
      qte = case when p.qte_maj_at is null or p.qte_maj_at <= excluded.qte_maj_at then excluded.qte else p.qte end,
      qte_maj_at = greatest(coalesce(p.qte_maj_at, excluded.qte_maj_at), excluded.qte_maj_at);

  elsif new.type = 'prepa_qte' then
    insert into preparations as p (jour, id, qte, qte_maj_at, fait_maj_at)
    values (new.jour, d ->> 'iid', (d ->> 'qte')::numeric, new.action_at, null)
    on conflict (jour, id) do update set
      qte = case when p.qte_maj_at is null or p.qte_maj_at <= excluded.qte_maj_at then excluded.qte else p.qte end,
      qte_maj_at = greatest(coalesce(p.qte_maj_at, excluded.qte_maj_at), excluded.qte_maj_at);

  elsif new.type = 'prepa_fait' then
    insert into preparations as p (jour, id, fait, fait_at, fait_maj_at)
    values (new.jour, d ->> 'iid', (d ->> 'fait')::boolean, case when (d ->> 'fait')::boolean then new.action_at end, new.action_at)
    on conflict (jour, id) do update set fait = excluded.fait, fait_at = excluded.fait_at, fait_maj_at = excluded.fait_maj_at
    where p.fait_maj_at is null or p.fait_maj_at <= excluded.fait_maj_at;

  elsif new.type = 'prepa_retrait' then
    insert into preparations as p (jour, id, retire, retire_at) values (new.jour, d ->> 'iid', true, new.action_at)
    on conflict (jour, id) do update set retire = true, retire_at = excluded.retire_at where not p.retire;

  elsif new.type = 'inv_valeur' then
    val := (d ->> 'valeur')::numeric;
    insert into inventaire as i (jour, pid, valeur, at) values (new.jour, d ->> 'pid', val, new.action_at)
    on conflict (jour, pid) do update set valeur = excluded.valeur, at = excluded.at
    where i.at is null or i.at <= excluded.at;

  elsif new.type = 'menu_champ' then
    champ := d ->> 'champ';
    txt := coalesce(d ->> 'texte', '');
    if champ in ('entree', 'plat', 'dessert', 'commentaire') then
      insert into menu as m (jour, entree, plat, dessert, commentaire, at)
      values (new.jour,
              case when champ = 'entree' then txt else '' end, case when champ = 'plat' then txt else '' end,
              case when champ = 'dessert' then txt else '' end, case when champ = 'commentaire' then txt else '' end,
              jsonb_build_object(champ, new.action_at))
      on conflict (jour) do update set
        entree = case when champ = 'entree' and (m.at ->> 'entree' is null or (m.at ->> 'entree')::timestamptz <= new.action_at) then txt else m.entree end,
        plat = case when champ = 'plat' and (m.at ->> 'plat' is null or (m.at ->> 'plat')::timestamptz <= new.action_at) then txt else m.plat end,
        dessert = case when champ = 'dessert' and (m.at ->> 'dessert' is null or (m.at ->> 'dessert')::timestamptz <= new.action_at) then txt else m.dessert end,
        commentaire = case when champ = 'commentaire' and (m.at ->> 'commentaire' is null or (m.at ->> 'commentaire')::timestamptz <= new.action_at) then txt else m.commentaire end,
        at = case when m.at ->> champ is null or (m.at ->> champ)::timestamptz <= new.action_at then m.at || jsonb_build_object(champ, new.action_at) else m.at end;
    end if;

  elsif new.type = 'jour_complet' then
    j := d -> 'jour';
    delete from preparations where jour = new.jour;
    delete from inventaire where jour = new.jour;
    delete from menu where jour = new.jour;
    insert into preparations (jour, id, pid, texte, unite, qte, qte_maj_at, ordre, fait, fait_at, fait_maj_at, retire, retire_at)
    select new.jour, k, coalesce(v ->> 'pid', ''), coalesce(v ->> 'texte', ''), coalesce(v ->> 'unite', ''), (v ->> 'qte')::numeric,
           (v ->> 'qte_maj_at')::timestamptz, coalesce((v ->> 'ordre')::bigint, 0), coalesce((v ->> 'fait')::boolean, false),
           (v ->> 'fait_at')::timestamptz, (v ->> 'fait_maj_at')::timestamptz, coalesce((v ->> 'retire')::boolean, false), (v ->> 'retire_at')::timestamptz
    from jsonb_each(coalesce(j -> 'preps', '{}'::jsonb)) as x (k, v);
    insert into inventaire (jour, pid, valeur, at)
    select new.jour, k, (v ->> 'valeur')::numeric, (v ->> 'at')::timestamptz
    from jsonb_each(coalesce(j -> 'inv', '{}'::jsonb)) as x (k, v);
    insert into menu (jour, entree, plat, dessert, commentaire, at)
    values (new.jour, coalesce(j -> 'menu' ->> 'entree', ''), coalesce(j -> 'menu' ->> 'plat', ''),
            coalesce(j -> 'menu' ->> 'dessert', ''), coalesce(j -> 'menu' ->> 'commentaire', ''),
            coalesce(j -> 'menu' -> 'at', '{}'::jsonb));
  end if;
  return null;
end $$;
create trigger evenements_appliquer after insert on public.evenements for each row execute function public.appliquer_evenement();

-- ---------- 5) envoi des mails (asynchrone, après validation) ----------
create function public.appeler_courriel(p_mode text) returns void
language plpgsql security definer set search_path = public as $$
declare u text := public.url_fonctions();
begin
  if u is null then return; end if;
  perform net.http_post(
    url := u || '/courriel',
    body := jsonb_build_object('mode', p_mode),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cle-notifier', public.cle_notifier()),
    timeout_milliseconds := 10000);
exception when others then
  raise warning 'appel courriel impossible : %', sqlerrm; -- ne jamais bloquer l'enregistrement d'un événement
end $$;

create function public.evenements_apres_lot() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from nouveaux where a_notifier) then perform public.appeler_courriel('evenement'); end if;
  return null;
end $$;
create trigger evenements_notifier after insert on public.evenements
  referencing new table as nouveaux for each statement execute function public.evenements_apres_lot();

-- Sections (jour + type de mail) dont la DERNIÈRE modification date d'au moins p_age_s secondes.
create function public.sections_a_envoyer(p_age_s int) returns table (jour text, section text)
language sql stable security definer set search_path = public as $$
  select e.jour, e.section
  from evenements e
  where e.a_notifier and e.recu_at > now() - interval '2 days'
    and not exists (select 1 from notifs_traitees t where t.evenement_id = e.id)
  group by e.jour, e.section
  having max(e.recu_at) <= now() - make_interval(secs => p_age_s)
$$;

-- Réserve atomiquement les événements en attente d'une section (true si quelque chose a été réservé).
create function public.reclamer_section(p_jour text, p_section text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_lot uuid := gen_random_uuid(); n int;
begin
  with c as (
    insert into notifs_traitees (evenement_id, lot)
    select e.id, v_lot from evenements e
    where e.a_notifier and e.jour = p_jour and e.section = p_section and e.recu_at > now() - interval '2 days'
      and not exists (select 1 from notifs_traitees t where t.evenement_id = e.id)
    on conflict do nothing
    returning 1)
  select count(*) into n from c;
  return n > 0;
end $$;

-- =====================================================================
-- Droits et RLS des nouvelles tables
-- =====================================================================
alter table public.preparations enable row level security;
alter table public.inventaire enable row level security;
alter table public.menu enable row level security;
alter table public.destinataires enable row level security;

grant select on public.preparations, public.inventaire, public.menu to authenticated;
grant select, insert, delete on public.destinataires to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

create policy lecture on public.preparations for select to authenticated using (public.lecteur());
create policy lecture on public.inventaire for select to authenticated using (public.lecteur());
create policy lecture on public.menu for select to authenticated using (public.lecteur());
create policy lecture on public.destinataires for select to authenticated using (public.lecteur());
create policy gestion_dest_ajout on public.destinataires for insert to authenticated with check (public.lecteur());
create policy gestion_dest_retrait on public.destinataires for delete to authenticated using (public.lecteur());

-- Les téléphones (managers) deviennent contributeurs : tablette ET téléphones peuvent ajouter des événements.
drop policy ecriture_tablette on public.evenements;
create policy ecriture on public.evenements for insert to authenticated with check (public.lecteur());

-- Les fonctions nouvellement créées reçoivent par défaut un droit d'exécution « public » : on le retire.
revoke all on function public.appliquer_evenement(), public.evenements_apres_lot(),
  public.appeler_courriel(text), public.sections_a_envoyer(int), public.reclamer_section(text, text)
  from public, anon, authenticated;
grant execute on function public.appeler_courriel(text), public.sections_a_envoyer(int), public.reclamer_section(text, text) to service_role;
