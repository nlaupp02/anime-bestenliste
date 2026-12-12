// Tests für die GIF-Suche: der Dienst fragt Klipy oder GIPHY, reicht nur Bilder von dort durch und verrät nicht, wer sucht
import { Miniflare, Response as MfResponse } from "miniflare";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const b64u = b => Buffer.from(b).toString("base64url");
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })), c = b64u(JSON.stringify({ iss: "https://securetoken.google.com/anime-bestenliste", aud: "anime-bestenliste", sub, user_id: sub, iat: now - 5, exp: now + 3600, auth_time: now - 100 })); return h + "." + c + "." + b64u(crypto.sign("RSA-SHA256", Buffer.from(h + "." + c), privateKey)); };
const A = { authorization: "Bearer " + token("nico") };
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
const seen = [];
// nachgestellte Anbieter
const klipyItem = (slug, o = {}) => ({ id: 7, slug, title: "Katze " + slug, type: "gif", file: { hd: { gif: { url: `https://static.klipy.com/ii/${slug}/hd.gif`, width: 498, height: 280, size: 3100000 }, webp: { url: `https://static.klipy.com/ii/${slug}/hd.webp`, width: 498, height: 280, size: 900000 } }, md: { gif: { url: `https://static.klipy.com/ii/${slug}/md.gif`, width: 320, height: 180, size: 1200000 }, mp4: { url: `https://static.klipy.com/ii/${slug}/md.mp4`, width: 320, height: 180, size: 200000 } }, sm: { gif: { url: `https://static.klipy.com/ii/${slug}/sm.gif`, width: 220, height: 124, size: 400000 }, webp: { url: `https://static.klipy.com/ii/${slug}/sm.webp`, width: 220, height: 124, size: 90000 }, jpg: { url: `https://static.klipy.com/ii/${slug}/sm.jpg`, width: 220, height: 124, size: 9000 } }, xs: { gif: { url: `https://static.klipy.com/ii/${slug}/xs.gif`, width: 90, height: 50, size: 60000 } } }, ...o });
const outbound = async req => {
  const u = new URL(req.url); seen.push({ url: req.url, h: Object.fromEntries(req.headers) });
  if (u.hostname === "api.klipy.com") {
    if (!u.pathname.startsWith("/api/v1/KL-123/gifs/")) return new MfResponse("{}", { status: 401 });
    const q = u.searchParams.get("q");
    if (q === "kaputt") return new MfResponse("oops", { status: 500 });
    if (q === "gross") { const f = (s, z, m, n) => ({ url: `https://static.klipy.com/ii/${s}/${z}.${m}`, width: z === "sm" ? 220 : 498, height: z === "sm" ? 124 : 280, size: n });
      return MfResponse.json({ result: true, data: { data: [
        { slug: "g1", title: "Gross", type: "gif", file: { hd: { gif: f("g1", "hd", "gif", 6e6), webp: f("g1", "hd", "webp", 2400000) }, md: { gif: f("g1", "md", "gif", 4e6), webp: f("g1", "md", "webp", 1900000) }, sm: { gif: f("g1", "sm", "gif", 5e5), webp: f("g1", "sm", "webp", 3e5), jpg: f("g1", "sm", "jpg", 9000) } } },
        { slug: "g2", title: "Riesig", type: "gif", file: { hd: { gif: f("g2", "hd", "gif", 9e6), webp: f("g2", "hd", "webp", 4e6) }, md: { gif: f("g2", "md", "gif", 7e6), webp: f("g2", "md", "webp", 3e6) }, sm: { gif: f("g2", "sm", "gif", 9e5), webp: f("g2", "sm", "webp", 6e5) } } }], has_next: false } }); }
    return MfResponse.json({ result: true, data: { data: [klipyItem("a1"), { type: "ad", file: { md: { gif: { url: "https://static.klipy.com/ad.gif" } } } }, klipyItem("b2", { file: { md: { gif: { url: "https://boese.example/x.gif", width: 1, height: 1 } } } }), klipyItem("c3")], current_page: +u.searchParams.get("page"), per_page: 24, has_next: true } });
  }
  if (u.hostname === "api.giphy.com") return MfResponse.json({ data: [{ id: "g1", title: "Hund", images: { fixed_width_small: { url: "https://media2.giphy.com/media/g1/100w.gif", width: "100", height: "56", size: "30000" }, downsized: { url: "https://media2.giphy.com/media/g1/giphy-downsized.gif", width: "384", height: "216", size: "1500000" }, original: { url: "https://media2.giphy.com/media/g1/giphy.gif", width: "480", height: "270", size: "4000000" } } }, { id: "g2", title: "ohne Bilder" }], pagination: { total_count: 500, count: 2, offset: 0 } });
  if (u.hostname === "static.klipy.com" || u.hostname === "media2.giphy.com") {
    if (u.pathname.endsWith("riesig.gif")) return new MfResponse(Buffer.alloc(9 * 1048576), { headers: { "content-type": "image/gif" } });
    if (u.pathname.endsWith("seite.gif")) return new MfResponse("<html>", { headers: { "content-type": "text/html" } });
    if (u.pathname.endsWith("weg.gif")) return new MfResponse(null, { status: 302, headers: { location: "https://boese.example/x.gif" } });
    if (u.pathname.endsWith("um.gif")) return new MfResponse(null, { status: 302, headers: { location: "https://media2.giphy.com/media/g1/giphy.gif" } });
    if (u.pathname.endsWith("kreis.gif")) return new MfResponse(null, { status: 302, headers: { location: "https://static.klipy.com/kreis.gif" } });
    return new MfResponse(GIF, { headers: { "content-type": "image/gif", "content-length": String(GIF.length) } });
  }
  return new MfResponse("nein", { status: 404 });
};
const make = bindings => new Miniflare({ modules: true, scriptPath: path.join(dir, "../worker/worker.js"), compatibilityDate: "2025-09-01", outboundService: outbound,
  durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true }, PUSH: { className: "Push", useSQLite: true } },
  bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "https://nlaupp02.github.io", FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), ...bindings } });
