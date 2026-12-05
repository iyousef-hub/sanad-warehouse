{
// ===================== مستودع سند =====================
const WH = {
  qaf:     { name: "مستودع قاف",   short: "قاف",        logo: "img/qaf.webp",   c: "#A0602E", p: "q" },
  kenzo:   { name: "مستودع كينزو", short: "كينزو",      logo: "img/kenzo.webp", c: "#1E9A8A", p: "k" },
  kitchen: { name: "مطبخ كينزو",   short: "مطبخ كينزو", logo: "img/kenzo.webp", c: "#B3261E", p: "m" },
};
const WHK = Object.keys(WH);
const UNITS = ["كغ","غرام","لتر","مل","حبة","علبة","كرتون","كيس","باكيت","رول","ربطة","جالون"];
const MT = { receive:["استلام",1], issue:["صرف",-1], waste:["هدر",-1], transfer_out:["تحويل صادر",-1], transfer_in:["تحويل وارد",1], count:["جرد",0], adjust:["تعديل",0] };

const S = { items: new Map(), moves: [], counts: [], view: "home", wh: "all", cat: "all", st: "all", q: "",
  loaded: false, db: null, user: null, uid: null, sample: null, desktop: null, downloads: null, canWrite: true,
  inv: null, // invoice draft
  manual: [], countId: null };

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const fmt = (n) => { n = Number(n) || 0; return n.toLocaleString("en-US", { maximumFractionDigits: 2 }); };
const money = (n) => fmt(Math.round((Number(n) || 0) * 100) / 100) + " ر.س";
const now = () => Date.now();
const uidGen = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const norm = (s) => String(s || "").toLowerCase().replace(/[ً-ْ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const when = (t) => { const d = new Date(t); return d.toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }) + " " + d.toLocaleTimeString("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit" }); };
function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); }
const itemsOf = (wh) => [...S.items.values()].filter((i) => wh === "all" || i.wh === wh);

