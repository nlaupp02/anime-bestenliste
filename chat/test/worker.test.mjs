// Tests für den Cloudflare-Dienst (läuft lokal in miniflare, genau wie später bei Cloudflare)
import { Miniflare } from "miniflare";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const b64u = b => Buffer.from(b).toString("base64url");
const token = (sub, o = {}, key = privateKey, kid = "k1") => {
  const now = Math.floor(Date.now() / 1000);
  const h = b64u(JSON.stringify({ alg: "RS256", kid, typ: "JWT" }));
  const c = b64u(JSON.stringify({ iss: "https://securetoken.google.com/anime-bestenliste", aud: "anime-bestenliste", sub, user_id: sub, iat: now - 5, exp: now + 3600, auth_time: now - 100, ...o }));
  return h + "." + c + "." + b64u(crypto.sign("RSA-SHA256", Buffer.from(h + "." + c), key));
};
const room = () => b64u(crypto.randomBytes(32));
const id = () => b64u(crypto.randomBytes(16));
let mf, mfR2, mfR2v, mfP;
const call = (p, o = {}) => mf.dispatchFetch("http://chat.test" + p, o);
const auth = (uid, o) => ({ authorization: "Bearer " + token(uid, o) });
const opts = (r2, extra = {}) => ({
  modules: true, scriptPath: path.join(dir, "../worker/worker.js"), compatibilityDate: "2025-09-01",
  durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true } },
  ...(r2 ? { r2Buckets: ["BLOBS"] } : {}),
  bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "https://nlaupp02.github.io", FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: "99999999999999", ...extra },
});
before(async () => { mf = new Miniflare(opts(false)); mfR2 = new Miniflare(opts(true)); mfR2v = new Miniflare(opts(true, { R2_MAX: String(5 * 1048576), FILES_MAX: String(7 * 1048576) })); await mf.ready; await mfR2.ready; await mfR2v.ready;
  mfP = new Miniflare(opts(true, { PASS_FROM: "0", FB_FRIENDS_JSON: JSON.stringify({ nico: 2, lara: 1, fremd: 0 }) })); await mfP.ready; });
after(async () => { await mf.dispose(); await mfR2.dispose(); await mfR2v.dispose(); await mfP.dispose(); });

test("Ping, unbekannte Wege, CORS", async () => {
  let r = await call("/v1/ping"); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { ok: true, v: 1 });
  assert.equal(r.headers.get("access-control-allow-origin"), "null"); assert.equal(r.headers.get("cache-control"), "no-store");
  r = await call("/v1/ping", { headers: { origin: "https://nlaupp02.github.io" } }); assert.equal(r.headers.get("access-control-allow-origin"), "https://nlaupp02.github.io");
  r = await call("/v1/ping", { headers: { origin: "http://127.0.0.1:8765" } }); assert.equal(r.headers.get("access-control-allow-origin"), "http://127.0.0.1:8765");
  r = await call("/v1/ping", { headers: { origin: "https://boese.example" } }); assert.equal(r.headers.get("access-control-allow-origin"), "null");
  assert.equal((await call("/v2/ping")).status, 404); assert.equal((await call("/v1/nix")).status, 404);
  r = await call("/v1/r/" + room() + "/m", { method: "OPTIONS", headers: { origin: "https://nlaupp02.github.io" } });
  assert.equal(r.status, 204); assert.match(r.headers.get("access-control-allow-headers"), /authorization/);
  assert.equal((await call("/v1/r/kurz/m")).status, 404); // Raum-Nummer muss 43 Zeichen haben
});

