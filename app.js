// PDFサイズ変換 Web版
// PDF・画像を好きな大きさ（B5・B6・自由な大きさ）にして、手持ちの紙（A4など）の左上に置いて印刷する。
// 機能は TOOLS に1つずつ登録する（あとから機能を足せる作り）。
"use strict";

const MM = 72 / 25.4;                       // 1mm = 2.835pt
// 印刷する紙（プリンターに入れる紙）。[id, 名前, 幅, 高さ]
const SHEETS = [["A4", "A4", 210, 297], ["A3", "A3", 297, 420], ["B4", "B4", 257, 364], ["B5", "B5", 182, 257],
  ["A5", "A5", 148, 210], ["letter", "レター", 215.9, 279.4]];
const MAXMM = 420;                          // いちばん大きい紙（A3）の長いほう
function paperOf(opt) {
  const s = SHEETS.find((x) => x[0] === opt.paper) || SHEETS[0];
  return { w: s[2], h: s[3], name: s[1] };
}
// 仕上がりの大きさ（紙の左上に置いて、切るとこの大きさになる）。[id, 短い名前, 幅, 高さ, 一覧の名前]
const TARGETS = [["B5", "B5", 182, 257, "B5（JIS・用紙）"], ["B5note", "B5ノート", 179, 252, "B5ノート（ノートの実寸）"], ["A5", "A5", 148, 210], ["B6", "B6", 128, 182],
  ["A6", "A6", 105, 148], ["hagaki", "はがき", 100, 148], ["A4", "A4", 210, 297],
  ["B4", "B4", 257, 364], ["A3", "A3", 297, 420], ["B5iso", "B5", 176, 250, "B5（国際規格）"]];
const TMIN = 30;                            // 自由な大きさの最小(mm)
const clampMM = (v, max) => Math.max(TMIN, Math.min(max, Math.round((Number(v) || 0) * 10) / 10));
// 仕上がりは紙より大きくできないので、はみ出すときは紙の大きさまでにする
function target(opt) {
  const P = paperOf(opt);
  if (opt.tgt === "custom") {
    const a = Math.min(opt.tw, opt.th), b = Math.max(opt.tw, opt.th);
    const w = clampMM(a, P.w), h = clampMM(b, P.h);
    return { w, h, name: "指定サイズ", cut: w !== a || h !== b };
  }
  const t = TARGETS.find((x) => x[0] === opt.tgt) || TARGETS[0];
  const w = Math.min(t[2], P.w), h = Math.min(t[3], P.h);
  if (w === t[2] && h === t[3]) return { w, h, name: t[1] };
  return { w, h, name: w === P.w && h === P.h ? P.name : "指定サイズ", cut: true };
}
// 縦：紙を縦にして左上に仕上がり縦  横：紙を横にして左上に仕上がり横
// 2ページずつ（nup=2）：仕上がりが縦なら紙を横にして左右に2つ、横なら紙を縦にして上下に2つ並べる
const can2 = (T, P) => 2 * T.w <= P.h + 0.5 && T.h <= P.w + 0.5;
const sheet = (opt) => {
  const T = target(opt), P = paperOf(opt);
  const Pp = { w: P.w, h: P.h }, Pl = { w: P.h, h: P.w };
  const B = opt.orient === "land" ? { w: T.h, h: T.w } : { w: T.w, h: T.h };
  if (opt.nup === 2 && can2(T, P)) {
    return opt.orient === "land"
      ? { A: Pp, P, B, T, slots: [{ x: 0, y: 0 }, { x: 0, y: B.h }] }
      : { A: Pl, P, B, T, slots: [{ x: 0, y: 0 }, { x: B.w, y: 0 }] };
  }
  const A = opt.orient === "land" ? Pl : Pp;
  return { A, P, B, T, slots: [{ x: 0, y: 0 }], ng2: opt.nup === 2 };
};
// 印刷するページ「1-3, 5」を、0から始まる番号の並びにする。空欄・読めないときは全部
function parsePages(s, n) {
  const all = [...Array(n).keys()];
  s = String(s || "").normalize("NFKC").replace(/[〜~ー－–—]/g, "-").trim();
  if (!s) return { sel: all, bad: false };
  const set = new Set();
  for (const t of s.split(/[,、\s]+/).filter(Boolean)) {
    const m = t.match(/^(\d*)-(\d*)$/) || t.match(/^(\d+)()$/);
    if (!m) return { sel: all, bad: true };
    let a = m[1] ? Number(m[1]) : 1, b = m[2] ? Number(m[2]) : (t.includes("-") ? n : a);
    if (a > b) [a, b] = [b, a];
    for (let i = Math.max(1, a); i <= Math.min(n, b); i++) set.add(i - 1);
  }
  return set.size ? { sel: [...set].sort((x, y) => x - y), bad: false } : { sel: all, bad: true };
}
// 色：グレー・白黒は、ページを画像にしてから色を変える
const COLOR_DPI = 250;
function toMode(src, mode) {
  const c = document.createElement("canvas");
  c.width = src.width; c.height = src.height;
  const x = c.getContext("2d");
  x.drawImage(src, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (mode === "bw") g = g < 170 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = g;
  }
  x.putImageData(im, 0, 0);
  return c;
}
const canvasBytes = (c, type, q) => new Promise((ok) => c.toBlob((b) => ok(b.arrayBuffer()), type, q));
const FIT_MARGIN = 5;                       // 「B5いっぱい」のときの余白(mm)。プリンターの印刷できない縁を避ける
const PCT_MIN = 10, PCT_MAX = 400;

// よくある紙の大きさ（mm）。元のPDFが何の大きさかを表示して、安心して使えるように
const PAPER = [["A3", 297, 420], ["A4", 210, 297], ["A5", 148, 210], ["A6", 105, 148],
  ["B4", 257, 364], ["B5", 182, 257], ["B6", 128, 182], ["B5（国際規格・JISより少し小さい）", 176, 250],
  ["レター", 215.9, 279.4], ["はがき", 100, 148]];
function paperName(w, h) {
  const a = Math.min(w, h), b = Math.max(w, h);
  for (const [n, x, y] of PAPER) if (Math.abs(a - x) < 2.5 && Math.abs(b - y) < 2.5) return n;
  return "";
}

