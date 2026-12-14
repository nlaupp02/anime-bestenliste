// V557: Pfeffer für die PIN-Sicherung (Cloudflare-Geheimnis PIN_PEPPER). Läuft in miniflare; die Daten des Dienstes bleiben zwischen den
// Starts erhalten (wie bei Cloudflare), damit Umstellen, Pfeffer weg und anderer Pfeffer echt geprüft werden.
import { Miniflare } from "miniflare";
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const dir = path.dirname(fileURLToPath(import.meta.url));
const E2E = createRequire(import.meta.url)(path.join(dir, "../client/e2e.js"));
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const b64u = b => Buffer.from(b).toString("base64url");
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" })),
  c = b64u(JSON.stringify({ iss: "https://securetoken.google.com/anime-bestenliste", aud: "anime-bestenliste", sub, user_id: sub, iat: now - 5, exp: now + 3600, auth_time: now - 100 }));
  return h + "." + c + "." + b64u(crypto.sign("RSA-SHA256", Buffer.from(h + "." + c), privateKey)); };
const J = { "content-type": "application/json" }, H = uid => ({ ...J, authorization: "Bearer " + token(uid) });
const PERSIST = fs.mkdtempSync(path.join(os.tmpdir(), "pin-pfeffer-"));
const PEP1 = "Kp7#vQ2!mZ9xL4wR8tY1nB6cF3hJ0dSa", PEP2 = "ein-ganz-anderer-pfeffer-1234567890";
async function start(pepper) {
  const mf = new Miniflare({ modules: true, scriptPath: path.join(dir, "../worker/worker.js"), compatibilityDate: "2025-09-01",
    durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true } },
    durableObjectsPersist: PERSIST,
    bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "*", FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: "0", ...(pepper ? { PIN_PEPPER: pepper } : {}) } });
  await mf.ready;
  const call = (p, o = {}) => mf.dispatchFetch("http://chat.test/v1" + p, o);
  const st = async uid => (await call("/bk", { headers: H(uid) })).json();
  const tryPin = async (uid, pin) => { const s = await st(uid), k = await E2E.pinKeys(pin, s.salt, s.it); return call("/bk/open", { method: "POST", headers: H(uid), body: JSON.stringify({ auth: k.auth }) }); };
  return { mf, call, st, tryPin };
}
const IT = 100000;

test("PIN-Sicherung mit Pfeffer: Umstellen, Öffnen, Schutz bei fehlendem oder anderem Pfeffer", async () => {
  const lucas = await E2E.newIdentity(), pia = await E2E.newIdentity();
  // 1) heute: Dienst ohne Pfeffer, Lucas legt seine Sicherung an
  let D = await start(null);
  assert.equal((await D.call("/key", { method: "PUT", headers: H("lucas"), body: JSON.stringify({ pub: lucas.pub }) })).status, 200);
  assert.equal((await D.call("/bk", { method: "PUT", headers: H("lucas"), body: JSON.stringify(await E2E.backupSeal(lucas, "482913", IT)) })).status, 200);
  let r = await D.tryPin("lucas", "482913"); assert.equal(r.status, 200, "ohne Pfeffer: wie bisher");
  await D.mf.dispose();
  // 2) Pfeffer eingerichtet: alte Sicherung wird beim ersten Zugriff umgestellt und geht weiter auf
  D = await start(PEP1);
  r = await D.tryPin("lucas", "111111"); assert.equal(r.status, 403, "falsche PIN zählt"); assert.equal((await r.json()).left, 9);
  r = await D.tryPin("lucas", "482913"); assert.equal(r.status, 200, "richtige PIN mit Pfeffer");
  const back = await E2E.backupOpen((await r.json()).blob, "482913", (await D.st("lucas")).salt, IT); assert.equal(back.priv, lucas.priv, "Schlüssel kommt unverändert zurück");
  assert.equal((await D.st("lucas")).left, 10, "nach Erfolg wieder 10 Versuche");
  // neue Sicherung (PIN ändern) wird gleich mit Pfeffer gespeichert
  assert.equal((await D.call("/bk", { method: "PUT", headers: H("pia"), body: JSON.stringify(await E2E.backupSeal(pia, "770031", IT)) })).status, 200);
  r = await D.tryPin("pia", "770031"); assert.equal(r.status, 200);
  await D.mf.dispose();
  // 3) Pfeffer versehentlich gelöscht: kein Öffnen – aber auch kein verbrauchter Versuch (beweist: gespeichert ist nur noch die gepfefferte Form)
  D = await start(null);
  for (const uid of ["lucas", "pia"]) {
    r = await D.tryPin(uid, uid === "lucas" ? "482913" : "770031"); assert.equal(r.status, 503, uid + ": ohne Pfeffer nicht zu öffnen"); assert.equal((await r.json()).err, "server");
    r = await D.tryPin(uid, "000000"); assert.equal(r.status, 503); assert.equal((await D.st(uid)).left, 10, uid + ": kein Versuch verbraucht");
  }
  await D.mf.dispose();
  // 4) anderer Pfeffer: genauso – nichts aufmachen, nichts verbrauchen
  D = await start(PEP2);
  r = await D.tryPin("lucas", "482913"); assert.equal(r.status, 503); assert.equal((await D.st("lucas")).left, 10);
  await D.mf.dispose();
  // 5) richtiger Pfeffer wieder da: alles geht wieder, Sperre nach 10 falschen Versuchen wie bisher
  D = await start(PEP1);
  for (let i = 0; i < 9; i++) { r = await D.tryPin("pia", "1" + String(i).padStart(5, "0")); assert.equal(r.status, 403); }
  r = await D.tryPin("pia", "999999"); assert.equal(r.status, 403); assert.equal((await r.json()).left, 0);
  r = await D.tryPin("pia", "770031"); assert.equal(r.status, 429, "nach 10 Fehlversuchen gesperrt – auch mit richtiger PIN");
  r = await D.tryPin("lucas", "482913"); assert.equal(r.status, 200, "Lucas: wieder offen");
  // GET /bk verrät weiterhin nur Salz, Runden und Versuche
  const s = await D.st("lucas"); assert.deepEqual(Object.keys(s).sort(), ["exists", "it", "left", "salt", "wait"]);
  await D.mf.dispose();
});

test("Mit Pfeffer: Was der Dienst speichert, reicht zum Durchprobieren nicht", async () => {
  // Gespeicherte Daten direkt aus der Datenbank-Datei lesen (wie bei einem Datenleck) und prüfen: kein auth, kein lesbarer Block
  const me = await E2E.newIdentity(), seal = await E2E.backupSeal(me, "246810", IT);
  const D = await start(PEP1);
  assert.equal((await D.call("/bk", { method: "PUT", headers: H("max"), body: JSON.stringify(seal) })).status, 200);
  await D.mf.dispose();
  const files = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name)));
  walk(PERSIST);
  const all = Buffer.concat(files.map(f => fs.readFileSync(f)));
  assert.ok(all.length > 0, "Datenbank-Dateien gefunden: " + files.length);
  assert.equal(all.includes(seal.auth), false, "auth steht nicht in der Datenbank");
  assert.equal(all.includes(seal.blob.slice(0, 40)), false, "der Block steht nicht lesbar in der Datenbank");
  assert.equal(all.includes(seal.salt), true, "Salz steht drin (braucht das Handy, ist kein Geheimnis)");
  fs.rmSync(PERSIST, { recursive: true, force: true });
});
