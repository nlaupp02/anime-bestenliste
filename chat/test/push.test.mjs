// Tests für Mitteilungen: der Dienst verschickt sie verschlüsselt (Web Push), der Hintergrund-Dienst der App öffnet sie
import { Miniflare } from "miniflare";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const dir = path.dirname(fileURLToPath(import.meta.url)), E2E = createRequire(import.meta.url)(path.join(dir, "../client/e2e.js"));
const S = crypto.webcrypto.subtle, te = new TextEncoder(), b64u = b => Buffer.from(b).toString("base64url"), room = () => b64u(crypto.randomBytes(32)), id = () => b64u(crypto.randomBytes(16));
const PORT = 8797, got = []; let reply = 201, srv, mf, ua, uaPub, auth;
const call = (p, o = {}) => mf.dispatchFetch("http://chat.test" + p, o);
const waitGot = async n => { for (let i = 0; i < 100 && got.length < n; i++) await new Promise(r => setTimeout(r, 30)); return got.length; };
const hk = async (ikm, salt, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
async function openPush(body) { // so öffnet das Handy eine Mitteilung (RFC 8291)
  const salt = body.subarray(0, 16), as = body.subarray(21, 86), ct = body.subarray(86); assert.equal(body[20], 65);
  const secret = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []) }, ua.privateKey, 256));
  const ikm = await hk(secret, auth, Buffer.concat([te.encode("WebPush: info\0"), uaPub, as]), 32);
  const cek = await hk(ikm, salt, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(ikm, salt, te.encode("Content-Encoding: nonce\0"), 12);
  const pt = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
  assert.equal(pt[pt.length - 1], 2); return JSON.parse(Buffer.from(pt.subarray(0, pt.length - 1)).toString());
}
before(async () => {
  ua = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]); uaPub = Buffer.from(await S.exportKey("raw", ua.publicKey)); auth = crypto.randomBytes(16);
  srv = http.createServer((q, r) => { const c = []; q.on("data", d => c.push(d)); q.on("end", () => { got.push({ url: q.url, h: q.headers, body: Buffer.concat(c) }); r.writeHead(reply); r.end(); }); }).listen(PORT, "127.0.0.1");
  mf = new Miniflare({ modules: true, scriptPath: path.join(dir, "../worker/worker.js"), compatibilityDate: "2025-09-01",
    durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true }, PUSH: { className: "Push", useSQLite: true } },
    bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "*", PUSH_TEST: "1" } });
  await mf.ready;
});
after(async () => { await mf.dispose(); srv.close(); });

