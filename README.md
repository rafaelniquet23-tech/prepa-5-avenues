# Prépa — Les Bavards, 5 Avenues

- **Tablette de la cuisine** (Windows 10, pour les employés) : la liste des préparations du matin (décidée la veille), les préparations à faire pour le lendemain, l'inventaire et le menu du jour. Elle fonctionne **même sans internet**.
- **Téléphones** (iPhone et Android, pour les managers) : les mêmes écrans, en direct et de partout, avec la possibilité de **modifier** la liste du lendemain, l'inventaire et le menu.
- **Mails automatiques** : à chaque fois que la liste du lendemain, le menu du jour ou l'inventaire est terminé, un mail récapitulatif part tout seul (3 minutes après la dernière modification).
- **Coût : 0 € par mois.** On utilise uniquement les offres gratuites de Supabase, Cloudflare Pages, GitHub et un compte Gmail.

Les explications techniques sont dans `CONCEPTION.md` et les choix dans `DECISIONS.md`.

---

## 1. Mise en service (une seule fois)

### 1.1 Comptes à créer (gratuits)

| Service | Sert à | Adresse |
|---|---|---|
| GitHub | garder le code (dépôt **privé**), fabriquer le .exe | github.com |
| Supabase | base de données, sécurité, envoi des mails | supabase.com |
| Cloudflare | héberger l'application des téléphones | dash.cloudflare.com |
| Gmail | compte qui envoie les mails | gmail.com |

### 1.2 Gmail : adresse d'envoi et mot de passe d'application

Les mails partiront depuis une adresse Gmail. Le mieux est une adresse **dédiée** (par exemple `prepa.bavards@gmail.com`), mais une adresse existante convient aussi.

1. Sur un ordinateur, connectez-vous à ce compte Gmail.
2. Activez la **validation en deux étapes** : myaccount.google.com > **Sécurité** > **Validation en deux étapes** > suivez les instructions. (Obligatoire pour l'étape suivante.)
3. Créez un **mot de passe d'application** : allez sur **myaccount.google.com/apppasswords**, donnez-lui un nom (par exemple `Prépa`), puis **Créer**. Google affiche un mot de passe de **16 lettres** : notez-le, c'est lui que demandera le script d'installation (il ne sert qu'à cette application et peut être révoqué à tout moment).

