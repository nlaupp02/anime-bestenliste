// Anime-Chat: Verschlüsselung auf dem Gerät (läuft im Browser und in den Tests gleich).
// Alles hier passiert, BEVOR etwas das Handy verlässt. Der Server bekommt nur fertige, aufgefüllte Pakete.
//
// Aufbau (Version 1):
//  - Jedes Konto hat ein Schlüsselpaar (ECDH, Kurve P-256). Der öffentliche Teil liegt auf dem Server, der private nur auf dem Gerät
//    und – mit der PIN verschlossen – als Sicherung auf dem Server.
//  - Zwei Freunde rechnen aus ihren Schlüsseln dasselbe Geheimnis aus. Daraus entstehen die Raum-Nummer (wo die Pakete liegen)
//    und der Hauptschlüssel für die Nachrichten. Der Server kann beides nicht ausrechnen.
//  - Jede Nachricht bekommt einen eigenen Schlüssel (aus dem Hauptschlüssel und einer Zufallszahl), dann AES-256-GCM.
//  - Vor dem Verschlüsseln wird auf feste Größen aufgefüllt, damit die Länge nichts verrät.
//  - PIN: PBKDF2 (SHA-256, 600 000 Runden) → eine Hälfte prüft der Server (Sperre nach 10 Versuchen), die andere Hälfte
//    verschließt den privaten Schlüssel und verlässt das Gerät nie.
const E2E = (() => {
  const C = globalThis.crypto, S = C.subtle, te = new TextEncoder(), td = new TextDecoder();
  const VER = 1, PIN_IT = 600000;
  const BUCKETS = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536]; // Paket-Größen für Nachrichten
  const HEAD = 1 + 16, TAG = 16;                                              // Version + Zufallszahl vorn, Prüfsumme hinten

  // ---- kleine Helfer ----
  const u8 = x => x instanceof Uint8Array ? x : new Uint8Array(x);
  const b64 = x => { const a = u8(x); let s = ""; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode.apply(null, a.subarray(i, i + 32768)); return btoa(s); };
  const ub64 = s => { const t = atob(s), a = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a; };
  const b64u = x => b64(x).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const ub64u = s => ub64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const rnd = n => C.getRandomValues(new Uint8Array(n));
  const cat = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
  const cmp = (a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
  const hkdf = async (ikm, salt, info, bytes) => u8(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt: u8(salt), info: te.encode(info) }, await S.importKey("raw", u8(ikm), "HKDF", false, ["deriveBits"]), bytes * 8));
  const aes = (raw, use) => S.importKey("raw", raw, "AES-GCM", false, use);
  const EC = { name: "ECDH", namedCurve: "P-256" };
  const id = () => b64u(rnd(12)); // Kennung einer Nachricht oder eines Fotos (16 Zeichen)

  // ---- Schlüsselpaar eines Kontos ----
  async function newIdentity() {
    const k = await S.generateKey(EC, true, ["deriveBits"]);
    return { v: VER, priv: b64(await S.exportKey("pkcs8", k.privateKey)), pub: b64(await S.exportKey("raw", k.publicKey)) };
  }
  const okPub = async pub => { try { const a = ub64(pub); if (a.length !== 65 || a[0] !== 4) return false; await S.importKey("raw", a, EC, false, []); return true; } catch (e) { return false; } };

  // ---- Zwei Freunde: Raum-Nummer und Hauptschlüssel ----
  async function pair(me, peerPub) {
    const mine = ub64(me.pub), theirs = ub64(peerPub);
    if (theirs.length !== 65 || theirs[0] !== 4) throw new Error("e2e: Schlüssel des Freundes ungültig");
    if (cmp(mine, theirs) === 0) throw new Error("e2e: eigener Schlüssel");
    const priv = await S.importKey("pkcs8", ub64(me.priv), EC, false, ["deriveBits"]);
    const shared = u8(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", theirs, EC, false, []) }, priv, 256));
    const lo = cmp(mine, theirs) < 0, both = lo ? cat(mine, theirs) : cat(theirs, mine);
    const root = await hkdf(shared, te.encode("anime-chat/v1"), "root:" + b64(both), 32);
    const zero = new Uint8Array(32);
    const room = await hkdf(root, zero, "room", 32), mk = await hkdf(root, zero, "msg", 32);
    const fp = u8(await S.digest("SHA-256", cat(te.encode("anime-chat/fp/v1"), both)));
    let num = ""; for (let i = 0; i < 12; i++) num += String((fp[i * 2] << 8 | fp[i * 2 + 1]) % 100000).padStart(5, "0") + (i % 4 === 3 ? "\n" : " "); // 12 Fünfer-Gruppen
    return { room: b64u(room), mk, me: lo ? 0 : 1, peer: peerPub, num: num.trim() };
  }

  // ---- Nachricht ↔ Paket ----
  const msgKey = async (p, salt, use) => { const k = await hkdf(p.mk, salt, "m", 44); return { key: await aes(k.subarray(0, 32), use), iv: k.subarray(32) }; };
  const aad = p => te.encode("anime-chat/v1/" + p.room);
  // obj: beliebiges kleines Objekt. Ergebnis: Paket in einer festen Größe (256 Bytes bis 64 KB).
  async function seal(p, obj) {
    const body = te.encode(JSON.stringify(Object.assign({}, obj, { f: p.me })));
    const size = BUCKETS.find(b => b - HEAD - TAG - 4 >= body.length);
    if (!size) throw new Error("e2e: Nachricht zu lang");
    const plain = new Uint8Array(size - HEAD - TAG); new DataView(plain.buffer).setUint32(0, body.length); plain.set(body, 4);
    const salt = rnd(16), k = await msgKey(p, salt, ["encrypt"]);
    const ct = u8(await S.encrypt({ name: "AES-GCM", iv: k.iv, additionalData: aad(p) }, k.key, plain));
    return cat(new Uint8Array([VER]), salt, ct);
  }
  // Paket öffnen. Wirft einen Fehler, wenn es nicht für diesen Raum ist oder verändert wurde. „mine“ sagt, ob es von mir selbst stammt.
  async function open(p, packet) {
    const a = u8(packet);
    if (a.length < HEAD + TAG + 4 || a[0] !== VER) throw new Error("e2e: unbekanntes Paket");
    const k = await msgKey(p, a.subarray(1, HEAD), ["decrypt"]);
    const plain = u8(await S.decrypt({ name: "AES-GCM", iv: k.iv, additionalData: aad(p) }, k.key, a.subarray(HEAD)));
    const n = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
    if (n > plain.length - 4) throw new Error("e2e: Paket beschädigt");
    const obj = JSON.parse(td.decode(plain.subarray(4, 4 + n)));
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("e2e: Paket beschädigt");
    obj.mine = obj.f === p.me; return obj;
  }

  // ---- Fotos und Dateien: eigener Zufalls-Schlüssel je Datei, der Schlüssel reist in der Nachricht mit ----
  const blobSize = n => { const need = n + 4 + 12 + TAG, step = need <= 1048576 ? 65536 : 262144; return Math.ceil(need / step) * step; };
  // useKey: ein vorher festgelegter Schlüssel (damit ein unterbrochener Upload später mit demselben Schlüssel weitergehen kann)
  async function sealBlob(bytes, useKey) {
    const data = u8(bytes), size = blobSize(data.length), key = useKey ? ub64u(useKey) : rnd(32), iv = rnd(12);
    if (key.length !== 32) throw new Error("e2e: Schlüssel ungültig");
    const plain = new Uint8Array(size - 12 - TAG); new DataView(plain.buffer).setUint32(0, data.length); plain.set(data, 4);
    return { key: b64u(key), data: cat(iv, u8(await S.encrypt({ name: "AES-GCM", iv }, await aes(key, ["encrypt"]), plain))) };
  }
  async function openBlob(key, data) {
    const a = u8(data), plain = u8(await S.decrypt({ name: "AES-GCM", iv: a.subarray(0, 12) }, await aes(ub64u(key), ["decrypt"]), a.subarray(12)));
    const n = new DataView(plain.buffer, plain.byteOffset).getUint32(0);
    if (n > plain.length - 4) throw new Error("e2e: Datei beschädigt");
    return plain.subarray(4, 4 + n);
  }

  // ---- PIN: Sicherung des privaten Schlüssels ----
  const pinNorm = pin => String(pin).normalize("NFKC").trim();
  async function pinKeys(pin, salt, it) {
    const base = await S.importKey("raw", te.encode(pinNorm(pin)), "PBKDF2", false, ["deriveBits"]);
    const out = u8(await S.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: ub64u(salt), iterations: it }, base, 512));
    return { auth: b64u(out.subarray(0, 32)), wrap: out.slice(32) }; // auth geht zum Server, wrap bleibt hier
  }
  // Liefert, was der Server speichert: { auth, blob, salt, it }
  async function backupSeal(me, pin, it) {
    const salt = b64u(rnd(16)), rounds = it || PIN_IT, k = await pinKeys(pin, salt, rounds), iv = rnd(12);
    const ct = u8(await S.encrypt({ name: "AES-GCM", iv, additionalData: te.encode("anime-chat/bk/v1") }, await aes(k.wrap, ["encrypt"]), te.encode(JSON.stringify({ v: VER, priv: me.priv, pub: me.pub }))));
    return { auth: k.auth, blob: b64(cat(iv, ct)), salt, it: rounds };
  }
  // Mit der Antwort des Servers (blob) und der PIN den Schlüssel zurückholen
  async function backupOpen(blob, pin, salt, it) {
    const k = await pinKeys(pin, salt, it), a = ub64(blob);
    const plain = u8(await S.decrypt({ name: "AES-GCM", iv: a.subarray(0, 12), additionalData: te.encode("anime-chat/bk/v1") }, await aes(k.wrap, ["decrypt"]), a.subarray(12)));
    const me = JSON.parse(td.decode(plain));
    if (!me.priv || !(await okPub(me.pub))) throw new Error("e2e: Sicherung beschädigt");
    return { v: me.v, priv: me.priv, pub: me.pub };
  }

  return { VER, PIN_IT, BUCKETS, b64, ub64, b64u, ub64u, id, newIdentity, okPub, pair, seal, open, blobSize, sealBlob, openBlob, pinNorm, pinKeys, backupSeal, backupOpen };
})();
if (typeof module !== "undefined") module.exports = E2E;
