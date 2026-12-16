// V563: „Für alle löschen“ (echte App zweimal, echter Dienst): nur bis 24 Stunden nach dem Senden; Zitate in Antworten auf die gelöschte Nachricht zeigen bei beiden nur noch „Nachricht gelöscht“; ein Antwort-Entwurf darauf verschwindet. Grundgerüst aus app-banner.js.
// V546 von Anfang bis Ende: Nico schreibt, Laras App ist ZU. Die Mitteilung kommt auf Laras Handy an → Nicos Haken wird „zugestellt“ (zwei Kreise).
// Echt sind: die App (zweimal), der Dienst (worker.js in miniflare), der Versand der Mitteilung (Web Push, verschlüsselt), sw.js im Browser.
// Ersetzt sind nur: Apples Mitteilungs-Dienst (ein kleiner Empfänger hier) und das Anzeigen der Mitteilung (der Test-Browser hat keinen Bildschirm).
// Aufruf: node chat/test/app-zugestellt.js   (Playwright: Pfad in PLAYWRIGHT, sonst /opt/npm-tools/node_modules/playwright)
const crypto = require("crypto"), http = require("http"), fs = require("fs"), path = require("path");
const REPO = path.resolve(__dirname, "../.."); process.chdir(path.join(REPO, "chat"));
const E2E = require(path.join(REPO, "chat/client/e2e.js")); // miniflare startet nur aus dem chat-Ordner sauber
const { Miniflare } = require(path.join(REPO, "chat/node_modules/miniflare"));
const pw = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const APP = "http://127.0.0.1:8765", SRV = "http://127.0.0.1:8799", PUSHP = 8797, OUT = process.env.OUT || "/tmp/e2e563";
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
    const key = (p, uid, x) => p.evaluate(([uid, x]) => { const m = chatConv(uid).m.find(m => m.x === x); return m ? m.k : ""; }, [uid, x]);
    // 1) Nico schreibt, Lara antwortet mit Zitat
    await say(A.p, "Ich hab heimlich schon die letzte Folge geschaut 🙈");
    ok(await W(B.p, () => chatConv("nico").m.some(m => m.x === "Ich hab heimlich schon die letzte Folge geschaut 🙈"), null, 15000), "Lara hat Nicos Nachricht");
    const k1 = await key(B.p, "nico", "Ich hab heimlich schon die letzte Folge geschaut 🙈");
    await B.p.evaluate(k => { chatDraft.re = k; chatDraftRender(); }, k1); await say(B.p, "Ohne mich?! 😤");
    ok(await W(A.p, () => chatConv("lara").m.some(m => m.x === "Ohne mich?! 😤" && m.re && /heimlich/.test(m.re.x)), null, 15000), "Nico hat Laras Antwort mit Zitat");
    // 2) Nico löscht für alle – über das Löschen-Fenster
    await A.p.evaluate(k => chatDelSheet([k]), k1); await A.p.waitForTimeout(700);
    ok(await A.p.evaluate(() => !document.querySelector('#chatSh [data-sh="all"]').hidden), "frische Nachricht: „Für alle löschen“ angeboten");
    await A.p.click('#chatSh [data-sh="all"]');
    ok(await W(B.p, k => { const c = chatConv("nico"), m = c.m.find(m => m.k === k), r = c.m.find(m => m.x === "Ohne mich?! 😤"); return m && m.del === 1 && r && r.re.del === 1 && r.re.x === ""; }, k1, 15000), "Lara: Nachricht gelöscht, Zitat in ihrer Antwort geleert");
    ok(await W(B.p, () => { const s = [...document.querySelectorAll("#chatMs .ch-q small")].pop(); return s && s.classList.contains("gone") && !document.getElementById("chatMs").textContent.includes("heimlich"); }), "Lara sieht im Zitat „Nachricht gelöscht“, „heimlich“ nirgends mehr");
    ok(await A.p.evaluate(() => { const r = chatConv("lara").m.find(m => m.x === "Ohne mich?! 😤"); const s = [...document.querySelectorAll("#chatMs .ch-q small")].pop(); return r.re.del === 1 && r.re.x === "" && s && s.classList.contains("gone"); }), "Nico: auch bei ihm zeigt das Zitat „Nachricht gelöscht“");
    await A.p.waitForTimeout(400); await B.p.screenshot({ path: OUT + "/lara-zitat.png" });
    // 3) Lara schreibt gerade eine Antwort auf Nicos Nachricht – Nico löscht sie für alle: der Entwurf verliert das Zitat
    await say(A.p, "Zweite Nachricht"); ok(await W(B.p, () => chatConv("nico").m.some(m => m.x === "Zweite Nachricht"), null, 15000), "Lara hat die zweite Nachricht");
    const k2 = await key(B.p, "nico", "Zweite Nachricht"), ka2 = await key(A.p, "lara", "Zweite Nachricht");
    await B.p.evaluate(k => { chatDraft.re = k; chatDraftRender(); }, k2); ok(await B.p.evaluate(() => !!document.querySelector(".dr-it")), "Lara: Antwort-Leiste da");
    await A.p.evaluate(k => chatDelete(k), ka2);
    ok(await W(B.p, () => chatDraft.re === "" && !document.querySelector(".dr-it"), null, 15000), "Lara: Antwort-Leiste weg, als Nico die Nachricht gelöscht hat");
    // 4) Älter als 24 Stunden: Nico sieht kein „Für alle“; und ein Löschauftrag (z. B. von einer veränderten App) wird bei Lara nicht angenommen
    await say(A.p, "Alte Nachricht"); ok(await W(B.p, () => chatConv("nico").m.some(m => m.x === "Alte Nachricht"), null, 15000), "Lara hat die alte Nachricht");
    const ka3 = await key(A.p, "lara", "Alte Nachricht");
    await A.p.evaluate(() => { const m = chatConv("lara").m.find(m => m.x === "Alte Nachricht"); m.at -= 25 * 36e5; if (m.ts) m.ts -= 25 * 36e5; chatSave(); chatRender(); });
    await B.p.evaluate(() => { const m = chatConv("nico").m.find(m => m.x === "Alte Nachricht"); m.at -= 25 * 36e5; if (m.ts) m.ts -= 25 * 36e5; chatSave(); });
    await A.p.evaluate(k => chatDelSheet([k]), ka3); await A.p.waitForTimeout(500);
    ok(await A.p.evaluate(() => document.querySelector('#chatSh [data-sh="all"]').hidden && /24 Stunden/.test(document.getElementById("shTx").textContent)), "nach 24 Std.: nur „Für mich“, mit Hinweis");
    await A.p.screenshot({ path: OUT + "/nico-24h.png" });
    await A.p.evaluate(() => { document.getElementById("chatSh").hidden = true; });
    await A.p.evaluate(k => chatDelete(k), ka3); await B.p.waitForTimeout(3000);
    ok(await B.p.evaluate(() => { const m = chatConv("nico").m.find(m => m.x === "Alte Nachricht"); return !!m && !m.del; }), "Lara: zu später Löschauftrag wird nicht angenommen");
    ok(!errs.length, "keine Skriptfehler" + (errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""));
  } catch (e) { fails++; console.log("ABBRUCH", String(e && e.stack || e).slice(0, 600)); }
  await br.close(); appSrv.close(); pushSrv.close(); await mf.dispose();
  console.log(fails ? fails + " FEHLER" : "ALLES OK"); process.exit(fails ? 1 : 0);
})();