function status(i) {
  const q = +i.qty || 0, mn = +i.min || 0, par = +i.par || 0;
  if (i.kind === "asset") return q < mn ? ["ناقص", "warn", 1] : ["متوفر", "ok", 3];
  if (q <= 0) return ["نافد", "bad", 0];
  if (q < mn) return ["تحت الحد", "warn", 1];
  if (q < par) return ["مقبول", "mid", 2];
  return ["ممتاز", "ok", 3];
}
const need = (i) => Math.max(0, (+i.par || 0) - (+i.qty || 0));
const SERVES = ["كوب","فنجال","طبق","رول","حصة","سلطة","قطعة","شريحة","عبوة","طلب","تحضير"];
const baseOf = (u) => u === "كغ" ? 1000 : u === "لتر" ? 1000 : null;
function yld(i) { const p = i.portion; if (!p || !(+p.per > 0) || i.kind === "asset") return null; const pack = +p.pack || baseOf(i.unit) || 1; return Math.floor(((+i.qty || 0) * pack) / +p.per); }
const perTxt = (i) => i.portion?.per ? `${fmt(i.portion.per)} ${i.portion.of} لكل ${i.portion.label}` : "";
const ALTCATS = new Set(["بن ومحاصيل","حليب ومشتقات","سيرب وصوصات","حلويات ومخبوزات","مياه وعصائر","أسماك وبحريات","لحوم ودواجن","مشروبات","تحضيرات","بودرات وشاي"]);
function catYield(cat, arr) {
  const ys = arr.map((i) => [i, yld(i)]).filter(([, y]) => y != null); if (!ys.length) return "";
  if (ALTCATS.has(cat)) { const m = {}; for (const [i, y] of ys) m[i.portion.label] = (m[i.portion.label] || 0) + y; return "يكفي " + Object.entries(m).map(([l, v]) => `≈ ${fmt(v)} ${l}`).join(" · "); }
  const [i, y] = ys.sort((a, b) => a[1] - b[1])[0];
  return `أول ما يخلص: ${i.name} بعد ≈ ${fmt(y)} ${i.portion.label}`;
}
function catRow(c, arr) { const cy = catYield(c, itemsOf(S.wh).filter((x) => x.cat === c)); return `<tr class="cat"><td colspan="7">${esc(c)} · ${arr.length}${cy ? ` <span style="font-weight:500;color:var(--ink)">· ${esc(cy)}</span>` : ""}</td></tr>`; }
const dtLocal = (t) => { const d = new Date(t || Date.now()); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const dtParse = (v) => { const t = new Date(v).getTime(); return Number.isFinite(t) ? t : Date.now(); };
function recvFields(id, m) {
  return `<label class="f"><span>المورد / التاجر</span><input class="inp" id="${id}sup" value="${esc(m.supplier || "")}" placeholder="اسم المورد" autocomplete="off" list="${id}sups"><datalist id="${id}sups">${[...new Set(S.moves.map((x) => x.supplier).filter(Boolean))].slice(0, 30).map((x) => `<option value="${esc(x)}">`).join("")}</datalist></label>
  <label class="f"><span>رقم الفاتورة</span><input class="inp" id="${id}no" dir="ltr" value="${esc(m.number || "")}"></label>
  <label class="f"><span>تاريخ ووقت الإدخال</span><input class="inp" id="${id}dt" type="datetime-local" value="${dtLocal(m.at)}"></label>`;
}
function bindRecv(id, m, root = document) {
  $(`#${id}sup`, root).oninput = (e) => m.supplier = e.target.value;
  $(`#${id}no`, root).oninput = (e) => m.number = e.target.value;
  $(`#${id}dt`, root).oninput = (e) => m.at = dtParse(e.target.value);
}
const colorOf = (k) => ({ ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", mid: "var(--blue)" }[k]);
function lvl(i) {
  const par = Math.max(+i.par || 0, +i.qty || 0, 0.0001), [, k] = status(i);
  const w = Math.min(100, ((+i.qty || 0) / par) * 100), m = Math.min(100, ((+i.min || 0) / par) * 100);
  return `<div class="lvl"><div class="bar" title="الحد الأدنى ${fmt(i.min)}"><i style="width:${w}%;background:${colorOf(k)}"></i><u style="inset-inline-start:${m}%"></u></div><b>${fmt(i.qty)} <small class="muted">/ ${fmt(i.par)}</small></b></div>`;
}
const wtag = (w) => WH[w] ? `<span class="tag wtag" style="--c:${WH[w].c}">${esc(WH[w].short)}</span>` : "";

const IC = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  items: '<rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/><rect x="8" y="3" width="8" height="8" rx="1.5"/>',
  receive: '<path d="M12 3v12m0 0l-5-5m5 5l5-5"/><path d="M4 17v3h16v-3"/>',
  count: '<path d="M9 4h6v3H9z"/><path d="M7 5H5v16h14V5h-2"/><path d="M8.5 13l2.5 2.5L16 11"/>',
  moves: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
  order: '<path d="M4 5h16l-2 9H6z"/><circle cx="8" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
};
const ico = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg>`;
const VIEWS = [["home","الرئيسية"],["items","الأصناف"],["receive","استلام بضاعة"],["count","الجرد"],["order","قائمة الطلب"],["moves","الحركات"],["settings","الإعدادات وفودكس"]];
const TABS = [["home","الرئيسية"],["items","الأصناف"],["receive","استلام"],["count","الجرد"],["order","الطلب"]];

function go(view, wh) {
  S.view = view; if (wh) S.wh = wh;
  if (location.hash.slice(1) !== view) history.replaceState(null, "", "#" + view);
  render(); window.scrollTo(0, 0);
}
function navRender() {
  const low = itemsOf("all").filter((i) => status(i)[2] <= 1).length;
  $("#nav").innerHTML = VIEWS.map(([k, t]) => `<button data-go="${k}" aria-current="${S.view === k}">${ico(k === "order" ? "order" : k)}<span>${t}</span>${k === "order" && low ? `<span class="badge">${low}</span>` : ""}</button>`).join("");
  $("#navwh").innerHTML = WHK.map((w) => `<button data-go="items" data-wh="${w}" aria-current="${S.view === "items" && S.wh === w}"><img src="${WH[w].logo}" alt=""><span>${WH[w].name}</span></button>`).join("");
  $("#tabs").innerHTML = TABS.map(([k, t]) => `<button data-go="${k}" aria-current="${S.view === k}">${ico(k)}<span>${t}</span></button>`).join("");
}

// ---------- data writes ----------
async function writeItem(id, data) {
  if (!S.db) throw new Error("لا يوجد اتصال بقاعدة البيانات");
  await S.db.doc("items/" + id).set(data);
  S.items.set(id, { ...data, id });
}
async function patchItem(id, patch) {
  const cur = S.items.get(id); if (!cur) return;
  const { id: _x, ...rest } = cur;
  await writeItem(id, { ...rest, ...patch, updatedAt: now() });
}
async function logMove(m) {
  const doc = { ...m, by: S.uid || "", at: m.at || now(), addedAt: now() };
  try { const r = await S.db.collection("moves").add(doc); if (!S.moves.some((m) => m.id === r.id)) S.moves.unshift({ ...doc, id: r.id }); } catch (e) { console.error(e); }
}
// apply a stock change to one item and log it
async function move(itemId, type, delta, extra = {}) {
  const it = S.items.get(itemId); if (!it) return;
  const before = +it.qty || 0, after = Math.max(0, Math.round((before + delta) * 1000) / 1000);
  const patch = { qty: after };
  if (extra.cost && type === "receive") patch.cost = +extra.cost;
  if (type === "receive") { patch.lastReceivedAt = extra.at || now(); if (extra.supplier) patch.lastSupplier = extra.supplier; }
  await patchItem(itemId, patch);
  await logMove({ item: itemId, name: it.name, wh: it.wh, unit: it.unit, type, qty: Math.round((after - before) * 1000) / 1000, before, after, note: extra.note || "", ref: extra.ref || "", cost: +extra.cost || 0, supplier: extra.supplier || "", at: extra.at || now() });
}
async function newItem(fields) {
  const wh = fields.wh;
  const id = uidGen(WH[wh].p);
  const data = { wh, cat: fields.cat || "أصناف جديدة", name: fields.name, en: fields.en || "", unit: fields.unit || "حبة", min: +fields.min || 0, par: +fields.par || 0, qty: 0, cost: +fields.cost || 0, kind: fields.kind || "stock", sku: fields.sku || "", aliases: fields.aliases || [], foodicsId: fields.foodicsId || "", portion: fields.portion || null, createdAt: now(), updatedAt: now() };
  await writeItem(id, data);
  return id;
}
function guard(fn) { return async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(e?.code === "invalid_argument" ? "ما عندك صلاحية تعديل" : e?.code === "quota_exceeded" ? "امتلأت قاعدة البيانات" : "صار خطأ: " + (e?.message || e)); } }; }

// ===================== VIEWS =====================
function render() {
  navRender();
  const v = $("#view");
  if (!S.loaded) { v.innerHTML = `<p class="muted">جاري تحميل المخزون…</p>`; return; }
  ({ home: vHome, items: vItems, receive: vReceive, count: vCount, order: vOrder, moves: vMoves, settings: vSettings }[S.view] || vHome)(v);
}

function whStats(w) {
  const its = itemsOf(w).filter((i) => i.kind !== "asset");
  const out = its.filter((i) => status(i)[1] === "bad").length, low = its.filter((i) => status(i)[1] === "warn").length;
  const ok = its.length - out - low; const val = its.reduce((s, i) => s + (+i.qty || 0) * (+i.cost || 0), 0);
  return { n: itemsOf(w).length, out, low, ok, val, its };
}
function vHome(v) {
  const recent = S.moves.slice(0, 8);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const todayMoves = S.moves.filter((m) => m.at >= today.getTime()).length;
  v.innerHTML = `
  <div class="top"><div><h1>${new Date().getHours() < 12 ? "صباح الخير" : "مساء الخير"}، هذا وضع مستودعاتك</h1><p>${fmt(S.items.size)} صنف في 3 مستودعات · ${fmt(todayMoves)} حركة اليوم</p></div>
  <div class="row"><button class="btn pri" data-go="receive">${ico("receive")} استلام بضاعة</button><button class="btn" data-go="count">${ico("count")} بدء جرد</button></div></div>
  ${S.items.size ? "" : `<div class="empty">ما فيه أصناف بعد. أضف أول صنف من صفحة الأصناف.</div>`}
  ${installHint()}
  <div class="grid3">${WHK.map((w) => { const s = whStats(w), t = Math.max(1, s.its.length); return `
    <button class="card whcard" style="--c:${WH[w].c}" data-go="items" data-wh="${w}">
      <div class="whh"><img src="${WH[w].logo}" alt=""><div><b>${WH[w].name}</b><div class="muted" style="font-size:13px">${fmt(s.n)} صنف${s.val ? " · قيمة " + money(s.val) : ""}</div></div></div>
      <div class="health" aria-label="صحة المخزون"><i style="width:${(s.ok / t) * 100}%;background:var(--ok)"></i><i style="width:${(s.low / t) * 100}%;background:var(--warn)"></i><i style="width:${(s.out / t) * 100}%;background:var(--bad)"></i></div>
      <div class="stats"><div class="stat"><b>${fmt(s.ok)}</b><span>متوفر</span></div><div class="stat warn"><b>${fmt(s.low)}</b><span>تحت الحد</span></div><div class="stat bad"><b>${fmt(s.out)}</b><span>نافد</span></div></div>
    </button>`; }).join("")}</div>
  <h2 class="sec">${ico("order")} يحتاج طلب الآن</h2>
  ${orderTable(itemsOf("all").filter((i) => i.kind !== "asset" && status(i)[2] <= 0).slice(0, 10), true) || `<div class="empty">ما فيه أصناف نافدة 👌</div>`}
  <h2 class="sec">${ico("moves")} آخر الحركات</h2>
  ${recent.length ? `<div class="card">${recent.map(mvRow).join("")}</div>` : `<div class="empty">ما فيه حركات بعد. أول استلام أو جرد بيظهر هنا.</div>`}
  <p class="muted" style="font-size:13px;margin-top:18px">الكميات الحالية في الأصناف المبدئية تقديرية للتجربة، وتنضبط بأول جرد حقيقي.</p>`;
}
function installHint() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = navigator.standalone || matchMedia("(display-mode: standalone)").matches;
  if (!window.__SANAD_LOCAL || standalone || !ios) return "";
  return `<div class="note" style="margin-bottom:14px"><b>ثبّته كتطبيق على الآيفون:</b> اضغط زر المشاركة <span aria-hidden="true">⬆︎</span> تحت في Safari، بعدها «إضافة إلى الشاشة الرئيسية».</div>`;
}
function mvRow(m) {
  const [t, sign] = MT[m.type] || [m.type, 0]; const d = +m.qty || 0;
  return `<div class="mv"><span class="d" style="color:${d > 0 ? "var(--ok)" : d < 0 ? "var(--bad)" : "var(--mute)"}">${d > 0 ? "+" : ""}${fmt(d)}</span><div style="flex:1"><b>${esc(m.name)}</b> <span class="muted">${esc(m.unit || "")}</span> ${wtag(m.wh)}<div class="muted" style="font-size:13px">${esc(t)}${m.supplier ? " · <b>" + esc(m.supplier) + "</b>" : ""}${m.ref ? " · " + esc(m.ref) : ""}${m.note ? " · " + esc(m.note) : ""}${m.addedAt && Math.abs(m.addedAt - m.at) > 3600000 ? " · أُدخل " + when(m.addedAt) : ""}</div></div><span class="muted" style="font-size:12.5px;white-space:nowrap">${when(m.at)}</span></div>`;
}

// ---------- items ----------
function vItems(v) {
  const all = itemsOf(S.wh);
  const cats = [...new Set(all.map((i) => i.cat))];
  if (S.cat !== "all" && !cats.includes(S.cat)) S.cat = "all";
  const q = norm(S.q);
  let list = all.filter((i) => (S.cat === "all" || i.cat === S.cat) && (!q || norm(i.name + " " + i.en + " " + i.sku + " " + (i.aliases || []).join(" ")).includes(q)));
  if (S.st !== "all") list = list.filter((i) => (S.st === "low" ? status(i)[2] <= 1 : S.st === "asset" ? i.kind === "asset" : status(i)[1] === S.st));
  const byCat = {}; list.forEach((i) => (byCat[i.cat] ||= []).push(i));
  const title = S.wh === "all" ? "كل الأصناف" : WH[S.wh].name;
  v.innerHTML = `
  <div class="top"><div><h1>${esc(title)}</h1><p>${fmt(list.length)} صنف معروض · الشريط يوضح الموجود مقابل المستوى المطلوب، والخط الرفيع هو الحد الأدنى</p></div>
  <div class="row"><button class="btn pri" id="addItem">+ صنف جديد</button></div></div>
  <div class="row" style="margin-bottom:10px"><div class="chips">
    <button class="chip" data-wh="all" aria-pressed="${S.wh === "all"}">الكل</button>
    ${WHK.map((w) => `<button class="chip" data-wh="${w}" aria-pressed="${S.wh === w}"><img src="${WH[w].logo}" alt="">${WH[w].name}</button>`).join("")}</div></div>
  <div class="row" style="margin-bottom:14px">
    <input class="inp" id="q" placeholder="ابحث بالاسم العربي أو الإنجليزي أو الكود" value="${esc(S.q)}" style="flex:2;min-width:200px">
    <select class="inp" id="cat" style="flex:1;min-width:150px"><option value="all">كل الفئات</option>${cats.map((c) => `<option ${c === S.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>
    <select class="inp" id="st" style="flex:1;min-width:140px">${[["all","كل الحالات"],["low","يحتاج طلب"],["bad","نافد"],["warn","تحت الحد"],["mid","مقبول"],["ok","ممتاز"],["asset","المعدات"]].map(([k, t]) => `<option value="${k}" ${S.st === k ? "selected" : ""}>${t}</option>`).join("")}</select>
  </div>
  ${list.length ? `<table class="tbl stack"><thead><tr><th>الصنف</th>${S.wh === "all" ? "<th>المستودع</th>" : ""}<th>الموجود / المستوى</th><th class="num">الحد الأدنى</th><th class="num">يحتاج</th><th>يكفي</th><th>الحالة</th></tr></thead><tbody>
    ${Object.entries(byCat).map(([c, arr]) => catRow(c, arr) + arr.map((i) => { const [t, k] = status(i), n = need(i); return `<tr class="click" data-item="${esc(i.id)}"><td class="iname"><b>${esc(i.name)}</b><small>${esc(i.en)}</small></td>${S.wh === "all" ? `<td>${wtag(i.wh)}</td>` : ""}<td>${lvl(i)}</td><td class="num">${fmt(i.min)} ${esc(i.unit)}</td><td class="num">${n ? `<span class="need">${fmt(n)} ${esc(i.unit)}</span>` : `<span class="muted">—</span>`}</td><td>${yld(i) == null ? `<span class="muted">—</span>` : `<b style="white-space:nowrap">≈ ${fmt(yld(i))} ${esc(i.portion.label)}</b><small class="muted" style="display:block;font-size:12px">${esc(perTxt(i))}</small>`}</td><td><span class="tag t-${k}">${t}</span></td></tr>`; }).join("")).join("")}
  </tbody></table>` : `<div class="empty">ما فيه أصناف تطابق البحث.</div>`}`;
  $("#q").oninput = (e) => { S.q = e.target.value; clearTimeout(S._qt); S._qt = setTimeout(() => { const p = e.target.selectionStart; render(); const n = $("#q"); n.focus(); n.setSelectionRange(p, p); }, 220); };
  $("#cat").onchange = (e) => { S.cat = e.target.value; render(); };
  $("#st").onchange = (e) => { S.st = e.target.value; render(); };
  $("#addItem").onclick = () => itemForm({ wh: S.wh === "all" ? "qaf" : S.wh });
}

function dialog(html, center) {
  closeDlg();
  const d = document.createElement("div"); d.className = "dlg" + (center ? " center" : ""); d.id = "dlg";
  d.innerHTML = `<div class="panel" role="dialog" aria-modal="true">${html}</div>`;
  d.onclick = (e) => { if (e.target === d) closeDlg(); };
  document.body.appendChild(d); return d.firstChild;
}
function closeDlg() { const d = $("#dlg"); if (d) { d.remove(); stopCam(); } }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeDlg(); });

function catOptions(wh, sel) {
  const cats = [...new Set(itemsOf(wh).map((i) => i.cat))];
  return cats.map((c) => `<option ${c === sel ? "selected" : ""}>${esc(c)}</option>`).join("") + `<option value="__new">+ فئة جديدة…</option>`;
}
function itemForm(pre = {}, onSaved) {
  const it = pre.id ? S.items.get(pre.id) : null, f = it || pre;
  const p = dialog(`<div class="row"><h2>${it ? "تعديل صنف" : "صنف جديد"}</h2><span class="sp"></span><button class="btn ghost sm" data-close>إغلاق</button></div>
  <form id="itf" style="display:grid;gap:12px;margin-top:16px">
    <div class="fgrid">
      <label class="f"><span>الاسم بالعربي</span><input class="inp" name="name" required value="${esc(f.name)}"></label>
      <label class="f"><span>الاسم بالإنجليزي</span><input class="inp" name="en" dir="ltr" value="${esc(f.en)}"></label>
      <label class="f"><span>المستودع</span><select class="inp" name="wh">${WHK.map((w) => `<option value="${w}" ${w === f.wh ? "selected" : ""}>${WH[w].name}</option>`).join("")}</select></label>
      <label class="f"><span>الفئة</span><select class="inp" name="cat">${catOptions(f.wh || "qaf", f.cat)}</select></label>
      <label class="f"><span>الوحدة</span><select class="inp" name="unit">${[...new Set([f.unit, ...UNITS].filter(Boolean))].map((u) => `<option ${u === f.unit ? "selected" : ""}>${esc(u)}</option>`).join("")}</select></label>
      <label class="f"><span>النوع</span><select class="inp" name="kind"><option value="stock">مادة تُستهلك</option><option value="asset" ${f.kind === "asset" ? "selected" : ""}>معدة / أداة</option></select></label>
      <label class="f"><span>الحد الأدنى (نبه تحته)</span><input class="inp" name="min" type="number" step="any" min="0" value="${esc(f.min ?? "")}"></label>
      <label class="f"><span>المستوى المطلوب (الكمية المثالية)</span><input class="inp" name="par" type="number" step="any" min="0" value="${esc(f.par ?? "")}"></label>
      ${it ? "" : `<label class="f"><span>الكمية الموجودة الآن</span><input class="inp" name="qty" type="number" step="any" min="0" value="${esc(f.qty ?? "")}"></label>`}
      <label class="f"><span>تكلفة الوحدة (ر.س)</span><input class="inp" name="cost" type="number" step="any" min="0" value="${esc(f.cost || "")}"></label>
      <label class="f"><span>كود الصنف (SKU فودكس)</span><input class="inp" name="sku" dir="ltr" value="${esc(f.sku)}"></label>
    </div>
    <fieldset style="border:1px solid var(--line);border-radius:12px;padding:12px;display:grid;gap:10px"><legend style="padding:0 6px;font-weight:600">كم يكفي؟ (الإنتاجية)</legend>
      <div class="fgrid">
        <label class="f"><span>الحصة</span><select class="inp" name="plabel"><option value="">بدون</option>${[...new Set([f.portion?.label, ...SERVES].filter(Boolean))].map((x) => `<option ${x === f.portion?.label ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
        <label class="f"><span>الكمية لكل حصة</span><div class="row" style="flex-wrap:nowrap"><input class="inp" name="pper" type="number" step="any" min="0" value="${esc(f.portion?.per ?? "")}" placeholder="مثال: 20"><select class="inp" name="pof" style="max-width:90px">${["غ","مل","حبة"].map((x) => `<option ${x === f.portion?.of ? "selected" : ""}>${x}</option>`).join("")}</select></div></label>
        <label class="f" style="grid-column:1/-1"><span>محتوى الوحدة الواحدة من الصنف (بنفس وحدة الحصة)</span><input class="inp" name="ppack" type="number" step="any" min="0" value="${esc(f.portion?.pack ?? "")}" placeholder="الكيلو 1000 غ · قارورة السيرب 750 مل · كرتون الأكواب 1000 حبة"></label>
      </div>
      <span class="muted" style="font-size:13px">مثال: بن الإسبريسو 20 غ لكل كوب، وV60 21 غ لكل كوب، والسيرب 20 مل لكل كوب.</span>
    </fieldset>
    <div class="row"><button class="btn pri" type="submit">حفظ</button>${it ? `<span class="sp"></span><button class="btn ghost" type="button" id="delItem" style="color:var(--bad)">حذف الصنف</button>` : ""}</div>
  </form>`);
  const form = $("#itf", p);
  form.wh.onchange = () => { form.cat.innerHTML = catOptions(form.wh.value); };
  form.cat.onchange = () => { if (form.cat.value === "__new") { const n = document.createElement("input"); n.className = "inp"; n.name = "cat"; n.placeholder = "اسم الفئة الجديدة"; form.cat.replaceWith(n); n.focus(); } };
  form.onsubmit = guard(async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(form));
    const portion = d.plabel && +d.pper > 0 ? { label: d.plabel, per: +d.pper, of: d.pof, pack: +d.ppack || baseOf(d.unit) || 1 } : null;
    if (!d.name.trim()) return;
    if (it) { await patchItem(it.id, { name: d.name.trim(), en: d.en.trim(), wh: d.wh, cat: d.cat || it.cat, unit: d.unit, kind: d.kind, min: +d.min || 0, par: +d.par || 0, cost: +d.cost || 0, sku: d.sku.trim(), portion }); toast("تم حفظ الصنف"); closeDlg(); render(); onSaved?.(it.id); return; }
    const id = await newItem({ ...d, name: d.name.trim(), aliases: pre.aliases || [], portion });
    if (+d.qty > 0) await move(id, "adjust", +d.qty, { note: "رصيد افتتاحي" });
    toast("تمت إضافة الصنف"); closeDlg(); render(); onSaved?.(id);
  });
  const del = $("#delItem", p);
  if (del) del.onclick = () => { del.outerHTML = `<span class="row"><span>متأكد؟ يُحذف الصنف نهائياً</span><button class="btn sm" type="button" id="delYes" style="color:var(--bad)">نعم احذف</button></span>`; $("#delYes", p).onclick = guard(async () => { await S.db.doc("items/" + it.id).delete(); S.items.delete(it.id); toast("تم الحذف"); closeDlg(); render(); }); };
}

function itemPanel(id) {
  const i = S.items.get(id); if (!i) return;
  const [t, k] = status(i), mv = S.moves.filter((m) => m.item === id).slice(0, 25);
  const p = dialog(`<div class="row"><img src="${WH[i.wh]?.logo}" alt="" style="width:40px;height:40px;border-radius:10px;background:#fff;object-fit:contain;border:1px solid var(--line)"><div><h2>${esc(i.name)}</h2><span class="muted" dir="ltr">${esc(i.en)}</span></div><span class="sp"></span><button class="btn ghost sm" data-close>إغلاق</button></div>
  <div class="card" style="margin:16px 0;display:grid;gap:12px">
    <div class="row">${wtag(i.wh)}<span class="tag t-mid">${esc(i.cat)}</span><span class="tag t-${k}">${t}</span>${i.sku ? `<span class="tag t-mid" dir="ltr">${esc(i.sku)}</span>` : ""}</div>
    ${lvl(i)}
    <div class="stats"><div class="stat"><b>${fmt(i.qty)}</b><span>موجود (${esc(i.unit)})</span></div><div class="stat"><b>${fmt(i.min)}</b><span>الحد الأدنى</span></div><div class="stat ${need(i) ? "warn" : ""}"><b>${fmt(need(i))}</b><span>يحتاج للمستوى ${fmt(i.par)}</span></div></div>
    ${yld(i) != null ? `<div class="note">الموجود يكفي <b>≈ ${fmt(yld(i))} ${esc(i.portion.label)}</b> · كل ${esc(i.portion.label)} يحتاج ${fmt(i.portion.per)} ${esc(i.portion.of)}${!baseOf(i.unit) && i.portion.pack ? ` · ${esc(i.unit)} الواحد = ${fmt(i.portion.pack)} ${esc(i.portion.of)}` : ""}</div>` : ""}
    ${i.cost ? `<div class="muted" style="font-size:14px">تكلفة الوحدة ${money(i.cost)} · قيمة الموجود ${money(i.cost * i.qty)}</div>` : ""}
    ${i.lastReceivedAt ? `<div class="muted" style="font-size:14px">آخر استلام: ${i.lastSupplier ? esc(i.lastSupplier) + " · " : ""}${when(i.lastReceivedAt)}</div>` : ""}
  </div>
  <div class="qa">${[["receive","+ استلام"],["issue","− صرف"],["waste","هدر"],["transfer","تحويل"]].map(([a, l]) => `<button class="btn" data-act="${a}">${l}</button>`).join("")}</div>
  <form id="actf" style="display:none;margin-top:12px" class="card"></form>
  <div class="row" style="margin-top:12px"><button class="btn sm" id="editIt">تعديل البيانات والمستويات</button><button class="btn sm" data-act="adjust">تصحيح الكمية</button></div>
  <h3 style="margin:22px 0 6px">سجل الحركات</h3>
  ${mv.length ? mv.map(mvRow).join("") : `<p class="muted">ما فيه حركات لهذا الصنف بعد.</p>`}`);
  $("#editIt", p).onclick = () => itemForm({ id });
  p.querySelectorAll("[data-act]").forEach((b) => b.onclick = () => actForm(id, b.dataset.act, p));
}
function actForm(id, act, p) {
  const i = S.items.get(id), f = $("#actf", p); f.style.display = "grid"; f.style.gap = "10px";
  const lab = { receive: "الكمية المستلمة", issue: "الكمية المصروفة", waste: "كمية الهدر", transfer: "الكمية المحوّلة", adjust: "الكمية الصحيحة الموجودة الآن" }[act];
  f.innerHTML = `<label class="f"><span>${lab} (${esc(i.unit)})</span><input class="inp" name="qty" type="number" step="any" min="0" required autofocus></label>
  ${act === "receive" ? `<label class="f"><span>تكلفة الوحدة (اختياري)</span><input class="inp" name="cost" type="number" step="any" min="0" value="${esc(i.cost || "")}"></label>${recvFields("ar", S.ameta = { supplier: i.lastSupplier || "", at: now() })}` : ""}
  ${act === "transfer" ? `<label class="f"><span>إلى</span><select class="inp" name="to">${WHK.filter((w) => w !== i.wh).map((w) => `<option value="${w}">${WH[w].name}</option>`).join("")}</select></label>` : ""}
  <label class="f"><span>ملاحظة</span><input class="inp" name="note" placeholder="${act === "waste" ? "مثال: انتهت صلاحيته" : "اختياري"}"></label>
  <button class="btn pri" type="submit">تأكيد</button>`;
  f.qty.focus(); if (act === "receive") bindRecv("ar", S.ameta, f);
  f.onsubmit = guard(async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f)), q = +d.qty; if (!(q >= 0)) return;
    if (act === "receive") await move(id, "receive", q, { cost: d.cost, note: d.note, supplier: (S.ameta.supplier || "").trim(), ref: S.ameta.number ? "#" + S.ameta.number : "", at: S.ameta.at });
    else if (act === "issue" || act === "waste") await move(id, act, -q, { note: d.note });
    else if (act === "adjust") await move(id, "adjust", q - (+i.qty || 0), { note: d.note || "تصحيح يدوي" });
    else if (act === "transfer") {
      let tgt = [...S.items.values()].find((x) => x.wh === d.to && (norm(x.name) === norm(i.name) || (x.en && norm(x.en) === norm(i.en))));
      const tid = tgt ? tgt.id : await newItem({ ...i, wh: d.to, qty: 0 });
      await move(id, "transfer_out", -q, { note: "إلى " + WH[d.to].name + (d.note ? " · " + d.note : "") });
      await move(tid, "transfer_in", q, { note: "من " + WH[i.wh].name + (d.note ? " · " + d.note : "") });
    }
    toast("تم التسجيل"); itemPanel(id); render();
  });
}

// ---------- order list ----------
function orderTable(list, small) {
  if (!list.length) return "";
  return `<table class="tbl stack"><thead><tr><th>الصنف</th><th>المستودع</th><th>الموجود / المستوى</th><th class="num">اطلب</th>${small ? "" : "<th class=num>تكلفة تقريبية</th>"}</tr></thead><tbody>${list.map((i) => `<tr class="click" data-item="${esc(i.id)}"><td class="iname"><b>${esc(i.name)}</b><small>${esc(i.en)}</small></td><td>${wtag(i.wh)}</td><td>${lvl(i)}</td><td class="num"><span class="need">${fmt(need(i))} ${esc(i.unit)}</span></td>${small ? "" : `<td class="num">${i.cost ? money(i.cost * need(i)) : "—"}</td>`}</tr>`).join("")}</tbody></table>`;
}
function orderText(w) {
  const l = itemsOf(w).filter((i) => i.kind !== "asset" && status(i)[2] <= 1);
  return `طلبية ${WH[w].name} — ${new Date().toLocaleDateString("ar-SA-u-nu-latn")}\n` + l.map((i) => `• ${i.name} (${i.en}): ${fmt(need(i))} ${i.unit}`).join("\n");
}
function vOrder(v) {
  v.innerHTML = `<div class="top"><div><h1>قائمة الطلب</h1><p>كل صنف نزل تحت حده الأدنى، والكمية اللي ترجّعه للمستوى المطلوب</p></div>
  ${S.downloads ? `<button class="btn" id="csvOrder">تنزيل Excel (CSV)</button>` : ""}</div>
  ${WHK.map((w) => { const l = itemsOf(w).filter((i) => i.kind !== "asset" && status(i)[2] <= 1).sort((a, b) => status(a)[2] - status(b)[2]); const tot = l.reduce((s, i) => s + (i.cost || 0) * need(i), 0); return `
    <h2 class="sec"><img src="${WH[w].logo}" alt="" style="width:30px;height:30px;border-radius:8px;background:#fff;object-fit:contain">${WH[w].name} <span class="muted" style="font-size:15px;font-weight:400">${l.length} صنف${tot ? " · تقريباً " + money(tot) : ""}</span><span class="sp"></span>${l.length ? `<button class="btn sm" data-copy="${w}">نسخ للواتساب</button>` : ""}</h2>
    ${orderTable(l) || `<div class="empty">كل أصناف ${WH[w].name} فوق الحد الأدنى</div>`}`; }).join("")}`;
  v.querySelectorAll("[data-copy]").forEach((b) => b.onclick = async () => { try { await navigator.clipboard.writeText(orderText(b.dataset.copy)); toast("تم النسخ، الصقها للمورد"); } catch { toast("ما قدرت أنسخ"); } });
  const c = $("#csvOrder"); if (c) c.onclick = () => saveCsv("order.csv", [["المستودع","الصنف","Item","الموجود","المستوى","اطلب","الوحدة","التكلفة"], ...itemsOf("all").filter((i) => i.kind !== "asset" && status(i)[2] <= 1).map((i) => [WH[i.wh].name, i.name, i.en, i.qty, i.par, need(i), i.unit, i.cost * need(i)])]);
}
async function saveCsv(name, rows) {
  const csv = "﻿" + rows.map((r) => r.map((x) => `"${String(x ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
  try { await S.downloads.save({ filename: name, data: new Blob([csv], { type: "text/csv" }) }); } catch (e) { toast("ما تم التنزيل"); }
}

// ---------- moves ----------
function vMoves(v) {
  const f = S.mvf || "all", l = S.moves.filter((m) => (S.wh === "all" || m.wh === S.wh) && (f === "all" || m.type === f || (f === "transfer" && m.type.startsWith("transfer"))));
  v.innerHTML = `<div class="top"><div><h1>الحركات</h1><p>كل استلام وصرف وهدر وتحويل وجرد، الأحدث أولاً</p></div></div>
  <div class="row" style="margin-bottom:14px"><div class="chips"><button class="chip" data-wh="all" aria-pressed="${S.wh === "all"}">كل المستودعات</button>${WHK.map((w) => `<button class="chip" data-wh="${w}" aria-pressed="${S.wh === w}"><img src="${WH[w].logo}" alt="">${WH[w].short}</button>`).join("")}</div>
  <select class="inp" id="mvf" style="max-width:200px">${[["all","كل الأنواع"],["receive","استلام"],["issue","صرف"],["waste","هدر"],["transfer","تحويل"],["count","جرد"],["adjust","تعديل"]].map(([k, t]) => `<option value="${k}" ${f === k ? "selected" : ""}>${t}</option>`).join("")}</select></div>
  ${l.length ? `<div class="card">${l.map(mvRow).join("")}</div>` : `<div class="empty">ما فيه حركات.</div>`}`;
  $("#mvf").onchange = (e) => { S.mvf = e.target.value; render(); };
}

// ===================== RECEIVE =====================
let camStream = null;
function stopCam() { if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; } }
async function shrink(blob, max = 2000) {
  const bmp = await createImageBitmap(blob); const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.86));
}
function vReceive(v) {
  const mode = S.rmode || "photo";
  v.innerHTML = `<div class="top"><div><h1>استلام بضاعة</h1><p>صوّر الفاتورة والنظام يقرأها ويوزعها على المستودعات، أو أدخل الأصناف يدوياً</p></div></div>
  <div class="chips" style="margin-bottom:16px"><button class="chip" data-rmode="photo" aria-pressed="${mode === "photo"}">📷 تصوير الفاتورة</button><button class="chip" data-rmode="manual" aria-pressed="${mode === "manual"}">✍️ إدخال يدوي</button></div>
  <div id="rbody"></div>`;
  v.querySelectorAll("[data-rmode]").forEach((b) => b.onclick = () => { S.rmode = b.dataset.rmode; render(); });
  (mode === "photo" ? rPhoto : rManual)($("#rbody"));
}
function rPhoto(el) {
  const inv = S.inv;
  if (inv?.lines) return rReview(el);
  const imgs = inv?.imgs || [];
  el.innerHTML = `<div class="drop" id="drop">
    <b style="font-size:18px">صوّر الفاتورة أو اسحبها هنا</b>
    <span class="muted">صورة واضحة للفاتورة كاملة. لو الفاتورة أكثر من صفحة، أضف كل الصفحات.</span>
    <div class="row" style="justify-content:center"><button class="btn pri" id="camBtn">📷 الكاميرا</button><label class="btn" style="cursor:pointer">اختيار صورة<input type="file" id="file" accept="image/*" multiple hidden></label></div>
    ${imgs.length ? `<div class="thumbs">${imgs.map((b, k) => `<figure><img src="${URL.createObjectURL(b)}" alt="صفحة ${k + 1}"><button data-rm="${k}" aria-label="حذف">×</button></figure>`).join("")}</div>
    <button class="btn pri" id="readInv" ${S.sample ? "" : "disabled"}>اقرأ الفاتورة (${imgs.length} صفحة)</button>` : ""}
    ${S.sample ? "" : `<p class="muted" style="font-size:13px">قراءة الفواتير بالذكاء الاصطناعي ما تشتغل في هذا العرض. افتح التطبيق وأنت مسجل دخولك في Claude.</p>`}
  </div>`;
  const add = async (files) => { const arr = S.inv?.imgs || []; for (const f of files) if (f.type.startsWith("image/")) arr.push(await shrink(f)); S.inv = { imgs: arr }; rPhoto(el); };
  $("#file", el).onchange = (e) => add([...e.target.files]);
  const dr = $("#drop", el);
  dr.ondragover = (e) => { e.preventDefault(); dr.classList.add("over"); }; dr.ondragleave = () => dr.classList.remove("over");
  dr.ondrop = (e) => { e.preventDefault(); dr.classList.remove("over"); add([...e.dataTransfer.files]); };
  el.querySelectorAll("[data-rm]").forEach((b) => b.onclick = () => { imgs.splice(+b.dataset.rm, 1); rPhoto(el); });
  $("#camBtn", el).onclick = () => openCam((blob) => add([blob]));
  const r = $("#readInv", el); if (r) r.onclick = () => readInvoice(el);
}
async function openCam(onShot) {
  const p = dialog(`<div class="row"><h2>الكاميرا</h2><span class="sp"></span><button class="btn ghost sm" data-close>إغلاق</button></div>
   <div class="cam" style="margin-top:14px"><video id="vid" autoplay playsinline muted></video></div>
   <div class="row" style="margin-top:12px;justify-content:center"><button class="btn pri" id="shot">التقط الصورة</button><select class="inp" id="camsel" style="max-width:240px;display:none"></select></div>
   <p class="muted" id="camMsg" style="font-size:14px"></p>`, true);
  const vid = $("#vid", p), msg = $("#camMsg", p);
  const start = async (devId) => {
    stopCam();
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: devId ? { deviceId: { exact: devId } } : { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      vid.srcObject = camStream;
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      const sel = $("#camsel", p); if (devs.length > 1) { sel.style.display = ""; sel.innerHTML = devs.map((d, k) => `<option value="${esc(d.deviceId)}" ${d.deviceId === camStream.getVideoTracks()[0].getSettings().deviceId ? "selected" : ""}>${esc(d.label || "كاميرا " + (k + 1))}</option>`).join(""); sel.onchange = () => start(sel.value); }
      msg.textContent = "ثبّت الفاتورة قدام الكاميرا بإضاءة جيدة، وخلها تملا الشاشة.";
    } catch (e) {
      msg.innerHTML = `الكاميرا ما اشتغلت داخل الصفحة. <label class="btn pri sm" style="cursor:pointer">افتح كاميرا الجهاز<input type="file" id="camfb" accept="image/*" capture="environment" hidden></label>`;
      $("#shot", p).disabled = true;
      $("#camfb", p).onchange = (e) => { const f = e.target.files[0]; if (f) { closeDlg(); onShot(f); } };
    }
  };
  $("#shot", p).onclick = async () => {
    if (!camStream) return; const c = document.createElement("canvas"); c.width = vid.videoWidth; c.height = vid.videoHeight; c.getContext("2d").drawImage(vid, 0, 0);
    const b = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9)); closeDlg(); onShot(b);
  };
  start();
}
function catalogForAI() {
  return [...S.items.values()].map((i) => `${i.id}|${i.name}|${i.en}|${i.unit}|${i.wh}|${(i.aliases || []).slice(0, 6).join("/")}`).join("\n");
}
async function readInvoice(el) {
  const imgs = S.inv.imgs; if (!imgs.length) return;
  el.innerHTML = `<div class="card row" style="justify-content:center;padding:40px"><span class="spin"></span><b id="rstat">أقرأ الفاتورة وأطابق الأصناف…</b></div>`;
  const prompt = `أنت مساعد مستودعات لمطاعم سعودية. عندك ثلاث مستودعات:
qaf = مستودع قاف (مقهى قهوة مختصة: بن، حليب، سيرب، أكواب، تغليف، أدوات قهوة)
kenzo = مستودع كينزو (مطعم ياباني سوشي ورامن: أسماك، أرز، نودلز، صوصات، خضار، تغليف تيك أواي)
kitchen = مطبخ كينزو (مطبخ التحضير: تحضيرات، مستهلكات المطبخ، معدات الطبخ والسكاكين)

اقرأ صورة/صور الفاتورة المرفقة واستخرج كل سطر أصناف. ثم طابق كل سطر مع كتالوج الأصناف التالي (الصيغة: id|الاسم|English|الوحدة|المستودع|أسماء بديلة):
${catalogForAI()}

قواعد:
- match = id الصنف المطابق من الكتالوج فقط إذا كنت واثق أنه نفس المنتج. إذا ما فيه تطابق واضح ضع null.
- qty = الكمية بوحدة الصنف في الكتالوج. إذا الفاتورة بالكرتون والصنف بالحبة أو الكيلو وفي الفاتورة حجم العبوة، حوّل. إذا ما تقدر تحوّل اكتب الكمية كما هي واذكر ذلك في note.
- wh = المستودع الأنسب للسطر (qaf أو kenzo أو kitchen) حتى لو ما فيه تطابق، بناء على نوع المنتج والمورد.
- لكل سطر غير مطابق اقترح name (عربي) و en و unit و cat (فئة من فئات المستودع إن أمكن).
- unitPrice = سعر الوحدة قبل الضريبة إن وُجد، وإلا null.
أرجع JSON فقط بهذا الشكل:
{"supplier":string|null,"number":string|null,"date":"YYYY-MM-DD"|null,"total":number|null,"lines":[{"raw":string,"qty":number,"invUnit":string|null,"unitPrice":number|null,"match":string|null,"confidence":"high"|"medium"|"low","wh":"qaf"|"kenzo"|"kitchen","name":string,"en":string,"unit":string,"cat":string,"note":string|null}]}`;
  try {
    const lim = await S.sample.limits?.().catch(() => null);
    if (lim && !lim.images) throw { code: "noimg" };
    const res = await S.sample.json(prompt, { images: imgs, modelTier: "default" });
    const lines = (res?.lines || []).map((l, k) => {
      const ok = l.match && S.items.has(l.match);
      return { k, raw: l.raw || l.name || "سطر", qty: +l.qty || 0, invUnit: l.invUnit, price: l.unitPrice ?? null, match: ok ? l.match : null, conf: l.confidence, wh: ok ? S.items.get(l.match).wh : (WH[l.wh] ? l.wh : null), sug: { name: l.name || l.raw, en: l.en || "", unit: l.unit || "حبة", cat: l.cat || "" }, note: l.note, skip: false, asked: !ok };
    });
    S.inv = { ...S.inv, supplier: res?.supplier || "", number: res?.number || "", date: res?.date || "", total: res?.total ?? null, lines };
  } catch (e) {
    console.error(e);
    const m = e?.code === "not_granted" ? "ما تم السماح باستخدام Claude لقراءة الفاتورة." : e?.code === "rate_limited" ? "طلبات كثيرة، جرّب بعد دقيقة." : e?.code === "noimg" ? "قراءة الصور غير متاحة في هذا الحساب." : e?.code === "empty" ? "ما لقيت أصناف في الصورة. صوّر الفاتورة أقرب وبإضاءة أوضح، أو أدخلها يدوياً." : e?.code === "api" ? "Claude رفض الطلب: " + (e.message || "") + ". تأكد من المفتاح في الإعدادات." : e?.message && window.__SANAD_LOCAL ? e.message : "ما قدرت أقرأ الفاتورة. تأكد أن الصورة واضحة وجرّب مرة ثانية.";
    el.innerHTML = `<div class="empty">${esc(m)}</div>`; setTimeout(() => rPhoto(el), 4000); return;
  }
  rPhoto(el);
}
function itemOptions(wh, sel) {
  return itemsOf(wh).sort((a, b) => a.cat.localeCompare(b.cat, "ar")).map((i) => `<option value="${esc(i.id)}" ${i.id === sel ? "selected" : ""}>${esc(i.name)} · ${esc(i.unit)}</option>`).join("");
}
function rReview(el) {
  const inv = S.inv, L = inv.lines, unk = L.filter((l) => !l.skip && !l.match).length;
  el.innerHTML = `<div class="card" style="margin-bottom:14px"><div class="fgrid">
    ${recvFields("iv", inv)}</div>
    <p class="muted" style="margin:10px 0 0;font-size:14px">${L.length} سطر · ${L.filter((l) => l.match).length} صنف معروف${unk ? ` · <b style="color:var(--warn)">${unk} يحتاج قرارك</b>` : ""}${inv.total ? ` · إجمالي الفاتورة ${money(inv.total)}` : ""}</p></div>
  <div style="display:grid;gap:10px">${L.map((l) => {
    const it = l.match && S.items.get(l.match);
    return `<div class="line ${!l.match && !l.skip ? "unk" : ""} ${l.skip ? "skip" : ""}" data-k="${l.k}">
      <div class="lh"><span class="raw">${esc(l.raw)}</span>${l.match ? `<span class="tag t-ok">✓ ${esc(it.name)}</span>${wtag(it.wh)}` : l.skip ? `<span class="tag t-mid">متجاهل</span>` : `<span class="tag t-warn">صنف غير معروف</span>`}<button class="btn ghost sm" data-skip>${l.skip ? "استرجاع" : "تجاهل"}</button></div>
      ${l.skip ? "" : !l.match ? `<div class="ask"><b>ما تعرّف النظام على هذا الصنف. وين تحتاجه؟</b>
        <div class="chips">${WHK.map((w) => `<button class="chip" data-pickwh="${w}" aria-pressed="${l.wh === w}"><img src="${WH[w].logo}" alt="">${WH[w].name}</button>`).join("")}</div>
        ${l.wh ? `<div class="row"><select class="inp" data-pick style="flex:1;min-width:200px"><option value="">— اختر صنف موجود في ${WH[l.wh].name} —</option>${itemOptions(l.wh)}</select><span class="muted">أو</span><button class="btn sm pri" data-create>+ أنشئه صنف جديد في ${WH[l.wh].short}</button></div>` : ""}
      </div>` : ""}
      ${l.skip ? "" : `<div class="lg">
        <label class="f"><span>الكمية${it ? " (" + esc(it.unit) + ")" : ""}</span><input class="inp" type="number" step="any" min="0" data-f="qty" value="${l.qty}"></label>
        <label class="f"><span>سعر الوحدة</span><input class="inp" type="number" step="any" min="0" data-f="price" value="${l.price ?? ""}"></label>
        ${l.match ? `<label class="f" style="grid-column:span 2"><span>الصنف</span><select class="inp" data-pick>${itemOptions(it.wh, l.match)}</select></label>` : ""}
      </div>${l.note ? `<span class="muted" style="font-size:13px">ملاحظة: ${esc(l.note)}${l.invUnit ? " · وحدة الفاتورة: " + esc(l.invUnit) : ""}</span>` : ""}`}
    </div>`; }).join("")}</div>
  <div class="row" style="margin-top:16px"><button class="btn pri" id="commit" ${unk ? "disabled" : ""}>اعتماد الاستلام وإضافته للمخزون</button><button class="btn ghost" id="cancelInv">إلغاء</button>${unk ? `<span class="muted">حدد مكان الأصناف غير المعروفة أو تجاهلها أولاً</span>` : ""}</div>`;
  el.querySelectorAll(".line").forEach((box) => {
    const l = L[+box.dataset.k];
    box.querySelector("[data-skip]").onclick = () => { l.skip = !l.skip; rReview(el); };
    box.querySelectorAll("[data-pickwh]").forEach((b) => b.onclick = () => { l.wh = b.dataset.pickwh; rReview(el); });
    box.querySelectorAll("[data-pick]").forEach((s) => s.onchange = () => { if (s.value) { l.match = s.value; l.learn = true; rReview(el); } });
    box.querySelectorAll("[data-f]").forEach((n) => n.oninput = () => { l[n.dataset.f] = n.value === "" ? null : +n.value; });
    const c = box.querySelector("[data-create]");
    if (c) c.onclick = () => itemForm({ ...l.sug, wh: l.wh, cat: l.sug.cat, aliases: [l.raw], cost: l.price || "", qty: "" }, (id) => { l.match = id; rReview(el); });
  });
  if (!inv.at) inv.at = now();
  bindRecv("iv", inv, el);
  $("#cancelInv", el).onclick = () => { S.inv = null; rPhoto(el); };
  $("#commit", el).onclick = guard(async () => {
    const b = $("#commit", el); b.disabled = true; b.innerHTML = `<span class="spin"></span> جاري الحفظ`;
    const ref = inv.number ? "#" + inv.number : "", supplier = (inv.supplier || "").trim(), at = inv.at || now();
    let n = 0;
    for (const l of L) {
      if (l.skip || !l.match || !(l.qty > 0)) continue;
      await move(l.match, "receive", l.qty, { cost: l.price || 0, ref, supplier, at, note: "فاتورة" });
      if (l.learn) { const it = S.items.get(l.match); const al = [...new Set([...(it.aliases || []), l.raw])].slice(-12); await patchItem(l.match, { aliases: al }); }
      n++;
    }
    try { await S.db.collection("invoices").add({ supplier, number: inv.number, date: inv.date, receivedAt: at, total: inv.total, lines: L.filter((l) => !l.skip && l.match).map((l) => ({ item: l.match, qty: l.qty, price: l.price, raw: l.raw })), by: S.uid || "", at: now() }); } catch (e) { console.error(e); }
    S.inv = null; toast(`تم استلام ${n} صنف وتحديث المخزون`); go("moves");
  });
}
function rManual(el) {
  const M = S.manual, w = S.mwh || "qaf";
  if (!S.mmeta) S.mmeta = { supplier: "", number: "", at: now() };
  el.innerHTML = `<div class="card" style="display:grid;gap:12px">
    <div class="chips">${WHK.map((x) => `<button class="chip" data-mwh="${x}" aria-pressed="${w === x}"><img src="${WH[x].logo}" alt="">${WH[x].name}</button>`).join("")}</div>
    <form id="mf" class="lg" style="align-items:end">
      <label class="f"><span>الصنف</span><input class="inp" name="it" list="mlist" placeholder="ابدأ اكتب اسم الصنف" required autocomplete="off"><datalist id="mlist">${itemsOf(w).map((i) => `<option value="${esc(i.name)}">${esc(i.en)} · ${esc(i.unit)}</option>`).join("")}</datalist></label>
      <label class="f"><span>الكمية</span><input class="inp" name="qty" type="number" step="any" min="0" required></label>
      <label class="f"><span>سعر الوحدة</span><input class="inp" name="price" type="number" step="any" min="0"></label>
      <button class="btn" type="submit">إضافة للقائمة</button>
    </form>
    <p class="muted" id="mmsg" style="margin:0;font-size:14px"></p></div>
  ${M.length ? `<table class="tbl" style="margin-top:14px"><thead><tr><th>الصنف</th><th>المستودع</th><th class="num">الكمية</th><th class="num">السعر</th><th></th></tr></thead><tbody>${M.map((r, k) => { const i = S.items.get(r.id); return `<tr><td>${esc(i?.name)}</td><td>${wtag(i?.wh)}</td><td class="num">${fmt(r.qty)} ${esc(i?.unit)}</td><td class="num">${r.price ? money(r.price) : "—"}</td><td><button class="btn ghost sm" data-mrm="${k}">حذف</button></td></tr>`; }).join("")}</tbody></table>
   <div class="card fgrid" style="margin-top:12px">${recvFields("mn", S.mmeta)}<div style="display:flex;align-items:end"><button class="btn pri" id="mcommit" style="width:100%">اعتماد ${M.length} صنف</button></div></div>` : ""}`;
  if (M.length) bindRecv("mn", S.mmeta, el);
  el.querySelectorAll("[data-mwh]").forEach((b) => b.onclick = () => { S.mwh = b.dataset.mwh; rManual(el); });
  el.querySelectorAll("[data-mrm]").forEach((b) => b.onclick = () => { M.splice(+b.dataset.mrm, 1); rManual(el); });
  const f = $("#mf", el); f.it.focus();
  f.onsubmit = (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const q = norm(d.it);
    const it = itemsOf(w).find((i) => norm(i.name) === q || norm(i.en) === q) || itemsOf(w).find((i) => norm(i.name).includes(q));
    if (!it) { $("#mmsg", el).innerHTML = `ما لقيت "${esc(d.it)}" في ${WH[w].name}. <button class="btn sm" id="mnew">+ أنشئه صنف جديد</button>`; $("#mnew", el).onclick = () => itemForm({ name: d.it, wh: w, cost: d.price }, (id) => { M.push({ id, qty: +d.qty, price: +d.price || 0 }); rManual(el); }); return; }
    M.push({ id: it.id, qty: +d.qty, price: +d.price || 0 }); rManual(el);
  };
  const c = $("#mcommit", el);
  if (c) c.onclick = guard(async () => { c.disabled = true; const mm = S.mmeta, ref = mm.number ? "#" + mm.number : ""; for (const r of M) await move(r.id, "receive", r.qty, { cost: r.price, ref, supplier: (mm.supplier || "").trim(), at: mm.at || now(), note: "إدخال يدوي" }); toast(`تم استلام ${M.length} صنف`); S.manual = []; S.mmeta = null; go("moves"); });
}

