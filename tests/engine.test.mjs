import test from "node:test";
import assert from "node:assert/strict";
import { RECIPES } from "../src/data/recipes.js";
import { PRODUCTS } from "../src/data/products.js";
import { EXCLUDES } from "../src/data/base.js";
import * as E from "../src/engine.js";
import { DEFAULTS, loadState, newerFeed } from "../src/state.js";

const START = "2026-12-23"; // a Wednesday
const state = (over = {}) => ({ ...structuredClone(DEFAULTS), ...over });
const plan = (S, opts = {}) => E.makePlan(S, null, { start: START, seed: 3, ...opts });
const dishes = p => E.planGroups(p).filter(g => g.type === "main").map(g => g.rid);

test("a week stays in budget, near the energy target, and repeats no dish", () => {
  for (const [store, budget, kcal, goal] of [["lidl", 40, 2200, "protein"], ["rewe", 80, 2700, "protein"], ["lidl", 90, 2200, "balanced"], ["aldi-sued", 50, 1800, "balanced"]]) {
    const S = state({ store, budget, kcal, goal }), p = plan(S).plan, ev = E.evaluate(S, null, p), d = dishes(p);
    assert.ok(ev.cost <= budget + 0.01, `${ev.cost} > ${budget}`);
    assert.ok(ev.cost >= budget * 0.8, `nur ${ev.cost} von ${budget}`);
    assert.ok(Math.abs(ev.kcal - ev.target) < ev.target * 0.12, `${ev.kcal} statt ${ev.target}`);
    assert.equal(new Set(d).size, d.length);
  }
});

test("a dish is eaten the evening it is cooked and at the next lunch only", () => {
  const p = plan(state()).plan, order = E.planDays(p).map(d => d.wd);
  for (const [key, c] of Object.entries(p.cells)) {
    if (!c.from) continue;
    const [wd, slot] = E.splitKey(key), [cwd, cslot] = E.splitKey(c.from);
    assert.equal(slot, "lunch"); assert.equal(cslot, "dinner");
    assert.equal(order.indexOf(wd), order.indexOf(cwd) + 1);
  }
  assert.ok(!p.cells["2-lunch"].from, "am ersten Tag gibt es noch keine Reste");
});

test("a plan that starts in the afternoon skips the meals that are over", () => {
  const p = plan(state(), { over: E.slotsOver(15) }).plan;
  assert.ok(!p.cells["2-bf"] && !p.cells["2-lunch"] && p.cells["2-dinner"]);
});

test("every intolerance and diet is respected", () => {
  for (const e of EXCLUDES) {
    const S = state({ exclude: [e.id] }), rule = E.ruleFor(S), { plan: p, missing } = plan(S, { tries: 1 });
    assert.deepEqual(missing, [], e.id);
    for (const c of Object.values(p.cells)) assert.ok(E.recipeOk(c.r, rule), `${e.id}: ${c.r}`);
  }
  for (const c of Object.values(plan(state({ exclude: ["soja"] })).plan.cells)) assert.doesNotMatch(RECIPES[c.r].steps.join(" "), /Sojasoße/);
  const S = state({ people: [{ id: "a", name: "A", diet: "vegan", exclude: ["nuesse"] }, { id: "b", name: "B" }] });
  for (const c of Object.values(plan(S).plan.cells)) for (const pid in RECIPES[c.r].items) assert.equal(PRODUCTS[pid].diet, "vegan");
});

