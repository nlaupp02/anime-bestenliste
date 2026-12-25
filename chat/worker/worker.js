// Anime-Chat: kleiner Cloudflare-Dienst, der nur verschlüsselte Pakete weiterreicht und aufbewahrt.
// Er kennt keine Namen und keine Inhalte:
//  - Ein Gespräch ist ein „Raum“ mit einer zufällig aussehenden Nummer (43 Zeichen), die nur die zwei Handys ausrechnen können.
//    Wer die Nummer nicht kennt, kommt nicht hinein. Für Räume gibt es keine Anmeldung, also auch keinen Namen am Paket.
//  - Nachrichten und Fotos kommen schon verschlüsselt und auf feste Größen aufgefüllt an.
//  - Nur für wenige Dinge wird die Firebase-Anmeldung geprüft: den öffentlichen Schlüssel eines Kontos ablegen,
//    die mit der PIN gesicherte Schlüssel-Kopie (mit Sperre nach 10 falschen Versuchen) und den „Pass“ fürs Hochladen.
//  - Fotos, Videos und Dateien hochladen geht nur mit einem Pass (V523). Den bekommt nur, wer in der App angemeldet ist
//    und dort mindestens einen Freund hat. Im Pass steht kein Konto, nur bis wann er gilt – so weiß der Dienst beim Hochladen nicht, wer es ist.
// Es wird nichts mitgeschrieben (keine Logs).

const VER = 1;
const MAX_MSG = 65536;                 // größtes Nachrichten-Paket (Bytes)
const MAX_BLOB = 100 * 1048576;        // größtes Foto/Video/Datei-Paket (mehr nimmt Cloudflare im kostenlosen Tarif pro Anfrage nicht an)
const MAX_ROOM_MSGS = 1000000;         // Pakete je Raum (Nachrichten, Reaktionen …; eine Million sind höchstens etwa 0,5 GB)
const MAX_ROOM_DAY = 30 * 1048576;     // Nachrichten-Bytes je Raum und Tag
const MAX_ROOM_BLOB = 15 * 1073741824; // Fotos, Videos und Dateien je Raum (15 GB – bei 4 Chats genau die 60 GB in R2)
const DAY_ROOMS = 60;                  // neue Räume je Internet-Anschluss und Tag
// V581: Glocke (Mitteilung, sobald es zu einem Titel Neues über die nächste Staffel gibt). Die Ereignisse schreibt der tägliche News-Lauf
// bei GitHub in news.json (e); der Dienst schaut regelmäßig nach und schickt jedes Ereignis einmal an die Geräte mit Glocke an diesem Titel.
const NEWS_URL = "https://raw.githubusercontent.com/nlaupp02/anime-bestenliste/main/news.json";
const WATCH_EVERY = 60 * 60e3;          // so oft schaut der Dienst nach (nur solange irgendein Gerät eine Glocke an hat)
const WATCH_MAX = 2000, WATCH_KEYS = 500, DAY_WATCH = 200; // Geräte insgesamt, Titel je Gerät, Anmeldungen je Internet-Anschluss und Tag
// V600: „noch einmal schicken“ – ein Gerät holt sich die letzte Meldung zu einem Titel mit Glocke selbst noch einmal. Sie geht nur an dieses
// Gerät (seine Kennung ist der Schlüssel), alle anderen bekommen nichts. Höchstens alle 20 Sekunden je Gerät und 30-mal je Anschluss und Tag.
const AGAIN_WAIT = 20e3, DAY_AGAIN = 30;
const DAY_BLOB = 2 * 1073741824;       // hochgeladene Bytes je Internet-Anschluss und Tag
const R2_MAX = 60e9;                   // R2: bis 10 GB kostenlos, darüber ca. 0,015–0,0185 $ je GB und Monat. Bei 60 GB höchstens knapp 1 € im Monat (mit MwSt.) – danach in den eingebauten Speicher
const R2_SUM = "~r2-gesamt";           // Zähler für alles, was in R2 liegt (kein gültiger Name für einen Anschluss, von außen nicht erreichbar)
const FILES_MAX = 3e9;                 // Fotos im eingebauten Speicher (5 GB, teilen sich ihn mit den Nachrichten): höchstens 3 GB, damit Text immer weitergeht
const FILES_SUM = "~files-gesamt";     // Zähler dafür (Fotos von vor diesem Zähler sind nicht mitgezählt – es waren nur wenige)
const PIN_TRIES = 10, PIN_LOCK = 24 * 3600 * 1000;
const CHUNK = 1048576;                 // Fotos liegen in Stücken von 1 MB
const MAX_SUBS = 6;                    // Geräte mit Mitteilungen je Raum
const PUSH_HOSTS = /^https:\/\/([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)\/|^https:\/\/fcm\.googleapis\.com\//; // nur echte Mitteilungs-Dienste (Apple, Google, Mozilla, Microsoft)
const GIF_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(klipy\.com|klipy\.co|giphy\.com)\//; // nur von hier werden GIFs geholt
const GIF_MAX = 8 * 1048576;           // größtes GIF, das durchgereicht wird
let GIF_NOTES = 0;                     // gemerkte Fehler seit dem Start dieser Instanz (gedeckelt, damit sich damit nichts überfluten lässt)
const GIF_SEND = 2.5e6;                // bis zu dieser Größe wird die schärfere Fassung zum Senden angeboten, darüber die kleinere
const DAY_GIF_Q = 1500, DAY_GIF_F = 6000; // GIF-Suchen und GIF-Bilder je Internet-Anschluss und Tag
const PASS_FROM = Date.UTC(2026, 11, 16);  // ab dem 16.12.2026 braucht Hochladen einen Pass – bis dahin dürfen ältere App-Versionen noch ohne (Übergang)
const PASS_TTL = 12 * 3600;              // ein Pass gilt 12 Stunden (in Sekunden)
const DAY_PASS = 300;                    // Pässe je Internet-Anschluss und Tag (jeder kostet eine Abfrage bei Firebase)
const RE_ROOM = /^[A-Za-z0-9_-]{43}$/, RE_ID = /^[A-Za-z0-9_-]{16,32}$/, RE_UID = /^[A-Za-z0-9:_-]{1,128}$/;

const cors = (req, env) => {
  const o = req.headers.get("origin") || "", allow = (env.ORIGINS || "*").split(",").map(s => s.trim());
  const ok = allow.includes("*") || allow.includes(o) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  return { "access-control-allow-origin": ok ? (allow.includes("*") ? "*" : o) : "null", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS", "access-control-allow-headers": "authorization,content-type,x-eph,x-push,x-side,x-pass", "access-control-max-age": "86400", "vary": "origin", "cache-control": "no-store", "x-content-type-options": "nosniff" };
};
const json = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { "content-type": "application/json", ...h } });
const b64 = u => { let s = ""; const a = new Uint8Array(u); for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const ub = u => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); // Base64 für Adressen (ohne + / =)
const b64u = s => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
const day = () => Math.floor(Date.now() / 864e5);
const sha = async t => b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))).replace(/[+/=]/g, "").slice(0, 32);