test("Raum: Pakete ablegen und der Reihe nach abholen", async () => {
  const R = room();
  let r = await call(`/v1/r/${R}/m`); assert.deepEqual(await r.json(), { items: [], more: false });
  const a = crypto.randomBytes(256), b = crypto.randomBytes(1024), c = crypto.randomBytes(512);
  for (const [i, d] of [a, b, c].entries()) { r = await call(`/v1/r/${R}/m`, { method: "POST", body: d }); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { seq: i + 1 }); }
  let j = await (await call(`/v1/r/${R}/m`)).json();
  assert.equal(j.items.length, 3); assert.deepEqual(j.items.map(x => x.s), [1, 2, 3]);
  assert.ok(Buffer.from(j.items[0].d, "base64").equals(a)); assert.ok(Buffer.from(j.items[2].d, "base64").equals(c));
  j = await (await call(`/v1/r/${R}/m?after=2`)).json(); assert.deepEqual(j.items.map(x => x.s), [3]);
  j = await (await call(`/v1/r/${R}/m?after=0&limit=2`)).json(); assert.equal(j.items.length, 2); assert.equal(j.more, true);
  // ein anderer Raum sieht davon nichts
  j = await (await call(`/v1/r/${room()}/m`)).json(); assert.equal(j.items.length, 0);
  // zu groß oder leer wird abgelehnt
  assert.equal((await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(65537) })).status, 413);
  assert.equal((await call(`/v1/r/${R}/m`, { method: "POST", body: new Uint8Array(0) })).status, 413);
  // „schreibt …“ wird nur weitergereicht, nicht gespeichert
  r = await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256), headers: { "x-eph": "1" } }); assert.deepEqual(await r.json(), { seq: 0 });
  j = await (await call(`/v1/r/${R}/m?after=3`)).json(); assert.equal(j.items.length, 0);
});

test("Live-Verbindung: der andere bekommt das Paket sofort, der Absender eine Bestätigung", async () => {
  const R = room();
  const open = async () => { const r = await call(`/v1/r/${R}/ws`, { headers: { upgrade: "websocket" } }); assert.equal(r.status, 101); const ws = r.webSocket; ws.accept(); const q = []; let wake = null; ws.addEventListener("message", e => { q.push(e.data); if (wake) { wake(); wake = null; } }); const next = async () => { for (let i = 0; i < 100 && !q.length; i++) await new Promise(res => { wake = res; setTimeout(res, 30); }); assert.ok(q.length, "kein Paket angekommen"); return q.shift(); }; return { ws, next, q }; };
  const A = await open(), B = await open();
  const data = crypto.randomBytes(512), tag = Buffer.from([9, 8, 7, 6]);
  A.ws.send(Buffer.concat([Buffer.from([0]), tag, data]));
  const got = Buffer.from(await B.next()); assert.equal(got.length, 9 + 512); assert.equal(got[0], 0); assert.equal(got.readDoubleBE(1), 1); assert.ok(got.subarray(9).equals(data));
  const ack = Buffer.from(await A.next()); assert.equal(ack.length, 14); assert.equal(ack[0], 1); assert.ok(ack.subarray(1, 5).equals(tag)); assert.equal(ack.readDoubleBE(5), 1); assert.equal(ack[13], 0);
  // über HTTP abgelegt → kommt bei beiden live an
  await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256) });
  assert.equal(Buffer.from(await A.next()).readDoubleBE(1), 2); assert.equal(Buffer.from(await B.next()).readDoubleBE(1), 2);
  // nur weiterreichen („schreibt …“): Nummer 0, nichts gespeichert
  B.ws.send(Buffer.concat([Buffer.from([1]), tag, crypto.randomBytes(256)]));
  assert.equal(Buffer.from(await A.next()).readDoubleBE(1), 0); const ack2 = Buffer.from(await B.next()); assert.equal(ack2[0], 1); assert.equal(ack2.readDoubleBE(5), 0);
  // zu großes Paket: Fehler in der Bestätigung, nichts beim anderen
  A.ws.send(Buffer.concat([Buffer.from([0]), tag, crypto.randomBytes(65537)]));
  const ack3 = Buffer.from(await A.next()); assert.equal(ack3.readDoubleBE(5), -1); assert.equal(ack3[13], 1);
  const j = await (await call(`/v1/r/${R}/m`)).json(); assert.equal(j.items.length, 2);
  A.ws.send("ping"); assert.equal(await A.next(), "pong");
  A.ws.close(); B.ws.close();
  assert.equal((await call(`/v1/r/${R}/ws`)).status, 426);
});