const all = []; after(async () => { for (const m of all) await m.dispose(); });

test("ohne Schlüssel gibt es keine GIF-Suche", async () => {
  const mf = make({}); all.push(mf); const call = (p, o) => mf.dispatchFetch("http://chat.test" + p, o);
  assert.deepEqual(await (await call("/v1/gif/ok")).json(), { on: false, by: "" });
  assert.equal((await call("/v1/gif?q=katze", { headers: A })).status, 404);
  assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/a.gif"), { headers: A })).status, 404);
});

test("Klipy: Suche nur für Angemeldete, Ergebnisse aufbereitet, Bilder nur vom Anbieter", async () => {
  const mf = make({ KLIPY_KEY: "KL-123" }); all.push(mf); const call = (p, o) => mf.dispatchFetch("http://chat.test" + p, o);
  assert.deepEqual(await (await call("/v1/gif/ok")).json(), { on: true, by: "klipy" });
  assert.equal((await call("/v1/gif?q=katze")).status, 401);
  assert.equal((await call("/v1/gif?q=katze", { headers: { authorization: "Bearer falsch" } })).status, 401);
  seen.length = 0;
  const r = await call("/v1/gif?q=" + encodeURIComponent("  süße   Katze ") + "&page=2", { headers: { ...A, "cf-connecting-ip": "203.0.113.9", "x-forwarded-for": "203.0.113.9", "user-agent": "iPhone von Nico" } });
  assert.equal(r.status, 200); const j = await r.json();
  assert.equal(j.by, "klipy"); assert.equal(j.more, true); assert.equal(j.items.length, 2); // Werbung und das Bild von fremder Adresse fallen raus
  assert.deepEqual(j.items[0], { id: "a1", t: "Katze a1", p: "https://static.klipy.com/ii/a1/sm.webp", pw: 220, ph: 124, u: "https://static.klipy.com/ii/a1/md.gif", w: 320, h: 180, s: 1200000, a: "https://static.klipy.com/ii/a1/hd.webp", aw: 498, ah: 280, as: 900000, j: "https://static.klipy.com/ii/a1/sm.jpg" });
  const up = new URL(seen[0].url);
  assert.equal(up.origin + up.pathname, "https://api.klipy.com/api/v1/KL-123/gifs/search"); assert.equal(up.searchParams.get("q"), "süße Katze"); assert.equal(up.searchParams.get("page"), "2"); assert.equal(up.searchParams.get("locale"), "de"); assert.equal(up.searchParams.get("content_filter"), "medium"); assert.equal(up.searchParams.get("customer_id"), null);
  const hs = JSON.stringify(seen[0].h); assert.equal(/203\.0\.113\.9|iPhone von Nico|Bearer/.test(hs), false, "der Anbieter erfährt weder Adresse noch Gerät noch Anmeldung: " + hs);
  // ohne Suchwort: Beliebtes
  seen.length = 0; assert.equal((await (await call("/v1/gif", { headers: A })).json()).items.length, 2); assert.equal(new URL(seen[0].url).pathname, "/api/v1/KL-123/gifs/trending");
  assert.equal((await call("/v1/gif?q=kaputt", { headers: A })).status, 502);
  // Bild durchreichen
  const f = await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/ii/a1/md.gif"), { headers: A });
  assert.equal(f.status, 200); assert.equal(f.headers.get("content-type"), "image/gif"); assert.ok(Buffer.from(await f.arrayBuffer()).equals(GIF));
  assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/ii/a1/md.gif"))).status, 401);
  for (const bad of ["https://boese.example/a.gif", "http://static.klipy.com/a.gif", "https://static.klipy.com.boese.example/a.gif", "https://boese.example/?x=https://static.klipy.com/a.gif", "https://klipy.com@boese.example/a.gif", "ftp://static.klipy.com/a.gif", ""])
    assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent(bad), { headers: A })).status, 400, bad);
  assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/riesig.gif"), { headers: A })).status, 413);
  assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/seite.gif"), { headers: A })).status, 502);
  // Weiterleitung zu fremder Adresse: wird nicht verfolgt (die fremde Adresse wird nie abgerufen); innerhalb der Anbieter geht es; im Kreis ist nach drei Schritten Schluss
  seen.length = 0; assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/weg.gif"), { headers: A })).status, 502);
  assert.equal(seen.some(x => x.url.includes("boese.example")), false);
  assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/um.gif"), { headers: A })).status, 200);
  seen.length = 0; assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://static.klipy.com/kreis.gif"), { headers: A })).status, 502); assert.equal(seen.length, 3);
  // Ist die mittlere Fassung zu groß, wird die kleine angeboten; beim WebP die kleinste der großen, sonst die kleine
  const big = await (await call("/v1/gif?q=gross", { headers: A })).json();
  assert.equal(big.items[0].u, "https://static.klipy.com/ii/g1/sm.gif"); assert.equal(big.items[0].w, 220); assert.equal(big.items[0].a, "https://static.klipy.com/ii/g1/md.webp"); assert.equal(big.items[0].as, 1900000);
  assert.equal(big.items[1].a, "https://static.klipy.com/ii/g2/sm.webp");
  // Probe: zeigt nur Zahlen, keine Adressen der Bilder – und woran das Durchreichen zuletzt scheiterte
  const pr = await (await call("/v1/gif/ok?probe=1")).json();
  assert.equal(pr.on, true); assert.equal(pr.n, 2); assert.equal(pr.sample.w, 320); assert.equal(pr.sample.u, "static.klipy.com/….gif"); assert.equal(pr.sample.a, "static.klipy.com/….webp"); assert.equal(JSON.stringify(pr).includes("a1"), false); assert.equal(JSON.stringify(pr).includes("KL-123"), false);
  assert.ok(pr.shape.includes("hd.gif 498×280 3100000 static.klipy.com")); assert.equal(pr.get.length, 8); assert.ok(pr.get.every(g => g.ok && g.st === 200));
  const why = pr.log.map(e => e.why); for (const w of ["auth", "bad", "gross", "typ", "ziel", "kreis"]) assert.ok(why.includes(w), "Grund gemerkt: " + w + " in " + why.join(","));
  assert.equal(JSON.stringify(pr.log).includes("klipy.com/"), false); assert.ok(pr.log.length <= 12);
});

