// Walks through the app like a person would. Needs Playwright: node tests/browser.cjs [folder for screenshots]
const { chromium } = require("playwright"), http = require("http"), fs = require("fs"), path = require("path"), assert = require("assert/strict");
const ROOT = path.join(__dirname, ".."), OUT = process.argv[2];
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
let delay = 0, SAVED = null; // delay only hits browsers that call themselves "slow"
const server = http.createServer((q, s) => setTimeout(() => {
  let f = path.join(ROOT, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, b) => { s.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(f)] || "text/plain" }); s.end(b); });
}, /slow/.test(q.headers["user-agent"]) ? delay : 0));
(async () => {
  await new Promise(r => server.listen(0, r)); const url = `http://localhost:${server.address().port}/`;
  const b = await chromium.launch(), errors = [];
  const open = async (opts, saved) => {
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: "de-DE", permissions: ["clipboard-read", "clipboard-write"], ...opts }), p = await c.newPage();
    p.setDefaultTimeout(6000); p.on("pageerror", e => errors.push(e.message)); p.on("console", m => m.type() === "error" && errors.push(m.text()));
    if (saved) await p.addInitScript(s => { if (!localStorage.getItem("wochentopf-v1")) localStorage.setItem("wochentopf-v1", s); }, JSON.stringify(saved));
    await p.goto(url); await p.waitForTimeout(300); return p;
  };
  const shot = async (p, name, full) => { if (OUT) await p.screenshot({ path: path.join(OUT, name + ".png"), fullPage: !!full }); };
  const wide = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  const state = p => p.evaluate(() => JSON.parse(localStorage.getItem("wochentopf-v1")));
  const act = (p, a, more = "") => p.click(`[data-act="${a}"]${more}`);

  { // plan one week up front for the parts that start with one
    const { makePlan, isoDate } = await import("../src/engine.js"), { loadState } = await import("../src/state.js");
    SAVED = loadState({ meals: {} }); SAVED.plan = makePlan(SAVED, null, { start: isoDate(new Date()), tries: 1 }).plan;
  }
  // the parts are independent and run side by side
  const parts = {
    "Planen, Rezept, Einkauf": async () => {
      // first visit: form, then a week
      let p = await open(); await shot(p, "plan", true); assert.ok(await wide(p));
      await act(p, "start", '[data-id="tomorrow"]');
      await p.locator("#budget").fill("60"); assert.match(await p.textContent("#budgetTag"), /^60/);
      await act(p, "make"); await p.waitForSelector(".week"); await p.waitForTimeout(200);
      await shot(p, "week"); await shot(p, "week-full", true); assert.ok(await wide(p)); assert.equal(await p.locator(".day").count(), 7);
      // recipe sheet, swap, undo
      const dinner = p.locator('.day:nth-of-type(2) .meal:not(.rest)').last(), before = await dinner.locator(".name").textContent();
      await dinner.click(); await p.waitForTimeout(300); await shot(p, "meal"); await act(p, "mode", '[data-mode="swap"]'); await shot(p, "swap");
      await p.locator('[data-act="take"]').first().click(); assert.notEqual(await dinner.locator(".name").textContent(), before);
      await act(p, "undo"); await p.keyboard.press("Escape"); assert.equal(await dinner.locator(".name").textContent(), before);
      // shopping: tick, option sheet, share, done
      await act(p, "tab", '[data-tab="list"]'); await p.locator(".item label").first().click(); await p.waitForTimeout(100);
      await shot(p, "list"); await shot(p, "list-full", true); assert.ok(await wide(p)); assert.match(await p.textContent(".facts"), /1 von/);
      await act(p, "sheet", '[data-type="item"]'); await p.waitForTimeout(300); await shot(p, "item"); await act(p, "close");
      await act(p, "sheet", '[data-type="share"]'); await act(p, "copy"); assert.ok((await p.evaluate(() => navigator.clipboard.readText())).split("\n").length > 8); await shot(p, "share"); await act(p, "close");
      await act(p, "shopDone"); assert.ok(Object.keys((await state(p)).pantry).length); await p.waitForTimeout(200);
    },
    "Personen": async () => {
      let p = await open({}, SAVED);
      let s;
      // people: add two, one vegan -> dishes adapt
      await act(p, "tab", '[data-tab="profile"]'); await shot(p, "profile", true);
      await act(p, "sheet", '[data-type="people"]'); await act(p, "addPerson"); await p.fill("[data-name]", "Anna"); await act(p, "personDiet", '[data-id="vegan"]'); await p.waitForTimeout(300); await shot(p, "person");
      s = await state(p); assert.deepEqual(s.people.map(x => x.name), ["Ich", "Anna"]); assert.equal(s.people[1].diet, "vegan"); await act(p, "close");
      await act(p, "tab", '[data-tab="week"]'); assert.equal(await p.locator(".meal .bad").count(), 0);
    },
    "Ausschlüsse, Feste, Preise": async () => {
      let p = await open({}, SAVED);
      // exclusions, fixed meals, prices
      await act(p, "tab", '[data-tab="profile"]'); await act(p, "sheet", '[data-type="exclude"]'); await act(p, "exclude", '[data-id="gluten"]'); await p.waitForTimeout(200); await shot(p, "exclude"); await act(p, "close");
      await act(p, "sheet", '[data-type="fixed"]'); await act(p, "fix-add"); await shot(p, "fixed"); assert.equal((await state(p)).plan.cells["5-bf"].r, "broetchenKlassik"); await act(p, "close");
      await act(p, "sheet", '[data-type="prices"]'); await p.fill("#priceSearch", "quark"); await p.fill('[data-price="quark"]', "1,49"); await p.keyboard.press("Tab"); assert.equal((await state(p)).prices.lidl.quark, 1.49); await shot(p, "prices"); await act(p, "close");
      await act(p, "sheet", '[data-type="feedback"]'); await act(p, "stars", '[data-n="4"]'); await p.fill("#fbText", "Test"); await act(p, "pay", '[data-v="Ja"]'); assert.equal(await p.inputValue("#fbText"), "Test"); await shot(p, "feedback"); await act(p, "close");
    },
    "Offline": async () => {
      let p = await open({ userAgent: "slow" }, SAVED);
      // offline, and with a connection that hangs
      await p.waitForTimeout(500); await p.reload(); await p.waitForTimeout(300); assert.ok(await p.locator(".week").count(), "öffnet mit der Woche");
      await p.context().setOffline(true); await p.reload(); assert.ok(await p.locator(".week").count(), "offline"); await p.context().setOffline(false);
      delay = 20000; const t = Date.now(); await p.reload({ waitUntil: "commit" }); await p.waitForSelector(".week"); assert.ok(Date.now() - t < 6000, "schwaches Netz"); delay = 0;
    },
    "Alte Daten, Tablet": async () => {
      let p, s;
      // an old save from October, tablet and dark mode
      const old = { store: "rewe", budget: 80, goal: "protein", diet: "all", persons: 1, kcal: 2700, meals: { bf: true, lunch: true, dinner: true, snack: false }, fixed: {}, exclude: ["nuesse"], people: [], likeR: ["dal"], dislikeP: ["quark"], pantry: { reis: 400 }, checked: {}, home: {}, swaps: {}, prices: { rewe: { reis: 1.79 } }, isExample: false, createdAt: "2026-10-07T10:00:00Z",
        plan: { bf: Array(7).fill("oats"), sn: [], batches: ["chili", "dal", "bolo", "curry", "lachs", "gyros", "burger"], scale: 1.3 } };
      p = await open({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 }, old); await shot(p, "tablet-old"); assert.match(await p.textContent(".note"), /vorbei/);
      await act(p, "tab", '[data-tab="plan"]'); await shot(p, "tablet-plan"); await act(p, "make"); await p.waitForTimeout(1500); await shot(p, "tablet-week"); assert.ok(await wide(p));
      s = await state(p); assert.equal(s.store, "rewe"); assert.deepEqual(s.dislikeP, ["quark"]); assert.ok(s.recent.includes("chili"));
      await p.locator(".meal:not(.rest)").nth(1).click(); await p.waitForTimeout(300); await shot(p, "tablet-meal"); await act(p, "close"); await act(p, "tab", '[data-tab="list"]'); await shot(p, "tablet-list");
    },
    "Dunkel": async () => {
      let p;
      p = await open({ colorScheme: "dark" }); await act(p, "make"); await p.waitForSelector(".week"); await p.waitForTimeout(200); await shot(p, "dark-week"); await act(p, "tab", '[data-tab="list"]'); await shot(p, "dark-list");
    },
    "Schmal": async () => {
      let p;
      p = await open({ viewport: { width: 320, height: 640 } }); assert.ok(await wide(p), "320 px"); await act(p, "make"); await p.waitForSelector(".week"); assert.ok(await wide(p)); await shot(p, "small");
    },
  };
  const results = await Promise.all(Object.entries(parts).map(async ([name, run]) => { try { await run(); return `ok      ${name}`; } catch (e) { process.exitCode = 1; return `FEHLER  ${name}: ${String(e.stack).split("\n").filter(l => /Error|browser.cjs|waiting for/.test(l)).slice(0, 4).join(" | ")}`; } }));
  console.log(results.join("\n"));
  if (errors.length) { process.exitCode = 1; console.log("Konsole:", [...new Set(errors)]); }
  await b.close(); process.exit();
})().catch(e => { console.error(e); process.exit(1); });
