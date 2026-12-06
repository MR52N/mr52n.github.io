// B5→A4印刷 Web版
// 書類（B5・B6・その他の大きさ）を、B5ノートに貼れるように、A4の紙の左上のB5の範囲に置いて印刷する。
// 機能は TOOLS に1つずつ登録する（あとから機能を足せる作り）。
"use strict";

const MM = 72 / 25.4;                       // 1mm = 2.835pt
const A4 = { w: 210, h: 297 };              // mm
const B5 = { w: 182, h: 257 };              // mm（A4の左上に置く）
const FIT_MARGIN = 5;                       // 「B5に合わせる」ときの余白(mm)。プリンターの印刷できない縁を避ける
const PCT_MIN = 10, PCT_MAX = 400;

const TOOLS = {
  placeOnB5: {
    suffix: "_A4印刷用",
    // opt: { size: "actual"|"fit"|"custom", percent, rotate: 0|90, pos: "topleft"|"center"|"free", dx, dy, frame }
    async run(bytes, opt) {
      const { PDFDocument, degrees, rgb } = PDFLib;
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const out = await PDFDocument.create();
      const pages = src.getPages();
      const info = [], sizes = [];
      for (const p of pages) {
        const { width: w, height: h } = p.getSize();            // pt
        const own = ((p.getRotation().angle % 360) + 360) % 360;
        sizes.push({ w, h, own });
        const L = layout(w, h, own, opt);
        const { r, s, left, top } = L;

        const page = out.addPage([A4.w * MM, A4.h * MM]);
        if (p.node.Contents()) {
          // 画像にせずPDFのまま置くので、拡大しても文字や線はくっきりのまま
          const emb = await out.embedPage(p);
          const X0 = left * MM, Ytop = (A4.h - top) * MM, sw = w * s, sh = h * s;
          let o;
          if (r === 90) o = { x: X0, y: Ytop, rotate: degrees(-90) };
          else if (r === 180) o = { x: X0 + sw, y: Ytop, rotate: degrees(180) };
          else if (r === 270) o = { x: X0 + sh, y: Ytop - sw, rotate: degrees(90) };
          else o = { x: X0, y: Ytop - sh };
          page.drawPage(emb, { ...o, xScale: s, yScale: s });
        }
        if (opt.frame) {
          page.drawRectangle({
            x: 0, y: (A4.h - B5.h) * MM, width: B5.w * MM, height: B5.h * MM,
            borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.4,
          });
        }
        info.push(L);
      }
      return { pdf: await out.save(), pages: pages.length, info, sizes };
    },
  },
};

// 1ページをどの大きさ・位置に置くかを計算する（プレビューと変換で共通）
// w, h: 元ページの大きさ(pt)  own: 元ページの回転  opt: 設定
function layout(w, h, own, opt) {
  const r = (own + opt.rotate) % 360;                        // 時計回りの回転
  const side = r === 90 || r === 270;
  const dwMM = (side ? h : w) / MM, dhMM = (side ? w : h) / MM;   // 見た目の大きさ(mm)
  const fitS = Math.min((B5.w - 2 * FIT_MARGIN) / dwMM, (B5.h - 2 * FIT_MARGIN) / dhMM);
  let s = 1;
  if (opt.size === "fit") s = fitS;
  else if (opt.size === "custom") s = clampPct(opt.percent) / 100;
  const DW = dwMM * s, DH = dhMM * s;                        // 置いたときの大きさ(mm)
  let left = 0, top = 0;
  if (opt.pos === "free") { left = opt.dx; top = opt.dy; }
  else if (opt.pos === "center" || opt.size === "fit") {
    left = Math.max(0, (B5.w - DW) / 2);
    top = Math.max(0, (B5.h - DH) / 2);
  }
  return { r, s, fitS, dwMM, dhMM, DW, DH, left, top,
    over: left < -0.5 || top < -0.5 || left + DW > B5.w + 0.5 || top + DH > B5.h + 0.5 };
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
    x.bytes = null;
    if (x.doc) { x.doc.destroy(); x.doc = null; }
    x.bmp = null;
  });
  live.clear();
  results.replaceChildren();
  $("clear").hidden = true;
}

const $ = (id) => document.getElementById(id);
const drop = $("drop"), input = $("file"), results = $("results");

drop.addEventListener("click", () => input.click());
input.addEventListener("change", () => { handle([...input.files]); input.value = ""; });
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => handle([...e.dataTransfer.files]));
$("clear").addEventListener("click", clearAll);
window.addEventListener("pagehide", clearAll);