test("Mitteilung: nur an die andere Seite, verschlüsselt für genau dieses Gerät, mit Ausweis des Dienstes", async () => {
  const R = room(), dev = id(), sub = { endpoint: `http://127.0.0.1:${PORT}/geraet-1`, p256dh: b64u(uaPub), auth: b64u(auth), side: 1 }, J = { "content-type": "application/json" };
  const key = (await (await call("/v1/push/key")).json()).key; assert.equal(Buffer.from(key, "base64url").length, 65);
  assert.equal((await (await call("/v1/push/key")).json()).key, key); // bleibt derselbe Schlüssel
  for (const bad of [{ ...sub, endpoint: "https://boese.example/x" }, { ...sub, endpoint: "http://web.push.apple.com/x" }, { ...sub, side: 2 }, { ...sub, auth: "x" }, { ...sub, p256dh: "kurz" }])
    assert.equal((await call(`/v1/r/${R}/p/${dev}`, { method: "PUT", headers: J, body: JSON.stringify(bad) })).status, 400);
  assert.equal((await call(`/v1/r/${R}/p/${dev}`, { method: "PUT", headers: J, body: JSON.stringify({ ...sub, endpoint: "https://web.push.apple.com/abc" }) })).status, 200); // echte Adresse von Apple wird angenommen
  assert.equal((await call(`/v1/r/${R}/p/${dev}`, { method: "PUT", headers: J, body: JSON.stringify(sub) })).status, 200);
  const send = (data, h) => call(`/v1/r/${R}/m`, { method: "POST", body: data, headers: h });
  // ohne Kennzeichen (Haken, Reaktionen …) und von derselben Seite: keine Mitteilung
  await send(crypto.randomBytes(256)); await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "1" }); await send(crypto.randomBytes(256), { "x-push": "1" });
  await new Promise(r => setTimeout(r, 400)); assert.equal(got.length, 0);
  // echte Nachricht von der anderen Seite → genau eine Mitteilung
  const pk = crypto.randomBytes(256); await send(pk, { "x-push": "1", "x-side": "0" });
  assert.equal(await waitGot(1), 1); const q = got[0];
  assert.equal(q.url, "/geraet-1"); assert.equal(q.h["content-encoding"], "aes128gcm"); assert.equal(q.h.ttl, "86400");
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(q.h.authorization); assert.ok(m, "Ausweis fehlt"); assert.equal(m[4], key);
  const vk = await S.importKey("raw", Buffer.from(key, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.ok(await S.verify({ name: "ECDSA", hash: "SHA-256" }, vk, Buffer.from(m[3], "base64url"), te.encode(m[1] + "." + m[2])), "Unterschrift stimmt nicht");
  const cl = JSON.parse(Buffer.from(m[2], "base64url").toString()); assert.equal(cl.aud, `http://127.0.0.1:${PORT}`); assert.ok(cl.exp > Date.now() / 1000 && cl.exp < Date.now() / 1000 + 86400); assert.match(cl.sub, /^https:\/\//);
  const data = await openPush(q.body); assert.equal(data.r, R); assert.ok(Buffer.from(data.d, "base64").equals(pk));
  assert.equal(q.body.includes(R), false); // der Mitteilungs-Dienst (Apple) sieht den Raum nicht
  // große Nachricht (z. B. mit Foto): Mitteilung ohne Inhalt
  await send(crypto.randomBytes(4096), { "x-push": "1", "x-side": "0" }); assert.equal(await waitGot(2), 2); const big = await openPush(got[1].body); assert.equal(big.r, R); assert.equal(big.d, undefined);
  // die andere Seite hat die App offen (Live-Verbindung) → keine Mitteilung
  const r = await call(`/v1/r/${R}/ws?side=1`, { headers: { upgrade: "websocket" } }); r.webSocket.accept();
  await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); await new Promise(r => setTimeout(r, 400)); assert.equal(got.length, 2);
  r.webSocket.close(); await new Promise(r => setTimeout(r, 200));
  // Gerät gibt es nicht mehr (410) → wird abgemeldet, danach kommt nichts mehr
  reply = 410; await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); assert.equal(await waitGot(3), 3);
  reply = 201; await new Promise(r => setTimeout(r, 200)); await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); await new Promise(r => setTimeout(r, 400)); assert.equal(got.length, 3);
  // abmelden
  assert.equal((await call(`/v1/r/${R}/p/${dev}`, { method: "PUT", headers: J, body: JSON.stringify(sub) })).status, 200);
  assert.equal((await call(`/v1/r/${R}/p/${dev}`, { method: "DELETE" })).status, 200);
  await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); await new Promise(r => setTimeout(r, 400)); assert.equal(got.length, 3);
  // stumm: bis zum genannten Zeitpunkt bekommt dieses Gerät für diesen Chat keine Mitteilung – danach wieder
  const put = b => call(`/v1/r/${R}/p/${dev}`, { method: "PUT", headers: J, body: JSON.stringify(b) }), quiet = async n => { await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); await new Promise(r => setTimeout(r, 400)); assert.equal(got.length, n); };
  assert.equal((await put({ ...sub, mu: Date.now() + 3600e3 })).status, 200); await quiet(3);            // eine Stunde stumm
  assert.equal((await put({ ...sub, mu: 8640000000000000 })).status, 200); await quiet(3);                // „immer“
  assert.equal((await put({ ...sub, mu: Date.now() - 1000 })).status, 200);                               // abgelaufen
  await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); assert.equal(await waitGot(4), 4);
  assert.equal((await put({ ...sub, mu: "quatsch" })).status, 200);                                       // Unsinn zählt als „nicht stumm“
  await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); assert.equal(await waitGot(5), 5);
  assert.equal((await put({ ...sub, mu: Date.now() + 3600e3 })).status, 200); assert.equal((await put(sub)).status, 200); // Stumm wieder aus
  await send(crypto.randomBytes(256), { "x-push": "1", "x-side": "0" }); assert.equal(await waitGot(6), 6);
  const last = await openPush(got[5].body); assert.equal(last.r, R); assert.equal(JSON.stringify(got[5].headers || {}).includes("mu"), false);
});

