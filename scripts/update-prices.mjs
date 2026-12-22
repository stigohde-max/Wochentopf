// Collects current prices from the Aldi Süd product pages and writes prices/prices.json for the app.
// Runs every Monday (.github/workflows/prices.yml). robots.txt of aldi-sued.de allows fetching the product pages.
//
// The app must never lose good prices: what isn't found keeps its last price for up to MAX_AGE days,
// and if far too little is found the job fails without writing, so GitHub reports it by e-mail.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; Wochentopf-Preisabruf/2.0; +https://github.com/stigohde-max/Wochentopf)", "Accept-Language": "de-DE" };
const SITEMAPS = ["https://www.aldi-sued.de/sitemap_products.xml", "https://www.aldi-sued.de/sitemap.xml"];
const MAX_AGE = 70, MIN_SHARE = 0.5;

// grams or millilitres in a name like "Speisequark 500 g" or "Riegel 3 x 45 g"
export function gramsOf(text) {
  const t = text.replace(/,/g, "."), unit = (v, u) => v * (/^(kg|l)$/i.test(u) ? 1000 : 1);
  const multi = t.match(/(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/i);
  if (multi) return multi[1] * unit(+multi[2], multi[3]);
  const last = [...t.matchAll(/(\d+(?:\.\d+)?)\s*(kg|g|ml|l)\b/gi)].at(-1);
  return last ? unit(+last[1], last[2]) : null;
}
// price from the schema.org data every product page carries
export function readProduct(html) {
  for (const [, json] of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      for (const j of [JSON.parse(json)].flat()) {
        const offer = [j.offers].flat()[0];
        if (j["@type"] === "Product" && +offer?.price > 0) return { name: j.name, price: +offer.price };
      }
    } catch { /* another script block */ }
  }
  return null;
}
export function convert(found, slug, rule, pack) {
  if (rule.pack) return found.price;
  const grams = rule.pieces ? rule.pieces * rule.pieceG : gramsOf(found.name) || gramsOf(slug.replace(/-/g, " "));
  return grams ? Math.round(found.price / grams * pack * 100) / 100 : null;
}
// today's finds win, older prices stay until they are too old
export function merge(previous, found, today) {
  const items = {};
  for (const [id, old] of Object.entries(previous?.items || {})) {
    const seen = old.seen || previous.updated.slice(0, 10);
    if ((new Date(today) - new Date(seen)) / 864e5 <= MAX_AGE) items[id] = { ...old, seen };
  }
  for (const id in found) items[id] = { ...found[id], seen: today };
  return items;
}

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      if (res.ok) return text;
      if (i >= tries || res.status < 500) throw new Error(`${res.status} ${res.headers.get("content-type")} ${text.slice(0, 160).replace(/\s+/g, " ")}`);
    } catch (e) { if (i >= tries || /^Error: 4/.test(String(e))) throw e; }
    await new Promise(r => setTimeout(r, 4000 * i));
  }
}
async function productUrls(log) {
  for (const start of SITEMAPS) try {
    const xml = await get(start), locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1]);
    let urls = locs.filter(u => u.includes("/produkt/"));
    if (!urls.length) for (const part of locs.filter(u => /\.xml/.test(u) && /product|produkt/i.test(u))) urls.push(...[...(await get(part)).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1]).filter(u => u.includes("/produkt/")));
    log.push(`${start}: ${xml.length} Zeichen, ${locs.length} Einträge, ${urls.length} Produkte${urls.length ? "" : `; Anfang: ${xml.slice(0, 200).replace(/\s+/g, " ")}; Beispiele: ${locs.slice(0, 6).join(" ")}`}`);
    if (urls.length) return urls;
  } catch (e) {
    log.push(`${start}: ${e.message}`);
    if (e.message.startsWith("403")) break; // the shop says no: respect that and try again next week
  }
  return [];
}

async function main() {
  const json = async f => JSON.parse(await readFile(new URL(`../prices/${f}`, import.meta.url), "utf8"));
  const [sources, catalog, previous] = await Promise.all([json("sources.json"), json("catalog.json"), json("prices.json").catch(() => null)]);
  const today = new Date().toISOString().slice(0, 10), log = [], found = {};
  const urls = (await productUrls(log)).map(url => ({ url, slug: decodeURIComponent(url.split("/produkt/")[1] || "") }));
  if (!urls.length) { console.error(log.join("\n") + "\n::error::Aldi Süd liefert gerade keine Produktliste. Die bisherigen Preise bleiben unverändert."); process.exit(1); }
  const rules = Object.entries(sources).filter(([id]) => catalog[id]);
  for (const [id, rule] of rules) {
    const pages = urls.filter(u => rule.slugs.some(s => u.slug.startsWith(s))).slice(0, 4);
    if (!pages.length) {
      // the article may have a new name: show what looks alike, so sources.json can be updated
      const words = rule.slugs[0].split("-").filter(w => w.length > 4 && !/^\d/.test(w)).slice(-3);
      const near = urls.filter(u => words.length && words.filter(w => u.slug.includes(w)).length >= Math.min(2, words.length)).slice(0, 4).map(u => u.slug);
      log.push(`${id}: nicht im Sortiment${near.length ? `, ähnlich: ${near.join(", ")}` : ""}`);
      continue;
    }
    for (const { url, slug } of pages) {
      await new Promise(r => setTimeout(r, 400)); // be polite
      try {
        const p = readProduct(await get(url)), price = p && convert(p, slug, rule, catalog[id].size);
        if (!price) { log.push(`${id}: kein Preis auf ${slug}`); continue; }
        const ratio = price / catalog[id].base;
        if (ratio > 2.5 || ratio < 0.3) { log.push(`${id}: verworfen, ${price} € statt etwa ${catalog[id].base} € (${p.name})`); continue; }
        if (!found[id] || price < found[id].price) found[id] = { price, aldi: { name: p.name, price: p.price, url } };
      } catch (e) { log.push(`${id}: ${e.message}`); }
    }
  }
  // products without a rule: articles whose name contains ours, as ideas for sources.json
  const plain = t => t.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
  const ideas = Object.fromEntries(Object.keys(catalog).filter(id => !sources[id]).map(id => {
    const stem = plain(catalog[id].name).match(/[a-z]{4,}/)?.[0].replace(/(en|n|s)$/, "");
    return [id, urls.filter(u => stem && new RegExp(`(^|-)${stem}`).test(u.slug)).map(u => u.slug.replace(/-0{6,}\d+$/, "")).sort((x, y) => x.length - y.length).slice(0, 8)];
  }));
  const n = Object.keys(found).length;
  console.log(log.join("\n") + `\n${n} von ${rules.length} Preisen gefunden`);
  if (n < rules.length * MIN_SHARE) { console.error("::error::Zu wenige Preise gefunden. Die bisherigen Preise bleiben unverändert."); process.exit(1); }
  const items = merge(previous, found, today);
  const save = (f, data) => writeFile(new URL(`../prices/${f}`, import.meta.url), JSON.stringify(data, null, 1) + "\n");
  await save("prices.json", { updated: new Date().toISOString(), source: "aldi-sued.de", count: Object.keys(items).length, items });
  await save("report.json", { at: new Date().toISOString(), found: n, of: rules.length, kept: Object.keys(items).length - n, log, ideas });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
