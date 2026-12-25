// Tests für die Glocke (V581): Geräte melden Titel an, der Dienst holt news.json und schickt jedes neue Ereignis einmal an die passenden Geräte
import { Miniflare } from "miniflare";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const dir = path.dirname(fileURLToPath(import.meta.url));
const S = crypto.webcrypto.subtle, te = new TextEncoder(), b64u = b => Buffer.from(b).toString("base64url"), id = () => b64u(crypto.randomBytes(12));
const PORT = 8798, got = []; let news = { t: 0, w: {}, m: {}, e: [] }, reply = 201, srv, mf, ua, uaPub, auth;
const call = (p, o = {}) => mf.dispatchFetch("http://chat.test" + p, o);
const J = { "content-type": "application/json" };
const hk = async (ikm, salt, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
async function openPush(body) { // so öffnet das Handy eine Mitteilung (RFC 8291)
  const salt = body.subarray(0, 16), as = body.subarray(21, 86), ct = body.subarray(86);
  const secret = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []) }, ua.privateKey, 256));
  const ikm = await hk(secret, auth, Buffer.concat([te.encode("WebPush: info\0"), uaPub, as]), 32);
  const cek = await hk(ikm, salt, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(ikm, salt, te.encode("Content-Encoding: nonce\0"), 12);
  const pt = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
  return JSON.parse(Buffer.from(pt.subarray(0, pt.length - 1)).toString());
}
const sub = dev => ({ endpoint: `http://127.0.0.1:${PORT}/geraet-${dev}`, p256dh: b64u(uaPub), auth: b64u(auth) });
const put = (dev, keys, s) => call("/v1/w/" + dev, { method: "PUT", headers: J, body: JSON.stringify({ ...(s || sub(dev)), keys }) });
const run = async () => (await call("/v1/w-run", { method: "POST" })).json();
const now = () => Math.floor(Date.now() / 1000);
before(async () => {
  ua = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); uaPub = Buffer.from(await S.exportKey("raw", ua.publicKey)); auth = crypto.randomBytes(16);
  srv = http.createServer((q, r) => {
    if (q.url === "/news.json") { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify(news)); return; }
    const c = []; q.on("data", d => c.push(d)); q.on("end", () => { got.push({ url: q.url, body: Buffer.concat(c) }); r.writeHead(q.url.includes("weg") ? 410 : reply); r.end(); });
  }).listen(PORT, "127.0.0.1");
  mf = new Miniflare({ modules: true, scriptPath: path.join(dir, "../worker/worker.js"), compatibilityDate: "2025-09-01",
    durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true }, PUSH: { className: "Push", useSQLite: true } },
    bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "*", PUSH_TEST: "1", NEWS_URL: `http://127.0.0.1:${PORT}/news.json` } });
  await mf.ready;
});
after(async () => { await mf.dispose(); srv.close(); });

test("Glocke anmelden: nur echte Mitteilungs-Adressen, gültige Kennung und eine vernünftige Titelliste", async () => {
  const dev = id(), ok = sub(dev);
  for (const [d, body] of [
    [dev, { ...ok, endpoint: "https://boese.example/x", keys: ["A"] }],
    [dev, { ...ok, p256dh: "kurz", keys: ["A"] }],
    [dev, { ...ok, auth: "x", keys: ["A"] }],
    [dev, { ...ok, keys: "A" }],
    [dev, { ...ok, keys: [1] }],
    [dev, { ...ok, keys: ["x".repeat(161)] }],
    [dev, { ...ok, keys: Array.from({ length: 501 }, (_, i) => "T" + i) }]
  ]) assert.equal((await call("/v1/w/" + d, { method: "PUT", headers: J, body: JSON.stringify(body) })).status, 400);
  assert.equal((await call("/v1/w/kurz", { method: "PUT", headers: J, body: JSON.stringify({ ...ok, keys: ["A"] }) })).status, 404); // falsche Kennung: gibt es nicht
  assert.equal((await call("/v1/w/" + dev, { method: "PUT", headers: J, body: "{kaputt" })).status, 400);
  assert.equal((await put(dev, ["A", "A", "B"])).status, 200);
  assert.equal((await call("/v1/w/" + dev, { method: "DELETE" })).status, 200);
});

