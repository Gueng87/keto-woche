// Oberfläche: baut DOM-Knoten. Text immer als Textknoten, nie als HTML.
import { weekday, isWeekend, addDays } from "./dates.js";
import { pauseSource } from "./plan-factors.js";

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const TYPE_LABEL = { frei: "frei", frueh: "Frühdienst", mittel: "Mitteldienst", spaet: "Spätdienst", nacht: "Nachtdienst" };
const SLOT_LABEL = { fruehstueck: "Frühstück", mittag: "Mittag", pause: "Pause", abend: "Abend", dessert: "Dessert", snack: "Snack" };
const PERSON_SLOTS = ["mittag", "abend", "dessert"];
const SWAPPABLE = ["mittag", "abend", "dessert", "snack"];
export const LOAD_FAILED = "Die Rezepte konnten nicht geladen werden. Bitte mit Internet einmal öffnen.";
export const DATA_BROKEN = "Die Rezeptdaten sind beschädigt.";
export const PLAN_LOST = "Der gespeicherte Plan liess sich nicht laden. Plane die Woche bitte neu.";
export const NO_OTHER = "Keine andere Idee gefunden.";
export const EMPTY_HINT = "Kein passendes Rezept. Unter Einstellungen kannst du ‹mag ich nicht› zurücksetzen.";

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "onclick") node.addEventListener("click", v);
    else if (k === "onchange") node.addEventListener("change", v);
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

// «Mi 6.1.»
export function dateLabel(iso) {
  const [, m, d] = iso.split("-").map(Number);
  return `${WEEKDAYS[weekday(iso)]} ${d}.${m}.`;
}

const personsText = (n) => (n === 1 ? "1 Person" : `${n} Personen`);

// Mittagessen ist geplant (wie im Planer): Spät, Nacht, frei Mo–Fr, frei am Wochenende nach einem Nachtdienst.
const hasLunch = (day, afterNight) => day.type === "spaet" || day.type === "nacht" || (day.type === "frei" && (!isWeekend(day.date) || afterNight));

// ---- Formular ----

function counter(label, value, onChange) {
  return el(
    "div", { class: "zaehler" },
    el("span", { class: "zaehler-name" }, label),
    el("button", { type: "button", "aria-label": `${label}: eine Person weniger`, onclick: () => onChange(-1) }, "−"),
    el("span", { class: "zaehler-wert" }, String(value)),
    el("button", { type: "button", "aria-label": `${label}: eine Person mehr`, onclick: () => onChange(1) }, "+"),
  );
}

// Wahl des ersten Plantags (nur mit today): heute, morgen, übermorgen oder ein Datum.
function startPicker(first, today, onStart) {
  const choices = [["heute", 0], ["morgen", 1], ["übermorgen", 2]].map(([text, n]) =>
    el("button", { type: "button", "aria-pressed": String(first === addDays(today, n)), onclick: () => onStart(addDays(today, n)) }, text));
  const input = el("input", { type: "date", min: today, value: first, "aria-label": "Startdatum" });
  input.addEventListener("change", () => {
    if (input.value && input.value >= today) onStart(input.value);
  });
  return el("section", { class: "card" }, el("h2", {}, "Start der Woche"), el("div", { class: "reihe", role: "group", "aria-label": "Start" }, ...choices), input);
}

export function renderDayForm(days, handlers, today, nightBefore = false) {
  const form = el("div", { class: "formular" });
  if (today && days.length) form.append(startPicker(days[0].date, today, handlers.onStart));
  days.forEach((day, i) => {
    const types = [["frei", "frei"], ["frueh", "Früh"], ["mittel", "Mittel"], ["spaet", "Spät"], ["nacht", "Nacht"]].map(([type, text]) =>
      el("button", { type: "button", "aria-pressed": String(day.type === type), onclick: () => handlers.onType(i, type) }, text));
    const card = el(
      "section", { class: "card tag" },
      el("h2", {}, dateLabel(day.date)),
      el("div", { class: "reihe", role: "group", "aria-label": "Tagesart" }, ...types),
    );
    if (hasLunch(day, i === 0 ? nightBefore : days[i - 1].type === "nacht")) card.append(counter("Mittag", day.persons.mittag, (d) => handlers.onPersons(i, "mittag", d)));
    card.append(counter("Abend", day.persons.abend, (d) => handlers.onPersons(i, "abend", d)));
    if (day.type === "spaet" || day.type === "nacht") {
      card.append(el("button", { type: "button", class: "schalter", "aria-pressed": String(day.takeaway), onclick: () => handlers.onTakeaway(i, !day.takeaway) }, "Portion für die Pause mitkochen"));
    }
    form.append(card);
  });
  form.append(el("button", { type: "button", class: "haupt", onclick: () => handlers.onPlan() }, "Woche planen"));
  return form;
}

