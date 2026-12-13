// Tests für die Verschlüsselung auf dem Gerät – und einmal alles zusammen mit dem Dienst (miniflare)
import { Miniflare } from "miniflare";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const dir = path.dirname(fileURLToPath(import.meta.url));
const E2E = createRequire(import.meta.url)(path.join(dir, "../client/e2e.js"));
const IT = 1000; // wenige Runden, damit die Tests schnell sind (in der App: 600 000)

test("Zwei Freunde rechnen denselben Raum und denselben Schlüssel aus – ein Dritter nicht", async () => {
  const a = await E2E.newIdentity(), b = await E2E.newIdentity(), c = await E2E.newIdentity();
  assert.equal(E2E.ub64(a.pub).length, 65); assert.ok(await E2E.okPub(a.pub)); assert.equal(await E2E.okPub("AAAA"), false);
  const ab = await E2E.pair(a, b.pub), ba = await E2E.pair(b, a.pub), ac = await E2E.pair(a, c.pub), cb = await E2E.pair(c, b.pub);
  assert.equal(ab.room, ba.room); assert.match(ab.room, /^[A-Za-z0-9_-]{43}$/); assert.ok(Buffer.from(ab.mk).equals(Buffer.from(ba.mk)));
  assert.notEqual(ab.me, ba.me); assert.equal(ab.num, ba.num); assert.match(ab.num, /^(\d{5}[ \n]){11}\d{5}$/);
  assert.notEqual(ab.room, ac.room); assert.notEqual(ab.room, cb.room); assert.notEqual(ab.num, ac.num);
  await assert.rejects(E2E.pair(a, a.pub)); await assert.rejects(E2E.pair(a, "AAAA"));
  const bad = Buffer.from(E2E.ub64(b.pub)); bad[40] ^= 1; await assert.rejects(E2E.pair(a, bad.toString("base64"))); // Punkt nicht auf der Kurve
});

test("Nachricht: hin und zurück, feste Größen, jede Veränderung fällt auf", async () => {
  const a = await E2E.newIdentity(), b = await E2E.newIdentity(), c = await E2E.newIdentity();
  const ab = await E2E.pair(a, b.pub), ba = await E2E.pair(b, a.pub), ac = await E2E.pair(a, c.pub);
  const msg = { i: E2E.id(), t: "m", ts: 1765400000000, x: "Hallo 👋 äöü ß 日本語" };
  const pk = await E2E.seal(ab, msg);
  assert.equal(pk.length, 256);
  const got = await E2E.open(ba, pk); assert.equal(got.x, msg.x); assert.equal(got.i, msg.i); assert.equal(got.mine, false);
  assert.equal((await E2E.open(ab, pk)).mine, true); // eigenes Paket (zweites Gerät) wird als eigenes erkannt
  // gleiche Nachricht → jedes Mal ein anderes Paket (eigener Schlüssel je Nachricht)
  const pk2 = await E2E.seal(ab, msg); assert.ok(!Buffer.from(pk).equals(Buffer.from(pk2)));
  // Länge verrät nichts: 1 Zeichen und 150 Zeichen sind gleich groß
  assert.equal((await E2E.seal(ab, { t: "m", x: "a" })).length, (await E2E.seal(ab, { t: "m", x: "a".repeat(150) })).length);
  for (const n of [0, 180, 200, 400, 900, 3000, 9000, 30000, 60000]) {
    const p = await E2E.seal(ab, { t: "m", x: "x".repeat(n) }); assert.ok(E2E.BUCKETS.includes(p.length), "Größe " + p.length);
    assert.equal((await E2E.open(ba, p)).x.length, n);
  }
  await assert.rejects(E2E.seal(ab, { x: "x".repeat(70000) }));
  // verändert, abgeschnitten, falscher Raum, falsche Version → wird abgelehnt
  for (const i of [1, 10, 17, 100, 255]) { const t = Buffer.from(pk); t[i] ^= 1; await assert.rejects(E2E.open(ba, t)); }
  await assert.rejects(E2E.open(ba, pk.subarray(0, 200))); await assert.rejects(E2E.open(ac, pk));
  const v = Buffer.from(pk); v[0] = 2; await assert.rejects(E2E.open(ba, v));
  // der Absender kann sich nicht als der andere ausgeben: „f“ wird immer vom Absender-Gerät gesetzt
  const fake = await E2E.seal(ab, { t: "m", x: "ich bin B", f: ba.me }); assert.equal((await E2E.open(ba, fake)).mine, false);
});

