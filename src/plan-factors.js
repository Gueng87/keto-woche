// Portionsfaktoren und Tageswerte eines Plantags (nur die Portion des Nutzers).
import {
  DAY_KCAL, DAY_CARBS, CARB_CATCHUP_MAX, PAUSE_PLACEHOLDER, EAT_OUT, FACTOR_MIN, FACTOR_MAX, FACTOR_STEP, LUNCH_SHARE,
} from "./rules.js";

// Tagesziel für Kohlenhydrate nach einem Vortag mit prevCarbs Gramm.
export function carbTarget(prevCarbs) {
  return DAY_CARBS - Math.min(CARB_CATCHUP_MAX, Math.max(0, prevCarbs - DAY_CARBS));
}

export function roundFactor(x) {
  const clamped = Math.min(FACTOR_MAX, Math.max(FACTOR_MIN, x));
  return Number((Math.round(clamped / FACTOR_STEP) * FACTOR_STEP).toFixed(2));
}

const isActive = (m) => m.counts && !m.empty;
// Woher die Pause-Portion stammt: "mittag", "abend" oder null (Platzhalter und alles andere).
export function pauseSource(m) {
  if (m.slot !== "pause") return null;
  if (m.fromLunch) return "mittag";
  if (m.fromDinner) return "abend";
  return null;
}

const isVariable = (m) => !m.out && (m.slot === "mittag" || m.slot === "abend" || pauseSource(m) !== null);

// Nährwerte einer Mahlzeit in der Grundportion (Faktor 1). nutr: Map recipeId → { kcal, carbs, ... }
export function baseValues(m, nutr) {
  if (m.out) return EAT_OUT;
  if (m.placeholder) return PAUSE_PLACEHOLDER;
  if (m.basket) {
    // Korb-Pause: Summe der Produkte; unbekannte IDs zählen 0. Ohne fromLunch/fromDinner ist sie fest (Faktor 1).
    const sum = { kcal: 0, carbs: 0, protein: 0, fat: 0 };
    for (const id of m.basket.items) {
      const v = nutr.get(id);
      if (!v) continue;
      for (const k of Object.keys(sum)) sum[k] += v[k] ?? 0;
    }
    return sum;
  }
  return nutr.get(m.recipeId) ?? { kcal: 0, carbs: 0 };
}

// Gibt die Mahlzeiten mit neu berechneten Faktoren zurück (neue Objekte, Eingabe unverändert).
// Frühstück, Platzhalter, Abend auswärts, Dessert und Snack zählen mit Faktor 1; den Rest teilen sich Mittag und Abend
// (LUNCH_SHARE) bzw. bei Spätdienst Mittag und Pause je zur Hälfte. Bei Nachtdienst mit Pause vom Abend
// bekommt das Mittagessen ein Drittel; Abend und Pause haben denselben Faktor. Was nicht zählt, hat Faktor 1.
export function applyFactors(meals, nutr) {
  const active = meals.filter(isActive);
  let budget = DAY_KCAL;
  for (const m of active) if (!isVariable(m)) budget -= baseValues(m, nutr).kcal;

  const lunch = active.find((m) => m.slot === "mittag");
  const dinner = active.find((m) => m.slot === "abend" && !m.out);
  const pause = active.find((m) => pauseSource(m) === "mittag");
  const dinnerPause = dinner && active.find((m) => pauseSource(m) === "abend");
  const factors = new Map();
  const set = (m, share) => factors.set(m, roundFactor(share / baseValues(m, nutr).kcal));

  if (dinnerPause) {
    // Abend und Pause sind dasselbe Rezept: mit Mittag je ein Drittel, sonst je die Hälfte.
    set(dinner, lunch ? budget / 3 : budget / 2);
    factors.set(dinnerPause, factors.get(dinner));
    if (lunch) set(lunch, budget / 3);
  } else if (lunch && pause) {
    set(lunch, budget / 2);
    factors.set(pause, factors.get(lunch));
  } else if (lunch && dinner) {
    set(lunch, budget * LUNCH_SHARE);
    set(dinner, budget * (1 - LUNCH_SHARE));
  } else if (lunch || dinner) {
    set(lunch ?? dinner, budget);
  }
  return meals.map((m) => ({ ...m, factor: factors.get(m) ?? 1 }));
}

// Kalorien und Kohlenhydrate, die der Nutzer an diesem Tag isst (mit Faktoren).
export function userDayTotals(meals, nutr) {
  let kcal = 0;
  let carbs = 0;
  for (const m of meals.filter(isActive)) {
    const v = baseValues(m, nutr);
    kcal += v.kcal * m.factor;
    carbs += v.carbs * m.factor;
  }
  return { kcal, carbs };
}