test("Raum aufräumen: bis zu einer Nummer oder ein einzelnes Paket", async () => {
  const R = room();
  for (let i = 0; i < 6; i++) await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256) });
  assert.equal((await call(`/v1/r/${R}/m?upto=3`, { method: "DELETE" })).status, 200);
  let j = await (await call(`/v1/r/${R}/m`)).json(); assert.deepEqual(j.items.map(x => x.s), [4, 5, 6]);
  assert.equal((await call(`/v1/r/${R}/m?s=5`, { method: "DELETE" })).status, 200);
  j = await (await call(`/v1/r/${R}/m`)).json(); assert.deepEqual(j.items.map(x => x.s), [4, 6]);
  assert.equal((await call(`/v1/r/${R}/m`, { method: "DELETE" })).status, 400);
  // Nummern werden nie neu vergeben
  const r = await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256) }); assert.deepEqual(await r.json(), { seq: 7 });
  await call(`/v1/r/${R}/m?upto=99`, { method: "DELETE" });
  assert.deepEqual(await (await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256) })).json(), { seq: 8 });
});

test("Raum: höchstens 30 MB Nachrichten am Tag", async () => {
  const R = room(), big = crypto.randomBytes(65536); let ok = 0, st = 0;
  for (let i = 0; i < 485; i++) { const r = await call(`/v1/r/${R}/m`, { method: "POST", body: big }); if (r.status === 200) ok++; else { st = r.status; break; } }
  assert.equal(ok, 480); assert.equal(st, 429);
});

for (const [name, get] of [["eingebauter Speicher", () => mf], ["R2-Speicher", () => mfR2]]) {
  test("Fotos und Dateien (" + name + "): ablegen, holen, löschen", async () => {
    const c = (p, o = {}) => get().dispatchFetch("http://chat.test" + p, o);
    const R = room(), I = id(), data = crypto.randomBytes(3 * 1048576 + 12345);
    const put = (r, i, d) => c(`/v1/r/${r}/b/${i}`, { method: "PUT", body: d, headers: { "content-length": String(d.length) } });
    let r = await put(R, I, data); assert.equal(r.status, 200);
    r = await c(`/v1/r/${R}/b/${I}`); assert.equal(r.status, 200); assert.equal(r.headers.get("content-length"), String(data.length)); assert.ok(Buffer.from(await r.arrayBuffer()).equals(data));
    assert.equal((await put(R, I, data)).status, 409);                       // nichts überschreiben
    assert.equal((await c(`/v1/r/${room()}/b/${I}`)).status, 404);           // anderer Raum: nicht da
    assert.equal((await c(`/v1/r/${R}/b/x`)).status, 400);
    const small = crypto.randomBytes(65536), I2 = id();                      // kleines Paket, genau 64 KB
    assert.equal((await put(R, I2, small)).status, 200); assert.ok(Buffer.from(await (await c(`/v1/r/${R}/b/${I2}`)).arrayBuffer()).equals(small));
    r = await c(`/v1/r/${R}/b/${I}`, { method: "DELETE" }); assert.equal(r.status, 200);
    assert.equal((await c(`/v1/r/${R}/b/${I}`)).status, 404);
    assert.equal((await c(`/v1/r/${R}/b/${I}`, { method: "DELETE" })).status, 200); // zweimal löschen schadet nicht
    assert.equal((await put(R, I, small)).status, 200);                      // nach dem Löschen wieder frei
    assert.equal((await c(`/v1/r/${R}/b/${id()}`, { method: "PUT", body: new Uint8Array(0), headers: { "content-length": "0" } })).status, 413);
  });
}

