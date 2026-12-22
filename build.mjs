// Bundles src/ into the installable app (index.html, sw.js, manifest) without any dependencies.
// node build.mjs            -> app in the repository root
// node build.mjs --artifact out.html -> single page for claude.ai (fonts from Google, no document skeleton)
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { PRODUCTS } from "./src/data/products.js";

const read = f => readFileSync(new URL(f, import.meta.url), "utf8");
const write = (f, text) => writeFileSync(new URL(f, import.meta.url), text);
const MODULES = ["data/products", "data/recipes", "data/base", "engine", "state", "ui", "app"];

// modules share one scope in the bundle, so imports and exports simply fall away; duplicate names would fail the syntax check below
const strip = code => code.replace(/^import [\s\S]*?;\n/gm, "").replace(/^export (?=const|let|function|async)/gm, "");
const feed = existsSync(new URL("prices/prices.json", import.meta.url)) ? JSON.stringify(JSON.parse(read("prices/prices.json"))) : "null";
const script = `"use strict";\n${MODULES.map(m => strip(read(`src/${m}.js`))).join("\n")}`.replace("/*PRICE_FEED*/null", () => feed).replace(/<\/(script)/gi, "<\\/$1");
new Function(script); // syntax check

const FONTS_WEB = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Figtree:wght@400;600;650;700;800&family=IBM+Plex+Mono:wght@400;600&display=swap">';
const FONTS_LOCAL = `<style>${[["Bricolage Grotesque", "200 800", "bricolage"], ["Figtree", "300 900", "figtree"], ["IBM Plex Mono", "400", "plexmono-400"], ["IBM Plex Mono", "600", "plexmono-600"]].map(([name, weight, file]) => `@font-face{font-family:"${name}";font-weight:${weight};font-display:swap;src:url(fonts/${file}.woff2) format("woff2")}`).join("")}</style>`;
const page = fonts => read("src/template.html").replace("<!--FONTS-->", () => fonts).replace("/*STYLES*/", () => read("src/styles.css")).replace("/*SCRIPT*/", () => script);

const at = process.argv.indexOf("--artifact");
if (at > 0) { writeFileSync(process.argv[at + 1], page(FONTS_WEB)); process.exit(); }

const about = "Essensplan und Einkaufsliste für dein Wochenbudget.";
const [title, body] = [/<title>.*<\/title>/.exec(page(""))[0], page(FONTS_LOCAL).replace(/<title>.*<\/title>\n/, "")];
write("index.html", `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${title}
<meta name="description" content="${about}">
<meta name="theme-color" content="#12382A">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icons/icon-180.png">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
</head>
<body>
${body}</body>
</html>
`);
write("manifest.webmanifest", JSON.stringify({
  name: "Wochentopf", short_name: "Wochentopf", lang: "de", description: about, id: "./", start_url: "./", scope: "./", display: "standalone",
  background_color: "#12382A", theme_color: "#12382A",
  icons: [192, 512].map(s => ({ src: `icons/icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png", purpose: "any maskable" })),
}, null, 1));
// what the weekly price job needs to know about our packs
write("prices/catalog.json", JSON.stringify(Object.fromEntries(Object.entries(PRODUCTS).map(([id, p]) => [id, { name: p.name, size: p.size, base: p.price }])), null, 0).replace(/\},/g, "},\n"));

const files = ["./", "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "fonts/bricolage.woff2", "fonts/figtree.woff2", "fonts/plexmono-400.woff2", "fonts/plexmono-600.woff2"];
const version = createHash("sha256").update(read("index.html")).update(read("src/sw.js")).digest("hex").slice(0, 10);
write("sw.js", read("src/sw.js").replace("__VERSION__", version).replace("__FILES__", JSON.stringify(files)));
console.log("gebaut, Version", version);
