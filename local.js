// مستودع سند — نسخة مستقلة: تخزين على الجهاز + قراءة الفواتير (OCR على الجهاز أو Claude API بمفتاحك)
(() => {
  window.__SANAD_LOCAL = true;
  const KEY = "sanad-db-v1";
  let store = {};
  try { store = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { store = {}; }
  const subs = new Set();
  let saveT = null;
  const persist = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { console.error(e); alertQuota(); } }, 150); };
  const alertQuota = () => { const t = document.createElement("div"); t.className = "toast"; t.textContent = "مساحة التخزين على الجهاز امتلأت"; document.body.appendChild(t); setTimeout(() => t.remove(), 4000); };
  const fire = () => { for (const s of subs) s(); };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const snapOf = (id, data) => ({ id, exists: !!data, data: () => data, metadata: { fromCache: false, hasPendingWrites: false } });
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function query(path, f = {}) {
    const depth = path.split("/").length + 1;
    const run = () => {
      let docs = Object.keys(store).filter((k) => k.startsWith(path + "/") && k.split("/").length === depth).map((k) => snapOf(k.split("/").pop(), store[k]));
      for (const [fld, op, val] of f.w || []) docs = docs.filter((d) => { const x = d.data()[fld]; return op === "==" ? x === val : op === "!=" ? x !== val : op === ">" ? x > val : op === "<" ? x < val : op === ">=" ? x >= val : op === "<=" ? x <= val : op === "in" ? val.includes(x) : true; });
      if (f.o) docs.sort((a, b) => { const x = a.data()[f.o], y = b.data()[f.o]; return (x > y ? 1 : x < y ? -1 : 0) * (f.d === "desc" ? -1 : 1); });
      if (f.n) docs = docs.slice(0, f.n);
      return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } };
    };
    return {
      path,
      where: (a, b, c) => query(path, { ...f, w: [...(f.w || []), [a, b, c]] }),
      orderBy: (o, d = "asc") => query(path, { ...f, o, d }),
      limit: (n) => query(path, { ...f, n }),
      get: async () => run(),
      onSnapshot(next) { const s = () => { try { next(run()); } catch (e) { console.error(e); } }; subs.add(s); setTimeout(s, 0); return () => subs.delete(s); },
      doc: (id) => doc(path + "/" + (id || rid())),
      async add(data) { const r = doc(path + "/" + rid()); await r.set(data); return r; },
    };
  }
  function doc(path) {
    return {
      id: path.split("/").pop(), path,
      get: async () => snapOf(path.split("/").pop(), store[path]),
      async set(v) { store[path] = clone(v); persist(); setTimeout(fire, 0); },
      async update(v) { if (!store[path]) throw { code: "invalid_argument", message: "missing" }; store[path] = { ...store[path], ...clone(v) }; persist(); setTimeout(fire, 0); },
      async delete() { delete store[path]; persist(); setTimeout(fire, 0); },
      onSnapshot(next) { const s = () => next(snapOf(path.split("/").pop(), store[path])); subs.add(s); setTimeout(s, 0); return () => subs.delete(s); },
      collection: (p) => query(path + "/" + p),
    };
  }
  const db = { doc, collection: (p) => query(p) };

  // first run: load the starter catalogue
  const seeded = (async () => {
    try {
      const items = await (await fetch("catalog.json", { cache: "no-cache" })).json();
      const t = Date.now();
      if (!Object.keys(store).some((k) => k.startsWith("items/"))) {
        for (const { id, ...r } of items) store["items/" + id] = { cost: 0, sku: "", aliases: [], kind: "stock", ...r, createdAt: t, updatedAt: t };
      } else {
        // تحديث: أضف الإنتاجية للأصناف القديمة اللي ما فيها
        for (const it of items) { const d = store["items/" + it.id]; if (d && !d.portion && it.portion) store["items/" + it.id] = { ...d, portion: it.portion }; }
      }
      persist(); fire();
    } catch (e) { console.error("seed", e); }
  })();

  // backup helpers used by the settings page
  window.__sanadBackup = {
    exportJSON: () => JSON.stringify({ app: "sanad", v: 1, at: Date.now(), store }),
    importJSON(txt) { const j = JSON.parse(txt); if (j.app !== "sanad" || typeof j.store !== "object") throw new Error("ملف غير صالح"); store = j.store; persist(); fire(); },
    reset() { store = {}; try { localStorage.removeItem(KEY); } catch {} location.reload(); },
  };

  // ---------- user ----------
  const user = {
    id: async () => "local",
    me: async () => ({ name: localStorage.getItem("sanad-name") || "" }),
    can: async () => true, isOwner: async () => true, canEdit: async () => true,
    profiles: async (ids) => Object.fromEntries(ids.map((i) => [i, { name: localStorage.getItem("sanad-name") || "" }])),
  };

  // ---------- downloads ----------
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    },
  };

  // ---------- invoice reading ----------
  const b64 = (blob) => new Promise((r, j) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.onerror = j; fr.readAsDataURL(blob); });
  const pickJSON = (t) => { const s = t.indexOf("{"), e = t.lastIndexOf("}"); if (s < 0 || e < s) throw new Error("no json"); return JSON.parse(t.slice(s, e + 1)); };
  const status = (msg) => { const el = document.getElementById("rstat"); if (el) el.textContent = msg; };

  async function viaClaude(prompt, images, key) {
    const content = [];
    for (const im of images) content.push({ type: "image", source: { type: "base64", media_type: im.type || "image/jpeg", data: await b64(im) } });
    content.push({ type: "text", text: prompt });
    status("أرسل الفاتورة إلى Claude…");
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({ model: localStorage.getItem("sanad-model") || "claude-sonnet-5-5", max_tokens: 8000, messages: [{ role: "user", content }] }),
    });
    const j = await r.json();
    if (!r.ok) throw { code: r.status === 429 ? "rate_limited" : "api", message: j?.error?.message || r.status };
    return pickJSON((j.content || []).map((c) => c.text || "").join(""));
  }

  let tess = null;
  function loadTess() {
    if (tess) return tess;
    tess = new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js"; s.onload = () => res(window.Tesseract); s.onerror = () => { tess = null; rej(new Error("ما قدرت أحمل أداة قراءة النص، تأكد من الإنترنت")); }; document.head.appendChild(s); });
    return tess;
  }
  const norm = (s) => String(s || "").toLowerCase().replace(/[ً-ْ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[^\p{L}\p{N}.]+/gu, " ").trim();
  const STOP = new Set(["x", "كغ", "kg", "g", "ml", "l", "pcs", "pc", "حبه", "كرتون", "ctn", "box", "of", "the", "و", "مع", "1l", "1kg"]);
  const toks = (s) => norm(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+(\.\d+)?$/.test(w));
  const SKIP = /(total|subtotal|vat|tax|invoice|date|cash|change|balance|amount|qty|price|الاجمالي|اجمالي|المجموع|ضريبه|الضريبه|فاتوره|التاريخ|تاريخ|رقم|الكميه|السعر|المبلغ|خصم|discount|tel|phone|جوال|هاتف|سجل|vat no|crn)/i;

  function matchLine(text, items) {
    const t = toks(text); if (!t.length) return null;
    let best = null, bs = 0;
    for (const it of items) {
      for (const cand of [it.name, it.en, ...(it.aliases || [])]) {
        const c = toks(cand); if (!c.length) continue;
        const hit = c.filter((w) => t.some((x) => x === w || (w.length > 3 && (x.startsWith(w) || w.startsWith(x))))).length;
        const sc = hit / c.length - (c.length > 1 && hit === 1 ? 0.15 : 0);
        if (sc > bs) { bs = sc; best = it; }
      }
    }
    return bs >= 0.6 ? { it: best, conf: bs >= 0.99 ? "high" : "medium" } : null;
  }
  const guessWh = (s) => /(coffee|بن|قهوه|milk|حليب|syrup|سيرب|cup|كوب|lid|غطاء|straw|matcha|ماتشا|espresso|اسبريسو|latte|v60|chemex)/i.test(norm(s)) ? "qaf" : /(knife|سكين|pot|قدر|film|نايلون|foil|قصدير|vacuum|فاكيوم|label|ملصق|torch|تورتش)/i.test(norm(s)) ? "kitchen" : "kenzo";

  async function viaOCR(images) {
    const T = await loadTess();
    const items = Object.entries(store).filter(([k]) => k.startsWith("items/")).map(([k, v]) => ({ ...v, id: k.slice(6) }));
    let lines = [];
    for (let i = 0; i < images.length; i++) {
      status(`أقرأ النص من الصفحة ${i + 1} من ${images.length}… (أول مرة تاخذ وقت أطول)`);
      const { data } = await T.recognize(images[i], "ara+eng", { logger: (m) => { if (m.status === "recognizing text") status(`أقرأ الصفحة ${i + 1}: ${Math.round(m.progress * 100)}%`); } });
      lines = lines.concat(String(data.text || "").split(/\n+/).map((s) => s.trim()).filter(Boolean));
    }
    let supplier = null, number = null, total = null;
    const out = [];
    for (const raw of lines) {
      const n = norm(raw);
      const body = n.replace(/\b\d+(?:\.\d+)?\s*(kg|g|gm|ml|l|ltr|lt|oz|pcs|كغ|كجم|جم|مل|لتر|غ)\b/gi, " ").replace(/\bx\s*\d+\b|\b\d+\s*x\b/gi, " ");
      const allNums = (n.match(/\d+(?:\.\d+)?/g) || []).map(Number), nums = (body.match(/\d+(?:\.\d+)?/g) || []).map(Number);
      if (!supplier && /\p{L}{3,}/u.test(raw) && !allNums.length) supplier = raw.slice(0, 60);
      if (/(invoice|فاتوره)/i.test(n) && !number) { const m = raw.match(/[A-Za-z]*-?\d{3,}/); if (m) number = m[0]; }
      if (/(total|الاجمالي|اجمالي|المجموع)/i.test(n) && allNums.length) total = Math.max(...allNums);
      if (SKIP.test(n) || !/\p{L}{2,}/u.test(raw) || !nums.length) continue;
      const m = matchLine(raw, items);
      const small = nums.filter((x) => x > 0 && x < 1000 && Number.isInteger(x));
      const dec = nums.filter((x) => !Number.isInteger(x));
      const qty = small.length ? small[0] : nums[0];
      const price = dec.length ? dec[0] : (nums.length > 1 ? nums[1] : null);
      const label = raw.replace(/[\d.,]+/g, " ").replace(/\s+/g, " ").trim();
      out.push({ raw: label || raw, qty, unitPrice: price, match: m ? m.it.id : null, confidence: m ? m.conf : "low", wh: m ? m.it.wh : guessWh(raw), name: label, en: /[a-z]/i.test(label) ? label : "", unit: m ? m.it.unit : "حبة", cat: "", note: "قراءة تلقائية على الجهاز، راجع الكمية والسعر" });
    }
    if (!out.length) throw { code: "empty", message: "ما لقيت أسطر أصناف في الصورة" };
    return { supplier, number, date: null, total, lines: out };
  }

  const sample = async () => ({ text: "" });
  sample.limits = async () => ({ images: true });
  sample.json = async (prompt, opts = {}) => {
    const key = (localStorage.getItem("sanad-ai-key") || "").trim();
    if (key) return viaClaude(prompt, opts.images || [], key);
    return viaOCR(opts.images || []);
  };

  const caps = { db, user, sample, downloads, desktop: null };
  window.claude = { use: async (n) => { if (n === "db") await seeded; return caps[n] ?? null; } };

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
