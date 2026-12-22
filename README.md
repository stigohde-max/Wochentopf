# Wochentopf

Essensplan und Einkaufsliste für dein Wochenbudget, passend zum Supermarkt. Läuft im Browser, lässt sich auf den Home-Bildschirm legen und funktioniert offline.

- App: https://stigohde-max.github.io/Wochentopf/
- Infoseite für Tester: https://stigohde-max.github.io/Wochentopf/info/

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `src/data/` | Produkte, Rezepte, Märkte, Unverträglichkeiten |
| `src/engine.js` | Planer: Wochenaufteilung, Kosten, Suche nach der besten Woche. Ohne Oberfläche, daher testbar |
| `src/state.js` | Gespeicherte Daten und Übernahme alter Stände |
| `src/ui.js`, `src/app.js` | Ansichten und Bedienung |
| `src/styles.css`, `src/sw.js` | Gestaltung und Offline-Speicher |
| `build.mjs` | Baut daraus `index.html`, `sw.js` und das Manifest. Diese Dateien nicht von Hand ändern |
| `scripts/update-prices.mjs` | Holt montags Preise von aldi-sued.de nach `prices/prices.json` |

## Arbeiten

```
npm test                    # Daten, Planer, Preisabruf
npm run build               # App bauen
node tests/browser.cjs      # Durchlauf im Browser, braucht Playwright
```

Neues Produkt: in `src/data/products.js` eintragen und in `src/data/base.js` bei allen passenden Unverträglichkeiten ergänzen. Die Tests melden, wenn dort etwas fehlt.