test("Speicher eines Chats: Zahlen für Fotos/Dateien und Nachrichten", async () => {
  const R = room(), big = crypto.randomBytes(2 * 1048576), msg = crypto.randomBytes(3000);
  let r = await call(`/v1/r/${R}/s`); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { b: 0, db: 0, n: 0, max: 15 * 1073741824 });
  assert.equal((await call(`/v1/r/${R}/m`, { method: "POST", body: msg })).status, 200);
  assert.equal((await call(`/v1/r/${R}/m`, { method: "POST", body: msg })).status, 200);
  const I = id(); assert.equal((await call(`/v1/r/${R}/b/${I}`, { method: "PUT", body: big, headers: { "content-length": String(big.length) } })).status, 200);
  let j = await (await call(`/v1/r/${R}/s`)).json(); assert.equal(j.b, big.length); assert.equal(j.db, 6000); assert.equal(j.n, 2);
  assert.equal((await call(`/v1/r/${R}/b/${I}`, { method: "DELETE" })).status, 200);
  j = await (await call(`/v1/r/${R}/s`)).json(); assert.equal(j.b, 0, "nach dem Löschen wieder frei");
  assert.equal((await call(`/v1/r/x/s`)).status, 404); assert.equal((await call(`/v1/r/${R}/s`, { method: "POST" })).status, 404);
});

test("R2 voll: Fotos kommen in den eingebauten Speicher, alte Fotos bleiben auffindbar, nichts wird überschrieben", async () => {
  const c = (p, o = {}) => mfR2v.dispatchFetch("http://chat.test" + p, o), bucket = await mfR2v.getR2Bucket("BLOBS");
  const put = (r, i, d) => c(`/v1/r/${r}/b/${i}`, { method: "PUT", body: d, headers: { "content-length": String(d.length) } });
  const R = room(), A = id(), B = id(), C = id(), a = crypto.randomBytes(3 * 1048576), b = crypto.randomBytes(3 * 1048576), cc = crypto.randomBytes(2 * 1048576);
  assert.equal((await put(R, A, a)).status, 200); assert.ok(await bucket.head(`r/${R}/${A}`), "A liegt in R2");
  assert.equal((await put(R, B, b)).status, 200); assert.equal(await bucket.head(`r/${R}/${B}`), null, "B passt nicht mehr in R2 (Grenze 5 MB)");
  assert.ok(Buffer.from(await (await c(`/v1/r/${R}/b/${A}`)).arrayBuffer()).equals(a), "A aus R2");
  assert.ok(Buffer.from(await (await c(`/v1/r/${R}/b/${B}`)).arrayBuffer()).equals(b), "B aus dem eingebauten Speicher");
  assert.equal((await put(R, B, cc)).status, 409, "altes Foto im eingebauten Speicher wird nicht überschrieben, obwohl R2 Platz hätte");
  assert.equal((await put(R, A, cc)).status, 409, "Foto in R2 wird nicht überschrieben");
  assert.equal((await c(`/v1/r/${R}/b/${A}`, { method: "DELETE" })).status, 200); assert.equal(await bucket.head(`r/${R}/${A}`), null);
  assert.equal((await c(`/v1/r/${R}/b/${A}`)).status, 404);
  assert.equal((await put(R, C, cc)).status, 200); assert.ok(await bucket.head(`r/${R}/${C}`), "nach dem Löschen ist in R2 wieder Platz");
  assert.equal((await c(`/v1/r/${R}/b/${B}`, { method: "DELETE" })).status, 200); assert.equal((await c(`/v1/r/${R}/b/${B}`)).status, 404, "Löschen im eingebauten Speicher");
  assert.equal((await c(`/v1/r/${R}/b/${C}`, { method: "DELETE" })).status, 200);
  const D = id(), d = crypto.randomBytes(5 * 1048576);                         // alles gelöscht: der Zähler ist wieder bei 0, also passen genau 5 MB
  assert.equal((await put(R, D, d)).status, 200); assert.ok(await bucket.head(`r/${R}/${D}`), "Zähler stimmt nach dem Löschen");
  // R2 ist jetzt voll (5 MB): weitere Fotos in den eingebauten Speicher, dort aber höchstens 7 MB – der Rest bleibt für Nachrichten
  const E = id(), F = id(), G = id(), e4 = crypto.randomBytes(4 * 1048576);
  assert.equal((await put(R, E, e4)).status, 200); assert.equal(await bucket.head(`r/${R}/${E}`), null);
  assert.equal((await put(R, F, e4)).status, 507, "eingebauter Speicher für Fotos voll (4 + 4 > 7 MB)");
  assert.equal((await c(`/v1/r/${R}/b/${F}`)).status, 404, "abgelehntes Foto liegt nirgends");
  assert.equal((await c(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(1000) })).status, 200, "Nachrichten gehen trotzdem");
  assert.equal((await c(`/v1/r/${R}/b/${E}`, { method: "DELETE" })).status, 200);
  assert.equal((await put(R, G, e4)).status, 200, "nach dem Löschen wieder Platz im eingebauten Speicher");
  const big = crypto.randomBytes(100 * 1048576 + 1);
  assert.equal((await put(R, id(), big)).status, 413, "über 100 MB: abgelehnt");
});

