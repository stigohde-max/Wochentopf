// Shops, categories, choices and what counts as an intolerance.
export const STORES = [
  { id: "aldi-sued", name: "Aldi Süd", factor: 1 },
  { id: "aldi-nord", name: "Aldi Nord", factor: 1 },
  { id: "lidl", name: "Lidl", factor: 1 },
  { id: "penny", name: "Penny", factor: 1.02 },
  { id: "netto", name: "Netto", factor: 1.02 },
  { id: "kaufland", name: "Kaufland", factor: 1.03 },
  { id: "rewe", name: "Rewe", factor: 1.08 },
  { id: "edeka", name: "Edeka", factor: 1.1 },
];
// in the order you usually walk through the shop
export const CATEGORIES = { gemuese: "Obst & Gemüse", brot: "Brot & Backwaren", fleisch: "Fleisch", kuehl: "Kühlregal", trocken: "Trockensortiment", konserve: "Konserven & Gläser", tk: "Tiefkühl" };
export const DURABLE = new Set(["trocken", "konserve", "tk"]);

export const DAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const DAYS_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
export const SLOTS = [{ id: "bf", name: "Frühstück" }, { id: "lunch", name: "Mittag" }, { id: "dinner", name: "Abend" }, { id: "snack", name: "Snack" }];
export const SLOT_NAME = Object.fromEntries(SLOTS.map(s => [s.id, s.name]));
export const SLOT_TYPE = { bf: "bf", lunch: "main", dinner: "main", snack: "sn" };
// share of a day's energy; breakfast + lunch + dinner make a full day
export const SLOT_WEIGHT = { bf: 0.25, lunch: 0.35, dinner: 0.35, snack: 0.1 };
export const FULL_DAY = 0.95;

export const GOALS = [
  { id: "protein", name: "Proteinreich" },
  { id: "balanced", name: "Ausgewogen" },
  { id: "cheap", name: "Möglichst günstig" },
];
export const DIETS = [
  { id: "all", name: "Alles", level: 3, short: "isst alles" },
  { id: "fish", name: "Fisch, kein Fleisch", level: 2, short: "Fisch, kein Fleisch" },
  { id: "veg", name: "Vegetarisch", level: 1, short: "vegetarisch" },
  { id: "vegan", name: "Vegan", level: 0, short: "vegan" },
];
export const DIET_LEVEL = Object.fromEntries(DIETS.map(d => [d.id, d.level]));
export const PRODUCT_LEVEL = { vegan: 0, veg: 1, fish: 2, meat: 3 };
export const ENERGY = [
  { id: 1800, name: "Wenig", hint: "1.800 kcal" },
  { id: 2200, name: "Normal", hint: "2.200 kcal" },
  { id: 2700, name: "Viel", hint: "2.700 kcal" },
];

// Intolerances and dislikes -> every product that contains (or usually contains) it.
// tests/data.test.mjs guards these lists: when you add a product, add it here too.
export const EXCLUDES = [
  { id: "laktose", name: "Milchprodukte", products: ["quark", "skyr", "huettenkaese", "joghurt", "pudding", "milch", "gouda", "reibekaese", "mozzarella", "feta", "frischkaese", "pesto", "butter", "kochsahne", "halloumi", "pizzaTK", "tortellini", "nutella", "croissant", "sauerrahm", "proteinriegel", "burgerBrot"] },
  { id: "gluten", name: "Gluten", products: ["hafer", "muesli", "bulgur", "couscous", "nudeln", "spaghetti", "mie", "gnocchi", "brot", "toast", "knaecke", "wraps", "broetchen", "croissant", "fladenbrot", "burgerBrot", "mehl", "lasagneplatten", "spaetzle", "tortellini", "pizzaTK", "pizzateig", "fischstaebchen", "falafel", "bratwurst", "burgerPatties", "gyros", "proteinriegel"] },
  { id: "nuesse", name: "Nüsse", products: ["erdnuss", "nuesse", "pesto", "mandeln", "nutella", "erdnuesse", "muesli", "proteinriegel"] },
  { id: "eier", name: "Eier", products: ["eier", "spaetzle", "tortellini", "mie", "burgerBrot", "croissant"] },
  { id: "fisch", name: "Fisch & Meeresfrüchte", products: ["thunfisch", "lachs", "seelachs", "fischstaebchen", "garnelen", "lachsRaeucher"] },
  { id: "soja", name: "Soja", products: ["tofu", "soja", "sojadrink", "sojajoghurt", "edamame", "proteinriegel", "nutella"] },
  { id: "schwein", name: "Schwein", products: ["hack", "schinken", "salami", "speck", "schnitzel", "bratwurst", "gyros"] },
  { id: "rind", name: "Rind", products: ["rinderhack", "hack", "rindersteak", "burgerPatties"] },
  { id: "haehnchen", name: "Hähnchen", products: ["haehnchen", "haehnchenAufschnitt", "haehnchenschenkel"] },
  { id: "pute", name: "Pute", products: ["pute"] },
  { id: "huelsen", name: "Hülsenfrüchte", products: ["linsen", "kichererbsen", "kidney", "bohnenTomate", "hummus", "falafel", "edamame", "erbsen", "tofu", "soja", "sojadrink", "sojajoghurt", "erdnuss", "erdnuesse"] },
  { id: "pilze", name: "Pilze", products: ["champignons"] },
  { id: "kokos", name: "Kokos", products: ["kokosmilch"] },
];

// Things the recipes take from the cupboard: named on the shopping list, not priced.
// `contains` makes them count for the intolerances above.
export const STAPLES = [
  { name: "Sojasoße", find: /Sojasoße/, contains: ["soja", "gluten"] },
  { name: "Paniermehl", find: /Paniermehl/, contains: ["gluten"] },
  { name: "Brühe", find: /Brühe/ },
  { name: "Currypulver", find: /Curry(pulver| abschmecken)/ },
  { name: "Paprikapulver", find: /Paprikapulver/ },
  { name: "Kreuzkümmel", find: /Kreuzkümmel/ },
  { name: "Oregano", find: /Oregano/ },
  { name: "Garam Masala", find: /Garam Masala/ },
  { name: "Kurkuma", find: /Kurkuma/ },
  { name: "Zimt", find: /Zimt/ },
  { name: "Chili", find: /Chili/ },
  { name: "Knoblauch", find: /Knoblauch/ },
  { name: "Ingwer", find: /Ingwer/ },
  { name: "Senf", find: /Senf/ },
  { name: "Essig", find: /Essig/ },
  { name: "Zitrone", find: /Zitrone/ },
  { name: "Kräuter", find: /Kräuter/ },
  { name: "Speisestärke", find: /Speisestärke/ },
];