// ---- Plan ----

function mealRow(day, meal, recipesById, handlers) {
  const row = el("div", { class: "mahlzeit" });
  const recipe = meal.recipeId ? recipesById.get(meal.recipeId) : null;
  const isPause = meal.slot === "pause";
  const label = isPause ? (meal.placeholder || !recipe ? "Pause: unterwegs kaufen" : `Pause: Rest vom ${pauseSource(meal) === "abend" ? "Abend" : "Mittag"}`) : SLOT_LABEL[meal.slot];

  if (isPause) {
    row.append(el("div", { class: "platz" }, label));
    if (recipe && !meal.placeholder) row.append(el("button", { type: "button", class: "name", onclick: () => handlers.onOpen(recipe, meal, day) }, recipe.name));
    return row;
  }
  row.append(el("div", { class: "platz" }, label));
  if (meal.empty || !recipe) {
    row.append(el("p", { class: "leer" }, meal.persons > 0 ? EMPTY_HINT : "Niemand isst mit."));
    return row;
  }
  row.append(el("button", { type: "button", class: "name", onclick: () => handlers.onOpen(recipe, meal, day) }, recipe.name));
  if (meal.slot !== "fruehstueck") {
    const pause = day.meals.some((m) => m.recipeId && pauseSource(m) === meal.slot) ? " + Pause" : "";
    row.append(el("div", { class: "info" }, `${recipe.minutes} Min. · ${personsText(meal.persons)}${pause}`));
  }
  if (PERSON_SLOTS.includes(meal.slot) && handlers.onPersons) {
    const name = SLOT_LABEL[meal.slot];
    const step = (delta) => () => handlers.onPersons(day.date, meal.slot, delta);
    const less = el("button", { type: "button", "aria-label": `${name}: eine Person weniger`, onclick: step(-1) }, "−");
    const more = el("button", { type: "button", "aria-label": `${name}: eine Person mehr`, onclick: step(1) }, "+");
    if (meal.persons <= 1) less.setAttribute("disabled", "");
    if (meal.persons >= 8) more.setAttribute("disabled", "");
    row.append(el("div", { class: "zaehler" }, el("span", { class: "zaehler-name" }, "Personen"), less, el("span", { class: "zaehler-wert" }, String(meal.persons)), more));
  }
  if (SWAPPABLE.includes(meal.slot)) {
    if (handlers.note && handlers.note.date === day.date && handlers.note.slot === meal.slot) row.append(el("p", { class: "leer" }, NO_OTHER));
    row.append(el(
      "div", { class: "reihe" },
      el("button", { type: "button", onclick: () => handlers.onOther(day.date, meal.slot) }, "Anderes"),
      el("button", { type: "button", onclick: () => handlers.onDislike(day.date, meal.slot, meal.recipeId) }, "mag ich nicht"),
    ));
  }
  return row;
}

export function renderPlanDay(day, recipesById, handlers) {
  const card = el(
    "section", { class: "card tag" },
    el("h2", {}, dateLabel(day.date), el("span", { class: "tagesart" }, ` · ${TYPE_LABEL[day.type] ?? ""}`)),
  );
  for (const meal of day.meals) card.append(mealRow(day, meal, recipesById, handlers));
  return card;
}

// ---- Rezept ----

// Unter 50 g ganze Gramm (mindestens 1 g), ab 50 g auf 5 g gerundet.
const roundAmount = (g) => (g < 50 ? Math.max(1, Math.round(g)) : Math.round(g / 5) * 5);

export function renderRecipe(recipe, meal, ingById) {
  const mult = meal.persons * meal.factor;
  const box = el("div", { class: "rezept" }, el("h2", {}, recipe.name));
  box.append(el("p", { class: "info" }, `${recipe.minutes} Min. · ${personsText(meal.persons)}`));
  const list = el("ul", {});
  for (const line of recipe.ingredients) {
    const name = ingById.get(line.id)?.name ?? line.id;
    list.append(el("li", {}, `${roundAmount(line.g * mult)} g ${name}`));
  }
  const steps = el("ol", {});
  for (const s of recipe.steps) steps.append(el("li", {}, s));
  box.append(el("h3", {}, "Zutaten"), list, el("h3", {}, "Schritte"), steps);
  return box;
}