test("Schlüssel eines Kontos: nur mit gültiger Anmeldung ablegen, jeder darf lesen", async () => {
  const pub = crypto.randomBytes(65).toString("base64");
  assert.equal((await call("/v1/key/u1")).status, 404);
  assert.equal((await call("/v1/key", { method: "PUT", body: JSON.stringify({ pub }) })).status, 401); // ohne Anmeldung
  const bad = [
    { authorization: "Bearer " + token("u1", {}, other.privateKey) },                 // falsch unterschrieben
    auth("u1", { aud: "anderes-projekt" }), auth("u1", { iss: "https://securetoken.google.com/x" }),
    auth("u1", { exp: Math.floor(Date.now() / 1000) - 10 }),                           // abgelaufen
    { authorization: "Bearer " + token("u1", {}, privateKey, "unbekannt") }, { authorization: "Bearer a.b.c" }, auth(""),
  ];
  for (const h of bad) assert.equal((await call("/v1/key", { method: "PUT", body: JSON.stringify({ pub }), headers: h })).status, 401);
  let r = await call("/v1/key", { method: "PUT", body: JSON.stringify({ pub }), headers: auth("u1") }); assert.equal(r.status, 200);
  r = await call("/v1/key/u1"); assert.equal(r.status, 200); const k = await r.json(); assert.equal(k.pub, pub); assert.ok(k.t > 0);
  assert.equal((await call("/v1/key/u2")).status, 404);
  assert.equal((await call("/v1/key", { method: "PUT", body: JSON.stringify({ pub: "<script>" }), headers: auth("u1") })).status, 400);
  assert.equal((await call("/v1/key", { method: "PUT", body: "kein json", headers: auth("u1") })).status, 400);
});

test("PIN-Sicherung: richtige PIN öffnet, nach 10 falschen wird gesperrt", async () => {
  const A = b64u(crypto.randomBytes(32)), salt = b64u(crypto.randomBytes(16)), it = 600000, blob = crypto.randomBytes(900).toString("base64"), H = { ...auth("u9"), "content-type": "application/json" };
  let r = await call("/v1/bk", { headers: auth("u9") }); assert.deepEqual(await r.json(), { exists: false, salt: null, it: 0, left: 10, wait: 0 });
  assert.equal((await call("/v1/bk", {})).status, 401);
  assert.equal((await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: A }), headers: H })).status, 404);
  r = await call("/v1/bk", { method: "PUT", body: JSON.stringify({ auth: A, blob, salt, it }), headers: H }); assert.equal(r.status, 200);
  r = await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: A }), headers: H }); assert.equal(r.status, 200); assert.equal((await r.json()).blob, blob);
  // ein anderes Konto kommt nicht dran
  assert.equal((await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: A }), headers: { ...auth("u8"), "content-type": "application/json" } })).status, 404);
  for (let i = 1; i <= 9; i++) { r = await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: b64u(crypto.randomBytes(32)) }), headers: H }); assert.equal(r.status, 403); assert.equal((await r.json()).left, 10 - i); }
  // richtige PIN setzt den Zähler zurück
  r = await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: A }), headers: H }); assert.equal(r.status, 200);
  for (let i = 1; i <= 10; i++) { r = await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: "falsch" + i }), headers: H }); assert.equal(r.status, 403); }
  const last = await r.json(); assert.equal(last.left, 0); assert.ok(last.wait > 23 * 3600e3);
  // gesperrt: auch die richtige PIN geht jetzt nicht mehr
  r = await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: A }), headers: H }); assert.equal(r.status, 429); assert.ok((await r.json()).wait > 0);
  r = await call("/v1/bk", { headers: auth("u9") }); const st = await r.json(); assert.equal(st.exists, true); assert.equal(st.salt, salt); assert.equal(st.it, it); assert.equal(st.left, 0); assert.ok(st.wait > 0);
  // vom Gerät, das den Schlüssel noch hat: neue PIN setzen hebt die Sperre auf
  const A2 = b64u(crypto.randomBytes(32));
  r = await call("/v1/bk", { method: "PUT", body: JSON.stringify({ auth: A2, blob, salt, it }), headers: H }); assert.equal(r.status, 200);
  r = await call("/v1/bk/open", { method: "POST", body: JSON.stringify({ auth: A2 }), headers: H }); assert.equal(r.status, 200);
  assert.equal((await call("/v1/bk", { method: "PUT", body: JSON.stringify({ auth: A2 }), headers: H })).status, 400);
  assert.equal((await call("/v1/bk", { method: "PUT", body: JSON.stringify({ auth: A2, blob, salt, it: 10 }), headers: H })).status, 400); // zu wenige Runden
});