test("Ereignis geht genau einmal an die Geräte mit Glocke an diesem Titel – nicht an andere, nicht doppelt", async () => {
  got.length = 0;
  const A = id(), B = id(), T = "Smoking Behind the Supermarket with You";
  assert.equal((await put(A, [T, "Frieren – Nach dem Ende der Reise"])).status, 200);
  assert.equal((await put(B, ["Frieren – Nach dem Ende der Reise"])).status, 200);
  news = { t: now(), w: {}, m: {}, e: [[now() + 2, T, 199999, "a", "Neue Staffel angekündigt – startet im Juli 2027"]] };
  const r1 = await run(); assert.equal(r1.sent, 1);
  assert.equal(got.length, 1); assert.equal(got[0].url, "/geraet-" + A);
  const n = await openPush(got[0].body); assert.deepEqual(n, { n: { k: T, t: T, b: "Neue Staffel angekündigt – startet im Juli 2027" } });
  const r2 = await run(); assert.equal(r2.sent, 0); assert.equal(got.length, 1); // schon erledigt
  // ein zweites Ereignis zum selben Titel (Starttermin steht) kommt wieder an
  news.e.push([now() + 3, T, 199999, "d", "Neue Staffel startet am 10. Juli 2027"]);
  assert.equal((await run()).sent, 1); assert.equal((await openPush(got[1].body)).n.b, "Neue Staffel startet am 10. Juli 2027");
  await call("/v1/w/" + A, { method: "DELETE" }); await call("/v1/w/" + B, { method: "DELETE" });
});

test("Alte Ereignisse (vor dem Einschalten der Glocke) kommen nicht; abgemeldete und verschwundene Geräte bekommen nichts mehr", async () => {
  got.length = 0;
  const T = "Kaiju No. 8";
  news = { t: now(), w: {}, m: {}, e: [[now() - 3600, T, 177709, "a", "Neue Staffel angekündigt"]] };
  const A = id(); assert.equal((await put(A, [T])).status, 200);
  assert.equal((await run()).sent, 0); assert.equal(got.length, 0);
  // Gerät, das es beim Mitteilungs-Dienst nicht mehr gibt (410): wird beim ersten Versuch entfernt
  const G = id(), gone = { ...sub(G), endpoint: `http://127.0.0.1:${PORT}/weg-${G}` };
  assert.equal((await put(G, [T], gone)).status, 200);
  news.e.push([now() + 2, T, 177709, "s", "Neue Staffel läuft jetzt"]);
  const r = await run(); assert.equal(r.sent, 2); assert.equal(got.length, 2);
  news.e.push([now() + 3, T, 177709, "d", "Neue Staffel startet am 1. Mai 2027"]);
  assert.equal((await run()).sent, 1); // nur noch A
  // leere Titelliste = abgemeldet
  assert.equal((await put(A, [])).status, 200);
  news.e.push([now() + 4, T, 177710, "a", "Neue Staffel angekündigt"]);
  assert.equal((await run()).devices, 0); assert.equal(got.length, 3);
});

test("news.json nicht erreichbar oder ohne Ereignisse: nichts passiert, kein Fehler", async () => {
  got.length = 0;
  const A = id(); assert.equal((await put(A, ["X"])).status, 200);
  news = { t: now(), w: {}, m: {} }; assert.equal((await run()).sent, 0);
  news = { t: now(), w: {}, m: {}, e: [["kaputt"], [now() + 5, 3, 1, "a", "x"], null] }; assert.equal((await run()).sent, 0);
  assert.equal(got.length, 0);
  await call("/v1/w/" + A, { method: "DELETE" });
});