// ===================== COUNT (الجرد) =====================
function vCount(v) {
  const open = S.counts.find((c) => c.id === S.countId) || S.counts.find((c) => c.status === "open");
  if (open) return countSheet(v, open);
  v.innerHTML = `<div class="top"><div><h1>الجرد</h1><p>اختر المستودع، عدّ الموجود فعلياً، والنظام يطلع لك الفروقات ويحدّث المخزون</p></div></div>
  <div class="grid3">${WHK.map((w) => { const last = S.counts.find((c) => c.wh === w && c.status === "closed"); return `<div class="card whcard" style="--c:${WH[w].c};cursor:default"><div class="whh"><img src="${WH[w].logo}" alt=""><div><b>${WH[w].name}</b><div class="muted" style="font-size:13px">${last ? "آخر جرد " + when(last.closedAt) : "ما تم جرده بعد"}</div></div></div><button class="btn pri" data-start="${w}">بدء جرد ${WH[w].short}</button></div>`; }).join("")}</div>
  <h2 class="sec">الجرد السابق</h2>
  ${S.counts.filter((c) => c.status === "closed").length ? `<table class="tbl stack"><thead><tr><th>المستودع</th><th>التاريخ</th><th class="num">أصناف معدودة</th><th class="num">فروقات</th><th class="num">قيمة الفرق</th></tr></thead><tbody>${S.counts.filter((c) => c.status === "closed").map((c) => `<tr><td>${wtag(c.wh)}</td><td>${when(c.closedAt)}</td><td class="num">${fmt(c.summary?.counted)}</td><td class="num">${fmt(c.summary?.diffs)}</td><td class="num">${c.summary?.value ? money(c.summary.value) : "—"}</td></tr>`).join("")}</tbody></table>` : `<div class="empty">ما فيه جرد سابق.</div>`}`;
  v.querySelectorAll("[data-start]").forEach((b) => b.onclick = guard(async () => {
    const ref = await S.db.collection("counts").add({ wh: b.dataset.start, status: "open", lines: {}, by: S.uid || "", startedAt: now() });
    S.countId = ref.id; S.counts.unshift({ id: ref.id, wh: b.dataset.start, status: "open", lines: {}, startedAt: now() }); render();
  }));
}
let saveT = null;
function countSheet(v, c) {
  S.countId = c.id; const lines = (S.cdraft && S.cdraft.id === c.id) ? S.cdraft.lines : (S.cdraft = { id: c.id, lines: { ...(c.lines || {}) } }).lines;
  const its = itemsOf(c.wh), q = norm(S.cq || "");
  const shown = its.filter((i) => !q || norm(i.name + " " + i.en).includes(q));
  const byCat = {}; shown.forEach((i) => (byCat[i.cat] ||= []).push(i));
  const done = Object.keys(lines).filter((k) => lines[k] !== "" && lines[k] != null).length;
  const diffs = its.filter((i) => lines[i.id] != null && lines[i.id] !== "" && +lines[i.id] !== +i.qty);
  const dval = diffs.reduce((s, i) => s + (+lines[i.id] - i.qty) * (i.cost || 0), 0);
  v.innerHTML = `<div class="top"><div><h1>جرد ${WH[c.wh].name}</h1><p>بدأ ${when(c.startedAt)} · ${done} من ${its.length} صنف معدود · <span id="saved" class="muted">محفوظ</span></p></div>
  <div class="row"><button class="btn" id="cAbort">إلغاء الجرد</button><button class="btn pri" id="cClose" ${done ? "" : "disabled"}>اعتماد الجرد (${diffs.length} فرق)</button></div></div>
  <div class="row" style="margin-bottom:12px"><input class="inp" id="cq" placeholder="ابحث عن صنف" value="${esc(S.cq || "")}" style="max-width:340px"><span class="muted" style="font-size:14px">اكتب الكمية اللي عديتها فعلياً. اترك الخانة فاضية للأصناف اللي ما عديتها.${dval ? ` · قيمة الفروقات ${money(dval)}` : ""}</span></div>
  <table class="tbl stack cnt"><thead><tr><th>الصنف</th><th class="num">المسجل بالنظام</th><th>العدد الفعلي</th><th class="num">الفرق</th></tr></thead><tbody>
  ${Object.entries(byCat).map(([cat, arr]) => `<tr class="cat"><td colspan="4">${esc(cat)}</td></tr>` + arr.map((i) => { const val = lines[i.id] ?? ""; const d = val === "" ? null : +val - (+i.qty || 0); return `<tr><td class="iname"><b>${esc(i.name)}</b><small>${esc(i.en)}</small></td><td class="num">${fmt(i.qty)} ${esc(i.unit)}</td><td><input class="inp" type="number" inputmode="decimal" step="any" min="0" data-c="${esc(i.id)}" value="${esc(val)}" aria-label="عدد ${esc(i.name)}"> <span class="muted">${esc(i.unit)}</span></td><td class="num" data-d="${esc(i.id)}">${d == null ? "" : d === 0 ? `<span class="tag t-ok">مطابق</span>` : `<span class="${d > 0 ? "var-pos" : "var-neg"}">${d > 0 ? "+" : ""}${fmt(d)}</span>`}</td></tr>`; }).join("")).join("")}
  </tbody></table>`;
  $("#cq").oninput = (e) => { S.cq = e.target.value; clearTimeout(S._ct); S._ct = setTimeout(() => { render(); const n = $("#cq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
  v.querySelectorAll("[data-c]").forEach((n) => {
    n.oninput = () => {
      const id = n.dataset.c, i = S.items.get(id); lines[id] = n.value === "" ? null : +n.value;
      if (lines[id] == null) delete lines[id];
      const cell = v.querySelector(`[data-d="${CSS.escape(id)}"]`), d = n.value === "" ? null : +n.value - (+i.qty || 0);
      cell.innerHTML = d == null ? "" : d === 0 ? `<span class="tag t-ok">مطابق</span>` : `<span class="${d > 0 ? "var-pos" : "var-neg"}">${d > 0 ? "+" : ""}${fmt(d)}</span>`;
      const nd = its.filter((x) => lines[x.id] != null && +lines[x.id] !== +x.qty).length, cb = $("#cClose");
      cb.disabled = !Object.keys(lines).length; cb.textContent = `اعتماد الجرد (${nd} فرق)`;
      $("#saved").textContent = "يحفظ…"; clearTimeout(saveT);
      saveT = setTimeout(guard(async () => { await S.db.doc("counts/" + c.id).update({ lines: { ...lines } }).catch(async () => S.db.doc("counts/" + c.id).set({ ...c, lines: { ...lines } })); const s = $("#saved"); if (s) s.textContent = "محفوظ"; }), 1200);
    };
    n.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const all = [...v.querySelectorAll("[data-c]")]; all[all.indexOf(n) + 1]?.focus(); } };
  });
  $("#cAbort").onclick = () => { const b = $("#cAbort"); if (b.dataset.sure) { guard(async () => { await S.db.doc("counts/" + c.id).delete(); S.counts = S.counts.filter((x) => x.id !== c.id); S.countId = null; S.cdraft = null; render(); })(); } else { b.dataset.sure = 1; b.textContent = "متأكد؟ اضغط مرة ثانية"; } };
  $("#cClose").onclick = guard(async () => {
    const b = $("#cClose"); b.disabled = true; b.innerHTML = `<span class="spin"></span> جاري الاعتماد`; clearTimeout(saveT);
    let n = 0, df = 0, val = 0;
    for (const [id, q] of Object.entries(lines)) {
      const i = S.items.get(id); if (!i || q == null) continue; n++;
      const d = +q - (+i.qty || 0);
      if (d !== 0) { df++; val += d * (i.cost || 0); await move(id, "count", d, { note: "جرد " + WH[c.wh].short }); }
    }
    const summary = { counted: n, diffs: df, value: Math.round(val * 100) / 100 };
    await S.db.doc("counts/" + c.id).set({ wh: c.wh, status: "closed", lines: { ...lines }, by: c.by || S.uid || "", startedAt: c.startedAt, closedAt: now(), summary });
    S.countId = null; S.cdraft = null; S.cq = ""; toast(`تم اعتماد الجرد: ${n} صنف، ${df} فرق`); render();
  });
}

// ===================== SETTINGS + FOODICS =====================
const FPATH = "~/.sanad/foodics.json";
async function fcfg() { try { return JSON.parse(await S.desktop.fs.readFile(FPATH, "utf8")); } catch { return { token: "", env: "prod", wh: "kenzo" }; } }
async function fcall(cfg, path) {
  if (!/^[A-Za-z0-9._\-]+$/.test(cfg.token || "")) throw new Error("المفتاح فيه رموز غير صالحة");
  const base = cfg.env === "sandbox" ? "https://api-sandbox.foodics.com/v5" : "https://api.foodics.com/v5";
  const r = await S.desktop.childProcess.exec(`curl -s -m 30 -H "Authorization: Bearer ${cfg.token}" -H "Accept: application/json" "${base}${path}"`, { timeout: 40000 });
  if (r.code !== 0) throw new Error("فشل الاتصال (" + r.code + ")");
  let j; try { j = JSON.parse(r.stdout); } catch { throw new Error("رد غير مفهوم من فودكس"); }
  if (j.message && !j.data) throw new Error(j.message);
  return j;
}
function vSettings(v) {
  const full = !!S.desktop?.fs;
  v.innerHTML = `<div class="top"><div><h1>الإعدادات وفودكس</h1><p>ربط فودكس، تصدير الأصناف، ومعلومات التطبيق</p></div></div>
  ${window.__SANAD_LOCAL ? localSettings() : ""}
  <div class="card" style="display:grid;gap:12px;margin-top:14px">
    <h2 style="font-size:20px">الربط مع فودكس</h2>
    ${full ? `<p class="muted" style="margin:0">المفتاح يُحفظ على هذا الجهاز فقط (مو في قاعدة البيانات المشتركة). تحصل عليه من لوحة فودكس: الإعدادات ← التطبيقات ← API.</p>
    <div class="fgrid"><label class="f"><span>مفتاح API (Access Token)</span><input class="inp" id="ftok" type="password" dir="ltr" autocomplete="off"></label>
    <label class="f"><span>البيئة</span><select class="inp" id="fenv"><option value="prod">الحساب الفعلي</option><option value="sandbox">تجريبي (Sandbox)</option></select></label>
    <label class="f"><span>الأصناف الجديدة من فودكس تروح إلى</span><select class="inp" id="fwh">${WHK.map((w) => `<option value="${w}">${WH[w].name}</option>`).join("")}</select></label></div>
    <div class="row"><button class="btn" id="fsave">حفظ</button><button class="btn" id="ftest">اختبار الاتصال</button><button class="btn pri" id="fpull">جلب الأصناف من فودكس</button></div>
    <p id="fmsg" class="muted" style="margin:0"></p>`
    : `<div class="note">${window.__SANAD_LOCAL ? "ربط فودكس يحتاج خادم صغير يوصل بين التطبيق وفودكس، وهذا الخطوة الجاية بعد التجربة." : "ربط فودكس يشتغل من نسخة التطبيق المثبتة على الماك أو الويندوز، لأن المتصفح يمنع الاتصال المباشر بخوادم فودكس. ثبّت التطبيق من الزر في القائمة الجانبية، وافتحه من تطبيقاتك."}</div>`}
  </div>
  <div class="card" style="display:grid;gap:10px;margin-top:14px">
    <h2 style="font-size:20px">تصدير</h2>
    <p class="muted" style="margin:0">ملف Excel بكل الأصناف والكميات والمستويات، تقدر تستورده في فودكس أو تحتفظ فيه.</p>
    <div class="row">${S.downloads ? `<button class="btn" id="csvAll">تنزيل كل الأصناف (CSV)</button>` : `<span class="muted">التنزيل غير متاح في هذا العرض</span>`}</div>
  </div>
  <div class="card" style="display:grid;gap:8px;margin-top:14px">
    <h2 style="font-size:20px">عن التطبيق</h2>
    <p style="margin:0">مستودع سند · الإصدار 1.0 · ${fmt(S.items.size)} صنف · ${fmt(S.moves.length)} حركة محملة</p>
    <p class="muted" style="margin:0;font-size:14px">البيانات مشتركة لكل من تشاركه التطبيق: شارك الرابط مع موظفيك بصلاحية "مساهم" عشان يقدرون يستلمون ويجردون. صلاحية "مشاهد" تقرأ بس.</p>
  </div>`;
  if (window.__SANAD_LOCAL) bindLocalSettings();
  const ca = $("#csvAll"); if (ca) ca.onclick = () => saveCsv("sanad-items.csv", [["المستودع","الفئة","الصنف","Item","SKU","الوحدة","الموجود","الحد الأدنى","المستوى","يحتاج","التكلفة","النوع"], ...[...S.items.values()].map((i) => [WH[i.wh]?.name, i.cat, i.name, i.en, i.sku, i.unit, i.qty, i.min, i.par, need(i), i.cost, i.kind === "asset" ? "معدة" : "مادة"])]);
  if (!full) return;
  const msg = (t) => $("#fmsg").textContent = t;
  fcfg().then((c) => { $("#ftok").value = c.token || ""; $("#fenv").value = c.env || "prod"; $("#fwh").value = c.wh || "kenzo"; });
  const cur = () => ({ token: $("#ftok").value.trim(), env: $("#fenv").value, wh: $("#fwh").value });
  $("#fsave").onclick = async () => { try { await S.desktop.fs.mkdir("~/.sanad", { recursive: true }); await S.desktop.fs.writeFile(FPATH, JSON.stringify(cur()), "utf8"); msg("تم الحفظ على هذا الجهاز"); } catch (e) { msg("ما قدرت أحفظ: " + e.message); } };
  $("#ftest").onclick = async () => { msg("أختبر…"); try { const j = await fcall(cur(), "/whoami"); msg("✓ متصل: " + (j.data?.business?.name || j.data?.user?.name || "تم")); } catch (e) { msg("✗ " + e.message); } };
  $("#fpull").onclick = guard(async () => {
    const cfg = cur(); let page = 1, last = 1, got = [];
    do { msg(`أجلب صفحة ${page}…`); const j = await fcall(cfg, "/inventory_items?page=" + page); got = got.concat(j.data || []); last = j.meta?.last_page || 1; page++; } while (page <= last && page < 40);
    let linked = 0, created = 0;
    for (const f of got) {
      const nm = f.name_localized || f.name || "", en = f.name || "";
      let it = [...S.items.values()].find((i) => (i.foodicsId && i.foodicsId === f.id) || (f.sku && i.sku === f.sku)) || [...S.items.values()].find((i) => norm(i.en) === norm(en) || norm(i.name) === norm(nm));
      if (it) { if (it.foodicsId !== f.id || (!it.sku && f.sku)) { await patchItem(it.id, { foodicsId: f.id, sku: it.sku || f.sku || "", cost: it.cost || +f.cost || 0 }); linked++; } }
      else { await newItem({ wh: cfg.wh, cat: "من فودكس", name: nm || en, en, unit: f.storage_unit || "حبة", sku: f.sku || "", cost: +f.cost || 0, foodicsId: f.id }); created++; }
    }
    msg(`✓ ${got.length} صنف في فودكس · ربطت ${linked} · أضفت ${created} جديد`); render();
  });
}

function localSettings() {
  const key = localStorage.getItem("sanad-ai-key") || "";
  return `<div class="card" style="display:grid;gap:12px">
    <h2 style="font-size:20px">هذا الجهاز</h2>
    <p class="muted" style="margin:0">هذي نسخة تجريبية: البيانات محفوظة على هذا الجهاز فقط، وما تتشارك مع أجهزة ثانية. خذ نسخة احتياطية قبل ما تمسح Safari.</p>
    <div class="fgrid">
      <label class="f"><span>اسمك</span><input class="inp" id="lname" value="${esc(localStorage.getItem("sanad-name") || "")}"></label>
      <label class="f"><span>قراءة الفواتير</span><select class="inp" id="lmode"><option value="ocr" ${key ? "" : "selected"}>على الجهاز (مجاني، دقة متوسطة)</option><option value="ai" ${key ? "selected" : ""}>Claude (أدق، يحتاج مفتاح API)</option></select></label>
      <label class="f" id="lkeyw" style="${key ? "" : "display:none"};grid-column:1/-1"><span>مفتاح Anthropic API (يبقى على هذا الجهاز)</span><input class="inp" id="lkey" type="password" dir="ltr" autocomplete="off" value="${esc(key)}" placeholder="sk-ant-..."></label>
    </div>
    <div class="row"><button class="btn" id="lsave">حفظ</button><button class="btn" id="lexp">نسخة احتياطية</button><label class="btn" style="cursor:pointer">استرجاع نسخة<input type="file" id="limp" accept="application/json,.json" hidden></label><span class="sp"></span><button class="btn ghost" id="lreset" style="color:var(--bad)">مسح كل البيانات</button></div>
    <p id="lmsg" class="muted" style="margin:0"></p>
  </div>`;
}
function bindLocalSettings() {
  const msg = (t) => $("#lmsg").textContent = t;
  $("#lmode").onchange = (e) => { $("#lkeyw").style.display = e.target.value === "ai" ? "" : "none"; };
  $("#lsave").onclick = () => { try { localStorage.setItem("sanad-name", $("#lname").value.trim()); localStorage.setItem("sanad-ai-key", $("#lmode").value === "ai" ? $("#lkey").value.trim() : ""); $("#who").textContent = $("#lname").value.trim() ? "مرحباً " + $("#lname").value.trim() : "—"; msg("تم الحفظ"); } catch { msg("ما قدرت أحفظ"); } };
  $("#lexp").onclick = () => S.downloads.save({ filename: "sanad-backup-" + new Date().toISOString().slice(0, 10) + ".json", data: new Blob([window.__sanadBackup.exportJSON()], { type: "application/json" }) });
  $("#limp").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { window.__sanadBackup.importJSON(await f.text()); msg("تم استرجاع النسخة"); } catch (er) { msg("الملف غير صالح"); } };
  $("#lreset").onclick = () => { const b = $("#lreset"); if (b.dataset.sure) window.__sanadBackup.reset(); else { b.dataset.sure = 1; b.textContent = "متأكد؟ اضغط مرة ثانية"; } };
}

// ===================== events =====================
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-go],[data-wh],[data-item],[data-close]"); if (!t) return;
  if (t.matches("[data-close]")) return closeDlg();
  if (t.dataset.item && !e.target.closest("input,select,button:not([data-item])")) return itemPanel(t.dataset.item);
  if (t.dataset.go) return go(t.dataset.go, t.dataset.wh);
  if (t.dataset.wh && !t.closest(".dlg")) { S.wh = t.dataset.wh; render(); }
});
window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (VIEWS.some(([k]) => k === h) && h !== S.view) { S.view = h; render(); } });