const TOOLS = {
  placeOnB5: {
    suffix: "_印刷用",
    // opt: { orient: "port"|"land", size: "actual"|"fit"|"custom", percent, rotate: 0|90,
    //        pos: "topleft"|"center"|"free", dx, dy, frame, nup: 1|2, color: "color"|"gray"|"bw" }
    // ext: { pages: "1-3,5"（空欄＝全部）, popt(i): i番目のページの設定, raster(i, r, px): ページを画像にする }
    async run(bytes, opt, ext = {}) {
      const { PDFDocument, degrees, rgb, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = PDFLib;
      const { A, B, slots } = sheet(opt);
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const out = await PDFDocument.create();
      const pages = src.getPages();
      const sizes = pages.map((p) => {
        const { width: w, height: h } = p.getSize();            // pt
        return { w, h, own: ((p.getRotation().angle % 360) + 360) % 360 };
      });
      const { sel, bad } = parsePages(ext.pages, pages.length);
      const info = [];
      let page = null;
      for (let k = 0; k < sel.length; k++) {
        const i = sel[k], p = pages[i], { w, h, own } = sizes[i];
        const po = ext.popt ? ext.popt(i) : opt;
        const L = layout(w, h, own, po);
        const { r, s, left, top } = L;
        const sl = slots[k % slots.length];
        if (k % slots.length === 0) page = out.addPage([A.w * MM, A.h * MM]);
        const X0 = (sl.x + left) * MM, Ytop = (A.h - sl.y - top) * MM;
        // 2ページずつのときは、となりの枠にはみ出さないように枠の中だけに描く
        const clipIt = slots.length > 1;
        if (clipIt) page.pushOperators(pushGraphicsState(), rectangle(sl.x * MM, (A.h - sl.y - B.h) * MM, B.w * MM, B.h * MM), clip(), endPath());
        if (opt.color !== "gray" && opt.color !== "bw") {
          if (p.node.Contents()) {
            // 画像にせずPDFのまま置くので、拡大しても文字や線はくっきりのまま
            const emb = await out.embedPage(p);
            const sw = w * s, sh = h * s;
            let o;
            if (r === 90) o = { x: X0, y: Ytop, rotate: degrees(-90) };
            else if (r === 180) o = { x: X0 + sw, y: Ytop, rotate: degrees(180) };
            else if (r === 270) o = { x: X0 + sh, y: Ytop - sw, rotate: degrees(90) };
            else o = { x: X0, y: Ytop - sh };
            page.drawPage(emb, { ...o, xScale: s, yScale: s });
          }
        } else if (ext.raster) {
          // グレー・白黒：ページを細かい画像にして色を変える
          const px = Math.min(3500, Math.max(300, L.DW / 25.4 * COLOR_DPI));
          const c = toMode(await ext.raster(i, r, px), opt.color);
          const img = opt.color === "bw" ? await out.embedPng(await canvasBytes(c, "image/png"))
            : await out.embedJpg(await canvasBytes(c, "image/jpeg", 0.88));
          page.drawImage(img, { x: X0, y: Ytop - L.DH * MM, width: L.DW * MM, height: L.DH * MM });
        }
        if (clipIt) page.pushOperators(popGraphicsState());
        if (opt.frame) {
          // 切り取り線：仕上がりの大きさの細い灰色の線
          page.drawRectangle({
            x: sl.x * MM, y: (A.h - sl.y - B.h) * MM, width: B.w * MM, height: B.h * MM,
            borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.4,
          });
        }
        info.push({ ...L, page: i });
      }
      return { pdf: await out.save(), pages: pages.length, sel, bad, sheets: out.getPageCount(), info, sizes };
    },
  },
};

// 1ページをどの大きさ・位置に置くかを計算する（プレビューと変換で共通）
// w, h: 元ページの大きさ(pt)  own: 元ページの回転  opt: 設定
function layout(w, h, own, opt) {
  const { B } = sheet(opt);
  const r = (own + opt.rotate) % 360;                        // 時計回りの回転
  const side = r === 90 || r === 270;
  const dwMM = (side ? h : w) / MM, dhMM = (side ? w : h) / MM;   // 見た目の大きさ(mm)
  const fitS = Math.min((B.w - 2 * FIT_MARGIN) / dwMM, (B.h - 2 * FIT_MARGIN) / dhMM);
  let s = 1;
  if (opt.size === "fit") s = fitS;
  else if (opt.size === "custom") s = clampPct(opt.percent) / 100;
  const DW = dwMM * s, DH = dhMM * s;                        // 置いたときの大きさ(mm)
  let left = 0, top = 0;
  if (opt.pos === "free") { left = opt.dx; top = opt.dy; }
  else if (opt.pos === "center" || opt.size === "fit") {
    left = Math.max(0, (B.w - DW) / 2);
    top = Math.max(0, (B.h - DH) / 2);
  }
  return { r, s, fitS, dwMM, dhMM, DW, DH, left, top,
    over: left < -0.5 || top < -0.5 || left + DW > B.w + 0.5 || top + DH > B.h + 0.5 };
}
const clampPct = (v) => Math.max(PCT_MIN, Math.min(PCT_MAX, Math.round(Number(v) || 100)));

// ---- 実物プレビュー（pdf.js）。必要になったときだけ読み込む ----
let pdfjsP = null;
function loadPdfjs() {
  if (!pdfjsP) {
    pdfjsP = import("./pdfjs.js").then((m) => {
      m.GlobalWorkerOptions.workerSrc = "pdfjs.worker.js";
      return m;
    });
  }
  return pdfjsP;
}

// 情報漏洩対策：元のPDFはメモリ上で読むだけで、端末にもサーバーにも保存しない。
// 変換結果も、「消去」・画面を閉じたときに破棄する。
const tempUrls = new Set();
const live = new Set();          // 表示中の結果（元データを持つ）
function clearAll() {
  tempUrls.forEach((u) => URL.revokeObjectURL(u));
  tempUrls.clear();
  live.forEach((x) => {
    x.bytes = null; x.out = null;
    if (x.doc) { x.doc.destroy(); x.doc = null; }
    x.docP = null; x.bmp = null; x.bmpF = null;
  });
  live.clear();
  results.replaceChildren();
  $("clear").hidden = true;
  $("merge").hidden = true;
  $("mergeOut").replaceChildren();
  if (printFrame) { printFrame.remove(); printFrame = null; }
}

// 画像（写真・スクリーンショット）を、1ページのPDFにする（この端末の中だけで）
const IMG_DPI = 150, IMG_MAX = 4000;
async function imageToPdf(file) {
  const bmp = await createImageBitmap(file);          // スマホ写真の向き（EXIF）もここで直る
  const W = bmp.width, H = bmp.height;
  const k = Math.min(1, IMG_MAX / Math.max(W, H));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const jpg = /jpe?g/i.test(file.type) || /\.jpe?g$/i.test(file.name);
  const d = await PDFLib.PDFDocument.create();
  const img = jpg ? await d.embedJpg(await canvasBytes(c, "image/jpeg", 0.92)) : await d.embedPng(await canvasBytes(c, "image/png"));
  const p = d.addPage([W * 72 / IMG_DPI, H * 72 / IMG_DPI]);      // 150dpiの大きさとして置く
  p.drawImage(img, { x: 0, y: 0, width: p.getWidth(), height: p.getHeight() });
  return (await d.save()).buffer;
}

// 印刷：PDFを見えない枠で開いて、ブラウザの印刷画面を出す（どこにも送らない）
let printFrame = null;
const canPrint = !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) &&
  !(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function printPdf(url) {
  if (printFrame) printFrame.remove();
  const f = document.createElement("iframe");
  f.className = "printf"; f.title = "印刷用";
  f.onload = () => { setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { window.open(url); } }, 300); };
  f.src = url;
  document.body.append(f);
  printFrame = f;
}
function saveButtons(row, url, name, blob) {
  row.replaceChildren();
  const a = el("a", "btn primary", ICON.save + "<span>PDFを保存</span>");
  a.href = url; a.download = name;
  row.append(a);
  if (canPrint) {
    const pr = el("button", "btn secondary", ICON.print + "<span>印刷</span>");
    pr.type = "button";
    pr.addEventListener("click", () => printPdf(url));
    row.append(pr);
  }
  const file = new File([blob], name, { type: "application/pdf" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    const sh = el("button", "btn secondary", ICON.share + `<span>${canPrint ? "共有" : "共有・印刷"}</span>`);
    sh.type = "button";
    sh.addEventListener("click", () => navigator.share({ files: [file] }).catch(() => {}));
    row.append(sh);
  }
}

// いくつかの結果を、1つのPDFにまとめる（選んだ順）
const refreshMerge = () => {
  const n = [...live].filter((x) => x.out).length;
  $("merge").hidden = n < 2;
  $("merge").querySelector("span").textContent = `${n}つをまとめて1つのPDFにする`;
};
async function mergeAll() {
  const outBox = $("mergeOut");
  outBox.innerHTML = '<div class="busy"><span class="spin"></span>まとめています…</div>';
  try {
    const { PDFDocument } = PDFLib;
    const m = await PDFDocument.create();
    let n = 0;
    for (const x of live) {
      if (!x.out) continue;
      const d = await PDFDocument.load(x.out);
      for (const p of await m.copyPages(d, d.getPageIndices())) m.addPage(p);
      n++;
    }
    const blob = new Blob([await m.save()], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    tempUrls.add(url);
    const name = `まとめて${n}件_印刷用.pdf`;
    outBox.innerHTML = `<div class="sum"><div class="big">${n}つを1つのPDFにしました（${m.getPageCount()}枚）</div></div>`;
    const row = el("div", "row");
    saveButtons(row, url, name, blob);
    outBox.append(row);
  } catch (e) {
    outBox.innerHTML = "";
    outBox.append(Object.assign(el("div", "err"), { textContent: `まとめられませんでした（${e.message}）` }));
  }
}

const $ = (id) => document.getElementById(id);
const drop = $("drop"), input = $("file"), results = $("results");

drop.addEventListener("click", () => input.click());
input.addEventListener("change", () => { handle([...input.files]); input.value = ""; });
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => handle([...e.dataTransfer.files]));
$("clear").addEventListener("click", clearAll);
$("merge").addEventListener("click", mergeAll);
window.addEventListener("pagehide", clearAll);

const ICON = {
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>',
  print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M7 14h10v7H7z"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-1"/><path d="M12 15V3"/><path d="m8 7 4-4 4 4"/></svg>',
};

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

function seg(name, options, value) {
  const g = el("div", "seg");
  g.setAttribute("role", "radiogroup");
  for (const [v, label] of options) {
    const b = el("button", "", label);
    b.type = "button";
    b.dataset.v = v;
    b.setAttribute("aria-pressed", String(v === value));
    g.append(b);
  }
  g.dataset.name = name;
  return g;
}
const press = (g, v) => g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === v)));
const field = (label, ...kids) => { const f = el("div", "field"); const l = el("div", "flabel"); l.textContent = label; f.append(l, ...kids); return f; };
const cm = (mm) => (Math.round(mm) / 10).toFixed(1);

