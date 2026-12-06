// Datenmodell: Validierung von ingredients.json und recipes.json.
import { CATEGORIES, EXCLUDED_TAGS, STARCH_TAG, STORES, PAUSE_ROLES } from "./rules.js";

const KINDS = ["fruehstueck", "hauptgericht", "dessert", "snack"];
const MEALS = ["mittag", "abend"];
const NUTRIENTS = ["kcal", "protein", "fat", "carbs"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const isText = (v) => typeof v === "string" && v !== "";
const labelOf = (x, what, i) => (isText(x?.id) ? x.id : `${what} Nr. ${i + 1}`);

function validateIngredient(p, index) {
  const label = labelOf(p, "Zutat", index);
  if (p === null || typeof p !== "object") return [`${label}: keine gültige Zutat`];

  const required = ["id", "name", "per100", "category", "tags", "pantry", "migrosQuery", "source", "checkedAt"];
  const missing = required.filter((f) => p[f] === undefined);
  if (missing.length) return missing.map((f) => `${label}: Pflichtfeld ${f} fehlt`);

  const errors = [];
  for (const f of ["id", "name", "migrosQuery", "source"]) {
    if (!isText(p[f])) errors.push(`${label}: ${f} muss ein Text sein`);
  }
  if (p.per100 === null || typeof p.per100 !== "object") {
    errors.push(`${label}: per100 muss ein Objekt sein`);
  } else {
    for (const n of NUTRIENTS) {
      if (p.per100[n] === undefined) errors.push(`${label}: per100.${n} fehlt`);
      else if (!isNumber(p.per100[n])) errors.push(`${label}: per100.${n} muss eine Zahl sein`);
      else if (p.per100[n] < 0) errors.push(`${label}: per100.${n} darf nicht negativ sein`);
    }
  }
  if (!CATEGORIES.includes(p.category)) errors.push(`${label}: unbekannte Kategorie «${p.category}»`);
  if (!Array.isArray(p.tags) || p.tags.some((t) => typeof t !== "string")) {
    errors.push(`${label}: tags muss eine Liste von Texten sein`);
  }
  if (typeof p.pantry !== "boolean") errors.push(`${label}: pantry muss true oder false sein`);
  if (p.pieceG !== undefined && !(isNumber(p.pieceG) && p.pieceG > 0)) {
    errors.push(`${label}: pieceG muss eine Zahl über 0 sein`);
  }
  if (typeof p.checkedAt !== "string" || !DATE_RE.test(p.checkedAt)) {
    errors.push(`${label}: checkedAt muss ein Datum wie 2026-12-05 sein`);
  }
  return errors;
}

export function validateIngredients(list) {
  if (!Array.isArray(list)) return ["Die Zutatenliste fehlt oder ist keine Liste"];
  const errors = [];
  const seen = new Set();
  list.forEach((p, i) => {
    errors.push(...validateIngredient(p, i));
    if (typeof p?.id === "string") {
      if (seen.has(p.id)) errors.push(`${p.id}: id ist doppelt vorhanden`);
      seen.add(p.id);
    }
  });
  return errors;
}

function validateRecipe(r, index, byId) {
  const label = labelOf(r, "Rezept", index);
  if (r === null || typeof r !== "object") return [`${label}: kein gültiges Rezept`];

  const missing = ["id", "name", "kind", "minutes", "ingredients", "steps"].filter((f) => r[f] === undefined);
  if (missing.length) return missing.map((f) => `${label}: Pflichtfeld ${f} fehlt`);

  const errors = [];
  if (!isText(r.id)) errors.push(`${label}: id muss ein Text sein`);
  if (!isText(r.name)) errors.push(`${label}: name muss ein Text sein`);
  if (!KINDS.includes(r.kind)) errors.push(`${label}: unbekannte Art «${r.kind}»`);
  if (!(isNumber(r.minutes) && r.minutes > 0)) errors.push(`${label}: minutes muss eine Zahl über 0 sein`);
  if (!Array.isArray(r.steps) || r.steps.length === 0 || r.steps.some((s) => !isText(s))) {
    errors.push(`${label}: steps darf nicht leer sein und muss Texte enthalten`);
  }
  if (r.tools !== undefined && (!Array.isArray(r.tools) || r.tools.length === 0 || r.tools.some((t) => !isText(t)))) {
    errors.push(`${label}: tools muss eine nicht-leere Liste von Texten sein`);
  }

  if (r.kind === "hauptgericht") {
    if (!Array.isArray(r.meals) || r.meals.length === 0) {
      errors.push(`${label}: meals darf nicht leer sein`);
    } else if (r.meals.some((m) => !MEALS.includes(m))) {
      errors.push(`${label}: meals enthält eine unbekannte Mahlzeit`);
    }
    if (r.takeaway !== undefined && typeof r.takeaway !== "boolean") {
      errors.push(`${label}: takeaway muss true oder false sein`);
    }
  }

  if (!Array.isArray(r.ingredients) || r.ingredients.length === 0) {
    errors.push(`${label}: ingredients darf nicht leer sein`);
    return errors;
  }
  const starch = new Set();
  for (const line of r.ingredients) {
    const id = line?.id;
    if (!isText(id)) {
      errors.push(`${label}: eine Zutat hat keine id`);
      continue;
    }
    if (!(isNumber(line.g) && line.g > 0)) errors.push(`${label}: Zutat ${id}: g muss eine Zahl über 0 sein`);
    const ingredient = byId.get(id);
    if (!ingredient) {
      errors.push(`${label}: unbekannte Zutat «${id}»`);
      continue;
    }
    const tags = Array.isArray(ingredient.tags) ? ingredient.tags : [];
    const bad = tags.filter((t) => EXCLUDED_TAGS.includes(t));
    if (bad.length) errors.push(`${label}: Zutat ${id} ist ausgeschlossen (${bad.join(", ")})`);
    if (tags.includes(STARCH_TAG)) starch.add(id);
  }
  if (starch.size > 1) {
    errors.push(`${label}: zwei verschiedene Stärke-Zutaten (${[...starch].join(", ")}), erlaubt ist nur eine`);
  }
  return errors;
}

export function validateRecipes(recipes, ingredients) {
  if (!Array.isArray(recipes)) return ["Die Rezeptliste fehlt oder ist keine Liste"];
  const byId = new Map((Array.isArray(ingredients) ? ingredients : []).map((i) => [i?.id, i]));
  const errors = [];
  const seen = new Set();
  recipes.forEach((r, i) => {
    errors.push(...validateRecipe(r, i, byId));
    if (typeof r?.id === "string") {
      if (seen.has(r.id)) errors.push(`${r.id}: id ist doppelt vorhanden`);
      seen.add(r.id);
    }
  });
  return errors;
}

const GROUP_RE = /^[a-z]+(-[a-z]+)*$/; // Sorte eines Produkts (optional): gleiche Sorte nie im selben Korb
const PREPS = ["kalt", "mikrowelle"];
const PHOTO_URL_PREFIXES = ["https://www.coop.ch/img/", "https://image.migros.ch/"];

function validatePauseProduct(p, index) {
  const label = labelOf(p, "Produkt", index);
  if (p === null || typeof p !== "object") return [`${label}: kein gültiges Produkt`];

  const required = ["id", "store", "name", "pack", "kcal", "proteinG", "fatG", "carbsG", "role", "prep",
    "microwaveMin", "tags", "source", "checkedAt"];
  const missing = required.filter((f) => p[f] === undefined);
  if (missing.length) return missing.map((f) => `${label}: Pflichtfeld ${f} fehlt`);

  const errors = [];
  for (const f of ["id", "name", "pack"]) {
    if (!isText(p[f])) errors.push(`${label}: ${f} muss ein Text sein`);
  }
  if (!STORES.includes(p.store)) errors.push(`${label}: unbekannter Laden «${p.store}»`);
  if (!PAUSE_ROLES.includes(p.role)) errors.push(`${label}: unbekannte Rolle «${p.role}»`);
  for (const f of ["kcal", "proteinG", "fatG", "carbsG"]) {
    if (!isNumber(p[f])) errors.push(`${label}: ${f} muss eine Zahl sein`);
    else if (p[f] < 0) errors.push(`${label}: ${f} darf nicht negativ sein`);
  }
  if (!PREPS.includes(p.prep)) {
    errors.push(`${label}: unbekannte Zubereitung «${p.prep}»`);
  } else if (!isNumber(p.microwaveMin)) {
    errors.push(`${label}: microwaveMin muss eine Zahl sein`);
  } else if (p.prep === "mikrowelle" && p.microwaveMin <= 0) {
    errors.push(`${label}: microwaveMin muss bei mikrowelle über 0 sein`);
  } else if (p.prep === "kalt" && p.microwaveMin !== 0) {
    errors.push(`${label}: microwaveMin muss bei kalt 0 sein`);
  }
  if (!Array.isArray(p.tags) || p.tags.some((t) => typeof t !== "string")) {
    errors.push(`${label}: tags muss eine Liste von Texten sein`);
  } else {
    const bad = p.tags.filter((t) => EXCLUDED_TAGS.includes(t));
    if (bad.length) errors.push(`${label}: ausgeschlossen (${bad.join(", ")})`);
  }
  if (typeof p.source !== "string" || !(p.source.startsWith("OFF:") || p.source.startsWith("https://"))) {
    errors.push(`${label}: source muss mit OFF: oder https:// beginnen`);
  }
  if (typeof p.checkedAt !== "string" || !DATE_RE.test(p.checkedAt)) {
    errors.push(`${label}: checkedAt muss ein Datum wie 2026-12-05 sein`);
  }
  if (p.group !== undefined && !(typeof p.group === "string" && GROUP_RE.test(p.group))) {
    errors.push(`${label}: group muss aus a–z und Bindestrichen bestehen`);
  }
  if (p.imageUrl !== undefined && !(typeof p.imageUrl === "string" && PHOTO_URL_PREFIXES.some((x) => p.imageUrl.startsWith(x)))) {
    errors.push(`${label}: imageUrl muss mit ${PHOTO_URL_PREFIXES.join(" oder ")} beginnen`);
  }
  // image (frueher: eigene Fotodatei) wird nicht mehr gebraucht; nur null bleibt erlaubt
  if (p.image !== undefined && p.image !== null) errors.push(`${label}: image muss fehlen oder null sein`);
  return errors;
}

export function validatePauseProducts(list) {
  if (!Array.isArray(list)) return ["Die Produktliste fehlt oder ist keine Liste"];
  const errors = [];
  const seen = new Set();
  list.forEach((p, i) => {
    errors.push(...validatePauseProduct(p, i));
    if (typeof p?.id === "string") {
      if (seen.has(p.id)) errors.push(`${p.id}: id ist doppelt vorhanden`);
      seen.add(p.id);
    }
  });
  return errors;
}
