// Prüfung „an derselben Stelle weiter“ (V602): Das iPhone lädt die App im Hintergrund oft neu (z. B. nach einem Abstecher zu Crunchyroll).
// Danach muss die Liste sofort wieder genau dort stehen, mit Inhalt in den Karten – vorher standen tief in der Liste leere Karten
// (nur Trennlinien), bis man von Hand scrollte.
// Geprüft wird in 4 Größen, als App und in Safari, an zwei Stellen der Liste, jeweils zweimal:
//   mit gemerkten Kartenhöhen (Normalfall)  → dieselbe Karte am selben Pixel, von Anfang an, keine leere Karte
//   ohne gemerkte Höhen (erstes Mal)        → nie eine leere Karte im Bild, am Ende dieselbe Karte am selben Pixel
// Aufruf: NODE_PATH=/opt/npm-tools/node_modules node tools/check-weiter.js
const { chromium, devices } = require(process.env.PLAYWRIGHT || "playwright");
const http = require("http"), fs = require("fs"), path = require("path"), zlib = require("zlib");
const ROOT = path.join(__dirname, "..");
// echtes kleines PNG im Plakat-Format für alle Cover (die Cover-Server sind in der Prüfumgebung gesperrt)
const png = (() => {
  const W = 46, H = 65, raw = Buffer.alloc((W * 3 + 1) * H, 90);
  for (let y = 0; y < H; y++) raw[y * (W * 3 + 1)] = 0;
  const tab = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
  const crc = b => { let c = 0xffffffff; for (const x of b) c = tab[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(W, 0); ih.writeUInt32BE(H, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", ih), ch("IDAT", zlib.deflateSync(raw)), ch("IEND", Buffer.alloc(0))]);
})();
const up = p => p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
// was gerade im Bild ist: erste Karte (Kennung, Lage) und wie viele Karten im Bild leer (geparkt) sind
const look = p => p.evaluate(() => {
  const L = document.getElementById("list");
  const inV = [...L.children].filter(c => { if (c.hidden) return false; const r = c.getBoundingClientRect(); return r.bottom > 60 && r.top < innerHeight - 60; });
  const f = inV[0];
  return { n: inV.length, leer: inV.filter(c => c.classList.contains("vx") || c._lz).length, id: f ? ([...cardEls].find(([, el]) => el === f) || [""])[0] : "", top: f ? Math.round(f.getBoundingClientRect().top) : 0 };
});
const measured = p => p.waitForFunction(() => { const L = document.getElementById("list"); return !lzLeft && !warmPart.length && [...L.children].every(c => c.hidden || !c._rank || c._w); }, null, { timeout: 40000 });
let fails = 0;
const bad = (tag, msg) => { fails++; console.log(`  ✗ ${tag}: ${msg}`); };
async function run(w, h, safari) {
  const tag = `${w}-${safari ? "safari" : "app"}`, f0 = fails;
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html; charset=utf-8" : f.endsWith(".json") ? "application/json" : "application/octet-stream" }); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch(), errs = [];
  try {
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(app => {
      Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => { try { localStorage.setItem("cr-top100-" + k, "true"); } catch (e) {} });
      // Chromium rückt die Liste von selbst nach, wenn sich beim Start oberhalb etwas verschiebt („scroll anchoring“, z. B. 24 Punkte bei 320 in Safari,
      // während die Schrift lädt) – unabhängig von der App. Für die Prüfung abgeschaltet, damit nur zählt, was die App selbst tut.
      const add = () => { const st = document.createElement("style"); st.textContent = "#sc{overflow-anchor:none!important}"; document.documentElement.append(st); };
      if (document.documentElement) add(); else new MutationObserver((m, o) => { if (document.documentElement) { o.disconnect(); add(); } }).observe(document, { childList: true });
    }, !safari);
    const p = await ctx.newPage(); p.on("pageerror", e => errs.push(e.message));
    await p.route(/s4\.anilist\.co|cdn\.myanimelist\.net|media\.kitsu\.app|static\.tvmaze\.com|ytimg\.com/, r => r.fulfill({ status: 200, contentType: "image/png", body: png }));
    await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube\.com|graphql|githubusercontent/, r => r.abort());
    const url = `http://127.0.0.1:${srv.address().port}/index.html`;
    for (const idx of [180, 650]) for (const mit of [true, false]) {
      const wo = `Karte ${idx}, ${mit ? "mit" : "ohne"} gemerkte Höhen`;
      await p.goto("about:blank"); await p.goto(url); await up(p);
      await p.evaluate(() => { try { sessionStorage.clear(); } catch (e) {} });
      await p.reload(); await up(p); await measured(p);
      await p.evaluate(i => { const c = [...document.querySelectorAll("#list > .card")].filter(c => !c.hidden)[i], sc = document.getElementById("sc"); sc.scrollTop += c.getBoundingClientRect().top - 120; }, idx);
      await p.waitForTimeout(900);
      const vor = await look(p);
      if (!vor.id || vor.leer) { bad(tag, `${wo}: Ausgangslage stimmt nicht (${JSON.stringify(vor)})`); continue; }
      await p.evaluate(m => { saveSession(); if (!m) sessionStorage.removeItem("cr-top100-hs"); }, mit);
      if (mit && !(await p.evaluate(() => { try { const r = JSON.parse(sessionStorage.getItem("cr-top100-hs")); return Object.keys(r.h).length > 700; } catch (e) { return false; } }))) bad(tag, `${wo}: Höhen wurden nicht gemerkt`);
      await p.reload(); await up(p);
      let t = 0, last = null;
      for (const ms of [40, 250, 600, 1200, 2500, 4500]) {
        await p.waitForTimeout(ms - t); t = ms; last = await look(p);
        if (last.leer) bad(tag, `${wo}: nach ${ms} ms ${last.leer} von ${last.n} Karten im Bild leer`);
        if (mit && (last.id !== vor.id || Math.abs(last.top - vor.top) > 2)) bad(tag, `${wo}: nach ${ms} ms steht „${last.id}“ bei ${last.top} statt „${vor.id}“ bei ${vor.top}`);
      }
      if (!mit) { await measured(p); await p.waitForTimeout(300); last = await look(p); if (last.leer) bad(tag, `${wo}: am Ende ${last.leer} Karten im Bild leer`); if (last.id !== vor.id || Math.abs(last.top - vor.top) > 2) bad(tag, `${wo}: am Ende steht „${last.id}“ bei ${last.top} statt „${vor.id}“ bei ${vor.top}`); }
    }
    if (errs.length) bad(tag, "Skriptfehler – " + errs.slice(0, 3).join("; "));
  } catch (e) { bad(tag, "Abbruch – " + e.message.split("\n")[0]); }
  await b.close(); srv.close();
  console.log(`${tag} ${fails === f0 ? "ok" : "FEHLER"}`);
}
(async () => {
  const only = process.env.NUR || ""; // z. B. NUR=320-safari
  for (const safari of [false, true]) for (const [w, h] of [[320, 568], [375, 667], [393, 852], [430, 932]]) { if (only && only !== `${w}-${safari ? "safari" : "app"}`) continue; await run(w, h, safari); }
  console.log(fails ? `\n${fails} FEHLER` : "\nALLES OK · 4 Größen · App und Safari");
  process.exit(fails ? 1 : 0);
})();