test("Fotos: hin und zurück, Größen in festen Stufen", async () => {
  for (const n of [0, 1, 50000, 65507, 65508, 700000, 1048548, 1048549, 3 * 1048576 + 7]) {
    const data = crypto.randomBytes(n), s = await E2E.sealBlob(data);
    assert.equal(s.data.length, E2E.blobSize(n)); assert.equal(s.data.length % (s.data.length <= 1048576 ? 65536 : 262144), 0);
    assert.ok(Buffer.from(await E2E.openBlob(s.key, s.data)).equals(data));
  }
  const s = await E2E.sealBlob(crypto.randomBytes(1000)), t = Buffer.from(s.data); t[5000] ^= 1;
  await assert.rejects(E2E.openBlob(s.key, t));
  await assert.rejects(E2E.openBlob((await E2E.sealBlob(new Uint8Array(1))).key, s.data));
});

test("PIN: richtige PIN öffnet, falsche nicht; der Server bekommt nur die Prüf-Hälfte", async () => {
  const a = await E2E.newIdentity(), bk = await E2E.backupSeal(a, "482913", IT);
  assert.match(bk.auth, /^[A-Za-z0-9_-]{43}$/); assert.equal(bk.it, IT);
  const back = await E2E.backupOpen(bk.blob, "482913", bk.salt, bk.it); assert.equal(back.priv, a.priv); assert.equal(back.pub, a.pub);
  await assert.rejects(E2E.backupOpen(bk.blob, "482914", bk.salt, bk.it));
  const k1 = await E2E.pinKeys("482913", bk.salt, IT), k2 = await E2E.pinKeys("482914", bk.salt, IT), k3 = await E2E.pinKeys(" 482913 ", bk.salt, IT);
  assert.equal(k1.auth, bk.auth); assert.notEqual(k2.auth, bk.auth); assert.equal(k3.auth, bk.auth);
  assert.ok(!bk.blob.includes(a.priv.slice(0, 40))); assert.ok(!Buffer.from(E2E.ub64u(bk.auth)).equals(Buffer.from(k1.wrap)));
  // PIN mit Buchstaben, Groß/Klein zählt
  const bk2 = await E2E.backupSeal(a, "Kirsch-Blüte 7", IT); assert.equal((await E2E.backupOpen(bk2.blob, "Kirsch-Blüte 7", bk2.salt, IT)).pub, a.pub);
  await assert.rejects(E2E.backupOpen(bk2.blob, "kirsch-blüte 7", bk2.salt, IT));
  // gleiches Salz neu erzeugt? Nein: jede Sicherung hat ihr eigenes
  assert.notEqual((await E2E.backupSeal(a, "482913", IT)).salt, bk.salt);
  assert.equal(E2E.PIN_IT, 600000);
});

// ---------- alles zusammen: zwei Handys, ein Dienst ----------
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const b64u = b => Buffer.from(b).toString("base64url");
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: "RS256", kid: "k1" })), c = b64u(JSON.stringify({ iss: "https://securetoken.google.com/anime-bestenliste", aud: "anime-bestenliste", sub, iat: now - 5, exp: now + 3600 })); return h + "." + c + "." + b64u(crypto.sign("RSA-SHA256", Buffer.from(h + "." + c), privateKey)); };
let mf; const call = (p, o = {}) => mf.dispatchFetch("http://chat.test" + p, o);
before(async () => {
  mf = new Miniflare({ modules: true, scriptPath: path.join(dir, "../worker/worker.js"), compatibilityDate: "2025-09-01",
    durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true } },
    bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "*", FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: "0", FB_FRIENDS_JSON: JSON.stringify({ nico: 1, lara: 1 }) } });
  await mf.ready;
});
after(async () => { await mf.dispose(); });

