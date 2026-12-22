// Taps, saving, price updates. Views live in ui.js, the planner in engine.js.
import { PRODUCTS } from "./data/products.js";
import { RECIPES } from "./data/recipes.js";
import { SLOT_NAME, DAYS } from "./data/base.js";
import { OUT, makePlan, evaluate, repair, alternatives, withDish, groupKeys, pinMeal, closeShopping, cellKey, planDays, parseDate, addDays, isoDate, weekday, daysBetween, slotsOver, household, eatersOf, weeklyEaters, guestsOf, portionsAt, personById, storeOf } from "./engine.js";
import { loadState, newerFeed, feedOk } from "./state.js";
import { nav, planView, weekView, listView, profileView, sheetView, shareText, budgetRange, budgetHint, amount, openItems } from "./ui.js";

const VERSION = "22.12.2026";
const CONFIG = { goatcounter: "wochentopf", feedbackUrl: "" }; // feedbackUrl: a form link; empty = share menu
const SAVE_KEY = "wochentopf-v1", FEED_KEY = "wochentopf-prices";
const EMBEDDED_FEED = /*PRICE_FEED*/null; // build.mjs puts the latest prices here for the first offline start
const inClaude = !!window.claude?.use, standalone = !inClaude;

const read = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode: runs without saving */ } };
const $ = sel => document.querySelector(sel);

let S = loadState(read(SAVE_KEY));
let feed = newerFeed(EMBEDDED_FEED, read(FEED_KEY));
let tab = S.plan ? "week" : "plan", sheet = null, startId = null;
let db = null, sample = null;
const ai = { on: false, busy: false, text: "", pid: null };

/* ---------- Counting visits (no cookies, nothing personal) ---------- */
function track(event) {
  if (!CONFIG.goatcounter || inClaude || location.hostname === "localhost") return;
  const q = new URLSearchParams({ p: "/" + event, s: screen.width, rnd: Math.random().toString(36).slice(2), ...(event && { e: "true" }) });
  fetch(`https://${CONFIG.goatcounter}.goatcounter.com/count?${q}`, { mode: "no-cors", keepalive: true, credentials: "omit" }).catch(() => {});
}

/* ---------- Saving ---------- */
let saveTimer = 0;
function save() {
  clearTimeout(saveTimer); saveTimer = 0;
  write(SAVE_KEY, S);
  db?.set(JSON.parse(JSON.stringify(S))).catch(() => {});
}
const saveSoon = () => { clearTimeout(saveTimer); saveTimer = setTimeout(save, 500); };
addEventListener("pagehide", () => saveTimer && save());
document.addEventListener("visibilitychange", () => { if (document.hidden) { if (saveTimer) save(); } else { render(); keepAwake(); } });

/* ---------- When the week starts ---------- */
function startChoice() {
  const now = new Date(), hour = now.getHours(), toMonday = (7 - weekday(now)) % 7 || 7;
  const label = d => d.toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  const options = [["today", "Heute", 0], ["tomorrow", "Morgen", 1], ...(toMonday > 1 ? [["monday", "Montag", toMonday]] : [])].map(([id, name, n]) => ({ id, name, date: addDays(now, n), hint: label(addDays(now, n)) }));
  const chosen = options.find(o => o.id === startId) || options[hour >= 18 ? 1 : 0];
  const over = chosen.id === "today" ? slotsOver(hour) : new Set();
  const first = ["bf", "lunch", "dinner"].find(s => !over.has(s) && S.meals[s]);
  return { options, id: chosen.id, date: isoDate(chosen.date), over, note: over.size ? (first ? `Heute geht es mit ${first === "lunch" ? "dem Mittagessen" : "dem Abendessen"} los.` : "Heute ist keine Mahlzeit mehr übrig, morgen geht es los.") : "" };
}

/* ---------- Showing ---------- */
const context = () => ({ S, feed, today: new Date(), ev: S.plan && evaluate(S, feed, S.plan), start: startChoice(), options: sheet?.options, canShare: standalone && !!navigator.share, standalone, version: VERSION, ai });
const VIEWS = { plan: planView, week: weekView, list: listView, profile: profileView };

