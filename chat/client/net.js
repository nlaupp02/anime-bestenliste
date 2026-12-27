// ===== Echter Chat: Abgleich mit dem eigenen Dienst (Cloudflare). Alles, was das Gerät verlässt, ist vorher verschlüsselt (E2E). =====
// Diese Datei wird von chat/tools/inline.py in src/index.html eingesetzt (zwischen den Marken „chat-net“).
var KEY_CNET = "cr-top100-chatnet"; // { uid, id: { priv, pub }, ok: Schlüssel liegt beim Dienst, bk: PIN-Sicherung angelegt, peers: { uid: { pub, t } } }
var KEY_CPUSH = "cr-top100-chatpush"; // { on, id: Kennung dieses Geräts, ep: Adresse beim Mitteilungs-Dienst, rooms: { Raum: wann angemeldet } }
// V445: Hintergrund mit den Skizzen schon beim Start laden – beim Öffnen eines Chats liegt er dann im Speicher (vorher erst leer, dann das Muster)
var chatBgIm = (() => { try { const im = new Image(); im.src = "chat-bg.webp"; return im; } catch (e) { return null; } })(); // V548: nur laden und behalten – gezeichnet wird das Muster als echte Bilder (chatPat), sofort (sync)
var CHAT_W0 = 40, chatWin = CHAT_W0, chatNoIn = false, chatOldT = 0; // erst nur die letzten 40 zeichnen (öffnet und sendet schneller), ältere kommen beim Hochscrollen dazu
var chatKey = p => CHAT_REAL ? E2E.id() : p + chatRnd() + chatRnd();
var chatRk = () => CHAT_REAL ? E2E.b64u(crypto.getRandomValues(new Uint8Array(32))) : undefined;
var chatNet = (() => {
  let S = null, state = "off", booting = null, saveT = 0, flushT = 0, flushN = 0, flushing = false, tyAt = 0, tyT = 0, waitT = 0, waitN = 0, rxNote = null;
  const pairs = new Map(), socks = new Map(), chain = new Map(), dirty = new Set(), pulls = new Map(), retry = new Map();
  const OKID = /^[A-Za-z0-9_-]{16,32}$/, OKKEY = /^[A-Za-z0-9_-]{43}$/, IMG = /^image\/(jpeg|png|gif|webp|heic|heif|avif)$/, VID = /^video\/(mp4|quicktime|x-m4v)$/, FILE = /^(application\/pdf|text\/plain|image\/(jpeg|png|gif|webp|heic|heif|avif))$/;
  const base = () => (CHAT_TEST ? CHAT_TEST.url : CHAT_URL).replace(/\/+$/, "");
  // Wer ist angemeldet? Kurz nach dem Öffnen der App ist die Anmeldung noch nicht geladen: dann darauf warten (höchstens ein paar Sekunden).
  const who = async () => { if (CHAT_TEST) return { uid: CHAT_TEST.uid, token: CHAT_TEST.token }; const u = user || (typeof fbUser === "function" ? await fbUser().catch(() => null) : null); return u ? { uid: u.uid, token: await u.getIdToken() } : null; };
  const api = (path, o) => fetch(base() + "/v1" + path, o);
  const authed = async (path, method, body) => { const a = await who(); if (!a) throw new Error("auth"); return api(path, { method: method || "GET", headers: { authorization: "Bearer " + a.token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); };
  const saveS = () => store(KEY_CNET, S);
  const run = (uid, fn) => { const p = (chain.get(uid) || Promise.resolve()).then(fn).catch(() => {}); chain.set(uid, p); return p; }; // pro Freund streng nacheinander
  const visible = () => document.visibilityState === "visible";
  const isOpen = uid => chatUid === uid && !!chatOv && !chatOv.hidden;

  // ---- auf dem Gerät sichern (Gespräche liegen in der Datenbank des Browsers, nicht im kleinen Seitenspeicher) ----
  // V540: Ein Gespräch liegt in Abschnitten auf dem Gerät. Ältere Nachrichten in festen Blöcken zu je SEG („ks:…:0“, „ks:…:1“ …), die neuesten
  // (höchstens 2 × SEG) zusammen mit allem Übrigen (Lesestand, Entwurf, Fixiertes …) in „k:…“. Kommt eine Nachricht dazu oder ändert sich nur
  // der Lesestand, wird nur „k:…“ geschrieben – das dauert bei 100 Nachrichten so lang wie bei 100.000. Vorher wurde bei jeder Änderung das
  // ganze Gespräch neu geschrieben (bei langen Chats ein spürbarer Ruckler kurz nach jeder Nachricht).
  // Regeln: touch(uid) ohne zweite Angabe heißt wie bisher „alles neu schreiben“ (sicherer Normalfall für alles, was eine ältere Nachricht
  // ändern kann: Reaktion, Löschen, Bearbeiten, Leeren). touch(uid, 1) heißt „nur das Ende/der Lesestand hat sich geändert“ – das nutzen nur
  // die häufigen Wege (senden, empfangen, Haken, Entwurf). Ändert so ein Weg doch eine ältere Nachricht, meldet er es mit segOld(uid, m).
  // Beim Schreiben wird geprüft, ob der Aufbau noch stimmt (die letzte Block-Nachricht liegt noch an ihrer Stelle), sonst alles neu.
  // Ein Gespräch wird immer in einem Rutsch geschrieben (eine Transaktion: ganz oder gar nicht).
  // Umzug: Der alte Stand „c:…“ (bis V537) wird einmal gelesen und im selben Rutsch, in dem die neue Ablage geschrieben wird, entfernt
  // (ganz oder gar nicht). Er bleibt nicht daneben liegen: sonst stünden geleerte oder gelöschte Nachrichten weiter auf dem Gerät.
  const SEG = 500, segs = new Map(); // uid → { a: so viele Nachrichten liegen in Blöcken, last: die letzte davon, full: alles neu schreiben, n: Blöcke auf dem Gerät }
  const segOf = uid => segs.get(uid) || (segs.set(uid, { a: 0, last: null, full: true, n: 0 }), segs.get(uid));
  const segOld = (uid, m) => { const g = segs.get(uid), c = chatDB && chatDB.c[uid]; if (g && c && m && Math.max(g.a, g.p || 0) && c.m.lastIndexOf(m) < Math.max(g.a, g.p || 0)) g.full = true; }; // m liegt in einem Block (g.p: auch in einem, der gerade geschrieben wird): beim nächsten Sichern alles neu
  function touch(uid, tail) { if (!S) return; if (uid) { dirty.add(uid); if (!tail) segOf(uid).full = true; } clearTimeout(saveT); saveT = setTimeout(persist, 400); }
  // Was für ein Gespräch zu schreiben ist (put/del) und was danach zu merken ist (done). Geschrieben wird in persist – alles zusammen.
  function segPlan(u, c) {
    const pre = S.uid + ":" + u, g = segOf(u), len = c.m.length;
    const full = g.full || (g.a > 0 && (len < g.a || c.m[g.a - 1] !== g.last));
    let a = full ? Math.max(0, Math.floor((len - SEG) / SEG)) * SEG : g.a; while (len - a >= 2 * SEG) a += SEG;
    const put = [], del = [];
    for (let i = full ? 0 : g.a / SEG; i < a / SEG; i++) put.push(["ks:" + pre + ":" + i, c.m.slice(i * SEG, (i + 1) * SEG)]);
    for (let i = a / SEG; i < Math.max(g.n, g.a / SEG); i++) del.push("ks:" + pre + ":" + i); // Blöcke, die es nicht mehr gibt (Chat geleert, Nachrichten herausgenommen)
    put.push(["k:" + pre, Object.assign({}, c, { m: c.m.slice(a), sg: a })]);
    if (g.mig) del.push("c:" + pre); // Umzug: der alte Eintrag geht im selben Rutsch
    const last = a ? c.m[a - 1] : null; g.full = false; g.p = a;
    return { put, del, done: ok => { if (ok) { g.a = a; g.last = last; g.n = a / SEG; g.mig = false; } else g.full = true; } }; // nicht geschrieben (Speicher voll?): beim nächsten Mal alles neu
  }
  // V541: Gespräche und Postausgang gehen zusammen in einem Rutsch aufs Gerät (ganz oder gar nicht) – eine Nachricht steht nie ohne ihren
  // Eintrag im Postausgang da oder umgekehrt.
  function persist() {
    clearTimeout(saveT); saveT = 0; if (!S || !chatDB) return;
    const plans = []; dirty.forEach(u => { if (chatDB.c[u]) plans.push(segPlan(u, chatDB.c[u])); }); dirty.clear();
    chatBlobs.putAll([].concat(...plans.map(p => p.put), [["q:" + S.uid, chatDB.q || []]]), [].concat(...plans.map(p => p.del))).then(ok => plans.forEach(p => p.done(ok)));
  }
  async function segLoad(u) {
    const pre = S.uid + ":" + u, h = await chatBlobs.getRaw("k:" + pre);
    if (h && Array.isArray(h.m)) {
      const a = Math.max(0, Math.floor(+h.sg || 0)), parts = []; let ok = a % SEG === 0;
      for (let i = 0; i < a / SEG; i++) { const p = await chatBlobs.getRaw("ks:" + pre + ":" + i); if (Array.isArray(p) && p.length === SEG) parts.push(p); else ok = false; } // fehlt einer, bleiben die übrigen trotzdem
      const c = Object.assign({}, h); delete c.sg; c.m = [].concat(...parts, h.m);
      // ok: alles da. Sonst fehlt ein Block (sollte nie vorkommen): mit dem weiter, was da ist, und gleich sauber neu ablegen (move)
      return { c, g: ok ? { a, last: a ? c.m[a - 1] : null, full: false, n: a / SEG } : { a: 0, last: null, full: true, n: Math.ceil(a / SEG) }, move: !ok };
    }
    const c = await chatBlobs.getRaw("c:" + pre); // Stand bis V537: einmal umziehen (gleich neu ablegen, dabei geht der alte Eintrag)
    return c && Array.isArray(c.m) ? { c, g: { a: 0, last: null, full: true, n: 0, mig: true }, move: true } : null;
  }
  async function convs() {
    let moved = false;
    for (const f of chatFriends()) if (!chatDB.c[f.uid]) { const r = await segLoad(f.uid); if (r && !chatDB.c[f.uid]) { chatDB.c[f.uid] = r.c; segs.set(f.uid, r.g); if (r.move) { dirty.add(f.uid); moved = true; } } }
    if (moved && !saveT) saveT = setTimeout(persist, 1500); // Umzug: kurz nach dem Start einmal in der neuen Form ablegen
  }

  // ---- Start: Gespräche laden, eigenen Schlüssel prüfen ----
  function boot() {
    if (!CHAT_REAL) return Promise.resolve();
    if (state === "on") return rooms();
    if (booting) return booting.then(() => { if (state === "on") return rooms(); }); // läuft schon: danach neue Freunde nachziehen
    return booting = start().catch(() => {}).finally(() => { booting = null; });
  }
  // Gespräche und Postausgang dieses Kontos vom Gerät laden
  async function local(uid) {
    if (!chatDB || chatDB.uid !== uid) { chatDB = { v: 2, uid, c: {}, q: [] }; segs.clear(); dirty.clear(); const q = await chatBlobs.getRaw("q:" + uid); if (Array.isArray(q)) chatDB.q = q; }
    await convs(); chatBadges();
  }
  async function start() {
    // 1) Sofort bereit: Liegt der eigene Schlüssel schon auf diesem Gerät, geht der Chat ohne Warten auf – noch bevor Anmeldung und Dienst geantwortet haben.
    //    Lesen, schreiben und empfangen brauchen die Anmeldung nicht. Die Prüfung beim Dienst läuft danach weiter (Schritt 2).
    const uid0 = CHAT_TEST ? CHAT_TEST.uid : user ? user.uid : (typeof acct === "object" && acct && acct.uid) || "";
    let quick = false;
    if (uid0 && state !== "on") {
      const s0 = load(KEY_CNET, null);
      if (s0 && s0.uid === uid0 && s0.id && s0.ok) { S = s0; await local(uid0); state = "on"; quick = true; rooms().then(flush).catch(() => {}); }
    }
    // 2) Anmeldung abwarten, Schlüssel beim Dienst prüfen
    const a = await who(); if (!a) { if (!quick) state = "off"; return; }
    if (!quick) state = "boot"; clearTimeout(waitT);
    if (!quick || !S || S.uid !== a.uid) { // kein Schnellstart, oder inzwischen ist ein anderes Konto angemeldet
      if (quick) { quick = false; state = "boot"; pairs.clear(); socks.forEach((ws, uid) => { socks.delete(uid); try { ws.close(); } catch (e) {} }); }
      S = load(KEY_CNET, null); if (!S || S.uid !== a.uid) S = { uid: a.uid, id: null, ok: 0, bk: 0, peers: {} };
    }
    await local(a.uid);
    try { await keys(a); } catch (e) { state = S.id && S.ok ? "on" : "wait"; } // ohne Netz: mit dem bekannten Schlüssel weiterarbeiten
    if (quick && state !== "on") { // der Schlüssel beim Dienst ist ein anderer (auf einem anderen Gerät neu eingerichtet): Räume schließen, die Seite fragt nach der PIN
      pairs.clear(); socks.forEach((ws, uid) => { socks.delete(uid); try { ws.close(); } catch (e) {} });
      if (typeof chatLost === "function") chatLost();
    }
    if (state === "wait") { waitN = Math.min(waitN + 1, 5); waitT = setTimeout(() => { if (state === "wait") boot(); }, [8e3, 8e3, 2e4, 6e4, 12e4, 3e5][waitN]); return; } // Dienst nicht erreichbar: in größer werdenden Abständen wieder versuchen
    waitN = 0;
    if (state === "on") { await rooms(); flush(); }
  }
  async function putKey(id) { const r = await authed("/key", "PUT", { pub: id.pub }); if (r.status !== 200) throw new Error("key"); }
  async function keys(a) {
    const r = await api("/key/" + encodeURIComponent(a.uid)); if (r.status !== 200 && r.status !== 404) throw new Error("net");
    const srv = r.status === 200 ? (await r.json()).pub : "";
    if (S.id && srv === S.id.pub) { S.ok = 1; saveS(); state = "on"; return; }
    if (S.id && !srv) { await putKey(S.id); S.ok = 1; saveS(); state = "on"; return; }
    const b = await authed("/bk"); if (b.status !== 200) throw new Error("net");
    if ((await b.json()).exists) { S.id = null; S.ok = 0; S.bk = 0; saveS(); state = "pin"; return; }   // Sicherung da: hier nur noch die PIN eingeben
    if (!srv) { const id = await E2E.newIdentity(); await putKey(id); S.id = { priv: id.priv, pub: id.pub }; S.ok = 1; S.bk = 0; saveS(); state = "on"; return; } // allererstes Gerät: Schlüssel still anlegen, damit Freunde schon schreiben können
    state = "setup"; // ein anderes Gerät hat einen Schlüssel, aber keine PIN-Sicherung: hier beim ersten Chat neu einrichten
  }

  // ---- Freunde: Schlüssel holen, Raum ausrechnen ----
  async function peerKey(uid, force) {
    const p = S.peers[uid], now = Date.now();
    if (p && p.pub && !force && now - p.t < 5 * 60e3) return p.pub;                // alle 5 Minuten nachsehen, ob der Freund neu angefangen hat (neuer Schlüssel)
    if (p && !p.pub && !force && now - p.t < 60e3) return "";            // Freund hat noch keinen Schlüssel: höchstens einmal pro Minute nachsehen
    try {
      const r = await api("/key/" + encodeURIComponent(uid));
      if (r.status === 200) { const pub = (await r.json()).pub; if (await E2E.okPub(pub)) { const was = p && p.pub; S.peers[uid] = { pub, t: now }; saveS(); if (was && was !== pub) changed(uid); return pub; } }
      else if (r.status === 404 && !(p && p.pub)) { S.peers[uid] = { pub: "", t: now }; saveS(); }
    } catch (e) {}
    return p ? p.pub : "";
  }
  function changed(uid) { // der Freund hat einen neuen Schlüssel: neuer Raum, eine graue Zeile im Chat
    const c = chatConv(uid); c.m.push({ k: E2E.id(), from: "sys", t: "sys", x: "key", at: chatNow() }); c.sq = 0; delete c.mk;
    pairs.delete(uid); const ws = socks.get(uid); if (ws) { socks.delete(uid); try { ws.close(); } catch (e) {} }
    touch(uid); if (isOpen(uid)) chatRender(); setTimeout(rooms, 0);
  }
  async function pairOf(uid, force) {
    if (!S || !S.id) return null;
    const pub = await peerKey(uid, force); if (!pub) return null;
    const have = pairs.get(uid); if (have && have.peer === pub) return have;
    try { const p = await E2E.pair(S.id, pub); pairs.set(uid, p); return p; } catch (e) { return null; }
  }
  // Freund ohne bekannten Schlüssel: gleich noch einmal nachsehen (höchstens alle 5 Sekunden), dann Raum öffnen und Wartendes senden
  const asked = new Map();
  function ensure(uid) {
    if (state !== "on" || pairs.get(uid) || Date.now() - (asked.get(uid) || 0) < 5000) return; asked.set(uid, Date.now());
    pairOf(uid, true).then(p => { if (p) { sock(uid); run(uid, () => pullNew(uid)); flushSoon(0); } });
  }
  setInterval(() => { if (state === "on" && visible()) chatFriends().forEach(f => ensure(f.uid)); }, 60000);
  async function rooms() {
    if (state !== "on" || !chatDB) return;
    await convs();
    for (const f of chatFriends()) { const p = await pairOf(f.uid); if (!p) continue; sock(f.uid); run(f.uid, () => pullNew(f.uid)); }
    chatBadges(); pushRooms();
  }

  // ---- Empfangen ----
  async function pullNew(uid) {
    const p = await pairOf(uid); if (!p) return;
    const c = chatConv(uid), fresh = !c.sq && !c.m.length; let n = 0, neu = 0;
    for (;;) {
      let j; try { const r = await api("/r/" + p.room + "/m?after=" + (c.sq || 0) + "&limit=500"); if (r.status !== 200) break; j = await r.json(); } catch (e) { break; }
      for (const it of j.items) { neu += await take(uid, p, E2E.ub64(it.d), it.s); n++; }
      if (!j.more || !j.items.length) break;
    }
    if (n) done(uid, neu, fresh, false);
    rxNote = null; // nachgeholte Reaktionen (App war zu) zeigen keine Leiste
  }
  async function take(uid, p, packet, seq) { // ein Paket öffnen und anwenden; 1 = neue Nachricht des Freundes
    const c = chatConv(uid); if (seq && seq <= (c.sq || 0)) return 0;
    let ev = null; try { ev = await E2E.open(p, packet); } catch (e) {}
    const r = ev ? apply(uid, p, ev, seq) : 0;
    if (seq) c.sq = seq;
    return r;
  }
  function apply(uid, p, ev, seq) {
    const c = chatConv(uid), mine = !!ev.mine, from = mine ? "me" : uid, now = chatNow(), find = k => typeof k === "string" ? c.m.find(x => x.k === k) : null;
    if (ev.t === "m") {
      if (!OKID.test(ev.i || "")) return 0;
      const was = find(ev.i);
      if (was) { if (seq && was.from === from && (was.sq !== seq || was.q)) { was.sq = seq; delete was.q; segOld(uid, was); } return 0; } // eigenes Echo oder doppelt
      const ts = +ev.ts || now, kind = ["txt", "tip", "img", "file"].includes(ev.k) ? ev.k : "txt";
      const m = { k: ev.i, from, t: kind, x: String(ev.x == null ? "" : ev.x).slice(0, 4000), at: Math.min(ts, now) }; if (ts > now) m.ts = ts; if (seq) m.sq = seq;
      if (!mine && m.at <= (c.rMe || 0)) m.rt = now; // V537: älter als mein letzter Blick in den Chat, aber erst jetzt angekommen (ohne Netz geschrieben) → zählt trotzdem als neu (siehe chatNewAt in der App)
      if (ev.re && OKID.test(ev.re.k || "")) { m.re = { k: ev.re.k, from: ev.re.f === p.me ? "me" : uid, x: String(ev.re.x || "").slice(0, 140) }; if (OKID.test(ev.re.ik || "")) m.re.im = { k: ev.re.ik }; }
      if (kind === "tip") { if (typeof ev.id === "string" && items.some(i => i.id === ev.id)) m.id = ev.id; else { m.t = "txt"; if (!m.x) m.x = "Anime-Tipp (in dieser Version der App noch nicht bekannt)"; } }
      if (kind === "img") {
        m.im = (Array.isArray(ev.im) ? ev.im.slice(0, 10) : []).filter(x => x && OKID.test(x.b || "") && OKKEY.test(x.kk || "")).map(x => {
          const v = x.v === 1, o = { k: x.b, rk: x.kk, w: Math.max(1, +x.w || 4), h: Math.max(1, +x.h || 3), s: +x.s || 0, ty: v ? (VID.test(x.ty || "") ? x.ty : "video/mp4") : IMG.test(x.ty || "") ? x.ty : "image/jpeg" };
          if (v) { o.v = 1; o.d = Math.max(0, Math.min(36000, Math.round(+x.d || 0))); } // Video: Länge in Sekunden
          if (OKID.test(x.p || "") && OKKEY.test(x.pk || "")) { o.p = x.p; o.rp = x.pk; }
          if (typeof x.n === "string") o.n = x.n.slice(0, 80); return o; });
        if (!m.im.length) { m.t = "txt"; delete m.im; }
      }
      if (kind === "file") { const x = ev.fl; if (x && OKID.test(x.b || "") && OKKEY.test(x.kk || "")) m.f = { k: x.b, rk: x.kk, n: String(x.n || "Datei").slice(0, 80), s: +x.s || 0, ty: String(x.ty || "").slice(0, 80) }; else m.t = "txt"; }
      if (m.t === "txt" && !m.x) return 0;
      c.m.push(m); if (!mine && chatTyping === uid) chatTyping = "";
      return mine ? 0 : 1;
    }
    if (ev.t === "rx") { const m = find(ev.r); if (m && !m.del) { segOld(uid, m); m.rx = m.rx || {}; const had = m.rx[from]; if (CHAT_EMO.includes(ev.e)) m.rx[from] = ev.e; else delete m.rx[from];
      if (!mine && seq && m.from === "me" && m.rx[from] && m.rx[from] !== had) rxNote = { uid, x: chatRxText(m.rx[from], chatBody(m, true)) }; } // der Freund hat auf eine eigene Nachricht reagiert: oben anzeigen (siehe done)
      return 0; }
    if (ev.t === "d") { // V563: „für alle löschen“ nur bis 24 Stunden nach dem Senden (wie bei Signal; ältere Versionen schicken keine Zeit mit). Zitate in Antworten darauf werden mit geleert.
      const m = find(ev.r), ts = +ev.ts || 0;
      if (m && m.from === from && !m.del && (!ts || ts - (m.ts || m.at) <= 864e5 + 6e5)) { segOld(uid, m); chatDrop(m); ["im", "f", "re", "rx", "id", "ed", "eAt", "es"].forEach(k => delete m[k]); m.t = "txt"; m.x = ""; m.del = 1;
        chatReGone(chatConv(uid), ev.r); if (chatUid === uid && chatDraft.re === ev.r) { chatDraft.re = ""; chatDraftRender(); } }
      return 0; }
    if (ev.t === "ed") { // bearbeitet: nur die eigene Textnachricht des Absenders, bis 24 Stunden nach dem Senden, höchstens zehnmal. Eine ältere Fassung überschreibt nie eine neuere (auch das eigene Echo nicht).
      const m = find(ev.r), x = typeof ev.x === "string" ? ev.x.slice(0, 4000) : "", ts = Math.min(+ev.ts || now, now + 6e5);
      if (m && m.from === from && !m.del && m.t === "txt" && x.trim() && ts > (m.eAt || 0) && ts - (m.ts || m.at) <= 864e5 + 6e5 && (m.ed || 0) < 10) { segOld(uid, m); m.x = x; m.ed = Math.min(10, Math.max((m.ed || 0) + 1, Math.floor(+ev.n) || 0)); m.eAt = ts; }
      return 0; }
    if (ev.t === "fx") { if (typeof ev.r === "string") chatFxApply(c, from, { r: ev.r, on: ev.on, u: ev.u, ts: Math.min(+ev.ts || now, now + 6e5) }); return 0; } // fixiert oder gelöst: je Nachricht zählt die neueste Angabe
    if (ev.t === "pn") { // aus V430 (nur eine fixierte Nachricht): als Fixieren der einen und Lösen der übrigen lesen
      const ts = Math.min(+ev.ts || now, now + 6e5); chatFxMig(c);
      Object.keys(c.fx || {}).forEach(k => { if (k !== ev.r && c.fx[k].on) chatFxApply(c, from, { r: k, on: 0, ts }); });
      if (typeof ev.r === "string" && ev.r) chatFxApply(c, from, { r: ev.r, on: 1, u: 0, ts });
      return 0; }
    if (ev.t === "rd") { const at = Math.min(+ev.at || 0, now + 6e5); if (mine) { c.rMe = Math.max(c.rMe || 0, Math.min(at, now)); c.m.forEach(x => { if (x.rt && (x.ts || x.at) <= at) { segOld(uid, x); delete x.rt; } }); } else { c.rThem = Math.max(c.rThem || 0, at); c.dThem = Math.max(c.dThem || 0, at); } return 0; } // V537 (rt): auf meinem anderen Gerät gelesen → auch spät Angekommenes gilt hier als gelesen
    if (ev.t === "dl") { if (!mine) c.dThem = Math.max(c.dThem || 0, Math.min(+ev.at || 0, now + 6e5)); return 0; }
    if (ev.t === "cl") { if (mine && ev.i !== c.clI) { c.m.forEach(chatDrop); c.m = []; delete c.nt; delete c.fx; segOf(uid).full = true; } return 0; }   // auf einem anderen eigenen Gerät geleert
    if (ev.t === "dm") { // „Für mich löschen“: gilt nur auf den eigenen Geräten (auch nach dem Wiederherstellen mit der PIN), beim Freund bleibt alles stehen
      if (mine && Array.isArray(ev.r)) { const ks = new Set(ev.r.filter(x => typeof x === "string").slice(0, 100)), gone = c.m.filter(m => ks.has(m.k)); if (gone.length) { gone.forEach(chatDrop); c.m = c.m.filter(m => !ks.has(m.k)); segOf(uid).full = true; } }
      return 0; }
    if (ev.t === "ty") { if (!mine && !seq) { chatTyping = uid; clearTimeout(tyT); tyT = setTimeout(() => { if (chatTyping === uid) { chatTyping = ""; if (isOpen(uid)) chatRender(); } }, 5000); } return 0; }
    return 0;
  }
  // nach neuen Paketen: Haken setzen, zeichnen, sichern
  function done(uid, neu, fresh, live) {
    const c = chatConv(uid), f = chatFriends().find(x => x.uid === uid), open = isOpen(uid);
    if (rxNote) { const r = rxNote; rxNote = null; if (live && f && r.uid === uid && !(open && visible()) && !chatMuted(uid)) chatAlert(f, r.x, 1); } // Reaktion: Leiste oben (V558: mit leisem Ton, auch in der Chat-Liste), wenn der Chat gerade nicht offen ist
    if (fresh) c.rMe = chatNow();                                         // neues Gerät: der alte Verlauf gilt als gelesen
    if (neu) {
      mark(uid, "dl");
      if (open && visible()) { c.rMe = chatNow(); mark(uid, "rd"); if (live && !chatMuted(uid)) { const m = chatLast(uid); if (m && m.from === uid) chatSnd("in"); } } // leiser Ton, wenn im offenen Chat etwas ankommt
      else if (live && f && !chatMuted(uid)) { const m = chatLast(uid); if (m && m.from === uid) chatAlert(f, chatBody(m)); } // V558: Chat-Liste nur leiser Ton, sonst Leiste und Ton (chatAlert); stumm: keine Leiste, kein Ton
    }
    touch(uid, 1); // V540: nur das Ende – hat ein Paket eine ältere Nachricht geändert, hat apply das mit segOld gemeldet
    if (open) { const near = chatNear(); chatRender(); if (neu && !near) { const dn = $("#chatDn"); if (dn) { dn.hidden = false; const i = dn.querySelector("i"); if (i) i.hidden = false; } } }
    chatListUpd();
  }
  // „angekommen“ (dl) immer, „gelesen“ (rd) nur mit eingeschalteten Lesebestätigungen. Der vorige Haken wird beim Dienst wieder entfernt.
  function mark(uid, kind) {
    if (kind === "rd" && !chatPf.rr) return;
    const c = chatConv(uid); let at = 0; for (const m of c.m) if (m.from === uid) at = Math.max(at, m.ts || m.at);
    c.mk = c.mk || {}; const mk = c.mk[kind] || (c.mk[kind] = {});
    if (!at || at <= (mk.at || 0)) return;
    mk.at = at;
    const old = chatDB.q.find(x => x.u === uid && x.mk === kind); if (old) old.e.at = at; else chatDB.q.push({ u: uid, e: { i: E2E.id(), t: kind, at }, mk: kind });
    flushSoon();
  }
  function read(uid) { if (state !== "on") return; ensure(uid); mark(uid, "dl"); mark(uid, "rd"); }

  // ---- Live-Verbindung je Freund ----
  function sock(uid) {
    if (state !== "on" || socks.has(uid) || !visible()) return; const p = pairs.get(uid); if (!p) return;
    let ws; try { ws = new WebSocket(base().replace(/^http/, "ws") + "/v1/r/" + p.room + "/ws?side=" + p.me); } catch (e) { return; } // „side“: damit der Dienst weiß, dass diese Seite gerade offen ist (dann keine Mitteilung)
    ws.binaryType = "arraybuffer"; socks.set(uid, ws);
    ws.onopen = () => { retry.delete(uid); run(uid, () => pullNew(uid)); };  // nachholen, was zwischen Abholen und Verbinden kam
    ws.onmessage = e => {
      if (typeof e.data === "string") return; const a = new Uint8Array(e.data); if (a[0] !== 0 || a.length < 10) return;
      const seq = new DataView(a.buffer, a.byteOffset).getFloat64(1), pk = a.slice(9);
      run(uid, async () => { const pp = pairs.get(uid); if (!pp || pp.room !== p.room) return; const n = await take(uid, pp, pk, seq); if (seq) done(uid, n, false, true); else if (isOpen(uid)) chatRender(); });
    };
    ws.onclose = () => { if (socks.get(uid) !== ws) return; socks.delete(uid); const n = Math.min((retry.get(uid) || 0) + 1, 6); retry.set(uid, n); setTimeout(() => sock(uid), [1e3, 2e3, 5e3, 1e4, 2e4, 4e4, 6e4][n]); };
    ws.onerror = () => { try { ws.close(); } catch (e) {} };
  }
  setInterval(() => socks.forEach(ws => { if (ws.readyState === 1) { try { ws.send("ping"); } catch (e) {} } }), 25000);
  function typing(uid) { // „schreibt …“: höchstens alle 3 Sekunden, wird nicht gespeichert
    const now = Date.now(), ws = socks.get(uid), p = pairs.get(uid); if (now - tyAt < 3000 || !ws || ws.readyState !== 1 || !p) return; tyAt = now;
    E2E.seal(p, { i: E2E.id(), t: "ty" }).then(pk => { const f = new Uint8Array(5 + pk.length); f[0] = 1; f.set(pk, 5); try { ws.send(f); } catch (e) {} }).catch(() => {});
  }

  // ---- Senden: alles geht erst in den Postausgang und von dort der Reihe nach hinaus (auch ohne Netz geschrieben) ----
  // V541: Eine abgeschickte Nachricht wird sofort gesichert (nicht erst 0,4 s später). Vorher ging sie ganz verloren, wenn die App in diesem
  // Augenblick geschlossen oder neu geladen wurde und sie den Dienst noch nicht erreicht hatte. Seit V540 kostet das Sichern fast nichts mehr.
  function send(uid, k) { chatDB.q.push({ u: uid, m: k }); tyAt = 0; touch(uid, 1); persist(); ensure(uid); flushSoon(0); }
  function ev(uid, e, rm, pn) { const c = chatConv(uid); e.i = E2E.id(); if (e.t === "cl") c.clI = e.i; const it = { u: uid, e }; if (rm) it.rm = rm; if (pn) it.pn = 1; chatDB.q.push(it); touch(uid); ensure(uid); flushSoon(0); } // pn: löst beim Freund eine Mitteilung aus (Reaktion auf seine Nachricht)
  const flushSoon = ms => { clearTimeout(flushT); flushT = setTimeout(flush, ms == null ? 600 : ms); };
  const evOf = (m, p) => {
    const e = { i: m.k, t: "m", k: m.t, ts: m.at, x: m.x };
    if (m.re) { e.re = { k: m.re.k, f: m.re.from === "me" ? p.me : 1 - p.me, x: m.re.x }; if (m.re.im && m.re.im.k) e.re.ik = m.re.im.k; }
    if (m.id != null) e.id = m.id;
    if (m.im) e.im = m.im.map(x => ({ b: x.k, kk: x.rk, w: x.w, h: x.h, s: x.s, n: x.n, ty: x.ty, p: x.p, pk: x.rp, v: x.v ? 1 : undefined, d: x.v ? x.d : undefined }));
    if (m.f) e.fl = { b: m.f.k, kk: m.f.rk, n: m.f.n, s: m.f.s, ty: m.f.ty };
    return e;
  };
  // Fortschritt (0…1) großer Fotos, Videos und Dateien: beim Senden je Nachricht, beim Laden je Foto/Video. Die Seite zeigt ihn als Ring.
  const progM = new Map(), PROG_MIN = 2e6;
  const prog = (k, f) => { if (f == null) progM.delete(k); else progM.set(k, Math.max(0, Math.min(1, f))); if (typeof chatProgUpd === "function") { try { chatProgUpd(k, f == null ? null : progM.get(k)); } catch (e) {} } };
  const progress = k => progM.has(k) ? progM.get(k) : null;
  // Hochladen mit Fortschritt (fetch kann den Upload-Fortschritt nicht melden)
  // V523: Hochladen geht nur mit einem Pass vom Dienst (nur für angemeldete Konten mit Freunden; im Pass steht kein Konto). Er gilt 12 Stunden und bleibt nur im Speicher.
  // V614: Der Dienst gibt den Pass nur noch dem Kreis des Betreibers (er selbst und seine Freunde). Sagt er ausdrücklich Nein (403 „friend“),
  // merkt sich passNo das – dann wird das Foto nicht endlos neu versucht (das hielte auch alle Textnachrichten dahinter auf), sondern klar abgelehnt.
  const PASS_NO_TEXT = "Fotos, Videos und Dateien gehen nur für Freunde von Nico.";
  let passV = null, passNo = false;
  const passGet = async fresh => {
    if (!fresh && passV && passV.exp - 600 > Date.now() / 1000) return passV.p;
    passV = null; passNo = false;
    try {
      const r = await authed("/pass", "POST");
      if (r.status === 403) { let j = null; try { j = await r.json(); } catch (e) {} if (j && j.err === "friend") passNo = true; return ""; }
      if (r.status !== 200) return "";
      const j = await r.json(), exp = +String(j.pass || "").split(".")[0] || 0; if (exp) passV = { p: j.pass, exp };
    } catch (e) {}
    return passV ? passV.p : "";
  };
  const putProg = (path, data, onp, pass) => new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open("PUT", base() + "/v1" + path); if (pass) x.setRequestHeader("x-pass", pass);
    x.upload.onprogress = e => { if (e.lengthComputable && e.total) onp(e.loaded / e.total); };
    x.onload = () => res({ status: x.status }); x.onerror = x.onabort = x.ontimeout = () => rej(new Error("net"));
    x.send(data);
  });
  async function uploads(p, m) { // Fotos und Dateien zuerst verschlüsselt hochladen
    const L = []; (m.im || []).forEach(x => { if (x.rk && !x.up) L.push([x, "k", "rk", "up"]); if (x.p && x.rp && !x.upp) L.push([x, "p", "rp", "upp"]); }); if (m.f && m.f.rk && !m.f.up) L.push([m.f, "k", "rk", "up"]);
    if (!L.length) return ""; // V614: nur Text – dafür braucht es keinen Pass (sonst fragte jede Textnachricht eines Kontos ohne Pass beim Dienst nach)
    const B = []; for (const [o, kf] of L) { const blob = await chatBlobs.get(o[kf]); if (!blob) return "bad"; B.push(blob); }
    const tot = B.reduce((a, b) => a + b.size, 0), big = tot > PROG_MIN && typeof XMLHttpRequest === "function"; let done = 0;
    let pass = await passGet();
    if (!pass && passNo) return "lock"; // V614: Konto gehört nicht zum Kreis – gar nicht erst hochladen
    if (big) prog(m.k, 0);
    try {
      for (let i = 0; i < L.length; i++) {
        const [o, kf, rf, flag] = L[i], blob = B[i], path = "/r/" + p.room + "/b/" + o[kf];
        let data; try { data = (await E2E.sealBlob(await blob.arrayBuffer(), o[rf])).data; } catch (e) { return "bad"; }
        try {
          const put = () => big ? putProg(path, data, f => prog(m.k, (done + f * blob.size) / tot), pass) : api(path, { method: "PUT", body: data, headers: pass ? { "x-pass": pass } : {} });
          let r = await put();
          if (r.status === 401) { pass = await passGet(true); if (pass) r = await put(); else if (passNo) return "lock"; } // Pass abgelaufen oder Dienst neu: einmal neu holen · V614: kein Pass, weil das Konto nicht zum Kreis gehört
          if (r.status === 200 || r.status === 409) o[flag] = 1; else if (r.status === 413 || r.status === 507 || r.status === 400) return "bad"; else return "net";
        } catch (e) { return "net"; }
        done += blob.size; if (big) prog(m.k, done / tot);
      }
      return "";
    } finally { if (big) prog(m.k, null); }
  }
  async function flush() {
    if (flushing || state !== "on" || !chatDB) return; flushing = true; let fail = false;
    try {
      const skip = new Set();
      for (;;) {
        const it = chatDB.q.find(x => !skip.has(x.u)); if (!it) break;
        const p = await pairOf(it.u); if (!p) { skip.add(it.u); continue; }      // Freund hat den Chat noch nicht eingerichtet: wartet
        const c = chatConv(it.u), drop = () => { const i = chatDB.q.indexOf(it); if (i >= 0) chatDB.q.splice(i, 1); };
        const bad = m => { drop(); if (m) { delete m.q; m.fail = 1; toast("Eine Nachricht konnte nicht gesendet werden."); } touch(it.u); if (isOpen(it.u)) chatMarks(); };
        if (it.del) { // beim Dienst entfernen (gelöschte Nachricht samt Fotos): bleibt im Postausgang, bis es wirklich geklappt hat
          try {
            const gone = async path => { const r = await api(path, { method: "DELETE" }); if (r.status === 429 || r.status >= 500) throw new Error("net"); };
            if (it.rm.s) await gone("/r/" + p.room + "/m?s=" + it.rm.s);
            for (const s2 of it.rm.e || []) await gone("/r/" + p.room + "/m?s=" + s2); // auch die bearbeiteten Fassungen
            for (const b of it.rm.b || []) await gone("/r/" + p.room + "/b/" + b);
          } catch (x) { fail = true; break; }
          drop(); touch(it.u); continue;
        }
        let e = it.e, m = null;
        if (it.m) {
          m = c.m.find(x => x.k === it.m); if (!m || m.del || !m.q) { drop(); continue; }
          const up = await uploads(p, m); if (up === "net") { fail = true; break; } if (up === "bad") { bad(m); continue; }
          if (up === "lock") { // V614: Medien nur für den Kreis des Betreibers. Die Nachricht verschwindet wieder (sonst stünde sie für immer mit der Uhr da), ein Hinweis sagt warum – Text dahinter geht sofort weiter
            drop(); const i = c.m.indexOf(m); if (i >= 0) { chatDrop(m); c.m.splice(i, 1); segOf(it.u).full = true; }
            toast(PASS_NO_TEXT, null, 7000); touch(it.u); if (isOpen(it.u)) chatRender(); continue;
          }
          e = evOf(m, p);
        }
        let pk; try { pk = await E2E.seal(p, e); } catch (x) { bad(m); continue; }
        let seq = 0;
        try {
          const r = await api("/r/" + p.room + "/m", m || it.pn ? { method: "POST", body: pk, headers: { "x-push": "1", "x-side": String(p.me) } } : { method: "POST", body: pk }); // nur echte Nachrichten (und Reaktionen auf Nachrichten des Freundes) lösen eine Mitteilung aus
          if (r.status === 200) seq = (await r.json()).seq; else if (r.status === 429 || r.status >= 500) { fail = true; break; } else { bad(m); continue; }
        } catch (x) { fail = true; break; }
        drop();
        if (m) { delete m.q; m.sq = seq; segOld(it.u, m); }
        if (it.mk && c.mk && c.mk[it.mk]) { const mk = c.mk[it.mk]; if (mk.s) api("/r/" + p.room + "/m?s=" + mk.s, { method: "DELETE" }).catch(() => {}); mk.s = seq; }
        if (!m && e && e.t === "ed") { // beim Dienst bleibt nur die neueste Fassung liegen: ältere werden entfernt
          const tm = c.m.find(x => x.k === e.r);
          if (tm && tm.from === "me") { const old = tm.es || []; tm.es = [seq]; segOld(it.u, tm); old.forEach(s2 => api("/r/" + p.room + "/m?s=" + s2, { method: "DELETE" }).catch(() => {})); }
        }
        if (it.rm) chatDB.q.push({ u: it.u, del: 1, rm: it.rm });
        touch(it.u, 1); if (m) { if (isOpen(it.u)) chatMarks(); chatBadges(); }
      }
      if (skip.size) { skip.forEach(ensure); if (!fail) flushSoon(20000); }  // wartet auf einen Freund ohne Schlüssel: später wieder versuchen
    } finally { flushing = false; }
    if (fail) { flushN = Math.min(flushN + 1, 6); flushSoon([2e3, 2e3, 5e3, 1e4, 2e4, 4e4, 6e4][flushN]); } else flushN = 0;
  }

  // ---- Fotos und Dateien des Freundes: holen, öffnen, auf dem Gerät ablegen ----
  function pull(k) {
    if (!S || !chatDB || state !== "on" || !OKID.test(k || "")) return Promise.resolve(null);
    if (pulls.has(k)) return pulls.get(k);
    let ref = null;
    for (const uid in chatDB.c) { for (const m of chatDB.c[uid].m) { if (m.q) continue; for (const x of m.im || []) { if (x.k === k && x.rk) ref = { uid, key: x.rk, ty: x.ty }; else if (x.p === k && x.rp) ref = { uid, key: x.rp, ty: "image/jpeg" }; } if (m.f && m.f.k === k && m.f.rk) ref = { uid, key: m.f.rk, ty: FILE.test(m.f.ty || "") ? m.f.ty : "application/octet-stream" }; if (ref) break; } if (ref) break; }
    if (!ref) return Promise.resolve(null);
    const job = (async () => {
      try {
        const p = await pairOf(ref.uid); if (!p) return null;
        const r = await api("/r/" + p.room + "/b/" + k); if (r.status !== 200) return null;
        const n = +r.headers.get("content-length") || 0; let buf;
        if (n > PROG_MIN && r.body && r.body.getReader) { // großes Foto/Video: Stück für Stück, mit Fortschritt
          const rd = r.body.getReader(), u = new Uint8Array(n); let o = 0; prog(k, 0);
          try { for (;;) { const { done, value } = await rd.read(); if (done) break; if (o + value.length > n) throw new Error("len"); u.set(value, o); o += value.length; prog(k, o / n); } } finally { prog(k, null); }
          if (o !== n) return null; buf = u.buffer;
        } else buf = await r.arrayBuffer();
        const blob = new Blob([await E2E.openBlob(ref.key, buf)], { type: ref.ty || "application/octet-stream" });
        await chatBlobs.put(k, blob); return blob;
      } catch (e) { return null; } finally { pulls.delete(k); }
    })();
    pulls.set(k, job); return job;
  }

  // ---- PIN: Sicherung anlegen, auf neuem Gerät wiederherstellen, ändern ----
  async function pinSetup(pin) {
    try {
      if (!S) return { err: "net" };
      if (state !== "on" || !S.id) { const id = await E2E.newIdentity(); await putKey(id); S.id = { priv: id.priv, pub: id.pub }; S.ok = 1; S.bk = 0; saveS(); pairs.clear(); state = "on"; }
      const r = await authed("/bk", "PUT", await E2E.backupSeal(S.id, pin)); if (r.status !== 200) return { err: "net" };
      S.bk = 1; saveS(); rooms().then(flush); return {};
    } catch (e) { return { err: "net" }; }
  }
  async function pinRestore(pin) {
    try {
      if (!S) return { err: "net" };
      const b = await authed("/bk"); if (b.status !== 200) return { err: "net" };
      const st = await b.json(); if (!st.exists) return { err: "net" };
      if (st.wait > 0) return { err: "locked", wait: st.wait };
      const k = await E2E.pinKeys(pin, st.salt, st.it), r = await authed("/bk/open", "POST", { auth: k.auth });
      if (r.status === 403) { const j = await r.json(); return { err: "pin", left: j.left, wait: j.wait }; }
      if (r.status === 429) { const j = await r.json(); return { err: "locked", wait: j.wait }; }
      if (r.status !== 200) return { err: "net" };
      const id = await E2E.backupOpen((await r.json()).blob, pin, st.salt, st.it);
      await putKey(id);                                                    // das Verzeichnis passt danach sicher zur Sicherung
      S.id = { priv: id.priv, pub: id.pub }; S.ok = 1; S.bk = 1; saveS(); pairs.clear(); state = "on"; rooms().then(flush); return {};
    } catch (e) { return { err: "net" }; }
  }
  async function pinChange(pin) {
    try { if (!S || !S.id) return { err: "net" }; const r = await authed("/bk", "PUT", await E2E.backupSeal(S.id, pin)); if (r.status !== 200) return { err: "net" }; S.bk = 1; saveS(); return {}; } catch (e) { return { err: "net" }; }
  }

  // ---- Mitteilungen (nur in der App auf dem Home-Bildschirm): dieses Gerät meldet sich in jedem Raum an ----
  let P = load(KEY_CPUSH, null) || { on: 0, id: "", ep: "", rooms: {} };
  const saveP = () => store(KEY_CPUSH, P), pushTest = () => CHAT_TEST && CHAT_TEST.push;
  const pushCan = () => !!pushTest() || ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
  const pushState = () => !pushCan() ? "none" : pushTest() ? (P.on ? "on" : "off") : Notification.permission === "denied" ? "denied" : P.on && Notification.permission === "granted" ? "on" : "off";
  async function pushSub() {
    if (pushTest()) return pushTest();
    const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) { const k = await (await api("/push/key")).json(); sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: E2E.ub64u(k.key) }); }
    return sub.toJSON();
  }
  async function pushOn() { // direkt aus einem Tipp heraus aufrufen: das iPhone fragt dann nach der Erlaubnis
    if (!pushCan()) return "none";
    try {
      if (!pushTest() && (await Notification.requestPermission()) !== "granted") return Notification.permission === "denied" ? "denied" : "off";
      const j = await pushSub(); if (!j || !j.endpoint) return "off";
      if (!P.id) P.id = E2E.id(); P.on = 1; P.rooms = {}; saveP(); await pushRooms(); watchSync(true); return "on";
    } catch (e) { return "off"; }
  }
  async function pushRooms() {
    if (state !== "on" || pushState() !== "on") return;
    let j; try { j = await pushSub(); } catch (e) { return; } if (!j || !j.endpoint || !j.keys) return;
    if (P.ep !== j.endpoint) P.rooms = {};
    for (const f of chatFriends()) {
      const p = pairs.get(f.uid); if (!p) continue;
      chatBlobs.putRaw("p:" + p.room, { uid: f.uid, name: f.name, mk: p.mk, me: p.me }); // damit der Hintergrund-Dienst Name und Text zeigen kann (bleibt auf dem Gerät)
      const mu = chatMuted(f.uid) ? chatConv(f.uid).mu : 0; P.mu = P.mu || {}; // stummgeschaltet: der Dienst schickt diesem Gerät bis dahin keine Mitteilung für diesen Chat
      if (P.rooms[p.room] && Date.now() - P.rooms[p.room] < 3 * 864e5 && (P.mu[p.room] || 0) === mu) continue;
      try { const r = await api("/r/" + p.room + "/p/" + P.id, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, side: p.me, mu }) }); if (r.status === 200) { P.rooms[p.room] = Date.now(); P.mu[p.room] = mu; } } catch (e) {}
    }
    // Räume, die es nicht mehr gibt (neuer Schlüssel, Freund entfernt): dort abmelden und die Angaben vom Gerät nehmen
    const now = new Set(); pairs.forEach(p => now.add(p.room));
    Object.keys(P.rooms).forEach(r => { if (!now.has(r)) { delete P.rooms[r]; api("/r/" + r + "/p/" + P.id, { method: "DELETE" }).catch(() => {}); chatBlobs.del("p:" + r); } });
    P.ep = j.endpoint; saveP();
  }
  // V584: Glocken beim Dienst anmelden – dieses Gerät und die Titel mit Glocke (fehlte seit V581, deshalb kam beim Tippen kein Hinweis und keine Mitteilung).
  // Ohne Glocke oder ohne Mitteilungen: abmelden. Sonst neu anmelden, wenn sich etwas geändert hat, und höchstens alle 3 Tage zur Sicherheit.
  async function watchSync(force) {
    try {
      const keys = typeof bells === "object" && bells ? [...bells].slice(0, 500) : [];
      if (pushState() !== "on" || !keys.length) {
        if (P.id && P.wt) { const r = await api("/w/" + P.id, { method: "DELETE" }); if (r.status === 200) { P.wt = 0; P.ws = ""; saveP(); } }
        return;
      }
      const j = await pushSub(); if (!j || !j.endpoint || !j.keys) return;
      if (!P.id) { P.id = E2E.id(); saveP(); }
      const sig = j.endpoint + "|" + keys.slice().sort().join("\n");
      if (!force && P.ws === sig && Date.now() - (P.wt || 0) < 3 * 864e5) return;
      const r = await api("/w/" + P.id, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, keys }) });
      if (r.status === 200) { P.ws = sig; P.wt = Date.now(); saveP(); }
    } catch (e) {}
  }
  async function pushOff() {
    if (P.id && P.wt) api("/w/" + P.id, { method: "DELETE" }).catch(() => {}); P.wt = 0; P.ws = ""; // V584: Glocken beim Dienst mit abmelden
    const rooms = new Set(Object.keys(P.rooms || {})), id = P.id; pairs.forEach(p => rooms.add(p.room)); P.on = 0; P.rooms = {}; P.ep = ""; saveP();
    rooms.forEach(r => { if (id) api("/r/" + r + "/p/" + id, { method: "DELETE" }).catch(() => {}); chatBlobs.del("p:" + r); });
    if (pushTest()) return;
    try { const reg = await navigator.serviceWorker.getRegistration(), sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
  }

  // PIN vergessen: neu anfangen. Der alte Schlüssel gilt hier nicht mehr; beim Festlegen der neuen PIN entsteht ein neuer.
  function fresh() { if (!S) return; S.id = null; S.ok = 0; S.bk = 0; saveS(); pairs.clear(); socks.forEach((ws, uid) => { socks.delete(uid); try { ws.close(); } catch (e) {} }); state = "setup"; }

  // ---- App im Hintergrund / wieder da / abgemeldet ----
  function sleep() { persist(); socks.forEach((ws, uid) => { socks.delete(uid); try { ws.close(); } catch (e) {} }); }
  function wake() {
    if (state !== "on") { waitN = 0; clearTimeout(waitT); if (state === "wait") state = "off"; boot(); return; }
    rooms().then(flush);
    if (chatUid && isOpen(chatUid)) { const c = chatConv(chatUid); c.rMe = chatNow(); read(chatUid); touch(chatUid, 1); chatBadges(); }
  }
  function stop(wipe) {
    clearTimeout(saveT); clearTimeout(flushT); clearTimeout(waitT);
    if (wipe && S) { chatFriends().forEach(f => { chatBlobs.del("c:" + S.uid + ":" + f.uid); chatBlobs.del("k:" + S.uid + ":" + f.uid); chatBlobs.delAll("ks:" + S.uid + ":" + f.uid + ":"); }); segs.clear(); chatBlobs.del("q:" + S.uid); store(KEY_CNET, null); if (P.on) pushOff(); } else persist();
    socks.forEach((ws, uid) => { socks.delete(uid); try { ws.close(); } catch (e) {} });
    pairs.clear(); dirty.clear(); S = null; chatDB = null; state = "off";
  }
  // ---- GIF-Suche: läuft über den eigenen Dienst (der Anbieter sieht nicht, wer sucht) ----
  let gifSt = null; // { on, by, t }: ist die Suche eingerichtet? Ein „nein“ wird nach 10 Minuten neu gefragt
  async function gifOk() {
    if (gifSt && (gifSt.on || Date.now() - gifSt.t < 10 * 60e3)) return gifSt;
    let j = { on: false, by: "" }; try { const r = await api("/gif/ok"); if (r.status === 200) j = await r.json(); } catch (e) {}
    return gifSt = { on: !!j.on, by: String(j.by || ""), t: Date.now() };
  }
  async function gifFind(q, page) { const r = await authed("/gif?q=" + encodeURIComponent(q || "") + "&page=" + (page || 1)); if (r.status !== 200) throw new Error("gif"); const j = await r.json(); return { items: Array.isArray(j.items) ? j.items : [], more: !!j.more }; }
  async function gifFile(u) { const r = await authed("/gif/f?u=" + encodeURIComponent(u)); if (r.status !== 200) { const e = new Error("gif"); e.st = r.status; throw e; } return r.blob(); }
  // Was vor dem Öffnen eines Chats noch nötig ist: "" (nichts), "setup" (PIN festlegen), "restore" (PIN eingeben), "wait" (startet noch)
  const gate = () => state === "pin" ? "restore" : state === "setup" || (state === "on" && S && !S.bk) ? "setup" : state === "on" ? "" : "wait";
  const num = uid => { const p = pairs.get(uid); return p ? p.num : ""; };
  async function peerOk(uid) { if (state !== "on") return false; try { return !!(await pairOf(uid)); } catch (e) { return false; } } // V469: hat der Freund den Chat eingerichtet (dann kann ein Tipp in den Chat)?
  async function check(uid) { if (state !== "on") return false; const before = num(uid); const p = await pairOf(uid, true); return !!p && p.num !== before; } // Schlüssel des Freundes sofort neu holen (statt höchstens alle 5 Minuten)
  const ready = uid => !!pairs.get(uid);
  // Speicher eines Chats beim Dienst: { b: Fotos/Videos/Dateien, db: Nachrichten, max: Grenze für Fotos & Co. } in Bytes – oder null (offline, alter Dienst)
  async function usage(uid) {
    try { const p = pairs.get(uid) || await pairOf(uid); if (!p) return null; const r = await api("/r/" + p.room + "/s"); if (r.status !== 200) return null; const j = await r.json(); return { b: Math.max(0, +j.b || 0), db: Math.max(0, +j.db || 0), max: Math.max(0, +j.max || 0) }; } catch (e) { return null; }
  }

  return { boot, stop, wake, sleep, touch, send, ev, read, typing, pull, gate, num, ready, pinSetup, pinRestore, pinChange, fresh, pushState, pushOn, pushOff, pushRooms, watchSync, gifOk, gifFind, gifFile, check, peerOk, usage, progress, get state() { return state; } };
})();