test("Probe verrät bei einem Fehler nichts vom Schlüssel, und die Suche ist je Anschluss begrenzt", async () => {
  const mf = make({ KLIPY_KEY: "FALSCH-GEHEIM" }); all.push(mf); const call = (p, o) => mf.dispatchFetch("http://chat.test" + p, o);
  const r = await call("/v1/gif/ok?probe=1"); assert.equal(r.status, 502); const t = await r.text(); assert.equal(t.includes("GEHEIM"), false); assert.deepEqual(JSON.parse(t), { on: true, by: "klipy", err: "klipy 401" });
  let last = 0; for (let i = 0; i < 41; i++) last = (await call("/v1/gif/ok?probe=1", { headers: { "cf-connecting-ip": "198.51.100.7" } })).status;
  assert.equal(last, 429, "nach 40 Proben am Tag ist Schluss");
});

test("GIPHY: gilt, wenn dessen Schlüssel da ist", async () => {
  const mf = make({ KLIPY_KEY: "KL-123", GIPHY_KEY: "GI-9" }); all.push(mf); const call = (p, o) => mf.dispatchFetch("http://chat.test" + p, o);
  assert.deepEqual(await (await call("/v1/gif/ok")).json(), { on: true, by: "giphy" });
  seen.length = 0; const j = await (await call("/v1/gif?q=hund&page=3", { headers: A })).json();
  assert.equal(j.by, "giphy"); assert.equal(j.more, true); assert.equal(j.items.length, 1);
  assert.deepEqual(j.items[0], { id: "g1", t: "Hund", p: "https://media2.giphy.com/media/g1/100w.gif", pw: 100, ph: 56, u: "https://media2.giphy.com/media/g1/giphy-downsized.gif", w: 384, h: 216, s: 1500000 });
  const up = new URL(seen[0].url); assert.equal(up.origin + up.pathname, "https://api.giphy.com/v1/gifs/search"); assert.equal(up.searchParams.get("api_key"), "GI-9"); assert.equal(up.searchParams.get("offset"), "48"); assert.equal(up.searchParams.get("lang"), "de");
  assert.equal((await call("/v1/gif/f?u=" + encodeURIComponent("https://media2.giphy.com/media/g1/giphy-downsized.gif"), { headers: A })).status, 200);
});
