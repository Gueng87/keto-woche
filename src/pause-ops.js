// Änderungen an der gekauften Pause eines Tages: anderer Korb, anderer Laden, Produkt ablehnen.
// Alle Funktionen geben einen neuen Plan zurück; Rezepte bleiben, die Faktoren des Tages werden neu berechnet.
import { DEFAULT_STORE } from "./rules.js";
import { applyFactors, carbTarget, userDayTotals } from "./plan-factors.js";
import { boughtPause, countEiweiss, pauseKcalCap, prepare } from "./planner.js";

const isBought = (m) => m.slot === "pause" && (!!m.basket || !!m.placeholder);
const keyOf = (items) => [...items].sort().join("|");

// Ersetzt die gekaufte Pause von Tag date durch einen neuen Korb im Laden store (null, wenn es keine solche Pause gibt).
// avoid: Korb, der möglichst nicht noch einmal kommen soll. Gibt { plan, pause } zurück.
export function renewBasket(plan, date, store, ctx, avoid) {
  const idx = plan.days.findIndex((d) => d.date === date);
  if (idx < 0) return null;
  const day = plan.days[idx];
  const at = day.meals.findIndex(isBought);
  if (at < 0) return null;

  const env = prepare(ctx, plan.days[0].date);
  const eiweissCount = new Map();
  plan.days.forEach((d, i) => {
    if (i !== idx) for (const m of d.meals) countEiweiss(m, env, eiweissCount);
  });
  const prev = idx > 0 ? userDayTotals(plan.days[idx - 1].meals, env.nutr).carbs : 0;
  const others = day.meals.filter((_, i) => i !== at);
  const pause = boughtPause(env, others, { store, target: carbTarget(prev), eiweissCount, avoid, maxKcal: pauseKcalCap(day.type) });

  const meals = day.meals.map((m, i) => (i === at ? pause : { ...m }));
  const days = plan.days.map((d, i) => (i === idx ? { ...day, meals: applyFactors(meals, env.nutr) } : { ...d, meals: d.meals.map((m) => ({ ...m })) }));
  return { plan: { ...plan, days }, pause };
}

const copy = (plan) => ({ ...plan, days: plan.days.map((d) => ({ ...d, meals: d.meals.map((m) => ({ ...m })) })) });
const basketOf = (plan, date) => plan.days.find((d) => d.date === date)?.meals.find(isBought)?.basket ?? null;

// Neuer Korb im gleichen Laden. Gibt es keinen anderen, bleibt der Plan, wie er ist.
export function swapBasket(plan, date, ctx) {
  const current = basketOf(plan, date);
  if (!current) return copy(plan);
  const r = renewBasket(plan, date, current.store, ctx, current.items);
  if (!r || !r.pause.basket || keyOf(r.pause.basket.items) === keyOf(current.items)) return copy(plan);
  return r.plan;
}

// Anderer Laden: neuer Korb dort; ohne möglichen Korb der Platzhalter.
// Ist der Laden schon der des Korbs, bleibt alles, wie es ist. Bei einem Platzhalter versucht es den gewählten Laden erneut.
export function setBasketStore(plan, date, store, ctx) {
  const chosen = store ?? DEFAULT_STORE;
  if (basketOf(plan, date)?.store === chosen) return copy(plan);
  const r = renewBasket(plan, date, chosen, ctx);
  return r ? r.plan : copy(plan);
}

// «mag ich nicht» für ein Produkt: es kommt nie mehr vor (ctx.productDislikes enthält die ID schon).
// Jeder Korb mit dem Produkt wird im gleichen Laden erneuert, am Tag date und an allen Tagen ab fromIso
// (ohne fromIso nur am Tag date); frühere Tage bleiben als Verlauf. Einer nach dem anderen, damit der Wochenzähler stimmt.
export function dislikeProduct(plan, date, productId, ctx, fromIso = date) {
  let result = copy(plan);
  for (const d of plan.days) {
    if (d.date !== date && d.date < fromIso) continue;
    const current = basketOf(result, d.date);
    if (!current || !current.items.includes(productId)) continue;
    const r = renewBasket(result, d.date, current.store, ctx);
    if (r) result = r.plan;
  }
  return result;
}
