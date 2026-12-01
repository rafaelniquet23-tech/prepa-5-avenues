# Prépa — Les Bavards, 5 Avenues

- **Tablette de la cuisine** (Windows 10) : stock, liste à préparer, cases « fait », préparations du lendemain. Elle fonctionne **même sans internet**.
- **Téléphones** (iPhone et Android) : suivi en direct, de partout, en lecture seule, avec des notifications.
- **Coût : 0 € par mois.** On utilise uniquement les offres gratuites de Supabase, Cloudflare Pages et GitHub.

Les explications techniques sont dans `CONCEPTION.md` et les choix dans `DECISIONS.md`.

> ⚠️ **Deux valeurs restent à confirmer** (seuils du mardi au samedi, dans `config/produits.js`) :
> - **Croûtons** : mini 2, maxi 1. Comme le maxi est plus petit que le mini, la tablette affiche « À faire » sans quantité.
> - **Jus réduit** : mini vide, maxi 0,5.

---

## 1. Mise en service (une seule fois)

### 1.1 Comptes à créer (gratuits)

| Service | Sert à | Adresse |
|---|---|---|
| GitHub | garder le code (dépôt **privé**), fabriquer le .exe | github.com |
| Supabase | base de données, sécurité, notifications | supabase.com |
| Cloudflare | héberger l'application des téléphones | dash.cloudflare.com |

### 1.2 Supabase

1. Allez sur supabase.com, cliquez sur **Start your project**, puis connectez-vous avec GitHub.
2. Cliquez sur **New project**, puis renseignez :
   - Name : `prepa-5-avenues`
   - Database password : cliquez sur **Generate a password**, puis **notez-le en lieu sûr** ;
   - Region : **West EU (Paris)**.

   Cliquez enfin sur **Create new project**.
3. Désactivez les inscriptions publiques : **Authentication** > **Sign In / Providers**, décochez **Allow new users to sign up**, puis **Save**.
4. Créez le compte de la tablette : **Authentication** > **Users** > **Add user** > **Create new user**. Renseignez :
   - Email : `tablette@bavards.invalid`
   - Password : choisissez un mot de passe solide et notez-le ;
   - cochez **Auto Confirm User**.

   Cliquez sur **Create user**.