// ---- Firebase-Anmeldung prüfen (nur für Schlüssel und PIN-Sicherung) ----
let jwks = null, jwksAt = 0;
async function fbKeys(env, fresh) {
  if (env.FB_JWKS_JSON) return JSON.parse(env.FB_JWKS_JSON).keys; // nur für die Tests
  if (jwks && Date.now() - jwksAt < (fresh ? 60e3 : 3600e3)) return jwks; // Google wechselt die Schlüssel ab und zu: bei unbekannter Kennung neu holen (höchstens einmal pro Minute)
  const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  if (!r.ok) throw new Error("jwks");
  jwks = (await r.json()).keys; jwksAt = Date.now(); return jwks;
}
async function fbUser(req, env) {
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(req.headers.get("authorization") || "");
  if (!m) return null;
  try {
    const dec = s => JSON.parse(new TextDecoder().decode(b64u(s))), h = dec(m[1]), c = dec(m[2]), now = Date.now() / 1000;
    if (h.alg !== "RS256" || !h.kid) return null;
    if (c.aud !== env.FB_PROJECT || c.iss !== "https://securetoken.google.com/" + env.FB_PROJECT) return null;
    if (!(c.exp > now) || !(c.iat <= now + 300) || !c.sub || typeof c.sub !== "string" || !RE_UID.test(c.sub)) return null;
    const k = (await fbKeys(env)).find(x => x.kid === h.kid) || (await fbKeys(env, true)).find(x => x.kid === h.kid); if (!k) return null;
    const key = await crypto.subtle.importKey("jwk", { kty: k.kty, n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64u(m[3]), new TextEncoder().encode(m[1] + "." + m[2]));
    return ok ? c.sub : null;
  } catch (e) { return null; }
}

// ---- Pass fürs Hochladen (V523) ----
// Hat das Konto mindestens einen Freund? Gefragt wird Firebase mit der Anmeldung des Nutzers selbst (er darf seine eigene Freundesliste lesen).
// true / false, null = Firebase hat nicht geantwortet
async function hasFriend(env, uid, tok) {
  if (env.FB_FRIENDS_JSON) return (JSON.parse(env.FB_FRIENDS_JSON)[uid] || 0) > 0; // nur für die Tests
  try {
    const r = await fetch("https://firestore.googleapis.com/v1/projects/" + env.FB_PROJECT + "/databases/(default)/documents/friends/" + encodeURIComponent(uid) + "/list?pageSize=1&mask.fieldPaths=at", { headers: { authorization: "Bearer " + tok } });
    if (!r.ok) return r.status === 403 || r.status === 404 ? false : null;
    const j = await r.json(); return Array.isArray(j.documents) && j.documents.length > 0;
  } catch (e) { return null; }
}
// Geheimer Schlüssel für die Pässe: wird einmal zufällig erzeugt und bleibt im Speicher des Dienstes (nie nach außen)
let passKey = null;
async function passSecret(env) {
  if (passKey) return passKey;
  const { k } = await (await env.QUOTA.get(env.QUOTA.idFromName("~pass-key")).fetch("https://do/secret")).json();
  passKey = await crypto.subtle.importKey("raw", b64u(k), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return passKey;
}
const passMsg = exp => new TextEncoder().encode("pass|" + exp);
async function passMake(env) { const exp = Math.floor(Date.now() / 1000) + PASS_TTL; return exp + "." + ub(await crypto.subtle.sign("HMAC", await passSecret(env), passMsg(exp))); }
async function passOk(env, p) {
  const m = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(p || ""), now = Date.now() / 1000;
  if (!m || +m[1] < now || +m[1] > now + PASS_TTL + 60) return false;
  try { return await crypto.subtle.verify("HMAC", await passSecret(env), b64u(m[2]), passMsg(m[1])); } catch (e) { return false; }
}
const passNeeded = env => Date.now() >= (env.PASS_FROM != null ? +env.PASS_FROM : PASS_FROM);

export default {
  async fetch(req, env) {
    const H = cors(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: H });
    const wrap = r => { if (r.status === 101) return r; const h = new Headers(r.headers); for (const k in H) h.set(k, H[k]); return new Response(r.body, { status: r.status, headers: h }); };
    try { return wrap(await route(req, env)); } catch (e) { return wrap(json({ err: "server" }, 500)); }
  }
};

async function route(req, env) {
  const u = new URL(req.url), p = u.pathname.split("/").filter(Boolean), M = req.method;
  if (p[0] !== "v" + VER) return json({ err: "not found" }, 404);
  if (p[1] === "ping") return json({ ok: true, v: VER });
  if (p[1] === "push" && p[2] === "key" && M === "GET") return env.PUSH.get(env.PUSH.idFromName("v1")).fetch("https://do/key"); // öffentlicher Schlüssel für Mitteilungen
  // V581: Glocke – je Gerät die Titel mit Glocke (ohne Anmeldung; die Kennung des Geräts ist der Schlüssel, wie bei den Räumen)
  if (p[1] === "w" && RE_ID.test(p[2] || "") && !p[3] && (M === "PUT" || M === "DELETE")) {
    const push = env.PUSH.get(env.PUSH.idFromName("v1"));
    if (M === "DELETE") return push.fetch("https://do/w?id=" + p[2], { method: "DELETE" });
    const body = await req.text(); if (body.length > 40000) return json({ err: "too big" }, 413);
    const ip = await sha((req.headers.get("cf-connecting-ip") || "local") + "|" + day());
    const q = await env.QUOTA.get(env.QUOTA.idFromName(ip)).fetch("https://do/use?k=w&n=1&max=" + DAY_WATCH);
    if (q.status !== 200) return json({ err: "quota" }, 429);
    return push.fetch("https://do/w?id=" + p[2], { method: "PUT", body });
  }
  if (p[1] === "w" && RE_ID.test(p[2] || "") && p[3] === "again" && !p[4] && M === "POST") { // V600
    const body = await req.text(); if (body.length > 600) return json({ err: "too big" }, 413);
    const ip = await sha((req.headers.get("cf-connecting-ip") || "local") + "|" + day());
    const q = await env.QUOTA.get(env.QUOTA.idFromName(ip)).fetch("https://do/use?k=wa&n=1&max=" + DAY_AGAIN);
    if (q.status !== 200) return json({ err: "quota" }, 429);
    return env.PUSH.get(env.PUSH.idFromName("v1")).fetch("https://do/w-again?id=" + p[2], { method: "POST", body });
  }
  if (p[1] === "w-run" && env.PUSH_TEST && M === "POST") return env.PUSH.get(env.PUSH.idFromName("v1")).fetch("https://do/w-run", { method: "POST" }); // nur in den Tests
  // ---- Räume: ohne Anmeldung, die Raum-Nummer ist der Schlüssel zur Tür ----
  if (p[1] === "r" && RE_ROOM.test(p[2] || "")) {
    const room = env.ROOM.get(env.ROOM.idFromName(p[2])), ip = await sha((req.headers.get("cf-connecting-ip") || "local") + "|" + day());
    if (p[3] === "b") {
      if (!RE_ID.test(p[4] || "")) return json({ err: "id" }, 400);
      // Mit R2 (BLOBS): neue Fotos kommen nach R2, solange dort weniger als R2_MAX liegt, sonst in den eingebauten Speicher (FILES).
      // Fotos von vor R2 liegen weiter in FILES. Beim Holen und Löschen wird deshalb zuerst R2 und dann FILES gefragt.
      const key = "r/" + p[2] + "/" + p[4], r2 = env.BLOBS || null, files = env.FILES.get(env.FILES.idFromName(key));
      const count = d => room.fetch("https://do/blob?d=" + d + "&ip=" + ip, { method: "POST" });
      const sum = (n, max, which) => env.QUOTA.get(env.QUOTA.idFromName(which || R2_SUM)).fetch("https://do/sum?n=" + n + "&max=" + (max || 0), { method: "POST" });
      if (M === "GET") {
        if (r2) { const o = await r2.get(key); if (o) return new Response(o.body, { headers: { "content-type": "application/octet-stream", "content-length": String(o.size) } }); }
        return files.fetch("https://do/");
      }
      if (M === "DELETE") {
        let n = 0, inR2 = false;
        if (r2) { const o = await r2.head(key); if (o) { n = o.size; inR2 = true; await r2.delete(key); await sum(-n); } }
        if (!inR2) { n = (await (await files.fetch("https://do/", { method: "DELETE" })).json()).size || 0; if (n) await sum(-n, 0, FILES_SUM); }
        if (n) await count(-n);
        return json({ ok: true });
      }
      if (M === "PUT") {
        const n = +(req.headers.get("content-length") || 0);
        if (!n || n > MAX_BLOB) return json({ err: "size" }, 413);
        if (passNeeded(env) && !(await passOk(env, req.headers.get("x-pass")))) return json({ err: "pass" }, 401); // V523: nur mit Pass aus der App
        if ((r2 && await r2.head(key)) || (await files.fetch("https://do/", { method: "HEAD" })).status === 200) return json({ err: "exists" }, 409); // nichts überschreiben, auch keine alten Fotos
        const q = await env.QUOTA.get(env.QUOTA.idFromName(ip)).fetch("https://do/use?k=blob&n=" + n + "&max=" + DAY_BLOB);
        if (q.status !== 200) return json({ err: "quota" }, 429);
        const a = await count(n);
        if (a.status !== 200) return json({ err: a.status === 429 ? "quota" : "full" }, a.status);
        const inR2 = !!r2 && (await sum(n, +env.R2_MAX || R2_MAX)).status === 200; // Platz in R2 vormerken – ist R2 voll, geht das Foto in den eingebauten Speicher
        if (!inR2 && (await sum(n, +env.FILES_MAX || FILES_MAX, FILES_SUM)).status !== 200) { await count(-n); return json({ err: "full" }, 507); } // dort nur bis FILES_MAX: der Rest bleibt für Nachrichten
        let ok = false;
        try {
          if (inR2) { const o = await r2.put(key, req.body); ok = !!o && o.size === n; if (o && !ok) await r2.delete(key); }
          else ok = (await files.fetch("https://do/?n=" + n, { method: "PUT", body: req.body })).status === 200;
        } catch (e) { ok = false; }
        if (!ok) { await count(-n); await sum(-n, 0, inR2 ? R2_SUM : FILES_SUM); return json({ err: "size" }, 400); }
        return json({ ok: true });
      }
      return json({ err: "method" }, 405);
    }
    if (p[3] === "s" && M === "GET") return room.fetch("https://do/s"); // Speicher-Anzeige in der Chat-Info
    if (p[3] === "p" && RE_ID.test(p[4] || "") && (M === "PUT" || M === "DELETE")) return room.fetch(new Request("https://do/p/" + p[4] + "?ip=" + ip, { method: M, headers: { "content-type": "application/json" }, body: M === "PUT" ? await req.text() : undefined })); // Gerät für Mitteilungen an- oder abmelden
    if (p[3] === "ws" || p[3] === "m") { const h = new Headers(req.headers); h.set("x-ip", ip); h.set("x-room", p[2]); return room.fetch(new Request("https://do/" + p[3] + u.search, { method: M, headers: h, body: M === "POST" ? req.body : undefined })); }
    return json({ err: "not found" }, 404);
  }
  // ---- öffentlicher Schlüssel eines Kontos ----
  if (p[1] === "key" && M === "GET" && RE_UID.test(p[2] || "")) return env.USER.get(env.USER.idFromName(p[2])).fetch("https://do/key");
  // ---- GIF-Suche: läuft über diesen Dienst, damit der Anbieter nicht sieht, wer sucht. Der Schlüssel liegt nur hier (KLIPY_KEY oder GIPHY_KEY). ----
  if (p[1] === "gif" && M === "GET") {
    const by = gifBy(env), ip = await sha((req.headers.get("cf-connecting-ip") || "local") + "|" + day());
    const use = async (k, max) => (await env.QUOTA.get(env.QUOTA.idFromName(ip)).fetch("https://do/use?k=" + k + "&n=1&max=" + max)).status === 200;
    if (p[2] === "ok") { // ist die Suche eingerichtet? Mit ?probe=1: einmal beim Anbieter nachsehen, ob Ergebnisse kommen (ohne Inhalte zurückzugeben)
      if (!by || u.searchParams.get("probe") !== "1") return json({ on: !!by, by });
      if (!(await use("gifp", 40))) return json({ err: "quota" }, 429);
      try {
        const r = await gifList(env, (u.searchParams.get("q") || "").slice(0, 60), 1, true), x = r.items[0], short = a => { try { const z = new URL(a); return z.hostname + z.pathname.replace(/^.*?(\.[a-z0-9]+)?$/i, "/…$1"); } catch (e) { return ""; } };
        const get = []; // lassen sich Vorschau und GIF der ersten Einträge holen? (nur Status, Art und Größe)
        for (const it of r.items.slice(0, 2)) for (const k of ["j", "p", "u", "a"]) { if (!it[k]) continue; const g = await gifGet(it[k]); get.push({ k, ok: !g.err, ...g.d }); }
        const med = a => { const s = a.filter(n => n > 0).sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };
        let log = []; try { log = ((await (await env.QUOTA.get(env.QUOTA.idFromName("giflog")).fetch("https://do/log")).json()).log || []).map(e => ({ ...e, t: undefined, vor: Math.round((Date.now() - e.t) / 6e4) + " min" })); } catch (e) {}
        return json({ on: true, by, n: r.items.length, more: r.more, sample: x ? { pw: x.pw, ph: x.ph, w: x.w, h: x.h, s: x.s, p: short(x.p), u: short(x.u), a: x.a ? short(x.a) : "", as: x.as || 0, aw: x.aw || 0, j: x.j ? short(x.j) : "" } : null, shape: r.shape, keys: r.keys, get, medS: med(r.items.map(i => i.s)), maxS: Math.max(0, ...r.items.map(i => i.s || 0)), medW: med(r.items.map(i => i.w)), medA: med(r.items.map(i => i.as || 0)), maxA: Math.max(0, ...r.items.map(i => i.as || 0)), nA: r.items.filter(i => i.a).length, log });
      }
      catch (e) { const m = String(e && e.message || ""); return json({ on: true, by, err: /^(klipy|giphy) \d{3}$/.test(m) ? m : "netz" }, 502); } // nie die Adresse mit dem Schlüssel zurückgeben
    }
    if (!by) return json({ err: "off" }, 404);
    // Schlägt das Durchreichen fehl, wird nur der Grund gemerkt (ohne Adresse, ohne Nutzer; nach einem Tag weg): so lässt sich mit ?probe=1 sehen, woran es lag
    const note = (why, d) => GIF_NOTES++ > 60 ? null : env.QUOTA.get(env.QUOTA.idFromName("giflog")).fetch("https://do/log", { method: "POST", body: JSON.stringify({ t: Date.now(), why, ...(d || {}) }) }).catch(() => {});
    if (!(await fbUser(req, env))) { if (p[2] === "f") await note("auth"); return json({ err: "auth" }, 401); } // nur angemeldete Nutzer der App
    if (p[2] === "f") { // ein GIF (oder dessen Vorschau) durchreichen
      const src = u.searchParams.get("u") || ""; if (src.length > 700 || !GIF_HOSTS.test(src)) { await note("bad"); return json({ err: "bad" }, 400); }
      if (!(await use("giff", DAY_GIF_F))) { await note("quota"); return json({ err: "quota" }, 429); }
      let g; try { g = await gifGet(src, true); } catch (e) { g = { err: "up", code: 502, d: { why: "fehler" } }; }
      if (g.err) { await note(g.d.why || g.err, { st: g.d.st, ty: g.d.ty, len: g.d.len, hops: g.d.hops, f: (src.match(/\.([a-z0-9]{2,5})(\?|$)/i) || [])[1] || "" }); return json({ err: g.err, why: g.d.why || "" }, g.code); }
      return new Response(g.body || g.buf, { headers: g.body ? { "content-type": g.ty, "content-length": String(g.d.len) } : { "content-type": g.ty } });
    }
    if (!p[2]) {
      if (!(await use("gifq", DAY_GIF_Q))) return json({ err: "quota" }, 429);
      const q = (u.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 60), page = Math.max(1, Math.min(20, Math.floor(+u.searchParams.get("page") || 1)));
      try { const r = await gifList(env, q, page); return json({ by, items: r.items, more: r.more }); } catch (e) { return json({ err: "up" }, 502); }
    }
    return json({ err: "not found" }, 404);
  }
  // ---- ab hier nur mit Firebase-Anmeldung ----
  if (p[1] === "pass") { // V523: Pass fürs Hochladen – nur für angemeldete Konten mit mindestens einem Freund
    // Zum Prüfen: wie oft gab es in den letzten 24 Stunden einen Pass und warum nicht (nur Zahlen, nichts über Personen)
    const stat = env.QUOTA.get(env.QUOTA.idFromName("~pass-stat")), tally = k => stat.fetch("https://do/use?k=" + k + "&n=1&max=1000000").catch(() => {});
    if (M === "GET") return json({ need: passNeeded(env), from: new Date(env.PASS_FROM != null ? +env.PASS_FROM : PASS_FROM).toISOString().slice(0, 10), last24h: await (await stat.fetch("https://do/all")).json() });
    if (M !== "POST") return json({ err: "method" }, 405);
    const uid = await fbUser(req, env); if (!uid) { await tally("auth"); return json({ err: "auth" }, 401); }
    const ip = await sha((req.headers.get("cf-connecting-ip") || "local") + "|" + day());
    if ((await env.QUOTA.get(env.QUOTA.idFromName(ip)).fetch("https://do/use?k=pass&n=1&max=" + DAY_PASS)).status !== 200) { await tally("quota"); return json({ err: "quota" }, 429); }
    const f = await hasFriend(env, uid, (req.headers.get("authorization") || "").slice(7));
    if (f === null) { await tally("check"); return json({ err: "check" }, 503); }
    if (!f) { await tally("friend"); return json({ err: "friend" }, 403); }
    await tally("ok");
    return json({ pass: await passMake(env), ttl: PASS_TTL });
  }
  if (p[1] === "key" || p[1] === "bk") {
    const uid = await fbUser(req, env); if (!uid) return json({ err: "auth" }, 401);
    return env.USER.get(env.USER.idFromName(uid)).fetch(new Request("https://do/" + p[1] + (p[2] ? "/" + p[2] : ""), { method: M, headers: { "content-type": "application/json" }, body: M === "GET" ? undefined : await req.text() }));
  }
  return json({ err: "not found" }, 404);
}

// ===== GIF-Suche bei Klipy oder GIPHY =====
// Holt ein Bild beim Anbieter. Weiterleitungen werden einzeln geprüft: auch das Ziel muss beim Anbieter liegen (sonst ließe sich der Dienst auf fremde Adressen schicken).
// Liefert { buf, ty } (oder mit pass = true { body, ty }) oder { err, code }; d sagt für die Prüfung, woran es lag (ohne Adressen).
async function gifGet(src, pass) {
  const d = { hops: 0, st: 0, ty: "", len: 0, host: "", why: "" };
  let r = null, cur = src;
  try {
    for (let hop = 0; hop < 3 && !r; hop++) {
      try { d.host = new URL(cur).hostname; } catch (e) {}
      const x = await fetch(cur, { redirect: "manual", headers: { accept: /\.gif(\?|$)/i.test(cur) ? "image/gif" : "image/*" } });
      d.st = x.status;
      if (x.status >= 300 && x.status < 400) { d.hops++; const loc = x.headers.get("location"); try { cur = loc ? new URL(loc, cur).href : ""; } catch (e) { cur = ""; } if (!cur || cur.length > 700 || !GIF_HOSTS.test(cur)) { try { d.host = cur ? new URL(cur).hostname : ""; } catch (e) {} d.why = "ziel"; return { err: "up", code: 502, d }; } }
      else r = x;
    }
  } catch (e) { d.why = "netz"; return { err: "up", code: 502, d }; }
  if (!r) { d.why = "kreis"; return { err: "up", code: 502, d }; }
  const ty = (r.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  d.ty = ty.slice(0, 40); d.len = +r.headers.get("content-length") || 0;
  if (!r.ok) { d.why = "status"; return { err: "up", code: 502, d }; }
  if (!/^image\/(gif|webp|jpeg|png)$/.test(ty)) { d.why = "typ"; return { err: "up", code: 502, d }; }
  if (d.len > GIF_MAX) { d.why = "gross"; return { err: "big", code: 413, d }; }
  if (pass && d.len > 0 && !r.headers.get("content-encoding") && r.body) return { body: r.body, ty, d }; // Größe steht fest: direkt weiterreichen (schneller, braucht keinen Speicher)
  const buf = await r.arrayBuffer(); d.len = buf.byteLength;
  if (buf.byteLength > GIF_MAX) { d.why = "gross"; return { err: "big", code: 413, d }; }
  return { buf, ty, d };
}
// Welcher Anbieter? Liegt ein GIPHY-Schlüssel da, gilt der, sonst Klipy. Ohne Schlüssel gibt es keine GIF-Suche.
const gifBy = env => env.GIPHY_KEY ? "giphy" : env.KLIPY_KEY ? "klipy" : "";
// Liefert { items: [{ id, t: Titel, p: Vorschau, pw, ph, u: GIF zum Senden, w, h, s: Bytes }], more }
async function gifList(env, q, page, dbg) {
  if (gifBy(env) === "giphy") {
    const u = new URL("https://api.giphy.com/v1/gifs/" + (q ? "search" : "trending"));
    u.searchParams.set("api_key", env.GIPHY_KEY); if (q) { u.searchParams.set("q", q); u.searchParams.set("lang", "de"); }
    u.searchParams.set("limit", "24"); u.searchParams.set("offset", String((page - 1) * 24)); u.searchParams.set("rating", "pg-13");
    const r = await fetch(u, { headers: { accept: "application/json" } }); if (!r.ok) throw new Error("giphy " + r.status);
    const j = await r.json(), L = Array.isArray(j && j.data) ? j.data : [], pg = (j && j.pagination) || {};
    return { items: L.map(gifGiphy).filter(Boolean), more: (+pg.offset || 0) + (+pg.count || L.length) < (+pg.total_count || 0) };
  }
  const u = new URL("https://api.klipy.com/api/v1/" + encodeURIComponent(env.KLIPY_KEY) + "/gifs/" + (q ? "search" : "trending"));
  if (q) u.searchParams.set("q", q);
  u.searchParams.set("page", String(page)); u.searchParams.set("per_page", "24"); u.searchParams.set("locale", "de"); u.searchParams.set("content_filter", "medium"); u.searchParams.set("format_filter", "gif,webp,jpg");
  const r = await fetch(u, { headers: { accept: "application/json" } }); if (!r.ok) throw new Error("klipy " + r.status);
  const j = await r.json(), d = j && j.data, L = d && Array.isArray(d.data) ? d.data : Array.isArray(d) ? d : [];
  const out = { items: L.map(gifKlipy).filter(Boolean), more: !!(d && d.has_next) };
  if (dbg) { const it = L.find(x => x && x.type !== "ad"); out.shape = gifShape(it); out.keys = it && typeof it === "object" ? Object.keys(it).slice(0, 20) : []; } // nur für die Prüfung: welche Größen und Formate es gibt (ohne Adressen)
  return out;
}
const gifNum = (v, f) => { const n = Math.round(+v); return n > 0 && n < 100000 ? n : f; };
function gifGiphy(it) {
  const im = it && it.images; if (!im || typeof im !== "object") return null;
  const pick = (...names) => { for (const n of names) { const x = im[n]; if (x && typeof x.url === "string" && x.url.length < 600 && GIF_HOSTS.test(x.url)) return x; } return null; };
  const pv = pick("fixed_width_small", "fixed_width_downsampled", "fixed_width", "preview_gif"), full = pick("downsized", "fixed_width", "downsized_medium", "original");
  if (!pv || !full) return null;
  return { id: String(it.id || "").slice(0, 64), t: String(it.title || "").slice(0, 80), p: pv.url, pw: gifNum(pv.width, 100), ph: gifNum(pv.height, 100), u: full.url, w: gifNum(full.width, 200), h: gifNum(full.height, 200), s: +full.size || 0 };
}
// Für die Prüfung: Pfad, Maße und Größe aller Dateien eines Eintrags, z. B. "hd.gif 498×280 3100000"
function gifShape(it) {
  const out = [];
  const walk = (o, path, depth) => {
    if (!o || typeof o !== "object" || depth > 5 || out.length > 40) return;
    if (typeof o.url === "string") { let h = ""; try { h = new URL(o.url).hostname; } catch (e) {} out.push(path.join(".") + " " + (+o.width || 0) + "×" + (+o.height || 0) + " " + (+o.size || 0) + " " + h); return; }
    for (const k in o) walk(o[k], path.concat(String(k).toLowerCase().slice(0, 16)), depth + 1);
  };
  if (it && typeof it === "object") walk(it.file || it.files || it, [], 0);
  return out;
}
// Klipy legt die Dateien verschachtelt nach Größe (hd, md, sm, xs) und Format (gif, webp, jpg, mp4) ab. Hier wird tolerant gelesen: alles mit einer Adresse zählt.
function gifKlipy(it) {
  if (!it || typeof it !== "object" || it.type === "ad") return null;
  const found = [];
  const walk = (o, path, depth) => {
    if (!o || typeof o !== "object" || depth > 5) return;
    if (typeof o.url === "string") { if (o.url.length < 600 && GIF_HOSTS.test(o.url)) found.push({ path, url: o.url, w: +o.width || 0, h: +o.height || 0, s: +o.size || 0 }); return; }
    for (const k in o) walk(o[k], path.concat(String(k).toLowerCase()), depth + 1);
  };
  walk(it.file || it.files || it, [], 0);
  const fmt = f => f.path.includes("gif") || /\.gif(\?|$)/i.test(f.url) ? "gif" : f.path.includes("webp") || /\.webp(\?|$)/i.test(f.url) ? "webp" : f.path.includes("jpg") || /\.jpe?g(\?|$)/i.test(f.url) ? "jpg" : "";
  const size = f => ["xs", "sm", "md", "hd"].find(z => f.path.includes(z)) || "";
  const best = (fmts, sizes) => { for (const z of sizes) for (const m of fmts) { const x = found.find(f => fmt(f) === m && size(f) === z); if (x) return x; } for (const m of fmts) { const x = found.find(f => fmt(f) === m); if (x) return x; } return null; };
  const at = (m, z) => found.find(f => fmt(f) === m && size(f) === z) || null;
  // GIF zum Senden: die mittlere Größe, solange sie klein genug ist – sonst die kleine (große GIFs brauchen lange und viel Platz)
  let full = at("gif", "md"); if (!full || full.s > GIF_SEND) full = at("gif", "sm") || full || best(["gif"], ["hd", "xs"]); if (!full) return null;
  const pv = best(["webp", "gif", "jpg"], ["sm", "xs", "md"]) || full;
  const out = { id: String(it.slug || it.id || "").slice(0, 64), t: String(it.title || "").slice(0, 80), p: pv.url, pw: gifNum(pv.w, 100), ph: gifNum(pv.h, 100), u: full.url, w: gifNum(full.w, 200), h: gifNum(full.h, 200), s: full.s };
  // Dasselbe als bewegtes WebP: gleiche Schärfe bei einem Bruchteil der Größe. Die kleinste der beiden großen Fassungen; sind beide zu groß, die kleine.
  let an = [at("webp", "hd"), at("webp", "md")].filter(f => f && f.s > 0 && f.s <= GIF_SEND).sort((x, y) => x.s - y.s)[0] || null; if (!an && size(full) === "sm") an = at("webp", "sm"); // nur wenn auch das GIF schon die kleine Fassung ist
  if (an) { out.a = an.url; out.aw = gifNum(an.w, 200); out.ah = gifNum(an.h, 200); out.as = an.s; }
  const still = best(["jpg"], ["sm", "md", "xs"]); if (still && fmt(still) === "jpg") out.j = still.url; // stehendes Bild für den schnellen ersten Aufbau der Liste
  return out;
}

// ===== Ein Raum: Liste verschlüsselter Pakete + Live-Verbindung =====
// Live-Verbindung, vom Handy:   [0 = speichern | 1 = nur weiterreichen][4 Bytes Marke][Paket]
// Live-Verbindung, zum Handy:   [0][8 Bytes Nummer][Paket]  oder  Bestätigung [1][4 Bytes Marke][8 Bytes Nummer][Fehler: 0 = keiner]
export class Room {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS m (s INTEGER PRIMARY KEY AUTOINCREMENT, d BLOB NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS p (id TEXT PRIMARY KEY, side INTEGER NOT NULL, sub TEXT NOT NULL, t INTEGER NOT NULL)"); // Geräte, die eine Mitteilung bekommen sollen
    try { ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); } catch (e) {} // hält die Verbindung wach, ohne den Raum zu wecken
  }
  meta(k) { const r = this.sql.exec("SELECT v FROM meta WHERE k = ?", k).toArray(); return r.length ? r[0].v : 0; }
  setMeta(k, v) { this.sql.exec("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v); }
  // Neuer Raum: zählt gegen das Tages-Limit des Anschlusses (sonst könnte jemand beliebig viele Räume anlegen)
  async fresh(ip) {
    if (this.meta("on")) return true;
    const q = await this.env.QUOTA.get(this.env.QUOTA.idFromName(ip)).fetch("https://do/use?k=room&n=1&max=" + DAY_ROOMS);
    if (q.status !== 200) return false;
    this.setMeta("on", 1); return true;
  }
  // Mitteilung an die Geräte der anderen Seite – nur wenn dort gerade keine App offen ist. Der Inhalt bleibt das verschlüsselte Paket.
  async notify(toSide, data, room) {
    for (const ws of this.ctx.getWebSockets()) { const a = ws.deserializeAttachment() || {}; if (a.side === toSide) return; }
    const subs = this.sql.exec("SELECT id, sub FROM p WHERE side = ?", toSide).toArray(); if (!subs.length) return;
    const payload = JSON.stringify(data.byteLength <= 2048 ? { r: room, d: b64(data) } : { r: room });
    const push = this.env.PUSH.get(this.env.PUSH.idFromName("v1"));
    for (const s of subs) {
      let sub; try { sub = JSON.parse(s.sub); } catch (e) { continue; }
      if (sub.mu > Date.now()) continue; // stummgeschaltet: keine Mitteilung an dieses Gerät
      try { const r = await push.fetch("https://do/send", { method: "POST", body: JSON.stringify({ sub: { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth }, payload }) }); const st = (await r.json()).status; if (st === 404 || st === 410) this.sql.exec("DELETE FROM p WHERE id = ?", s.id); } catch (e) {}
    }
  }
  async store(data, eph, ip, from, push, side, room) {
    const len = data.byteLength;
    if (!len || len > MAX_MSG) return { err: "size", st: 413, code: 1 };
    if (!(await this.fresh(ip))) return { err: "quota", st: 429, code: 2 };
    let seq = 0;
    if (!eph) {
      if (this.meta("n") >= MAX_ROOM_MSGS) return { err: "full", st: 507, code: 3 };
      const today = day(); let used = this.meta("dd") === today ? this.meta("db") : 0;
      if (used + len > MAX_ROOM_DAY) return { err: "quota", st: 429, code: 2 };
      seq = this.sql.exec("INSERT INTO m (d) VALUES (?) RETURNING s", data).one().s;
      this.setMeta("n", this.meta("n") + 1);
      if (this.meta("dd") !== today) this.setMeta("dd", today);
      this.setMeta("db", used + len);
    }
    const f = new Uint8Array(9 + len); new DataView(f.buffer).setFloat64(1, seq); f.set(new Uint8Array(data), 9);
    for (const ws of this.ctx.getWebSockets()) { if (ws !== from) { try { ws.send(f); } catch (e) {} } }
    if (!eph && push && (side === 0 || side === 1) && room) this.ctx.waitUntil(this.notify(1 - side, data, room));
    return { seq };
  }
  async fetch(req) {
    const u = new URL(req.url), ip = req.headers.get("x-ip") || u.searchParams.get("ip") || "x";
    if (u.pathname === "/ws") {
      if (req.headers.get("upgrade") !== "websocket") return json({ err: "upgrade" }, 426);
      if (this.ctx.getWebSockets().length >= 8) return json({ err: "busy" }, 429);
      const sd = u.searchParams.get("side"), pair = new WebSocketPair(); this.ctx.acceptWebSocket(pair[1]); pair[1].serializeAttachment({ ip, side: sd === "0" ? 0 : sd === "1" ? 1 : -1 });
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (u.pathname === "/m" && req.method === "POST") {
      const sd = req.headers.get("x-side");
      const r = await this.store(await req.arrayBuffer(), req.headers.get("x-eph") === "1", ip, null, req.headers.get("x-push") === "1", sd === "0" ? 0 : sd === "1" ? 1 : -1, req.headers.get("x-room") || "");
      return r.err ? json({ err: r.err }, r.st) : json({ seq: r.seq });
    }
    if (u.pathname === "/m" && req.method === "GET") {
      const after = Math.max(0, +u.searchParams.get("after") || 0), lim = Math.min(500, Math.max(1, +u.searchParams.get("limit") || 200));
      const rows = this.sql.exec("SELECT s, d FROM m WHERE s > ? ORDER BY s LIMIT ?", after, lim + 1).toArray();
      return json({ items: rows.slice(0, lim).map(r => ({ s: r.s, d: b64(r.d) })), more: rows.length > lim });
    }
    if (u.pathname === "/m" && req.method === "DELETE") { // aufräumen: alles bis zu einer Nummer oder ein einzelnes Paket entfernen
      const upto = +u.searchParams.get("upto") || 0, one = +u.searchParams.get("s") || 0;
      if (upto > 0) this.sql.exec("DELETE FROM m WHERE s <= ?", upto); else if (one > 0) this.sql.exec("DELETE FROM m WHERE s = ?", one); else return json({ err: "bad" }, 400);
      this.setMeta("n", this.sql.exec("SELECT COUNT(*) AS c FROM m").one().c);
      return json({ ok: true });
    }
    if (u.pathname.startsWith("/p/")) { // Gerät für Mitteilungen an- oder abmelden
      const id = u.pathname.slice(3); if (!RE_ID.test(id)) return json({ err: "id" }, 400);
      if (req.method === "DELETE") { this.sql.exec("DELETE FROM p WHERE id = ?", id); return json({ ok: true }); }
      let b; try { b = JSON.parse(await req.text() || "{}"); } catch (e) { return json({ err: "json" }, 400); }
      const okHost = typeof b.endpoint === "string" && b.endpoint.length <= 800 && (PUSH_HOSTS.test(b.endpoint) || (this.env.PUSH_TEST && /^http:\/\/127\.0\.0\.1:\d+\//.test(b.endpoint)));
      if (!okHost || !/^[A-Za-z0-9_-]{80,100}$/.test(b.p256dh || "") || !/^[A-Za-z0-9_-]{16,32}$/.test(b.auth || "") || (b.side !== 0 && b.side !== 1)) return json({ err: "bad" }, 400);
      if (!(await this.fresh(ip))) return json({ err: "quota" }, 429);
      const have = this.sql.exec("SELECT id FROM p ORDER BY t").toArray();
      if (!have.some(x => x.id === id) && have.length >= MAX_SUBS) this.sql.exec("DELETE FROM p WHERE id = ?", have[0].id); // das älteste Gerät macht Platz
      this.sql.exec("INSERT INTO p (id, side, sub, t) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET side = excluded.side, sub = excluded.sub, t = excluded.t", id, b.side, JSON.stringify({ endpoint: b.endpoint, p256dh: b.p256dh, auth: b.auth, mu: Number.isFinite(+b.mu) && +b.mu > 0 ? Math.floor(+b.mu) : 0 }), Date.now()); // mu: dieses Gerät hat den Chat bis dahin stummgeschaltet
      return json({ ok: true });
    }
    if (u.pathname === "/s" && req.method === "GET") { // Speicher dieses Chats: Fotos/Dateien und Nachrichten (nur Zahlen)
      const r = this.sql.exec("SELECT COALESCE(SUM(LENGTH(d)), 0) AS db, COUNT(*) AS n FROM m").one();
      return json({ b: this.meta("b"), db: r.db, n: r.n, max: MAX_ROOM_BLOB });
    }
    if (u.pathname === "/blob" && req.method === "POST") { // Platz für Fotos/Dateien im Raum mitzählen
      const d = +u.searchParams.get("d") || 0, cur = this.meta("b");
      if (d > 0) { if (!(await this.fresh(ip))) return json({ err: "quota" }, 429); if (cur + d > MAX_ROOM_BLOB) return json({ err: "full" }, 507); }
      this.setMeta("b", Math.max(0, cur + d)); return json({ ok: true });
    }
    return json({ err: "not found" }, 404);
  }
  async webSocketMessage(ws, msg) {
    if (typeof msg === "string") { if (msg === "ping") ws.send("pong"); return; }
    const a = new Uint8Array(msg); if (a.length < 6) return;
    const at = ws.deserializeAttachment() || {};
    const r = await this.store(a.slice(5).buffer, a[0] === 1, at.ip || "x", ws);
    const ack = new Uint8Array(14); ack[0] = 1; ack.set(a.subarray(1, 5), 1); new DataView(ack.buffer).setFloat64(5, r.err ? -1 : r.seq); ack[13] = r.err ? r.code : 0;
    try { ws.send(ack); } catch (e) {}
  }
  webSocketClose(ws) { try { ws.close(); } catch (e) {} }
  webSocketError() {}
}

// ===== Ein Foto oder eine Datei: verschlüsselt, in Stücken von 1 MB (ohne R2, für Fotos von vor R2 und wenn R2 voll ist) =====
export class Files {
  constructor(ctx) { this.ctx = ctx; this.sql = ctx.storage.sql; }
  init() { this.sql.exec("CREATE TABLE IF NOT EXISTS c (i INTEGER PRIMARY KEY, d BLOB NOT NULL)"); this.sql.exec("CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)"); }
  size() { const r = this.sql.exec("SELECT v FROM meta WHERE k = 'size'").toArray(); return r.length ? r[0].v : 0; }
  async fetch(req) {
    this.init();
    const M = req.method, size = this.size();
    if (M === "HEAD") return new Response(null, { status: size ? 200 : 404 });
    if (M === "GET") {
      if (!size) return json({ err: "gone" }, 404);
      const { readable, writable } = new FixedLengthStream(size), w = writable.getWriter(), sql = this.sql; // feste Länge, damit das Handy den Fortschritt zeigen kann
      this.ctx.waitUntil((async () => {
        try { for (let i = 0; ; i++) { const r = sql.exec("SELECT d FROM c WHERE i = ?", i).toArray(); if (!r.length) break; await w.write(new Uint8Array(r[0].d)); } await w.close(); }
        catch (e) { try { await w.abort(e); } catch (_) {} }
      })());
      return new Response(readable, { headers: { "content-type": "application/octet-stream" } });
    }
    if (M === "DELETE") { await this.ctx.storage.deleteAll(); return json({ ok: true, size }); }
    if (M === "PUT") {
      if (size) return json({ err: "exists" }, 409);
      const want = +new URL(req.url).searchParams.get("n") || 0, rd = req.body.getReader();
      let buf = new Uint8Array(CHUNK), fill = 0, i = 0, total = 0, bad = false;
      const flush = () => { if (fill) { this.sql.exec("INSERT INTO c (i, d) VALUES (?, ?)", i++, buf.slice(0, fill).buffer); fill = 0; } };
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        total += value.byteLength; if (total > want) { bad = true; break; }
        for (let o = 0; o < value.byteLength;) { const n = Math.min(CHUNK - fill, value.byteLength - o); buf.set(value.subarray(o, o + n), fill); fill += n; o += n; if (fill === CHUNK) flush(); }
      }
      flush();
      if (bad || total !== want) { await this.ctx.storage.deleteAll(); return json({ err: "size" }, 400); }
      this.sql.exec("INSERT INTO meta (k, v) VALUES ('size', ?)", total);
      return json({ ok: true });
    }
    return json({ err: "method" }, 405);
  }
}

// ===== Ein Konto: öffentlicher Schlüssel und die mit der PIN gesicherte Schlüssel-Kopie =====
// ===== V557: Pfeffer für die PIN-Sicherung =====
// Mit dem Cloudflare-Geheimnis PIN_PEPPER (liegt nur im Dienst, nie in der Datenbank) speichert der Dienst von der PIN-Sicherung nur noch
// HMAC(Pfeffer, auth) und den mit dem Pfeffer zusätzlich verschlüsselten Block. Wer nur die gespeicherten Daten hat (Datenleck, Kopie der
// Datenbank), kann die PIN damit nicht mehr durchprobieren. Ohne PIN_PEPPER bleibt alles wie bisher; vorhandene Sicherungen stellt der Dienst
// beim nächsten Zugriff des Kontos selbst um. PIN_PEPPER darf danach NIE geändert oder gelöscht werden: Jeder umgestellte Eintrag trägt eine
// Prüfzahl (pc). Passt sie nicht zum jetzigen Pfeffer, antwortet der Dienst „server“ (503) – ohne einen PIN-Versuch zu verbrauchen.
const PEP = { s: "", k: null };
async function pepper(env) {
  const s = env && typeof env.PIN_PEPPER === "string" ? env.PIN_PEPPER : "";
  if (s.length < 16) return null;
  if (PEP.s === s && PEP.k) return PEP.k;
  const te = new TextEncoder(), raw = await crypto.subtle.importKey("raw", te.encode(s), "HKDF", false, ["deriveBits"]);
  const bits = info => crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: te.encode("anime-chat/pin/" + info) }, raw, 256);
  const mac = await crypto.subtle.importKey("raw", await bits("mac"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const enc = await crypto.subtle.importKey("raw", await bits("enc"), { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  const pc = ub(new Uint8Array(await crypto.subtle.sign("HMAC", mac, te.encode("check")))).slice(0, 16);
  PEP.s = s; PEP.k = { mac, enc, pc }; return PEP.k;
}
const PEP_AD = new TextEncoder().encode("anime-chat/pin/blob");
const pepMac = async (p, auth) => ub(new Uint8Array(await crypto.subtle.sign("HMAC", p.mac, new TextEncoder().encode("auth|" + auth))));
async function pepSeal(p, bk) { // { auth, blob, salt, it, t } → { ah, eb, pc, salt, it, t }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: PEP_AD }, p.enc, new TextEncoder().encode(bk.blob)));
  const all = new Uint8Array(12 + ct.length); all.set(iv); all.set(ct, 12);
  return { ah: await pepMac(p, bk.auth), eb: ub(all), pc: p.pc, salt: bk.salt, it: bk.it, t: bk.t };
}
async function pepOpen(p, bk) { const a = b64u(bk.eb); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: a.subarray(0, 12), additionalData: PEP_AD }, p.enc, a.subarray(12))); }
const sameStr = (a, b) => { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i % Math.max(1, a.length)) || 0) ^ b.charCodeAt(i); return d === 0; }; // ohne Abkürzung vergleichen

export class User {
  constructor(ctx, env) { this.ctx = ctx; this.env = env || {}; this.sql = ctx.storage.sql; this.sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)"); }
  get(k) { const r = this.sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray(); return r.length ? JSON.parse(r[0].v) : null; }
  set(k, v) { this.sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, JSON.stringify(v)); }
  async fetch(req) {
    const u = new URL(req.url), M = req.method; let body = null;
    if (M !== "GET") { try { body = JSON.parse(await req.text() || "{}"); } catch (e) { return json({ err: "json" }, 400); } }
    const str = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max && /^[A-Za-z0-9+/=_-]+$/.test(v);
    const pep = await pepper(this.env);
    if (pep) { const old = this.get("bk"); if (old && old.auth) this.set("bk", await pepSeal(pep, old)); } // V557: alte Sicherung beim ersten Zugriff umstellen
    if (u.pathname === "/key") {
      if (M === "GET") { const k = this.get("key"); return k ? json(k) : json({ err: "none" }, 404); }
      if (M === "PUT") { if (!str(body.pub, 200) || (body.pq != null && !str(body.pq, 4000))) return json({ err: "pub" }, 400); const k = { pub: body.pub, t: Date.now() }; if (body.pq) k.pq = body.pq; this.set("key", k); return json({ ok: true }); }
    }
    if (u.pathname === "/bk") {
      const bk = this.get("bk"), st = this.get("try") || { n: 0, lock: 0 };
      if (M === "GET") return json({ exists: !!bk, salt: bk ? bk.salt : null, it: bk ? bk.it : 0, left: Math.max(0, PIN_TRIES - st.n), wait: Math.max(0, st.lock - Date.now()) });
      if (M === "PUT") { // neu anlegen oder ersetzen: vom Gerät, das den Schlüssel schon hat (PIN ändern)
        if (!str(body.auth, 64) || !str(body.blob, 90000) || !str(body.salt, 64) || !(body.it >= 100000 && body.it <= 20000000)) return json({ err: "bad" }, 400);
        const rec = { auth: body.auth, blob: body.blob, salt: body.salt, it: Math.floor(body.it), t: Date.now() };
        this.set("bk", pep ? await pepSeal(pep, rec) : rec); this.set("try", { n: 0, lock: 0 }); return json({ ok: true });
      }
      if (M === "DELETE") { this.sql.exec("DELETE FROM kv WHERE k IN ('bk', 'try')"); return json({ ok: true }); }
    }
    if (u.pathname === "/bk/open" && M === "POST") { // auf einem neuen Gerät: PIN prüfen, höchstens 10 Versuche
      const bk = this.get("bk"), st = this.get("try") || { n: 0, lock: 0 };
      if (!bk) return json({ err: "none" }, 404);
      if (st.lock > Date.now()) return json({ err: "locked", wait: st.lock - Date.now() }, 429);
      if (st.lock && st.lock <= Date.now()) { st.n = 0; st.lock = 0; }
      const a = String(body.auth || "");
      if (bk.ah) { // V557: mit Pfeffer gesichert
        if (!pep || bk.pc !== pep.pc) return json({ err: "server" }, 503); // Pfeffer fehlt oder ist ein anderer: kein Versuch verbraucht
        if (sameStr(await pepMac(pep, a), bk.ah)) {
          let blob; try { blob = await pepOpen(pep, bk); } catch (e) { return json({ err: "server" }, 503); }
          this.set("try", { n: 0, lock: 0 }); return json({ blob });
        }
      } else if (sameStr(a, bk.auth)) { this.set("try", { n: 0, lock: 0 }); return json({ blob: bk.blob }); }
      st.n++; if (st.n >= PIN_TRIES) st.lock = Date.now() + PIN_LOCK;
      this.set("try", st);
      return json({ err: "pin", left: Math.max(0, PIN_TRIES - st.n), wait: Math.max(0, st.lock - Date.now()) }, 403);
    }
    return json({ err: "not found" }, 404);
  }
}

// ===== Mitteilungen verschicken (Web Push): eigenes Schlüsselpaar des Dienstes, Inhalt für das Gerät verschlüsselt (RFC 8291/8292) =====
export class Push {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.jwt = new Map(); }
  async vapid() {
    if (this.v) return this.v;
    let v = await this.ctx.storage.get("vapid");
    if (!v) { const k = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]); v = { jwk: await crypto.subtle.exportKey("jwk", k.privateKey), pub: ub(await crypto.subtle.exportKey("raw", k.publicKey)) }; await this.ctx.storage.put("vapid", v); }
    v.key = await crypto.subtle.importKey("jwk", v.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    return this.v = v;
  }
  async token(aud) { // Ausweis des Dienstes gegenüber Apple/Google, 12 Stunden gültig
    const now = Math.floor(Date.now() / 1000), c = this.jwt.get(aud); if (c && c.exp - now > 3600) return c.t;
    const v = await this.vapid(), enc = o => ub(new TextEncoder().encode(JSON.stringify(o))), exp = now + 12 * 3600;
    const head = enc({ typ: "JWT", alg: "ES256" }) + "." + enc({ aud, exp, sub: this.env.PUSH_SUBJECT || "https://nlaupp02.github.io/anime-bestenliste/" });
    const t = head + "." + ub(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, v.key, new TextEncoder().encode(head)));
    this.jwt.set(aud, { t, exp }); return t;
  }
  async seal(sub, text) { // Inhalt so verschlüsseln, dass nur dieses Gerät ihn öffnen kann (aes128gcm)
    const te = new TextEncoder(), ua = b64u(sub.p256dh), auth = b64u(sub.auth), salt = crypto.getRandomValues(new Uint8Array(16));
    const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), as = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
    const secret = await crypto.subtle.deriveBits({ name: "ECDH", public: await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []) }, eph.privateKey, 256);
    const hk = async (ikm, s, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
    const cat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
    const ikm = await hk(secret, auth, cat(te.encode("WebPush: info\0"), ua, as), 32);
    const cek = await hk(ikm, salt, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(ikm, salt, te.encode("Content-Encoding: nonce\0"), 12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]), cat(te.encode(text), new Uint8Array([2]))));
    return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), as, ct);
  }
  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/key") return json({ key: (await this.vapid()).pub });
    if (u.pathname === "/send" && req.method === "POST") {
      try { const { sub, payload } = await req.json(); return json({ status: await this.send(sub, payload) }); } catch (e) { return json({ status: 0 }); }
    }
    if (u.pathname === "/w") return this.watchPut(req, u.searchParams.get("id") || "");
    if (u.pathname === "/w-run" && req.method === "POST") return json(await this.watchRun());
    if (u.pathname === "/w-again" && req.method === "POST") return this.watchAgain(req, u.searchParams.get("id") || "");
    return json({ err: "not found" }, 404);
  }
  okEndpoint(ep) { return typeof ep === "string" && ep.length <= 800 && (PUSH_HOSTS.test(ep) || (!!this.env.PUSH_TEST && /^http:\/\/127\.0\.0\.1:\d+\//.test(ep))); }
  async send(sub, payload, urgency) { // eine Mitteilung an ein Gerät; Ergebnis: Status von Apple/Google (404/410 = Gerät gibt es nicht mehr)
    try {
      if (!this.okEndpoint(sub.endpoint)) return 410;
      const v = await this.vapid(), r = await fetch(sub.endpoint, { method: "POST", redirect: "manual", headers: { authorization: "vapid t=" + await this.token(new URL(sub.endpoint).origin) + ", k=" + v.pub, "content-encoding": "aes128gcm", "content-type": "application/octet-stream", ttl: "86400", urgency: urgency || "high" }, body: await this.seal(sub, String(payload).slice(0, 3400)) });
      return r.status;
    } catch (e) { return 0; }
  }
  // V581: Glocke anmelden (PUT: Adresse beim Mitteilungs-Dienst und die Titel) oder abmelden (DELETE). Leere Titelliste = abmelden.
  async watchPut(req, id) {
    if (!/^[A-Za-z0-9_-]{16,32}$/.test(id)) return json({ err: "id" }, 400);
    const k = "w:" + id;
    if (req.method === "DELETE") { await this.ctx.storage.delete(k); return json({ ok: true }); }
    if (req.method !== "PUT") return json({ err: "not found" }, 404);
    let b; try { b = JSON.parse(await req.text()); } catch (e) { return json({ err: "bad" }, 400); }
    const keys = b && Array.isArray(b.keys) && b.keys.length <= WATCH_KEYS && b.keys.every(x => typeof x === "string" && x.length >= 1 && x.length <= 160) ? [...new Set(b.keys)] : null;
    if (!b || !this.okEndpoint(b.endpoint) || typeof b.p256dh !== "string" || !/^[A-Za-z0-9_-]{80,100}$/.test(b.p256dh) || typeof b.auth !== "string" || !/^[A-Za-z0-9_-]{16,32}$/.test(b.auth) || !keys) return json({ err: "bad" }, 400);
    if (!keys.length) { await this.ctx.storage.delete(k); return json({ ok: true }); }
    const had = await this.ctx.storage.get(k);
    if (!had && (await this.ctx.storage.list({ prefix: "w:", limit: WATCH_MAX + 1 })).size >= WATCH_MAX) return json({ err: "full" }, 507);
    await this.ctx.storage.put(k, { ep: b.endpoint, p: b.p256dh, a: b.auth, k: keys, t: had ? had.t : Date.now() });
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 60e3);
    return json({ ok: true });
  }
  // V581: news.json holen und neue Ereignisse an die Geräte mit Glocke schicken. Jedes Ereignis nur einmal; ein Gerät bekommt nur Ereignisse,
  // die nach seiner ersten Anmeldung entstanden sind (sonst kämen beim Einschalten alte Meldungen). Erledigte merkt sich der Dienst 30 Tage.
  async watchRun() {
    const W = await this.ctx.storage.list({ prefix: "w:" }); if (!W.size) return { devices: 0, sent: 0 };
    let news; try { const r = await fetch(this.env.NEWS_URL || NEWS_URL, { headers: { accept: "application/json" } }); if (!r.ok) return { err: r.status }; news = await r.json(); } catch (e) { return { err: "net" }; }
    const ev = Array.isArray(news && news.e) ? news.e.filter(x => Array.isArray(x) && x.length >= 5 && typeof x[1] === "string" && typeof x[4] === "string") : [];
    const now = Date.now(), done = (await this.ctx.storage.get("w-done")) || {};
    Object.keys(done).forEach(i => { if (now - done[i] > 30 * 864e5) delete done[i]; });
    let sent = 0;
    for (const x of ev) {
      const eid = x[1] + "|" + x[2] + "|" + x[3] + "|" + x[4]; if (done[eid]) continue;
      done[eid] = now;
      const at = (+x[0] || 0) * 1000, payload = JSON.stringify({ n: { k: x[1].slice(0, 160), t: x[1].slice(0, 80), b: x[4].slice(0, 180) } });
      for (const [k, d] of W) {
        if (!d || !Array.isArray(d.k) || !d.k.includes(x[1]) || (d.t || 0) > at) continue;
        const st = await this.send({ endpoint: d.ep, p256dh: d.p, auth: d.a }, payload, "normal"); sent++;
        if (st === 404 || st === 410) { await this.ctx.storage.delete(k); W.delete(k); }
      }
    }
    await this.ctx.storage.put("w-done", done);
    return { devices: W.size, events: ev.length, sent };
  }
  // V600: die letzte Meldung zu einem Titel noch einmal – nur an das Gerät, das fragt. Antworten: off = an diesem Gerät ist bei dem Titel keine
  // Glocke an, wait = eben erst geschickt, none = zu dem Titel steht gerade keine Meldung in news.json (sie bleiben dort 4 Tage), gone = das Gerät
  // gibt es beim Mitteilungs-Dienst nicht mehr. An der Liste der erledigten Ereignisse (w-done) ändert das nichts.
  async watchAgain(req, id) {
    if (!/^[A-Za-z0-9_-]{16,32}$/.test(id)) return json({ err: "id" }, 400);
    let b; try { b = JSON.parse(await req.text()); } catch (e) { return json({ err: "bad" }, 400); }
    const key = b && typeof b.k === "string" && b.k.length >= 1 && b.k.length <= 160 ? b.k : "";
    if (!key) return json({ err: "bad" }, 400);
    const d = await this.ctx.storage.get("w:" + id);
    if (!d || !Array.isArray(d.k) || !d.k.includes(key)) return json({ err: "off" }, 404);
    const now = Date.now(); if (d.r && now - d.r < AGAIN_WAIT) return json({ err: "wait" }, 429);
    let news; try { const r = await fetch(this.env.NEWS_URL || NEWS_URL, { headers: { accept: "application/json" } }); if (!r.ok) return json({ err: "net" }, 502); news = await r.json(); } catch (e) { return json({ err: "net" }, 502); }
    const ev = (Array.isArray(news && news.e) ? news.e : []).filter(x => Array.isArray(x) && x.length >= 5 && x[1] === key && typeof x[4] === "string").sort((a, c) => (+c[0] || 0) - (+a[0] || 0))[0];
    if (!ev) return json({ err: "none" }, 404);
    const st = await this.send({ endpoint: d.ep, p256dh: d.p, auth: d.a }, JSON.stringify({ n: { k: key.slice(0, 160), t: key.slice(0, 80), b: ev[4].slice(0, 180) } }), "normal");
    if (st === 404 || st === 410) { await this.ctx.storage.delete("w:" + id); return json({ err: "gone" }, 410); }
    await this.ctx.storage.put("w:" + id, { ...d, r: now });
    return st >= 200 && st < 300 ? json({ ok: true }) : json({ err: "send" }, 502);
  }
  async alarm() {
    let r = null; try { r = await this.watchRun(); } catch (e) {}
    if (r && r.devices === 0) return; // keine Glocke mehr an: erst die nächste Anmeldung weckt den Dienst wieder
    await this.ctx.storage.setAlarm(Date.now() + WATCH_EVERY);
  }
}

// ===== Tages-Limits je Internet-Anschluss (nur ein Zähler, die Adresse selbst wird nicht gespeichert) =====
export class Quota {
  constructor(ctx) { this.ctx = ctx; }
  async fetch(req) {
    const u = new URL(req.url), k = u.searchParams.get("k"), n = +u.searchParams.get("n") || 0, max = +u.searchParams.get("max") || 0;
    if (u.pathname === "/log") { // die letzten Fehler beim Durchreichen von GIFs (nur Grund und Zahlen)
      if (req.method !== "POST") return json({ log: (await this.ctx.storage.get("log")) || [] });
      let e = null; try { e = await req.json(); } catch (x) {} if (!e || typeof e !== "object") return json({ err: "bad" }, 400);
      const L = (await this.ctx.storage.get("log")) || []; L.push({ t: +e.t || Date.now(), why: String(e.why || "").slice(0, 12), st: +e.st || 0, ty: String(e.ty || "").slice(0, 40), len: +e.len || 0, hops: +e.hops || 0, f: String(e.f || "").slice(0, 5) });
      await this.ctx.storage.put("log", L.slice(-12));
      if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 26 * 3600e3);
      return json({ ok: true });
    }
    if (u.pathname === "/secret") { // V523: Schlüssel für die Pässe (nur unter dem Namen „~pass-key“, dort läuft nie ein Aufräum-Wecker)
      let k = await this.ctx.storage.get("secret");
      if (!k) { k = ub(crypto.getRandomValues(new Uint8Array(32))); await this.ctx.storage.put("secret", k); }
      return json({ k });
    }
    if (u.pathname === "/all") return json(Object.fromEntries(await this.ctx.storage.list())); // V523: nur für „~pass-stat“ (Zahlen je Grund)
    if (u.pathname === "/sum") { // Gesamtzähler ohne Ablauf (alles, was in R2 liegt) – nur für R2_SUM, hier läuft nie ein Aufräum-Wecker
      if (req.method !== "POST") return json({ sum: (await this.ctx.storage.get("sum")) || 0 });
      const cur = (await this.ctx.storage.get("sum")) || 0;
      if (n > 0 && cur + n > max) return json({ err: "full" }, 507);
      await this.ctx.storage.put("sum", Math.max(0, cur + n));
      return json({ ok: true });
    }
    const cur = (await this.ctx.storage.get(k)) || 0;
    if (cur + n > max) return json({ err: "quota" }, 429);
    await this.ctx.storage.put(k, cur + n);
    if (!(await this.ctx.storage.getAlarm())) await this.ctx.storage.setAlarm(Date.now() + 26 * 3600e3); // räumt sich nach einem Tag selbst weg
    return json({ ok: true });
  }
  async alarm() { await this.ctx.storage.deleteAll(); }
}
