// Everything the app shows. Pure functions: state in, HTML out. app.js handles taps and saving.
import { PRODUCTS } from "./data/products.js";
import { RECIPES } from "./data/recipes.js";
import { STORES, CATEGORIES, DAYS, DAYS_SHORT, SLOTS, SLOT_NAME, SLOT_TYPE, GOALS, DIETS, ENERGY, EXCLUDES } from "./data/base.js";
import { OUT, planDays, cellKey, splitKey, groupKeys, daysBetween, storeOf, priceOf, portion, portionCost, nutrition, portionsAt, isCustom, household, weeklyEaters, eatersOf, guestsOf, personById, cantEat, ruleFor, productOk, buy, stockNow } from "./engine.js";

/* ---------- Formatting ---------- */
export const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const eur = n => n.toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const int = n => Math.round(n).toLocaleString("de-DE");
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const join = names => names.length > 1 ? names.slice(0, -1).join(", ") + " und " + names.at(-1) : names[0] || "";
const dayMonth = d => d.toLocaleDateString("de-DE", { day: "numeric", month: "short" });
export function amount(pid, g) {
  const [small, big] = PRODUCTS[pid].ml ? ["ml", "l"] : ["g", "kg"];
  return g >= 1000 ? `${(g / 1000).toLocaleString("de-DE", { maximumFractionDigits: 2 })} ${big}` : `${Math.round(g)} ${small}`;
}
// "3 Eier" instead of "180 g": pieces where a kitchen counts pieces
function pieces(pid, g) {
  const u = PRODUCTS[pid].unit;
  if (!u) return "";
  const half = Math.round(g / u[0] * 2) / 2;
  if (half < 0.5 || Math.abs(half * u[0] - g) > u[0] * 0.2) return "";
  const n = half < 1 ? "½" : half % 1 ? `${Math.floor(half)}½` : half;
  return `${n} ${half <= 1 ? u[1] : u[2]}`;
}
const cartQty = it => { const p = PRODUCTS[it.pid]; if (p.loose) return `${it.count} Stück`; if (it.count === 1) return p.pack;
  const single = /^1 (\S+?)(,|$)/.exec(p.pack)?.[1]; // "2 Stück", not "2 × 1 Stück"
  return single && !PRODUCTS[it.pid].ml && single.length > 2 ? `${it.count} ${{ Stange: "Stangen", Kopf: "Köpfe", Riegel: "Riegel" }[single] || single}` : `${it.count} × ${p.pack}`; };
const priceTag = n => { const [e, c] = n.toFixed(2).split("."); return `<span class="price num" aria-label="${eur(n)}">${e}<sup>${c}</sup></span>`; };

