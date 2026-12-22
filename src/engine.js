// The planner. No DOM and no globals: everything is a function of the state S and the price feed, so tests can run it.
import { PRODUCTS } from "./data/products.js";
import { RECIPES } from "./data/recipes.js";
import { STORES, DURABLE, SLOTS, SLOT_TYPE, SLOT_WEIGHT, FULL_DAY, DIET_LEVEL, PRODUCT_LEVEL, EXCLUDES, STAPLES } from "./data/base.js";

export const OUT = "__out"; // a fixed "eating out" meal

/* ---------- Dates ---------- */
export const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseDate = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const weekday = d => (d.getDay() + 6) % 7; // 0 = Monday
export const daysBetween = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 864e5);
export const planDays = plan => Array.from({ length: 7 }, (_, i) => { const date = addDays(parseDate(plan.start), i); return { i, date, wd: weekday(date) }; });
export const cellKey = (wd, slot) => `${wd}-${slot}`;
export const splitKey = key => { const [wd, slot] = key.split("-"); return [+wd, slot]; };

/* ---------- Prices and amounts ---------- */
export const storeOf = S => STORES.find(s => s.id === S.store) || STORES[2];
export function priceOf(S, feed, pid) {
  const own = S.prices[S.store]?.[pid];
  if (own > 0) return own;
  const base = feed?.items?.[pid]?.price ?? PRODUCTS[pid].price;
  const { factor } = storeOf(S);
  return factor === 1 ? base : Math.max(0.19, Math.ceil(base * factor * 10 - 1e-6) / 10 - 0.01);
}
// what lands in the trolley: loose goods by the piece, everything else in whole packs
export function buy(pid, grams, price) {
  const p = PRODUCTS[pid], unit = p.loose || p.size;
  const count = Math.max(1, Math.ceil(grams / unit - 0.04));
  const bought = count * unit, total = bought / p.size * price;
  return { count, bought, total, used: Math.min(1, grams / bought) * total, rest: Math.max(0, bought - grams) };
}
// one portion of a recipe after swaps: [{ pid, g, was }]
export function portion(rid, scale = 1, swaps = {}) {
  return Object.entries(RECIPES[rid].items).map(([was, grams]) => {
    const pid = swaps[was] && PRODUCTS[swaps[was]] ? swaps[was] : was;
    const step = PRODUCTS[pid].step || 5;
    const g = grams * scale * (pid === was ? 1 : (PRODUCTS[pid].factor || 1) / (PRODUCTS[was].factor || 1));
    return { pid, was, g: Math.max(step, Math.round(g / step) * step) };
  });
}
export function nutrition(rid, scale, swaps) {
  let protein = 0, kcal = 0;
  for (const { pid, g } of portion(rid, scale, swaps)) { protein += g * PRODUCTS[pid].protein / 100; kcal += g * PRODUCTS[pid].kcal / 100; }
  return { protein, kcal };
}
export const portionCost = (S, feed, rid, scale) => portion(rid, scale, S.swaps).reduce((a, { pid, g }) => a + g / PRODUCTS[pid].size * priceOf(S, feed, pid), 0);
export const staplesOf = rid => { const text = RECIPES[rid].steps.join(" "); return STAPLES.filter(s => s.find.test(text)); };

/* ---------- Who eats what ---------- */
export const personById = (S, id) => S.people.find(p => p.id === id);
export const weeklyEaters = S => S.people.filter(p => p.on !== false).map(p => p.id);
export const eatersOf = (S, key) => Array.isArray(S.mealEaters[key]) ? S.mealEaters[key].filter(id => personById(S, id)) : weeklyEaters(S);
export const guestsOf = (S, key) => S.mealGuests[key] ?? S.guests ?? 0;
export const household = S => S.people.length ? weeklyEaters(S).length + (S.guests || 0) : S.persons || 1;
export const portionsAt = (S, key) => S.people.length ? eatersOf(S, key).length + guestsOf(S, key) : S.mealPersons[key] ?? (S.persons || 1);
export const isCustom = (S, key) => S.people.length ? Array.isArray(S.mealEaters[key]) || S.mealGuests[key] != null : S.mealPersons[key] != null;

