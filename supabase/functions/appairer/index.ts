// Fonction serveur « appairer » : vérifie le code (haché, usage unique, essais limités par la base),
// crée l'identité propre au téléphone et lui renvoie une session. Messages d'erreur volontairement neutres.
import { createClient } from "npm:@supabase/supabase-js@2";
import { CORS } from "../_shared/cors.js";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const publique = Deno.env.get("SUPABASE_ANON_KEY")!;
const REFUS = { erreur: "Code refusé. Demandez un nouveau code sur la tablette (Réglages > Ajouter un téléphone)." };
const repondre = (corps: unknown, status = 200) => Response.json(corps, { status, headers: CORS });

async function sha256(t: string) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, "0")).join("");
}
const aleatoire = (n: number) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/[+/=]/g, "");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return repondre(REFUS, 405);
  const corps = await req.json().catch(() => ({}));
  const code = String(corps.code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const nom = String(corps.nom ?? "").trim().slice(0, 40);
  if (!nom) return repondre({ erreur: "Donnez un nom à ce téléphone." }, 400);
  // origine hachée (l'adresse IP n'est pas conservée en clair) pour limiter les essais
  const origine = await sha256((req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() + "|prepa");
  if (code.length !== 8) { await admin.rpc("consommer_code", { p_code: "-", p_origine: origine }); return repondre(REFUS, 400); }
  const { data: ok, error } = await admin.rpc("consommer_code", { p_code: code, p_origine: origine });
  if (error || !ok) return repondre(REFUS, 400);

  let userId: string | undefined;
  try {
    const email = "tel-" + crypto.randomUUID() + "@telephones.invalid";
    const motDePasse = aleatoire(32); // jamais conservé : seule la session est rendue au téléphone
    const cree = await admin.auth.admin.createUser({ email, password: motDePasse, email_confirm: true, app_metadata: { role: "telephone" } });
    if (cree.error) throw cree.error;
    userId = cree.data.user.id;
    const ins = await admin.from("telephones").insert({ id: userId, nom });
    if (ins.error) throw ins.error;
    const client = createClient(URL_, publique, { auth: { persistSession: false, autoRefreshToken: false } });
    const s = await client.auth.signInWithPassword({ email, password: motDePasse });
    if (s.error || !s.data.session) throw s.error ?? new Error("session");
    const { access_token, refresh_token, expires_in, expires_at } = s.data.session;
    return repondre({ access_token, refresh_token, expires_in, expires_at, telephone_id: userId, nom });
  } catch (e) {
    console.error("appairage", e);
    if (userId) await admin.auth.admin.deleteUser(userId).catch(() => {});
    return repondre({ erreur: "Appairage impossible pour le moment. Réessayez avec un nouveau code." }, 500);
  }
});
