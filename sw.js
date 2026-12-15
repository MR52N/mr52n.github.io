// 一度開いたら電波がなくても動くように、アプリ自身のファイルだけを端末に保存する。
// PDF（ユーザーのファイル）は絶対に保存しない。
// 更新したら番号を上げる（上げないと、使う人の端末に古い版が残る）
const CACHE = "b5toa4-v30";
const FILES = ["./", "index.html", "theme.js", "app.js", "pdf-lib.min.js", "decrypt.js", "pdfjs.js", "pdfjs.worker.js", "manifest.webmanifest", "privacy.html", "history.html",
  "icon-32.png", "icon-180.png", "icon-192.png", "icon-512.png"];
const ALLOWED = new Set(FILES.map((f) => new URL(f, self.registration.scope).href));

self.addEventListener("install", (e) => {
  // ブラウザの一時保存を使わず、必ず最新のファイルを取りに行く
  e.waitUntil(caches.open(CACHE).then((c) =>
    c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = e.request.url.split("#")[0].split("?")[0];
  // アプリのファイル以外（blob: など）には一切関わらない
  if (e.request.method !== "GET" || !ALLOWED.has(url)) return;
  e.respondWith(caches.match(url).then((hit) => hit || fetch(e.request)));
});
