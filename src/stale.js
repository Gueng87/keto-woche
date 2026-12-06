// Plätze, deren Rezept es nach einem Update nicht mehr gibt (stale), neu besetzen.
import { swapMeal } from "./planner.js";
import { renewBasket } from "./pause-ops.js";
import { DEFAULT_STORE } from "./rules.js";
import { applyFactors, pauseSource } from "./plan-factors.js";
import { nutritionIndex } from "./nutrition.js";

const MARK = "\u0000stale"; // swapMeal tauscht nur Plätze mit Rezept; die Marke steht kurz dafür ein

export function repairStale(plan, ctx) {
  let result = plan;
  const dates = plan.days.filter((d) => d.meals.some((m) => m.stale)).map((d) => d.date);
  for (const date of dates) {
    // Korb-Pause mit unbekanntem Produkt: neuer Korb im gleichen Laden (oder Platzhalter).
    const stalePause = result.days.find((d) => d.date === date).meals.find((m) => m.stale && m.basket);
    if (stalePause) {
      result = renewBasket(result, date, stalePause.basket.store ?? DEFAULT_STORE, ctx).plan;
    }
    if (!result.days.find((d) => d.date === date).meals.some((m) => m.stale)) continue;
    const mark = (p, fn) => ({ ...p, days: p.days.map((d) => (d.date === date ? { ...d, meals: d.meals.map(fn) } : d)) });
    result = mark(result, (m) => (m.stale ? { ...m, recipeId: MARK } : m));
    const slots = result.days.find((d) => d.date === date).meals.filter((m) => m.recipeId === MARK).map((m) => m.slot);
    for (const slot of slots) {
      const now = result.days.find((d) => d.date === date).meals.find((m) => m.slot === slot);
      if (now.recipeId === MARK) result = swapMeal(result, date, slot, ctx);
    }
    result = mark(result, (m) => {
      if (m.recipeId === MARK) return { slot: m.slot, recipeId: null, factor: 1, persons: m.persons, counts: false, empty: true };
      const { stale, ...rest } = m;
      return rest;
    });
    const nutr = nutritionIndex(ctx.recipes, ctx.ingredients, ctx.products ?? []);
    result = { ...result, days: result.days.map((d) => (d.date === date ? { ...d, meals: applyFactors(d.meals, nutr) } : d)) };
  }
  return result;
}

const mealOf = (plan, date, slot) => plan.days.find((d) => d.date === date)?.meals.find((m) => m.slot === slot);
export const slotRecipeId = (plan, date, slot) => mealOf(plan, date, slot)?.recipeId ?? null;

// «mag ich nicht»: tauscht den Platz; gibt es nichts Neues, wird der Platz leer (samt Pause vom Mittag oder Abend).
// ctx.dislikes muss die ID schon enthalten.
export function dislikeSlot(plan, date, slot, ctx) {
  const before = slotRecipeId(plan, date, slot);
  const swapped = swapMeal(plan, date, slot, ctx);
  if (before == null || slotRecipeId(swapped, date, slot) !== before) return swapped;
  const nutr = nutritionIndex(ctx.recipes, ctx.ingredients, ctx.products ?? []);
  const empty = (m) => ({ slot: m.slot, recipeId: null, factor: 1, persons: m.persons, counts: false, empty: true });
  return {
    ...swapped,
    days: swapped.days.map((d) => {
      if (d.date !== date) return d;
      const follows = d.meals.some((m) => pauseSource(m) === slot);
      const meals = d.meals.map((m) => (m.slot === slot || (follows && pauseSource(m) === slot) ? empty(m) : m));
      return { ...d, meals: applyFactors(meals, nutr) };
    }),
  };
}