### 1.3 Supabase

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
   Le script vous demande de vous connecter (une page web s'ouvre), puis l'identifiant du projet (**Project Settings** > **General** > **Project ID**), le mot de passe de la base, l'adresse Cloudflare (étape 1.4), et enfin **l'adresse Gmail et son mot de passe d'application** (étape 1.2). Rien de tout cela n'est écrit dans le dépôt.

### 1.4 Cloudflare Pages (application des téléphones)

1. Ouvrez dash.cloudflare.com, puis **Workers & Pages** > **Create** > **Pages** > **Connect to Git** > choisissez le dépôt.
2. Renseignez :
   - Project name : `prepa-5-avenues`
   - Build command : `cd pwa && npm ci && npm run build`
   - Build output directory : `pwa/dist`
   - Variables : `NODE_VERSION` = `24`.

   Cliquez sur **Save and Deploy**.
3. L'adresse obtenue (par exemple `https://prepa-5-avenues.pages.dev`) est celle que demande le script de l'étape 1.3.

### 1.5 Fabriquer le .exe

Sur GitHub, ouvrez le dépôt, puis **Actions** > **Tablette (.exe)** > **Run workflow** > **Run workflow**. Comptez environ 10 minutes. Ouvrez ensuite le passage terminé (coche verte) : en bas de la page, **Artifacts** > `prepa-5-avenues-tablette` contient :

- `Prepa-5-Avenues-x.y.z-installateur.exe` : l'installateur (recommandé) ;
- `Prepa-5-Avenues-x.y.z-portable.exe` : la version portable, sans installation ;
- `SHA256SUMS.txt` : les empreintes de contrôle.

### 1.6 Destinataires des mails

Dans l'application (tablette ou téléphone) : **Réglages ⚙ > Destinataires des mails**, ajoutez les adresses qui doivent recevoir les mails. **Tant qu'il n'y a aucun destinataire, aucun mail ne part.**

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
   2. Dans ⚙ > **Serveur**, tapez le mot de passe du compte tablette (étape 1.3.4), puis **Se connecter**.
   3. Si vous le souhaitez, touchez **Passer en plein écran**.
5. Pour que la tablette redémarre seule et sans intervention :
   - l'application se lance d'elle-même au démarrage de Windows (réglable dans ⚙) ;
   - Windows doit ouvrir la session tout seul : **Paramètres** > **Comptes** > **Options de connexion** ;
   - laissez la tablette **branchée sur secteur** : l'application empêche alors la mise en veille de l'écran ;
   - réglez l'heure automatiquement : **Paramètres** > **Heure et langue** > **Régler l'heure automatiquement** : Activé.

---

## 3. Ajouter un téléphone (manager)

1. **Tablette** : touchez ⚙, tapez le code PIN, puis **Ajouter un téléphone**. Un QR code s'affiche, avec un code de 8 caractères valable 10 minutes et utilisable une seule fois.
2. **Téléphone** : scannez le QR code avec l'appareil photo.
3. **Installez l'application** :
   - **iPhone** : dans Safari, touchez le bouton Partager (carré avec une flèche), puis **Sur l'écran d'accueil** > **Ajouter** ;
   - **Android** : dans Chrome, touchez ⋮, puis **Installer l'application** (ou **Ajouter à l'écran d'accueil**).
4. Ouvrez l'icône **Prépa 5 Av.** sur l'écran d'accueil. Saisissez le code et un nom (par exemple « iPhone de Marie »), puis touchez **Relier**.

Le téléphone peut alors **consulter et modifier** : la liste du lendemain, l'inventaire et le menu.

**Pour retirer un téléphone** : sur la tablette, ⚙ > **Téléphones des managers** > **Retirer** > **Confirmer ?**. L'effet est immédiat : le téléphone ne lit plus rien et ne peut plus rien modifier.

---

## 4. Usage quotidien

Quatre onglets, sur la tablette comme sur les téléphones :

- **Matin** : la liste des préparations à faire ce matin-là, décidée la veille. Touchez une ligne pour la marquer « fait » (l'heure est enregistrée). En bas, **Enregistrer en PDF** et **Imprimer** (noir et blanc, A4). Les flèches ‹ › permettent de voir un autre jour.
- **Lendemain** : en fin de service, composez la liste du lendemain matin. Choisissez un produit (avec une quantité facultative) **ou** ajoutez une ligne libre. Chaque ligne peut être retirée. Un mail récapitulatif part 3 minutes après la dernière modification.
- **Inventaire** : le comptage du stock, produit par produit (− valeur +, ou le pavé numérique sur la tablette). Il est **indépendant** des préparations. Un mail part quand l'inventaire est terminé.
- **Menu** : entrée du jour, plat / suggestion du jour, dessert du jour, et un commentaire. Tous les champs sont facultatifs. Un mail part après la dernière modification.

**Indicateur en haut à droite** (tablette) : « Synchronisé · 10:42 », « En attente (n) » ou « Hors ligne ». Un bandeau rouge apparaît si l'horloge de la tablette est décalée de plus de 2 minutes.

---

## 5. Panne d'internet

Rien à faire. La tablette continue de fonctionner et garde tout sur son disque, même après une coupure de courant. Les téléphones gardent aussi les modifications non envoyées (« n modification(s) en attente d'envoi… »). Au retour d'internet, tout part tout seul, sans doublon, et les mails regroupent les modifications. Un bandeau indique l'âge des données tant qu'elles ne sont plus à jour.

---

## 6. Un mail n'arrive pas : liste de contrôle

1. **Destinataires** : dans ⚙ > **Destinataires des mails**, l'adresse concernée est-elle bien présente ?
2. **Délai** : un mail part **3 minutes après la dernière modification**. Tant qu'on modifie encore, il attend.
3. **Courrier indésirable (spam)** : regardez le dossier Spam / Indésirables du destinataire, et marquez le message « Non indésirable » une première fois.
4. **Compte Gmail** : le mot de passe d'application est-il toujours valide ? (myaccount.google.com/apppasswords). S'il a été supprimé, relancez `scripts/installer-serveur.sh` et saisissez-en un nouveau à l'étape 5.
5. **Connexion** : la tablette ou le téléphone qui a fait la modification avait-il internet ? Sinon, le mail partira au retour de la connexion.

---

## 7. Remplacer la tablette

1. Si l'ancienne tablette fonctionne encore : ⚙ > **Exporter une sauvegarde**, puis copiez le fichier sur une clé USB.
2. Sur la nouvelle tablette : installez l'application (section 2), choisissez un code PIN et connectez-la.
3. Puis ⚙ > **Importer une sauvegarde**, ou **Récupérer depuis le serveur** (les 120 derniers jours).

---

## 8. Mise à jour de l'application

Fabriquez le nouveau .exe (étape 1.5), vérifiez son empreinte, puis lancez l'installateur sur la tablette. Les données sont conservées : elles sont rangées dans `%APPDATA%\Prépa 5 Avenues`, à part de l'application. Par précaution, exportez une sauvegarde avant. **N'utilisez pas en même temps la version installée et la version portable**, car elles partagent les mêmes données.

**Une fois par an** : Electron 45 n'est plus suivi après avril 2027. Faites remplacer la version d'Electron dans `tablette/package.json` par la version stable du moment, puis refabriquez le .exe.

---

## 9. Modifier la liste des produits

1. Ouvrez `config/produits.js`. Chaque ligne correspond à un produit : nom, unité, pas des boutons, rang dans le planning, durée et bloc. Ces produits servent à composer les préparations et à faire l'inventaire.
2. Enregistrez, envoyez sur GitHub, puis refabriquez le .exe (étape 1.5) et installez-le. L'application téléphone se met à jour toute seule.

---

## 10. Fermeture annuelle : réactiver Supabase

Un projet gratuit est **mis en pause après 7 jours sans activité**. Un « ping » quotidien automatique (GitHub Actions, `Ping Supabase`) l'évite normalement. Si le projet est malgré tout en pause, Supabase vous prévient par e-mail.

- **Pendant la pause** : la tablette fonctionne normalement et garde tout dans sa file d'attente ; les téléphones affichent « Hors ligne ».
- **Pour réactiver** : allez sur supabase.com > votre projet > **Restore project** (ou **Resume**), puis attendez quelques minutes.
- **Après** : la tablette renvoie automatiquement tout ce qui était en attente. Vérifiez que l'indicateur passe à « Synchronisé ». Sinon, faites ⚙ > **Synchroniser maintenant**.

---

## 11. Pour le développeur

```bash
npm test                      # logique métier, base (Postgres PGlite), composition des mails
cd tablette && npm test       # stockage + application Electron réelle
cd tablette && npm start      # lancer la tablette sur ce poste
cd pwa && npm run build       # fabriquer l'application téléphone (pwa/dist)
node scripts/serveur-local.mjs   # aperçu : http://localhost:5180/?demo
```

Sécurité :

- aucune clé secrète (clé de service, mot de passe Gmail) n'est présente dans le dépôt, le .exe ou la page web ;
- `config/serveur.json` ne contient que des valeurs publiques ; le mot de passe d'application Gmail est rangé dans les secrets de Supabase.