test("Tages-Limit: nicht beliebig viele neue Räume von einem Anschluss", async () => {
  const H = { "cf-connecting-ip": "203.0.113.77" }; let ok = 0, blocked = 0;
  for (let i = 0; i < 64; i++) { const r = await call(`/v1/r/${room()}/m`, { method: "POST", body: crypto.randomBytes(256), headers: H }); if (r.status === 200) ok++; else if (r.status === 429) blocked++; }
  assert.equal(ok, 60); assert.equal(blocked, 4);
  // ein schon bestehender Raum geht weiter, ein anderer Anschluss auch
  const R = room(); assert.equal((await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256), headers: { "cf-connecting-ip": "203.0.113.78" } })).status, 200);
  assert.equal((await call(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256), headers: H })).status, 200);
});

test("V523: Hochladen nur mit Pass – den gibt es nur angemeldet und mit mindestens einem Freund", async () => {
  const c = (p, o = {}) => mfP.dispatchFetch("http://chat.test" + p, o);
  const put = (r, i, d, pass) => c(`/v1/r/${r}/b/${i}`, { method: "PUT", body: d, headers: { "content-length": String(d.length), ...(pass ? { "x-pass": pass } : {}) } });
  const R = room(), data = crypto.randomBytes(3000);
  // ohne Pass: abgelehnt, es wird nichts gespeichert
  let r = await put(R, id(), data); assert.equal(r.status, 401); assert.deepEqual(await r.json(), { err: "pass" });
  // Pass holen: ohne Anmeldung nein, mit fremdem Schlüssel nein, ohne Freunde nein
  assert.equal((await c("/v1/pass", { method: "POST" })).status, 401);
  assert.equal((await c("/v1/pass", { method: "POST", headers: { authorization: "Bearer " + token("nico", {}, other.privateKey) } })).status, 401);
  r = await c("/v1/pass", { method: "POST", headers: auth("fremd") }); assert.equal(r.status, 403); assert.deepEqual(await r.json(), { err: "friend" });
  assert.equal((await c("/v1/pass", { method: "POST", headers: auth("unbekannt") })).status, 403);
  assert.equal((await c("/v1/pass", { method: "PUT", headers: auth("nico") })).status, 405); // nur POST (GET zeigt die Zahlen)
  // mit Freund: Pass ohne Konto darin
  r = await c("/v1/pass", { method: "POST", headers: auth("nico") }); assert.equal(r.status, 200);
  const j = await r.json(); assert.match(j.pass, /^\d{10}\.[A-Za-z0-9_-]{43}$/); assert.equal(j.ttl, 43200);
  assert.ok(!j.pass.includes("nico") && !Buffer.from(j.pass.split(".")[1], "base64url").toString("latin1").includes("nico"));
  const exp = +j.pass.split(".")[0], now = Date.now() / 1000; assert.ok(exp > now + 43000 && exp <= now + 43201);
  // mit Pass: geht, Foto ist da
  const I = id(); r = await put(R, I, data, j.pass); assert.equal(r.status, 200);
  assert.ok(Buffer.from(await (await c(`/v1/r/${R}/b/${I}`)).arrayBuffer()).equals(data));
  // derselbe Pass gilt auch für andere Räume, ein zweiter Freund bekommt einen eigenen
  assert.equal((await put(room(), id(), data, j.pass)).status, 200);
  const j2 = await (await c("/v1/pass", { method: "POST", headers: auth("lara") })).json(); assert.equal((await put(R, id(), data, j2.pass)).status, 200);
  // verändert, ausgedacht, abgelaufen oder zu lange gültig: abgelehnt
  const [e, sig] = j.pass.split(".");
  const flip = sig.slice(0, -2) + (sig.at(-2) === "A" ? "B" : "A") + sig.at(-1);
  for (const bad of [e + "." + flip, (+e + 100) + "." + sig, (+e - 50000) + "." + sig, "1700000000." + sig, (Math.floor(now) + 99999) + "." + sig, "x", e, j.pass + "x"])
    assert.equal((await put(R, id(), data, bad)).status, 401, "falscher Pass: " + bad.slice(0, 20));
  // ein Pass von einem anderen Dienst (anderer geheimer Schlüssel) gilt hier nicht
  const fremdPass = await (await mfR2.dispatchFetch("http://chat.test/v1/pass", { method: "POST", headers: auth("nico") })).json();
  if (fremdPass.pass) assert.equal((await put(R, id(), data, fremdPass.pass)).status, 401);
  // Holen und Löschen gehen weiter ohne Pass (die Raum- und Foto-Nummer ist der Schlüssel)
  assert.equal((await c(`/v1/r/${R}/b/${I}`, { method: "DELETE" })).status, 200);
  // CORS erlaubt die Kopfzeile
  r = await c(`/v1/r/${R}/b/${id()}`, { method: "OPTIONS", headers: { origin: "https://nlaupp02.github.io" } }); assert.match(r.headers.get("access-control-allow-headers"), /x-pass/);
  // Zahlen zum Prüfen: nur Gründe und Anzahl, keine Konten
  const st = await (await c("/v1/pass")).json(); assert.equal(st.need, true); assert.equal(st.from, "1970-01-01");
  assert.ok(st.last24h.ok >= 2 && st.last24h.friend >= 2 && st.last24h.auth >= 2, JSON.stringify(st)); assert.ok(!JSON.stringify(st).includes("nico"));
  const st0 = await (await call("/v1/pass")).json(); assert.equal(st0.need, false);
  // vor dem Stichtag (Übergang) geht es noch ohne Pass
  assert.equal((await call(`/v1/r/${room()}/b/${id()}`, { method: "PUT", body: data, headers: { "content-length": String(data.length) } })).status, 200);
});