test("changing who eats or what is liked only touches the meals concerned", () => {
  const S = state({ people: [{ id: "a", name: "A" }, { id: "b", name: "B", diet: "vegan", on: false }], budget: 80 }), p = plan(S).plan;
  S.mealEaters["5-dinner"] = ["a", "b"];
  const { plan: q } = E.repair(S, null, p);
  assert.deepEqual(E.cantEat(S, q.cells["5-dinner"].r, "5-dinner"), []);
  for (const k in p.cells) if (!E.groupKeys(p, "5-dinner").includes(k)) assert.equal(q.cells[k].r, p.cells[k].r, k);
  const alt = E.alternatives(S, null, p, "3-dinner")[0], r = E.withDish(p, "3-dinner", alt.rid);
  assert.equal(r.cells["4-lunch"].r, alt.rid);
  assert.ok(Math.abs(E.evaluate(S, null, r).cost - E.evaluate(S, null, p).cost - alt.delta) < 0.01);
});

test("fixed meals and eating out", () => {
  const S = state({ fixed: { "5-bf": "broetchenKlassik", "0-lunch": E.OUT } }), p = plan(S).plan;
  assert.deepEqual(p.cells["5-bf"], { r: "broetchenKlassik", fixed: true });
  assert.equal(p.cells["0-lunch"].r, E.OUT);
  const pinned = E.pinMeal(S, null, p, "3-dinner", "lasagne");
  assert.equal(pinned.cells["3-dinner"].r, "lasagne");
  assert.equal(pinned.cells["4-lunch"].from, undefined);
  assert.ok(E.pinMeal(S, null, pinned, "3-dinner", null).cells["3-dinner"].r);
});

test("the pantry is used first and gets the durable leftovers", () => {
  const S = state({ pantry: { reis: 5000 } }), p = plan(S).plan, ev = E.evaluate(S, null, p), rice = ev.items.find(i => i.pid === "reis");
  if (rice) assert.equal(rice.total, 0);
  const { pantry, added } = E.closeShopping(S, ev.items);
  assert.equal(pantry.reis, 5000 - (rice ? rice.g : 0));
  assert.ok(added.every(a => ["trocken", "konserve", "tk"].includes(PRODUCTS[a.pid].cat)));
});

test("amounts scale with the people at the table and eggs stay whole", () => {
  const S = state(), p = plan(S).plan, two = state({ persons: 2 });
  const g = (s, pid) => E.evaluate(s, null, p).items.find(i => i.pid === pid).g, pid = E.evaluate(S, null, p).items[0].pid;
  assert.equal(g(two, pid), 2 * g(S, pid));
  assert.equal(E.portion("ruehrei", 1.25).find(i => i.pid === "eier").g % 60, 0);
});

test("old saves are migrated, broken ones survive", () => {
  const old = { createdAt: "2026-10-07T10:00:00Z", meals: { bf: true, lunch: true, dinner: true, snack: false }, fixed: { "5-bf": "broetchenKlassik" }, people: [], likeR: ["dal", "gibtsnicht"],
    plan: { bf: Array(7).fill("oats"), sn: [], batches: ["chili", "dal", "bolo", "curry", "lachs", "gyros", "burger"], scale: 1.2 } };
  const S = loadState(old);
  assert.equal(S.plan.start, "2026-10-05");
  assert.deepEqual(S.plan.cells["0-dinner"], { r: "chili" });
  assert.deepEqual(S.plan.cells["1-lunch"], { r: "chili", from: "0-dinner" });
  assert.equal(S.plan.cells["5-bf"].r, "broetchenKlassik");
  assert.deepEqual(S.likeR, ["dal"]);
  assert.ok(E.evaluate(S, null, S.plan).cost > 0);
  assert.equal(loadState({ plan: { bf: [], batches: [] } }).plan, null);
  assert.equal(loadState("kaputt").store, "lidl");
});

test("an empty price download never replaces real prices", () => {
  const good = { updated: "2026-12-14", items: { quark: { price: 1.05 } } };
  assert.equal(newerFeed(good, { updated: "2026-12-21", items: {} }), good);
  assert.equal(newerFeed(null, { updated: "2026-12-21", items: {} }), null);
});

test("planning is fast enough for a phone", () => {
  const t = performance.now(); plan(state());
  assert.ok(performance.now() - t < 1500);
});
