// V558: Banner und Ton bei neuen Nachrichten (echte App, echter Dienst): Chat-Liste nur Ton, sonst Banner + Ton, Reaktionen immer mit Banner. Grundgerüst aus app-zugestellt.js.
// V546 von Anfang bis Ende: Nico schreibt, Laras App ist ZU. Die Mitteilung kommt auf Laras Handy an → Nicos Haken wird „zugestellt“ (zwei Kreise).
// Echt sind: die App (zweimal), der Dienst (worker.js in miniflare), der Versand der Mitteilung (Web Push, verschlüsselt), sw.js im Browser.
// Ersetzt sind nur: Apples Mitteilungs-Dienst (ein kleiner Empfänger hier) und das Anzeigen der Mitteilung (der Test-Browser hat keinen Bildschirm).
// Aufruf: node chat/test/app-zugestellt.js   (Playwright: Pfad in PLAYWRIGHT, sonst /opt/npm-tools/node_modules/playwright)
const crypto = require("crypto"), http = require("http"), fs = require("fs"), path = require("path");
const REPO = path.resolve(__dirname, "../.."); process.chdir(path.join(REPO, "chat"));
const E2E = require(path.join(REPO, "chat/client/e2e.js")); // miniflare startet nur aus dem chat-Ordner sauber
const { Miniflare } = require(path.join(REPO, "chat/node_modules/miniflare"));
const pw = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const APP = "http://127.0.0.1:8765", SRV = "http://127.0.0.1:8799", PUSHP = 8797, OUT = process.env.OUT || "/tmp/e2e558";
const S = crypto.webcrypto.subtle, te = new TextEncoder(), b64u = b => Buffer.from(b).toString("base64url");
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const token = sub => { const now = Math.floor(Date.now() / 1000), h = b64u(JSON.stringify({ alg: "RS256", kid: "k1" })), c = b64u(JSON.stringify({ iss: "https://securetoken.google.com/anime-bestenliste", aud: "anime-bestenliste", sub, iat: now - 5, exp: now + 3600, auth_time: now - 5 })); return h + "." + c + "." + b64u(crypto.sign("RSA-SHA256", Buffer.from(h + "." + c), privateKey)); };
let fails = 0; const ok = (c, t) => { console.log((c ? "  ✓ " : "  ✗ ") + t); if (!c) fails++; };
const hk = async (ikm, salt, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  // Laras „Handy“ als Empfänger für Mitteilungen (so wie Apple sie zustellen würde)
  const ua = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), uaPub = Buffer.from(await S.exportKey("raw", ua.publicKey)), auth = crypto.randomBytes(16), got = [];
  const openPush = async body => { const salt = body.subarray(0, 16), as = body.subarray(21, 86), ct = body.subarray(86);
    const secret = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []) }, ua.privateKey, 256));
    const ikm = await hk(secret, auth, Buffer.concat([te.encode("WebPush: info\0"), uaPub, as]), 32), cek = await hk(ikm, salt, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(ikm, salt, te.encode("Content-Encoding: nonce\0"), 12);
    const pt = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct)); return JSON.parse(Buffer.from(pt.subarray(0, pt.length - 1)).toString()); };
  const pushSrv = http.createServer((q, r) => { const c = []; q.on("data", d => c.push(d)); q.on("end", () => { got.push(Buffer.concat(c)); r.writeHead(201); r.end(); }); }).listen(PUSHP, "127.0.0.1");
  const mf = new Miniflare({ modules: true, scriptPath: REPO + "/chat/worker/worker.js", compatibilityDate: "2025-09-01", host: "127.0.0.1", port: 8799,
    durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true }, PUSH: { className: "Push", useSQLite: true } },
    bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "https://nlaupp02.github.io", FB_JWKS_JSON: JSON.stringify({ keys: [jwk] }), PASS_FROM: "0", FB_FRIENDS_JSON: JSON.stringify({ nico: 1, lara: 1 }), PUSH_TEST: "1" } });
  await mf.ready;
  // die App, mit dem echten sw.js (nur die Adresse des Dienstes zeigt auf den Dienst hier)
  const sw = fs.readFileSync(REPO + "/sw.js", "utf8").replace('const CHAT_API = "https://anime-chat.nlaupp02.workers.dev/v1";', 'const CHAT_API = "' + SRV + '/v1";'); if (!sw.includes(SRV)) throw new Error("sw.js: Adresse nicht gefunden");
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };
  const appSrv = http.createServer((q, r) => { const u = q.url.split("?")[0];
    if (u === "/sw.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(sw); }
    if (u === "/t.html") { r.writeHead(200, { "content-type": "text/html" }); return r.end("<!doctype html><title>t</title>"); }
    const f = path.join(REPO, u === "/chat.html" || u === "/" ? "index.html" : decodeURIComponent(u)); if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r); }).listen(8765, "127.0.0.1");
  const br = await pw.chromium.launch(), errs = [];
  const phone = async (uid, friend, push) => {
    const ctx = await br.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: "allow" });
    await ctx.route(/anilist\.co|myanimelist\.net|googleapis|gstatic|firebaseio|workers\.dev|tvmaze|graphql/, r => r.abort());
    await ctx.addInitScript(t => { window.__chatTest = t; try { ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); } catch (e) {} }, { url: SRV, uid, token: token(uid), friends: [{ uid: friend[0], name: friend[1], av: "mitsuri", seen: [], ach: [], achP: [] }], push });
    const p = await ctx.newPage(); p.on("pageerror", e => errs.push(uid + ": " + e)); p.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR|setAppBadge/.test(m.text())) errs.push(uid + " console: " + m.text().slice(0, 200)); });
    await p.goto(APP + "/chat.html"); await p.waitForFunction(() => typeof chatNet === "object" && ["on", "pin", "setup"].includes(chatNet.state), null, { timeout: 30000 });
    return { ctx, p };
  };
  const W = (p, fn, arg, t) => p.waitForFunction(fn, arg, { timeout: t || 8000 }).then(() => true, () => false);
  const pin = async (p, v) => { await p.fill("#suPin", v); await p.click("#suGo"); await p.waitForFunction(() => chatSu.step === 2); await p.fill("#suPin", v); await p.click("#suGo"); };
  const say = (p, x) => p.evaluate(x => { const i = document.querySelector("#chatIn"); i.value = x; i.dispatchEvent(new Event("input", { bubbles: true })); chatSubmit(); }, x);
  const stat = (p, x) => p.evaluate(x => { const c = chatConv("lara"), m = c.m.find(m => m.x === x); return m ? (m.q ? -1 : chatStat(c, m)) : -9; }, x);
  const label = (p, x) => p.evaluate(x => { const b = [...document.querySelectorAll("#chatMs .ch-b")].find(e => e.textContent.includes(x)), k = b && b.querySelector(".ch-ck"); return k ? k.getAttribute("aria-label") : "?"; }, x);
  try {
    const A = await phone("nico", ["lara", "Lara"]), B = await phone("lara", ["nico", "Nico"], { endpoint: `http://127.0.0.1:${PUSHP}/lara`, keys: { p256dh: b64u(uaPub), auth: b64u(auth) } });
    await A.p.evaluate(() => chatOpen("lara")); await W(A.p, () => !!document.querySelector("#suPin")); await pin(A.p, "482913"); ok(await W(A.p, () => chatUid === "lara" && chatNet.gate() === ""), "Nico: Chat mit Lara offen");
    await B.p.evaluate(() => chatOpen("nico")); await W(B.p, () => !!document.querySelector("#suPin")); await pin(B.p, "770031"); ok(await W(B.p, () => chatUid === "nico" && chatNet.gate() === ""), "Lara: Chat eingerichtet");
    // V558: Nico ist nicht im Chat mit Lara. Steht er in der Chat-Liste: kein Banner, nur der leise Ton. Anderswo: Banner und Ton.
    await A.p.evaluate(() => { window.__snd = []; const o = chatSnd; chatSnd = k => { if (k !== "prime") window.__snd.push(k); return o(k); }; });
    const nico = () => A.p.evaluate(() => { const b = document.getElementById("chatBan"); return { ban: !!b && !b.hidden, snd: window.__snd.slice(), view: state.view }; });
    const reset = () => A.p.evaluate(() => { const b = document.getElementById("chatBan"); if (b) b.hidden = true; window.__snd = []; });
    const fromLara = async x => { await reset(); await say(B.p, x); return W(A.p, x => { const m = chatLast("lara"); return !!m && m.x === x; }, x, 10000); };
    await say(A.p, "Hallo Lara"); ok(await W(B.p, () => /Hallo Lara/.test(document.querySelector("#chatMs").textContent)), "Nicos Nachricht kommt an");
    await A.p.evaluate(() => { chatClose(true); goView("chats"); }); await A.p.waitForTimeout(400);
    ok(await fromLara("Bist du da?"), "Nachricht kommt bei Nico an (Chat-Liste)"); await A.p.waitForTimeout(300);
    let r = await nico(); console.log("    ", JSON.stringify(r));
    ok(r.view === "chats" && !r.ban, "Chat-Liste: kein Banner"); ok(r.snd.includes("nt"), "Chat-Liste: leiser Ton");
    ok(await A.p.evaluate(() => /Bist du da\?/.test(document.querySelector("#chats .cl-r").textContent)), "die Nachricht steht oben in der Liste");
    await A.p.screenshot({ path: OUT + "/liste.png" });
    await A.p.evaluate(() => goView("all")); await A.p.waitForTimeout(400);
    ok(await fromLara("Schau mal Frieren"), "Nachricht kommt bei Nico an (Anime-Liste)"); await A.p.waitForTimeout(300);
    r = await nico(); console.log("    ", JSON.stringify(r));
    ok(r.ban, "Anime-Liste: Banner"); ok(r.snd.includes("nt"), "Anime-Liste: Ton");
    await A.p.screenshot({ path: OUT + "/alle.png" });
    // Reaktion: die Liste zeigt sie nicht – deshalb auch in der Chat-Liste das Banner
    await A.p.evaluate(() => goView("chats")); await A.p.waitForTimeout(300); await reset();
    const k = await B.p.evaluate(() => { const m = chatConv("nico").m.filter(m => m.from === "nico").pop(); return m && m.k; });
    await B.p.evaluate(k => chatReact(k, "❤️"), k);
    ok(!!k, "Lara reagiert mit ❤️ auf „Hallo Lara“");
    ok(await W(A.p, () => { const b = document.getElementById("chatBan"); return !!b && !b.hidden && /reagiert/.test(b.textContent); }, null, 10000), "Reaktion in der Chat-Liste: Banner „Hat mit ❤️ reagiert …“");
    await A.p.screenshot({ path: OUT + "/reaktion.png" });
    r = await nico(); ok(r.snd.includes("nt"), "Reaktion: Ton");
    // offener Chat: wie bisher der leise Ton, kein Banner
    await A.p.evaluate(() => chatOpen("lara")); await A.p.waitForTimeout(600);
    ok(await fromLara("Und jetzt?"), "Nachricht im offenen Chat"); await A.p.waitForTimeout(300);
    r = await nico(); console.log("    ", JSON.stringify(r));
    ok(!r.ban && r.snd.includes("in") && !r.snd.includes("nt"), "offener Chat: kein Banner, der bisherige leise Ton");
    ok(!errs.length, "keine Skriptfehler" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
  } catch (e) { fails++; console.log("ABBRUCH", String(e && e.stack || e).slice(0, 600)); }
  await br.close(); appSrv.close(); pushSrv.close(); await mf.dispose();
  console.log(fails ? fails + " FEHLER" : "ALLES OK"); process.exit(fails ? 1 : 0);
})();