test("Hintergrund-Dienst: Glocken-Mitteilung mit Titel und Text, ohne Zahl am App-Symbol; Tipp darauf öffnet die Karte", async () => {
  const { default: vm } = await import("node:vm"), { default: fs } = await import("node:fs");
  const shown = [], handlers = {}, badges = [], posted = [], opened = [];
  const req = fn => { const q = {}; setTimeout(() => { q.result = fn(); if (q.onsuccess) q.onsuccess(); }, 0); return q; };
  const store = new Map();
  let clientsL = [];
  const ctx = vm.createContext({ console, crypto: crypto.webcrypto, TextEncoder, TextDecoder, atob, btoa, setTimeout, Uint8Array, DataView, JSON, Promise, String, encodeURIComponent,
    indexedDB: { open: () => req(() => ({ transaction: () => ({ objectStore: () => ({ get: k => req(() => store.get(k)), put: (v, k) => { store.set(k, v); return req(() => k); } }) }) })) },
    importScripts: f => vm.runInContext(fs.readFileSync(path.join(dir, "../..", f), "utf8"), ctx) });
  ctx.globalThis = ctx; ctx.self = { addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { claim() {}, matchAll: async () => clientsL, openWindow: async u => { opened.push(u); } }, registration: { showNotification: async (t, o) => { shown.push({ t, ...o }); } }, navigator: { setAppBadge: async n => { badges.push(n); } } };
  vm.runInContext(fs.readFileSync(path.join(dir, "../../sw.js"), "utf8"), ctx);
  let p; handlers.push({ data: { json: () => ({ n: { k: "Smoking Behind the Supermarket with You", t: "Smoking Behind the Supermarket with You", b: "Neue Staffel angekündigt – startet im Juli 2027" } }) }, waitUntil: x => { p = x; } }); await p;
  assert.equal(shown.length, 1); assert.equal(shown[0].t, "🔔 Smoking Behind the Supermarket with You"); assert.equal(shown[0].body, "Neue Staffel angekündigt – startet im Juli 2027");
  assert.equal(shown[0].tag, "news-Smoking Behind the Supermarket with You"); assert.equal(shown[0].data.news, "Smoking Behind the Supermarket with You"); assert.deepEqual(badges, []);
  // Tipp: App zu → öffnet mit #news=…, App offen → Nachricht an die App
  const click = async () => { let q; handlers.notificationclick({ notification: { close() {}, data: shown[0].data }, waitUntil: x => { q = x; } }); await q; };
  await click(); assert.deepEqual(opened, ["./#news=" + encodeURIComponent("Smoking Behind the Supermarket with You")]);
  clientsL = [{ postMessage: m => posted.push(m), focus: async () => {} }]; await click(); assert.deepEqual(JSON.parse(JSON.stringify(posted)), [{ news: "Smoking Behind the Supermarket with You" }]);
});

// V600: „noch einmal schicken“ – die letzte Meldung zu einem Titel geht auf Wunsch noch einmal raus, aber nur an das Gerät, das fragt
const again = (dev, k, body) => call("/v1/w/" + dev + "/again", { method: "POST", headers: J, body: body === undefined ? JSON.stringify({ k }) : body });
test("Noch einmal schicken: nur das fragende Gerät bekommt die letzte Meldung, die anderen nichts", async () => {
  got.length = 0;
  const A = id(), B = id(), T = "Firefly Wedding";
  assert.equal((await put(A, [T, "Aoashi"])).status, 200);
  assert.equal((await put(B, [T])).status, 200);
  news = { t: now(), w: {}, m: {}, e: [[now() + 2, T, 221606, "a", "Neue Staffel angekündigt – startet voraussichtlich 2027"], [now() + 1, "Aoashi", 1, "a", "Neue Staffel angekündigt"]] };
  assert.equal((await run()).sent, 3); assert.equal(got.length, 3); // einmal regulär an alle mit Glocke: A (2 Titel) und B
  got.length = 0;
  const r = await again(A, T); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true });
  assert.equal(got.length, 1); assert.equal(got[0].url, "/geraet-" + A); // B bekommt nichts
  assert.deepEqual(await openPush(got[0].body), { n: { k: T, t: T, b: "Neue Staffel angekündigt – startet voraussichtlich 2027" } });
  // gleich noch einmal: erst nach einer kurzen Pause
  const r2 = await again(A, T); assert.equal(r2.status, 429); assert.equal((await r2.json()).err, "wait"); assert.equal(got.length, 1);
  // die regulären Meldungen bleiben erledigt – niemand bekommt deshalb etwas doppelt
  assert.equal((await run()).sent, 0); assert.equal(got.length, 1);
  // gibt es zu dem Titel zwei Meldungen, kommt die neueste
  news.e.push([now() + 9, T, 221606, "d", "Neue Staffel startet im Juli 2027"]);
  assert.equal((await run()).sent, 2); got.length = 0;
  const r3 = await again(B, T); assert.equal(r3.status, 200);
  assert.equal(got.length, 1); assert.equal(got[0].url, "/geraet-" + B); assert.equal((await openPush(got[0].body)).n.b, "Neue Staffel startet im Juli 2027");
  await call("/v1/w/" + A, { method: "DELETE" }); await call("/v1/w/" + B, { method: "DELETE" });
});