const ICON = {
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z"/></svg>',
  save: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/></svg>',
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

const VIEW_PAD = 14;   // プレビューでA4の外側に見せる余白(mm)。はみ出た部分も見えるように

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

    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      status.className = "err"; status.textContent = "PDFではないので変換できません。";
      continue;
    }

    const item = { bytes: await f.arrayBuffer(), url: null, doc: null, bmp: null };
    live.add(item);
    const opt = { size: "actual", percent: 100, rotate: 0, pos: "topleft", dx: 0, dy: 0, frame: true };

    // 設定
    const set = el("div", "set");
    const rowSize = el("div", "field", '<div class="flabel">大きさ</div>');
    const segSize = seg("size", [["actual", "原寸"], ["fit", "B5に合わせる"], ["custom", "自由に"]], opt.size);
    const pct = el("div", "pct",
      `<input type="range" min="${PCT_MIN}" max="${PCT_MAX}" step="1" value="100" aria-label="倍率（スライダー）">` +
      `<input type="number" min="${PCT_MIN}" max="${PCT_MAX}" step="1" value="100" inputmode="numeric" aria-label="倍率"><span>%</span>`);
    const [range, num] = pct.querySelectorAll("input");
    rowSize.append(segSize, pct);
    const rowRot = el("div", "field", '<div class="flabel">向き</div>');
    rowRot.append(seg("rotate", [["0", "そのまま"], ["90", "90°回す"]], "0"));
    const rowPos = el("div", "field", '<div class="flabel">置く場所（プレビューをドラッグしても動かせます）</div>');
    const segPos = seg("pos", [["topleft", "B5の左上"], ["center", "B5の真ん中"]], opt.pos);
    rowPos.append(segPos);
    const rowFrame = el("label", "check", '<input type="checkbox" checked><span>B5の枠線を印刷する（切る目安）</span>');
    set.append(rowSize, rowRot, rowPos, rowFrame);

    // プレビュー（実物）
    const pv = el("div", "pv");
    const stage = el("div", "stage");
    const cv = document.createElement("canvas");
    cv.tabIndex = 0;
    cv.setAttribute("role", "img");
    cv.setAttribute("aria-label", "印刷プレビュー。ドラッグで移動、ピンチ・ホイールで拡大縮小、矢印キーで移動、＋−キーで拡大縮小");
    stage.append(cv);
    const hint = el("div", "hint", "ドラッグで移動・2本指（パソコンはホイール）で拡大縮小");
    const nav = el("div", "pnav");
    nav.hidden = true;
    const pvTxt = el("div", "pvtxt");
    pv.append(stage, hint, nav, pvTxt);
    const warn = el("div", "err"); warn.hidden = true;
    const btns = el("div", "row");
    box.append(set, pv, warn, btns);

    let sizes = null;          // 各ページの大きさ
    let pg = 0;                // プレビュー中のページ
    let L = null;              // プレビュー中のページの配置
    const curLayout = () => (sizes ? layout(sizes[pg].w, sizes[pg].h, sizes[pg].own, opt) : null);

    // ---- 描画 ----
    let k = 1;                 // 1mmあたりの画面上のpx（CSS px）
    const draw = () => {
      if (!L) return;
      const cssW = stage.clientWidth;
      if (!cssW) return;
      const VW = A4.w + VIEW_PAD * 2, VH = A4.h + VIEW_PAD * 2;
      k = cssW / VW;
      const cssH = VH * k;
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
        cv.width = Math.round(cssW * dpr); cv.height = Math.round(cssH * dpr);
        cv.style.height = cssH + "px";
      }
      const c = cv.getContext("2d");
      c.setTransform(dpr * k, 0, 0, dpr * k, dpr * k * VIEW_PAD, dpr * k * VIEW_PAD);   // 単位をmmに
      c.clearRect(-VIEW_PAD, -VIEW_PAD, VW, VH);
      c.fillStyle = "#dfe4ea"; c.fillRect(-VIEW_PAD, -VIEW_PAD, VW, VH);       // 紙の外
      c.fillStyle = "#f6dcd9"; c.fillRect(0, 0, A4.w, A4.h);                    // A4（切り落とす部分）
      c.fillStyle = "#fff"; c.fillRect(0, 0, B5.w, B5.h);                       // B5

      // 書類（紙の外にはみ出た部分は薄く表示）
      const drawDoc = () => {
        if (item.bmp && item.bmp.pg === pg && item.bmp.r === L.r) c.drawImage(item.bmp.cv, L.left, L.top, L.DW, L.DH);
        else { c.fillStyle = "#cfe0f3"; c.fillRect(L.left, L.top, L.DW, L.DH); }
      };
      c.save(); c.globalAlpha = 0.35; drawDoc(); c.restore();
      c.save(); c.beginPath(); c.rect(0, 0, A4.w, A4.h); c.clip(); drawDoc(); c.restore();
      c.strokeStyle = "#2c5282"; c.lineWidth = 0.5; c.setLineDash([]);
      c.strokeRect(L.left, L.top, L.DW, L.DH);

      // 切る部分を斜線で（B5の外・A4の中）
      c.save();
      c.beginPath(); c.rect(0, 0, A4.w, A4.h); c.rect(B5.w, 0, -B5.w, B5.h); c.clip("evenodd");
      c.fillStyle = "rgba(179,38,30,.10)"; c.fillRect(0, 0, A4.w, A4.h);
      c.restore();

      c.strokeStyle = "#1f3a5f"; c.lineWidth = 0.7; c.setLineDash([3, 2]);
      c.strokeRect(0, 0, B5.w, B5.h);
      c.setLineDash([]); c.strokeStyle = "#b3261e"; c.lineWidth = 0.4;
      c.strokeRect(0, 0, A4.w, A4.h);
      c.font = "700 5px sans-serif"; c.textAlign = "right";
      c.fillStyle = "#1f3a5f"; c.fillText("B5", B5.w - 2, B5.h - 2);
      c.fillStyle = "#b3261e"; c.fillText("A4", A4.w - 2, A4.h - 2);

      needRender(dpr);
    };

    // ---- pdf.jsでページを画像にする（プレビュー専用。保存するPDFは画像にしない） ----
    let rendering = false, again = false;
    const needRender = (dpr) => {
      if (!L) return;
      const want = Math.min(2400, Math.max(400, L.DW * k * dpr));
      const b = item.bmp;
      if (b && b.pg === pg && b.r === L.r && (b.cv.width >= want * 0.8 || b.cv.width >= 2400)) return;
      if (rendering) { again = true; return; }
      rendering = true;
      (async () => {
        try {
          const pdfjs = await loadPdfjs();
          if (!item.doc) {
            if (!item.bytes) return;
            // 元データのコピーを渡す（pdf.jsは渡したデータを使い切るため）
            item.doc = await pdfjs.getDocument({ data: new Uint8Array(item.bytes.slice(0)), isEvalSupported: false }).promise;
          }
          const page = await item.doc.getPage(pg + 1);
          const r = L.r, thePg = pg;
          const vp1 = page.getViewport({ scale: 1, rotation: r });
          const vp = page.getViewport({ scale: want / vp1.width, rotation: r });
          const off = document.createElement("canvas");
          off.width = Math.ceil(vp.width); off.height = Math.ceil(vp.height);
          const oc = off.getContext("2d");
          oc.fillStyle = "#fff"; oc.fillRect(0, 0, off.width, off.height);
          await page.render({ canvasContext: oc, viewport: vp }).promise;
          page.cleanup();
          if (item.bytes) item.bmp = { cv: off, pg: thePg, r };
        } catch (e) {
          hint.textContent = "このPDFは中身のプレビューを表示できません（保存するPDFには影響ありません）";
        } finally {
          rendering = false;
          if (item.bytes) { if (again) { again = false; } draw(); }
        }
      })();
    };
    new ResizeObserver(() => draw()).observe(stage);

    // ---- 数字・図を即座に更新 ----
    const show = () => {
      L = curLayout();
      if (!L) return;
      pvTxt.innerHTML = `<div><div class="lbl">印刷すると</div>
        <div class="big">${Math.round(L.DW)}×${Math.round(L.DH)}mm（${Math.round(L.s * 100)}%）</div></div>
        <div><div class="lbl">B5にするには</div>
        <div class="big">右 2.8cm・下 4.0cm を切る</div></div>`;
      if (opt.size !== "custom") { range.value = num.value = Math.round(L.s * 100); }
      press(segPos, opt.pos);
      segPos.style.opacity = opt.size === "fit" && opt.pos !== "free" ? ".45" : "";
      draw();
    };

    let timer = 0;
    const later = () => { clearTimeout(timer); timer = setTimeout(update, 300); };

    const update = async () => {
      try {
        let r = await TOOLS.placeOnB5.run(item.bytes, opt);
        sizes = r.sizes;
        if (pg >= sizes.length) pg = 0;
        const i0 = r.info[0];
        meta.textContent = `元の大きさ ${Math.round(i0.dwMM)}×${Math.round(i0.dhMM)}mm・${r.pages}ページ`;
        nav.hidden = r.pages < 2;
        navTxt.textContent = `${pg + 1} / ${r.pages}ページ`;
        show();
        const over = r.info.map((x, n) => (x.over ? n + 1 : 0)).filter(Boolean);
        warn.hidden = !over.length;
        warn.textContent = over.length ? `${over.length === r.pages && r.pages > 1 ? "全" : over.join(", ")}ページ目はB5からはみ出します。はみ出た部分は切り落とされます。` : "";

        if (item.url) { URL.revokeObjectURL(item.url); tempUrls.delete(item.url); }
        const outName = f.name.replace(/\.pdf$/i, "") + TOOLS.placeOnB5.suffix + ".pdf";
        const blob = new Blob([r.pdf], { type: "application/pdf" });
        item.url = URL.createObjectURL(blob);
        tempUrls.add(item.url);
        r = null;

        btns.replaceChildren();
        const a = el("a", "btn primary", ICON.save + "<span>保存する</span>");
        a.href = item.url; a.download = outName;
        btns.append(a);
        const outFile = new File([blob], outName, { type: "application/pdf" });
        if (navigator.canShare && navigator.canShare({ files: [outFile] })) {
          const sh = el("button", "btn secondary", ICON.share + "<span>共有・印刷</span>");
          sh.type = "button";
          sh.addEventListener("click", () => navigator.share({ files: [outFile] }).catch(() => {}));
          btns.append(sh);
        }
        status.remove();
      } catch (e) {
        status.className = "err";
        status.textContent = `変換できませんでした（${e.message}）`;
        if (!status.isConnected) box.append(status);
      }
    };

    // ページ切り替え（プレビューだけ。設定は全ページ共通）
    const prev = el("button", "btn ghost", "‹ 前"), next = el("button", "btn ghost", "次 ›");
    prev.type = next.type = "button";
    const navTxt = el("span");
    nav.append(prev, navTxt, next);
    const go = (d) => {
      if (!sizes) return;
      pg = (pg + d + sizes.length) % sizes.length;
      navTxt.textContent = `${pg + 1} / ${sizes.length}ページ`;
      show();
    };
    prev.addEventListener("click", () => go(-1));
    next.addEventListener("click", () => go(1));

    // ---- 設定ボタン ----
    set.addEventListener("click", (e) => {
      const b = e.target.closest(".seg button");
      if (!b) return;
      const g = b.parentElement;
      press(g, b.dataset.v);
      const key = g.dataset.name, v = b.dataset.v;
      opt[key] = key === "rotate" ? Number(v) : v;
      if (key === "size" && v === "custom") opt.percent = Number(range.value);
      show();
      update();
    });

    // 倍率を変える。(fx, fy)：その点（mm）を動かさずに拡大縮小する
    const setPct = (v, fx, fy) => {
      v = clampPct(v);
      const before = curLayout();
      if (fx !== undefined && before) {
        const u = (fx - before.left) / before.DW, w = (fy - before.top) / before.DH;
        opt.size = "custom"; opt.percent = v;
        const a = curLayout();
        opt.pos = "free"; opt.dx = fx - u * a.DW; opt.dy = fy - w * a.DH;
      } else {
        opt.size = "custom"; opt.percent = v;
      }
      range.value = num.value = v;
      press(segSize, "custom");
      show();
    };
    range.addEventListener("input", () => { setPct(range.value); later(); });
    num.addEventListener("input", () => { if (num.value) { setPct(num.value); later(); } });
    rowFrame.querySelector("input").addEventListener("change", (e) => { opt.frame = e.target.checked; update(); });

    // 動かす。B5の端・真ん中の近くでは吸い付く
    const SNAP = 2;
    const snap = (v, size, full) => {
      for (const t of [0, (full - size) / 2, full - size]) if (Math.abs(v - t) < SNAP) return t;
      return v;
    };
    const moveTo = (left, top) => {
      const cur = curLayout();
      opt.pos = "free";
      opt.dx = snap(left, cur.DW, B5.w);
      opt.dy = snap(top, cur.DH, B5.h);
      show();
    };

    // ---- プレビューをさわって操作（マウス・指・ペン） ----
    const pts = new Map();
    let g0 = null;     // 操作を始めたときの状態
    const toMM = (e) => {
      const rc = cv.getBoundingClientRect();
      return { x: (e.clientX - rc.left) / k - VIEW_PAD, y: (e.clientY - rc.top) / k - VIEW_PAD };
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
    cv.addEventListener("pointerdown", (e) => {
      if (!L) return;
      cv.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, toMM(e));
      stage.classList.add("grab");
      begin();
      e.preventDefault();
    });
    cv.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || !g0) return;
      pts.set(e.pointerId, toMM(e));
      const p = [...pts.values()];
      if (g0.mode === "move" && p.length === 1) {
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

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js");
}
