// Génère une paire de clés VAPID (P-256) pour Web Push.
// Sortie JSON : { cles: {publicKey, privateKey} (format JWK, pour Supabase), publique: clé publique pour les téléphones }.
// La clé privée ne doit jamais être enregistrée dans le dépôt : installer-serveur.sh l'envoie directement à Supabase.
const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
const brut = new Uint8Array(await crypto.subtle.exportKey("raw", k.publicKey));
const publique = Buffer.from(brut).toString("base64url");
process.stdout.write(JSON.stringify({ cles: { publicKey: await crypto.subtle.exportKey("jwk", k.publicKey), privateKey: await crypto.subtle.exportKey("jwk", k.privateKey) }, publique }));
