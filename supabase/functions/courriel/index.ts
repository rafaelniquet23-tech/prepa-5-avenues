// Fonction serveur « courriel » : envoie les mails regroupés 3 min après la dernière modification.
// Appelée par la base (chaque minute, et après un lot d'événements) avec le secret du coffre.
// Trois sections par journée : prépas, menu, inventaire. Destinataires modifiables dans l'app.
// Secrets (Supabase > Edge Functions > Secrets) : GMAIL_USER, GMAIL_APP_PASSWORD. Clé de service fournie par Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";
import { CORS } from "../_shared/cors.js";
import { PRODUITS } from "../_shared/produits.js";
import { mailPrepas, mailMenu, mailInventaire } from "../_shared/courriel.js";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const GMAIL_USER = (Deno.env.get("GMAIL_USER") ?? "").trim();
const GMAIL_PASS = (Deno.env.get("GMAIL_APP_PASSWORD") ?? "").replace(/\s+/g, ""); // Google affiche le mot de passe par groupes de 4
const DELAI = 180; // secondes : un mail part 3 min après la dernière modification

const nombre = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

// Reconstruit l'état d'une journée (forme attendue par la logique partagée) à partir des tables.
async function etatJour(jour: string) {
  const [preps, inv, menu] = await Promise.all([
    db.from("preparations").select("*").eq("jour", jour),
    db.from("inventaire").select("*").eq("jour", jour),
    db.from("menu").select("*").eq("jour", jour).maybeSingle(),
  ]);
  const e: { preps: Record<string, unknown>; inv: Record<string, unknown>; menu: unknown } = { preps: {}, inv: {}, menu: menu.data ?? {} };
  for (const p of preps.data ?? []) e.preps[p.id] = { ...p, qte: nombre(p.qte) };
  for (const i of inv.data ?? []) e.inv[i.pid] = { valeur: nombre(i.valeur), at: i.at };
  return e;
}

async function destinataires(): Promise<string[]> {
  const { data } = await db.from("destinataires").select("email");
  return (data ?? []).map((d: { email: string }) => d.email);
}

async function envoyer(to: string[], sujet: string, texte: string) {
  const client = new SMTPClient({
    connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GMAIL_USER, password: GMAIL_PASS } },
  });
  try {
    await client.send({ from: `Les Bavards, 5 Avenues <${GMAIL_USER}>`, to, subject: sujet, content: texte });
  } finally {
    await client.close();
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return new Response("", { status: 405 });
  const { data: ok } = await db.rpc("verifier_cle_notifier", { p_cle: req.headers.get("x-cle-notifier") ?? "" });
  if (!ok) return Response.json({ erreur: "non autorisé" }, { status: 401 });

  try {
    const { data: sections } = await db.rpc("sections_a_envoyer", { p_age_s: DELAI });
    if (!sections || sections.length === 0) return Response.json({ envoyes: 0 });

    // Tant que Gmail ou les destinataires ne sont pas configurés, on NE réserve PAS les sections :
    // elles repartiront automatiquement une fois le réglage fait (aucun mail perdu).
    const dest = await destinataires();
    if (!GMAIL_USER || !GMAIL_PASS) return Response.json({ envoyes: 0, raison: "gmail_non_configure" });
    if (dest.length === 0) return Response.json({ envoyes: 0, raison: "aucun_destinataire" });

    let envoyes = 0;
    for (const s of sections as { jour: string; section: string }[]) {
      const { data: pris } = await db.rpc("reclamer_section", { p_jour: s.jour, p_section: s.section });
      if (!pris) continue; // déjà traité par un autre appel
      const e = await etatJour(s.jour);
      const m = s.section === "prepas" ? mailPrepas(s.jour, e, PRODUITS)
        : s.section === "menu" ? mailMenu(s.jour, e)
          : mailInventaire(s.jour, e, PRODUITS);
      await envoyer(dest, m.sujet, m.texte);
      envoyes++;
    }
    return Response.json({ envoyes });
  } catch (e) {
    console.error(e);
    return Response.json({ erreur: "échec" }, { status: 500 });
  }
});