// 「よく使う設定」：大きさ・位置などの設定だけを名前を付けてこの端末に保存する。
// PDFそのもの・ファイル名は保存しない。
const PRESET_KEY = "b5toa4-presets";
const loadPresets = () => {
  try { const a = JSON.parse(localStorage.getItem(PRESET_KEY) || "[]"); return Array.isArray(a) ? a.filter((p) => p && typeof p.name === "string" && p.opt) : []; }
  catch { return []; }
};
const savePresets = (a) => { try { localStorage.setItem(PRESET_KEY, JSON.stringify(a)); return true; } catch { return false; } };
// 保存されていた値をそのまま信じず、決まった値だけを取り出す
const cleanOpt = (o) => {
  const n = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  return {
    orient: o.orient === "land" ? "land" : "port",
    size: ["actual", "fit", "custom"].includes(o.size) ? o.size : "actual",
    percent: clampPct(n(o.percent, 100)),
    rotate: Number(o.rotate) === 90 ? 90 : 0,
    pos: ["topleft", "center", "free"].includes(o.pos) ? o.pos : "topleft",
    dx: Math.max(-300, Math.min(300, n(o.dx, 0))),
    dy: Math.max(-300, Math.min(300, n(o.dy, 0))),
    frame: o.frame !== false,
    tgt: o.tgt === "custom" || TARGETS.some((t) => t[0] === o.tgt) ? o.tgt : "B5",
    tw: clampMM(n(o.tw, 182), MAXMM),
    th: clampMM(n(o.th, 257), MAXMM),
    paper: SHEETS.some((s) => s[0] === o.paper) ? o.paper : "A4",
    nup: Number(o.nup) === 2 ? 2 : 1,
    color: ["gray", "bw"].includes(o.color) ? o.color : "color",
  };
};

// 開くのにパスワードが必要なPDF：その場でパスワードを聞く。
// パスワードはこの画面の中で使うだけで、どこにも保存・送信しない。
// 戻り値：保護を外したPDF（やめたときは null）
function askPassword(box, status, bytes) {
  status.className = "pwask";
  status.innerHTML = `<div><b>このPDFはパスワードで保護されています</b><br>
    <small>PDFを作った人から聞いたパスワードを入れてください（開く用・編集用のどちらでも大丈夫です）。</small></div>
    <form class="pwrow"><input type="password" autocomplete="off" aria-label="PDFのパスワード" placeholder="パスワード">
    <button class="btn primary" type="submit">開く</button></form>
    <div class="err" hidden></div>
    <button class="btn ghost" type="button">このPDFはやめる</button>`;
  const form = status.querySelector("form"), inp = form.querySelector("input");
  const msg = status.querySelector(".err"), quit = status.querySelector(".btn.ghost");
  const go = form.querySelector("button");
  inp.focus();
  return new Promise((resolve) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!inp.value) { inp.focus(); return; }
      go.disabled = true; go.textContent = "確認中…";
      try {
        const u = await PDFDecrypt.unlock(bytes, inp.value);
        inp.value = "";
        status.className = "busy";
        status.innerHTML = '<span class="spin"></span>読み込んでいます…';
        resolve(u);
      } catch (err) {
        msg.hidden = false;
        msg.textContent = err.message === "WRONG_PASSWORD" ? "パスワードが違います。もう一度入れてください。" : `開けませんでした（${err.message}）`;
        inp.select();
      } finally {
        go.disabled = false; go.textContent = "開く";
      }
    });
    quit.addEventListener("click", () => resolve(null));
  });
}

const VIEW_PAD = 12;
const CORNERS = [[0, 0], [1, 0], [0, 1], [1, 1]];   // 書類の四すみ（左上・右上・左下・右下）   // プレビューで紙の外側に見せる余白(mm)。はみ出た部分と寸法を見せる

