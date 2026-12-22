import test from "node:test";
import assert from "node:assert/strict";
import { PRODUCTS } from "../src/data/products.js";
import { RECIPES } from "../src/data/recipes.js";
import { EXCLUDES, CATEGORIES, PRODUCT_LEVEL } from "../src/data/base.js";

const list = id => EXCLUDES.find(e => e.id === id).products;

test("recipes and alternatives only use known products", () => {
  for (const [id, r] of Object.entries(RECIPES)) {
    for (const p in r.items) assert.ok(PRODUCTS[p], `${id}: ${p}`);
    assert.ok(r.min > 0 && r.steps.length && ["bf", "sn", "main"].includes(r.type), id);
  }
  for (const [id, p] of Object.entries(PRODUCTS)) {
    p.alts.forEach(a => assert.ok(PRODUCTS[a], `${id}: ${a}`));
    assert.ok(CATEGORIES[p.cat] && p.diet in PRODUCT_LEVEL && p.size > 0 && p.price > 0, id);
  }
  EXCLUDES.forEach(e => e.products.forEach(p => assert.ok(PRODUCTS[p], `${e.id}: ${p}`)));
});

test("intolerance lists cover every matching product", () => {
  const byName = (id, re, not = /^$/) => Object.entries(PRODUCTS).forEach(([p, x]) => {
    if (re.test(x.name) && !not.test(x.name)) assert.ok(list(id).includes(p), `${x.name} fehlt bei ${id}`);
  });
  Object.entries(PRODUCTS).filter(([, x]) => x.diet === "fish").forEach(([p]) => assert.ok(list("fisch").includes(p), p));
  byName("rind", /rind/i); byName("schwein", /schwein|schinken|salami|speck|gemischt/i);
  byName("haehnchen", /hähnchen/i); byName("pute", /pute/i);
  byName("laktose", /milch|quark|skyr|käse|joghurt|sahne|butter|mozzarella|gouda/i, /kokosmilch|soja|erdnussbutter/i);
  byName("gluten", /weizen|nudel|spaghetti|brot|brötchen|toast|bulgur|couscous|pizza|spätzle|lasagne|hafer|müsli|tortilla|croissant/i, /reisnudeln/i);
  byName("nuesse", /nuss|nüsse|mandel|pesto/i, /^$/); byName("soja", /soja|tofu|edamame/i); byName("eier", /^eier/i);
});

test("vegan dishes don't mention animal products in their steps", () => {
  for (const [id, r] of Object.entries(RECIPES)) {
    if (!Object.keys(r.items).every(p => PRODUCTS[p].diet === "vegan")) continue;
    assert.doesNotMatch(r.steps.join(" ").replace(/Erdnussbutter/g, ""), /butter\b|honig|sahne|\bkäse|eier\b|speck/i, id);
  }
});
