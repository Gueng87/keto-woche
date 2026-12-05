// Speicher im Handy (localStorage). Nichts verlässt das Gerät.
import { DEFAULT_PERSONS } from "./rules.js";

const KEY = "keto-woche:v1";
const MAX_ENTRIES = 200;
const SLOTS = ["fruehstueck", "mittag", "pause", "abend", "dessert", "snack"];
const DAY_TYPES = ["frei", "frueh", "spaet"];

export function defaultState() {
  return { persons: { ...DEFAULT_PERSONS }, dislikes: [], days: null, plan: null, history: [], snacksTaken: [], checked: [] };
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isCount = (v) => Number.isInteger(v) && v >= 0;
const isIso = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
const validDated = (e) => isObj(e) && isIso(e.date) && typeof e.recipeId === "string";
const lastDated = (v) => (Array.isArray(v) ? v.filter(validDated).map((e) => ({ date: e.date, recipeId: e.recipeId })).slice(-MAX_ENTRIES) : []);

function validPersons(p) {
  return isObj(p) && isCount(p.mittag) && isCount(p.abend);
}

function validDayInput(d) {
  return isObj(d) && isIso(d.date) && DAY_TYPES.includes(d.type) && validPersons(d.persons) && typeof d.takeaway === "boolean";
}

function validPlan(p) {
  return (
    isObj(p) &&
    Array.isArray(p.days) &&
    p.days.every((d) => isObj(d) && isIso(d.date) && DAY_TYPES.includes(d.type) && Array.isArray(d.meals) && d.meals.every((m) => isObj(m) && SLOTS.includes(m.slot)))
  );
}

function markStale(plan, recipeIds) {
  const days = plan.days.map((d) => ({
    ...d,
    meals: d.meals.map((m) => (m.recipeId != null && !recipeIds.has(m.recipeId) ? { ...m, recipeId: null, stale: true } : m)),
  }));
  return { ...plan, days };
}

function normalize(raw, recipeIds) {
  const st = defaultState();
  if (!isObj(raw)) return st;
  if (isObj(raw.persons)) {
    st.persons = {
      mittag: isCount(raw.persons.mittag) ? raw.persons.mittag : DEFAULT_PERSONS.mittag,
      abend: isCount(raw.persons.abend) ? raw.persons.abend : DEFAULT_PERSONS.abend,
    };
  }
  st.dislikes = strings(raw.dislikes);
  if (Array.isArray(raw.days) && raw.days.every(validDayInput)) st.days = raw.days;
  if (validPlan(raw.plan)) st.plan = recipeIds ? markStale(raw.plan, recipeIds) : raw.plan;
  st.history = lastDated(raw.history);
  st.snacksTaken = lastDated(raw.snacksTaken);
  st.checked = strings(raw.checked);
  return st;
}

export function loadState(store, recipeIds) {
  try {
    const s = store === undefined ? globalThis.localStorage : store;
    const text = s.getItem(KEY);
    if (text == null) return defaultState();
    return normalize(JSON.parse(text), recipeIds);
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