// ===================== boot =====================
async function drawIconURL() {
  const img = new Image(); img.src = "img/icon-256.png"; await img.decode();
  const c = document.createElement("canvas"); c.width = c.height = 256; c.getContext("2d").drawImage(img, 0, 0, 256, 256); return c.toDataURL("image/png");
}
async function boot() {
  const h = location.hash.slice(1); if (VIEWS.some(([k]) => k === h)) S.view = h;
  render();
  let cl = window.claude;
  for (let k = 0; k < 30 && !cl?.use; k++) { await new Promise((r) => setTimeout(r, 100)); cl = window.claude; }
  if (!cl?.use) { S.loaded = true; $("#view").innerHTML = `<div class="empty">هذا التطبيق يحتاج يشتغل داخل Claude عشان يوصل لقاعدة البيانات.</div>`; return; }
  const [db, user, sample, desktop, downloads] = await Promise.all(["db", "user", "sample", "desktop", "downloads"].map((n) => cl.use(n).catch(() => null)));
  Object.assign(S, { db, user, sample, desktop, downloads });
  // desktop: icon + install button
  if (desktop?.app) drawIconURL().then((u) => desktop.app.dock.setIcon(u)).catch(console.error);
  if (desktop && !desktop.fs && desktop.install) {
    const st = await desktop.install.state().catch(() => "unavailable");
    if (st === "available" || (st === "installed" && desktop.install.open)) {
      const b = document.createElement("button"); b.textContent = st === "installed" ? "فتح تطبيق الماك" : "تثبيت كتطبيق ماك / ويندوز";
      b.onclick = () => desktop.install[st === "installed" ? "open" : "request"]().catch(console.error);
      $("#installSlot").appendChild(b);
    }
  }
  if (user) {
    S.uid = await user.id?.().catch(() => null);
    user.me?.().then((m) => { $("#who").textContent = m?.name ? "مرحباً " + m.name : (window.__SANAD_LOCAL ? "نسخة تجريبية على هذا الجهاز" : "مسجل الدخول"); }).catch(() => {});
    user.can?.("data.write").then((c) => { if (c === false) { S.canWrite = false; toast("صلاحيتك قراءة فقط"); } }).catch(() => {});
  }
  if (!db) { S.loaded = true; $("#view").innerHTML = `<div class="empty">سجّل دخولك في Claude عشان تشوف المخزون.</div>`; return; }
  const to = setTimeout(() => { if (!S.loaded) { S.loaded = true; render(); toast("الاتصال بطيء، البيانات ممكن تكون ناقصة"); } }, 10000);
  db.collection("items").onSnapshot((snap) => {
    S.items = new Map(snap.docs.map((d) => [d.id, { ...d.data(), id: d.id }]));
    if (!snap.metadata.fromCache) { clearTimeout(to); }
    S.loaded = true;
    if (!$("#dlg") && !document.activeElement?.matches("input,select,textarea")) render(); else navRender();
  }, (e) => { clearTimeout(to); S.loaded = true; render(); toast("ما قدرت أحمّل الأصناف"); console.error(e); });
  db.collection("moves").orderBy("at", "desc").limit(300).onSnapshot((snap) => {
    S.moves = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    if (S.loaded && (S.view === "moves" || S.view === "home") && !$("#dlg")) render();
  }, console.error);
  db.collection("counts").orderBy("startedAt", "desc").limit(40).onSnapshot((snap) => {
    S.counts = snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    if (S.loaded && S.view === "count" && !document.activeElement?.matches("input")) render();
  }, console.error);
}
boot();
}
