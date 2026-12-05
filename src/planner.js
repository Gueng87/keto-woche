// Wochenplaner: wählt nach festen Regeln Rezepte für jeden Tag und berechnet die Portionen.
import { BREAKFAST_ID, DEFAULT_PERSONS, MAX_MINUTES_WORKDAY, STARCH_TAG } from "./rules.js";
import { nutritionIndex } from "./nutrition.js";
import { addDays, isWeekend } from "./dates.js";
import { applyFactors, baseValues, carbTarget, userDayTotals } from "./plan-factors.js";

export { carbTarget };

const HISTORY_DAYS = 14;
const HISTORY_WEIGHT = 0.3;
const MAINS = ["mittag", "abend"];

// ---- Eingabe ----

export function defaultDays(startIso) {
  return Array.from({ length: 7 }, (_, i) => ({
    date: addDays(startIso, i),
    type: "frei",
    persons: { ...DEFAULT_PERSONS },
    takeaway: true,
  }));
}

// Bei Spätdienst isst der Nutzer nicht zu Abend: eine Person weniger, beim Wechsel zurück eine mehr.
export function setDayType(day, type) {
  let abend = day.persons.abend;
  if (type === "spaet" && day.type !== "spaet") abend = Math.max(0, abend - 1);
  if (type !== "spaet" && day.type === "spaet") abend += 1;
  return { ...day, type, persons: { ...day.persons, abend } };
}

// ---- Hilfen ----

function prepare(ctx, firstDate) {
  const starchIngredients = new Set(ctx.ingredients.filter((i) => (i.tags ?? []).includes(STARCH_TAG)).map((i) => i.id));
  const nutr = nutritionIndex(ctx.recipes, ctx.ingredients);
  const starch = new Set();
  for (const r of ctx.recipes) {
    if (r.ingredients.some((l) => starchIngredients.has(l.id))) starch.add(r.id);
  }
  const from = addDays(firstDate, -HISTORY_DAYS);
  const recent = new Set((ctx.history ?? []).filter((h) => h.date >= from && h.date < firstDate).map((h) => h.recipeId));
  return { recipes: ctx.recipes, rng: ctx.rng, dislikes: new Set(ctx.dislikes ?? []), nutr, starch, recent };
}

const emptyMeal = (slot, persons) => ({ slot, recipeId: null, factor: 1, persons, counts: false, empty: true });
const placeholderPause = () => ({ slot: "pause", recipeId: null, factor: 1, persons: 1, counts: true, placeholder: true });
const recipeMeal = (slot, recipeId, persons, counts) => ({ slot, recipeId, factor: 1, persons, counts });
const isActive = (m) => m.counts && !m.empty;

function breakfast(env) {
  return env.nutr.has(BREAKFAST_ID) ? recipeMeal("fruehstueck", BREAKFAST_ID, 1, true) : emptyMeal("fruehstueck", 1);
}

// Kohlenhydrate (Grundportion) und Stärke der Mahlzeiten, die für den Nutzer zählen.
function dayLoad(meals, env) {
  const active = meals.filter(isActive);
  return {
    carbs: active.reduce((s, m) => s + baseValues(m, env.nutr).carbs, 0),
    starch: active.some((m) => m.recipeId && env.starch.has(m.recipeId)),
  };
}

// Erlaubte Rezepte für einen Platz. opts: { kind, slot?, work, takeawayOnly?, noStarch?, exclude: Set }
function candidates(env, opts) {
  return env.recipes.filter(
    (r) =>
      r.kind === opts.kind &&
      (!opts.slot || (Array.isArray(r.meals) && r.meals.includes(opts.slot))) &&
      !env.dislikes.has(r.id) &&
      !opts.exclude.has(r.id) &&
      (!opts.work || r.minutes <= MAX_MINUTES_WORKDAY) &&
      (!opts.takeawayOnly || r.takeaway === true) &&
      !(opts.noStarch && env.starch.has(r.id))
  );
}