test("Zusammen mit dem Dienst: Nico und Lara schreiben sich, Foto, neues Handy mit PIN", async () => {
  const J = { "content-type": "application/json" }, H = uid => ({ ...J, authorization: "Bearer " + token(uid) });
  // beide richten den Chat ein: Schlüssel erzeugen, öffentlichen Teil ablegen, Sicherung mit PIN
  const nico = await E2E.newIdentity(), lara = await E2E.newIdentity();
  for (const [uid, me, pin] of [["nico", nico, "482913"], ["lara", lara, "770031"]]) {
    assert.equal((await call("/v1/key", { method: "PUT", headers: H(uid), body: JSON.stringify({ pub: me.pub }) })).status, 200);
    assert.equal((await call("/v1/bk", { method: "PUT", headers: H(uid), body: JSON.stringify(await E2E.backupSeal(me, pin, 100000)) })).status, 200);
  }
  // jeder holt den Schlüssel des anderen und rechnet den Raum aus
  const pN = await E2E.pair(nico, (await (await call("/v1/key/lara")).json()).pub), pL = await E2E.pair(lara, (await (await call("/v1/key/nico")).json()).pub);
  assert.equal(pN.room, pL.room);
  // Lara ist live verbunden, Nico schickt eine Nachricht
  const r = await call(`/v1/r/${pL.room}/ws`, { headers: { upgrade: "websocket" } }); const ws = r.webSocket; ws.accept();
  const inbox = []; ws.addEventListener("message", e => inbox.push(Buffer.from(e.data)));
  const m1 = { i: E2E.id(), t: "m", ts: Date.now(), x: "Hast du Frieren schon weitergeschaut?" };
  const sent = await (await call(`/v1/r/${pN.room}/m`, { method: "POST", body: await E2E.seal(pN, m1) })).json(); assert.equal(sent.seq, 1);
  for (let i = 0; i < 100 && !inbox.length; i++) await new Promise(res => setTimeout(res, 20));
  assert.equal(inbox.length, 1); assert.equal(inbox[0][0], 0); assert.equal(inbox[0].readDoubleBE(1), 1);
  const live = await E2E.open(pL, inbox[0].subarray(9)); assert.equal(live.x, m1.x); assert.equal(live.mine, false);
  // Lara antwortet über die Live-Verbindung mit einem Foto
  const photo = crypto.randomBytes(2400000), sb = await E2E.sealBlob(photo), bid = E2E.id();
  assert.equal((await call(`/v1/r/${pL.room}/b/${bid}`, { method: "PUT", body: sb.data, headers: { "content-length": String(sb.data.length) } })).status, 401, "ohne Pass kein Hochladen");
  const { pass } = await (await call("/v1/pass", { method: "POST", headers: H("lara") })).json();
  assert.equal((await call(`/v1/r/${pL.room}/b/${bid}`, { method: "PUT", body: sb.data, headers: { "content-length": String(sb.data.length), "x-pass": pass } })).status, 200);
  const m2 = { i: E2E.id(), t: "m", ts: Date.now(), x: "Ja! Schau:", p: { b: bid, k: sb.key, n: photo.length, w: 4032, h: 3024 } };
  ws.send(Buffer.concat([Buffer.from([0, 1, 2, 3, 4]), Buffer.from(await E2E.seal(pL, m2))]));
  for (let i = 0; i < 100 && inbox.length < 2; i++) await new Promise(res => setTimeout(res, 20));
  assert.equal(inbox[1][0], 1); assert.equal(inbox[1].readDoubleBE(5), 2); // Bestätigung
  // Nico holt neue Pakete ab (nach Nummer 1), öffnet Nachricht und Foto
  const list = await (await call(`/v1/r/${pN.room}/m?after=1`)).json(); assert.equal(list.items.length, 1);
  const got = await E2E.open(pN, E2E.ub64(list.items[0].d)); assert.equal(got.x, "Ja! Schau:"); assert.equal(got.mine, false);
  const file = Buffer.from(await (await call(`/v1/r/${pN.room}/b/${got.p.b}`)).arrayBuffer());
  assert.ok(Buffer.from(await E2E.openBlob(got.p.k, file)).equals(photo));
  // Was der Dienst gespeichert hat, enthält weder Text noch Namen
  const raw = Buffer.concat((await (await call(`/v1/r/${pN.room}/m`)).json()).items.map(x => Buffer.from(x.d, "base64")));
  for (const word of ["Frieren", "Schau", "nico", "lara", "anime"]) assert.equal(raw.includes(word), false);
  assert.ok((await (await call(`/v1/r/${pN.room}/m`)).json()).items.every(x => Buffer.from(x.d, "base64").length === 256));
  ws.close();
  // Nico hat ein neues Handy: PIN eingeben → Schlüssel zurück → derselbe Raum, der ganze Verlauf ist wieder lesbar
  const st = await (await call("/v1/bk", { headers: H("nico") })).json(); assert.equal(st.exists, true);
  const wrong = await E2E.pinKeys("111111", st.salt, st.it);
  assert.equal((await call("/v1/bk/open", { method: "POST", headers: H("nico"), body: JSON.stringify({ auth: wrong.auth }) })).status, 403);
  const right = await E2E.pinKeys("482913", st.salt, st.it), opened = await call("/v1/bk/open", { method: "POST", headers: H("nico"), body: JSON.stringify({ auth: right.auth }) });
  assert.equal(opened.status, 200);
  const nico2 = await E2E.backupOpen((await opened.json()).blob, "482913", st.salt, st.it); assert.equal(nico2.pub, nico.pub);
  const p2 = await E2E.pair(nico2, lara.pub); assert.equal(p2.room, pN.room);
  const all = await (await call(`/v1/r/${p2.room}/m`)).json(), texts = [];
  for (const it of all.items) { const o = await E2E.open(p2, E2E.ub64(it.d)); texts.push((o.mine ? "ich: " : "sie: ") + o.x); }
  assert.deepEqual(texts, ["ich: Hast du Frieren schon weitergeschaut?", "sie: Ja! Schau:"]);
  // Lara kann Nicos Sicherung nicht öffnen, auch nicht mit seiner PIN-Hälfte
  assert.equal((await call("/v1/bk/open", { method: "POST", headers: H("lara"), body: JSON.stringify({ auth: right.auth }) })).status, 403);
});