function ruleOf(diet, exclude, dislikes = []) {
  const ids = new Set(exclude);
  return { level: DIET_LEVEL[diet || "all"], ids, banned: new Set([...EXCLUDES.filter(e => ids.has(e.id)).flatMap(e => e.products), ...dislikes]) };
}
// everything the people at these meals (default: everyone this week) can't or won't eat
export function ruleFor(S, keys) {
  const people = [...new Set(keys ? keys.flatMap(k => eatersOf(S, k)) : weeklyEaters(S))].map(id => personById(S, id));
  const rule = ruleOf(S.diet, [...S.exclude, ...people.flatMap(p => p.exclude || [])], S.dislikeP);
  rule.level = Math.min(rule.level, ...people.map(p => DIET_LEVEL[p.diet || "all"]));
  return rule;
}
export const productOk = (pid, rule) => !rule.banned.has(pid) && PRODUCT_LEVEL[PRODUCTS[pid].diet] <= rule.level;
export function recipeOk(rid, rule, swaps = {}) {
  return Object.keys(RECIPES[rid].items).every(was => productOk(swaps[was] || was, rule))
    && !staplesOf(rid).some(s => s.contains?.some(id => rule.ids.has(id)));
}
export const cantEat = (S, rid, key) => eatersOf(S, key).map(id => personById(S, id)).filter(p => !recipeOk(rid, ruleOf(p.diet, p.exclude || []), S.swaps));

/* ---------- Week layout: which meals are cooked together ---------- */
export const fixedAt = (S, key) => { const r = S.fixed[key]; return r === OUT || RECIPES[r] ? r : null; };
// meals of the first day that are already over when the plan starts today
export const slotsOver = hour => new Set([...(hour >= 10 ? ["bf"] : []), ...(hour >= 14 ? ["lunch"] : []), ...(hour >= 20 ? ["dinner", "snack"] : [])]);

// groups: [{ type, keys, fixed? }] — keys[0] is where it is cooked, the others eat the leftovers (mains) or repeat it (breakfast, snack)
export function layout(S, start, over = new Set()) {
  const days = planDays({ start }), groups = [], done = new Set();
  const open = (i, slot) => { // can the planner fill this meal?
    if (i > 6 || !S.meals[slot] || (i === 0 && over.has(slot))) return null;
    const key = cellKey(days[i].wd, slot);
    return fixedAt(S, key) || done.has(key) ? null : key;
  };
  for (const { i, wd } of days) for (const { id: slot } of SLOTS) {
    const key = cellKey(wd, slot), rid = fixedAt(S, key);
    if (rid && !(i === 0 && over.has(slot))) groups.push({ type: SLOT_TYPE[slot], keys: [key], fixed: rid });
  }
  for (let i = 0; i < 7; i++) for (const slot of ["lunch", "dinner"]) {
    const key = open(i, slot);
    if (!key) continue;
    const keys = [key];
    const next = slot === "dinner" && open(i + 1, "lunch") || (S.twoDays && S.meals.lunch !== S.meals.dinner ? open(i + 1, slot) : null);
    if (next) keys.push(next);
    keys.forEach(k => done.add(k));
    groups.push({ type: "main", keys });
  }
  // breakfasts and snacks rotate through a few recipes
  for (const [slot, n] of [["bf", 3], ["snack", 2]]) {
    const keys = days.map(d => open(d.i, slot)).filter(Boolean);
    for (let g = 0; g < Math.min(n, keys.length); g++) groups.push({ type: SLOT_TYPE[slot], keys: keys.filter((_, i) => i % n === g), rotate: true });
  }
  return groups;
}

/* ---------- Evaluating a week ---------- */
const PIDS = Object.keys(PRODUCTS), INDEX = Object.fromEntries(PIDS.map((id, i) => [id, i]));
const SIZE = PIDS.map(id => PRODUCTS[id].size), PACK = PIDS.map(id => PRODUCTS[id].loose || PRODUCTS[id].size), KEEPS = PIDS.map(id => DURABLE.has(PRODUCTS[id].cat));
const VEG = new Set(["paprika", "zucchini", "champignons", "tomaten", "karotten", "gurke", "lauch", "blumenkohl", "aubergine", "kuerbis", "salat", "avocado", "brokkoli", "erbsen", "gemuesemix", "spinat", "tomatenDose", "passiert", "rotkohl", "apfel", "banane", "beeren", "heidelbeeren"].map(id => INDEX[id]));
const PROTEIN_SOURCE = ["haehnchen", "pute", "hack", "rinderhack", "rindersteak", "gyros", "schnitzel", "bratwurst", "lachs", "thunfisch", "garnelen", "tofu", "soja", "linsen", "kichererbsen", "kidney", "eier", "quark", "halloumi", "feta", "mozzarella"];

