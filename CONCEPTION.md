# Conception — Prépa « Les Bavards, 5 Avenues »

Référence métier : `reference/Prepa-5-Avenues.html` (logiciel actuel, lu en entier).
Tablette relevée le 30/11/2026 : Windows 10 Éducation 22H2, **64 bits**, 4 Go de RAM, 15 Go libres.
Vérifications en ligne du 30/11/2026 : voir `DECISIONS.md` (sources et chiffres).

## 1. Trajet des données

```
 TABLETTE (.exe Electron, Windows 10 x64)
 ┌──────────────────────────────────────────────────────────────┐
 │ Écran (renderer, sans accès Node)                            │
 │   │ action (stock, coche, note, demain…)                     │
 │   ▼ IPC via preload (contextIsolation)                       │
 │ Processus principal                                          │
 │   1. crée l'événement : id UUID + heure tablette             │
 │   2. l'écrit dans journal.jsonl (fsync) ── AVANT tout retour │
 │   3. met à jour l'état local → l'écran se redessine          │
 │   4. file d'envoi = événements sans accusé (persistante)     │
 └───────────────┬──────────────────────────────────────────────┘
                 │ HTTPS (REST Supabase), par lots, reprise auto,
                 │ insertion idempotente (id déjà connu = ignoré)
                 ▼
 SUPABASE (offre gratuite, Paris eu-west-3)
   evenements (ajout seul) ──déclencheur──► services / lignes / extras (état)
        │                                         │
        │ déclencheur (pg_net, après validation)  │ Realtime (RLS appliquée)
        ▼                                         ▼
   fonction « notifier » ◄── pg_cron chaque minute    PWA ouverte sur les téléphones
        │  (regroupe 20 s / 2 min, résumés,           (mise à jour < 5 s)
        │   alertes à heure fixe, silence tablette)
        ▼ Web Push (VAPID, chiffré RFC 8291)
   Apple (iPhone, PWA installée) / Google FCM (Android + Chrome)
        ▼
   service worker du téléphone → notification visible, toucher = ouvre le service
```

Tablette et téléphones ne se parlent jamais directement.

## 2. Tables (schéma `public`, RLS partout)

| Table | Contenu | Qui lit | Qui écrit |
|---|---|---|---|
| `evenements` | journal ajout seul : `id` (UUID créé par la tablette), `type`, `service_id`, `libelle`, `quantite`, `action_at` (heure tablette), `recu_at` (heure serveur), `donnees` (jsonb), `a_notifier`, `lot` | tablette, téléphones | tablette (INSERT seul) |
| `services` | un par service (`2026-12-01-1` = midi, `-2` = soir) : 4 notes, résumé (comptés, à faire, faits, prévus la veille, temps restant, non comptés) | tablette, téléphones | déclencheur |
| `lignes` | une par produit et service : stock, `fait` + heure, **seuils et fiche en vigueur au moment de la saisie** | idem | déclencheur |
| `extras` | lignes « Demain » / « Prévu la veille » : produit + quantité facultative ou texte libre, coche horodatée, retrait | idem | déclencheur |
| `tablette` | une ligne : dernier signal de vie, heure tablette, décalage d'horloge, version | idem | fonction `signal_de_vie` |
| `telephones` | un par téléphone (= identité Supabase propre) : nom, dernière visite, mode « tout »/« alertes » | la tablette ; un téléphone ne voit que lui | le téléphone : nom, mode, visite |
| `abonnements` | abonnements push (endpoint, clés) | chaque téléphone ne voit que les siens | le téléphone (les siens) |
| `codes_appairage`, `essais_appairage`, `alertes_envoyees`, `parametres` | codes hachés, limitation des essais, anti-doublon des alertes | personne (serveur seul) | serveur |

Le déclencheur applique chaque événement à l'état ; un même `id` reçu deux fois est ignoré
(`ON CONFLICT DO NOTHING`), donc ni doublon ni seconde alerte.

Types d'événements : `stock`, `fait`, `note`, `demain_ajout`, `demain_retrait`, `veille_fait`,
`stock_complet`, `tout_pret`, `etat_complet` (restauration). Chaque événement porte le résumé
du service après l'action (pour « midi 5/12 »).

## 3. Écrans de la tablette (tactile, boutons ≥ 48 px, paysage et portrait)

- **Bandeau permanent** : nom, service visé (‹ ›, retour au service suivant), indicateur
  « Synchronisé · 10:42 » / « En attente (n) » / « Hors ligne », alerte horloge décalée (> 2 min).
- **1. Stock** : 37 produits par rayon, − / valeur / +, toucher la valeur ouvre le **pavé numérique
  intégré** (0-9, virgule, effacer, « Non compté », Suivant). Compteur x/37.
- **2. À préparer** : « Prévu la veille » en tête (cases horodatées), puis préparations dans
  l'ordre du planning (durées, blocs aïoli/tranchage comptés une fois), hors planning à la fin,
  produits non comptés signalés, progression, 4 notes, **PDF** et **Imprimer**.
- **3. Demain** : vise le midi du jour calendaire suivant ; produit + quantité facultative,
  ou texte libre ; « Retirer » avec confirmation.
