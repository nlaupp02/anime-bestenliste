// Hintergrund-Dienst der App: zeigt Mitteilungen für neue Chat-Nachrichten und (V581) für die Glocke bei neuen Staffeln und hält die App selbst (index.html) als Kopie auf dem Gerät bereit.
// Die Nachricht kommt verschlüsselt an und wird erst hier auf dem Gerät geöffnet – mit dem Schlüssel, den die App für jeden Freund abgelegt hat.
importScripts("chat/client/e2e.js");
const db = () => new Promise(res => { try { const r = indexedDB.open("cr-top100-chat", 1); r.onupgradeneeded = () => { try { r.result.createObjectStore("b"); } catch (e) {} }; r.onsuccess = () => res(r.result); r.onerror = r.onblocked = () => res(null); } catch (e) { res(null); } });
const get = async k => { const d = await db(); if (!d) return null; return new Promise(res => { try { const q = d.transaction("b", "readonly").objectStore("b").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); } catch (e) { res(null); } }); };
// data: { r: Raum, d: verschlüsseltes Paket (Base64, fehlt bei großen Nachrichten) } → was in der Mitteilung steht
async function note(data) {
  let title = "Neue Nachricht", body = "", uid = "", rx = false, dl = null;
  try {
    const p = data && typeof data.r === "string" ? await get("p:" + data.r) : null;
    if (p) {
      uid = p.uid || ""; title = p.name || title; body = "Neue Nachricht";
      if (!data.d) dl = { room: data.r, p, at: Date.now() }; // große Nachricht (ohne Inhalt in der Mitteilung): angekommen ist sie trotzdem
      if (data.d) { const ev = await E2E.open({ room: data.r, mk: p.mk, me: p.me }, E2E.ub64(data.d));
        if (ev && ev.t === "m" && !ev.mine) dl = { room: data.r, p, at: Math.min(+ev.ts || Date.now(), Date.now() + 6e5) }; // V546: Zeitstempel der Nachricht – bis dahin gilt „zugestellt“
        if (ev && ev.t === "rx" && !ev.mine && typeof ev.e === "string" && ev.e && ev.e.length <= 16) { rx = true; const q = String(ev.q || "").replace(/\s+/g, " ").slice(0, 60); body = "Hat mit " + ev.e + " reagiert" + (q ? ": „" + q + "“" : ""); } // Reaktion auf eine eigene Nachricht
        else if (ev && ev.t === "m" && !ev.mine) body = ev.k === "img" ? (ev.x ? "📷 " + ev.x : "📷 Foto") : ev.k === "file" ? "📄 Datei" : ev.k === "tip" ? (ev.x || "Anime-Tipp") : String(ev.x || "") || body; }
    }
  } catch (e) {}
  return { title: String(title).slice(0, 60), body: String(body).replace(/\s+/g, " ").slice(0, 180), tag: "chat-" + (uid || "x") + (rx ? "-rx" : ""), uid, rx, dl };
}
// V546: „Zugestellt“ (zwei Kreise beim Absender) schon, wenn die Mitteilung auf diesem Handy ankommt – vorher erst beim Öffnen der App.
// Der Hintergrund-Dienst legt dafür selbst das kleine verschlüsselte „angekommen“-Paket (dl) in den Raum; genau das, was die App sonst beim
// Öffnen schickt. Räume brauchen keine Anmeldung, und Raum-Nummer und Schlüssel liegen für die Mitteilungen ohnehin hier (p:<Raum>).
// Nur für Nachrichten des Freundes (keine Reaktionen), ohne Mitteilung beim Absender. Der vorige Haken wird beim Dienst wieder entfernt,
// es liegt also höchstens einer je Gespräch dort. Klappt es nicht (kein Netz), bleibt alles wie bisher: Die App meldet es beim Öffnen.
const CHAT_API = "https://anime-chat.nlaupp02.workers.dev/v1";
const put = async (k, v) => { const d = await db(); if (!d) return false; return new Promise(res => { try { const q = d.transaction("b", "readwrite").objectStore("b").put(v, k); q.onsuccess = () => res(true); q.onerror = () => res(false); } catch (e) { res(false); } }); };
const chatNet = async (path, opt) => { // höchstens 8 s, damit der Hintergrund-Dienst nicht hängen bleibt
  const ctl = typeof AbortController === "function" ? new AbortController() : null, t = ctl ? setTimeout(() => ctl.abort(), 8000) : 0;
  try { return await fetch(CHAT_API + path, ctl ? Object.assign({ signal: ctl.signal }, opt) : opt); } finally { if (t) clearTimeout(t); }
};
async function delivered(dl) {
  try {
    if (!dl || typeof fetch !== "function" || !(dl.at > 0) || !/^[A-Za-z0-9_-]{43}$/.test(dl.room)) return;
    const key = "dl:" + dl.room, last = await get(key);
    if (last && last.at >= dl.at) return; // dafür ist schon gemeldet (dieselbe Mitteilung doppelt, oder eine ältere kam später an)
    const pk = await E2E.seal({ room: dl.room, mk: dl.p.mk, me: dl.p.me }, { i: E2E.id(), t: "dl", at: dl.at });
    const r = await chatNet("/r/" + dl.room + "/m", { method: "POST", body: pk });
    const seq = r && r.status === 200 ? +(await r.json()).seq || 0 : 0;
    if (!seq) return;
    await put(key, { at: dl.at, s: seq });
    if (last && last.s) await chatNet("/r/" + dl.room + "/m?s=" + last.s, { method: "DELETE" }).catch(() => {}); // der vorige Haken wird nicht mehr gebraucht
  } catch (e) {}
}
// Zahl am App-Symbol: bei jeder Mitteilung eins mehr. Die App setzt sie beim Öffnen wieder auf den echten Stand (ungelesene Nachrichten).
async function bump() {
  try {
    const d = await db(); if (!d) return;
    const n = await new Promise(res => { try { const s = d.transaction("b", "readwrite").objectStore("b"), q = s.get("badge"); q.onsuccess = () => { try { const v = (+q.result || 0) + 1; s.put(v, "badge"); res(v); } catch (e) { res(0); } }; q.onerror = () => res(0); } catch (e) { res(0); } });
    if (n && self.navigator && self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
  } catch (e) {}
}
// V527: Start ohne Warten aufs Netz. Die App (index.html) liegt als Kopie auf dem Gerät. Beim Öffnen wird zuerst die neueste Fassung
// geholt; ist sie nicht innerhalb von 1,5 s ganz da (schwaches Netz, Keller, Funkloch, GitHub gerade beim Hochladen), startet die
// gespeicherte Kopie sofort und die neue Fassung wird im Hintergrund für den nächsten Start gespeichert. Vorher blieb der Bildschirm
// so lange dunkel, bis über 300 KB angekommen waren (erst dann erscheint das Startbild), oder die App lud gar nicht.
// Andere Dateien (news.json, Chat, Bilder außer den Covern – siehe V569 unten) gehen wie bisher direkt übers Netz.
const SHELL = "app-shell-1", WAIT = 1500;
const shellKey = () => new URL("./", self.registration.scope).href;
async function shellFetch(req) {
  const cache = await caches.open(SHELL), key = shellKey(), old = await cache.match(key);
  const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(async r => {
    if (!r || !r.ok || r.type === "opaque") throw new Error("net " + (r && r.status));
    const buf = await r.arrayBuffer(), init = { status: r.status, statusText: r.statusText, headers: r.headers }; // ganz angekommen
    cache.put(key, new Response(buf, init)).catch(() => {}); // Kopie im Hintergrund erneuern
    return new Response(buf, init);
  });
  if (!old) return net.catch(() => fetch(req)); // erster Start: wie bisher übers Netz
  const timeout = new Promise(res => setTimeout(() => res(null), WAIT));
  try { const r = await Promise.race([net, timeout]); if (r) return r; } catch (e) {}
  net.catch(() => {}); // läuft im Hintergrund weiter und speichert die neue Fassung
  return old;
}
// V569: Cover-Speicher. Cover (AniList, MyAnimeList, Kitsu) bleiben dauerhaft auf dem Gerät, unabhängig vom Zwischenspeicher, den das iPhone
// bei wenig Platz oder nach einiger Zeit leert. Liegt ein Cover hier, kommt es sofort – auch ohne Netz (Keller, Funkloch). Sonst wie bisher
// übers Netz, und es wird für das nächste Mal abgelegt. Höchstens COVER_MAX Bilder; darüber fliegen die zuerst abgelegten wieder raus.
const COVERS = "covers-1", COVER_MAX = 1000;
const isCover = u => (u.hostname === "s4.anilist.co" && u.pathname.startsWith("/file/anilistcdn/media/anime/cover/")) || (u.hostname === "cdn.myanimelist.net" && u.pathname.startsWith("/images/anime/")) || (u.hostname === "media.kitsu.app" && u.pathname.startsWith("/anime/"));
const coverNoCors = new Set(); // Seiten, die das Holen mit CORS nicht erlauben: dort gleich wie bisher (ohne Speicher), statt jedes Mal zweimal zu fragen
let coverTrimT = 0;
async function coverTrim() {
  try { const c = await caches.open(COVERS), k = await c.keys(); for (let i = 0; i < k.length - COVER_MAX; i++) await c.delete(k[i]); } catch (e) {}
}
async function coverFetch(req) {
  let c = null, corsErr = false; const host = new URL(req.url).hostname;
  try { c = await caches.open(COVERS); const hit = await c.match(req.url); if (hit) return hit; } catch (e) {}
  if (!coverNoCors.has(host)) try {
    // mit CORS holen (beide Seiten erlauben das): so ist die Antwort lesbar, wird normal gespeichert und belegt nur ihre echte Größe
    const res = await fetch(req.url, { mode: "cors", credentials: "omit" });
    if (res && res.ok) {
      if (c) c.put(req.url, res.clone()).then(() => { clearTimeout(coverTrimT); coverTrimT = setTimeout(coverTrim, 4000); }).catch(() => {});
      return res;
    }
  } catch (e) { corsErr = true; }
  const r2 = await fetch(req); // klappt das nicht: genau wie bisher
  if (corsErr && r2) coverNoCors.add(host); // ohne CORS kam es an – also lag es an CORS, nicht am Netz
  return r2;
}
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method === "GET" && r.destination === "image") { // V569: Cover
    let cu = null; try { cu = new URL(r.url); } catch (x) {}
    if (cu && isCover(cu)) { e.respondWith(coverFetch(r)); return; }
  }
  if (r.method !== "GET" || r.mode !== "navigate") return;
  let u; try { u = new URL(r.url); } catch (x) { return; }
  if (u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  const path = u.pathname.slice(new URL(self.registration.scope).pathname.length);
  if (path !== "" && path !== "index.html") return; // nur die App selbst
  e.respondWith(shellFetch(r).catch(() => fetch(r)));
});
self.addEventListener("install", e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.match(shellKey()).then(m => m || c.add(new Request(shellKey(), { cache: "no-cache" })))).catch(() => {})); }); // gleich eine Kopie anlegen
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("push", e => {
  e.waitUntil((async () => {
    let data = null; try { data = e.data ? e.data.json() : null; } catch (x) {}
    // V581: Glocke – Neues zur nächsten Staffel eines Titels (kommt vom Dienst, nicht von einem Freund: kein Zähler am App-Symbol)
    if (data && data.n && typeof data.n === "object") {
      const k = String(data.n.k || "").slice(0, 160);
      await self.registration.showNotification("🔔 " + String(data.n.t || "Neue Staffel").slice(0, 80), { body: String(data.n.b || "").replace(/\s+/g, " ").slice(0, 180), tag: "news-" + k, lang: "de", icon: "icon-192.png", data: { news: k } });
      return;
    }
    const n = await note(data);
    await self.registration.showNotification(n.title, { body: n.body, tag: n.tag, lang: "de", icon: "icon-192.png", data: { uid: n.uid } });
    if (!n.rx) await bump(); // eine Reaktion ist keine ungelesene Nachricht
    await delivered(n.dl);   // V546: dem Absender melden, dass die Nachricht auf diesem Handy angekommen ist (erst nach der Mitteilung)
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close(); const uid = (e.notification.data || {}).uid || "", news = (e.notification.data || {}).news || "";
  e.waitUntil((async () => {
    const L = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const c = L[0];
    if (news) { // V581: Glocke – die App öffnen und die Karte des Titels zeigen
      if (c) { c.postMessage({ news }); try { if ("focus" in c) await c.focus(); } catch (x) {} return; }
      try { if (self.clients.openWindow) await self.clients.openWindow("./#news=" + encodeURIComponent(news)); } catch (x) {}
      return;
    }
    if (c) { if (uid) c.postMessage({ chat: uid }); try { if ("focus" in c) await c.focus(); } catch (x) {} return; } // App läuft schon: nach vorn holen und den Chat öffnen
    try { if (self.clients.openWindow) await self.clients.openWindow("./" + (uid ? "#chat=" + encodeURIComponent(uid) : "")); } catch (x) {}
  })());
});
