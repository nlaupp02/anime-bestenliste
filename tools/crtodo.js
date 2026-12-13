// Für die tägliche Pflege der Crunchyroll-Uhrzeiten (CR_TIME und AIR_HOLD in src/index.html):
// zeigt ohne Internet, was heute zu recherchieren ist, damit ruhige Tage schnell fertig sind.
// Aufruf im Repo-Ordner: node tools/crtodo.js        (montags automatisch VOLL, sonst KURZ)
//                        node tools/crtodo.js voll   (alles prüfen)
// Nur Node, keine Pakete nötig.
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "src", "index.html"), "utf8");
const news = JSON.parse(fs.readFileSync(path.join(ROOT, "news.json"), "utf8"));

// Titel, die nicht bei Crunchyroll laufen (Schlüssel wie in news.json „w“): keine Uhrzeit nötig
const NOT_CR = ["Tokyo Revengers", "JoJo's Bizarre Adventure"];
// V486: dazu alle Titel, die es nur auf Netflix gibt (NF_ONLY in src/index.html)
{ const m = src.match(/const NF_ONLY = new Set\((\[[\s\S]*?\])\);/); if (m) NOT_CR.push(...JSON.parse(m[1])); }

const cut = (start, end) => {
  const a = src.indexOf(start); if (a < 0) throw new Error("nicht gefunden: " + start);
  const b = src.indexOf(end, src.indexOf(start, a) + start.length); if (b < 0) throw new Error("Ende nicht gefunden: " + start);
  return src.slice(a, b + end.length);
};
const fnStart = src.indexOf("function crAt"), fnEnd = src.indexOf("\n}\n", fnStart) + 3;
const code = src.slice(src.indexOf("const CR_TIME = {"), fnEnd) + "\n" + cut("const AIR_HOLD = {", "\n};");
const { CR_TIME, crAt, AIR_HOLD } = new Function(code + "\nreturn { CR_TIME, crAt, AIR_HOLD };")();

const DAY = 864e5, now = Date.now();
const fmt = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const de = t => fmt.format(new Date(t));
const berlinDay = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", weekday: "short" }).format(new Date(now));
const voll = process.argv.includes("voll") || berlinDay === "Mon";

// AniList-ID → Titel der App (ohne die Nicht-Crunchyroll-Titel, falls die ID noch woanders vorkommt)
const names = {}, onlyNotCr = {};
for (const [k, ids] of Object.entries(news.w)) for (const r of ids) {
  const id = Math.abs(r); (names[id] = names[id] || []).push(k);
}
for (const id of Object.keys(names)) onlyNotCr[id] = names[id].every(k => NOT_CR.includes(k));
const title = id => (names[id] || ["?"]).join(" / ");
const lineOf = id => { const m = src.match(new RegExp("^\\s*" + id + ": \\[[^\\n]*$", "m")); return m ? m[0].trim() : ""; };

const fehlt = [], neu = [], verl = [], weg = [], holdWeg = [], alle = [], termin = [];
for (const [id, a] of Object.entries(news.m)) {
  const [st, at, ep, y, mo, d] = a, t = at * 1000, held = AIR_HOLD[id] && AIR_HOLD[id][0] === at;
  if (onlyNotCr[id] || held) continue;
  if (st === 1 && at && t > now - 12 * 3600e3 && t < now + 7 * DAY && !crAt(t, id)) {
    const c = CR_TIME[id];
    const why = !c ? "keine Zeile" : now > Date.parse(c[1] + "T00:00:00Z") || t > Date.parse(c[1] + "T00:00:00Z") ? "Zeile abgelaufen (" + c[1] + ")" : "Wochentag/Zeit passt nicht zur Ausstrahlung (verschoben?)";
    fehlt.push(`${id} ${title(id)} – Folge ${ep}, Japan ${de(t)} – ${why}`);
  }
  if (st === 2 && !CR_TIME[id]) {
    const s = at ? t : y && mo && d ? Date.UTC(y, mo - 1, d) : 0;
    if (s && s < now + (voll ? 21 : 7) * DAY) neu.push(`${id} ${title(id)} – Start ${de(s)}`);
  }
  if (voll && st === 1 && at && t > now + 14 * DAY) termin.push(`${id} ${title(id)} – Folge ${ep} laut AniList ${de(t)}: Termin bestätigt?`);
}
for (const [id, c] of Object.entries(CR_TIME)) {
  const until = Date.parse(c[1] + "T00:00:00Z"), a = news.m[id], t = a && a[1] ? a[1] * 1000 : 0;
  if (now > until + 7 * DAY) weg.push(`${id} ${title(id)} – gültig bis ${c[1]}: Zeile entfernen`);
  else if (until < now + 7 * DAY && t > until && t < until + 8 * DAY) verl.push(`${id} ${title(id)} – gültig bis ${c[1]}, nächste Folge ${de(t)}: verlängern?`);
  if (voll) alle.push(`${id} ${title(id)} – ${c[0]} (${t ? "nächste Folge in der App: " + (crAt(t, id) ? de(crAt(t, id)) : "ohne Zeit") : "keine Folge in news.json"})`);
}
for (const [id, h] of Object.entries(AIR_HOLD)) {
  const a = news.m[id];
  if (!a || a[1] !== h[0]) holdWeg.push(`${id} ${title(id)} – Zeitpunkt steht nicht mehr in news.json: Zeile entfernen`);
  else if (voll) termin.push(`${id} ${title(id)} – AIR_HOLD aktiv (AniList ${de(h[0] * 1000)}): inzwischen offiziell?`);
}

const out = (h, l) => { if (l.length) console.log("\n" + h + " (" + l.length + "):\n  " + l.join("\n  ")); };
console.log(`Modus: ${voll ? "VOLL (alle Zeilen prüfen)" : "KURZ (nur die Liste unten)"} · news.json Stand ${new Date(news.t * 1000).toISOString().slice(0, 16)}Z`);
out("Folge in den nächsten 7 Tagen ohne Uhrzeit – recherchieren", fehlt);
out(`Neue Staffel in den nächsten ${voll ? 21 : 7} Tagen ohne Zeile – recherchieren`, neu);
out("Zeile läuft bald ab, Staffel läuft weiter – recherchieren", verl);
out("Abgelaufene Zeilen – ohne Recherche entfernen", weg);
out("AIR_HOLD ohne Wirkung – ohne Recherche entfernen", holdWeg);
out("VOLL: alle Zeilen in CR_TIME gegen tatsächliche Veröffentlichungen prüfen", alle);
out("VOLL: Termine weit in der Zukunft / AIR_HOLD prüfen", termin);
const todo = fehlt.length + neu.length + verl.length + weg.length + holdWeg.length + alle.length + termin.length;
console.log(todo ? "\nZU TUN: " + todo + " Punkt(e)" : "\nNICHTS ZU TUN");
