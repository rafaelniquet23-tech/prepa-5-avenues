#!/bin/bash
# Installe (ou met à jour) le serveur Supabase : base, sécurité, fonctions, clés de notification.
# À lancer dans le Terminal, depuis le dossier du projet :  bash scripts/installer-serveur.sh
# Les mots de passe et clés se tapent ici, dans votre Terminal ; la clé privée VAPID n'est jamais affichée.
set -euo pipefail
cd "$(dirname "$0")/.."
for d in "$HOME"/.local/node-v*/bin; do [ -d "$d" ] && PATH="$d:$PATH"; done
command -v node >/dev/null || { echo "Node.js est introuvable."; exit 1; }
SB="npx --yes supabase@2"
lire() { python3 -c "import json;print(json.load(open('config/serveur.json')).get('$1',''))"; }

echo "== 1/6 Connexion à votre compte Supabase (une page web va s'ouvrir) =="
$SB login
REF_ACTUEL=$(lire supabaseUrl | sed -E 's#https://([^.]+)\..*#\1#')
if [ -n "$REF_ACTUEL" ]; then REF=$REF_ACTUEL; echo "Projet : $REF"; else
  read -r -p "Identifiant du projet (Project Settings > General > Project ID) : " REF; fi
URL="https://$REF.supabase.co"

echo "== 2/6 Liaison du projet (tapez le mot de passe de la base ; il ne s'affiche pas) =="
$SB link --project-ref "$REF"

echo "== 3/6 Base de données, sécurité, tâches planifiées =="
cat > supabase/migrations/20261130000003_url_fonctions.sql <<SQL
-- Adresse des fonctions de CE projet (valeur publique)
insert into public.parametres values ('url_fonctions', '$URL/functions/v1') on conflict (cle) do update set valeur = excluded.valeur;
SQL
$SB db push --linked

echo "== 4/6 Adresse de l'application téléphone =="
PWA_ACTUELLE=$(lire urlPwa)
if [ -n "$PWA_ACTUELLE" ]; then PWA=$PWA_ACTUELLE; echo "Adresse : $PWA"; else
  read -r -p "Adresse Cloudflare Pages (ex. https://prepa-5-avenues.pages.dev) : " PWA; fi

echo "== 5/6 Clés de notification (VAPID) =="
PUB=$(lire vapidPublique)
if [ -z "$PUB" ] || { read -r -p "Des clés existent déjà. Les remplacer ? Tous les téléphones devront réactiver les notifications. (o/N) " R && [ "$R" = "o" ]; }; then
  TMP=$(mktemp); chmod 600 "$TMP"
  node scripts/vapid.mjs | python3 -c "
import json,sys
d=json.load(sys.stdin)
import base64
open('$TMP','w').write('VAPID_KEYS='+base64.b64encode(json.dumps(d['cles']).encode()).decode()+'\nVAPID_CONTACT=$PWA\n')
print(d['publique'])" > "$TMP.pub"
  $SB secrets set --project-ref "$REF" --env-file "$TMP"
  PUB=$(cat "$TMP.pub"); rm -f "$TMP" "$TMP.pub"
fi

echo "== 6/6 Fonctions serveur (appairer, notifier) =="
$SB functions deploy appairer notifier --project-ref "$REF" --use-api

CLE=$($SB projects api-keys --project-ref "$REF" -o json | python3 -c '
import json,sys
k=json.load(sys.stdin)
c=[x for x in k if x.get("type")=="publishable"] or [x for x in k if x.get("name")=="anon"]
print(c[0]["api_key"])')
python3 - "$URL" "$CLE" "$PWA" "$PUB" <<'PY'
import json,sys
f='config/serveur.json'; d=json.load(open(f))
d.update(supabaseUrl=sys.argv[1], clePublique=sys.argv[2], urlPwa=sys.argv[3], vapidPublique=sys.argv[4])
json.dump(d, open(f,'w'), ensure_ascii=False, indent=2); open(f,'a').write('\n')
PY
echo
echo "Terminé. config/serveur.json contient maintenant les valeurs publiques du projet (aucun secret)."