function weightedPick(list, env) {
  const weights = list.map((r) => (env.recent.has(r.id) ? HISTORY_WEIGHT : 1));
  let x = env.rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) {
    x -= weights[i];
    if (x < 0) return list[i];
  }
  return list[list.length - 1];
}

// Wählt aus den Kandidaten. carb = { base, times, target } für Mahlzeiten, die zählen, sonst null.
// Bevorzugt werden Kandidaten, mit denen das Tagesziel hält; sonst der mit den wenigsten Kohlenhydraten.
function choose(list, env, carb) {
  if (list.length === 0) return null;
  if (!carb) return weightedPick(list, env);
  const estimate = (r) => carb.base + env.nutr.get(r.id).carbs * carb.times;
  const fitting = list.filter((r) => estimate(r) <= carb.target);
  if (fitting.length) return weightedPick(fitting, env);
  return list.reduce((best, r) => (estimate(r) < estimate(best) ? r : best));
}

// Wählt ein Hauptgericht für mittag oder abend.
function pickMain(env, meals, { slot, work, takeawayOnly = false, times = 1, counts, target, exclude }) {
  const load = dayLoad(meals, env);
  const list = candidates(env, {
    kind: "hauptgericht", slot, work, takeawayOnly, exclude,
    noStarch: counts && (load.starch || times > 1),
  });
  return choose(list, env, counts ? { base: load.carbs, times, target } : null);
}

// Dessert oder Snack: bevorzugt eines, das diese Woche noch nicht vorkommt.
function pickExtra(env, meals, { kind, work, target, exclude, usedInWeek }) {
  const list = candidates(env, { kind, work, exclude });
  const fresh = list.filter((r) => !usedInWeek.has(r.id));
  return choose(fresh.length ? fresh : list, env, { base: dayLoad(meals, env).carbs, times: 1, target });
}

// Frei am Wochenende mit Abendessen zu Hause: immer Dessert. Sonst 2–3 Tage unter denen,
// an denen der Nutzer zu Hause zu Abend isst.
function dessertDays(days, rng) {
  const chosen = new Set();
  const pool = [];
  days.forEach((d, i) => {
    if (d.type === "spaet" || !(d.persons.abend > 0)) return;
    if (d.type === "frei" && isWeekend(d.date)) chosen.add(i);
    else pool.push(i);
  });
  const count = Math.min(rng() < 0.5 ? 2 : 3, pool.length);
  for (let k = 0; k < count; k++) {
    const j = k + Math.floor(rng() * (pool.length - k));
    [pool[k], pool[j]] = [pool[j], pool[k]];
    chosen.add(pool[k]);
  }
  return chosen;
}

const SLOT_ORDER = ["fruehstueck", "mittag", "pause", "abend", "dessert", "snack"];
const bySlot = (a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot);

// ---- Planung ----

function planDay(input, env, week, prevCarbs, withDessert) {
  const { type, date, persons } = input;
  const work = type !== "frei";
  const weekendFree = type === "frei" && isWeekend(date);
  const fromLunch = type === "spaet" && input.takeaway;
  const target = carbTarget(prevCarbs);
  const meals = [breakfast(env)];
  if (type === "frueh" || (type === "spaet" && !fromLunch)) meals.push(placeholderPause());

  const addMain = (slot, counts, opts = {}) => {
    const n = slot === "mittag" ? persons.mittag : persons.abend;
    const r = n > 0 ? pickMain(env, meals, { slot, work, counts, target, exclude: week.mains, ...opts }) : null;
    if (!r) {
      meals.push(emptyMeal(slot, n));
      return null;
    }
    week.mains.add(r.id);
    meals.push(recipeMeal(slot, r.id, n, counts));
    return r;
  };

  if (type === "spaet") {
    const lunch = addMain("mittag", true, { takeawayOnly: fromLunch, times: fromLunch ? 2 : 1 });
    if (fromLunch) meals.push(lunch ? { ...recipeMeal("pause", lunch.id, 1, true), fromLunch: true } : placeholderPause());
  } else if (type === "frei" && !weekendFree) {
    addMain("mittag", true);
  }
  const dinner = addMain("abend", type !== "spaet");

  const extra = (kind, n) => {
    const r = pickExtra(env, meals, { kind, work, target, exclude: new Set(), usedInWeek: week.extras });
    if (!r) return;
    week.extras.add(r.id);
    meals.push(recipeMeal(kind, r.id, n, true));
  };
  if (withDessert && dinner) extra("dessert", persons.abend);
  if (weekendFree) extra("snack", 1);

  return { date, type, meals: applyFactors(meals.sort(bySlot), env.nutr) };
}

