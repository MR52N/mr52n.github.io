// B5→A4印刷 Web版
// 機能は TOOLS に1つずつ登録する（あとから機能を足せる作り）。
"use strict";

const MM = 72 / 25.4;              // 1mm = 2.835pt
const A4 = { w: 210 * MM, h: 297 * MM };

const TOOLS = {
  // B5などのPDFを、A4の左上に原寸で載せる
  b5ToA4: {
    suffix: "_A4印刷用",
    async run(bytes) {
      const { PDFDocument, degrees } = PDFLib;
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const out = await PDFDocument.create();
      const pages = src.getPages();
      const sizes = [];
      const tooBig = [];
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const { width: w, height: h } = p.getSize();
        const angle = ((p.getRotation().angle % 360) + 360) % 360;
        const page = out.addPage([A4.w, A4.h]);
        let opt;
        if (angle === 90) opt = { x: 0, y: A4.h, rotate: degrees(-90) };
        else if (angle === 180) opt = { x: w, y: A4.h, rotate: degrees(180) };
        else if (angle === 270) opt = { x: h, y: A4.h - w, rotate: degrees(90) };
        else opt = { x: 0, y: A4.h - h };
        // 白紙のページ（中身なし）は、そのまま白紙のA4にする
        if (p.node.Contents()) page.drawPage(await out.embedPage(p), opt);
        const shown = angle === 90 || angle === 270 ? { w: h, h: w } : { w, h };
        sizes.push(shown);
        if (shown.w > A4.w + 1 || shown.h > A4.h + 1) tooBig.push(i + 1);
      }
      const pdf = await out.save();
      const first = sizes[0];
      return {
        pdf,
        pages: pages.length,
        wMM: first.w / MM,
        hMM: first.h / MM,
        tooBig,
      };
    },
  },
};

// 情報漏洩対策：元のPDFはメモリ上で読むだけで、端末にもサーバーにも保存しない。
// 変換結果も、保存ボタン用の一時URLを「消去」・画面を閉じたときに破棄する。
const tempUrls = new Set();
function clearAll() {
  tempUrls.forEach((u) => URL.revokeObjectURL(u));
  tempUrls.clear();
  results.replaceChildren();
  $("clear").hidden = true;
}

const $ = (id) => document.getElementById(id);
const drop = $("drop"), input = $("file"), results = $("results");

$("pick").addEventListener("click", (e) => { e.stopPropagation(); input.click(); });
drop.addEventListener("click", () => input.click());
input.addEventListener("change", () => { handle([...input.files]); input.value = ""; });
["dragenter", "dragover"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add("over"); }));
["dragleave", "drop"].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
drop.addEventListener("drop", (e) => handle([...e.dataTransfer.files]));
$("clear").addEventListener("click", clearAll);
window.addEventListener("pagehide", clearAll);

async function handle(files) {
  for (const f of files) {
    const box = document.createElement("div");
    box.className = "res";
    box.innerHTML = `<div class="name"></div><div class="info">変換しています…</div>`;
    box.querySelector(".name").textContent = f.name;
    results.prepend(box);
    const info = box.querySelector(".info");
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      info.innerHTML = `<span class="err">PDFではないので変換できません。</span>`;
      continue;
    }
    try {
      let r = await TOOLS.b5ToA4.run(await f.arrayBuffer());
      const cutR = Math.max(0, 210 - r.wMM) / 10, cutB = Math.max(0, 297 - r.hMM) / 10;
      const outName = f.name.replace(/\.pdf$/i, "") + TOOLS.b5ToA4.suffix + ".pdf";
      const url = URL.createObjectURL(new Blob([r.pdf], { type: "application/pdf" }));
      tempUrls.add(url);
      $("clear").hidden = false;
      info.innerHTML =
        `元の大きさ ${r.wMM.toFixed(0)}×${r.hMM.toFixed(0)}mm・${r.pages}ページ<br>` +
        `切り落とすのは <b>右 ${cutR.toFixed(1)}cm・下 ${cutB.toFixed(1)}cm</b>` +
        (r.tooBig.length ? `<br><span class="err">${r.tooBig.join(", ")}ページ目はA4より大きいので、一部が切れます。</span>` : "");
      const a = document.createElement("a");
      a.href = url;
      a.download = outName;
      a.className = "btn";
      a.textContent = "保存する";
      box.appendChild(a);
      r = null;
    } catch (e) {
      info.innerHTML = `<span class="err">変換できませんでした（${e.message}）</span>`;
    }
  }
}

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js");
}
