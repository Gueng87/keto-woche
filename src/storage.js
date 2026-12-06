// Speicher im Handy (localStorage). Nichts verlässt das Gerät.
import { DEFAULT_PERSONS, DAY_TYPES } from "./rules.js";

const KEY = "keto-woche:v1";
const MAX_ENTRIES = 200;
const SLOTS = ["fruehstueck", "mittag", "pause", "abend", "dessert", "snack"];

export function defaultState() {
  return { persons: { ...DEFAULT_PERSONS }, dislikes: [], productDislikes: [], days: null, plan: null, history: [], snacksTaken: [], checked: [] };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const isIso = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
// Verlaufseintrag: { date, recipeId } oder { date, productId }.
const validDated = (e) => isObj(e) && isIso(e.date) && (typeof e.recipeId === "string" || typeof e.productId === "string");
const lastDated = (v) =>
  Array.isArray(v)
    ? v.filter(validDated).map((e) => (typeof e.recipeId === "string" ? { date: e.date, recipeId: e.recipeId } : { date: e.date, productId: e.productId })).slice(-MAX_ENTRIES)
    : [];
const validBasket = (b) => isObj(b) && typeof b.store === "string" && Array.isArray(b.items) && b.items.every((x) => typeof x === "string");

function validPersons(p) {
  return isObj(p) && isCount(p.mittag) && isCount(p.abend);
}

function validDayInput(d) {
  return isObj(d) && isIso(d.date) && DAY_TYPES.includes(d.type) && validPersons(d.persons) && typeof d.takeaway === "boolean" && (d.out === undefined || typeof d.out === "boolean");
}

function validPlan(p) {
  return (
    isObj(p) &&
    Array.isArray(p.days) &&
    p.days.every((d) => isObj(d) && isIso(d.date) && DAY_TYPES.includes(d.type) && Array.isArray(d.meals) && d.meals.every((m) => isObj(m) && SLOTS.includes(m.slot) && (m.basket === undefined || validBasket(m.basket))))
  );
}

// Unbekannte Rezepte werden leer + stale; ein Korb mit unbekanntem Produkt (nur wenn productIds bekannt) bleibt, wird aber stale.
function markStale(plan, recipeIds, productIds) {
  const staleBasket = (m) => productIds && m.basket && m.basket.items.some((id) => !productIds.has(id));
  const days = plan.days.map((d) => ({
    ...d,
    meals: d.meals.map((m) => {
      if (m.recipeId != null && recipeIds && !recipeIds.has(m.recipeId)) return { ...m, recipeId: null, stale: true };
      return staleBasket(m) ? { ...m, stale: true } : m;
    }),
  }));
  return { ...plan, days };
}

function normalize(raw, recipeIds, productIds) {
  const st = defaultState();
  if (!isObj(raw)) return st;
  if (isObj(raw.persons)) {
    st.persons = {
      mittag: isCount(raw.persons.mittag) ? raw.persons.mittag : DEFAULT_PERSONS.mittag,
      abend: isCount(raw.persons.abend) ? raw.persons.abend : DEFAULT_PERSONS.abend,
    };
  }
  st.dislikes = strings(raw.dislikes);
  st.productDislikes = strings(raw.productDislikes);
  if (Array.isArray(raw.days) && raw.days.every(validDayInput)) st.days = raw.days;
  if (validPlan(raw.plan)) st.plan = recipeIds || productIds ? markStale(raw.plan, recipeIds, productIds) : raw.plan;
  st.history = lastDated(raw.history);
  st.snacksTaken = lastDated(raw.snacksTaken);
  st.checked = strings(raw.checked);
  return st;
}

export function loadState(store, recipeIds, productIds) {
  try {
    const s = store === undefined ? globalThis.localStorage : store;
    const text = s.getItem(KEY);
    if (text == null) return defaultState();
    return normalize(JSON.parse(text), recipeIds, productIds);
  } catch {
    return defaultState();
  }
}

export function saveState(state, store) {
  try {
    const s = store === undefined ? globalThis.localStorage : store;
    const out = { ...state, history: (state.history ?? []).slice(-MAX_ENTRIES), snacksTaken: (state.snacksTaken ?? []).slice(-MAX_ENTRIES) };
    s.setItem(KEY, JSON.stringify(out));
  } catch {
    /* Speicher voll oder nicht verfügbar: ignorieren */
  }
}