test("Noch einmal schicken: ohne Glocke, ohne Meldung, mit kaputter Anfrage oder verschwundenem Gerät kommt nichts", async () => {
  got.length = 0;
  const A = id(), C = id(), W = id() + "weg", T = "Firefly Wedding";
  news = { t: now(), w: {}, m: {}, e: [[now() - 5, T, 221606, "a", "Neue Staffel angekündigt"]] };
  assert.equal((await put(A, ["Aoashi", "Blue Lock"])).status, 200);
  let r = await again(A, T); assert.equal(r.status, 404); assert.equal((await r.json()).err, "off");          // bei diesem Titel ist die Glocke aus
  r = await again(C, T); assert.equal(r.status, 404); assert.equal((await r.json()).err, "off");              // Gerät hat gar keine Glocke an
  r = await again(A, "Blue Lock"); assert.equal(r.status, 404); assert.equal((await r.json()).err, "none");   // Glocke an, aber keine Meldung da
  r = await again(A, "", "{kaputt"); assert.equal(r.status, 400);
  r = await again(A, "", JSON.stringify({ k: 7 })); assert.equal(r.status, 400);
  r = await again(A, "", JSON.stringify({ k: "x".repeat(161) })); assert.equal(r.status, 400);
  r = await again(A, "", "x".repeat(700)); assert.equal(r.status, 413);
  assert.equal((await again("kurz", T)).status, 404);                                                          // falsche Kennung: gibt es nicht
  assert.equal((await call("/v1/w/" + A + "/again", { method: "GET" })).status, 404);
  assert.equal(got.length, 0);
  // Gerät gibt es beim Mitteilungs-Dienst nicht mehr (410): abmelden
  assert.equal((await put(W, [T], { endpoint: `http://127.0.0.1:${PORT}/geraet-weg`, p256dh: b64u(uaPub), auth: b64u(auth) })).status, 200);
  r = await again(W, T); assert.equal(r.status, 410); assert.equal((await r.json()).err, "gone");
  r = await again(W, T); assert.equal(r.status, 404); assert.equal((await r.json()).err, "off");
  // news.json nicht erreichbar
  const D = id(); assert.equal((await put(D, [T])).status, 200);
  const keep = news; news = undefined; r = await again(D, T); news = keep; assert.ok(r.status === 404 || r.status === 502);
  await call("/v1/w/" + A, { method: "DELETE" }); await call("/v1/w/" + D, { method: "DELETE" });
});

test("Noch einmal schicken: höchstens 30-mal am Tag je Internet-Anschluss", async () => {
  got.length = 0;
  const T = "Firefly Wedding"; news = { t: now(), w: {}, m: {}, e: [[now() - 5, T, 221606, "a", "Neue Staffel angekündigt"]] };
  let ok = 0, last = null;
  for (let i = 0; i < 40; i++) { const dev = id(); await put(dev, [T]); const r = await again(dev, T); if (r.status === 200) ok++; else { last = r; break; } }
  assert.ok(ok > 0 && ok <= 30, "erlaubt waren " + ok); assert.equal(last.status, 429); assert.equal((await last.json()).err, "quota");
  assert.equal(got.length, ok);
});