// replace HTML but keep keyboard focus and scroll position where they were
function paint(el, html, sameScroll) {
  const f = el.contains(document.activeElement) ? document.activeElement : null;
  const mark = f && (f.id ? `#${f.id}` : Object.entries(f.dataset).filter(([, v]) => v).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}="${CSS.escape(v)}"]`).join(""));
  const top = el.querySelector(".body")?.scrollTop;
  el.innerHTML = html;
  if (sameScroll && top) { const b = el.querySelector(".body"); if (b) b.scrollTop = top; }
  if (mark) el.querySelector(mark)?.focus({ preventScroll: true });
}
function render() {
  document.body.classList.toggle("hide-nutri", !S.showNutri);
  const ctx = context();
  paint($("#nav"), nav(tab));
  paint($("#view"), VIEWS[tab](ctx));
  if (sheet) renderSheet(true, ctx);
}
function renderSheet(sameScroll, ctx = context()) {
  const el = $("#sheet"), html = sheetView(ctx, sheet);
  if (!html) return closeSheet();
  paint($("#sheetContent"), html, sameScroll);
  if (!el.open) { el.showModal(); el.querySelector("h2").tabIndex = -1; el.querySelector("h2").focus(); }
}
const SHEET_START = { share: { format: "simple" }, fixed: { days: "5", slot: "bf", rid: "broetchenKlassik" } };
function openSheet(type, data = {}) { sheet = { type, ...SHEET_START[type], ...data }; ai.text = ""; renderSheet(false); keepAwake(); }
function closeSheet() { sheet = null; if ($("#sheet").contains($("#toast"))) document.body.append($("#toast")); if ($("#sheet").open) $("#sheet").close(); keepAwake(); }
function go(next) {
  if (next !== tab) track("tab-" + next);
  tab = next; closeSheet(); render(); scrollTo(0, 0);
  if (tab === "week") scrollToToday();
}
function scrollToToday(smooth) {
  const i = S.plan ? daysBetween(parseDate(S.plan.start), new Date()) : -1;
  if (i > 0 && i < 7) $(`#day-${i}`)?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
}
// the screen stays on while a recipe is open
let wake = null;
async function keepAwake() {
  const want = sheet?.type === "meal" && !document.hidden;
  if (!want) { wake?.release().catch(() => {}); wake = null; return; }
  if (!wake || wake.released) try { wake = await navigator.wakeLock?.request("screen"); } catch { /* not allowed: fine */ }
}

let toastTimer = 0, undo = null;
function toast(text, onUndo) {
  const el = $("#toast");
  el.textContent = text; undo = onUndo || null;
  if (undo) el.insertAdjacentHTML("beforeend", '<button data-act="undo">Rückgängig</button>');
  if (el.matches(":popover-open")) el.hidePopover();
  ($("#sheet").open ? $("#sheet") : document.body).append(el); // outside an open sheet nothing can be tapped
  el.showPopover?.();
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.matches(":popover-open") && el.hidePopover(), undo ? 6000 : 2600);
}
const restore = () => { const before = JSON.stringify(S); return () => { S = loadState(JSON.parse(before)); save(); render(); }; };
const done = () => { save(); render(); };
// after typing: leaving the field by tapping a button must not redraw the page before that tap has landed
const doneTyping = () => { save(); setTimeout(render, 250); };