async function handle(files) {
  for (const f of files) {
    const box = el("div", "res");
    const head = el("div", "head", ICON.file);
    const txt = el("div");
    const name = el("div", "name"); name.textContent = f.name;
    const meta = el("div", "meta");
    txt.append(name, meta); head.append(txt); box.append(head);
    const status = el("div", "busy", '<span class="spin"></span>読み込んでいます…');
    box.append(status);
    results.prepend(box);
    $("clear").hidden = false;

    const isImg = /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name);
    if (!isImg && !/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      status.className = "err"; status.textContent = "PDF・画像（JPG・PNG）ではないので変換できません。";
      continue;
    }
    let bytes, locked = false;
    if (isImg) {
      try { bytes = await imageToPdf(f); }
      catch (e) {
        status.className = "err"; status.textContent = "この画像は読み込めませんでした（JPG・PNGなら使えます）。";
        continue;
      }
    } else bytes = await f.arrayBuffer();

    // 保護（暗号化）されたPDFは、この端末の中で保護を外してから使う
    if (!isImg) try {
      const u = await PDFDecrypt.unlock(bytes);
      bytes = u.bytes; locked = u.encrypted;
    } catch (e) {
      if (e.message === "NEED_PASSWORD") {
        const u = await askPassword(box, status, bytes);
        if (!u) { box.remove(); if (!results.children.length) $("clear").hidden = true; continue; }
        bytes = u.bytes; locked = true;
      } else if (e.message === "UNSUPPORTED") {
        status.className = "err";
        status.textContent = "このPDFは特殊な方法で保護されているため、変換できません。";
        continue;
      }
      // それ以外は保護なしとして、そのまま進める
    }
    const item = { bytes, url: null, doc: null, docP: null, bmp: null, bmpF: null, out: null, locked };
    live.add(item);
    // 写真・スクショは大きさがまちまちなので、最初は「いっぱい」にする
    const opt = { orient: "port", size: isImg ? "fit" : "actual", percent: 100, rotate: 0, pos: "topleft", dx: 0, dy: 0,
      frame: true, paper: "A4", tgt: "B5", tw: 182, th: 257, nup: 1, color: "color" };
    // ページごとの設定（「ページごとに変える」のときだけ使う）
    const PK = ["size", "percent", "rotate", "pos", "dx", "dy"];
    const pick = (o) => Object.fromEntries(PK.map((x) => [x, o[x]]));
    let per = false, pageOpt = {};
    let pagesTxt = "";          // 印刷するページ（空欄＝全部）
    let sel = null;             // 印刷するページの番号の並び
    // pdf.jsでこのPDFを開く（プレビューとグレー・白黒用。元データのコピーを渡す）
    const getDoc = () => {
      if (!item.docP) {
        item.docP = loadPdfjs().then((pdfjs) => pdfjs.getDocument({ data: new Uint8Array(item.bytes.slice(0)), isEvalSupported: false }).promise)
          .then((d) => (item.doc = d));
      }
      return item.docP;
    };
    const raster = async (i, r, px) => {
      const page = await (await getDoc()).getPage(i + 1);
      const vp1 = page.getViewport({ scale: 1, rotation: r });
      const vp = page.getViewport({ scale: px / vp1.width, rotation: r });
      const c = document.createElement("canvas");
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      const x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: x, viewport: vp }).promise;
      page.cleanup();
      return c;
    };
    let view = "b5";           // プレビュー："b5"＝切ったあとの仕上がり  "a4"＝印刷する紙全体
    let touchedOrient = false;

    // ---- 左：プレビュー ----
    const work = el("div", "work");
    const pvcol = el("div", "pvcol");
    const segView = seg("view", [["b5", "仕上がり"], ["a4", "印刷する紙"]], view);
    segView.classList.add("small");
    const stage = el("div", "stage");
    const cv = document.createElement("canvas");
    cv.tabIndex = 0;
    cv.setAttribute("role", "img");
    cv.setAttribute("aria-label", "印刷プレビュー。ドラッグで移動、ピンチ・ホイールで拡大縮小、矢印キーで移動、＋−キーで拡大縮小");
    stage.append(cv);
    const hint = el("div", "hint", "書類をドラッグで移動・四すみの□をドラッグで拡大縮小（2本指・ホイールでも）");
    const legend = el("div", "legend");
    const nav = el("div", "pnav"); nav.hidden = true;
    pvcol.append(segView, stage, hint, legend, nav);

    // ---- 右：設定 ----
    const ctl = el("div", "ctl");
    const segOrient = seg("orient", [["port", "縦"], ["land", "横"]], opt.orient);
    // 印刷する紙（プリンターに入れる紙）
    const paperBox = el("div", "tgt",
      `<select aria-label="印刷する紙">${SHEETS.map((s) => `<option value="${s[0]}">${s[1]}　${s[2]}×${s[3]}mm</option>`).join("")}</select>`);
    const paperSel = paperBox.querySelector("select");
    // 仕上がりの大きさ：よくある大きさから選ぶか、自分で幅×高さを入れる
    const tgtBox = el("div", "tgt",
      `<select aria-label="仕上がりの大きさ">${TARGETS.map((t) => `<option value="${t[0]}">${t[4] || t[1]}　${t[2]}×${t[3]}mm</option>`).join("")}` +
      '<option value="custom">自分で大きさを入れる（mm・cm）</option></select>' +
      '<div class="pct cust" hidden><input type="number" step="any" min="1" inputmode="decimal" aria-label="幅">' +
      '<span>×</span><input type="number" step="any" min="1" inputmode="decimal" aria-label="高さ">' +
      '<select aria-label="単位"><option value="mm">mm</option><option value="cm">cm</option></select></div>');
    const [tSel, uSel] = tgtBox.querySelectorAll("select");
    const cust = tgtBox.querySelector(".cust");
    const [tW, tH] = cust.querySelectorAll("input");
    const unitK = () => (uSel.value === "cm" ? 10 : 1);
    const fmt = (mm) => String(Math.round(mm / unitK() * 10) / 10);
    const syncTgt = () => {
      tSel.value = opt.tgt; cust.hidden = opt.tgt !== "custom";
      tW.value = fmt(opt.tw); tH.value = fmt(opt.th);
    };
    const segSize = seg("size", [["actual", "原寸"], ["fit", "B5いっぱい"], ["custom", "倍率を指定"]], opt.size);
    const pct = el("div", "pct",
      `<input type="range" min="${PCT_MIN}" max="${PCT_MAX}" step="1" value="100" aria-label="倍率（スライダー）">` +
      `<input type="number" min="${PCT_MIN}" max="${PCT_MAX}" step="1" value="100" inputmode="numeric" aria-label="倍率"><span>%</span>`);
    const [range, num] = pct.querySelectorAll("input");
    const segRot = seg("rotate", [["0", "そのまま"], ["90", "90°回す"]], "0");
    const segPos = seg("pos", [["topleft", "左上"], ["center", "真ん中"]], opt.pos);
    const frameBox = el("label", "check",
      '<input type="checkbox" checked><span><b>切り取り線を印刷する</b><br>' +
      '<small></small></span>');
    const frameTxt = frameBox.querySelector("small");
    const segNup = seg("nup", [["1", "1ページずつ"], ["2", "2ページずつ"]], "1");
    const segColor = seg("color", [["color", "カラー"], ["gray", "グレー"], ["bw", "白黒"]], "color");
    const colorTxt = el("small", "pmsg");
    const pagesBox = el("div", "pwrow",
      '<input type="text" inputmode="numeric" maxlength="60" placeholder="空欄＝全部（例：1-3, 5）" aria-label="印刷するページ">');
    const pagesIn = pagesBox.querySelector("input");
    const pagesMsg = el("small", "pmsg");
    const perBox = el("label", "check",
      '<input type="checkbox"><span><b>ページごとに大きさ・位置を変える</b><br>' +
      '<small>オンにすると、プレビューで見ているページだけが変わります。ページは「前・次」で切り替えます。</small></span>');
    const perIn = perBox.querySelector("input");
    const pageField = field("印刷するページ", pagesBox, pagesMsg, perBox);
    pageField.hidden = true;
    const pre = el("div", "preset",
      '<div class="pwrow"><select aria-label="保存した設定"></select>' +
      '<button type="button" class="btn ghost" data-a="del" hidden>削除</button></div>' +
      '<div class="pwrow"><input type="text" maxlength="40" placeholder="設定の名前（例：授業ノート用）" aria-label="設定の名前">' +
      '<button type="button" class="btn secondary" data-a="save">今の設定を保存</button></div>' +
      '<small class="pmsg">保存した設定はこの端末に残り、次に開いたときも選べます。保存されるのは紙・大きさ・倍率・位置などの設定だけで、PDFの中身やファイル名は保存しません。</small>');
    const set = el("div", "set");
    set.append(
      field("よく使う設定", pre),
      field("印刷する紙（プリンターに入れる紙）", paperBox),
      field("仕上がりの大きさ（切り取り線の枠）", tgtBox),
      field("仕上がりの向き", segOrient),
      field("1枚の紙に印刷する数", segNup),
      pageField,
      field("書類の大きさ", segSize, pct),
      field("書類の向き", segRot),
      field("書類の位置（プレビューでドラッグしても動かせます）", segPos),
      field("色", segColor, colorTxt),
      frameBox);
    const sum = el("div", "sum");
    const warn = el("div", "err"); warn.hidden = true;
    const btns = el("div", "row");
    ctl.append(set, sum, warn, btns);
    work.append(pvcol, ctl);
    box.append(work);

    let sizes = null;          // 各ページの大きさ
    let pg = 0;                // プレビュー中のページ
    let L = null;              // プレビュー中のページの配置
    const curLayout = () => (sizes ? layout(sizes[pg].w, sizes[pg].h, sizes[pg].own, opt) : null);

    // ---- 描画 ----
    let k = 1, vx = 0, vy = 0;        // 1mmあたりの画面上のpx・表示範囲の左上(mm)
    const draw = () => {
      if (!L) return;
      const avail = pvcol.clientWidth;
      if (!avail) return;
      const { A, B, slots } = sheet(opt);
      const P = view === "b5" ? B : A;
      const U = { w: slots[slots.length - 1].x + B.w, h: slots[slots.length - 1].y + B.h };   // 仕上がりの枠が並ぶ範囲
      const V = { x: -VIEW_PAD, y: -VIEW_PAD, w: P.w + VIEW_PAD * 2, h: P.h + VIEW_PAD * 2 };
      const wide = matchMedia("(min-width: 860px)").matches;
      const maxH = window.innerHeight * (wide ? 0.8 : 0.62);
      const cssW = Math.floor(Math.min(avail, maxH * V.w / V.h));
      k = cssW / V.w; vx = V.x; vy = V.y;
      const cssH = V.h * k;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
        cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
      }
      cv.style.width = cssW + "px"; cv.style.height = cssH + "px";
      const c = cv.getContext("2d");
      c.setTransform(dpr * k, 0, 0, dpr * k, -V.x * dpr * k, -V.y * dpr * k);   // 単位をmmに
      const px = 1 / k;                                                         // 画面の1px(mm)

      c.fillStyle = "#cbd2db"; c.fillRect(V.x, V.y, V.w, V.h);                // 紙の外
      c.fillStyle = "#fff"; c.fillRect(0, 0, P.w, P.h);                         // 紙

      // グレー・白黒のときは、プレビューも同じ色にする
      const bmp = () => {
        const b = item.bmp;
        if (opt.color === "color" || !b) return b && b.cv;
        if (!item.bmpF || item.bmpF.src !== b.cv || item.bmpF.mode !== opt.color) item.bmpF = { src: b.cv, mode: opt.color, cv: toMode(b.cv, opt.color) };
        return item.bmpF.cv;
      };
      const drawDoc = () => {
        if (item.bmp && item.bmp.pg === pg && item.bmp.r === L.r) c.drawImage(bmp(), L.left, L.top, L.DW, L.DH);
        else { c.fillStyle = "#cfe0f3"; c.fillRect(L.left, L.top, L.DW, L.DH); }
      };
      c.save(); c.globalAlpha = 0.3; drawDoc(); c.restore();                  // 紙の外にはみ出た部分は薄く
      c.save(); c.beginPath(); c.rect(0, 0, slots.length > 1 ? B.w : P.w, slots.length > 1 ? B.h : P.h); c.clip(); drawDoc(); c.restore();
      if (view === "a4" && slots.length > 1) {
        // 2ページずつ：となりの枠には次のページが入る
        const s2 = slots[1];
        c.fillStyle = "#eef3f9"; c.fillRect(s2.x, s2.y, B.w, B.h);
        c.fillStyle = "#5b6675"; c.font = "700 7px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText("次のページが入ります", s2.x + B.w / 2, s2.y + B.h / 2);
      }
      c.strokeStyle = "#2c5282"; c.lineWidth = 1.5 * px; c.setLineDash([4 * px, 3 * px]);
      c.strokeRect(L.left, L.top, L.DW, L.DH);                                  // 書類の外枠（画面だけ）
      c.setLineDash([]);
      // 四すみのつまみ（ドラッグで、縦横の比率はそのまま拡大縮小。画面だけ）
      const hs = 9 * px;
      c.fillStyle = "#fff"; c.strokeStyle = "#2c5282"; c.lineWidth = 1.5 * px;
      for (const [cx, cy] of CORNERS) {
        const x = L.left + cx * L.DW, y = L.top + cy * L.DH;
        c.fillRect(x - hs / 2, y - hs / 2, hs, hs); c.strokeRect(x - hs / 2, y - hs / 2, hs, hs);
      }

      if (view === "a4") {
        // 切り落とす部分に斜線（画面だけ。印刷はされない）
        c.save();
        c.beginPath(); c.rect(U.w, 0, A.w - U.w, A.h); c.rect(0, U.h, U.w, A.h - U.h); c.clip();
        c.fillStyle = "rgba(179,38,30,.08)"; c.fillRect(0, 0, A.w, A.h);
        c.strokeStyle = "rgba(179,38,30,.45)"; c.lineWidth = 1 * px;
        c.beginPath();
        for (let d = -A.h; d < A.w; d += 6) { c.moveTo(d, A.h); c.lineTo(d + A.h, 0); }
        c.stroke();
        c.restore();
        c.fillStyle = "#b3261e"; c.font = "700 6.5px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
        const rw = A.w - U.w, bh = A.h - U.h;
        if (bh > 8) c.fillText(`切り落とす（${cm(bh)}cm）`, U.w / 2, U.h + bh / 2);
        if (rw > 8) {
          c.save(); c.translate(U.w + rw / 2, U.h / 2); c.rotate(Math.PI / 2);
          c.fillText(`切り落とす（${cm(rw)}cm）`, 0, 0); c.restore();
        }
      }

      // 切り取り線（印刷される灰色の線）
      if (opt.frame) {
        c.strokeStyle = "#8c8c8c"; c.lineWidth = Math.max(0.14, 1.2 * px);
        for (const s of view === "a4" ? slots : [{ x: 0, y: 0 }]) c.strokeRect(s.x, s.y, B.w, B.h);
      }

      // 寸法（紙の外側に）
      c.fillStyle = "#33404f"; c.font = "700 5.5px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
      const nm = view === "b5" ? sheet(opt).T.name : sheet(opt).P.name;
      c.fillText(`${nm} ${P.w}mm`, P.w / 2, -VIEW_PAD / 2);
      c.save(); c.translate(-VIEW_PAD / 2, P.h / 2); c.rotate(-Math.PI / 2);
      c.fillText(`${P.h}mm`, 0, 0); c.restore();

      needRender(dpr);
    };

    // ---- pdf.jsでページを画像にする（プレビュー専用。保存するPDFは画像にしない） ----
    let rendering = false;
    const needRender = (dpr) => {
      if (!L) return;
      const want = Math.min(2400, Math.max(400, L.DW * k * dpr));
      const b = item.bmp;
      if (b && b.pg === pg && b.r === L.r && (b.cv.width >= want * 0.8 || b.cv.width >= 2400)) return;
      if (rendering) return;
      rendering = true;
      (async () => {
        try {
          if (!item.bytes) return;
          const r = L.r, thePg = pg;
          const off = await raster(thePg, r, want);
          if (item.bytes) item.bmp = { cv: off, pg: thePg, r };
        } catch (e) {
          hint.textContent = "このPDFは中身のプレビューを表示できません（保存するPDFには影響ありません）";
        } finally {
          rendering = false;
          if (item.bytes) draw();
        }
      })();
    };
    new ResizeObserver(() => draw()).observe(pvcol);
    window.addEventListener("resize", () => draw());

    // ---- 数字・図を即座に更新 ----
    const show = () => {
      L = curLayout();
      if (!L) return;
      const { A, P, B, T, slots, ng2 } = sheet(opt);
      const two = slots.length > 1;
      const U = { w: slots[slots.length - 1].x + B.w, h: slots[slots.length - 1].y + B.h };
      const rw = A.w - U.w, bh = A.h - U.h;
      const nm = T.name;
      const cuts = [rw > 0.5 ? `右を${cm(rw)}cm` : "", bh > 0.5 ? `下を${cm(bh)}cm` : ""].filter(Boolean).join("・");
      const mid = opt.orient === "land" ? "上下の真ん中" : "左右の真ん中";
      const after = two
        ? `${P.name}${opt.orient === "land" ? "縦" : "横"}の紙に2ページずつ並びます。${cuts ? cuts + " 切り、" : ""}${mid}の線で切ると${nm}が2枚になります`
        : cuts ? `${P.name}の紙の ${cuts} 切ると${nm}になります${opt.frame ? "（灰色の線に沿って）" : ""}` : "切らずにそのまま使えます";
      sum.innerHTML = `<div class="lbl">できあがり</div>
        <div class="big">${nm}（${B.w}×${B.h}mm）の紙に、書類が ${Math.round(L.DW)}×${Math.round(L.DH)}mm（${Math.round(L.s * 100)}%）で入ります</div>
        <div class="lbl" style="margin-top:8px">印刷したあと</div>
        <div class="big">${after}</div>` +
        (T.cut ? `<div class="lbl" style="margin-top:8px">${P.name}の紙より大きい枠は作れないので、${T.w}×${T.h}mmにしました</div>` : "") +
        (ng2 ? `<div class="lbl" style="margin-top:8px">${nm}は${P.name}の紙に2つ並ばないので、1ページずつにしています</div>` : "");
      legend.innerHTML = view === "b5"
        ? `切ったあとの${nm}の紙です。白い部分が仕上がりの紙、外の灰色に出た書類は切り落とされます。`
        : `印刷する${P.name}の紙全体です。赤い斜線は切り落とす部分です（斜線は印刷されません）。${opt.frame ? "灰色の線が切り取り線として印刷されます。" : ""}`;
      colorTxt.textContent = opt.color === "color" ? "" : opt.color === "gray"
        ? "色を灰色の濃さに変えます。ページを細かい画像にしてから変えるので、保存に少し時間がかかります。"
        : "黒と白だけにします。薄い文字もはっきりします。ページを細かい画像にしてから変えるので、保存に少し時間がかかります。";
      segView.firstChild.textContent = `仕上がり（${nm}）`;
      segView.lastChild.textContent = `印刷する紙（${P.name}）`;
      segSize.children[1].textContent = T.name.length > 3 ? "枠いっぱい" : `${nm}いっぱい`;
      frameTxt.textContent = `${nm}の大きさの細い灰色の線が紙に印刷されます。線に沿ってハサミで切れば、ちょうど${nm}になります。`;
      if (opt.size !== "custom") { range.value = num.value = Math.round(L.s * 100); }
      press(segPos, opt.pos);
      segPos.style.opacity = opt.size === "fit" && opt.pos !== "free" ? ".45" : "";
      draw();
    };

    let timer = 0;
    const later = () => { clearTimeout(timer); timer = setTimeout(update, 300); };

    let running = 0;
    const update = async () => {
      const my = ++running;
      // グレー・白黒は時間がかかるので、作っている間はボタンの代わりに表示する
      if (opt.color !== "color") btns.replaceChildren(el("div", "busy", '<span class="spin"></span>作っています…'));
      try {
        if (per) pageOpt[pg] = pick(opt);
        let r = await TOOLS.placeOnB5.run(item.bytes, opt, {
          pages: pagesTxt, raster,
          popt: (i) => (per ? { ...opt, ...pageOpt[i] } : opt),
        });
        if (my !== running) return;            // もっと新しい変更が来ている
        sizes = r.sizes; sel = r.sel;
        if (!sel.includes(pg)) pg = sel[0];
        pageField.hidden = r.pages < 2;
        pagesMsg.textContent = r.bad ? "ページの書き方が読めないので、全部のページにしています（例：1-3, 5）"
          : `${r.pages}ページのうち ${sel.length}ページを、${sheet(opt).P.name}の紙 ${r.sheets}枚に印刷します`;
        const i0 = layout(sizes[sel[0]].w, sizes[sel[0]].h, sizes[sel[0]].own, { ...opt, size: "actual" });
        // 最初だけ：横長の書類なら「横」にしておく
        if (!touchedOrient) {
          touchedOrient = true;
          if (i0.dwMM > i0.dhMM * 1.05) { opt.orient = "land"; press(segOrient, "land"); r = null; return update(); }
        }
        const pn = paperName(i0.dwMM, i0.dhMM);
        meta.textContent = `元の大きさ ${Math.round(i0.dwMM)}×${Math.round(i0.dhMM)}mm` +
          (pn ? `（${pn}・${i0.dwMM > i0.dhMM ? "横" : "縦"}）` : "") + (isImg ? "・画像" : `・${r.pages}ページ`) +
          (item.locked ? "・保護付きPDF" : "");
        nav.hidden = sel.length < 2;
        navTxt.textContent = navLabel();
        show();
        const over = r.info.filter((x) => x.over).map((x) => x.page + 1);
        warn.hidden = !over.length;
        warn.textContent = over.length ? `${over.length === sel.length && sel.length > 1 ? "全" : over.join(", ")}ページ目は${sheet(opt).T.name}からはみ出します。はみ出た部分は切り落とされます。` : "";

        if (item.url) { URL.revokeObjectURL(item.url); tempUrls.delete(item.url); }
        const outName = f.name.replace(/\.(pdf|jpe?g|png|webp|gif|bmp)$/i, "") + TOOLS.placeOnB5.suffix + ".pdf";
        item.out = r.pdf;
        const blob = new Blob([r.pdf], { type: "application/pdf" });
        item.url = URL.createObjectURL(blob);
        tempUrls.add(item.url);
        r = null;
        saveButtons(btns, item.url, outName, blob);
        refreshMerge();
        status.remove();
      } catch (e) {
        status.className = "err";
        status.textContent = `変換できませんでした（${e.message}）`;
        if (!status.isConnected) box.append(status);
      }
    };

    // ページ切り替え（印刷するページだけを順に見る）
    const prev = el("button", "btn ghost", "‹ 前"), next = el("button", "btn ghost", "次 ›");
    prev.type = next.type = "button";
    const navTxt = el("span");
    nav.append(prev, navTxt, next);
    const navLabel = () => `${pg + 1}ページ目（${sel.indexOf(pg) + 1} / ${sel.length}）${per ? "・このページだけ変えられます" : ""}`;
    // ページごとの設定を画面のボタンに反映する
    const syncPageUI = () => {
      press(segSize, opt.size); press(segRot, String(opt.rotate)); press(segPos, opt.pos);
      range.value = num.value = clampPct(opt.percent);
    };
    const go = (d) => {
      if (!sel) return;
      if (per) pageOpt[pg] = pick(opt);
      pg = sel[(sel.indexOf(pg) + d + sel.length) % sel.length];
      if (per) { Object.assign(opt, pageOpt[pg]); syncPageUI(); }
      navTxt.textContent = navLabel();
      show();
    };
    pagesIn.addEventListener("input", () => { pagesTxt = pagesIn.value; later(); });
    perIn.addEventListener("change", () => {
      per = perIn.checked;
      pageOpt = {};
      // オンにした時点の設定を、全部のページの最初の設定にする
      if (per) for (let i = 0; i < (sizes ? sizes.length : 0); i++) pageOpt[i] = pick(opt);
      navTxt.textContent = navLabel();
      update();
    });
    prev.addEventListener("click", () => go(-1));
    next.addEventListener("click", () => go(1));

    segView.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      view = b.dataset.v; press(segView, view); show();
    });

    // ---- 設定ボタン ----
    set.addEventListener("click", (e) => {
      const b = e.target.closest(".seg button");
      if (!b) return;
      const g = b.parentElement;
      press(g, b.dataset.v);
      const key = g.dataset.name, v = b.dataset.v;
      opt[key] = key === "rotate" || key === "nup" ? Number(v) : v;
      if (key === "nup" && opt.pos === "free") opt.pos = "topleft";
      if (key === "orient") { touchedOrient = true; if (opt.pos === "free") opt.pos = "topleft"; }
      if (key === "size" && v === "custom") opt.percent = Number(range.value);
      show();
      update();
    });

    // 倍率を変える。(fx, fy)：その点（mm）を動かさずに拡大縮小する
    const setPct = (v, fx, fy) => {
      v = clampPct(v);
      const before = curLayout();
      opt.size = "custom"; opt.percent = v;
      if (fx !== undefined && before) {
        const u = (fx - before.left) / before.DW, w = (fy - before.top) / before.DH;
        const a = curLayout();
        opt.pos = "free"; opt.dx = fx - u * a.DW; opt.dy = fy - w * a.DH;
      }
      range.value = num.value = v;
      press(segSize, "custom");
      show();
    };
    range.addEventListener("input", () => { setPct(range.value); later(); });
    num.addEventListener("input", () => { if (num.value) { setPct(num.value); later(); } });
    frameBox.querySelector("input").addEventListener("change", (e) => { opt.frame = e.target.checked; show(); update(); });

    // 印刷する紙を変える
    paperSel.value = opt.paper;
    paperSel.addEventListener("change", () => { opt.paper = paperSel.value; tgtChanged(); });
    // 仕上がりの大きさを変える
    const tgtChanged = () => { if (opt.pos === "free") opt.pos = "topleft"; show(); later(); };
    tSel.addEventListener("change", () => {
      const before = target(opt);
      opt.tgt = tSel.value;
      if (opt.tgt === "custom") { opt.tw = before.w; opt.th = before.h; }   // 今の大きさから始める
      syncTgt(); tgtChanged();
      if (opt.tgt === "custom") tW.focus();
    });
    // 幅と高さはどちらが大きくてもよい（向きは「縦・横」で決める）
    const custIn = () => {
      const w = Number(tW.value) * unitK(), h = Number(tH.value) * unitK();
      if (!(w > 0 && h > 0)) return;
      opt.tw = w; opt.th = h;
      tgtChanged();
    };
    tW.addEventListener("input", custIn); tH.addEventListener("input", custIn);
    uSel.addEventListener("change", () => { tW.value = fmt(opt.tw); tH.value = fmt(opt.th); });
    syncTgt();

    // ---- よく使う設定 ----
    const pSel = pre.querySelector("select"), pName = pre.querySelector("input");
    const pDel = pre.querySelector('[data-a="del"]'), pSave = pre.querySelector('[data-a="save"]');
    const pMsg = pre.querySelector(".pmsg");
    let delArmed = false;
    const fillPresets = (pick) => {
      const keep = pick !== undefined ? pick : pSel.value;
      pSel.replaceChildren(new Option(loadPresets().length ? "保存した設定から選ぶ" : "（まだ保存した設定はありません）", ""));
      for (const p of loadPresets()) pSel.append(new Option(p.name, p.name));
      pSel.value = loadPresets().some((p) => p.name === keep) ? keep : "";
      pDel.hidden = !pSel.value; pDel.textContent = "削除"; delArmed = false;
    };
    const applyOpt = (o) => {
      Object.assign(opt, cleanOpt(o));
      touchedOrient = true;
      press(segOrient, opt.orient); press(segSize, opt.size); press(segRot, String(opt.rotate));
      press(segNup, String(opt.nup)); press(segColor, opt.color);
      frameBox.querySelector("input").checked = opt.frame;
      paperSel.value = opt.paper;
      syncTgt();
      range.value = num.value = opt.percent;
      show(); update();
    };
    fillPresets("");
    // 別の書類の欄で保存した設定も出るように、開くたびに読み直す
    pSel.addEventListener("pointerdown", () => fillPresets());
    pSel.addEventListener("focus", () => fillPresets());
    pSel.addEventListener("change", () => {
      const p = loadPresets().find((x) => x.name === pSel.value);
      pDel.hidden = !p; pDel.textContent = "削除"; delArmed = false;
      if (!p) return;
      pName.value = p.name;
      applyOpt(p.opt);
      pMsg.textContent = `「${p.name}」の設定にしました。`;
    });
    const doSave = () => {
      const name = pName.value.trim();
      if (!name) { pMsg.textContent = "設定の名前を入れてください。"; pName.focus(); return; }
      const list = loadPresets();
      const i = list.findIndex((x) => x.name === name);
      const entry = { name, opt: cleanOpt(opt) };
      if (i >= 0) list[i] = entry; else list.push(entry);
      if (!savePresets(list)) { pMsg.textContent = "保存できませんでした（この端末の保存が使えない設定になっています）。"; return; }
      fillPresets(name);
      pMsg.textContent = i >= 0 ? `「${name}」を今の設定で上書きしました。` : `「${name}」をこの端末に保存しました。次に開いたときも上の欄で選べます。`;
    };
    pSave.addEventListener("click", doSave);
    pName.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); doSave(); } });
    pDel.addEventListener("click", () => {
      const name = pSel.value;
      if (!name) return;
      if (!delArmed) { delArmed = true; pDel.textContent = "本当に削除"; pMsg.textContent = `もう一度押すと「${name}」を削除します。`; return; }
      savePresets(loadPresets().filter((x) => x.name !== name));
      fillPresets("");
      pMsg.textContent = `「${name}」を削除しました。`;
    });

    // 動かす。仕上がりの枠の端・真ん中の近くでは吸い付く
    const SNAP = 2;
    const snap = (v, size, full) => {
      for (const t of [0, (full - size) / 2, full - size]) if (Math.abs(v - t) < SNAP) return t;
      return v;
    };
    const moveTo = (left, top) => {
      const cur = curLayout();
      const { B } = sheet(opt);
      opt.pos = "free";
      opt.dx = snap(left, cur.DW, B.w);
      opt.dy = snap(top, cur.DH, B.h);
      show();
    };

    // ---- プレビューをさわって操作（マウス・指・ペン） ----
    const pts = new Map();
    let g0 = null;     // 操作を始めたときの状態
    const toMM = (e) => {
      const rc = cv.getBoundingClientRect();
      return { x: (e.clientX - rc.left) / k + vx, y: (e.clientY - rc.top) / k + vy };
    };
    const begin = () => {
      const cur = curLayout();
      const p = [...pts.values()];
      if (p.length === 1) g0 = { mode: "move", p: p[0], left: cur.left, top: cur.top };
      else if (p.length >= 2) {
        const [a, b] = p;
        g0 = { mode: "pinch", d: Math.hypot(a.x - b.x, a.y - b.y) || 1, pct: cur.s * 100,
          mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, left: cur.left, top: cur.top, DW: cur.DW, DH: cur.DH };
      }
    };
    // 四すみのつまみの上か（指はつかみやすいように広め）
    const cornerAt = (m, touch) => {
      if (!L) return null;
      const tol = (touch ? 20 : 10) / k;
      for (const [cx, cy] of CORNERS) {
        if (Math.abs(m.x - (L.left + cx * L.DW)) < tol && Math.abs(m.y - (L.top + cy * L.DH)) < tol) return [cx, cy];
      }
      return null;
    };
    const CURSOR = (c) => (c ? (c[0] === c[1] ? "nwse-resize" : "nesw-resize") : "");
    cv.addEventListener("pointerdown", (e) => {
      if (!L) return;
      cv.setPointerCapture(e.pointerId);
      const m = toMM(e);
      const cn = pts.size ? null : cornerAt(m, e.pointerType === "touch");
      pts.set(e.pointerId, m);
      stage.classList.add("grab");
      if (cn) {
        // つまんだ角の反対の角を動かさずに、比率そのままで大きさを変える
        g0 = { mode: "resize", cn, s: L.s, DW: L.DW, DH: L.DH,
          ax: L.left + (1 - cn[0]) * L.DW, ay: L.top + (1 - cn[1]) * L.DH };
      } else begin();
      e.preventDefault();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || !g0) {
        if (!pts.size && e.pointerType !== "touch") cv.style.cursor = CURSOR(cornerAt(toMM(e), false));
        return;
      }
      pts.set(e.pointerId, toMM(e));
      const p = [...pts.values()];
      if (g0.mode === "resize" && p.length === 1) {
        const f = Math.max((g0.cn[0] ? p[0].x - g0.ax : g0.ax - p[0].x) / g0.DW,
          (g0.cn[1] ? p[0].y - g0.ay : g0.ay - p[0].y) / g0.DH);
        const v = clampPct(g0.s * 100 * Math.max(0.01, f));
        opt.size = "custom"; opt.percent = v;
        range.value = num.value = v;
        press(segSize, "custom");
        const a = curLayout();
        opt.pos = "free";
        opt.dx = g0.cn[0] ? g0.ax : g0.ax - a.DW;
        opt.dy = g0.cn[1] ? g0.ay : g0.ay - a.DH;
        show();
      } else if (g0.mode === "move" && p.length === 1) {
        moveTo(g0.left + p[0].x - g0.p.x, g0.top + p[0].y - g0.p.y);
      } else if (g0.mode === "pinch" && p.length >= 2) {
        const [a, b] = p;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const v = clampPct(g0.pct * d / g0.d);
        opt.size = "custom"; opt.percent = v;
        range.value = num.value = v;
        press(segSize, "custom");
        const cur = curLayout();
        // 指の間にあった書類の点が、指の真ん中についてくる
        const u = (g0.mid.x - g0.left) / g0.DW, w = (g0.mid.y - g0.top) / g0.DH;
        opt.pos = "free"; opt.dx = mid.x - u * cur.DW; opt.dy = mid.y - w * cur.DH;
        show();
      }
    });
    const end = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size) begin();
      else { g0 = null; stage.classList.remove("grab"); later(); }
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("wheel", (e) => {
      if (!L) return;
      e.preventDefault();
      const m = toMM(e);
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      setPct(L.s * 100 * Math.exp(-dy * 0.0015), m.x, m.y);
      later();
    }, { passive: false });
    cv.addEventListener("keydown", (e) => {
      if (!L) return;
      const st = e.shiftKey ? 5 : 1;
      const mv = { ArrowLeft: [-st, 0], ArrowRight: [st, 0], ArrowUp: [0, -st], ArrowDown: [0, st] }[e.key];
      if (mv) { moveTo(L.left + mv[0], L.top + mv[1]); later(); e.preventDefault(); }
      else if (e.key === "+" || e.key === "=" || e.key === "-") {
        const cx = L.left + L.DW / 2, cy = L.top + L.DH / 2;
        setPct(L.s * 100 + (e.key === "-" ? -st : st), cx, cy); later(); e.preventDefault();
      }
    });

    await update();
  }
}

