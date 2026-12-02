# Décisions

Format : choix — raison (une ligne). Vérifications en ligne faites le 30/11/2026.

## Plateforme
- Electron 45 (stable depuis le 20/10/2026, fin prévue le 27/04/2027), build x64 — tablette 64 bits ; la comparaison 32 bits (Electron 43) est sans objet.
- Pas de module natif ; journal JSONL + fsync au lieu de SQLite — rien à compiler, résiste aux coupures.
- Node 26.13.1 LTS pour développer et tester — version LTS en cours.
- Tests avec `node:test` (intégré) — aucune dépendance de test.
- Fuseau calculé avec `Intl` en `Europe/Paris` — indépendant du fuseau réglé dans Windows.
- La logique métier est un module ESM pur partagé (tablette, téléphone, tests) — une seule source de vérité.

## Serveur
- Supabase gratuit, région Paris (eu-west-3) — 500 Mo de base, 500 000 appels de fonctions/mois, 200 connexions temps réel, 2 M messages/mois : besoin estimé < 10 %.
- Journal d'événements + déclencheur qui calcule l'état — une insertion idempotente par action, pas de doublon possible.
- Pas de Supabase CLI ni Docker sur le Mac ; tests SQL avec PGlite (Postgres compilé en WebAssembly) — tests RLS réels sans installation système.
- Le rôle tablette = l'utilisateur `tablette@bavards.invalid` (créé par vous) — simple, et le JWT signé ne peut pas être falsifié.
- Chaque téléphone = un utilisateur Supabase créé par la fonction `appairer` (API admin) — inscriptions publiques désactivées, retrait immédiat.
- Pas de connexion anonyme Supabase — l'activer reviendrait à ouvrir les inscriptions.
- Secret d'appel de `notifier` généré dans le coffre (Vault) de la base — jamais dans le dépôt.
- Web Push via `jsr:@negrel/webpush` 0.5.0 (Deno, WebCrypto) — fonctionne dans les Edge Functions, sans service tiers.
- Clés VAPID générées par un script que vous lancez, qui les envoie directement à Supabase — la clé privée ne s'affiche jamais.
- pg_cron chaque minute + appel immédiat par déclencheur — délais de 20 s tenus sans tâche toutes les 10 s.
- Ping quotidien par GitHub Actions — évite la pause du projet gratuit après 7 jours sans activité (≈ 1 min Linux/jour ≈ 0,18 $ sur 12 $ offerts).

## Hébergement et fabrication
- PWA sur Cloudflare Pages (gratuit, fichiers statiques illimités, usage commercial permis) — GitHub Pages exige un dépôt public ou payant ; Vercel gratuit interdit l'usage commercial.
- .exe fabriqué sur runner Windows GitHub Actions — offre gratuite : 12 $/mois de calcul, Windows 0,010 $/min ≈ 1 200 min ; un build ≈ 8 min.
- electron-builder : installateur NSIS + version portable x64 — les deux demandés ; données dans `%APPDATA%`, donc conservées aux mises à jour.

## Métier (repris du logiciel actuel)
- Heures de bascule 12 h et 19 h, navigation de « service précédent » à « deux services après » — identique à la référence.
- Rang 99 / durée 0 = hors planning (steak, spéculoos) — identique à la référence.
- La référence a déjà un onglet « Demain » ; je garde son comportement et j'ajoute ce qui manquait (heure de chaque coche, hors ligne, PDF, alertes).
- La référence n'a ni impression ni sauvegarde : impression = même contenu que le PDF ; sauvegarde = JSON maison. Vous n'avez rien à importer (réponse du 30/11) ; l'import accepte aussi la forme « services / lignes / extras » de l'ancienne base.
- Retrait d'une ligne « Demain » = marquée retirée (et non effacée) — l'historique garde la trace.
- Téléphone en mode « Alertes seulement » : stock non compté, préparations non terminées, tablette silencieuse.
- Valeurs à confirmer (mardi-samedi) : croûtons mini 2 / maxi 1 → « À faire » sans quantité ; jus réduit mini vide / maxi 0,5.

## Ajouts (phases 3 à 6)
- L'ordre d'arrivée des événements ne change pas le résultat côté serveur (chaque champ garde l'action la plus récente selon l'heure de la tablette) — robuste aux renvois après coupure.
- Une clé de chiffrement Web Push neuve par message — recommandation de la RFC 8291.
- Origine des essais d'appairage stockée hachée — limite les essais sans conserver d'adresse IP.
- Fonctions déployées avec `--use-api` — pas besoin de Docker sur le Mac.
- Tests GitHub sous Node 24 (LTS disponible partout), développement local sous Node 26 — le code n'utilise que des fonctions communes aux deux.
- Les tests de bout en bout de la tablette tournent aussi sur le runner Windows avant chaque .exe — vérifie le stockage sous NTFS.
- Mode démonstration de la PWA (`?demo`) — vérification visuelle sans serveur, données marquées « fictives ».
- Clés VAPID enregistrées en base64 (et lues aussi sous forme JSON échappée) — le fichier d'import des secrets Supabase garde les \" tels quels.

## Refonte (2 décembre 2026) : prépas à la main, mails au lieu du push
- Les préparations ne sont plus calculées depuis le stock : on coche à la main, la veille, ce qu'il faut préparer le lendemain matin (produits connus + lignes libres, avec quantités) — demande de l'utilisateur.
- L'inventaire devient une page séparée (comptage libre), sans effet sur les préparations ; un mail part quand il est fait.
- Menu du jour : entrée / plat ou suggestion / dessert / commentaire, tous facultatifs.
- Les téléphones (managers) deviennent contributeurs : ils modifient prépas, inventaire et menu ; la RLS autorise désormais tablette ET téléphones à écrire dans le journal.
- Plus de notifications push (ni VAPID) : tout passe par mail, regroupé 3 min après la dernière modification, par section (prépas / menu / inventaire).
- Mails envoyés via Gmail + mot de passe d'application (SMTP, denomailer), car pas de nom de domaine — choix de l'utilisateur. Secrets GMAIL_USER / GMAIL_APP_PASSWORD dans Supabase, jamais dans le dépôt.
- Destinataires modifiables dans l'app (table destinataires), sans refabriquer le .exe.
- Journal d'événements conservé (hors ligne + idempotence) : nouveaux types prepa_*, inv_*, menu_* ; clé « jour » (AAAA-MM-JJ) au lieu du service midi/soir.
- Migration non destructive (comptes auth conservés) ; données de test effacées.