test("Hintergrund-Dienst der App: öffnet die Nachricht auf dem Gerät und zeigt Name und Text", async () => {
  const nico = await E2E.newIdentity(), lara = await E2E.newIdentity(), pN = await E2E.pair(nico, lara.pub), pL = await E2E.pair(lara, nico.pub);
  const store = new Map([["p:" + pL.room, { uid: "nico", name: "Nico", mk: pL.mk, me: pL.me }]]), shown = [], handlers = {}, badges = [];
  const req = fn => { const q = {}; setTimeout(() => { q.result = fn(); if (q.onsuccess) q.onsuccess(); }, 0); return q; };
  const ctx = vm.createContext({ console, crypto: crypto.webcrypto, TextEncoder, TextDecoder, atob, btoa, setTimeout, Uint8Array, DataView, JSON, Promise, String, encodeURIComponent,
    indexedDB: { open: () => req(() => ({ transaction: () => ({ objectStore: () => ({ get: k => req(() => store.get(k)), put: (v, k) => { store.set(k, v); return req(() => k); } }) }) })) },
    importScripts: f => vm.runInContext(fs.readFileSync(path.join(dir, "../..", f), "utf8"), ctx) });
  ctx.globalThis = ctx; ctx.self = { addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { claim() {}, matchAll: async () => [] }, registration: { showNotification: async (t, o) => { shown.push({ t, ...o }); } }, navigator: { setAppBadge: async n => { badges.push(n); } } };
  vm.runInContext(fs.readFileSync(path.join(dir, "../../sw.js"), "utf8"), ctx);
  const push = async data => { let p; handlers.push({ data: data === null ? null : { json: () => data }, waitUntil: x => { p = x; } }); await p; return shown[shown.length - 1]; };
  const pk = async (p, ev) => Buffer.from(await E2E.seal(p, { i: E2E.id(), t: "m", ts: Date.now(), ...ev })).toString("base64");
  let n = await push({ r: pL.room, d: await pk(pN, { k: "txt", x: "Hast du Folge 5 gesehen?" }) });
  assert.equal(n.t, "Nico"); assert.equal(n.body, "Hast du Folge 5 gesehen?"); assert.equal(n.tag, "chat-nico"); assert.equal(n.data.uid, "nico");
  n = await push({ r: pL.room, d: await pk(pN, { k: "img", x: "", im: [] }) }); assert.equal(n.body, "📷 Foto");
  n = await push({ r: pL.room }); assert.equal(n.t, "Nico"); assert.equal(n.body, "Neue Nachricht");            // große Nachricht ohne Inhalt
  n = await push({ r: pL.room, d: Buffer.from(crypto.randomBytes(256)).toString("base64") }); assert.equal(n.body, "Neue Nachricht"); // nicht zu öffnen
  n = await push({ r: room() }); assert.equal(n.t, "Neue Nachricht"); assert.equal(n.body, "");                // unbekannter Raum
  n = await push(null); assert.equal(n.t, "Neue Nachricht");
  n = await push({ r: pL.room, d: await pk(pN, { k: "txt", x: "<b>x</b> " + "lang ".repeat(80) }) }); assert.ok(n.body.length <= 180);
  // Zahl am App-Symbol: jede Mitteilung zählt eins weiter, vom Stand, den die App abgelegt hat
  assert.deepEqual(badges, [1, 2, 3, 4, 5, 6, 7]); assert.equal(store.get("badge"), 7);
  store.set("badge", 2); await push({ r: pL.room }); assert.equal(badges[badges.length - 1], 3); assert.equal(store.get("badge"), 3);
  // Reaktion des Freundes auf eine eigene Nachricht: eigene Mitteilung (ersetzt keine ungelesene Nachricht), die Zahl am Symbol bleibt
  const b0 = badges.length;
  n = await push({ r: pL.room, d: Buffer.from(await E2E.seal(pN, { i: E2E.id(), t: "rx", r: E2E.id(), e: "❤️", q: "Wir treffen uns um 9" })).toString("base64") });
  assert.equal(n.t, "Nico"); assert.equal(n.body, "Hat mit ❤️ reagiert: „Wir treffen uns um 9“"); assert.equal(n.tag, "chat-nico-rx"); assert.equal(badges.length, b0);
  n = await push({ r: pL.room, d: Buffer.from(await E2E.seal(pN, { i: E2E.id(), t: "rx", r: E2E.id(), e: "😂" })).toString("base64") }); assert.equal(n.body, "Hat mit 😂 reagiert");
  n = await push({ r: pL.room, d: Buffer.from(await E2E.seal(pN, { i: E2E.id(), t: "rx", r: E2E.id(), e: "x".repeat(40), q: "y" })).toString("base64") }); assert.equal(n.body, "Neue Nachricht"); // zu langes „Emoji“: wird nicht als Reaktion angezeigt
});

