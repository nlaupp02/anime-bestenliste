// V584: Glocke von Anfang bis Ende (echte App, echter Dienst in miniflare, echter verschlüsselter Versand).
// Tippen auf die Glocke → Hinweis „Glocke an“ ist oben als Banner zu sehen (auch im offenen Fenster aus dem Profil) → Gerät ist beim Dienst angemeldet →
// ein neues Ereignis in news.json kommt als Mitteilung an. Glocke aus → Hinweis „Glocke aus“, Gerät abgemeldet, keine Mitteilung mehr.
// V600: Glocke gedrückt halten → die letzte Meldung kommt noch einmal, nur auf dieses Gerät (ein zweites Gerät mit derselben Glocke bekommt nichts),
// die Glocke bleibt dabei an.
// Aufruf: node chat/test/app-glocke.js   (Playwright: Pfad in PLAYWRIGHT, sonst /opt/npm-tools/node_modules/playwright)
const crypto = require("crypto"), http = require("http"), fs = require("fs"), path = require("path");
const REPO = path.resolve(__dirname, "../.."); process.chdir(path.join(REPO, "chat")); // miniflare startet nur aus dem chat-Ordner sauber
const { Miniflare } = require(path.join(REPO, "chat/node_modules/miniflare"));
const pw = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const APP = "http://127.0.0.1:8766", SRV = "http://127.0.0.1:8796", PUSHP = 8795;
const S = crypto.webcrypto.subtle, te = new TextEncoder(), b64u = b => Buffer.from(b).toString("base64url");
const TITLE = "Smoking Behind the Supermarket with You", ID = "smoking-behind-the-supermarket-with-you", DEV = "glockenTestGeraet01";
let fails = 0; const ok = (c, t) => { console.log((c ? "  ✓ " : "  ✗ ") + t); if (!c) fails++; };
const hk = async (ikm, salt, info, n) => new Uint8Array(await S.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await S.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
(async () => {
  const ua = await S.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), uaPub = Buffer.from(await S.exportKey("raw", ua.publicKey)), auth = crypto.randomBytes(16), got = [], gotU = [];
  const openPush = async body => { const salt = body.subarray(0, 16), as = body.subarray(21, 86), ct = body.subarray(86);
    const secret = new Uint8Array(await S.deriveBits({ name: "ECDH", public: await S.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []) }, ua.privateKey, 256));
    const ikm = await hk(secret, auth, Buffer.concat([te.encode("WebPush: info\0"), uaPub, as]), 32), cek = await hk(ikm, salt, te.encode("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(ikm, salt, te.encode("Content-Encoding: nonce\0"), 12);
    const pt = new Uint8Array(await S.decrypt({ name: "AES-GCM", iv: nonce }, await S.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct)); return JSON.parse(Buffer.from(pt.subarray(0, pt.length - 1)).toString()); };
  let news = { t: 0, w: {}, m: {}, e: [] };
  const pushSrv = http.createServer((q, r) => {
    if (q.url === "/news.json") { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify(news)); }
    const c = []; q.on("data", d => c.push(d)); q.on("end", () => { got.push(Buffer.concat(c)); gotU.push(q.url); r.writeHead(201); r.end(); });
  }).listen(PUSHP, "127.0.0.1");
  const mf = new Miniflare({ modules: true, scriptPath: REPO + "/chat/worker/worker.js", compatibilityDate: "2025-09-01", host: "127.0.0.1", port: 8796,
    durableObjects: { ROOM: { className: "Room", useSQLite: true }, USER: { className: "User", useSQLite: true }, QUOTA: { className: "Quota", useSQLite: true }, FILES: { className: "Files", useSQLite: true }, PUSH: { className: "Push", useSQLite: true } },
    bindings: { FB_PROJECT: "anime-bestenliste", ORIGINS: "*", PUSH_TEST: "1", NEWS_URL: `http://127.0.0.1:${PUSHP}/news.json` } });
  await mf.ready;
  const run = async () => (await fetch(SRV + "/v1/w-run", { method: "POST" })).json();
  const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg" };
  const appSrv = http.createServer((q, r) => { const u = q.url.split("?")[0];
    const f = path.join(REPO, u === "/" ? "index.html" : decodeURIComponent(u)); if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(r); }).listen(8766, "127.0.0.1");
  const br = await pw.chromium.launch(), errs = [];
  const push = { endpoint: `http://127.0.0.1:${PUSHP}/nico`, keys: { p256dh: b64u(uaPub), auth: b64u(auth) } };
  const ctx = await br.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await ctx.route(/anilist\.co|myanimelist\.net|googleapis|gstatic|firebaseio|workers\.dev|tvmaze|graphql|kitsu|youtube|ytimg|klipy|githubusercontent/, r => r.abort());
  await ctx.addInitScript(([t, id, dev]) => { window.__chatTest = t; Object.defineProperty(navigator, "standalone", { get: () => true });
    if (!sessionStorage.getItem("init")) { sessionStorage.setItem("init", "1");
      ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1"));
      localStorage.setItem("cr-top100-seen", JSON.stringify([id])); localStorage.setItem("cr-top100-chatpush", JSON.stringify({ on: 1, id: dev, ep: "", rooms: {} })); } },
    [{ url: SRV, uid: "nico", token: "x", friends: [], push }, ID, DEV]);
  const p = await ctx.newPage(); p.on("pageerror", e => errs.push(String(e)));
  const W = (fn, arg, t) => p.waitForFunction(fn, arg, { timeout: t || 8000 }).then(() => true, () => false);
  const P = () => p.evaluate(() => JSON.parse(localStorage.getItem("cr-top100-chatpush") || "{}"));
  const note = () => p.evaluate(() => { const t = document.getElementById("bellBan"); if (!t) return { shown: false }; const r = t.getBoundingClientRect(), top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { shown: !t.hidden && r.height > 0, on: t.classList.contains("on"), tb: r.top < 120, head: (t.querySelector("b") || {}).textContent || "", front: !!top && t.contains(top) }; }); // V585: Banner oben (tb = steht oben)
  try {
    await p.goto(APP + "/index.html"); await W(() => window.__appUp === true && !document.getElementById("boot"), null, 30000);
    // 1) Glocke in der Liste an
    await p.fill("#q", "Smoking Behind"); await p.waitForTimeout(600);
    await p.locator(`#bl-${ID}`).first().tap(); await p.waitForTimeout(300);
    let n = await note(); ok(n.shown && n.tb && n.on && n.head === "Glocke an" && n.front, "Liste: Hinweis „Glocke an“ ist zu sehen " + JSON.stringify(n));
    ok(await W(() => (JSON.parse(localStorage.getItem("cr-top100-chatpush") || "{}").wt || 0) > 0), "Gerät mit der Glocke beim Dienst angemeldet");
    // 2) neues Ereignis in news.json → Mitteilung kommt an
    news = { t: Date.now() / 1000 | 0, w: {}, m: {}, e: [[(Date.now() / 1000 | 0) + 60, TITLE, 999001, "a", "Neue Staffel angekündigt – startet voraussichtlich 2027"]] };
    let r = await run(); ok(r.devices === 1 && r.sent === 1, "Dienst schickt die Mitteilung " + JSON.stringify(r));
    const m = got.length ? await openPush(got[got.length - 1]) : null;
    ok(!!m && m.n && m.n.t === TITLE && /angekündigt/.test(m.n.b), "Mitteilung kommt verschlüsselt an: " + JSON.stringify(m));
    r = await run(); ok(r.sent === 0, "Dasselbe Ereignis kommt nur einmal");
    // 2b) V600: Glocke gedrückt halten → dieselbe Meldung noch einmal, nur an dieses Gerät
    const pr = await fetch(SRV + "/v1/w/anderesGeraet00001", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: `http://127.0.0.1:${PUSHP}/freund`, p256dh: b64u(uaPub), auth: b64u(auth), keys: [TITLE] }) });
    ok(pr.status === 200, "zweites Gerät (Freund) hat dieselbe Glocke an");
    await p.waitForTimeout(5200); // Hinweis „Glocke an“ vom Einschalten ist wieder weg
    const cdp = await ctx.newCDPSession(p);
    const hold = async ms => { const b = await p.locator(`#bl-${ID}`).first().boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await p.waitForTimeout(ms); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
    const n0 = got.length; await hold(900);
    ok(await W(() => { const t = document.getElementById("bellBan"); return !!t && !t.hidden && /noch einmal/.test(t.textContent); }, null, 6000), "gedrückt gehalten: Hinweis „… kommt gleich noch einmal – nur auf dieses Handy“");
    await p.waitForTimeout(400);
    ok(got.length === n0 + 1 && gotU[gotU.length - 1] === "/nico", "genau eine Mitteilung, an dieses Gerät (" + gotU.slice(n0).join(", ") + ")");
    const m2 = got.length > n0 ? await openPush(got[got.length - 1]) : null;
    ok(!!m2 && m2.n && m2.n.t === TITLE && m2.n.b === "Neue Staffel angekündigt – startet voraussichtlich 2027", "es ist dieselbe Meldung: " + JSON.stringify(m2));
    ok(!gotU.includes("/freund"), "der Freund mit derselben Glocke bekommt nichts");
    ok(await p.evaluate(id => document.getElementById("bl-" + id).getAttribute("aria-pressed") === "true" && JSON.parse(localStorage.getItem("cr-top100-bell") || "[]").length === 1, ID), "die Glocke ist danach noch an");
    r = await run(); ok(r.sent === 0, "für alle anderen bleibt die Meldung erledigt " + JSON.stringify(r));
    await hold(900); ok(await W(() => { const t = document.getElementById("bellBan"); return !!t && !t.hidden && /kurz warten/.test(t.textContent); }, null, 6000), "gleich noch einmal gedrückt: „Gerade erst geschickt – bitte kurz warten.“");
    ok(got.length === n0 + 1, "dabei kommt keine zweite Mitteilung");
    await fetch(SRV + "/v1/w/anderesGeraet00001", { method: "DELETE" });
    // 3) Glocke aus → Hinweis „Glocke aus“, Gerät abgemeldet
    await p.waitForTimeout(5200);
    await p.locator(`#bl-${ID}`).first().tap(); await p.waitForTimeout(300);
    n = await note(); ok(n.shown && n.tb && !n.on && n.head === "Glocke aus" && n.front, "Liste: Hinweis „Glocke aus“ ist zu sehen " + JSON.stringify(n));
    ok(await W(() => !(JSON.parse(localStorage.getItem("cr-top100-chatpush") || "{}").wt)), "Gerät beim Dienst abgemeldet");
    r = await run(); ok(r.devices === 0, "Dienst hat kein Gerät mehr " + JSON.stringify(r));
    // 4) Im Fenster aus dem Profil (Gesehen) – so wie auf dem Handy-Foto
    await p.fill("#q", ""); await p.waitForTimeout(300);
    await p.evaluate(id => openShelf(id), ID); await W(() => !document.getElementById("shelfOv").hidden);
    await p.locator(`#shelfOv #bl-${ID}`).tap(); await p.waitForTimeout(300);
    n = await note(); ok(n.shown && n.on && n.head === "Glocke an" && n.front, "Fenster aus dem Profil: Hinweis liegt vorne und ist zu sehen " + JSON.stringify(n));
    await p.screenshot({ path: (process.env.OUT || "/tmp") + "/glocke-fenster.png" });
    ok(await W(() => (JSON.parse(localStorage.getItem("cr-top100-chatpush") || "{}").wt || 0) > 0), "wieder angemeldet");
    // 5) Beim Start: Glocken, die noch nie angemeldet wurden (wie bei V581–V583), werden nachgeholt
    await p.evaluate(() => { const x = JSON.parse(localStorage.getItem("cr-top100-chatpush")); x.wt = 0; x.ws = ""; localStorage.setItem("cr-top100-chatpush", JSON.stringify(x)); });
    await fetch(SRV + "/v1/w/" + DEV, { method: "DELETE" });
    await p.reload(); await W(() => window.__appUp === true, null, 30000);
    ok(await W(() => (JSON.parse(localStorage.getItem("cr-top100-chatpush") || "{}").wt || 0) > 0, null, 15000), "beim Start nachgeholt");
    r = await run(); ok(r.devices === 1, "Dienst kennt das Gerät wieder " + JSON.stringify(r));
    // 6) Mitteilungen ganz aus → Glocken mit abgemeldet
    await p.evaluate(() => chatNet.pushOff()); await p.waitForTimeout(800);
    r = await run(); ok(r.devices === 0 && !(await P()).wt, "Mitteilungen aus: Glocken beim Dienst abgemeldet " + JSON.stringify(r));
  } catch (e) { console.log("  ✗ Abbruch: " + e.message); fails++; }
  ok(!errs.length, "keine Fehler auf der Seite " + (errs.length ? JSON.stringify(errs.slice(0, 3)) : ""));
  await br.close(); await mf.dispose(); pushSrv.close(); appSrv.close();
  console.log(fails ? fails + " Fehler" : "ALLES OK"); process.exit(fails ? 1 : 0);
})();