// ---- アプリとして入れる（ホーム画面・デスクトップに追加） ----
(function () {
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (standalone) return;                                   // もうアプリとして開いている
  const box = $("install"), btn = $("installBtn"), help = $("iosHelp");
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let ev = null;
  if (ios) {
    // iPhone・iPadは自動で入れる仕組みがないので、手順を見せる
    box.hidden = false;
    btn.textContent = "入れ方を見る";
    btn.addEventListener("click", () => { help.hidden = !help.hidden; });
    return;
  }
  // Chrome・Edge・Android：ボタンで入れられる
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); ev = e; box.hidden = false;
  });
  btn.addEventListener("click", async () => {
    if (!ev) return;
    ev.prompt();
    await ev.userChoice;
    ev = null; box.hidden = true;
  });
  window.addEventListener("appinstalled", () => { box.hidden = true; });
})();

// ---- 広告（Google AdSense）：公開しているWeb版でだけ読み込む。ソフト版・手元の確認では読み込まない ----
const AD_CLIENT = "ca-pub-4107621614420786";
if (location.hostname === "mr52n.github.io") {
  const s = document.createElement("script");
  s.async = true; s.crossOrigin = "anonymous";
  s.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + AD_CLIENT;
  document.head.append(s);
  $("adNote").hidden = false;
}

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js");
}