/* ---------- Changing the plan ---------- */
function createPlan() {
  const back = S.plan && restore(), old = S.plan, first = !old, start = startChoice();
  const age = old ? daysBetween(parseDate(old.start), new Date()) : 0;
  let carried = [];
  if (old && age > 4) { // last week is over: leftovers to the pantry, its dishes take a break, one-off guests are gone
    if (!S.shopDone) { const r = closeShopping(S, evaluate(S, feed, old).items); S.pantry = r.pantry; carried = r.added; }
    S.recent = [...new Set([...Object.values(old.cells).filter(c => !c.fixed).map(c => c.r), ...S.recent])].slice(0, 26);
    S.mealPersons = {}; S.mealEaters = {}; S.mealGuests = {};
  }
  S.shopDone = false; S.pantrySnap = {}; S.swaps = {}; S.checked = {}; S.home = {};
  S.seed = Math.floor(Math.random() * 1e9);
  const { plan, missing } = makePlan(S, feed, { start: start.date, over: start.over, seed: S.seed });
  if (!Object.keys(plan.cells).length) { back?.(); toast("Mit diesen Einstellungen bleibt kein Gericht übrig. Lass etwas mehr zu."); return; }
  S.plan = plan; track("plan-erstellt"); save(); go("week");
  const NAMES = { main: "Hauptgericht", bf: "Frühstück", sn: "Snack" };
  if (missing.length) toast(`Mit deinen Ausschlüssen gibt es kein passendes ${missing.map(m => NAMES[m]).join(" und ")}.`, back);
  else if (carried.length) toast(`Vorrat aus letzter Woche eingeplant: ${carried.slice(0, 2).map(a => PRODUCTS[a.pid].name).join(", ")}${carried.length > 2 ? " und mehr" : ""}.`, back);
  else if (!first) toast("Neuer Plan erstellt.", back);
}
// after a change in taste or company: swap only what no longer fits
function adapt(message, back) {
  let changed = [];
  if (S.plan) { const r = repair(S, feed, S.plan); S.plan = r.plan; changed = r.changed; }
  save(); render();
  const swapped = changed.length === 1 ? `${RECIPES[changed[0].from].name} wurde zu ${RECIPES[changed[0].to].name}.` : changed.length ? `${changed.length} Gerichte getauscht.` : "";
  if (message || swapped) toast([message, swapped].filter(Boolean).join(" "), back);
}
function budgetFor(change) { // more or fewer people: same budget per head
  const before = Math.max(1, household(S)); change();
  const { min, max } = budgetRange(S);
  S.budget = Math.min(max, Math.max(min, Math.round(S.budget * Math.max(1, household(S)) / before)));
}
const toggle = (list, id) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const actions = {
  tab: d => go(d.tab),
  sheet: d => openSheet(d.type, { ...(d.key && { key: d.key }), ...(d.pid && { pid: d.pid }) }),
  close: () => closeSheet(),
  undo: () => { const f = undo; undo = null; if ($("#toast").matches(":popover-open")) $("#toast").hidePopover(); f?.(); },

  // Planen
  store: d => { S.store = d.id; done(); },
  persons: d => { budgetFor(() => { S.persons = clamp(S.persons + +d.by, 1, 8); }); done(); },
  guests: d => { budgetFor(() => { S.guests = clamp((S.guests || 0) + +d.by, 0, 8); }); done(); },
  personOn: d => { const back = restore(); budgetFor(() => { const p = personById(S, d.id); p.on = p.on === false; }); adapt("", back); },
  meal: d => { if (S.meals[d.id] && Object.values(S.meals).filter(Boolean).length === 1) return toast("Eine Mahlzeit muss übrig bleiben."); S.meals[d.id] = !S.meals[d.id]; done(); },
  start: d => { startId = d.id; render(); },
  make: (d, el) => { el.disabled = true; el.textContent = "Ich plane deine Woche"; setTimeout(createPlan, 40); }, // let the button repaint first

  // Woche
  nutri: () => { S.showNutri = !S.showNutri; done(); },
  jump: d => $(`#day-${d.day}`)?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }),
  mode: d => { sheet.mode = d.mode; sheet.page = 0; if (d.mode === "swap") sheet.options = alternatives(S, feed, S.plan, sheet.key); renderSheet(false); },
  page: () => { sheet.page = sheet.page + 6 < sheet.options.length ? sheet.page + 6 : 0; renderSheet(false); },
  take: d => { const back = restore(); S.plan = withDish(S.plan, sheet.key, d.rid); sheet.mode = ""; track("gericht-getauscht"); done(); toast("Gericht getauscht.", back); },
  fix: () => adapt("", restore()),
  like: d => { S.likeR = toggle(S.likeR, d.rid); done(); toast(S.likeR.includes(d.rid) ? "Kommt jetzt öfter." : "Kein Liebling mehr."); },
  never: d => { const back = restore(); S.dislikeR = [...new Set([...S.dislikeR, d.rid])]; S.likeR = S.likeR.filter(r => r !== d.rid); closeSheet(); adapt("Kommt nicht wieder.", back); },
  dislike: d => { const back = restore(); S.dislikeP = [...new Set([...S.dislikeP, d.pid])]; for (const k in S.swaps) if (S.swaps[k] === d.pid) delete S.swaps[k]; closeSheet(); adapt(`${PRODUCTS[d.pid].name} kommt nicht mehr vor.`, back); },
  eater: d => { const back = restore(), k = sheet.key, next = toggle(eatersOf(S, k), d.id), week = weeklyEaters(S); if (next.length === week.length && next.every(x => week.includes(x))) delete S.mealEaters[k]; else S.mealEaters[k] = next; adapt("", back); },
  mealGuests: d => { const k = sheet.key, v = clamp(guestsOf(S, k) + +d.by, 0, 12); if (v === (S.guests || 0)) delete S.mealGuests[k]; else S.mealGuests[k] = v; done(); },
  mealPersons: d => { const k = sheet.key, v = clamp(portionsAt(S, k) + +d.by, 0, 12); if (v === S.persons) delete S.mealPersons[k]; else S.mealPersons[k] = v; done(); },
  mealReset: () => { for (const m of [S.mealEaters, S.mealGuests, S.mealPersons]) delete m[sheet.key]; adapt(""); },

  // Einkauf
  swapItem: d => { const back = restore(), was = Object.keys(S.swaps).find(k => S.swaps[k] === d.pid) || d.pid; if (was === d.to) delete S.swaps[was]; else S.swaps[was] = d.to; delete S.checked[d.pid]; closeSheet(); done(); toast(`${PRODUCTS[d.to].name} statt ${PRODUCTS[was].name}.`, back); },
  unswap: d => { delete S.swaps[d.pid]; closeSheet(); done(); },
  shopDone: () => { const back = restore(), r = closeShopping(S, evaluate(S, feed, S.plan).items); S.pantry = r.pantry; S.pantrySnap = r.pantrySnap; S.shopDone = true; track("einkauf-erledigt"); done(); toast(r.added.length ? `${r.added.length === 1 ? "Ein Rest liegt" : `${r.added.length} Reste liegen`} jetzt im Vorrat.` : "Einkauf erledigt.", back); },
  format: d => { sheet.format = d.id; renderSheet(true); },
  copy: () => { track("liste-kopiert"); copy($("#shareText").value, "Liste kopiert."); },
  send: () => { track("liste-geteilt"); navigator.share({ title: `Einkauf bei ${storeOf(S).name}`, text: $("#shareText").value }).catch(() => {}); },
  askClaude: d => askClaude(d.pid),

  // Profil
  goal: d => { S.goal = d.id; done(); }, kcal: d => { S.kcal = +d.id; done(); },
  diet: d => { const back = restore(); S.diet = d.id; adapt("", back); },
  exclude: d => { const back = restore(); S.exclude = toggle(S.exclude, d.id); adapt("", back); },
  addPerson: () => {
    const make = (name, over = {}) => ({ id: "p" + Date.now().toString(36) + S.people.length, name, diet: "all", exclude: [], on: true, ...over });
    budgetFor(() => { if (!S.people.length) { S.people.push(make("Ich")); S.guests = Math.max(0, S.persons - 2); } S.people.push(make(`Person ${S.people.length + 1}`)); });
    sheet.edit = S.people.at(-1).id; done(); $("#sheet input")?.select();
  },
  editPerson: d => { sheet.edit = d.id; renderSheet(false); },
  personDiet: d => { const back = restore(); personById(S, d.person).diet = d.id; adapt("", back); },
  personExclude: d => { const back = restore(), p = personById(S, d.person); p.exclude = toggle(p.exclude || [], d.id); adapt("", back); },
  removePerson: d => { const back = restore(); budgetFor(() => { S.people = S.people.filter(p => p.id !== d.id); if (!S.people.length) { S.persons = 1 + (S.guests || 0); S.guests = 0; S.mealEaters = {}; S.mealGuests = {}; } }); sheet.edit = ""; done(); toast("Person entfernt.", back); },
  "fix-add": () => { const { days, slot, rid } = sheet, back = restore(); for (const wd of days) { const k = cellKey(wd, slot); S.fixed[k] = rid; if (S.plan && planDays(S.plan).some(x => x.wd === +wd)) S.plan = pinMeal(S, feed, S.plan, k, rid); } done(); toast(`${rid === OUT ? "Auswärts" : RECIPES[rid].name}: fest eingeplant.`, back); },
  unfix: d => { const back = restore(); delete S.fixed[d.key]; if (S.plan?.cells[d.key]?.fixed) S.plan = pinMeal(S, feed, S.plan, d.key, null); done(); toast("Nicht mehr fest.", back); },
  forget: d => { S[d.kind] = S[d.kind].filter(x => x !== d.id); done(); },
  addStock: () => { const id = $("#stockId").value, g = number($("#stockG").value); if (!(g > 0)) return toast("Trag eine Menge ein."); S.pantry[id] = Math.round((S.pantry[id] || 0) + g); done(); toast(`${amount(id, g)} ${PRODUCTS[id].name} im Vorrat.`); },
  resetPrices: () => { const back = restore(); delete S.prices[S.store]; done(); toast("Eigene Preise gelöscht.", back); },
  stars: d => { keepText(); sheet.stars = +d.n; renderSheet(true); }, pay: d => { keepText(); sheet.pay = d.v; renderSheet(true); },
  sendFeedback: () => sendFeedback(),
  export: () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: "application/json" })); a.download = `wochentopf-${isoDate(new Date())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); },
};
const number = text => parseFloat(String(text).replace(",", "."));
const keepText = () => { sheet.text = $("#fbText")?.value || ""; };

document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]");
  if (el) return actions[el.dataset.act]?.(el.dataset, el);
  if (e.target.id === "sheet") closeSheet(); // tap beside the sheet
});
$("#sheet").addEventListener("close", () => { if (sheet) closeSheet(); });
document.addEventListener("input", e => {
  if (e.target.id === "budget") { S.budget = +e.target.value; $("#budgetTag").firstChild.data = S.budget; $("#budgetHint").textContent = budgetHint(S); saveSoon(); }
  if (e.target.id === "priceSearch") { sheet.q = e.target.value; const at = e.target.selectionStart; renderSheet(false); $("#priceSearch").setSelectionRange(at, at); }
});
document.addEventListener("change", e => {
  const t = e.target, d = t.dataset;
  if (t.id === "budget") save();
  else if (d.check) { if (t.checked) S.checked[d.check] = true; else delete S.checked[d.check]; done(); if (t.checked && openItems(S, evaluate(S, feed, S.plan)).every(it => S.checked[it.pid]) && !S.shopDone) toast("Alles im Wagen."); }
  else if (d.home) { if (t.checked) S.home[d.home] = true; else delete S.home[d.home]; done(); }
  else if (d.set) { S[d.set] = t.checked; done(); }
  else if (d.fix) { sheet[d.fix] = t.value; if (d.fix === "slot") sheet.rid = OUT; renderSheet(true); }
  else if (d.name) { personById(S, d.name).name = t.value.trim() || "Person"; doneTyping(); }
  else if (d.stock) { const v = number(t.value); if (v > 0) S.pantry[d.stock] = Math.round(v); else delete S.pantry[d.stock]; doneTyping(); }
  else if (d.price) {
    const v = number(t.value), own = S.prices[S.store] ||= {};
    if (v > 0) own[d.price] = Math.round(v * 100) / 100; else delete own[d.price];
    if (!Object.keys(own).length) delete S.prices[S.store];
    doneTyping(); toast(v > 0 ? "Preis gespeichert." : "Eigener Preis entfernt.");
  } else if (t.id === "importFile" && t.files[0]) t.files[0].text().then(text => {
    const raw = JSON.parse(text);
    if (!raw?.meals) throw 0;
    const back = restore(); S = loadState(raw); tab = S.plan ? "week" : "plan"; closeSheet(); done(); toast("Sicherung geladen.", back);
  }).catch(() => toast("Das ist keine Wochentopf-Sicherung."));
});

/* ---------- Sharing, feedback, Claude ---------- */
async function copy(text, message) {
  try { await navigator.clipboard.writeText(text); toast(message); } catch { $("#shareText, #fbText")?.select(); toast("Der Text ist markiert, tippe auf Kopieren."); }
}
async function sendFeedback() {
  keepText();
  const { stars, pay, text } = sheet;
  if (!stars && !pay && !text.trim()) return toast("Gib eine Bewertung oder ein paar Worte ein.");
  const message = [`Wochentopf-Feedback${stars ? `: ${stars} von 5` : ""}`, pay && `1 € im Monat: ${pay}`, text.trim()].filter(Boolean).join("\n");
  if (CONFIG.feedbackUrl) open(`${CONFIG.feedbackUrl}?${new URLSearchParams({ bewertung: stars || "", zahlen: pay || "", text })}`, "_blank", "noopener");
  else if (standalone && navigator.share) { try { await navigator.share({ text: message }); } catch { return; } }
  else return copy(message, "Kopiert. Schick es an die Person, von der du die App hast.");
  track("feedback-gesendet"); closeSheet(); toast("Danke für dein Feedback!");
}
async function askClaude(pid) {
  Object.assign(ai, { busy: true, pid, text: "Claude überlegt" }); renderSheet(true);
  const it = evaluate(S, feed, S.plan).items.find(i => i.pid === pid), dishes = [...new Set(Object.values(S.plan.cells).filter(c => c.r !== OUT && RECIPES[c.r].items[pid]).map(c => RECIPES[c.r].name))];
  const prompt = `Beim Einkauf bei ${storeOf(S).name} fehlt "${PRODUCTS[pid].name}". Ich brauche ${amount(pid, it.g)} für: ${dishes.join(", ")}. Ernährung: ${S.diet}, ausgeschlossen: ${S.exclude.join(", ") || "nichts"}. Nenne 2 bis 3 Alternativen, die es dort realistisch gibt, mit geschätztem Preis und wie sich das Rezept ändert. Deutsch, kurz, eine Zeile pro Alternative, kein Markdown.`;
  try { await sample(prompt, { onText: ({ text }) => { ai.text = text; if (sheet?.pid === pid) renderSheet(true); } }); }
  catch (e) { ai.text = e?.text || (e?.code === "not_granted" ? "Claude ist für diese Seite nicht freigegeben." : "Claude ist gerade nicht erreichbar."); }
  ai.busy = false; if (sheet?.pid === pid) renderSheet(true);
}

/* ---------- Start ---------- */
async function updatePrices() {
  try {
    const next = newerFeed(feed, await (await fetch("prices/prices.json", { cache: "no-cache" })).json());
    if (next !== feed) { feed = next; write(FEED_KEY, feed); render(); }
  } catch { /* offline: keep the prices we have */ }
}
render();
if (tab === "week") scrollToToday();
track("");
if (standalone) {
  updatePrices();
  navigator.serviceWorker?.register("sw.js", { updateViaCache: "none" }).catch(() => {});
} else {
  claude.use("db").then(async store => {
    if (!store) return;
    const doc = store.doc("state/main"), snap = await doc.get();
    if (snap.exists) { S = loadState(snap.data()); tab = S.plan ? "week" : "plan"; render(); }
    db = doc;
  }).catch(() => {});
  claude.use("sample").then(s => { sample = s; ai.on = !!s; }).catch(() => {});
}
