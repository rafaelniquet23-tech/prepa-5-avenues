-- =====================================================================
-- Éléments propres à Supabase (non simulés dans les tests locaux) :
-- extensions, secret d'appel de « notifier », tâche chaque minute, temps réel.
-- =====================================================================
create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Secret aléatoire (244 bits) généré dans le coffre de la base : jamais dans le dépôt ni sur la tablette.
select vault.create_secret(
  encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex'),
  'cle_notifier', 'Authentifie les appels de la base vers la fonction notifier')
where not exists (select 1 from vault.secrets where name = 'cle_notifier');

-- Chaque minute : alertes à heure fixe (calculées en heure de Paris par la fonction), silence de la tablette,
-- lots « Demain » (2 min) et filet de sécurité si un appel immédiat s'est perdu.
select cron.schedule('notifier-chaque-minute', '* * * * *', $$ select public.appeler_notifier('minute') $$);

-- Ménage : historique des appels HTTP et des tâches (évite de remplir la base gratuite de 500 Mo)
select cron.schedule('menage-quotidien', '17 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '3 days';
  delete from public.essais_appairage where at < now() - interval '2 days';
  delete from public.codes_appairage where expire_at < now() - interval '2 days';
$$);

-- Mises à jour en direct vers les téléphones (la RLS s'applique à chaque abonné)
alter publication supabase_realtime add table public.services, public.lignes, public.extras, public.evenements, public.tablette;
