// V632: Prüft die Seite „Bald neu“ (Reiter Alle) – ganz neue Anime, die noch nicht in der Liste stehen.
// Teil 1 – Auswahlregeln des täglichen Laufs (tools/news.js, neuPick) mit erfundenen Einträgen: keine Fortsetzungen, nichts aus der Liste,
//          kein BL/GL, nur Crunchyroll/Netflix/Prime Video, nur die laufende Season, die 15 beliebtesten plus alle Romanzen, Handpflege aus
//          tools/neu.json (Plattform, ausblenden, Romanze, Name, deutscher Text), schwache Vorlage und durchgefallene Serien bleiben draußen.
// Teil 2 – die echte App mit festen Beispieldaten und festem Datum (20.01.2027), in 4 Größen, als App und in Safari:
//          Knopf „Bald neu“ auf der Startseite, die Seite mit „Startet bald“ und „Läuft bereits“ (Reihenfolge, Start groß über dem Titel,
//          vorläufige Wertung im gestrichelten Kreis, deutscher Text, Knöpfe), Abstände, nichts abgeschnitten, Zurück an die alte Stelle,
//          Reiterwechsel, Suchen und Filtern, Priscilla-Modus, Trailer-Fenster, unsaubere Daten (nie als HTML), News ohne die alte Reihe.
// Aufruf: node tools/check-neu.js   (V=1 zeigt jeden Schritt, NUR=393-app für eine einzelne Kombination)
const { chromium, devices } = require(process.env.PLAYWRIGHT || "/opt/npm-tools/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "..");
let fails = 0, n = 0;
const ok = (c, t) => { n++; if (!c) { fails++; console.log("  ✗ " + t); } else if (process.env.V) console.log("  ✓ " + t); };

// ---------- Teil 1: Regeln ----------
(() => {
  const { neuPick, seasonName } = require("./news.js");
  const now = Date.UTC(2027, 0, 20, 11), L = (site, url) => ({ site, type: "STREAMING", url });
  const mk = (id, en, o = {}) => Object.assign({ id, idMal: id + 1, title: { english: en, romaji: o.ro || en }, synonyms: [], format: "TV", status: "NOT_YET_RELEASED", episodes: 12, duration: 24, startDate: { year: 2027, month: 1, day: 25 }, endDate: {}, nextAiringEpisode: null, averageScore: null, popularity: 1000, genres: ["Fantasy"], tags: [],
    coverImage: { large: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx" + id + "-a.jpg" }, trailer: { id: "abcdefghijk", site: "youtube" }, externalLinks: [L("Crunchyroll", "https://www.crunchyroll.com/series/GAAAAAAAA/x")], relations: { edges: [] } }, o);
  const media = [
    mk(1, "Romanze Eins", { genres: ["Action", "Comedy", "Ecchi", "Mystery", "Romance"], popularity: 30000, externalLinks: [L("Crunchyroll", "https://www.crunchyroll.com/fr/series/GABC123XY/romanze-eins")] }),
    mk(2, "Fortsetzung", { popularity: 90000, relations: { edges: [{ relationType: "PREQUEL", node: { id: 99, type: "ANIME", format: "TV" } }] } }),
    mk(3, "Steht in der Liste", { popularity: 90000 }),
    mk(4, "Mädchen-Romanze", { popularity: 90000, tags: [{ name: "Yuri", rank: 95 }] }),
    mk(5, "Jungs-Romanze", { popularity: 90000, tags: [{ name: "Boys' Love", rank: 80 }] }),
    mk(6, "Nur woanders", { popularity: 90000, externalLinks: [L("HIDIVE", "https://www.hidive.com/x")] }),
    mk(7, "Von Hand ausgeblendet", { popularity: 90000 }),
    mk(8, "Kurzformat", { popularity: 90000, duration: 4 }),
    mk(9, "Vorige Season läuft noch", { popularity: 90000, status: "RELEASING", startDate: { year: 2026, month: 10, day: 4 } }),
    mk(10, "Ohne Monat", { popularity: 90000, startDate: { year: 2027, month: null, day: null } }),
    mk(11, "Zu weit weg", { popularity: 90000, startDate: { year: 2027, month: 4, day: 3 } }),
    mk(12, "Netflix ohne Link, von Hand", { popularity: 20000, externalLinks: [] }),
    mk(13, "Läuft mit Wertung", { popularity: 15000, status: "RELEASING", startDate: { year: 2026, month: 12, day: 28 }, nextAiringEpisode: { airingAt: 1800000000, episode: 4 }, averageScore: 74, tags: [{ name: "Isekai", rank: 90 }], genres: ["Action", "Adventure", "Fantasy"] }),
    mk(14, "AniList sagt Romanze, von Hand nicht", { popularity: 50, genres: ["Fantasy", "Romance"] }),
    mk(15, "Von Hand Romanze", { popularity: 40, genres: ["Drama"] }),
    mk(16, "Steins;Gate Neu", { popularity: 90000 }),
    mk(17, "Gerade zu Ende", { popularity: 14000, status: "FINISHED", startDate: { year: 2027, month: 1, day: 1 }, endDate: { year: 2027, month: 1, day: 15 }, episodes: 6 }),
    mk(18, "Lange zu Ende", { popularity: 90000, status: "FINISHED", startDate: { year: 2026, month: 12, day: 10 }, endDate: { year: 2026, month: 12, day: 24 } }),
    mk(19, "Neuer Film", { popularity: 13000, format: "MOVIE", episodes: 1, duration: 100, externalLinks: [L("Netflix", "https://www.netflix.com/de/title/81999999")] }),
    mk(20, "Langer Name Der Gekürzt Wird", { popularity: 12000 }),
    ...Array.from({ length: 12 }, (_, i) => mk(100 + i, "Füller " + i, { popularity: 11000 - i })),
    mk(21, "Schwache Vorlage", { popularity: 90000, relations: { edges: [{ relationType: "SOURCE", node: { id: 501, type: "MANGA", averageScore: 60 } }] } }),
    mk(22, "Schwache Vorlage, läuft aber gut", { popularity: 12500, status: "RELEASING", startDate: { year: 2027, month: 1, day: 5 }, nextAiringEpisode: { airingAt: 1800000000, episode: 3 }, averageScore: 72, relations: { edges: [{ relationType: "SOURCE", node: { id: 502, type: "MANGA", averageScore: 60 } }] } }),
    mk(23, "Fällt nach drei Folgen durch", { popularity: 90000, status: "RELEASING", startDate: { year: 2027, month: 1, day: 2 }, nextAiringEpisode: { airingAt: 1800000000, episode: 4 }, averageScore: 60 }),
    mk(24, "Gute Vorlage", { popularity: 12400, relations: { edges: [{ relationType: "SOURCE", node: { id: 503, type: "MANGA", averageScore: 82 } }, { relationType: "OTHER", node: { id: 504, type: "MANGA", averageScore: 40 } }] } }),
    mk(200, "Kleine Romanze auf Platz 20", { popularity: 10, genres: ["Romance"], externalLinks: [L("Amazon Prime Video", "https://www.amazon.de/dp/X")] }),
  ];
  const ov = { pf: { "Netflix ohne Link, von Hand": "nf", "Nur woanders": "" }, aus: ["Von Hand ausgeblendet"], rom: { "14": false, "Von Hand Romanze": true }, name: { "20": "Kurz" }, text: { "1": "  Deutscher Text.  ", "Gute Vorlage": "Text über den Namen." } };
  const r = neuPick(media, x => x.id === 3, ov, now), by = Object.fromEntries(r.map(x => [x[0], x])), ids = r.map(x => x[0]);
  ok(seasonName(now) === "Winter 2027" && seasonName(Date.UTC(2027, 3, 2)) === "Frühling 2027", "Name der Season");
  ok([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 18].every(i => !ids.includes(i)), "Regeln: Fortsetzung, Liste, BL/GL, fremde Plattform, ausgeblendet, Kurzformat, vorige Season, ohne Monat, zu weit weg, Steins;Gate, lange zu Ende bleiben draußen – " + ids.filter(i => [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 16, 18].includes(i)));
  ok([1, 12, 13, 17, 19, 20].every(i => ids.includes(i)), "Regeln: die passenden Titel sind dabei");
  ok(r.filter(x => x[16] === 1).length === 15 && r.every(x => x[16] === 1 || x[6].split("|").includes("Romance")), "15 meisterwartete, dazu nur Romanzen");
  ok(ids.includes(200) && by[200][16] === 0 && by[200][5] === "pv" && ids.includes(15) && !ids.includes(14), "Romanzen außerhalb der 15: AniList und Handpflege (14 nicht, 15 und 200 ja)");
  ok(by[1][6] === "Romance|Action|Comedy" && by[1][15] === "https://www.crunchyroll.com/de/series/GABC123XY/romanze-eins", "Romanze steht vorn, Link zeigt auf die deutsche Serienseite: " + by[1][6] + " " + by[1][15]);
  ok(by[12][5] === "nf" && by[12][15] === "" && by[19][15] === "https://www.netflix.com/title/81999999" && by[19][13] === "F", "Plattform von Hand, Netflix-Link, Film");
  ok(by[13][6] === "Isekai|Action|Abenteuer" && by[13][10] === 74 && by[13][11] === 3 && by[13][14] === 1800000000, "laufende Serie: Genres, Wertung, gelaufene Folgen, nächster Termin");
  ok(by[17][11] === 6 && by[20][1] === "Kurz" && by[1][7] === "medium/bx1-a.jpg" && by[1][8] === "abcdefghijk", "fertige Serie zählt alle Folgen, Anzeigename von Hand, Cover-Pfad, Trailer");
  ok(!ids.includes(21) && !ids.includes(23) && ids.includes(22) && ids.includes(24), "V632: schwache Vorlage (unter 6,5) und nach drei Folgen durchgefallen bleiben draußen; läuft es trotzdem gut oder ist die Vorlage gut, bleibt es drin");
  ok(by[1][17] === "Deutscher Text." && by[24][17] === "Text über den Namen." && by[12][17] === "" && r.every(x => x.length === 18 && typeof x[17] === "string"), "V632: deutscher Text aus der Handpflege (über Nummer oder Namen), sonst leer");
  ok(JSON.stringify(r).length < 20000 && r.length <= 40, "Ergebnis bleibt klein");
})();

// ---------- Teil 2: App ----------
const NOW = Date.parse("2027-01-20T12:00:00+01:00"), ts = s => Math.floor(Date.parse(s) / 1000);
const CV = "medium/bx", LONG = "Kommt noch mit einem sehr langen Titel, der über zwei Zeilen hinausgeht und umbrechen muss";
const T1 = "Ein Junge findet ein Schwert, das sprechen kann. Gemeinsam ziehen sie durch ein Land, in dem Magie verboten ist. Spannend und mit viel Herz.";
const T2 = "Vier Freunde brechen zu einer Reise auf, die niemand vor ihnen überlebt hat. Unterwegs merken sie, dass einer von ihnen ein Geheimnis hat. Der Text ist absichtlich etwas länger, damit er über mehrere Zeilen läuft und zeigt, dass nichts abgeschnitten wird.";
const T6 = "Eine Bäckerin und ein Nachtwächter sehen sich nur in der Dämmerung.", T9 = "<script>alert(2)</script><b>fett</b> <img src=/evil.png onerror=alert(3)>";
const SAMPLE = [
  [1001, "Beste neue Serie", 2027, 1, 3, "cr", "Action|Fantasy", CV + "1001-a.jpg", "abcdefghijk", 5000, 82, 3, 12, "S", ts("2027-01-24T15:00:00Z"), "https://www.crunchyroll.com/de/series/GABCDEFGH/beste-neue-serie", 1, T1],
  [1002, "Romanze läuft", 2027, 1, 9, "cr", "Romance|Comedy", CV + "1002-a.jpg", "bcdefghijkl", 3000, 71, 2, 0, "S", ts("2027-01-23T15:00:00Z"), "https://www.crunchyroll.com/de/series/GBBBBBBBB", 0, "Zwei Nachbarn streiten sich jeden Morgen."],
  [1003, "Erst eine Folge", 2027, 1, 15, "nf", "Drama", CV + "1003-a.jpg", "", 2500, 75, 1, 12, "S", ts("2027-01-22T15:00:00Z"), "https://www.netflix.com/title/81234567", 1, "   "],
  [1004, LONG, 2027, 2, 4, "nf", "Abenteuer", CV + "1004-a.jpg", "cdefghijklm", 9000, 0, 0, 7, "S", ts("2027-02-04T08:00:00Z"), "https://www.netflix.com/title/81234568", 1, T2],
  [1005, "Tag offen", 2027, 2, 0, "cr", "Fantasy|Isekai", "", "", 800, 0, 0, 0, "S", 0, "", 1], // alter Stand ohne Textfeld
  [1006, "Spätabends in Japan", 2027, 1, 22, "cr", "Romance|Drama", CV + "1006-a.jpg", "defghijklmn", 700, 0, 0, 12, "S", ts("2027-01-21T16:30:00Z"), "https://www.crunchyroll.com/de/series/GCCCCCCCC/spaet", 1, T6],
  [1007, "Neuer Film", 2027, 1, 10, "nf", "Romance|Drama", CV + "1007-a.jpg", "efghijklmno", 600, 79, 1, 1, "F", 0, "https://www.netflix.com/title/81234569", 1, 42],
  [1008, "Fertige Kurzserie", 2027, 1, 2, "pv", "Comedy", CV + "1008-a.jpg", "", 500, 68, 6, 6, "S", 0, "", 1],
  [1009, "<img src=x onerror=alert(1)>", 2027, 1, 5, "cr", "Action|<b>x</b>", "../../evil.jpg", "\"onload=alert(1)", 1, 50, 3, 12, "S", 0, "javascript:alert(1)", 1, T9],
  [1010, "__LISTE__", 2027, 1, 5, "cr", "Action", CV + "1010-a.jpg", "", 1, 90, 5, 12, "S", 0, "", 1],
  [1011, "Falsche Plattform", 2027, 1, 5, "xx", "Action", "", "", 1, 90, 5, 12, "S", 0, "", 1],
  [1001, "Doppelt", 2027, 1, 5, "cr", "Action", "", "", 1, 90, 5, 12, "S", 0, "", 1],
  [1012, "Zu kurz"],
  "kein Eintrag",
];
// Nummer | kleine Zeile | große Zeile | Titel | Genres | Plattform/Folgen/Hinweis | vorläufige Wertung | Knöpfe (L = Serienseite, T = Trailer)
const WANT = [
  "1006|Startet am|Do., 21. Januar|Spätabends in Japan|Romance · Drama|Crunchyroll/12 Folgen||T",
  "1004|Startet am|Do., 4. Februar|" + LONG + "|Abenteuer|Netflix/7 Folgen||T",
  "1005|Startet im|Februar|Tag offen|Fantasy · Isekai|Crunchyroll||",
  "1001|Läuft seit 3. Jan.|Folge 3|Beste neue Serie|Action · Fantasy|Crunchyroll/12 Folgen/Wertung vorläufig|8,2|LT",
  "1007|Seit 10. Jan.|Film|Neuer Film|Romance · Drama|Netflix/Wertung vorläufig|7,9|LT",
  "1008|Komplett|6 Folgen|Fertige Kurzserie|Comedy|Prime Video/Wertung vorläufig|6,8|",
  "1009|Läuft seit 5. Jan.|Folge 3|<img src=x onerror=alert(1)>|Action|Crunchyroll/12 Folgen/Wertung vorläufig|5,0|",
  "1003|Läuft seit 15. Jan.|Folge 1|Erst eine Folge|Drama|Netflix/12 Folgen||L",
];
const WANT_P = [
  "1006|Startet am|Do., 21. Januar|Spätabends in Japan|Romance · Drama|Crunchyroll/12 Folgen||T",
  "1007|Seit 10. Jan.|Film|Neuer Film|Romance · Drama|Netflix/Wertung vorläufig|7,9|LT",
  "1002|Läuft seit 9. Jan.|Folge 2|Romanze läuft|Romance · Comedy|Crunchyroll/Wertung vorläufig|7,1|LT",
];
const TEXT = { 1001: T1, 1004: T2, 1006: T6, 1009: T9 }, HREF = { 1001: "https://www.crunchyroll.com/de/series/GABCDEFGH/beste-neue-serie", 1007: "https://www.netflix.com/title/81234569", 1003: "https://www.netflix.com/title/81234567" };
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0]).replace(/^\/+/, "") || "index.html"); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const b = await chromium.launch();
  for (const safari of [false, true]) for (const [w, h] of [[320, 568], [375, 667], [393, 852], [430, 932]]) {
    if (process.env.NUR && process.env.NUR !== `${w}-${safari ? "safari" : "app"}`) continue;
    const tag = `${w} ${safari ? "Safari" : "App"}`, okT = (c, t) => ok(c, `${tag}: ${t}`), J = JSON.stringify;
    const ctx = await b.newContext({ ...devices["iPhone 13"], viewport: { width: w, height: safari ? h - 193 : h }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, timezoneId: "Europe/Berlin", locale: "de-DE" });
    await ctx.addInitScript(([app, fake]) => { Object.defineProperty(navigator, "standalone", { get: () => app }); ["install-closed", "ach-info", "ach-re2", "chat-asked"].forEach(k => localStorage.setItem("cr-top100-" + k, "1")); localStorage.setItem("cr-top100-news-mode", JSON.stringify("all"));
      const D = Date, off = fake - D.now(); class F extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } } window.Date = F; }, [!safari, NOW]);
    const p = await ctx.newPage(), errs = []; let dialogs = 0; p.on("pageerror", e => errs.push(e.message)); p.on("dialog", d => { dialogs++; d.dismiss().catch(() => {}); });
    let evil = 0; await p.route(/evil/, r => { evil++; r.abort(); });
    await p.route(/googleapis|gstatic|firebase|workers\.dev|klipy|youtube|tvmaze|kitsu|graphql|githubusercontent|anilist|myanimelist|ytimg/, r => r.abort());
    await p.route(/s4\.anilist\.co\/.*bx100[1-8]-a/, r => r.fulfill({ status: 200, contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="230" height="326"><rect width="230" height="326" fill="#456"/></svg>' })); // Cover der Beispieltitel
    const up = () => p.waitForFunction(() => window.__appUp === true && !document.getElementById("boot"), null, { timeout: 30000 });
    const fill = () => p.evaluate(S => { air.n = S.map(x => Array.isArray(x) && x[1] === "__LISTE__" ? Object.assign(x.slice(), { 1: items[0].title }) : x); air.ns = "Winter 2027"; v369Refresh(); }, SAMPLE);
    await p.goto(`http://127.0.0.1:${srv.address().port}/index.html`); await up();
    await p.addStyleTag({ content: ".ach-ban{display:none!important}" });
    await fill(); await p.waitForTimeout(500);
    const wait = ms => p.waitForTimeout(ms), tab = v => p.locator(`[role=tab][data-view="${v}"]`).first().click();
    const getY = () => p.evaluate(() => Math.round(getY()));
    // ---- Startseite: der Knopf ----
    const home = () => p.evaluate(() => { const b = document.getElementById("baldBtn"), vw = document.documentElement.clientWidth, f = n => Math.round(n * 10) / 10, r = e => e.getBoundingClientRect(), vis = e => !!e && !e.hidden && r(e).height > 0;
      const tip = document.getElementById("dayTip"), bar = document.querySelector(".bar"), sm = b.querySelector("small"), parts = [...sm.children].filter(e => getComputedStyle(e).display !== "none");
      return { da: vis(b), name: b.querySelector("b").textContent, sub: sm.textContent, l: f(r(b).left), r: f(vw - r(b).right), h: f(r(b).height), tipL: vis(tip) ? f(r(tip).left) : null, tipR: vis(tip) ? f(vw - r(tip).right) : null, zumTipp: vis(tip) ? f(r(tip).top - r(b).bottom) : null, vonLeiste: f(r(b).top - r(bar).bottom),
        ganz: parts.every(e => e.scrollWidth <= e.clientWidth + 1 && r(e).right <= r(sm).right + 0.5) && r(sm).right <= r(b.querySelector(".bn-ha")).left, zeilen: Math.round(r(sm).height / parseFloat(getComputedStyle(sm).lineHeight || 18)),
        liste: vis(document.getElementById("list")), seite: vis(document.getElementById("bald")), leiste: vis(document.getElementById("baldBar")), neuBtn: vis(document.getElementById("newBtn")), sw: document.documentElement.scrollWidth, vw, status: document.getElementById("status").textContent }; });
    let d = await home();
    okT(d.da && d.name === "Bald neu" && d.sub === "8 neue Anime · noch nicht in der Liste" && d.liste && !d.seite && !d.leiste, "Startseite: Knopf „Bald neu“ mit Zahl, darunter die Liste – " + J([d.name, d.sub]));
    okT(d.l === d.tipL && d.r === d.tipR && d.l === 16 && d.r === 16 && d.h >= 56 && d.sw === d.vw, `Knopf so breit wie der Tipp des Tages, Rand 16 (${d.l}/${d.r}, Tipp ${d.tipL}/${d.tipR}), Höhe ${d.h}`);
    okT(d.zumTipp === 14 && d.vonLeiste >= 10 && d.vonLeiste <= 14, `Abstände: Zeile darüber→Knopf ${d.vonLeiste}, Knopf→Tipp des Tages ${d.zumTipp}`);
    okT(d.ganz, "Zeile im Knopf nicht abgeschnitten (schmal: zwei Zeilen) – Zeilen: " + d.zeilen);
    // ---- Seite öffnen ----
    const page = () => p.evaluate(() => { const bx = document.getElementById("bald"); if (!bx || bx.hidden) return null;
      const vw = document.documentElement.clientWidth, f = n => Math.round(n * 10) / 10, r = e => e.getBoundingClientRect(), vis = e => !!e && !e.hidden && r(e).height > 0, cards = [...bx.querySelectorAll(".bn-card")], M = f(r(bx).left), bar = document.getElementById("baldBar"), intro = bx.querySelector(".bn-intro"), heads = [...bx.querySelectorAll(".bn-h")];
      const one = c => { const cv = c.querySelector(".bn-cv"), tx = c.querySelector(".bn-tx"), st = c.querySelector(".stamp"), ds = c.querySelector(".bn-d"), ft = c.querySelector(".bn-a"), sm = c.querySelector(".bn-when small"), bg = c.querySelector(".bn-when b"), btns = [...ft.children], kids = [...tx.children], low = Math.max(r(cv).bottom, r(tx).bottom - parseFloat(getComputedStyle(tx).paddingBottom || 0)), first = c === c.parentNode.firstElementChild;
        return { id: +c.dataset.nn, row: [c.dataset.nn, sm.textContent, bg.textContent, c.querySelector("h3").textContent, (c.querySelector(".bn-g") || {}).textContent || "", [...c.querySelectorAll(".bn-f > *")].map(e => e.textContent).join("/"), st ? st.textContent : "", btns.map(e => e.tagName === "A" ? "L" : "T").join("")].join("|"),
          text: ds ? ds.textContent : null, href: (ft.querySelector("a") || { getAttribute: () => "" }).getAttribute("href"), linkTxt: ft.querySelector("a") ? ft.querySelector("a").textContent.replace(/\s+/g, " ").trim() : "", target: ft.querySelector("a") ? ft.querySelector("a").target + "/" + ft.querySelector("a").rel : "",
          cvL: f(r(cv).left), cvW: f(r(cv).width), cvH: f(r(cv).height), img: !!cv.querySelector("img"), imgOk: !cv.querySelector("img") || (cv.querySelector("img").classList.contains("ok") ? getComputedStyle(cv.querySelector("img")).opacity === "1" : getComputedStyle(cv.querySelector("img")).opacity === "0"), imgDa: !!cv.querySelector("img.ok"), gap: f(r(tx).left - r(cv).right), padT: f(r(cv).top - r(c).top), first, padB: f(r(c).bottom - Math.max(low, ds ? r(ds).bottom : 0, vis(ft) ? r(ft).bottom : 0)),
          dsL: ds ? f(r(ds).left) : null, dsR: ds ? f(vw - r(ds).right) : null, dsT: ds ? f(r(ds).top - low) : null, dsFont: ds ? getComputedStyle(ds).fontSize : "", ftVis: vis(ft), ftL: vis(ft) ? f(r(ft).left) : null, ftT: vis(ft) ? f(r(ft).top - (ds ? r(ds).bottom : low)) : null, btnH: btns.map(e => f(r(e).height)), btnIn: btns.every(e => r(e).right <= vw - M + 0.5),
          stDash: st ? getComputedStyle(st).borderTopStyle : "", stR: st ? f(vw - r(st).right) : null, stT: st ? f(r(st).top - r(cv).top) : null, stW: st ? f(r(st).width) : null, stFrei: !st || kids.every(e => { const range = document.createRange(); range.selectNodeContents(e); return [...range.getClientRects()].every(q => q.right <= r(st).left - 2 || q.top >= r(st).bottom); }),
          eineZeile: r(sm).height < 18 && r(bg).height < 30, run: c.classList.contains("run"), farbe: getComputedStyle(sm).color }; };
      const all = [...bx.querySelectorAll("*")].filter(e => r(e).width > 0);
      return { M, heads: heads.map(h => h.firstChild.textContent + "|" + h.querySelector("i").textContent), headL: heads.map(h => f(r(h).left)), headR: heads.map(h => f(vw - r(h.querySelector("i")).right)), headGap: heads.map(h => f(r(h.nextElementSibling.querySelector(".bn-cv")).top - r(h).bottom)), headTop: heads.map((h, i) => f(r(h).top - r(i ? h.previousElementSibling : intro).bottom)),
        intro: intro.textContent, introL: f(r(intro).left), introR: f(vw - r(intro).right), introT: vis(bar) ? f(r(intro).top - r(bar).bottom) : null, cards: cards.map(one),
        html: bx.querySelectorAll("script, img[onerror], img[src*='evil'], h3 *, .bn-d *, .bn-g *, .bn-when small *, .bn-when b *").length, drin: all.every(e => r(e).left >= -0.5 && r(e).right <= vw + 0.5), sw: document.documentElement.scrollWidth, vw,
        status: document.getElementById("status").textContent, leiste: vis(bar) ? bar.textContent.replace(/\s+/g, " ").trim() : "", barL: vis(bar) ? f(r(bar).left) : null, barR: vis(bar) ? f(vw - r(bar).right) : null, zurueckH: vis(bar) ? f(r(bar.querySelector("button")).height) : 0,
        weg: ["list", "dayTip", "baldBtn", "newBtn", "whyBtn", "neuBar", "prisBar", "tiles", "news", "chats", "empty"].filter(id => vis(document.getElementById(id))) }; });
    const open = async () => { await p.locator("#baldBtn").tap(); await wait(450); };
    await open(); d = await page();
    okT(!!d, "Antippen öffnet die Seite");
    if (!d) { await ctx.close(); continue; }
    okT(await getY() === 0, "Seite beginnt oben");
    okT(d.status === "8 neue Anime" && d.leiste === "✦ Bald neuZurück" && d.weg.length === 0, `oben „8 neue Anime“ und die Leiste mit „Zurück“; Liste, Tipp des Tages und Knöpfe der Liste sind weg – ${J([d.status, d.leiste, d.weg])}`);
    okT(d.intro.includes("noch nicht in der Liste") && J(d.heads) === J(["Startet bald|3", "Läuft bereits|5"]), "Hinweis „noch nicht in der Liste“, Gruppen „Startet bald“ und „Läuft bereits“ mit Zahl – " + J(d.heads));
    const rows = d.cards.map(c => c.row);
    okT(J(rows) === J(WANT), "Reihenfolge, Start, Titel, Genres, Plattform, vorläufige Wertung und Knöpfe stimmen\n      ist:  " + J(rows) + "\n      soll: " + J(WANT));
    okT(d.cards.every(c => (TEXT[c.id] || null) === c.text), "deutscher Text steht da, wo es einen gibt – sonst kein leerer Absatz: " + J(d.cards.filter(c => (TEXT[c.id] || null) !== c.text).map(c => [c.id, c.text])));
    okT(d.cards.every(c => (HREF[c.id] || "") === c.href) && d.cards.filter(c => c.href).every(c => /^Auf (Crunchyroll|Netflix) öffnen$/.test(c.linkTxt) && c.target === "_blank/noopener"), "Knopf zur Serienseite nur bei gestarteten Titeln mit Link: " + J(d.cards.map(c => [c.id, c.href ? 1 : 0, c.linkTxt])));
    okT(d.html === 0 && evil === 0 && dialogs === 0 && d.cards.filter(c => !c.img).map(c => c.id).join() === "1005,1009", `unsaubere Daten stehen nur als Text da (${d.html}), kein fremdes Bild (${evil}), ohne Cover: ${d.cards.filter(c => !c.img).map(c => c.id)}`);
    okT(d.cards.every(c => c.imgOk) && d.cards.slice(0, 3).filter(c => c.img).every(c => c.imgDa), "Cover erscheinen erst, wenn sie geladen sind (kein Fehler-Symbol bei schwachem Netz); die ersten sind sofort da – " + J(d.cards.map(c => [c.id, c.img, c.imgDa])));
    // Abstände und Maße
    const cw = w < 360 ? 86 : 112, cg = w < 360 ? 11 : 14;
    okT(d.M === 16 && d.introL === 16 && d.introR >= 16 && d.headL.every(x => x === 16) && d.headR.every(x => x === 16) && d.barL === 16 && d.barR === 16, `Ränder 16: Hinweis ${d.introL}, Überschriften ${d.headL}/${d.headR}, Leiste ${d.barL}/${d.barR}`);
    okT(d.cards.every(c => c.cvL === 16 && c.cvW === cw && Math.abs(c.cvH - cw * 1.5) <= 0.6 && c.gap === cg), `Cover ${cw} breit am Rand 16, Abstand zum Text ${cg}: ` + J(d.cards.filter(c => !(c.cvL === 16 && c.cvW === cw && c.gap === cg)).map(c => [c.id, c.cvL, c.cvW, c.cvH, c.gap])));
    okT(d.cards.every(c => c.padT === (c.first ? 12 : 19) && c.padB === 16) && d.headGap.every(x => x === 12) && d.headTop.every(x => x === 22), `Abstände: Überschrift→Cover ${d.headGap}, zwischen den Karten 16 + Linie + 18, vor der Überschrift ${d.headTop} – ` + J(d.cards.map(c => [c.padT, c.padB])));
    okT(d.introT === 16, `Leiste→Hinweis ${d.introT} (wie Zeile→Knopf auf der Startseite)`);
    okT(d.cards.filter(c => c.text !== null).every(c => c.dsL === 16 && c.dsR >= 16 && c.dsT === 10 && c.dsFont === "15px"), "Text: volle Breite am Rand 16, 10 unter Cover/Titelblock, Schrift wie in der Liste – " + J(d.cards.filter(c => c.text !== null).map(c => [c.dsL, c.dsR, c.dsT, c.dsFont])));
    okT(d.cards.every(c => c.ftVis === c.row.split("|")[7].length > 0) && d.cards.filter(c => c.ftVis).every(c => c.ftL === 16 && c.ftT === 10 && c.btnIn && c.btnH.every(x => x >= 32 && x === c.btnH[0])), "Knopfzeile: nur wenn es Knöpfe gibt, 10 darunter, alle gleich hoch (mind. 32) – " + J(d.cards.map(c => [c.ftVis, c.ftT, c.btnH])));
    okT(d.cards.filter(c => c.stDash).map(c => c.id).join() === "1001,1007,1008,1009" && d.cards.filter(c => c.stDash).every(c => c.stDash === "dashed" && c.stR === 16 && c.stT === 0 && c.stW === 52) && d.cards.every(c => c.stFrei), "vorläufige Wertung: gestrichelter Kreis oben rechts, kein Text läuft darunter – " + J(d.cards.filter(c => c.stDash).map(c => [c.id, c.stDash, c.stR, c.stT, c.stW, c.stFrei])));
    okT(d.cards.filter(c => c.id !== 1009).every(c => c.eineZeile), "Start steht einzeilig über dem Titel: " + J(d.cards.filter(c => !c.eineZeile).map(c => c.id)));
    okT(d.cards.every(c => c.run === !c.row.split("|")[1].startsWith("Startet")) && new Set(d.cards.filter(c => c.run).map(c => c.farbe)).size === 1 && d.cards[0].farbe !== d.cards[3].farbe, "„Startet …“ in Gold, „Läuft …“ in Grün");
    okT(d.drin && d.sw === d.vw && d.zurueckH >= 24, "nichts ragt aus dem Bild, Seite nicht breiter als der Bildschirm");
    // ---- Trailer-Fenster ----
    const win = () => p.evaluate(() => { const o = document.getElementById("trOv"), c = o.querySelector(".tr-card").getBoundingClientRect(), a = document.querySelector("#trAct a"); return { open: !o.hidden, title: document.getElementById("trTtl").textContent, meta: [...document.querySelectorAll("#trMt > span")].map(s => s.textContent), rt: (document.querySelector("#trMt .rt.nn") || {}).textContent || "", rtDash: document.querySelector("#trMt .rt.nn") ? getComputedStyle(document.querySelector("#trMt .rt.nn")).borderTopStyle : "", href: a ? a.getAttribute("href") : "", btn: a ? a.textContent.trim() : "", none: !!document.querySelector("#trVid .tr-no"), ext: (document.querySelector("#trVid a.tr-ext") || { getAttribute: () => "" }).getAttribute("href"), inView: c.left >= 0 && c.right <= innerWidth + 0.5, cv: !!document.querySelector("#trCv img"), acts: document.getElementById("trAct").children.length }; });
    const openId = async id => { const l = p.locator(`#bald .bn-card[data-nn="${id}"] [data-nnt]`); await l.scrollIntoViewIfNeeded(); await l.tap(); await wait(350); return win(); };
    const close = async () => { await p.locator("#trOv .tr-x").tap(); await wait(250); return p.evaluate(() => document.getElementById("trOv").hidden); };
    let x = await openId(1001);
    okT(x.open && x.title === "Beste neue Serie" && x.rt === "8,2" && x.rtDash === "dashed" && x.meta.join("|") === "8,2|vorläufig · nach 3 Folgen|Action · Fantasy|Crunchyroll", "Trailer-Fenster mit vorläufiger Wertung: " + x.meta.join("|"));
    okT(x.href === HREF[1001] && x.btn === "Auf Crunchyroll öffnen" && x.ext === "https://www.youtube.com/watch?v=abcdefghijk" && x.inView && x.cv, "Fenster: Knopf zur Serienseite, Trailer, im Bild");
    okT(await close() && !!(await page()), "Fenster schließt, die Seite steht noch da");
    x = await openId(1004);
    okT(x.open && x.meta.join("|") === "Start am Do., 4. Februar|Abenteuer|Netflix" && x.href === "" && x.acts === 0 && x.inView, "noch nicht gestartet: Startdatum, kein Knopf zur Serienseite – " + x.meta.join("|"));
    await close();
    x = await openId(1006);
    okT(x.meta[0] === "Start am Do., 21. Januar", "Start in deutscher Zeit (Japan: 22.) – " + x.meta[0]);
    await close();
    x = await openId(1007);
    okT(x.meta.join("|") === "7,9|vorläufig|Romance · Drama|Netflix" && x.btn === "Auf Netflix öffnen", "Film – " + x.meta.join("|"));
    await close();
    await p.evaluate(() => neuOpen(1003)); await wait(300); x = await win();
    okT(x.open && x.meta.join("|") === "Läuft · Folge 1|Drama|Netflix" && x.none && x.href === HREF[1003], "ohne Trailer (Karte hat dann keinen Trailer-Knopf): Hinweis „Noch kein Trailer“ – " + x.meta.join("|"));
    await close();
    const lt = await p.evaluate(() => { const k = Object.keys(TRAILER).find(k => items.some(x => x.key === k)), it = items.find(x => x.key === k); const r = trOpen(k); return { r, title: document.getElementById("trTtl").textContent, want: it.title, rt: (document.querySelector("#trMt .rt") || {}).textContent, wantRt: fmt(it.mine), nn: !!document.querySelector("#trMt .rt.nn"), none: !!document.querySelector("#trVid .tr-no"), acts: document.getElementById("trAct").children.length, neu: trNew }; });
    okT(lt.r === true && lt.title === lt.want && lt.rt === lt.wantRt && !lt.nn && !lt.none && lt.acts >= 2 && lt.neu === null, "Trailer eines Listentitels danach wie gewohnt (Wertung, Knöpfe, kein Hinweis)");
    await close();
    // ---- Zurück: die Liste steht wieder an der alten Stelle ----
    await p.evaluate(() => baldSet(false)); await wait(200);
    await p.evaluate(() => setY(1400)); await wait(250); const y0 = await getY();
    await p.evaluate(() => baldSet(true)); await wait(300);
    okT(y0 > 1000 && await getY() === 0 && !!(await page()), "aus der Mitte der Liste geöffnet: Seite beginnt oben");
    await p.evaluate(() => setY(700)); await wait(200);
    await p.locator("#baldOff").tap(); await wait(400); d = await home();
    okT(!d.seite && d.liste && !d.leiste && Math.abs(await getY() - y0) <= 2, `„Zurück“: Liste wieder da, an der alten Stelle (${await getY()} statt ${y0})`);
    // Reiter wechseln und zurück: Liste, nicht die Seite – an der Stelle von vorher
    await p.evaluate(() => baldSet(true)); await wait(250); await p.evaluate(() => setY(500)); await wait(150);
    await tab("news"); await wait(500);
    const nw = await p.evaluate(() => ({ view: state.view, alt: document.querySelectorAll("#news .nw-neu, #news [data-nn], #nwNeu").length, seite: !document.getElementById("bald").hidden, knopf: !document.getElementById("baldBtn").hidden, leiste: !document.getElementById("baldBar").hidden, news: document.getElementById("news").children.length }));
    okT(nw.view === "news" && nw.alt === 0 && !nw.seite && !nw.knopf && !nw.leiste && nw.news > 0, "News: die alte Reihe „Neue Anime“ ist weg, nichts von „Bald neu“ steht dort – " + J(nw));
    await tab("all"); await wait(500); d = await home();
    okT(!d.seite && d.liste && d.status !== "8 neue Anime" && (safari || Math.abs(await getY() - y0) <= 2), `zurück auf Alle: die Liste${safari ? "" : " an der alten Stelle"} (${await getY()})`);
    // Alle nochmal antippen: von der Seite zurück zur Liste
    await p.evaluate(() => { setY(0); }); await wait(150); d = await home(); okT(d.da, "oben steht der Knopf wieder");
    await open(); okT(!!(await page()), "Seite wieder offen");
    await tab("all"); await wait(400); d = await home();
    okT(!d.seite && d.liste && d.da, "Reiter Alle nochmal antippen: zurück zur Liste");
    // Suchen und Filtern führen zur Liste; der Knopf steht nur ohne Suche und Filter da
    await open(); await p.locator("#q").fill("fri"); await wait(400); d = await home();
    okT(!d.seite && !d.leiste && d.liste && !d.da && /Treffer/.test(d.status), "Suchen auf der Seite: zurück zur Liste mit Treffern, Knopf ausgeblendet – " + d.status);
    await p.locator("#q").fill(""); await wait(400); d = await home();
    okT(d.da && !d.seite && d.liste, "Suche geleert: Startseite mit Knopf");
    await p.evaluate(() => setY(0)); await open();
    await p.evaluate(() => { document.querySelector('#panel [data-sort="neu"]').click(); }); await wait(400); d = await home();
    okT(!d.seite && d.liste && !d.da, "Filtern auf der Seite: zurück zur Liste, Knopf ausgeblendet");
    await p.evaluate(() => { document.getElementById("reset").click(); }); await wait(400); d = await home();
    okT(d.da && !d.seite, "Filter zurückgesetzt: Knopf wieder da");
    // „Zuletzt hinzugefügt“: dort kein Knopf
    if (d.neuBtn) { await p.evaluate(() => { setY(0); document.getElementById("newBtn").click(); }); await wait(400); d = await home(); okT(!d.da && !d.seite, "in „Zuletzt hinzugefügt“ steht der Knopf nicht"); await p.evaluate(() => document.getElementById("neuOff").click()); await wait(400); d = await home(); okT(d.da, "zurück: Knopf wieder da"); }
    // Andere Reiter: kein Knopf, keine Seite
    for (const v of ["genres", "chats", "seen"]) { await tab(v); await wait(350); const s = await p.evaluate(() => [state.view, !document.getElementById("baldBtn").hidden && document.getElementById("baldBtn").getBoundingClientRect().height > 0, !document.getElementById("bald").hidden, !document.getElementById("baldBar").hidden]); okT(s[0] === v && !s[1] && !s[2] && !s[3], `Reiter ${v}: kein Knopf, keine Seite`); }
    await tab("all"); await wait(400);
    // App wird neu geladen, während die Seite offen ist: danach die Liste (an der Stelle von vorher), kein Fehler
    await p.evaluate(() => setY(1400)); await wait(250); await p.evaluate(() => baldSet(true)); await wait(250); await p.evaluate(() => { setY(300); saveSession(); });
    await p.reload(); await up(); await p.addStyleTag({ content: ".ach-ban{display:none!important}" }); await fill(); await wait(600); d = await home();
    okT(!d.seite && d.liste && !d.leiste && (safari || Math.abs(await getY() - y0) <= 2), `neu geladen mit offener Seite: die Liste steht da (${await getY()})`);
    await p.evaluate(() => setY(0)); await wait(200);
    // ---- Priscilla-Modus: nur Romanzen (dann alle, auch die nicht meisterwartete) ----
    await p.evaluate(() => { prisc = true; document.documentElement.classList.add("prisc"); render(); }); await wait(350); d = await home();
    okT(d.da && d.sub === "3 neue Romanzen · noch nicht in der Liste" && d.ganz && d.l === 16 && d.r === 16, "Priscilla-Modus: Knopf zählt die Romanzen – " + d.sub);
    await open(); d = await page();
    okT(!!d && J(d.cards.map(c => c.row)) === J(WANT_P) && J(d.heads) === J(["Startet bald|1", "Läuft bereits|2"]) && d.status === "3 neue Romanzen" && d.leiste === "✦ Bald neu · RomanzenZurück" && d.weg.length === 0, "Priscilla-Modus: nur die Romanzen – " + J(d && [d.cards.map(c => c.row), d.heads, d.status, d.leiste, d.weg]));
    okT(!!d && d.drin && d.sw === d.vw && d.cards.every(c => c.stFrei && c.cvL === 16), "Priscilla-Modus: Seite sauber im Bild");
    await p.evaluate(() => { prisc = false; document.documentElement.classList.remove("prisc"); render(); }); await wait(300); d = await page();
    okT(!!d && d.cards.length === 8, "Modus aus, Seite bleibt offen und zeigt wieder alle");
    // ---- Daten ändern sich, während die Seite offen ist ----
    await p.evaluate(() => { air.n = air.n.filter(x => Array.isArray(x) && x[0] !== 1005); v369Refresh(); }); await wait(300); d = await page();
    okT(!!d && d.cards.length === 7 && d.status === "7 neue Anime" && J(d.heads) === J(["Startet bald|2", "Läuft bereits|5"]), "neue Daten bei offener Seite: Karten und Zahl ziehen mit");
    await p.evaluate(() => { air.n = []; v369Refresh(); }); await wait(350); d = await home();
    okT(!d.seite && !d.leiste && !d.da && d.liste && d.status !== "0 neue Anime", "keine neuen Anime mehr: Seite schließt, kein Knopf, die Liste steht da – " + d.status);
    await p.evaluate(() => { air.n = "kaputt"; v369Refresh(); render(); }); await wait(200); d = await home();
    okT(!d.da && !d.seite && d.liste, "kaputte Daten: kein Knopf, kein Fehler");
    await fill(); await wait(300); d = await home();
    okT(d.da && d.sub === "8 neue Anime · noch nicht in der Liste", "Daten wieder da: Knopf erscheint ohne Neuladen");
    okT(!errs.length && dialogs === 0 && evil === 0, "keine Fehler auf der Seite " + (errs[0] || ""));
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(fails ? `${fails} FEHLER von ${n}` : `ALLES OK · ${n} Prüfungen · Regeln und App · 4 Größen · App und Safari`); process.exit(fails ? 1 : 0);
})();
