// En-têtes CORS : la PWA (hébergée ailleurs) appelle ces fonctions depuis le navigateur du téléphone.
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