export const stockNow = S => S.shopDone ? S.pantrySnap || {} : S.pantry || {};

// prices, stock and portions looked up once per planning run
function lookup(S, feed) {
  const stock = stockNow(S), cache = {};
  return {
    price: PIDS.map(id => priceOf(S, feed, id)),
    stock: PIDS.map(id => stock[id] || 0),
    dish(rid, scale) {
      const byScale = cache[scale] ||= {};
      return byScale[rid] ||= { items: portion(rid, scale, S.swaps).map(x => [INDEX[x.pid], x.g]), ...nutrition(rid, scale, S.swaps) };
    },
  };
}
// entries: [{ rid, portions (all people), meals (times one person eats it) }]
function measure(look, entries, scale) {
  const need = new Float64Array(PIDS.length);
  let protein = 0, kcal = 0;
  for (const { rid, portions, meals } of entries) {
    if (!portions) continue;
    const d = look.dish(rid, scale);
    for (const [i, g] of d.items) need[i] += g * portions;
    protein += d.protein * meals; kcal += d.kcal * meals;
  }
  let cost = 0, saved = 0, waste = 0, veg = 0;
  for (let i = 0; i < need.length; i++) {
    if (!need[i]) continue;
    if (VEG.has(i)) veg++;
    const have = Math.min(need[i], look.stock[i]), g = need[i] - have;
    if (have) saved += have / SIZE[i] * look.price[i];
    if (g < 1) continue;
    // same sum as buy(), without creating an object for each of the many thousand weeks tried
    const bought = Math.max(1, Math.ceil(g / PACK[i] - 0.04)) * PACK[i], total = bought / SIZE[i] * look.price[i];
    cost += total;
    if (!KEEPS[i] && bought > g) waste += total * (1 - g / bought);
  }
  return { need, cost, saved, waste, veg, protein: protein / 7, kcal: kcal / 7 };
}

// how much of seven full eating days a set of meals covers
const shareOf = (S, groups) => Math.min(1, groups.flatMap(g => g.fixed === OUT ? [] : g.keys).filter(k => portionsAt(S, k)).reduce((a, k) => a + SLOT_WEIGHT[splitKey(k)[1]], 0) / (7 * FULL_DAY));
const entryOf = (S, g, rid) => ({ rid, portions: g.keys.reduce((a, k) => a + portionsAt(S, k), 0), meals: g.keys.filter(k => portionsAt(S, k)).length });

export function planGroups(plan) {
  const groups = [], byCook = {};
  for (const [key, c] of Object.entries(plan.cells)) if (!c.from) groups.push(byCook[key] = { type: SLOT_TYPE[splitKey(key)[1]], keys: [key], rid: c.r, fixed: c.fixed ? c.r : undefined });
  for (const [key, c] of Object.entries(plan.cells)) if (c.from) byCook[c.from]?.keys.push(key);
  return groups;
}
// the finished week with its shopping items, for display
export function evaluate(S, feed, plan) {
  const look = lookup(S, feed), groups = planGroups(plan);
  const m = measure(look, groups.filter(g => g.rid !== OUT).map(g => entryOf(S, g, g.rid)), plan.scale || 1);
  const items = [];
  m.need.forEach((g, i) => {
    if (!g) return;
    const pid = PIDS[i], price = look.price[i], have = Math.min(g, look.stock[i]);
    items.push({ pid, g, have, price, ...(g - have < 1 ? { count: 0, bought: 0, total: 0, used: 0, rest: 0 } : buy(pid, g - have, price)) });
  });
  const share = shareOf(S, groups.map(g => ({ ...g, fixed: g.rid })));
  const staples = [...new Set(groups.filter(g => g.rid !== OUT).flatMap(g => staplesOf(g.rid).map(s => s.name)))];
  return { items, staples, share, cost: m.cost, usedCost: items.reduce((a, b) => a + b.used, 0), protein: m.protein, kcal: m.kcal, target: S.kcal * share };
}

