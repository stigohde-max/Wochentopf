// The saved state, its defaults, and the way old saves are brought up to date.
import { RECIPES } from "./data/recipes.js";
import { PRODUCTS } from "./data/products.js";
import { EXCLUDES, STORES } from "./data/base.js";
import { OUT, isoDate, addDays, weekday, cellKey } from "./engine.js";

export const DEFAULTS = {
  store: "lidl", budget: 40, goal: "protein", diet: "all", kcal: 2200, quick: false, twoDays: false,
  persons: 1, people: [], guests: 0, meals: { bf: true, lunch: true, dinner: true, snack: false },
  mealPersons: {}, mealEaters: {}, mealGuests: {}, fixed: {},
  exclude: [], dislikeP: [], dislikeR: [], likeR: [], recent: [],
  plan: null, seed: 7, swaps: {}, checked: {}, home: {}, pantry: {}, pantrySnap: {}, shopDone: false,
  prices: {}, showNutri: true, shareMissing: false,
};

// saves from before December 2026 kept lists of dishes and derived the meals from the settings
function planFromV1(old) {
  const p = old.plan, meals = old.meals || DEFAULTS.meals, fixed = old.fixed || {};
  const made = old.createdAt ? new Date(old.createdAt) : new Date();
  const start = isoDate(addDays(made, -weekday(made))), cells = {};
  const known = r => r === OUT || !!RECIPES[r];
  for (const key in fixed) if (known(fixed[key])) cells[key] = { r: fixed[key], fixed: true };
  for (let d = 0; d < 7; d++) for (const [slot, list] of [["bf", p.bf], ["snack", p.sn]]) {
    const key = cellKey(d, slot);
    if (!cells[key] && meals[slot] && known(list?.[d])) cells[key] = { r: list[d] };
  }
  const slots = [];
  for (let d = 0; d < 7; d++) {
    if (meals.lunch && meals.dinner) slots.push([d, "dinner"], [(d + 1) % 7, "lunch"]);
    else if (meals.lunch || meals.dinner) slots.push([d, meals.lunch ? "lunch" : "dinner"]);
  }
  const free = slots.map(([d, s]) => cellKey(d, s)).filter(k => !cells[k]);
  free.forEach((key, i) => {
    const r = p.batches?.[Math.floor(i / 2)];
    if (known(r)) cells[key] = i % 2 ? { r, from: free[i - 1] } : { r };
  });
  return Object.keys(cells).length ? { v: 2, start, scale: p.scale || 1, cells } : null;
}

export function loadState(raw) {
  const S = { ...structuredClone(DEFAULTS) };
  if (!raw || typeof raw !== "object") return S;
  for (const k in DEFAULTS) if (raw[k] != null && Array.isArray(raw[k]) === Array.isArray(DEFAULTS[k])) S[k] = structuredClone(raw[k]);
  S.meals = { ...DEFAULTS.meals, ...raw.meals };
  if (raw.isExample) S.plan = null;
  else if (S.plan && S.plan.v !== 2) S.plan = planFromV1(raw);
  // drop references to things that no longer exist
  const recipe = r => !!RECIPES[r], product = p => !!PRODUCTS[p], exclude = e => EXCLUDES.some(x => x.id === e);
  S.likeR = S.likeR.filter(recipe); S.dislikeR = S.dislikeR.filter(recipe); S.recent = S.recent.filter(recipe);
  S.dislikeP = S.dislikeP.filter(product); S.exclude = S.exclude.filter(exclude);
  S.people = S.people.filter(p => p && p.id).map(p => ({ ...p, name: String(p.name || "Person"), exclude: (p.exclude || []).filter(exclude) }));
  for (const k of ["pantry", "pantrySnap", "checked", "home"]) for (const id in S[k]) if (!product(id)) delete S[k][id];
  for (const id in S.swaps) if (!product(id) || !product(S.swaps[id])) delete S.swaps[id];
  for (const k in S.fixed) if (S.fixed[k] !== OUT && !recipe(S.fixed[k])) delete S.fixed[k];
  if (S.plan) for (const k in S.plan.cells) { const c = S.plan.cells[k]; if (c.r !== OUT && !recipe(c.r)) delete S.plan.cells[k]; }
  if (!STORES.some(s => s.id === S.store)) S.store = DEFAULTS.store;
  return S;
}

/* ---------- Price feed ---------- */
// An empty or broken download never replaces good prices.
export const feedOk = f => !!(f && f.items && Object.keys(f.items).length);
export const newerFeed = (a, b) => !feedOk(b) ? (feedOk(a) ? a : null) : !feedOk(a) || b.updated > a.updated ? b : a;
