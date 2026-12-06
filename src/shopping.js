// Einkaufsliste: summiert alle Zutaten des Plans und rundet erst am Schluss.
import { CATEGORIES } from "./rules.js";
import { pauseSource } from "./plan-factors.js";

// Format am 2026-12-05 im Browser geprüft: Migros Online zeigt die Suchergebnisse unter /de/search?query=...
export function migrosUrl(query) {
  return "https://www.migros.ch/de/search?query=" + encodeURIComponent(query);
}

function roundAmount(grams, pieceG) {
  const g = Math.round(grams * 100) / 100; // Gleitkomma-Rauschen wegschneiden
  if (pieceG) return { amount: Math.max(1, Math.ceil(g / pieceG)), unit: "Stk" };
  return { amount: Math.max(10, Math.ceil(g / 10) * 10), unit: "g" };
}

export function shoppingList(plan, recipes, ingredients) {
  const recById = new Map(recipes.map((r) => [r.id, r]));
  const ingById = new Map(ingredients.map((i) => [i.id, i]));
  const totals = new Map();

  const add = (recipe, mult) => {
    for (const line of recipe.ingredients) {
      if (!ingById.has(line.id)) continue;
      totals.set(line.id, (totals.get(line.id) ?? 0) + line.g * mult);
    }
  };

  for (const day of plan.days) {
    // Die Pause aus Mittag- oder Abendessen wird nicht selbst gezählt: Die Quelle wird für eine Person mehr gekocht.
    // Gibt es keine brauchbare Quelle, zählt die Pause als normale Mahlzeit.
    const usable = (m) => !m.empty && !m.placeholder && recById.has(m.recipeId);
    const plusOne = new Set(
      ["mittag", "abend"].filter((slot) => day.meals.some((m) => m.slot === slot && usable(m)) && day.meals.some((m) => pauseSource(m) === slot && usable(m)))
    );
    for (const meal of day.meals) {
      if (!usable(meal) || plusOne.has(pauseSource(meal))) continue;
      const extra = plusOne.has(meal.slot) ? 1 : 0;
      add(recById.get(meal.recipeId), meal.factor * (meal.persons + extra));
    }
  }

  const items = [...totals].map(([id, grams]) => {
    const ing = ingById.get(id);
    return {
      id,
      name: ing.name,
      ...roundAmount(grams, ing.pieceG),
      category: ing.pantry ? "vorrat" : ing.category,
      pantry: !!ing.pantry,
      url: migrosUrl(ing.migrosQuery),
    };
  });
  const rank = (c) => CATEGORIES.indexOf(c);
  return items.sort((a, b) => rank(a.category) - rank(b.category) || a.name.localeCompare(b.name, "de-CH"));
}