// ---- Einkauf ----

const GROUP_LABEL = {
  "gemuese-fruechte": "Gemüse & Früchte",
  "fleisch-meeresfruechte": "Fleisch & Meeresfrüchte",
  "milch-eier": "Milchprodukte & Eier",
  vorrat: "Vorrat prüfen",
};
export const NO_PLAN = "Noch kein Wochenplan.";

export function renderShoppingList(items, checked, handlers) {
  const box = el("div", { class: "einkauf" });
  box.append(el("button", { type: "button", onclick: () => handlers.onReset() }, "Abhaken zurücksetzen"));
  for (const [cat, label] of Object.entries(GROUP_LABEL)) {
    const rows = items.filter((i) => i.category === cat);
    if (!rows.length) continue;
    const list = el("ul", { class: "liste" });
    for (const item of rows) {
      const done = checked.has(item.id);
      const box1 = el("input", { type: "checkbox", "aria-label": `${item.name} abhaken`, onclick: () => handlers.onToggle(item.id) });
      if (done) box1.setAttribute("checked", "");
      list.append(el(
        "li", { class: done ? "zeile erledigt" : "zeile" },
        box1,
        el("span", { class: "zeile-name" }, item.name),
        el("span", { class: "zeile-menge" }, `${item.amount} ${item.unit}`),
        el("a", { href: item.url, target: "_blank", rel: "noopener" }, "bei Migros suchen"),
      ));
    }
    box.append(el("section", { class: "card" }, el("h2", {}, label), list));
  }
  return box;
}

// ---- Zahlen ----

const numbersLine = (label, v) => `${label}: ${v.kcal} kcal · ${v.carbs} g Kohlenhydrate`;

export function renderNumbers(numbers) {
  const box = el("div", { class: "zahlen" }, el("h2", {}, "Zahlen"));
  box.append(el("p", {}, numbers.today ? numbersLine("Heute", numbers.today) : "Heute ist nicht im Wochenplan"));
  if (numbers.weekAvg) box.append(el("p", {}, numbersLine("Ø diese Woche", numbers.weekAvg)));
  return box;
}

// ---- Snack-Ideen ----

export function renderSnackIdeas(snacks, handlers) {
  const box = el("div", { class: "snacks" }, el("h2", {}, "Lust auf etwas?"));
  if (!snacks.length) box.append(el("p", { class: "leer" }, "Keine Snack-Idee gefunden."));
  for (const r of snacks) {
    box.append(el(
      "div", { class: "mahlzeit" },
      el("div", { class: "name" }, r.name),
      el(
        "div", { class: "reihe" },
        el("button", { type: "button", onclick: () => handlers.onTake(r) }, "nehme ich"),
        el("button", { type: "button", onclick: () => handlers.onOpen(r) }, "Rezept"),
      ),
    ));
  }
  box.append(el("button", { type: "button", onclick: () => handlers.onOther() }, "Andere Ideen"));
  return box;
}

// ---- Einstellungen ----

// «2026-12-05» → «5.12.2026»
export function germanDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d}.${m}.${y}`;
}

// info: { names: Map id → Rezeptname, dataDate: ISO-Datum der Rezeptdaten }
export function renderSettings(state, handlers, info) {
  const box = el("div", { class: "einstellungen" });
  box.append(el(
    "section", { class: "card" },
    el("h2", {}, "Standard-Personen"),
    counter("Mittag", state.persons.mittag, (d) => handlers.onPersons("mittag", d)),
    counter("Abend", state.persons.abend, (d) => handlers.onPersons("abend", d)),
  ));
  const dis = el("section", { class: "card" }, el("h2", {}, "Mag ich nicht"));
  const entries = state.dislikes.map((id) => ({ id, name: info.names.get(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name, "de-CH"));
  if (!entries.length) dis.append(el("p", { class: "leer" }, "Nichts gesperrt."));
  for (const e of entries) {
    dis.append(el(
      "div", { class: "zeile" },
      el("span", { class: "zeile-name" }, e.name),
      el("button", { type: "button", onclick: () => handlers.onAllow(e.id) }, "wieder zulassen"),
    ));
  }
  box.append(dis);
  if (info.dataDate) box.append(el("p", { class: "info" }, `Stand der Rezeptdaten: ${germanDate(info.dataDate)}`));
  return box;
}