/* ---------- Planning ---------- */
function rng(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const shuffled = (arr, rand) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

function problem(S, feed, groups) {
  const look = lookup(S, feed), share = shareOf(S, groups);
  const recent = new Set(S.recent), liked = new Set(S.likeR), aim = S.budget * share, target = S.kcal * share;
  const eaten = groups.filter(g => g.fixed !== OUT);
  const base = groups.filter(g => !g.fixed);
  const counts = eaten.map(g => entryOf(S, g, g.fixed)); // portions per meal never change while dishes are tried
  const entries = rids => { let k = 0; return counts.map(c => c.rid ? c : { rid: rids[k++], portions: c.portions, meals: c.meals }); };
  // portions follow the energy target; the budget wins if both can't be met
  function size(rids) {
    const list = entries(rids).filter(e => e.rid);
    const raw = list.reduce((a, e) => a + (e.portions ? look.dish(e.rid, 1).kcal * e.meals : 0), 0) / 7;
    let scale = raw ? Math.min(2, Math.max(0.8, Math.round(target / raw * 20) / 20)) : 1;
    let m = measure(look, list, scale);
    while (m.cost > S.budget + 0.004 && scale > 0.85) { scale = Math.round((scale - 0.05) * 100) / 100; m = measure(look, list, scale); }
    return { scale, m };
  }
  function score(rids, m) {
    const off = Math.max(0, aim * 0.9 - m.cost) + Math.max(0, m.cost - aim * 1.05) * 2;
    const enough = target * 0.07; // about 28 % of the energy; more protein than that brings little
    let s = S.goal === "cheap" ? m.protein * 0.05 - m.cost * 2
      : S.goal === "protein" ? Math.min(m.protein, enough) + Math.max(0, m.protein - enough) * 0.1 + Math.min(12, m.veg) * 0.8 - off * 1.5
        : m.protein * 0.35 + Math.min(16, m.veg) * 1.5 - off * 1.5;
    s -= Math.abs(m.kcal - target) * 0.01 + Math.max(0, target * 0.92 - m.kcal) * 0.04;
    s += m.saved * 1.5 - m.waste * 0.8;
    if (m.cost > S.budget + 0.004) s -= 1000 + (m.cost - S.budget) * 10;
    const seen = {}, source = {};
    [...rids, ...eaten.map(g => g.fixed)].forEach(r => { if (r) seen[r] = (seen[r] || 0) + 1; });
    for (const r in seen) {
      s -= (seen[r] - 1) * 40; // a dish once a week: the evening it is cooked and the lunch after
      if (liked.has(r)) s += 8; else if (recent.has(r)) s -= 9;
    }
    rids.forEach((r, i) => {
      if (!r || base[i].type !== "main") return;
      if (S.quick && splitKey(base[i].keys[0])[0] < 5 && RECIPES[r].min > 25) s -= 15;
      const p = PROTEIN_SOURCE.find(x => x in RECIPES[r].items);
      if (p) source[p] = (source[p] || 0) + 1;
    });
    for (const p in source) s -= Math.max(0, source[p] - 2) * 5; // not chicken every evening
    return s;
  }
  return { base, size, score };
}
const poolFor = (S, type, keys) => {
  const rule = ruleFor(S, S.people.length ? keys : null);
  return Object.keys(RECIPES).filter(r => RECIPES[r].type === type && !S.dislikeR.includes(r) && recipeOk(r, rule, S.swaps));
};

// Several random weeks, each improved dish by dish until nothing gets better; one of the best is taken.
export function makePlan(S, feed, { start, over = new Set(), seed = 1, tries = 6 }) {
  const all = layout(S, start, over);
  const pools = all.map(g => g.fixed ? null : poolFor(S, g.type, g.keys));
  const missing = [...new Set(all.filter((g, i) => pools[i] && !pools[i].length).map(g => g.type))];
  const groups = all.filter((g, i) => !pools[i] || pools[i].length), usable = pools.filter(p => p && p.length);
  const { base, size, score } = problem(S, feed, groups);
  const rand = rng(seed), found = [];
  for (let t = 0; t < tries; t++) {
    const taken = new Set();
    const rids = usable.map(pool => { const order = shuffled(pool, rand); const r = order.find(x => !taken.has(x)) || order[0]; taken.add(r); return r; });
    let { scale, m } = size(rids), best = score(rids, m);
    for (let pass = 0; pass < 6; pass++) {
      let better = false;
      for (const i of shuffled(rids.map((_, i) => i), rand)) for (const r of shuffled(usable[i], rand).slice(0, 45)) {
        const old = rids[i];
        if (r === old) continue;
        rids[i] = r;
        const next = size(rids), s = score(rids, next.m);
        if (s > best + 0.01) { best = s; scale = next.scale; better = true; } else rids[i] = old;
      }
      if (!better) break;
    }
    found.push({ rids, scale, best });
  }
  found.sort((a, b) => b.best - a.best);
  const good = found.filter(f => f.best >= found[0].best - 4), pick = good[Math.floor(rand() * good.length)];
  const cells = {};
  for (const g of groups) if (g.fixed) cells[g.keys[0]] = { r: g.fixed, fixed: true };
  base.forEach((g, i) => g.keys.forEach((k, n) => { cells[k] = g.rotate || !n ? { r: pick.rids[i] } : { r: pick.rids[i], from: g.keys[0] }; }));
  return { plan: { v: 2, start, scale: pick.scale, cells }, missing };
}

/* ---------- Changing single meals; the rest of the week stays ---------- */
export const cookKey = (plan, key) => plan.cells[key]?.from || key;
export const groupKeys = (plan, key) => { const c = cookKey(plan, key); return [c, ...Object.keys(plan.cells).filter(k => plan.cells[k].from === c)]; };
export function withDish(plan, key, rid) {
  const cells = { ...plan.cells };
  for (const k of groupKeys(plan, key)) cells[k] = { ...cells[k], r: rid };
  return { ...plan, cells };
}
// other dishes for a meal, best first: [{ rid, delta }]
export function alternatives(S, feed, plan, key) {
  const keys = groupKeys(plan, key), used = new Set(Object.values(plan.cells).map(c => c.r));
  const groups = planGroups(plan), at = groups.findIndex(g => g.keys[0] === keys[0]);
  // everything but this meal counts as given
  const { score } = problem(S, feed, groups.map((g, i) => ({ ...g, fixed: i === at ? undefined : g.rid })));
  const look = lookup(S, feed), before = evaluate(S, feed, plan).cost;
  return poolFor(S, groups[at].type, keys).filter(r => !used.has(r)).map(rid => {
    const m = measure(look, groups.filter((g, i) => i === at || g.rid !== OUT).map(g => entryOf(S, g, g === groups[at] ? rid : g.rid)), plan.scale || 1);
    return { rid, delta: m.cost - before, score: score([rid], m) };
  }).sort((a, b) => b.score - a.score);
}
// replace every dish somebody at the table can't eat (or that was sorted out)
export function repair(S, feed, plan) {
  const changed = [];
  for (const g of planGroups(plan)) {
    if (g.fixed || (!S.dislikeR.includes(g.rid) && recipeOk(g.rid, ruleFor(S, S.people.length ? g.keys : null), S.swaps))) continue;
    const next = alternatives(S, feed, plan, g.keys[0])[0];
    if (next) { plan = withDish(plan, g.keys[0], next.rid); changed.push({ from: g.rid, to: next.rid }); }
  }
  return { plan, changed };
}
// pin a dish (or OUT) to a meal, or release it with rid = null
export function pinMeal(S, feed, plan, key, rid) {
  const cells = { ...plan.cells }, old = cells[key];
  const heirs = Object.keys(cells).filter(k => cells[k].from === key);
  if (rid) {
    heirs.forEach((k, i) => { cells[k] = i ? { r: old.r, from: heirs[0] } : { r: old.r }; }); // leftovers without a pot get cooked fresh
    cells[key] = { r: rid, fixed: true };
    return { ...plan, cells };
  }
  delete cells[key];
  if (!S.meals[splitKey(key)[1]]) return { ...plan, cells };
  const pool = poolFor(S, SLOT_TYPE[splitKey(key)[1]], [key]);
  if (!pool.length) return { ...plan, cells };
  cells[key] = { r: old && old.r !== OUT && pool.includes(old.r) ? old.r : pool[0] };
  const next = { ...plan, cells }, alt = alternatives(S, feed, next, key)[0];
  return alt ? withDish(next, key, alt.rid) : next;
}

/* ---------- Pantry ---------- */
// After shopping: what was used leaves the pantry, durable leftovers go in. Returns the new state fields and what was added.
export function closeShopping(S, items) {
  const pantry = { ...S.pantry }, added = [];
  for (const it of items) {
    let left = (pantry[it.pid] || 0) - it.have;
    const rest = S.home[it.pid] ? 0 : it.rest;
    if (DURABLE.has(PRODUCTS[it.pid].cat) && rest >= 20) { left += rest; added.push({ pid: it.pid, g: rest }); }
    if (left >= 20) pantry[it.pid] = Math.round(left); else delete pantry[it.pid];
  }
  return { pantrySnap: { ...S.pantry }, pantry, added };
}