/* ---------- Building blocks ---------- */
const PATHS = {
  plan: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  week: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 2.8V6M16 2.8V6"/>',
  list: '<path d="M3.5 9.5h17l-1.8 9a2 2 0 0 1-2 1.6H7.3a2 2 0 0 1-2-1.6zM8 9.5l3-6M16 9.5l-3-6"/>',
  profile: '<circle cx="12" cy="8" r="4"/><path d="M4 20.5c1-4 4-6 8-6s7 2 8 6"/>',
  pot: '<path d="M4 10h16M5.5 10v7a3 3 0 0 0 3 3h7a3 3 0 0 0 3-3v-7M9 6.5c0-1.5 1-1.5 1-3M14 6.5c0-1.5 1-1.5 1-3"/>',
  swap: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>', heart: '<path d="M12 20S4 15 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3C20 15 12 20 12 20z"/>',
  ban: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', next: '<path d="M9 5l7 7-7 7"/>', back: '<path d="M15 5l-7 7 7 7"/>',
  more: '<circle cx="6" cy="12" r=".8"/><circle cx="12" cy="12" r=".8"/><circle cx="18" cy="12" r=".8"/>', send: '<path d="M12 15V3.5M8 7l4-3.5L16 7M5 12v7.5h14V12"/>', pin: '<path d="M8 3.5h8M9.5 3.5v6L7 13h10l-2.5-3.5v-6M12 13v7.5"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
const LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="var(--green)" d="M3 10h18v2h-1v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6H3z"/><path fill="none" stroke="var(--green)" stroke-width="1.6" stroke-linecap="round" d="M8 7.5c0-1.5 1-1.5 1-3M12 7.5c0-1.5 1-1.5 1-3M16 7.5c0-1.5 1-1.5 1-3"/></svg>';
const chip = (label, on, attrs, cls = "") => `<button class="chip ${cls}" aria-pressed="${!!on}" ${attrs}>${label}</button>`;
const stepper = (label, value, act, attrs, min, max) => `<span class="stepper" role="group" aria-label="${label}"><button data-act="${act}" data-by="-1" ${attrs} aria-label="weniger" ${value <= min ? "disabled" : ""}>−</button><b class="num">${value}</b><button data-act="${act}" data-by="1" ${attrs} aria-label="mehr" ${value >= max ? "disabled" : ""}>+</button></span>`;
const check = (label, on, set, hint = "") => `<label class="check"><input type="checkbox" data-set="${set}" ${on ? "checked" : ""}><span>${label}${hint ? `<span class="muted small" style="display:block">${hint}</span>` : ""}</span></label>`;
const shelf = (small, value, over) => `<div class="shelf ${over ? "over" : ""}"><small>${small}</small>${priceTag(value)}</div>`;
const band = (title, sub, label = "", extra = "") => `<header class="band"><div><div class="text"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${label}</div>${extra}</header>`;

export const TABS = [["plan", "Planen"], ["week", "Woche"], ["list", "Einkauf"], ["profile", "Profil"]];
export const nav = tab => `<span class="brand">${LOGO}Wochentopf</span>` + TABS.map(([id, name]) => `<button data-act="tab" data-tab="${id}" ${tab === id ? 'aria-current="page"' : ""}>${icon(id)}${name}</button>`).join("");

const feedDate = feed => new Date(feed.updated).toLocaleDateString("de-DE", { day: "numeric", month: "long" });
const over = (S, ev) => ev.cost > S.budget + 0.004;

/* ---------- Planen ---------- */
export const budgetRange = S => { const n = Math.max(1, household(S)); return { min: 15 * n + 5, max: 90 * n, step: n > 2 ? 5 : 1 }; };
export function budgetHint(S) {
  const n = household(S), day = S.budget / 7;
  return n > 1 ? `Für ${n} Personen. ${eur(day)} pro Tag, ${eur(day / n)} pro Person.` : `${eur(day)} pro Tag.`;
}
export function planView({ S, feed, start }) {
  const b = budgetRange(S), meals = SLOTS.filter(s => S.meals[s.id]), single = S.meals.lunch !== S.meals.dinner;
  const profile = [GOALS.find(g => g.id === S.goal).name, S.diet !== "all" && DIETS.find(d => d.id === S.diet).name, `${int(S.kcal)} kcal`, S.quick && "werktags schnell",
    S.exclude.length && "ohne " + EXCLUDES.filter(e => S.exclude.includes(e.id)).map(e => e.name).join(", "), Object.keys(S.fixed).length && plural(Object.keys(S.fixed).length, "feste Mahlzeit", "feste Mahlzeiten")].filter(Boolean).join(" · ");
  const live = feed ? Object.keys(feed.items).length : 0, stock = Object.keys(S.pantry).length;
  return band("Woche planen", `Einkauf bei ${esc(storeOf(S).name)}`, `<div class="shelf"><small>Budget</small><span class="price num" id="budgetTag">${S.budget}<sup>€</sup></span></div>`) + `
  <div class="wrap planner">
    <section class="block"><h2>Wo kaufst du ein?</h2>
      <div class="stores">${STORES.map(s => chip(esc(s.name), s.id === S.store, `data-act="store" data-id="${s.id}"`)).join("")}</div>
      <p class="muted small">${live ? `${live} von ${Object.keys(PRODUCTS).length} Preisen stammen von Aldi Süd (${feedDate(feed)}), der Rest sind Richtwerte.${S.store.startsWith("aldi") ? "" : ` Für ${esc(storeOf(S).name)} sind sie eine Schätzung.`}` : "Die Preise sind Richtwerte."}</p>
    </section>
    <section class="block"><h2>Wie viel willst du ausgeben?</h2>
      <input type="range" id="budget" min="${b.min}" max="${b.max}" step="${b.step}" value="${S.budget}" aria-label="Wochenbudget in Euro">
      <p class="muted num" id="budgetHint">${budgetHint(S)}</p>
    </section>
    <section class="block"><h2>Wer isst mit?</h2>
      ${S.people.length ? `<div class="chips">${S.people.map(p => chip(esc(p.name), p.on !== false, `data-act="personOn" data-id="${p.id}"`)).join("")}</div>
      <div class="row"><span>Dazu Besuch</span>${stepper("Besuch", S.guests || 0, "guests", "", 0, 8)}</div>`
      : `<div class="row"><span>${S.persons === 1 ? "Eine Person" : `${S.persons} Personen`}</span>${stepper("Personen", S.persons, "persons", "", 1, 8)}</div>`}
      <div><button class="plain" data-act="sheet" data-type="people">${S.people.length ? "Personen bearbeiten" : "Namen und Unverträglichkeiten anlegen"}</button></div>
    </section>
    <section class="block"><h2>Welche Mahlzeiten?</h2>
      <div class="chips">${SLOTS.map(s => chip(s.name, S.meals[s.id], `data-act="meal" data-id="${s.id}"`)).join("")}</div>
      ${S.meals.lunch && S.meals.dinner ? `<p class="muted small">Abends kochst du für den nächsten Mittag mit.</p>` : single ? check("Immer für zwei Tage kochen", S.twoDays, "twoDays") : ""}
      ${meals.length < 3 && !S.meals.snack ? `<p class="muted small">Dafür nutzt der Plan nur einen Teil deines Budgets.</p>` : ""}
    </section>
    <section class="block"><h2>Ab wann?</h2>
      <div class="chips">${start.options.map(o => chip(`${o.name} <small>${o.hint}</small>`, o.id === start.id, `data-act="start" data-id="${o.id}"`)).join("")}</div>
      ${start.note ? `<p class="muted small">${start.note}</p>` : ""}
    </section>
    <section class="block"><h2>So isst du</h2>
      <p>${esc(profile)}${stock ? `. Im Vorrat ${stock === 1 ? "liegt ein Produkt, das" : `liegen ${stock} Produkte, die`} zuerst verbraucht ${stock === 1 ? "wird" : "werden"}.` : ""}</p>
      <div><button class="plain" data-act="sheet" data-type="diet">Ändern</button></div>
    </section>
    <div class="cta full"><button class="btn wide" data-act="make" id="make">${icon("pot")}Plan erstellen</button></div>
  </div>`;
}

/* ---------- Woche ---------- */
const whereName = (key, long) => { const [wd, slot] = splitKey(key); return `${(long ? DAYS : DAYS_SHORT)[wd]} ${SLOT_NAME[slot]}`; };
const eaterNames = (S, key) => [...eatersOf(S, key).map(id => personById(S, id).name), ...(guestsOf(S, key) ? [plural(guestsOf(S, key), "Gast", "Gäste")] : [])].join(", ");
function mealRow({ S, feed }, key) {
  const c = S.plan.cells[key], [, slot] = splitKey(key), head = `<span class="slot">${SLOT_NAME[slot]}</span>`;
  if (c.r === OUT) return `<div class="meal rest">${head}<span class="name muted">Auswärts</span><span></span></div>`;
  const r = RECIPES[c.r], n = portionsAt(S, key), heirs = groupKeys(S.plan, key).filter(k => k !== key && !c.from), bad = n ? cantEat(S, c.r, key) : [];
  const sub = !n ? "Fällt aus" : c.from ? `Reste von ${whereName(c.from)}` : `${SLOT_TYPE[slot] === "main" ? icon("pot") : ""}${r.min} Min.${heirs.some(k => portionsAt(S, k)) ? ", für zwei Tage" : ""}`;
  return `<button class="meal ${c.from || !n ? "rest" : ""}" data-act="sheet" data-type="meal" data-key="${key}">${head}
    <span><span class="name">${esc(r.name)}</span><span class="sub">${sub}${isCustom(S, key) && n ? ` · ${S.people.length ? esc(eaterNames(S, key)) : plural(n, "Person", "Personen")}` : ""}${c.fixed ? ` · ${icon("pin")} fest` : ""}${bad.length ? `<span class="bad">Nichts für ${esc(join(bad.map(p => p.name)))}</span>` : ""}</span></span>
    ${n ? `<span class="tag num">${eur(portionCost(S, feed, c.r, S.plan.scale) * n)}</span>` : "<span></span>"}</button>`;
}
export function weekView(ctx) {
  const { S, ev, today } = ctx;
  if (!S.plan) return band("Deine Woche", "") + `<div class="wrap"><div class="empty"><h2>Noch kein Plan</h2><p>Sag, wo du einkaufst und was es kosten darf. Dann stehen hier deine Gerichte für sieben Tage.</p><button class="btn" data-act="tab" data-tab="plan">Woche planen</button></div></div>`;
  const days = planDays(S.plan), gone = daysBetween(days[6].date, today) > 0, n = household(S) > 1 ? " pro Person" : "";
  const short = ev.kcal < ev.target * 0.88;
  const notes = [
    gone && `<div class="note"><b>Diese Woche ist vorbei.</b>Haltbare Reste übernimmt der nächste Plan automatisch. <button class="plain" data-act="tab" data-tab="plan">Neue Woche planen</button></div>`,
    !gone && over(S, ev) && `<div class="note bad"><b>${eur(ev.cost - S.budget)} über deinem Budget.</b>Tausch ein teures Gericht oder plane mit mehr Budget neu.</div>`,
    !gone && !over(S, ev) && short && S.showNutri && `<div class="note"><b>Etwas knapp: ${int(ev.kcal)} statt ${int(ev.target)} kcal am Tag.</b>${ev.cost > S.budget * ev.share * 0.93 ? "Mehr ist für das Budget nicht drin." : "Ein Snack dazu würde helfen."}</div>`,
  ].filter(Boolean).join("");
  return band("Deine Woche", `${dayMonth(days[0].date)} bis ${dayMonth(days[6].date)}, ${esc(storeOf(S).name)}`, shelf(`von ${S.budget} €`, ev.cost, over(S, ev)),
    `<div class="facts num"><span class="nutri"><b>${int(ev.protein)} g</b> Protein</span><span class="nutri"><b>${int(ev.kcal)}</b> kcal am Tag${n}</span><button class="plain small" data-act="nutri" aria-label="Nährwerte ${S.showNutri ? "ausblenden" : "zeigen"}">${S.showNutri ? "Ausblenden" : "Nährwerte zeigen"}</button></div>`) + `
  <div class="daystrip"><div>${days.map(({ i, date, wd }) => { const d = daysBetween(today, date); return `<button data-act="jump" data-day="${i}" class="${d === 0 ? "today" : d < 0 ? "past" : ""}" aria-label="${DAYS[wd]}, ${dayMonth(date)}">${DAYS_SHORT[wd]}<b class="num">${date.getDate()}</b></button>`; }).join("")}</div></div>
  <div class="wrap week">${notes ? `<div class="block full">${notes}</div>` : ""}
    ${days.map(({ i, date, wd }) => {
      const keys = SLOTS.map(s => cellKey(wd, s.id)).filter(k => S.plan.cells[k]), d = daysBetween(today, date);
      const eaten = keys.filter(k => S.plan.cells[k].r !== OUT && portionsAt(S, k));
      const protein = eaten.reduce((a, k) => a + nutrition(S.plan.cells[k].r, S.plan.scale, S.swaps).protein, 0);
      return `<section class="day ${d < 0 && !gone ? "past" : ""}" id="day-${i}"><div class="head"><h2>${d === 0 ? "Heute" : d === 1 ? "Morgen" : DAYS[wd]}</h2><span class="muted small num">${d === 0 || d === 1 ? `${DAYS[wd]}` : dayMonth(date)}<span class="nutri">, ${int(protein)} g Protein</span></span></div>
        <div class="meals">${keys.map(k => mealRow(ctx, k)).join("") || `<div class="meal"><span class="slot"></span><span class="muted">Nichts geplant</span></div>`}</div></section>`;
    }).join("")}
  </div>`;
}

/* ---------- Einkauf ---------- */
export const openItems = (S, ev) => ev.items.filter(it => it.count && !S.home[it.pid]);
function itemRow({ S }, it) {
  const p = PRODUCTS[it.pid], was = Object.keys(S.swaps).find(k => S.swaps[k] === it.pid), home = S.home[it.pid] || !it.count;
  const hint = !it.count ? `${amount(it.pid, it.g)} aus dem Vorrat` : S.home[it.pid] ? "hast du zu Hause" : `${cartQty(it)}${it.have >= 1 ? `, dazu ${amount(it.pid, it.have)} Vorrat` : ""}`;
  return `<div class="item ${home || S.checked[it.pid] ? "done" : ""}"><label><input type="checkbox" data-check="${it.pid}" ${home || S.checked[it.pid] ? "checked" : ""} ${home ? "disabled" : ""}><span><b>${esc(p.name)}</b><small>${hint}${was ? `, <span class="swap">statt ${esc(PRODUCTS[was].name)}</span>` : ""}</small></span><span class="num">${home ? "–" : eur(it.total)}</span></label>
    <button class="icon-btn" data-act="sheet" data-type="item" data-pid="${it.pid}" aria-label="${esc(p.name)}: Alternativen und mehr">${icon("more")}</button></div>`;
}
export function listView(ctx) {
  const { S, ev, feed } = ctx;
  if (!S.plan) return band("Einkauf", "") + `<div class="wrap"><div class="empty"><h2>Noch keine Liste</h2><p>Die Einkaufsliste entsteht zusammen mit deinem Wochenplan.</p><button class="btn" data-act="tab" data-tab="plan">Woche planen</button></div></div>`;
  const buyList = openItems(S, ev), total = buyList.reduce((a, b) => a + b.total, 0), done = buyList.filter(it => S.checked[it.pid]), left = S.budget - total;
  const rank = it => (!it.count || S.home[it.pid] ? 2 : S.checked[it.pid] ? 1 : 0);
  const fresh = ev.items.filter(it => it.rest >= PRODUCTS[it.pid].size * 0.25 && it.rest >= 80 && !S.home[it.pid] && ["gemuese", "kuehl", "fleisch", "brot"].includes(PRODUCTS[it.pid].cat));
  return band("Einkauf", esc(storeOf(S).name), shelf("Summe", total, total > S.budget + 0.004),
    `<div class="facts num"><span><b>${done.length} von ${buyList.length}</b> im Wagen</span><span class="bar"><i style="width:${buyList.length ? done.length / buyList.length * 100 : 0}%"></i></span><button class="plain" data-act="sheet" data-type="share">Teilen</button></div>`) + `
  <div class="wrap">
    <div class="receipt">
      ${Object.keys(CATEGORIES).map(cat => { const items = ev.items.filter(it => PRODUCTS[it.pid].cat === cat).sort((a, b) => rank(a) - rank(b) || PRODUCTS[a.pid].name.localeCompare(PRODUCTS[b.pid].name, "de")); return items.length ? `<h3>${CATEGORIES[cat]}</h3>${items.map(it => itemRow(ctx, it)).join("")}` : ""; }).join("")}
      <div class="sum num"><div class="row total"><span>Summe</span><span>${eur(total)}</span></div><div class="row"><span>${left >= -0.004 ? "Vom Budget übrig" : "Über dem Budget"}</span><span>${eur(Math.abs(left))}</span></div>
      ${feed ? `<div class="row muted small"><span>Preise von Aldi Süd</span><span>${buyList.filter(it => feed.items[it.pid]).length} von ${buyList.length}</span></div>` : ""}</div>
    </div>
    ${ev.staples.length ? `<section class="block"><h2>Schon zu Hause?</h2><p>Diese Woche brauchst du außerdem Öl, Salz, Pfeffer, ${esc(join(ev.staples))}. Das steht nicht auf der Liste.</p></section>` : ""}
    ${fresh.length ? `<section class="block"><h2>Bleibt frisch übrig</h2><p>${esc(join(fresh.map(it => `${amount(it.pid, it.rest)} ${PRODUCTS[it.pid].name}`)))}. Bald aufbrauchen oder einfrieren.</p></section>` : ""}
    <section class="block">
      ${S.shopDone ? `<div class="note"><b>Einkauf erledigt.</b>Haltbare Reste liegen im Vorrat und werden im nächsten Plan zuerst verbraucht.</div>` : `<button class="btn" data-act="shopDone">Einkauf erledigt</button><p class="muted small">Haltbare Reste wie Reis, Nudeln und Tiefkühlware kommen dann in deinen Vorrat.</p>`}
      <div class="list"><button data-act="sheet" data-type="pantry"><span><b>Vorrat</b><small>${Object.keys(S.pantry).length ? plural(Object.keys(S.pantry).length, "Produkt", "Produkte") : "Noch leer"}</small></span>${icon("next")}</button></div>
    </section>
  </div>`;
}

/* ---------- Profil ---------- */
export function profileView({ S, feed, standalone, version }) {
  const row = (type, name, hint) => `<button data-act="sheet" data-type="${type}"><span><b>${name}</b><small>${esc(hint)}</small></span>${icon("next")}</button>`;
  const own = Object.values(S.prices).reduce((a, p) => a + Object.keys(p).length, 0), learned = S.dislikeP.length + S.dislikeR.length + S.likeR.length;
  return band("Profil", "Einmal einstellen, gilt für jede Woche") + `<div class="wrap profile">
    <section class="block"><h2>Essen</h2><div class="list">
      ${row("diet", "Ziel und Ernährung", `${GOALS.find(g => g.id === S.goal).name}, ${DIETS.find(d => d.id === S.diet).short}, ${int(S.kcal)} kcal`)}
      ${row("exclude", "Unverträglichkeiten und Abneigungen", S.exclude.length ? EXCLUDES.filter(e => S.exclude.includes(e.id)).map(e => e.name).join(", ") : "Keine")}
      ${row("people", "Personen", S.people.length ? S.people.map(p => p.name).join(", ") : "Für WG und Familie")}
      ${row("fixed", "Feste Mahlzeiten", Object.keys(S.fixed).length ? plural(Object.keys(S.fixed).length, "Mahlzeit", "Mahlzeiten") + " pro Woche" : "Zum Beispiel samstags Brötchen, mittags Mensa")}
      ${row("learned", "Lieblinge und Aussortiertes", learned ? `${S.likeR.length} Lieblinge, ${S.dislikeP.length + S.dislikeR.length} aussortiert` : "Merkt sich, was du magst")}
      <label><span><b>Nährwerte anzeigen</b><small>Protein und Kalorien</small></span><input type="checkbox" class="switch" data-set="showNutri" ${S.showNutri ? "checked" : ""}></label>
    </div></section>
    <section class="block"><h2>Einkaufen</h2><div class="list">
      ${row("pantry", "Vorrat", Object.keys(S.pantry).length ? plural(Object.keys(S.pantry).length, "Produkt", "Produkte") : "Noch leer")}
      ${row("prices", "Preise", `${feed ? `${Object.keys(feed.items).length} von Aldi Süd, Stand ${feedDate(feed)}` : "Richtwerte"}${own ? `, ${own} eigene` : ""}`)}
    </div></section>
    <section class="block"><h2>App</h2><div class="list">
      ${row("feedback", "Feedback geben", "Was fehlt, was nervt?")}
      ${standalone ? row("backup", "Sicherung", "Deine Daten liegen nur auf diesem Gerät") + `<a href="info/"><span><b>Über Wochentopf</b><small>Installation und Datenschutz</small></span>${icon("next")}</a>` : ""}
    </div><p class="muted small">Version ${version}. Preise sind ohne Gewähr, Angebote und Filialpreise können abweichen.</p></section>
  </div>`;
}

/* ---------- Sheets ---------- */
const head = (title, sub = "", back = "") => `<header><div>${back}<h2 id="sheetTitle">${title}</h2>${sub ? `<p>${sub}</p>` : ""}</div><button class="close" data-act="close" aria-label="Schließen">${icon("x")}</button></header>`;
const ALLERGY = `<p class="muted small">Bei einer Allergie prüf bitte immer die Zutatenliste auf der Packung. Rezepturen und Spuren kennt die App nicht.</p>`;
const chooser = (list, on, act, attrs = "") => `<div class="chips">${list.map(x => chip(`${x.name}${x.hint ? ` <small>${x.hint}</small>` : ""}`, x.id === on, `data-act="${act}" data-id="${x.id}" ${attrs}`)).join("")}</div>`;

const SHEETS = {
  meal(ctx, { key, mode, page = 0 }) {
    const { S, feed, options } = ctx, c = S.plan?.cells[key];
    if (!c || c.r === OUT) return "";
    const r = RECIPES[c.r], [wd, slot] = splitKey(key), own = portionsAt(S, key), scale = S.plan.scale;
    const main = SLOT_TYPE[slot] === "main", shared = main ? groupKeys(S.plan, key) : [key], cook = shared.reduce((a, k) => a + portionsAt(S, k), 0), other = shared.filter(k => k !== key && portionsAt(S, k));
    const back = mode ? `<button class="plain" data-act="mode" data-mode="">Zurück zum Rezept</button>` : "";
    const when = `${DAYS[wd]}, ${SLOT_NAME[slot]}`;
    if (mode === "swap") return head("Anderes Gericht", `${when}, statt ${esc(r.name)}`, back) + `<div class="body">
      ${!main && groupKeys(S.plan, key).length === 1 ? "" : other.length ? `<p>Gilt auch für ${other.map(k => whereName(k, true)).join(", ")}.</p>` : ""}
      <div class="list">${options.slice(page, page + 6).map(o => { const x = nutrition(o.rid, scale, S.swaps); return `<button data-act="take" data-rid="${o.rid}"><span><b>${esc(RECIPES[o.rid].name)}</b><small class="num">${RECIPES[o.rid].min} Min.<span class="nutri">, ${int(x.protein)} g Protein</span></small></span><span class="tag num">${o.delta < -0.004 ? "−" : "+"}${eur(Math.abs(o.delta))}</span></button>`; }).join("") || `<p>Mit deinen Einstellungen gibt es keine Alternative.</p>`}</div>
      <p class="muted small">Der Preis zeigt, wie sich dein ganzer Einkauf ändert.</p>
      ${options.length > 6 ? `<button class="btn quiet" data-act="page">${page + 6 < options.length ? "Weitere Gerichte" : "Wieder von vorn"}</button>` : ""}</div>`;
    if (mode === "people") return head(S.people.length ? "Wer isst mit?" : "Wie viele essen mit?", when, back) + `<div class="body">
      ${S.people.length ? `<div class="chips">${S.people.map(p => chip(esc(p.name), eatersOf(S, key).includes(p.id), `data-act="eater" data-id="${p.id}"`)).join("")}</div><div class="row"><span>Dazu Besuch</span>${stepper("Besuch", guestsOf(S, key), "mealGuests", "", 0, 12)}</div>`
        : `<div class="row"><span>${own ? "Personen" : "Mahlzeit fällt aus"}</span>${stepper("Personen", own, "mealPersons", "", 0, 12)}</div>`}
      <p class="muted">${own ? "Mengen, Kosten und Einkaufsliste passen sich an." : "Dafür wird nichts eingekauft."}</p>
      ${isCustom(S, key) ? `<div><button class="plain" data-act="mealReset">Wieder wie sonst (${household(S)})</button></div>` : ""}</div>`;
    const x = nutrition(c.r, scale, S.swaps), bad = own ? cantEat(S, c.r, key) : [], like = S.likeR.includes(c.r);
    const factor = scale * cook;
    const steps = r.steps.map(t => esc(t).replace(/\{(\d+) ml\}/g, (_, ml) => { const v = Math.max(50, Math.round(ml * factor / 50) * 50); return v >= 1000 ? `${(v / 1000).toLocaleString("de-DE")} l` : `${v} ml`; }));
    return head(esc(r.name), `${when}. ${c.from ? `Reste von ${whereName(c.from, true)}, nur aufwärmen.` : `${r.min} Minuten.`}`) + `<div class="body">
      ${bad.length ? `<div class="note bad"><b>Nichts für ${esc(join(bad.map(p => p.name)))}</b>${c.fixed ? "Die Mahlzeit ist fest eingeplant." : `<button class="plain bad" data-act="fix">Passendes Gericht einsetzen</button>`}</div>` : ""}
      <div class="actions">${c.fixed ? "" : `<button data-act="mode" data-mode="swap">${icon("swap")}Tauschen</button>`}
        <button data-act="mode" data-mode="people">${icon("profile")}${plural(own, "Person", "Personen")}</button>
        <button data-act="like" data-rid="${c.r}" aria-pressed="${like}">${icon("heart")}${like ? "Liebling" : "Öfter"}</button>
        ${c.fixed ? `<button data-act="sheet" data-type="fixed">${icon("pin")}Fest</button>` : `<button class="bad" data-act="never" data-rid="${c.r}">${icon("ban")}Nie wieder</button>`}</div>
      <section class="block"><div class="head"><h3>Zutaten</h3><span class="muted small">${plural(cook, "Portion", "Portionen")}${other.length ? `, auch für ${other.map(k => whereName(k)).join(", ")}` : ""}</span></div>
        <ul class="ingredients">${portion(c.r, scale, S.swaps).map(({ pid, g, was }) => { const pc = pieces(pid, g * cook); return `<li><span class="q">${pc || amount(pid, g * cook)}${pc ? `<small>${amount(pid, g * cook)}</small>` : ""}</span><span>${esc(PRODUCTS[pid].name)}${pid !== was ? `<span class="muted small"> statt ${esc(PRODUCTS[was].name)}</span>` : ""}</span><button data-act="dislike" data-pid="${pid}" aria-label="${esc(PRODUCTS[pid].name)} mag ich nicht" title="Mag ich nicht">${icon("ban")}</button></li>`; }).join("")}</ul></section>
      <section class="block"><h3>Zubereitung</h3><ol class="steps">${steps.map(t => `<li><span>${t}</span></li>`).join("")}</ol></section>
      <p class="muted small num">${eur(portionCost(S, feed, c.r, scale))} pro Portion<span class="nutri">, ${int(x.protein)} g Protein, ${int(x.kcal)} kcal</span></p></div>`;
  },
  item(ctx, { pid }) {
    const { S, ev, feed, ai } = ctx, it = ev?.items.find(i => i.pid === pid), p = PRODUCTS[pid];
    if (!it) return "";
    const was = Object.keys(S.swaps).find(k => S.swaps[k] === pid), rule = ruleFor(S), uses = [...new Set(Object.values(S.plan.cells).map(c => c.r))].filter(r => r !== OUT && portion(r, 1, S.swaps).some(x => x.pid === pid));
    const alts = p.alts.filter(a => productOk(a, rule)).map(a => { const g = it.g * (PRODUCTS[a].factor || 1) / (p.factor || 1), need = Math.max(0, g - (stockNow(S)[a] || 0)); return { a, g, cost: need < 1 ? 0 : buy(a, need, priceOf(S, feed, a)).total }; });
    return head(esc(p.name), `${amount(pid, it.g)} für ${esc(join(uses.map(r => RECIPES[r].name)))}`) + `<div class="body">
      <section class="block"><h3>Nicht im Regal? Nimm stattdessen</h3><div class="list">${alts.map(({ a, g, cost }) => `<button data-act="swapItem" data-pid="${pid}" data-to="${a}"><span><b>${esc(PRODUCTS[a].name)}</b><small>${amount(a, g)}</small></span><span class="tag num">${cost < it.total ? "−" : "+"}${eur(Math.abs(cost - it.total))}</span></button>`).join("") || `<p>Dafür kennt die App keinen passenden Ersatz.</p>`}</div>
      ${was ? `<div><button class="plain" data-act="unswap" data-pid="${was}">Zurück zu ${esc(PRODUCTS[was].name)}</button></div>` : ""}
      ${ai.on ? `<button class="btn quiet" data-act="askClaude" data-pid="${pid}" ${ai.busy ? "disabled" : ""}>Claude nach einer Idee fragen</button>` : ""}${ai.text && ai.pid === pid ? `<div class="note ai">${esc(ai.text)}</div>` : ""}</section>
      <div class="list"><label><span><b>Habe ich zu Hause</b><small>Diese Woche nicht kaufen</small></span><input type="checkbox" class="switch" data-home="${pid}" ${S.home[pid] ? "checked" : ""}></label>
        <button data-act="dislike" data-pid="${pid}"><span><b>Mag ich nicht</b><small>Kommt nie wieder vor, betroffene Gerichte werden getauscht</small></span>${icon("ban")}</button></div></div>`;
  },
  share(ctx, { format }) {
    const { S, ev, canShare } = ctx;
    return head("Liste teilen") + `<div class="body">${chooser([{ id: "simple", name: "Für Bring! und Notizen" }, { id: "full", name: "Mit Preisen" }, { id: "plan", name: "Mit Wochenplan" }], format, "format")}
      ${check("Nur was noch fehlt", S.shareMissing, "shareMissing")}
      <textarea readonly rows="9" id="shareText" aria-label="Vorschau">${esc(shareText(S, ev, format))}</textarea>
      <div class="chips">${canShare ? `<button class="btn" data-act="send">${icon("send")}Teilen</button>` : ""}<button class="btn ${canShare ? "quiet" : ""}" data-act="copy">Kopieren</button></div></div>`;
  },
  diet({ S }) {
    return head("Ziel und Ernährung", "Gilt ab dem nächsten Plan") + `<div class="body">
      <section class="block"><h3>Ziel</h3>${chooser(GOALS, S.goal, "goal")}</section>
      <section class="block"><h3>Ernährung</h3>${chooser(DIETS.map(({ id, name }) => ({ id, name })), S.diet, "diet")}</section>
      <section class="block"><h3>Energie pro Tag</h3>${chooser(ENERGY, S.kcal, "kcal")}</section>
      ${check("Werktags nur schnelle Gerichte", S.quick, "quick", "Höchstens 25 Minuten")}
      <div class="list"><button data-act="sheet" data-type="exclude"><span><b>Unverträglichkeiten und Abneigungen</b><small>${esc(EXCLUDES.filter(e => S.exclude.includes(e.id)).map(e => e.name).join(", ") || "Keine")}</small></span>${icon("next")}</button></div></div>`;
  },
  exclude: ({ S }) => head("Das kommt nicht auf den Tisch", S.people.length ? "Gilt für alle. Einzelnes stellst du bei den Personen ein." : "") + `<div class="body"><div class="chips">${EXCLUDES.map(e => chip(e.name, S.exclude.includes(e.id), `data-act="exclude" data-id="${e.id}"`, "no")).join("")}</div>${ALLERGY}</div>`,
  people({ S }, { edit }) {
    const p = edit && personById(S, edit);
    if (p) return head(esc(p.name), "", `<button class="plain" data-act="editPerson" data-id="">Alle Personen</button>`) + `<div class="body">
      <label class="block"><h3>Name</h3><input type="text" data-name="${p.id}" value="${esc(p.name)}" maxlength="24" autocomplete="off"></label>
      <section class="block"><h3>Ernährung</h3>${chooser(DIETS.map(({ id, name }) => ({ id, name })), p.diet || "all", "personDiet", `data-person="${p.id}"`)}</section>
      <section class="block"><h3>Verträgt oder mag nicht</h3><div class="chips">${EXCLUDES.map(e => chip(e.name, (p.exclude || []).includes(e.id), `data-act="personExclude" data-person="${p.id}" data-id="${e.id}"`, "no")).join("")}</div>${ALLERGY}</section>
      <div><button class="plain bad" data-act="removePerson" data-id="${p.id}">${esc(p.name)} entfernen</button></div></div>`;
    return head("Personen", "Gekocht wird, was alle am Tisch essen können") + `<div class="body">
      ${S.people.length ? `<div class="list">${S.people.map(x => `<button data-act="editPerson" data-id="${x.id}"><span><b>${esc(x.name)}</b><small>${esc([DIETS.find(d => d.id === (x.diet || "all")).short, x.exclude?.length && "ohne " + EXCLUDES.filter(e => x.exclude.includes(e.id)).map(e => e.name).join(", ")].filter(Boolean).join(", "))}</small></span>${icon("next")}</button>`).join("")}</div>` : `<p>Leg alle an, die regelmäßig mitessen. Du kannst dann bei jeder Mahlzeit antippen, wer dabei ist.</p>`}
      <button class="btn quiet" data-act="addPerson">Person hinzufügen</button></div>`;
  },
  fixed({ S }, { days, slot, rid }) {
    const list = Object.keys(S.fixed).sort((a, b) => { const [x, s] = splitKey(a), [y, t] = splitKey(b); return x - y || SLOTS.findIndex(z => z.id === s) - SLOTS.findIndex(z => z.id === t); });
    const sets = [...DAYS.map((name, i) => [String(i), name]), ["01234", "Montag bis Freitag"], ["56", "Samstag und Sonntag"], ["0123456", "Jeden Tag"]];
    const opt = (v, name, on) => `<option value="${v}" ${v === on ? "selected" : ""}>${esc(name)}</option>`;
    return head("Feste Mahlzeiten", "Jede Woche gleich, der Rest wird darum herum geplant") + `<div class="body">
      ${list.length ? `<div class="list">${list.map(k => `<div><span><b>${S.fixed[k] === OUT ? "Auswärts" : esc(RECIPES[S.fixed[k]].name)}</b><small>${whereName(k, true)}</small></span><button class="plain bad" data-act="unfix" data-key="${k}">Entfernen</button></div>`).join("")}</div>` : ""}
      <section class="block"><h3>Hinzufügen</h3>
        <select data-fix="days" aria-label="Tag">${sets.map(([v, n]) => opt(v, n, days)).join("")}</select>
        <select data-fix="slot" aria-label="Mahlzeit">${SLOTS.map(s => opt(s.id, s.name, slot)).join("")}</select>
        <select data-fix="rid" aria-label="Gericht">${opt(OUT, "Auswärts, zum Beispiel Mensa", rid)}${Object.keys(RECIPES).filter(r => RECIPES[r].type === SLOT_TYPE[slot]).sort((a, b) => RECIPES[a].name.localeCompare(RECIPES[b].name, "de")).map(r => opt(r, RECIPES[r].name, rid)).join("")}</select>
        <button class="btn" data-act="fix-add">Fest einplanen</button></section></div>`;
  },
  learned({ S }) {
    const group = (title, ids, kind, name) => ids.length ? `<section class="block"><h3>${title}</h3><div class="list">${ids.map(id => `<div><b>${esc(name(id))}</b><button class="plain" data-act="forget" data-kind="${kind}" data-id="${id}">Entfernen</button></div>`).join("")}</div></section>` : "";
    return head("Lieblinge und Aussortiertes") + `<div class="body">${group("Kommt öfter", S.likeR, "likeR", r => RECIPES[r].name)}${group("Zutaten, die nie vorkommen", S.dislikeP, "dislikeP", p => PRODUCTS[p].name)}${group("Gerichte, die nie vorkommen", S.dislikeR, "dislikeR", r => RECIPES[r].name)}
      ${S.likeR.length + S.dislikeP.length + S.dislikeR.length ? "" : `<p>Öffne in deiner Woche ein Gericht. Dort markierst du es als Liebling oder sortierst es aus, und bei jeder Zutat kannst du sagen, dass du sie nicht magst.</p>`}</div>`;
  },
  pantry({ S }) {
    const byName = (a, b) => PRODUCTS[a].name.localeCompare(PRODUCTS[b].name, "de"), ids = Object.keys(S.pantry).sort(byName);
    return head("Vorrat", "Was hier steht, wird zuerst verbraucht") + `<div class="body">
      ${ids.length ? `<div class="list">${ids.map(id => `<div><b>${esc(PRODUCTS[id].name)}</b><span class="stepper"><input inputmode="numeric" data-stock="${id}" value="${S.pantry[id]}" aria-label="${esc(PRODUCTS[id].name)}, Menge"><span class="muted">${PRODUCTS[id].ml ? "ml" : "g"}</span></span></div>`).join("")}</div><p class="muted small">Setz die Menge auf 0, um etwas zu entfernen.</p>` : ""}
      <section class="block"><h3>Hinzufügen</h3><select id="stockId" aria-label="Produkt">${Object.keys(PRODUCTS).sort(byName).map(id => `<option value="${id}">${esc(PRODUCTS[id].name)}</option>`).join("")}</select>
        <input inputmode="numeric" id="stockG" placeholder="Menge in g oder ml" aria-label="Menge in Gramm oder Milliliter"><button class="btn" data-act="addStock">In den Vorrat</button></section></div>`;
  },
  prices({ S, feed }, { q = "" }) {
    const own = S.prices[S.store] || {}, find = q.toLowerCase();
    return head("Preise", `${esc(storeOf(S).name)}. Trag ein, was auf dem Kassenbon steht, dann rechnet die App damit.`) + `<div class="body"><input type="search" id="priceSearch" placeholder="Produkt suchen" value="${esc(q)}" aria-label="Produkt suchen">
      <div class="list">${Object.keys(PRODUCTS).filter(id => PRODUCTS[id].name.toLowerCase().includes(find)).sort((a, b) => PRODUCTS[a].name.localeCompare(PRODUCTS[b].name, "de")).map(id => { const p = PRODUCTS[id], f = feed?.items[id]; return `<label><span><b>${esc(p.name)}</b><small>${esc(p.pack)}, ${own[id] ? "dein Preis" : f ? `Aldi Süd${f.seen && f.seen < feed.updated.slice(0, 10) ? ` vom ${new Date(f.seen).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" })}` : ""}` : "Richtwert"}</small></span><input inputmode="decimal" class="${own[id] ? "own" : ""}" data-price="${id}" value="${priceOf(S, feed, id).toFixed(2).replace(".", ",")}" aria-label="Preis ${esc(p.name)} in Euro"></label>`; }).join("") || `<p>Kein Produkt gefunden.</p>`}</div>
      ${Object.keys(own).length ? `<div><button class="plain bad" data-act="resetPrices">Eigene Preise für ${esc(storeOf(S).name)} löschen</button></div>` : ""}</div>`;
  },
  feedback(ctx, { stars, pay, text = "" }) {
    return head("Wie findest du Wochentopf?") + `<div class="body"><div class="stars" role="group" aria-label="Bewertung">${[1, 2, 3, 4, 5].map(n => chip(n, stars === n, `data-act="stars" data-n="${n}" aria-label="${n} von 5"`)).join("")}</div>
      <label class="block"><h3>Was fehlt, was nervt?</h3><textarea id="fbText">${esc(text)}</textarea></label>
      <section class="block"><h3>Würdest du 1 € im Monat für mehr Funktionen zahlen?</h3><div class="chips">${["Ja", "Vielleicht", "Nein"].map(v => chip(v, pay === v, `data-act="pay" data-v="${v}"`)).join("")}</div></section>
      <button class="btn" data-act="sendFeedback">Feedback senden</button></div>`;
  },
  backup: () => head("Sicherung") + `<div class="body"><p>Pläne, Vorlieben und eigene Preise liegen nur auf diesem Gerät. Mit einer Sicherung ziehst du auf ein neues Handy um oder stellst alles wieder her.</p><button class="btn" data-act="export">Sicherung herunterladen</button><label class="btn quiet">Sicherung laden<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>`,
};
export const sheetView = (ctx, sheet) => SHEETS[sheet.type]?.(ctx, sheet) || "";

/* ---------- Text for sharing ---------- */
export function shareText(S, ev, format) {
  const items = openItems(S, ev).filter(it => !(S.shareMissing && S.checked[it.pid]));
  if (!items.length) return "Alles eingekauft.";
  const groups = Object.keys(CATEGORIES).map(c => [CATEGORIES[c], items.filter(it => PRODUCTS[it.pid].cat === c).sort((a, b) => PRODUCTS[a.pid].name.localeCompare(PRODUCTS[b.pid].name, "de"))]).filter(g => g[1].length);
  // one item per line, nothing else: that is what list apps can paste
  if (format === "simple") return groups.flatMap(g => g[1].map(it => `${PRODUCTS[it.pid].name} (${cartQty(it)})`)).join("\n");
  const lines = [`Einkauf bei ${storeOf(S).name}`, ...groups.flatMap(([name, list]) => ["", name, ...list.map(it => `☐ ${PRODUCTS[it.pid].name}, ${cartQty(it)}, ${eur(it.total)}`)]), "", `Summe etwa ${eur(items.reduce((a, b) => a + b.total, 0))}`];
  if (format === "plan") for (const { wd, date } of planDays(S.plan)) {
    const meals = SLOTS.map(s => [s, S.plan.cells[cellKey(wd, s.id)]]).filter(m => m[1]);
    if (meals.length) lines.push("", `${DAYS[wd]}, ${dayMonth(date)}`, ...meals.map(([s, c]) => `${s.name}: ${c.r === OUT ? "auswärts" : RECIPES[c.r].name}`));
  }
  return lines.join("\n");
}