test("V614: Kreis – mit OWNER_UID bekommt nur der Betreiber und wer mit ihm befreundet ist einen Pass, Text geht für alle weiter", async () => {
  // nico = Betreiber · lara ist mit nico befreundet · lucas nur mit lara (Freund eines Freundes) · fremd hat niemanden · wackel: Firebase antwortet nicht
  const lists = { lara: ["nico", "lucas"], lucas: ["lara"], fremd: [], wackel: null, zwei: ["x", "nina"] };
  const mk = async extra => { const m = new Miniflare(opts(true, { PASS_FROM: "0", FB_LISTS_JSON: JSON.stringify(lists), FB_FRIENDS_JSON: JSON.stringify({ nico: 1, lara: 2, lucas: 1, fremd: 0 }), ...extra })); await m.ready; return m; };
  const mfK = await mk({ OWNER_UID: "nico" });
  try {
    const c = (p, o = {}) => mfK.dispatchFetch("http://chat.test" + p, o);
    const pass = async uid => { const r = await c("/v1/pass", { method: "POST", headers: auth(uid) }); return { status: r.status, j: await r.json() }; };
    const put = (r, i, d, ps) => c(`/v1/r/${r}/b/${i}`, { method: "PUT", body: d, headers: { "content-length": String(d.length), ...(ps ? { "x-pass": ps } : {}) } });
    const R = room(), data = crypto.randomBytes(3000);
    // der Betreiber selbst und sein Freund: Pass, Hochladen klappt
    const pn = await pass("nico"); assert.equal(pn.status, 200); assert.match(pn.j.pass, /^\d{10}\.[A-Za-z0-9_-]{43}$/);
    const pl = await pass("lara"); assert.equal(pl.status, 200);
    assert.equal((await put(R, id(), data, pn.j.pass)).status, 200); assert.equal((await put(R, id(), data, pl.j.pass)).status, 200);
    // Freund eines Freundes (hat Freunde, aber nicht den Betreiber), Konto ohne Freunde, unbekanntes Konto: kein Pass
    for (const uid of ["lucas", "fremd", "unbekannt", "zwei"]) { const x = await pass(uid); assert.equal(x.status, 403, uid); assert.deepEqual(x.j, { err: "friend" }); }
    // ohne Pass wird nichts gespeichert
    assert.equal((await put(R, id(), data)).status, 401);
    // Firebase antwortet nicht: 503 (die App versucht es später wieder), kein Pass aus Versehen
    const pw = await pass("wackel"); assert.equal(pw.status, 503); assert.deepEqual(pw.j, { err: "check" });
    // ohne Anmeldung oder mit falscher Unterschrift: wie bisher 401
    assert.equal((await c("/v1/pass", { method: "POST" })).status, 401);
    assert.equal((await c("/v1/pass", { method: "POST", headers: { authorization: "Bearer " + token("nico", {}, other.privateKey) } })).status, 401);
    // Text braucht weiter keinen Pass – auch für Konten außerhalb des Kreises (Räume kennen keine Konten)
    const r = await c(`/v1/r/${R}/m`, { method: "POST", body: crypto.randomBytes(256) }); assert.equal(r.status, 200);
    // Zahlen zum Prüfen: zeigen nur, dass der Kreis an ist – nie die Kennung
    const st = await (await c("/v1/pass")).json(); assert.equal(st.kreis, true); assert.equal(st.need, true); assert.ok(!JSON.stringify(st).includes("nico"));
    assert.ok(st.last24h.ok >= 2 && st.last24h.friend >= 4 && st.last24h.check >= 1, JSON.stringify(st));
  } finally { await mfK.dispose(); }
  // mehrere Betreiber mit Komma (und Leerzeichen): jeder zählt; ungültige Einträge werden übergangen
  const mf2 = await mk({ OWNER_UID: " nico , nina,,bö se " });
  try {
    const pass = async uid => (await mf2.dispatchFetch("http://chat.test/v1/pass", { method: "POST", headers: auth(uid) })).status;
    assert.equal(await pass("nina"), 200); assert.equal(await pass("zwei"), 200); assert.equal(await pass("lara"), 200); assert.equal(await pass("lucas"), 403);
  } finally { await mf2.dispose(); }
  // ohne die Einstellung (oder leer): Regel wie bisher – mindestens ein Freund reicht
  for (const extra of [{}, { OWNER_UID: "" }, { OWNER_UID: " , " }]) {
    const mf0 = await mk(extra);
    try {
      const pass = async uid => (await mf0.dispatchFetch("http://chat.test/v1/pass", { method: "POST", headers: auth(uid) })).status;
      assert.equal(await pass("lucas"), 200); assert.equal(await pass("fremd"), 403);
      assert.equal((await (await mf0.dispatchFetch("http://chat.test/v1/pass")).json()).kreis, false);
    } finally { await mf0.dispose(); }
  }
});
