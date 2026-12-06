// B5→A4印刷 Web版
// 書類（B5・B6など）を、B5ノートに貼れるように、A4の紙の左上のB5の範囲に置いて印刷する。
// 機能は TOOLS に1つずつ登録する（あとから機能を足せる作り）。
"use strict";

const MM = 72 / 25.4;                       // 1mm = 2.835pt
const A4 = { w: 210, h: 297 };              // mm
const B5 = { w: 182, h: 257 };              // mm（A4の左上に置く）
const FIT_MARGIN = 5;                       // 「B5に合わせる」ときの余白(mm)。プリンターの印刷できない縁を避ける

const TOOLS = {
  placeOnB5: {
    suffix: "_A4印刷用",
    // opt: { size: "actual" | "fit" | "custom", percent, rotate: 0 | 90, pos: "topleft" | "center", frame: bool }
    async run(bytes, opt) {
      const { PDFDocument, degrees, rgb } = PDFLib;
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const out = await PDFDocument.create();
      const pages = src.getPages();
      const info = [];
      let first = null;
      for (const p of pages) {
        const { width: w, height: h } = p.getSize();            // pt
        const own = ((p.getRotation().angle % 360) + 360) % 360;
        if (!first) first = { w, h, own };
        const L = layout(w, h, own, opt);
        const { r, s, left, top } = L;

        const page = out.addPage([A4.w * MM, A4.h * MM]);
        if (p.node.Contents()) {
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
      return { pdf: await out.save(), pages: pages.length, info, first };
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
  else if (opt.size === "custom") s = Math.max(10, Math.min(400, opt.percent || 100)) / 100;
  const DW = dwMM * s, DH = dhMM * s;                        // 置いたときの大きさ(mm)
  let left = 0, top = 0;
  if (opt.pos === "center" || opt.size === "fit") {
    left = Math.max(0, (B5.w - DW) / 2);
    top = Math.max(0, (B5.h - DH) / 2);
  }
  return { r, s, fitS, dwMM, dhMM, DW, DH, left, top,
    over: left + DW > B5.w + 0.5 || top + DH > B5.h + 0.5 };
}

// 情報漏洩対策：元のPDFはメモリ上で読むだけで、端末にもサーバーにも保存しない。
// 変換結果も、「消去」・画面を閉じたときに破棄する。
const tempUrls = new Set();
const live = new Set();          // 表示中の結果（元データを持つ）
function clearAll() {
  tempUrls.forEach((u) => URL.revokeObjectURL(u));
  tempUrls.clear();
  live.forEach((x) => { x.bytes = null; });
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

// A4の紙・B5の範囲・書類の位置を図で見せる
function preview(i) {
  const s = 1, W = A4.w, H = A4.h;
  const ox = i.left, oy = i.top;
  return `<svg viewBox="-2 -2 ${W + 4} ${H + 4}" role="img" aria-label="印刷の配置">
    <rect x="0" y="0" width="${W}" height="${H}" fill="#f6dcd9" stroke="#b3261e" stroke-width="1"/>
    <rect x="0" y="0" width="${B5.w}" height="${B5.h}" fill="#fff"/>
    <rect x="${ox}" y="${oy}" width="${i.DW}" height="${i.DH}" fill="#cfe0f3" stroke="#2c5282" stroke-width="1.5"/>
    <text x="${ox + i.DW / 2}" y="${oy + i.DH / 2}" text-anchor="middle" dominant-baseline="middle" font-size="${Math.max(10, Math.min(22, i.DW / 6))}" font-weight="700" fill="#1f3a5f">書類</text>
    <rect x="0" y="0" width="${B5.w}" height="${B5.h}" fill="none" stroke="#1f3a5f" stroke-width="2" stroke-dasharray="6 4"/>
    <text x="${B5.w - 4}" y="${B5.h - 6}" text-anchor="end" font-size="13" fill="#1f3a5f">B5</text>
    <text x="${W - 4}" y="${H - 6}" text-anchor="end" font-size="13" fill="#b3261e">A4</text>
  </svg>`;
}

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

    const item = { bytes: await f.arrayBuffer(), url: null };
    live.add(item);
    const opt = { size: "actual", percent: 100, rotate: 0, pos: "topleft", frame: true };

    // 設定
    const set = el("div", "set");
    const rowSize = el("div", "field", '<div class="flabel">大きさ</div>');
    const segSize = seg("size", [["actual", "原寸"], ["fit", "B5に合わせる"], ["custom", "自由に"]], opt.size);
    const pct = el("div", "pct",
      '<input type="range" min="10" max="400" step="1" value="100" aria-label="倍率（スライダー）">' +
      '<input type="number" min="10" max="400" step="1" value="100" inputmode="numeric" aria-label="倍率"><span>%</span>');
    const [range, num] = pct.querySelectorAll("input");
    rowSize.append(segSize, pct);
    const rowRot = el("div", "field", '<div class="flabel">向き</div>');
    rowRot.append(seg("rotate", [["0", "そのまま"], ["90", "90°回す"]], "0"));
    const rowPos = el("div", "field", '<div class="flabel">置く場所</div>');
    const segPos = seg("pos", [["topleft", "B5の左上"], ["center", "B5の真ん中"]], opt.pos);
    rowPos.append(segPos);
    const rowFrame = el("label", "check", '<input type="checkbox" checked><span>B5の枠線を印刷する（切る目安）</span>');
    set.append(rowSize, rowRot, rowPos, rowFrame);

    const pv = el("div", "pv");
    const fig = el("div", "fig");
    const pvTxt = el("div", "pvtxt");
    pv.append(fig, pvTxt);
    const warn = el("div", "err"); warn.hidden = true;
    const btns = el("div", "row");
    box.append(set, pv, warn, btns);

    // 図と数字だけを即座に更新（スライダーを動かしている間）
    let first = null;
    const show = (L) => {
      fig.innerHTML = preview(L);
      pvTxt.innerHTML = `<div class="lbl">印刷すると</div>
        <div class="big">${Math.round(L.DW)}×${Math.round(L.DH)}mm（${Math.round(L.s * 100)}%）</div>
        <div class="lbl" style="margin-top:8px">B5にするには</div>
        <div class="big">右 2.8cm・下 4.0cm を切る</div>`;
      if (opt.size !== "custom") { range.value = num.value = Math.round(L.s * 100); }
      segPos.style.opacity = opt.size === "fit" ? ".45" : "";
    };
    let timer = 0;
    const later = () => { clearTimeout(timer); timer = setTimeout(update, 300); };

    const update = async () => {
      try {
        let r = await TOOLS.placeOnB5.run(item.bytes, opt);
        first = r.first;
        const i0 = r.info[0];
        meta.textContent = `元の大きさ ${Math.round(i0.dwMM)}×${Math.round(i0.dhMM)}mm・${r.pages}ページ`;
        show(i0);
        const over = r.info.map((x, k) => (x.over ? k + 1 : 0)).filter(Boolean);
        warn.hidden = !over.length;
        warn.textContent = over.length ? `${over.join(", ")}ページ目はB5からはみ出します。「B5に合わせる」か倍率を下げてください。` : "";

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

    set.addEventListener("click", (e) => {
      const b = e.target.closest(".seg button");
      if (!b) return;
      const g = b.parentElement;
      g.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      const k = g.dataset.name, v = b.dataset.v;
      opt[k] = k === "rotate" ? Number(v) : v;
      if (k === "size" && v === "custom") opt.percent = Number(range.value);
      update();
    });
    const onPct = (v) => {
      v = Math.max(10, Math.min(400, Math.round(Number(v) || 100)));
      opt.size = "custom"; opt.percent = v;
      segSize.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.v === "custom")));
      if (first) show(layout(first.w, first.h, first.own, opt));
      later();
    };
    range.addEventListener("input", () => { num.value = range.value; onPct(range.value); });
    num.addEventListener("input", () => { if (num.value) { range.value = num.value; onPct(num.value); } });
    rowFrame.querySelector("input").addEventListener("change", (e) => { opt.frame = e.target.checked; update(); });

    await update();
  }
}

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js");
}
