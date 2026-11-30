// Vérifie qu'un message Web Push envoyé comme dans « notifier » est déchiffrable par un téléphone (RFC 8291)
// et porte une signature VAPID valide (RFC 8292). Le « téléphone » est simulé par un serveur local.
import * as webpush from "jsr:@negrel/webpush@0.5.0";

const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
const egal = (a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`attendu ${JSON.stringify(b)}, obtenu ${JSON.stringify(a)}`); };

Deno.test("Web Push : chiffrement aes128gcm déchiffrable et signature VAPID valide", async () => {
  const S = crypto.subtle;
  // clés VAPID comme dans le script d'installation (export JSON puis import par la fonction)
  const vapid = await webpush.importVapidKeys(await webpush.exportVapidKeys(await webpush.generateVapidKeys({ extractable: true })));
  // le « téléphone » : sa paire ECDH et son secret d'authentification
  const ua = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const uaPub = new Uint8Array(await S.exportKey("raw", ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));

  let recu: { headers: Headers; body: Uint8Array } | null = null;
  const srv = Deno.serve({ port: 0, onListen() {} }, async (req) => { recu = { headers: req.headers, body: new Uint8Array(await req.arrayBuffer()) }; return new Response(null, { status: 201 }); });
  const endpoint = `http://localhost:${(srv.addr as Deno.NetAddr).port}/push/abc`;
  const message = { titre: "✅ Béchamel (500 g) faite à 10:42 · midi 5/12", corps: "midi · mardi 1er", url: "./#/service/2026-12-01-1" };
  const as = await webpush.ApplicationServer.new({ contactInformation: "mailto:test@example.invalid", vapidKeys: vapid });
  await as.subscribe({ endpoint, keys: { p256dh: b64u(uaPub), auth: b64u(auth) } }).pushTextMessage(JSON.stringify(message), { ttl: 21600, urgency: webpush.Urgency.High });
  await srv.shutdown();
  const r = recu as unknown as { headers: Headers; body: Uint8Array };

  egal(r.headers.get("content-encoding"), "aes128gcm");
  egal(r.headers.get("ttl"), "21600");
  egal(r.headers.get("urgency"), "high");

  // --- déchiffrement côté téléphone (RFC 8291) ---
  const b = r.body, salt = b.slice(0, 16), idlen = b[20], asPub = b.slice(21, 21 + idlen), chiffre = b.slice(21 + idlen);
  const asKey = await S.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = await S.deriveBits({ name: "ECDH", public: asKey }, ua.privateKey, 256);
  const hkdf = async (sel: Uint8Array, ikm: ArrayBuffer | Uint8Array, info: Uint8Array, bits: number) =>
    new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sel, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), bits));
  const te = new TextEncoder();
  const keyInfo = new Uint8Array([...te.encode("WebPush: info\0"), ...uaPub, ...asPub]);
  const ikm = await hkdf(auth, ecdh, keyInfo, 256);
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 96);
  const clair = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), chiffre));
  let fin = clair.length - 1; while (clair[fin] === 0) fin--; // retire le bourrage ; délimiteur 0x02 = dernier enregistrement
  egal(clair[fin], 2);
  egal(JSON.parse(new TextDecoder().decode(clair.slice(0, fin))), message);

  // --- signature VAPID ---
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(r.headers.get("authorization") ?? "");
  if (!m) throw new Error("en-tête VAPID absent");
  const [h, p, sig] = m[1].split(".");
  const charge = JSON.parse(new TextDecoder().decode(deb64u(p)));
  egal(charge.aud, new URL(endpoint).origin);
  if (charge.exp * 1000 < Date.now() || charge.exp * 1000 > Date.now() + 24 * 3600e3) throw new Error("exp invalide");
  const pub = await S.importKey("raw", deb64u(m[2]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const ok = await S.verify({ name: "ECDSA", hash: "SHA-256" }, pub, deb64u(sig), te.encode(h + "." + p));
  egal(ok, true);
});
