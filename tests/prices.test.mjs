import test from "node:test";
import assert from "node:assert/strict";
import { gramsOf, readProduct, convert, merge } from "../scripts/update-prices.mjs";

test("pack sizes are read from product names", () => {
  assert.equal(gramsOf("Speisequark Magerstufe 500 g, 0,3 %"), 500);
  assert.equal(gramsOf("H-Milch 1,5 % 1 l"), 1000);
  assert.equal(gramsOf("Sojaghurt 0,5 kg"), 500);
  assert.equal(gramsOf("Riegel 3 x 45 g"), 135);
  assert.equal(gramsOf("Blumenkohl, Stück"), null);
});
test("prices come from the product data and are converted to our pack", () => {
  const html = '<script type="application/ld+json">{"@type":"BreadcrumbList"}</script><script type="application/ld+json">{"@type":"Product","name":"Gouda 250 g","offers":{"price":"1.79"}}</script>';
  assert.equal(convert(readProduct(html), "", {}, 200), 1.43);
  assert.equal(convert({ name: "Eier, 18er", price: 4.19 }, "", { pieces: 18, pieceG: 60 }, 600), 2.33);
  assert.equal(readProduct("<html>"), null);
});
test("missing products keep their last price for ten weeks", () => {
  const before = { updated: "2026-12-14T03:00:00Z", items: { quark: { price: 1.05 }, milch: { price: 0.9, seen: "2026-09-01" } } };
  const items = merge(before, { gouda: { price: 2.4 } }, "2026-12-21");
  assert.deepEqual(items, { quark: { price: 1.05, seen: "2026-12-14" }, gouda: { price: 2.4, seen: "2026-12-21" } });
});
