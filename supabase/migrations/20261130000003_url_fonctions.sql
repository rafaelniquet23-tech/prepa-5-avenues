-- Adresse des fonctions de CE projet (valeur publique)
insert into public.parametres values ('url_fonctions', 'https://kjlsslrtuycpuaydfcgw.supabase.co/functions/v1') on conflict (cle) do update set valeur = excluded.valeur;