- **Historique** : services passés (seuils de l'époque), PDF de chacun.
- **Réglages (code PIN)** : connexion au serveur, ajouter un téléphone (QR + code 8 caractères,
  10 min, usage unique), téléphones reliés (Retirer), plein écran, sauvegarde export/import,
  récupération depuis le serveur, lancement au démarrage, mémoire utilisée, quitter.

## 4. Écrans du téléphone (PWA, lecture seule)

- **Appairage** : guide « Ajouter à l'écran d'accueil » (iPhone : Partager > Sur l'écran
  d'accueil), saisie du code **dans l'application installée**, nom du téléphone.
- **Accueil** (lisible en 3 s) : service en cours, comptés x/37, faits y/z + barre, temps
  restant, état tablette + heure du dernier signal ; bandeau « données d'il y a n min » hors ligne.
- **Fil** : tout ce qui a été fait, avec l'heure, du plus récent au plus ancien, filtre par jour.
- **Détail** : liste dans l'ordre du planning (statut, heure du fait), non comptés, stocks, notes.
- **Demain** : liste notée en direct, puis lignes cochées le lendemain.
- **Historique** et **Réglages** : activer les notifications (après un toucher), Tout / Alertes
  seulement, nom du téléphone, notification test.

## 5. Appairage

1. Tablette > Réglages (PIN) > « Ajouter un téléphone » → RPC `creer_code_appairage` (rôle
   tablette) : code 8 caractères (alphabet sans 0/O/1/I), **stocké haché (SHA-256)**,
   10 minutes, usage unique, remplace l'éventuel code précédent. QR = adresse de la PWA.
2. Téléphone : scanne, installe, ouvre l'icône, saisit le code + un nom.
3. Fonction `appairer` (sans JWT) : limite les essais (5 par appareil et 20 au total par
   10 min, code invalidé après 10 échecs), consomme le code, crée un utilisateur Supabase
   propre au téléphone (adresse interne aléatoire, mot de passe aléatoire jamais conservé),
   crée la ligne `telephones`, renvoie une session. Message d'échec unique et neutre.
4. « Retirer » sur la tablette → supprime l'utilisateur, sa ligne et ses abonnements :
   la RLS vérifie la ligne `telephones` à chaque lecture, l'accès tombe immédiatement.

## 6. Notifications

- Le déclencheur appelle `notifier` après chaque lot d'événements à notifier ; pg_cron l'appelle
  aussi chaque minute (alertes à heure fixe, silence tablette, filet de sécurité).
- Regroupement : un lot part quand son plus ancien événement a **20 s** (« Demain » : 2 min) ;
  tout ce qui est en attente part ensemble → une seule alerte. Coche puis décoche dans le même lot
  = rien. Décoche après envoi = « ↩️ ». « Tout est prêt » part tout de suite.
- Après coupure : si des événements arrivent avec plus de 60 s de retard, **un seul résumé**
  avec les actions et leurs heures tablette.
- Heures fixes calculées en heure de Paris (pg_cron tourne en UTC), une seule fois par service
  (table `alertes_envoyees`), jamais pour un service inexistant.
- Réglages dans `supabase/functions/_shared/reglages.json`.
- Réponses 404/410 → abonnement supprimé. Le service worker affiche toujours une notification.

## 7. Pannes prévues

| Panne | Comportement |
|---|---|
| Internet coupé | tout continue sur la tablette, « Hors ligne », file persistante |
| Coupure de courant / batterie vide | journal écrit avec fsync avant confirmation ; dernière ligne tronquée ignorée au redémarrage |
| Envoi répété (réseau instable) | identifiants UUID : le serveur ignore les doublons |
| Horloge tablette fausse | décalage mesuré à chaque signal de vie, bandeau si > 2 min |
| Projet Supabase en pause (fermeture > 1 semaine) | la tablette garde tout et réessaie ; procédure de réactivation dans le guide ; ping quotidien GitHub Actions pour l'éviter |
| Session tablette expirée | rafraîchissement automatique, sinon « Reconnexion requise » dans Réglages, la file attend |
| Téléphone hors ligne | affiche l'âge des données, jamais présentées comme actuelles |
| Tablette remplacée | réinstaller, se connecter, « Récupérer depuis le serveur » ou importer la sauvegarde |

## 8. Comptes à créer (par vous)

1. **GitHub** (dépôt privé, fabrication du .exe, ping quotidien).
2. **Supabase** (projet gratuit, région Paris), puis dans le tableau de bord : désactiver les
   inscriptions, créer l'utilisateur de la tablette.
3. **Cloudflare** (Pages, hébergement gratuit de la PWA, relié au dépôt privé).

## 9. Risques

- Remise des notifications : dépend d'Apple/Google, du mode Concentration, de l'économie de
  batterie Android ; iPhone : iOS 16.4+ et PWA ajoutée à l'écran d'accueil obligatoires.
- Projet gratuit en pause après une semaine sans activité (fermeture annuelle).
- .exe non signé : avertissement SmartScreen (procédure et empreinte SHA-256 dans le guide).
- Electron 45 : fin de support prévue le 27/04/2027 → reconstruire avec une version récente
  au moins une fois par an (une ligne à changer).
- Windows 10 n'est plus mis à jour par Microsoft (fin octobre 2025) sauf ESU ; Electron le prend
  encore en charge.
- Bibliothèque Web Push (`@negrel/webpush`) non auditée par des cryptographes : choix courant
  sous Deno, isolée dans un seul fichier pour pouvoir la remplacer.
- Quotas gratuits : largement au-dessus des besoins (voir `DECISIONS.md`).
