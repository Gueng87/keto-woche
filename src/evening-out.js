// Abend auswärts im fertigen Plan umschalten (reine Funktion, der Plan wird kopiert).
import { applyFactors, carbTarget, pauseSource, userDayTotals } from "./plan-factors.js";
import { copyPlan, maxMinutes, outMeal, pickMain, placeholderPause, prepare } from "./planner.js";
import { renewBasket } from "./pause-ops.js";
import { DEFAULT_STORE } from "./rules.js";

const SLOT_ORDER = ["fruehstueck", "mittag", "pause", "abend", "dessert", "snack"];
// Die Pause vom Abend steht direkt nach dem Abendessen (wie beim Planen).
const orderOf = (m) => (pauseSource(m) === "abend" ? SLOT_ORDER.indexOf("abend") + 0.5 : SLOT_ORDER.indexOf(m.slot));
const sorted = (meals) => [...meals].sort((a, b) => orderOf(a) - orderOf(b));

// out = true: Der Abend des Tages date wird auswärts; Dessert und Pause vom Abend fallen weg (Pause: gekaufter Korb).
// out = false: Der Abend bekommt wieder ein Rezept (Regeln wie beim Planen, ohne Dessert).
// ctx.takeaway: «Portion für die Pause mitkochen» des Tages (nur für Nachtdienst wichtig).
// Ohne Änderung (schon so, kein Tag, kein passendes Rezept) bleibt der Plan, wie er ist.
export function setEveningOut(plan, date, out, ctx) {
  const result = copyPlan(plan);
  const idx = result.days.findIndex((d) => d.date === date);
  if (idx < 0) return result;
  const day = result.days[idx];
  const dinner = day.meals.find((m) => m.slot === "abend");
  if (!dinner || dinner.empty || !!dinner.out === !!out) return result;
  const env = prepare(ctx, result.days[0].date);

  if (out) {
    const hadPause = day.meals.some((m) => pauseSource(m) === "abend");
    let meals = day.meals.filter((m) => m.slot !== "dessert").map((m) => {
      if (m === dinner) return outMeal(dinner.persons, day.type);
      return hadPause && pauseSource(m) === "abend" ? placeholderPause() : m;
    });
    meals = sorted(applyFactors(meals, env.nutr));
    result.days[idx] = { ...day, meals };
    if (!hadPause) return result;
    // Ohne Abendessen gibt es keine Portion für die Pause: ein gekaufter Korb, wie am Nachtdienst ohne Mitnehmen.
    const bought = renewBasket(result, date, DEFAULT_STORE, ctx);
    if (!bought) return result;
    const fixed = bought.plan.days[idx];
    bought.plan.days[idx] = { ...fixed, meals: sorted(fixed.meals) };
    return bought.plan;
  }

  const following = day.type === "nacht" && ctx.takeaway === true; // Pause vom Abend: Takeaway-Rezept, Portion für zwei
  const boughtPause = day.meals.find((m) => m.slot === "pause" && (m.basket || m.placeholder));
  const others = day.meals.filter((m) => m !== dinner && !(following && m === boughtPause));
  const prev = idx > 0 ? userDayTotals(result.days[idx - 1].meals, env.nutr).carbs : 0;
  const week = new Set(result.days.flatMap((d, i) => (i === idx ? [] : d.meals.filter((m) => (m.slot === "mittag" || m.slot === "abend") && m.recipeId).map((m) => m.recipeId))));
  const lunch = day.meals.find((m) => m.slot === "mittag");
  if (lunch?.recipeId) week.add(lunch.recipeId);
  const base = { slot: "abend", maxMinutes: maxMinutes(day.type, "abend"), counts: dinner.counts, target: carbTarget(prev), exclude: week };
  let recipe = following ? pickMain(env, others, { ...base, takeawayOnly: true, times: 2 }) : null;
  const takeawayDinner = !!recipe;
  if (!recipe) recipe = pickMain(env, others, base);
  if (!recipe) return result;

  const meal = { slot: "abend", recipeId: recipe.id, factor: 1, persons: dinner.persons, counts: dinner.counts };
  let meals = day.meals.map((m) => (m === dinner ? meal : m));
  if (takeawayDinner) {
    meals = meals.filter((m) => m !== boughtPause);
    meals.push({ slot: "pause", recipeId: recipe.id, factor: 1, persons: 1, counts: true, fromDinner: true });
  }
  result.days[idx] = { ...day, meals: sorted(applyFactors(meals, env.nutr)) };
  return result;
}
