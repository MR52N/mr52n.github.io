// 保護（暗号化）されたPDFを、この端末の中だけで読めるようにする。
// 大学の配布PDFなどに多い「開くのにパスワードは要らないが、編集などが制限されたPDF」が対象。
// 開くのにパスワードが必要なPDFは、正しいパスワード（開く用・権限用のどちらでも）を入れれば読める。
// 対応：RC4（40・128bit）、AES-128、AES-256（PDF 2.0）
"use strict";

const PDFDecrypt = (() => {
  const L = PDFLib;
  const enc = new TextEncoder();
  const PAD = new Uint8Array([0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41, 0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
    0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80, 0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a]);

  const cat = (...a) => {
    const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n);
    let p = 0; for (const x of a) { o.set(x, p); p += x.length; }
    return o;
  };
  const eq = (a, b, n) => { for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false; return true; };

  // ---- MD5 ----
  const MK = new Int32Array(64).map((_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0);
  const MS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  function md5(data) {
    const n = data.length, len = Math.ceil((n + 9) / 64) * 64;
    const buf = new Uint8Array(len); buf.set(data); buf[n] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(len - 8, (n * 8) >>> 0, true);
    dv.setUint32(len - 4, Math.floor(n / 0x20000000), true);
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    const M = new Int32Array(16);
    for (let off = 0; off < len; off += 64) {
      for (let j = 0; j < 16; j++) M[j] = dv.getInt32(off + j * 4, true);
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        const s = MS[(i >> 4) * 4 + (i % 4)];
        const x = (A + F + MK[i] + M[g]) | 0;
        A = D; D = C; C = B;
        B = (B + ((x << s) | (x >>> (32 - s)))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16), ov = new DataView(out.buffer);
    ov.setInt32(0, a0, true); ov.setInt32(4, b0, true); ov.setInt32(8, c0, true); ov.setInt32(12, d0, true);
    return out;
  }

  // ---- RC4 ----
  function rc4(key, data) {
    const s = new Uint8Array(256);
    for (let i = 0; i < 256; i++) s[i] = i;
    for (let i = 0, j = 0; i < 256; i++) {
      j = (j + s[i] + key[i % key.length]) & 255;
      const t = s[i]; s[i] = s[j]; s[j] = t;
    }
    const out = new Uint8Array(data.length);
    for (let k = 0, i = 0, j = 0; k < data.length; k++) {
      i = (i + 1) & 255; j = (j + s[i]) & 255;
      const t = s[i]; s[i] = s[j]; s[j] = t;
      out[k] = data[k] ^ s[(s[i] + s[j]) & 255];
    }
    return out;
  }

  // ---- AES（ブラウザ内蔵の暗号機能を使う） ----
  const subtle = crypto.subtle;
  const keyCache = new Map();
  async function aesKey(raw) {
    const id = Array.from(raw).join(",");
    if (!keyCache.has(id)) keyCache.set(id, await subtle.importKey("raw", raw, "AES-CBC", false, ["encrypt", "decrypt"]));
    return keyCache.get(id);
  }
  async function aesEncNoPad(raw, iv, data) {
    const ct = new Uint8Array(await subtle.encrypt({ name: "AES-CBC", iv }, await aesKey(raw), data));
    return ct.subarray(0, data.length);           // 最後に付く詰め物のブロックを捨てる
  }
  async function aesDecNoPad(raw, iv, ct) {
    // 詰め物のない暗号文：正しい詰め物ブロックを作って足してから解く
    const last = ct.subarray(ct.length - 16);
    const padBlock = new Uint8Array(16).map((_, i) => 16 ^ last[i]);
    const extra = await aesEncNoPad(raw, new Uint8Array(16), padBlock);
    return new Uint8Array(await subtle.decrypt({ name: "AES-CBC", iv }, await aesKey(raw), cat(ct, extra)));
  }
  async function aesDec(raw, data) {
    if (data.length < 32 || data.length % 16) return new Uint8Array(0);
    const iv = data.subarray(0, 16), ct = data.subarray(16);
    try {
      return new Uint8Array(await subtle.decrypt({ name: "AES-CBC", iv }, await aesKey(raw), ct));
    } catch (e) {
      return aesDecNoPad(raw, iv, ct);            // 詰め物が壊れているPDFもある
    }
  }
  const sha = async (alg, d) => new Uint8Array(await subtle.digest(alg, d));

  // PDF 2.0（AES-256）のパスワードの計算
  async function hash2B(pw, salt, udata) {
    let K = await sha("SHA-256", cat(pw, salt, udata));
    let E = new Uint8Array(0);
    for (let i = 0; i < 64 || E[E.length - 1] > i - 32; i++) {
      const one = cat(pw, K, udata), K1 = new Uint8Array(one.length * 64);
      for (let j = 0; j < 64; j++) K1.set(one, j * one.length);
      E = await aesEncNoPad(K.subarray(0, 16), K.subarray(16, 32), K1);
      let sum = 0; for (let j = 0; j < 16; j++) sum += E[j];
      K = await sha(["SHA-256", "SHA-384", "SHA-512"][sum % 3], E);
    }
    return K.subarray(0, 32);
  }

  const bytesOf = (o) => (o && o.asBytes ? o.asBytes() : new Uint8Array(0));
  const num = (o, d) => (o instanceof L.PDFNumber ? o.asNumber() : d);

  // 暗号の鍵を求める（パスワードなしで開けるPDFだけ）
  async function makeKey(E, id0, password) {
    const V = num(E.lookup(L.PDFName.of("V")), 0);
    const R = num(E.lookup(L.PDFName.of("R")), 2);
    const O = bytesOf(E.lookup(L.PDFName.of("O"))), U = bytesOf(E.lookup(L.PDFName.of("U")));
    let stm = "rc4", str = "rc4";
    if (V === 4 || V === 5) {
      const CF = E.lookup(L.PDFName.of("CF"));
      const method = (nm) => {
        if (!nm || nm.asString() === "/Identity") return "none";
        const f = CF && CF.lookup(nm);
        const cfm = f && f.lookup(L.PDFName.of("CFM"));
        const s = cfm ? cfm.asString() : "/None";
        return s === "/AESV2" ? "aes" : s === "/AESV3" ? "aes256" : s === "/V2" ? "rc4" : "none";
      };
      stm = method(E.lookup(L.PDFName.of("StmF")));
      str = method(E.lookup(L.PDFName.of("StrF")));
    }
    const encMetaObj = E.lookup(L.PDFName.of("EncryptMetadata"));
    const encMeta = !(encMetaObj instanceof L.PDFBool) || encMetaObj.asBoolean();

    const z = new Uint8Array(0);
    if (R >= 5) {
      // AES-256：パスワードはUTF-8。開く用（ユーザー）と、権限用（オーナー）の両方を試す
      const p = enc.encode(password.normalize("NFKC")).subarray(0, 127);
      const H = (pw, salt, ud) => (R === 5 ? sha("SHA-256", cat(pw, salt, ud)) : hash2B(pw, salt, ud));
      const U48 = U.subarray(0, 48), iv0 = new Uint8Array(16);
      if (eq(await H(p, U.subarray(32, 40), z), U, 32)) {
        const UE = bytesOf(E.lookup(L.PDFName.of("UE")));
        const key = await aesDecNoPad(await H(p, U.subarray(40, 48), z), iv0, UE.subarray(0, 32));
        return { key, stm, str, encMeta, perObject: false };
      }
      if (p.length && eq(await H(p, O.subarray(32, 40), U48), O, 32)) {
        const OE = bytesOf(E.lookup(L.PDFName.of("OE")));
        const key = await aesDecNoPad(await H(p, O.subarray(40, 48), U48), iv0, OE.subarray(0, 32));
        return { key, stm, str, encMeta, perObject: false };
      }
      throw new Error(password ? "WRONG_PASSWORD" : "NEED_PASSWORD");
    }

    let n = R === 2 ? 5 : num(E.lookup(L.PDFName.of("Length")), 40) / 8;
    if (stm === "aes" || str === "aes") n = 16;
    const P = new Uint8Array(4);
    new DataView(P.buffer).setInt32(0, num(E.lookup(L.PDFName.of("P")), 0), true);
    // パスワードを32バイトにそろえる（足りない分は決まった並びで埋める）
    const padPw = (s) => {
      const b = new Uint8Array(Array.from(s, (c) => c.charCodeAt(0) & 255)).subarray(0, 32);
      return cat(b, PAD.subarray(0, 32 - b.length));
    };
    const keyFor = (pp) => {
      let h = md5(cat(pp, O.subarray(0, 32), P, id0, R >= 4 && !encMeta ? new Uint8Array([255, 255, 255, 255]) : z));
      if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h.subarray(0, n));
      return h.slice(0, n);
    };
    const check = (key) => {
      if (R === 2) return eq(rc4(key, PAD), U, 32);
      let x = rc4(key, md5(cat(PAD, id0)));
      for (let i = 1; i <= 19; i++) x = rc4(key.map((b) => b ^ i), x);
      return eq(x, U, 16);
    };
    // 1. 開く用のパスワードとして試す
    let key = keyFor(padPw(password));
    if (check(key)) return { key, stm, str, encMeta, perObject: true };
    // 2. 権限用（オーナー）のパスワードとして試す：そこから開く用のパスワードを取り出す
    if (password) {
      let h = md5(padPw(password));
      if (R >= 3) for (let i = 0; i < 50; i++) h = md5(h);
      const ok = h.slice(0, n);
      let up = O.subarray(0, 32);
      if (R === 2) up = rc4(ok, up);
      else for (let i = 19; i >= 0; i--) up = rc4(ok.map((b) => b ^ i), up);
      key = keyFor(up);
      if (check(key)) return { key, stm, str, encMeta, perObject: true };
    }
    throw new Error(password ? "WRONG_PASSWORD" : "NEED_PASSWORD");
  }

  function objKey(K, ref, aes) {
    const g = ref.generationNumber, o = ref.objectNumber;
    const ext = new Uint8Array([o & 255, (o >> 8) & 255, (o >> 16) & 255, g & 255, (g >> 8) & 255]);
    const h = md5(cat(K.key, ext, aes ? new Uint8Array([0x73, 0x41, 0x6c, 0x54]) : new Uint8Array(0)));
    return h.subarray(0, Math.min(K.key.length + 5, 16));
  }
  async function dec(K, method, ref, data) {
    if (method === "none") return data;
    if (method === "aes256") return aesDec(K.key, data);
    const k = objKey(K, ref, method === "aes");
    return method === "aes" ? aesDec(k, data) : rc4(k, data);
  }
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

  async function walk(K, o, ref) {
    if (o instanceof L.PDFString || o instanceof L.PDFHexString) {
      return L.PDFHexString.of(hex(await dec(K, K.str, ref, o.asBytes())));
    }
    if (o instanceof L.PDFDict) {
      for (const [k, v] of o.entries()) { const nv = await walk(K, v, ref); if (nv !== v) o.set(k, nv); }
    } else if (o instanceof L.PDFArray) {
      for (let i = 0; i < o.size(); i++) { const v = o.get(i), nv = await walk(K, v, ref); if (nv !== v) o.set(i, nv); }
    } else if (o instanceof L.PDFRawStream) {
      await walk(K, o.dict, ref);
      const type = o.dict.lookup(L.PDFName.of("Type"));
      const t = type ? type.asString() : "";
      if (t === "/XRef") return o;                                 // 目次の部分は暗号化されていない
      if (t === "/Metadata" && !K.encMeta) return o;
      o.contents = await dec(K, K.stm, ref, o.contents);
    }
    return o;
  }

  // bytes：元のPDF。保護されていなければそのまま返す。保護されていれば解除したPDFを返す（端末の中だけ）
  // password：開く用か権限用のパスワード（なければ空のまま試す）。どこにも保存しない
  async function unlock(bytes, password = "") {
    const OSP = L.PDFObjectStreamParser, orig = OSP.forStream;
    const PP = L.PDFParser.prototype, origHead = PP.parseIndirectObjectHeader;
    const held = [];
    let lastRef = null;
    // 中身をまとめた部分（オブジェクトストリーム）は、鍵が分かってから読む。
    // 解くのに番号が要るので、直前に読んだオブジェクト番号を覚えておく
    PP.parseIndirectObjectHeader = function () { lastRef = origHead.call(this); return lastRef; };
    OSP.forStream = function (raw) { held.push({ raw, ref: lastRef }); return { parseIntoContext: async () => {} }; };
    let doc;
    try {
      doc = await L.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    } finally {
      OSP.forStream = orig;
      PP.parseIndirectObjectHeader = origHead;
    }
    const ctx = doc.context;
    const encRef = ctx.trailerInfo.Encrypt;
    if (!encRef) return { bytes, encrypted: false };     // 保護なし：元のまま使う
    const E = ctx.lookup(encRef);
    const filter = E.lookup(L.PDFName.of("Filter"));
    if (!filter || filter.asString() !== "/Standard") throw new Error("UNSUPPORTED");
    const idArr = ctx.lookup(ctx.trailerInfo.ID);
    const id0 = idArr instanceof L.PDFArray ? bytesOf(idArr.lookup(0)) : new Uint8Array(0);
    const K = await makeKey(E, id0, password);

    const skip = encRef instanceof L.PDFRef ? encRef : null;
    for (const [ref, obj] of ctx.enumerateIndirectObjects()) {
      if (skip && ref === skip) continue;
      await walk(K, obj, ref);
    }
    // 解いたオブジェクトストリームを読む（あとから直したオブジェクトは上書きしない）
    const assign = ctx.assign.bind(ctx);
    ctx.assign = (ref, o) => { if (!ctx.lookup(ref)) assign(ref, o); };
    try {
      for (const { raw, ref } of held) {
        raw.contents = await dec(K, K.stm, ref, raw.contents);
        await orig.call(OSP, raw).parseIntoContext();
      }
    } finally {
      delete ctx.assign;
    }
    ctx.trailerInfo.Encrypt = undefined;
    if (skip) ctx.delete(skip);
    // 目次（カタログ）がまとめた部分の中にあった場合、読み終わってから付け直す
    doc.catalog = ctx.lookup(ctx.trailerInfo.Root);
    return { bytes: await doc.save({ useObjectStreams: false }), encrypted: true };
  }

  return { unlock };
})();
