// Nährwerte einer Grundportion eines Rezepts.
import { userDayTotals } from "./plan-factors.js";

const round1 = (x) => Math.round(x * 10) / 10;

export function recipeNutrition(recipe, ingById) {
  const sum = { kcal: 0, protein: 0, fat: 0, carbs: 0 };
  for (const line of recipe.ingredients) {
    const ing = ingById.get(line.id);
    if (!ing) throw new Error(`Unbekannte Zutat «${line.id}»`);
    for (const k of Object.keys(sum)) sum[k] += (ing.per100[k] * line.g) / 100;
  }
  return { kcal: round1(sum.kcal), protein: round1(sum.protein), fat: round1(sum.fat), carbs: round1(sum.carbs) };
}

// Map recipeId → Nährwerte der Grundportion.
export function nutritionIndex(recipes, ingredients) {
  const ingById = new Map(ingredients.map((i) => [i.id, i]));
  return new Map(recipes.map((r) => [r.id, recipeNutrition(r, ingById)]));
}

// ---- Tages- und Wochenzahlen (nur die Portion des Nutzers) ----

function rawTotals(day, snacksTaken, nutr) {
  const { kcal, carbs } = userDayTotals(day.meals, nutr);
  let k = kcal;
  let c = carbs;
  for (const s of snacksTaken) {
    if (s.date !== day.date) continue;
    const v = nutr.get(s.recipeId);
    if (!v) continue;
    k += v.kcal;
    c += v.carbs;
  }
  return { kcal: k, carbs: c };
}

const whole = (t) => ({ kcal: Math.round(t.kcal), carbs: Math.round(t.carbs) });

export function dayTotals(day, snacksTaken, recipes, ingredients) {
  return whole(rawTotals(day, snacksTaken ?? [], nutritionIndex(recipes, ingredients)));
}

export function numbersFor(plan, snacksTaken, todayIso, recipes, ingredients) {
  if (!plan || !plan.days?.length) return { today: null, weekAvg: null };
  const nutr = nutritionIndex(recipes, ingredients);
  const snacks = snacksTaken ?? [];
  const totals = plan.days.map((d) => ({ date: d.date, ...rawTotals(d, snacks, nutr) }));
  const todayRaw = totals.find((t) => t.date === todayIso);
  const n = totals.length;
  const avg = { kcal: totals.reduce((s, t) => s + t.kcal, 0) / n, carbs: totals.reduce((s, t) => s + t.carbs, 0) / n };
  return { today: todayRaw ? whole(todayRaw) : null, weekAvg: whole(avg) };
}
