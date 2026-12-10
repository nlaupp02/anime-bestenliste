// Kurzer Test der fertigen App (index.html) in iPhone-Größen, als Home-Bildschirm-App und im Safari-Fenster.
// Für die tägliche Pflege der Crunchyroll-Uhrzeiten: node tools/check.js  (braucht Playwright mit Chromium)
// Prüft: keine Fehler, alle Karten da, kein Querscrollen, News mit Uhrzeiten ohne Umbruch, Fenster mit Uhrzeit.
// Am Ende stehen die Folgen mit Uhrzeit, wie die App sie zeigt (deutsche Zeit).
const { chromium, devices } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const M = [["SE 1", 320, 568], ["SE 2/3", 375, 667], ["mini", 375, 812], ["Plus", 414, 736], ["12–16", 390, 844], ["15/16", 393, 852], ["Pro Max", 430, 932], ["17 Pro Max", 440, 956]];
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="230" height="325"><rect width="230" height="325" fill="#4a5a80"/></svg>`;
const srv = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html");
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { "Content-Type": f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".json") ? "application/json" : "application/octet-stream" });
  fs.createReadStream(f).pipe(r);
});
srv.listen(0, "127.0.0.1", async () => {
  const url = `http://localhost:${srv.address().port}/index.html`;
  const b = await chromium.launch(); let bad = 0, times = null;
  for (const [name, w, h] of M) for (const app of [true, false]) {
    const H = app ? h : h - 193, fail = [];
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: H }, deviceScaleFactor: 2, hasTouch: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(a => { Object.defineProperty(navigator, "standalone", { get: () => a }); }, app);
    const p = await ctx.newPage(), errs = []; p.on("pageerror", e => errs.push(e.message));
    await p.route(/firestore|googleapis|gstatic|firebase|youtube|graphql/, r => r.abort());
    await p.route(/raw\.githubusercontent\.com\/.*news\.json/, r => r.fulfill({ status: 200, contentType: "application/json", body: fs.readFileSync(path.join(ROOT, "news.json")) }));
    await p.route(/s4\.anilist\.co|myanimelist\.net\/images|ytimg\.com/, r => r.fulfill({ status: 200, contentType: "image/svg+xml", body: svg }));
    try {
      await p.goto(url); await p.waitForFunction(() => window.__appUp === true, null, { timeout: 30000 });
      await p.evaluate(() => ["install-closed", "ach-info", "ach-re2"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")));
      await p.reload(); await p.waitForFunction(() => window.__appUp === true); await p.waitForTimeout(900);
      const chk = async tag => {
        const r = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, cards: document.querySelectorAll("#list .card").length, n: items.length }));
        if (r.sw > r.iw + 1) fail.push(tag + ": Querscrollen " + r.sw + ">" + r.iw);
        return r;
      };
      const a = await chk("Alle"); if (a.cards !== a.n || a.n < 600) fail.push("Karten " + a.cards + "/" + a.n);
      await p.evaluate(() => { [...document.querySelectorAll("button,a")].find(e => e.textContent.trim() === "News").click(); }); await p.waitForTimeout(800);
      await chk("News");
      const n = await p.evaluate(() => {
        const rows = [...document.querySelectorAll("#news .nw-it")], ep = rows.filter(r => r.querySelector("small") && /\d\d:\d\d/.test(r.querySelector("small").textContent));
        return { ep: ep.map(r => (r.querySelector("b,strong,.nw-t") || r).textContent.trim().slice(0, 40) + " – " + r.querySelector("small").innerText.replace(/\s+/g, " ")), id: ep.length ? ep[0].dataset.open : "",
          two: ep.filter(r => r.querySelector("small").getBoundingClientRect().height > 18).map(r => r.querySelector("small").innerText), note: (document.querySelector("#news .nw-note") || {}).textContent || "" };
      });
      if (n.two.length) fail.push("Umbruch: " + n.two.join(" | "));
      if (!/Crunchyroll-Zeit mit Untertiteln/.test(n.note)) fail.push("Hinweis fehlt");
      if (w === 393 && app) times = n.ep;
      if (n.id) {
        await p.evaluate(id => document.querySelector('#news .nw-it[data-open="' + id + '"]').click(), n.id); await p.waitForTimeout(900);
        const d = await p.evaluate(() => { const l = [...document.querySelectorAll(".nxl")].find(e => e.offsetParent); if (!l) return null; const q = l.getBoundingClientRect(); return { t: l.innerText, h: Math.round(q.height), r: Math.round(q.right), iw: innerWidth }; });
        if (!d || !/\d\d:\d\d Uhr/.test(d.t)) fail.push("Fenster ohne Uhrzeit"); else { if (d.r > d.iw) fail.push("Fenster zu breit"); if (d.h > 45) fail.push("Fenster-Zeile > 2 Zeilen (" + d.t + ")"); }
      }
    } catch (e) { fail.push("Fehler: " + e.message.split("\n")[0]); }
    if (errs.length) fail.push("JS: " + errs.join("|"));
    console.log((fail.length ? "✗" : "✓") + " " + (app ? "App   " : "Safari") + " " + w + "×" + H + "  " + name + (fail.length ? "  → " + fail.join("; ") : ""));
    if (fail.length) bad++;
    await ctx.close();
  }
  if (times) console.log("\nFolgen mit Uhrzeit in der App (" + times.length + "):\n" + times.map(t => "  " + t).join("\n"));
  console.log(bad ? "\n✗ " + bad + " FEHLER" : "\nALLES OK · " + M.length + " Größen · App und Safari");
  await b.close(); srv.close(); process.exit(bad ? 1 : 0);
});
