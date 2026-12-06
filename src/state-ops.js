// Reine Hilfen für Zustandsänderungen der Oberfläche (ohne DOM, einzeln testbar).
import { defaultDays, setDayType } from "./planner.js";
import { applyFactors } from "./plan-factors.js";
import { weekday, addDays } from "./dates.js";

export const MAX_PERSONS = 8;

// Id in der Abhak-Liste hinzufügen oder entfernen.
export function toggleChecked(list, id) {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

// Personenzahl eines Platzes um delta ändern, begrenzt auf 0 bis MAX_PERSONS.
export function stepPersons(persons, slot, delta) {
  return { ...persons, [slot]: Math.min(MAX_PERSONS, Math.max(0, persons[slot] + delta)) };
}

// Neuestes checkedAt der Zutaten (ISO-Datum) oder null.
export function newestDate(ingredients) {
  return ingredients.map((i) => i.checkedAt).filter(Boolean).sort().pop() ?? null;
}

export function takeSnack(snacksTaken, recipeId, todayIso) {
  return [...snacksTaken, { date: todayIso, recipeId }];
}

export function freshDays(startIso, persons) {
  return defaultDays(startIso).map((d) => ({ ...d, persons: { ...persons } }));
}

// Gespeicherte Eingabetage, solange sie heute oder später beginnen, sonst frische.
export function startDays(days, todayIso, persons) {
  return days && days.length && days[0].date >= todayIso ? days : freshDays(todayIso, persons);
}

// Neue Woche ab startIso: nur Tagesart und Mitnehmen vom gleichen Wochentag der letzten Eingabe übernehmen
// (Abend auswärts nicht: Ausgehen ist kein Wochenmuster).
// Die Personen kommen immer aus den Standard-Personen (bei Spätdienst Abend minus 1).
// Nach einem Nachtdienst isst er mittags mit: Mittag + 1 am Folgetag (Tag 0 auch bei nightBefore).
export function carryOverDays(prevDays, startIso, persons, nightBefore = false) {
  const prev = prevDays ?? [];
  const days = freshDays(startIso, persons).map((d) => {
    const p = prev.find((x) => weekday(x.date) === weekday(d.date));
    return p ? { ...setDayType(d, p.type), takeaway: p.takeaway } : d;
  });
  return days.map((d, i) => {
    const afterNight = i === 0 ? nightBefore : days[i - 1].type === "nacht";
    return afterNight ? { ...d, persons: { ...d.persons, mittag: Math.min(MAX_PERSONS, d.persons.mittag + 1) } } : d;
  });
}

// Tagesart von Tag i ändern; Nacht gibt dem Folgetag einen Mittagsgast, ihr Verlassen nimmt ihn wieder weg.
export function setDayTypeAt(days, i, type) {
  const old = days[i].type;
  if (old === type) return days;
  return days.map((d, j) => {
    if (j === i) return setDayType(d, type);
    if (j !== i + 1) return d;
    const delta = (type === "nacht" ? 1 : 0) - (old === "nacht" ? 1 : 0);
    return { ...d, persons: { ...d.persons, mittag: Math.min(MAX_PERSONS, Math.max(0, d.persons.mittag + delta)) } };
  });
}

// Hatte der Plan am Tag vor firstIso einen Nachtdienst?
// Beginnt der Plan selbst an firstIso (Neuplanung), steht die Antwort im Plan (nightBefore);
// Pläne älterer Versionen haben das Feld nicht und gelten als "nein".
export function nightBeforeOf(plan, firstIso) {
  const prev = addDays(firstIso, -1);
  const before = plan?.days?.find((d) => d.date === prev);
  if (before) return before.type === "nacht";
  return plan?.days?.[0]?.date === firstIso ? !!plan.nightBefore : false;
}

// Startdatum ändern: 7 neue Daten, jeder Wochentag behält seine Einstellungen.
// Abend auswärts gilt für ein Datum, nicht für einen Wochentag: es bleibt nur an einem unveränderten Datum.
export function shiftStart(days, startIso) {
  return days.map((_, i) => {
    const date = addDays(startIso, i);
    const old = days.find((x) => weekday(x.date) === weekday(date)) ?? days[i];
    return { date, type: old.type, persons: { ...old.persons }, takeaway: old.takeaway, out: days.some((x) => x.date === date && x.out) };
  });
}

const PERSON_SLOTS = ["mittag", "abend", "dessert"];

// Personen einer geplanten Mahlzeit ändern (1 bis MAX_PERSONS); beim Abend zieht das Dessert mit.
// Faktoren des Tages werden neu berechnet, Rezepte bleiben. Leere Plätze bleiben unverändert.
export function stepMealPersons(day, slot, delta, nutr) {
  const target = day.meals.find((m) => m.slot === slot);
  if (!PERSON_SLOTS.includes(slot) || !target || target.empty || !target.recipeId) return day;
  const persons = Math.min(MAX_PERSONS, Math.max(1, target.persons + delta));
  const meals = day.meals.map((m) => {
    const follows = slot === "abend" && m.slot === "dessert" && !m.empty && m.recipeId;
    return m === target || follows ? { ...m, persons } : m;
  });
  return { ...day, meals: applyFactors(meals, nutr) };
}

// Hauptgerichte, die im neuen Plan an einem Platz stehen, an dem vorher etwas anderes (oder nichts) stand.
export function newMains(before, after) {
  const out = [];
  for (const day of after.days) {
    const old = before.days.find((d) => d.date === day.date);
    for (const m of day.meals) {
      if ((m.slot !== "mittag" && m.slot !== "abend") || !m.recipeId) continue;
      if (old?.meals.find((o) => o.slot === m.slot)?.recipeId !== m.recipeId) out.push({ date: day.date, recipeId: m.recipeId });
    }
  }
  return out;
}

// Produkte, die im neuen Plan in einem Korb stehen, an dessen Tag sie vorher nicht im Korb standen.
export function newBasketProducts(before, after) {
  const out = [];
  for (const day of after.days) {
    const old = new Set(before?.days?.find((d) => d.date === day.date)?.meals.flatMap((m) => m.basket?.items ?? []));
    for (const m of day.meals) {
      for (const productId of m.basket?.items ?? []) if (!old.has(productId)) out.push({ date: day.date, productId });
    }
  }
  return out;
}

// Zustand ohne Plan (nach einem Ladefehler); Einstellungen und Verlauf bleiben.
export function dropPlan(state) {
  return { ...state, plan: null, checked: [] };
}

// ---- Rezeptliste zum Stöbern ----

const BROWSER_GROUPS = [["hauptgericht", "Hauptgerichte"], ["dessert", "Desserts"], ["snack", "Snacks"]];

// Alle Rezepte ausser Frühstück und Gesperrten, nach Art gruppiert und alphabetisch sortiert.
// Suche: Teilwort im Rezeptnamen oder in einem Zutatennamen (ohne Gross-/Kleinschreibung).
// kcal: Grundportion (Faktor 1), ganzzahlig gerundet.
export function recipeBrowserGroups(recipes, nutr, dislikes, query, ingById = new Map()) {
  const q = String(query ?? "").trim().toLocaleLowerCase("de-CH");
  const hit = (r) =>
    !q ||
    r.name.toLocaleLowerCase("de-CH").includes(q) ||
    r.ingredients.some((l) => (ingById.get(l.id)?.name ?? "").toLocaleLowerCase("de-CH").includes(q));
  const out = [];
  for (const [kind, label] of BROWSER_GROUPS) {
    const items = recipes
      .filter((r) => r.kind === kind && !dislikes.includes(r.id) && nutr.has(r.id) && hit(r))
      .sort((a, b) => a.name.localeCompare(b.name, "de-CH"))
      .map((recipe) => ({ recipe, kcal: Math.round(nutr.get(recipe.id).kcal) }));
    if (items.length) out.push({ kind, title: `${label} (${items.length})`, items });
  }
  return out;
}