export function planWeek(days, ctx) {
  const createdAt = (ctx.now ?? new Date()).toISOString();
  if (days.length === 0) return { createdAt, days: [] };
  const env = prepare(ctx, days[0].date);
  const withDessert = dessertDays(days, env.rng);
  const week = { mains: new Set(), extras: new Set() };
  const out = [];
  let prevCarbs = 0;
  days.forEach((input, i) => {
    const day = planDay(input, env, week, prevCarbs, withDessert.has(i));
    prevCarbs = userDayTotals(day.meals, env.nutr).carbs;
    out.push(day);
  });
  return { createdAt, days: out };
}

// ---- Tauschen ----

const copyPlan = (plan) => ({ ...plan, days: plan.days.map((d) => ({ ...d, meals: d.meals.map((m) => ({ ...m })) })) });

// Neues Rezept für einen Platz; bei Spätdienst-Mittag mit Mitnehmen folgt die Pause.
// Ohne passende Alternative (oder bei leerem Platz/Platzhalter) bleibt der Plan, wie er ist.
export function swapMeal(plan, date, slot, ctx) {
  const result = copyPlan(plan);
  const idx = result.days.findIndex((d) => d.date === date);
  if (idx < 0) return result;
  const day = result.days[idx];
  const pause = day.meals.find((m) => m.slot === "pause");
  const target = slot === "pause" && pause?.fromLunch ? "mittag" : slot;
  const current = day.meals.find((m) => m.slot === target);
  if (!current || current.empty || current.placeholder || !current.recipeId) return result;

  const env = prepare(ctx, result.days[0].date);
  const follows = target === "mittag" && pause?.fromLunch;
  const others = day.meals.filter((m) => m !== current && !(follows && m === pause));
  const work = day.type !== "frei";
  const prev = idx > 0 ? userDayTotals(result.days[idx - 1].meals, env.nutr).carbs : 0;
  const goal = carbTarget(prev);
  const inWeek = (kinds) =>
    new Set(result.days.flatMap((d) => d.meals.filter((m) => kinds.includes(m.slot) && m.recipeId).map((m) => m.recipeId)));

  let r;
  if (MAINS.includes(target)) {
    r = pickMain(env, others, {
      slot: target, work, counts: current.counts, target: goal, exclude: inWeek(MAINS),
      takeawayOnly: follows, times: follows ? 2 : 1,
    });
  } else if (target === "dessert" || target === "snack") {
    r = pickExtra(env, others, { kind: target, work, target: goal, exclude: new Set([current.recipeId]), usedInWeek: inWeek([target]) });
  }
  if (!r) return result;

  const meals = day.meals.map((m) => (m === current || (follows && m === pause) ? { ...m, recipeId: r.id } : m));
  result.days[idx] = { ...day, meals: applyFactors(meals, env.nutr) };
  return result;
}

// ---- Snacks ----

export function suggestSnacks(ctx, n = 3) {
  const dislikes = new Set(ctx.dislikes ?? []);
  const pool = ctx.recipes.filter((r) => r.kind === "snack" && !dislikes.has(r.id));
  const count = Math.min(n, pool.length);
  for (let k = 0; k < count; k++) {
    const j = k + Math.floor(ctx.rng() * (pool.length - k));
    [pool[k], pool[j]] = [pool[j], pool[k]];
  }
  return pool.slice(0, count);
}