test("Hintergrund-Dienst meldet „zugestellt“, sobald die Mitteilung ankommt (V546)", async () => {
  const nico = await E2E.newIdentity(), lara = await E2E.newIdentity(), pN = await E2E.pair(nico, lara.pub), pL = await E2E.pair(lara, nico.pub), R = pL.room;
  const store = new Map([["p:" + R, { uid: "nico", name: "Nico", mk: pL.mk, me: pL.me }]]), shown = [], handlers = {}, calls = [];
  let netMode = "ok";
  const req = fn => { const q = {}; setTimeout(() => { q.result = fn(); if (q.onsuccess) q.onsuccess(); }, 0); return q; };
  // Der Hintergrund-Dienst spricht mit dem echten Dienst (hier: derselbe Dienst wie in den anderen Tests)
  const fetchSw = async (url, o = {}) => {
    calls.push({ url, m: o.method || "GET", h: o.headers || {} });
    if (netMode === "fail") throw new TypeError("kein Netz");
    if (netMode === "429") return new Response(JSON.stringify({ err: "quota" }), { status: 429 });
    assert.ok(url.startsWith("https://anime-chat.nlaupp02.workers.dev/v1/"), url);
    return mf.dispatchFetch("http://chat.test" + url.slice("https://anime-chat.nlaupp02.workers.dev".length), { method: o.method, body: o.body });
  };
  const ctx = vm.createContext({ console, crypto: crypto.webcrypto, TextEncoder, TextDecoder, atob, btoa, setTimeout, clearTimeout, AbortController, Uint8Array, DataView, JSON, Promise, String, Object, Math, Date, encodeURIComponent, fetch: fetchSw,
    indexedDB: { open: () => req(() => ({ transaction: () => ({ objectStore: () => ({ get: k => req(() => store.get(k)), put: (v, k) => { store.set(k, v); return req(() => k); } }) }) })) },
    importScripts: f => vm.runInContext(fs.readFileSync(path.join(dir, "../..", f), "utf8"), ctx) });
  ctx.globalThis = ctx; ctx.self = { addEventListener: (n, f) => { handlers[n] = f; }, skipWaiting() {}, clients: { claim() {}, matchAll: async () => [] }, registration: { showNotification: async (t, o) => { shown.push({ t, ...o }); } }, navigator: { setAppBadge: async () => {} } };
  vm.runInContext(fs.readFileSync(path.join(dir, "../../sw.js"), "utf8"), ctx);
  const push = async data => { let p; handlers.push({ data: data === null ? null : { json: () => data }, waitUntil: x => { p = x; } }); await p; return shown[shown.length - 1]; };
  const msg = async (ts, ev) => Buffer.from(await E2E.seal(pN, { i: E2E.id(), t: "m", ts, k: "txt", x: "Hallo", ...ev })).toString("base64");
  // Was liegt im Raum? So sieht es Nicos App (der Absender), wenn sie die Pakete abholt.
  const marks = async () => { const j = await (await call("/v1/r/" + R + "/m?after=0")).json(), out = [];
    for (const it of j.items) { let ev = null; try { ev = await E2E.open(pN, Buffer.from(it.d, "base64")); } catch (e) {} if (ev && ev.t === "dl") out.push({ at: ev.at, mine: ev.mine, s: it.s }); } return out; };
  const T1 = Date.now() - 5000, T2 = T1 + 2000;
  // 1) Nachricht kommt an: Mitteilung UND ein „angekommen“-Paket mit dem Zeitstempel der Nachricht – für Nico ist es vom Freund (nicht „mine“)
  let n = await push({ r: R, d: await msg(T1) }); assert.equal(n.body, "Hallo");
  let mk = await marks(); assert.equal(mk.length, 1); assert.equal(mk[0].at, T1); assert.equal(mk[0].mine, false);
  const post1 = calls.filter(c => c.m === "POST"); assert.equal(post1.length, 1); assert.equal(post1[0].url, "https://anime-chat.nlaupp02.workers.dev/v1/r/" + R + "/m");
  assert.deepEqual(post1[0].h, {}); // keine Mitteilung beim Absender auslösen (kein x-push), keine Anmeldung
  assert.equal(store.get("dl:" + R).at, T1);
  // 2) dieselbe Mitteilung noch einmal: nichts Neues
  await push({ r: R, d: await msg(T1) }); assert.equal((await marks()).length, 1); assert.equal(calls.filter(c => c.m === "POST").length, 1);
  // 3) nächste Nachricht: neuer Haken, der alte ist beim Dienst wieder weg (es liegt immer nur einer dort)
  await push({ r: R, d: await msg(T2) }); mk = await marks(); assert.equal(mk.length, 1); assert.equal(mk[0].at, T2); assert.equal(calls.filter(c => c.m === "DELETE").length, 1);
  // 4) eine ältere Nachricht, deren Mitteilung später ankommt: kein Rückschritt
  await push({ r: R, d: await msg(T1 + 500) }); mk = await marks(); assert.equal(mk.length, 1); assert.equal(mk[0].at, T2);
  // 5) Reaktion des Freundes: Mitteilung ja, „angekommen“ nein
  const c5 = calls.length; n = await push({ r: R, d: Buffer.from(await E2E.seal(pN, { i: E2E.id(), t: "rx", r: E2E.id(), e: "❤️" })).toString("base64") }); assert.equal(n.body, "Hat mit ❤️ reagiert"); assert.equal(calls.length, c5);
  // 6) eigenes Echo, unlesbares Paket, unbekannter Raum, leere Mitteilung: nichts melden
  await push({ r: R, d: Buffer.from(await E2E.seal(pL, { i: E2E.id(), t: "m", ts: Date.now(), k: "txt", x: "von mir" })).toString("base64") });
  await push({ r: R, d: Buffer.from(crypto.randomBytes(256)).toString("base64") }); await push({ r: room() }); await push(null);
  assert.equal(calls.length, c5); assert.equal((await marks())[0].at, T2);
  // 7) große Nachricht (Mitteilung ohne Inhalt): angekommen ist sie trotzdem – gemeldet wird „bis jetzt“
  const t7 = Date.now(); await push({ r: R }); mk = await marks(); assert.equal(mk.length, 1); assert.ok(mk[0].at >= t7 && mk[0].at <= Date.now());
  // 8) kein Netz: die Mitteilung kommt trotzdem, nichts geht kaputt, der Stand bleibt – beim nächsten Mal klappt es wieder
  const before8 = store.get("dl:" + R).at, T8 = Date.now() + 1000; netMode = "fail";
  const s8 = shown.length; n = await push({ r: R, d: await msg(T8, { x: "ohne Netz" }) }); assert.equal(shown.length, s8 + 1); assert.equal(n.body, "ohne Netz"); assert.equal(store.get("dl:" + R).at, before8);
  netMode = "429"; await push({ r: R, d: await msg(T8, { x: "Dienst voll" }) }); assert.equal(store.get("dl:" + R).at, before8);
  netMode = "ok"; await push({ r: R, d: await msg(T8, { x: "wieder da" }) }); mk = await marks(); assert.equal(mk.length, 1); assert.equal(mk[0].at, T8); assert.equal(store.get("dl:" + R).at, T8);
  // 9) Zeitstempel weit in der Zukunft (falsch gestellte Uhr beim Absender): höchstens zehn Minuten voraus
  await push({ r: R, d: await msg(Date.now() + 864e5) }); mk = await marks(); assert.equal(mk.length, 1); assert.ok(mk[0].at <= Date.now() + 6e5 + 50);
  assert.equal(shown.every(x => x.t === "Nico" || x.t === "Neue Nachricht"), true);
});