5. Dans le Terminal du Mac, depuis le dossier du projet, lancez :
   ```bash
   bash scripts/installer-serveur.sh
   ```
   Le script vous demande de vous connecter (une page web s'ouvre), puis l'identifiant du projet (**Project Settings** > **General** > **Project ID**), le mot de passe de la base et l'adresse Cloudflare (étape 1.3). Les clés de notification sont créées et envoyées à Supabase sans jamais s'afficher.

### 1.3 Cloudflare Pages (application des téléphones)

1. Ouvrez dash.cloudflare.com, puis **Workers & Pages** > **Create** > **Pages** > **Connect to Git** > choisissez le dépôt.
2. Renseignez :
   - Project name : `prepa-5-avenues`
   - Build command : `cd pwa && npm ci && npm run build`
   - Build output directory : `pwa/dist`
   - Variables : `NODE_VERSION` = `24`.

   Cliquez sur **Save and Deploy**.
3. L'adresse obtenue (par exemple `https://prepa-5-avenues.pages.dev`) est celle que demande le script de l'étape 1.2.

### 1.4 Fabriquer le .exe

Sur GitHub, ouvrez le dépôt, puis **Actions** > **Tablette (.exe)** > **Run workflow** > **Run workflow**. Comptez environ 10 minutes. Ouvrez ensuite le passage terminé (coche verte) : en bas de la page, **Artifacts** > `prepa-5-avenues-tablette` contient :

- `Prepa-5-Avenues-x.y.z-installateur.exe` : l'installateur (recommandé) ;
- `Prepa-5-Avenues-x.y.z-portable.exe` : la version portable, sans installation ;
- `SHA256SUMS.txt` : les empreintes de contrôle.

---

## 2. Installer la tablette

1. Copiez l'installateur sur la tablette (clé USB, ou téléchargement depuis GitHub une fois connecté).
2. **Vérifiez l'empreinte.** Elle prouve que le fichier n'a pas été modifié en route.
   1. Clic droit sur le bouton Démarrer > **Windows PowerShell**.
   2. Tapez `Get-FileHash ` (avec l'espace à la fin), faites glisser le fichier .exe dans la fenêtre, puis appuyez sur Entrée.
   3. La suite de lettres et de chiffres affichée doit être **identique** à celle de `SHA256SUMS.txt`.
3. Double-cliquez sur l'installateur. Le .exe n'est pas signé, donc Windows affiche **« Windows a protégé votre ordinateur »** (SmartScreen). C'est normal : cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**. Ne le faites que si l'empreinte correspond.
4. Au premier lancement :
   1. Touchez ⚙ et **choisissez un code PIN** (4 à 8 chiffres). Il protège les réglages et la sortie de l'application.
   2. Dans ⚙ > **Serveur**, tapez le mot de passe du compte tablette (étape 1.2.4), puis **Se connecter**.
   3. Si vous le souhaitez, touchez **Passer en plein écran**.
5. Pour que la tablette redémarre seule et sans intervention :
   - l'application se lance d'elle-même au démarrage de Windows (réglable dans ⚙) ;
   - Windows doit ouvrir la session tout seul : **Paramètres** > **Comptes** > **Options de connexion**, retirez le mot de passe ou le code de démarrage de la session ;
   - laissez la tablette **branchée sur secteur** : l'application empêche alors la mise en veille de l'écran ;
   - réglez l'heure automatiquement : **Paramètres** > **Heure et langue** > **Régler l'heure automatiquement** : Activé.

---

## 3. Ajouter un téléphone

1. **Tablette** : touchez ⚙, tapez le code PIN, puis **Ajouter un téléphone**. Un QR code s'affiche, avec un code de 8 caractères valable 10 minutes et utilisable une seule fois.
2. **Téléphone** : scannez le QR code avec l'appareil photo.
3. **Installez l'application** :
   - **iPhone** (iOS 16.4 ou plus récent) : dans Safari, touchez le bouton Partager (carré avec une flèche), puis **Sur l'écran d'accueil** > **Ajouter** ;
   - **Android** : dans Chrome, touchez ⋮, puis **Installer l'application** (ou **Ajouter à l'écran d'accueil**).
4. Ouvrez l'icône **Prépa 5 Av.** sur l'écran d'accueil. Saisissez le code et un nom (par exemple « iPhone de Marie »), puis touchez **Relier**.
5. Allez dans l'onglet **Plus**, puis touchez **Activer les notifications** et **Autoriser**. Une notification test arrive.

**Pour retirer un téléphone** : sur la tablette, ⚙ > **Téléphones reliés** > **Retirer** > **Confirmer ?**. L'effet est immédiat : le téléphone ne lit plus rien et ne reçoit plus rien.

---

## 4. Usage quotidien

- **1. Stock** : touchez la valeur d'un produit pour ouvrir le pavé numérique, puis **Valider et suivant ›** pour passer au produit d'après. Les boutons − et + ajoutent ou retirent le pas habituel. « Non compté » efface la saisie. Un produit non compté est toujours signalé et ne compte jamais comme « au niveau ».
- **2. À préparer** : en tête, les lignes « Prévu la veille », puis les préparations dans l'ordre du planning. Touchez une ligne pour la marquer « fait » : l'heure est enregistrée. Modifier un stock décoche le produit. En bas, les 4 notes du service, **Enregistrer en PDF** et **Imprimer**.
- **3. Demain** (vers 15 h) : ajoutez un produit, avec ou sans quantité, ou une ligne libre. Le lendemain midi, ces lignes apparaissent en tête de la liste.
- **Service affiché** : il change tout seul (midi avant 12 h, soir de 12 h à 19 h du mardi au samedi). Les flèches ‹ › permettent de consulter le service précédent ou les suivants.
- **Indicateur en haut à droite** : « Synchronisé · 10:42 », « En attente (n) » ou « Hors ligne ». Un bandeau rouge apparaît si l'horloge de la tablette est décalée de plus de 2 minutes.

---

## 5. Panne d'internet

Rien à faire. La tablette continue de fonctionner et garde tout sur son disque, même après une coupure de courant ou une batterie vide. L'indicateur affiche « Hors ligne · En attente (n) ». Au retour d'internet, tout part tout seul, sans doublon, et les téléphones reçoivent **un seul résumé** avec les heures réelles des actions. Sur les téléphones, un bandeau rouge indique l'âge des données tant qu'elles ne sont plus à jour.

---

## 6. Une notification n'arrive pas : liste de contrôle

La remise dépend d'Apple, de Google et des réglages du téléphone. Vérifiez dans l'ordre :

1. **Plus** > l'état indique « ✅ Notifications activées » ? Sinon, touchez **Activer les notifications**.
2. **iPhone** : l'application doit être ouverte **depuis l'icône de l'écran d'accueil**, pas depuis Safari, et iOS doit être en version 16.4 ou plus récente.
3. Réglages du téléphone > Notifications > **Prépa 5 Av.** : notifications autorisées.
4. Mode **Concentration** ou **Ne pas déranger** désactivé, ou « Prépa 5 Av. » ajoutée aux exceptions.
5. **Android** : **Économie de batterie** / **Optimisation de la batterie** désactivée pour Chrome.
6. Le téléphone a internet (wifi ou 4G).
7. Dans **Plus**, le mode « Alertes seulement » ne reçoit pas les coches, seulement les alertes.
8. Touchez **Envoyer une notification test**. Si elle n'arrive pas, retirez le téléphone sur la tablette et reliez-le de nouveau.

**Heures des alertes** (réglables dans `supabase/functions/_shared/reglages.json`) :

- stock pas entièrement compté : 09:30 (midi), 16:30 (soir) ;
- préparations non terminées : 11:15 et 18:30 ;
- tablette sans signal depuis 15 min : de 9 h à 11 h 30 et de 16 h à 19 h.

Aucune alerte n'est envoyée pour un service qui n'existe pas (pas de soir le dimanche ni le lundi).

---

## 7. Remplacer la tablette

1. Si l'ancienne tablette fonctionne encore : ⚙ > **Exporter une sauvegarde**, puis copiez le fichier sur une clé USB.
2. Sur la nouvelle tablette : installez l'application (section 2), choisissez un code PIN et connectez-la.
3. Puis ⚙ > **Importer une sauvegarde**, ou **Récupérer depuis le serveur** (les 120 derniers jours).

---

## 8. Mise à jour de l'application

Fabriquez le nouveau .exe (étape 1.4), vérifiez son empreinte, puis lancez l'installateur sur la tablette. Les données sont conservées : elles sont rangées dans `%APPDATA%\Prépa 5 Avenues`, à part de l'application. Par précaution, exportez une sauvegarde avant. **N'utilisez pas en même temps la version installée et la version portable**, car elles partagent les mêmes données.

**Une fois par an** : Electron 45 n'est plus suivi après avril 2027. Faites remplacer la version d'Electron dans `tablette/package.json` par la version stable du moment, puis refabriquez le .exe.

---

## 9. Modifier un produit ou un seuil

1. Ouvrez `config/produits.js`. Chaque ligne correspond à un produit : nom, unité, pas des boutons, `[mini, maxi]` du dimanche-lundi puis du mardi au samedi (`null` = case vide), rang dans le planning, durée et bloc.
2. Enregistrez, envoyez sur GitHub, puis refabriquez le .exe (étape 1.4) et installez-le.
3. Les services déjà saisis gardent les seuils de l'époque.

---

## 10. Fermeture annuelle : réactiver Supabase

Un projet gratuit est **mis en pause après 7 jours sans activité**. Un « ping » quotidien automatique (GitHub Actions, `Ping Supabase`) l'évite normalement. Si le projet est malgré tout en pause, Supabase vous prévient par e-mail une semaine avant, puis une seconde fois au moment de la pause.

- **Pendant la pause** : la tablette fonctionne normalement et garde tout dans sa file d'attente ; les téléphones affichent « Hors ligne ».
- **Pour réactiver** : allez sur supabase.com > votre projet > **Restore project** (ou **Resume**), puis attendez quelques minutes.
- **Après** : la tablette renvoie automatiquement tout ce qui était en attente. Vérifiez que l'indicateur passe à « Synchronisé ». Sinon, faites ⚙ > **Synchroniser maintenant**.

---

## 11. Pour le développeur

```bash
npm test                      # logique métier, base (Postgres PGlite), notifications
cd tablette && npm test       # stockage + application Electron réelle
cd tablette && npm start      # lancer la tablette sur ce poste
cd pwa && npm run build       # fabriquer l'application téléphone (pwa/dist)
node scripts/serveur-local.mjs   # aperçu : http://localhost:5180/?demo
```

Sécurité :

- aucune clé secrète (clé de service, clé privée VAPID) n'est présente dans le dépôt, le .exe ou la page web ;
- `config/serveur.json` ne contient que des valeurs publiques.
