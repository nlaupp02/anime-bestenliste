// V627: Bei mehr als vier Fotos in einer Nachricht liegt das „+2“ über dem ganzen vierten Foto.
// Vorher hieß die Fläche „more“ wie der „Mehr“-Knopf der Karten und erbte dessen Abstand oben und die Ausrichtung nach links:
// oben blieben 6 px frei, und in neueren Browsern war nur ein schmaler Streifen abgedunkelt.
// Echte App mit Probe-Chat, in 4 Größen, als App und in Safari.
// Aufruf: node chat/test/app-fotogruppe.js
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../..");
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(); let fails = 0, n = 0;
  for (const safari of [false, true]) for (const [w, h] of [[320, 568], [375, 667], [393, 852], [430, 932]]) {
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: safari ? h - 193 : h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(app => { Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-chatpin", JSON.stringify({ v: 1, a: 0, at: Date.now() })); }, !safari);
    const p = await ctx.newPage(), errs = []; p.on("pageerror", e => errs.push(e.message));
    await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent|anilist|myanimelist|ytimg/, r => r.abort());
    await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
    await p.evaluate(() => { const c = chatConv("d-pia"), t = chatNow(), pic = { u: CHAT_PIC, w: 600, h: 450 }; c.m = [{ k: "f1", from: "d-pia", t: "img", im: [pic, pic, pic, pic, pic], x: "", at: t - 9 * 60e3 }, { k: "f2", from: "me", t: "img", im: [pic, pic, pic, pic, pic, pic, pic], x: "Mit Text", at: t - 5 * 60e3 }]; c.rMe = t; chatSave(); chatOpen("d-pia"); });
    await p.waitForTimeout(700);
    const r = await p.evaluate(() => [...document.querySelectorAll(".ch-g.n4 .ch-im:nth-child(4)")].map(t => { const o = t.querySelector(".ch-mo"), a = t.getBoundingClientRect(), q = o ? o.getBoundingClientRect() : null; return { txt: o ? o.textContent : "", d: q ? Math.max(Math.abs(q.left - a.left), Math.abs(q.top - a.top), Math.abs(q.right - a.right), Math.abs(q.bottom - a.bottom)) : 99, mitte: q ? (() => { const g = document.createRange(); g.selectNodeContents(o); const x = g.getBoundingClientRect(); return Math.max(Math.abs((x.left + x.right) / 2 - (a.left + a.right) / 2), Math.abs((x.top + x.bottom) / 2 - (a.top + a.bottom) / 2)); })() : 99 }; }));
    const ok = r.length === 2 && r[0].txt === "+1" && r[1].txt === "+3" && r.every(x => x.d < 0.6 && x.mitte < 1.5) && !errs.length; n++;
    if (!ok) { fails++; console.log(`  ✗ ${w} ${safari ? "Safari" : "App"}: ${JSON.stringify(r)} ${errs[0] || ""}`); }
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `${fails} FEHLER von ${n}` : "ALLES OK · „+N“ deckt das vierte Foto ganz · 4 Größen · App und Safari"); process.exit(fails ? 1 : 0);
})();
