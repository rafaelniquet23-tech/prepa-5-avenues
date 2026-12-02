-- =====================================================================
-- Nouveau modèle, côté plateforme (non simulé dans les tests locaux) :
-- la tâche chaque minute appelle maintenant « courriel », et le temps réel suit les nouvelles tables.
-- Le secret du coffre (cle_notifier) et les extensions restent inchangés.
-- =====================================================================

-- Chaque minute : envoie les mails dont la dernière modification remonte à ≥ 3 min (regroupement),
-- et filet de sécurité si un appel immédiat s'est perdu.
select cron.unschedule('notifier-chaque-minute') where exists (select 1 from cron.job where jobname = 'notifier-chaque-minute');
select cron.schedule('courriel-chaque-minute', '* * * * *', $$ select public.appeler_courriel('minute') $$);

-- Temps réel : on retire les anciennes tables, on ajoute les nouvelles (tablette y est déjà).
alter publication supabase_realtime drop table public.evenements;
alter publication supabase_realtime add table public.preparations, public.inventaire, public.menu;
