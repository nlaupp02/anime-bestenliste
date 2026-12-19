// V581: Glocke. Ereignisse je Titel für die Mitteilungen – der Chat-Dienst holt news.json regelmäßig und schickt jedes Ereignis einmal
// an die Geräte, die bei diesem Titel die Glocke an haben. Arten: a = neue Staffel angekündigt, d = Starttermin steht oder hat sich
// geändert, s = neue Staffel läuft. Grundlage ist der Vergleich mit dem vorigen Stand von news.json (w und m, siehe tools/news.js).
// news.json bekommt dafür e: [[Zeit (Sekunden), Titel, AniList-Nummer, Art, Text], …]; Ereignisse bleiben 4 Tage stehen.
const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
// m-Eintrag: [Status, nächste Folge, Folge, Jahr, Monat, Tag, Folgen] → „am 10. Januar 2027“ / „im Januar 2027“ / „2027“
const when = x => !x || !x[3] ? "" : !x[4] ? String(x[3]) : !x[5] ? "im " + MON[x[4] - 1] + " " + x[3] : "am " + x[5] + ". " + MON[x[4] - 1] + " " + x[3];
const KEEP = 4 * 86400;
function evDiff(prev, w, m, t) {
  const keep = (prev && Array.isArray(prev.e) ? prev.e : []).filter(x => Array.isArray(x) && x.length >= 5 && t - x[0] < KEEP);
  if (!prev || !prev.w || !prev.m) return keep; // erster Lauf: nichts zu vergleichen
  const out = keep.slice(), have = new Set(keep.map(x => x[1] + "|" + x[2] + "|" + x[3] + "|" + x[4]));
  const add = (k, id, ty, txt) => { const s = k + "|" + id + "|" + ty + "|" + txt; if (!have.has(s)) { have.add(s); out.push([t, k, id, ty, txt]); } };
  for (const k of Object.keys(w)) for (const id of w[k]) {
    if (!(id > 0)) continue; // negativ = der Titel selbst, keine neue Staffel
    const x = m[id], o = prev.m[id], was = Array.isArray(prev.w[k]) && prev.w[k].includes(id);
    if (!x) continue;
    const d = when(x);
    if (!was) { // neu in der Liste der laufenden/angekündigten Staffeln dieses Titels
      if (x[0] === 2) add(k, id, "a", "Neue Staffel angekündigt" + (d ? " – startet " + (x[4] ? d : "voraussichtlich " + d) : ""));
      else if (x[0] === 1) add(k, id, "s", "Neue Staffel läuft jetzt");
      continue;
    }
    if (!o) continue;
    if (o[0] === 2 && x[0] === 1) { add(k, id, "s", "Neue Staffel läuft jetzt"); continue; }
    // Starttermin: nur wenn mindestens der Monat bekannt ist und sich die Angabe geändert hat (genauer geworden oder verschoben)
    if (x[0] === 2 && x[4] && d !== when(o)) add(k, id, "d", o[4] ? "Neuer Starttermin: " + d.replace(/^(am|im) /, "") : "Neue Staffel startet " + d);
  }
  return out;
}
module.exports = { evDiff, when };
