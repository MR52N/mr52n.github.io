// 明るい／ダークの切り替え。選んだ方だけをこの端末に覚える（PDFとは無関係の設定のみ）
"use strict";
(function () {
  const KEY = "b5toa4-theme";
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* 使えない環境ではそのまま */ }
  const sys = window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  const apply = (t) => {
    root.dataset.theme = t;
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.content = t === "dark" ? "#12161c" : "#1f3a5f";
    const b = document.getElementById("theme");
    if (b) b.setAttribute("aria-checked", String(t === "dark"));
  };
  apply(saved === "dark" || saved === "light" ? saved : sys);   // 最初は端末の設定に合わせる
  document.addEventListener("DOMContentLoaded", () => {
    const b = document.getElementById("theme");
    apply(root.dataset.theme);
    if (!b) return;                       // 切り替えボタンがないページ（プライバシーポリシーなど）
    b.addEventListener("click", () => {
      const t = root.dataset.theme === "dark" ? "light" : "dark";
      apply(t);
      try { localStorage.setItem(KEY, t); } catch (e) { /* 保存できなくても切り替えは効く */ }
    });
  });
})();
