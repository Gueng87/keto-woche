// Oberfläche: baut DOM-Knoten. Text immer als Textknoten, nie als HTML.
import { weekday, isWeekend, addDays } from "./dates.js";
import { pauseSource } from "./plan-factors.js";

const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const TYPE_LABEL = { frei: "frei", frueh: "Frühdienst", mittel: "Mitteldienst", spaet: "Spätdienst", nacht: "Nachtdienst" };
const SLOT_LABEL = { fruehstueck: "Frühstück", mittag: "Mittag", pause: "Pause", abend: "Abend", dessert: "Dessert", snack: "Snack" };
const PERSON_SLOTS = ["mittag", "abend", "dessert"];
const SWAPPABLE = ["mittag", "abend", "dessert", "snack"];
export const LOAD_FAILED = "Die Rezepte konnten nicht geladen werden. Bitte mit Internet einmal öffnen.";
export const DATA_BROKEN = "Die Daten der App sind beschädigt.";
export const PLAN_LOST = "Der gespeicherte Plan liess sich nicht laden. Plane die Woche bitte neu.";
export const NO_OTHER = "Keine andere Idee gefunden.";
export const NO_FITTING_RECIPE = "Kein passendes Rezept gefunden.";
export const EMPTY_HINT = "Kein passendes Rezept. Unter Einstellungen kannst du ‹mag ich nicht› zurücksetzen.";

export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k === "onclick") node.addEventListener("click", v);
    else if (k === "oninput") node.addEventListener("input", v);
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

function counter(label, value, onChange, min = -Infinity, max = Infinity) {
  return el(
    "div", { class: "zaehler" },
    el("span", { class: "zaehler-name" }, label),
    el("button", { type: "button", "aria-label": `${label}: eine Person weniger`, ...(value <= min ? { disabled: "" } : {}), onclick: () => onChange(-1) }, "−"),
    el("span", { class: "zaehler-wert" }, String(value)),
    el("button", { type: "button", "aria-label": `${label}: eine Person mehr`, ...(value >= max ? { disabled: "" } : {}), onclick: () => onChange(1) }, "+"),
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
    if (handlers.onOut) card.append(el("button", { type: "button", class: "schalter", "aria-pressed": String(!!day.out), onclick: () => handlers.onOut(i, !day.out) }, "Abend auswärts"));
    form.append(card);
  });
  form.append(el("button", { type: "button", class: "haupt", onclick: () => handlers.onPlan() }, "Woche planen"));
  return form;
}

// ---- Plan ----

const STORE_LABEL = { coop: "Coop", migros: "Migros" };

// Foto als <img>; Migros erlaubt CORS (für den Foto-Cache), Coop nicht.
function productImg(product) {
  const props = { src: product.imageUrl, alt: product.name, loading: "lazy", referrerpolicy: "no-referrer" };
  if (product.imageUrl.startsWith("https://image.migros.ch/")) props.crossorigin = "anonymous";
  return el("img", props);
}

// Coop/Migros-Knöpfe; selected: gewählter Laden (null beim Platzhalter, dort ist keiner gewählt).
function storeButtons(day, selected, handlers) {
  const stores = el("div", { class: "reihe", role: "group", "aria-label": "Laden" });
  for (const [store, text] of Object.entries(STORE_LABEL)) {
    stores.append(el("button", { type: "button", "aria-pressed": String(selected === store), onclick: () => handlers.onStore(day.date, store) }, text));
  }
  return stores;
}

// Gekaufte Pause mit Produktkorb: Laden wählen, Produkte mit Foto, «mag ich nicht» je Produkt, «Anderes».
function basketRow(day, meal, handlers) {
  const row = el("div", { class: "mahlzeit korb" }, el("div", { class: "platz" }, "Pause: einkaufen"));
  row.append(storeButtons(day, meal.basket.store, handlers));
  for (const id of meal.basket.items) {
    const product = handlers.products?.get(id);
    if (!product) continue;
    const line = el("div", { class: "produkt" });
    if (product.imageUrl) {
      line.append(el("button", { type: "button", class: "foto", "aria-label": `Foto von ${product.name} gross anzeigen`, onclick: () => handlers.onPhoto(product) }, productImg(product)));
    }
    const mikro = product.microwaveMin > 0 ? ` · ${product.microwaveMin} Min. Mikrowelle` : "";
    line.append(
      el("div", { class: "produkt-text" }, el("div", { class: "name-zeile" }, product.name), el("div", { class: "info" }, `${product.pack}${mikro}`)),
      el("button", { type: "button", "aria-label": `${product.name}: mag ich nicht`, onclick: () => handlers.onProductDislike(day.date, id) }, "mag ich nicht"),
    );
    row.append(line);
  }
  if (handlers.note && handlers.note.date === day.date && handlers.note.slot === "pause") row.append(el("p", { class: "leer" }, NO_OTHER));
  row.append(el("div", { class: "reihe" }, el("button", { type: "button", onclick: () => handlers.onBasketOther(day.date) }, "Anderes")));
  return row;
}

// Grosses Foto mit Name (für den Dialog; den Schliessen-Knopf setzt der Aufrufer).
export function renderProductPhoto(product) {
  const box = el("div", { class: "foto-gross" }, el("h2", {}, product.name));
  if (product.imageUrl) box.append(productImg(product));
  return box;
}

function mealRow(day, meal, recipesById, handlers) {
  if (meal.slot === "pause" && meal.basket) return basketRow(day, meal, handlers);
  const row = el("div", { class: "mahlzeit" });
  const recipe = meal.recipeId ? recipesById.get(meal.recipeId) : null;
  const isPause = meal.slot === "pause";
  const label = isPause ? (meal.placeholder || !recipe ? "Pause: unterwegs kaufen" : `Pause: Rest vom ${pauseSource(meal) === "abend" ? "Abend" : "Mittag"}`) : SLOT_LABEL[meal.slot];

  if (isPause) {
    row.append(el("div", { class: "platz" }, label));
    if (meal.placeholder && handlers.onStore) row.append(storeButtons(day, null, handlers));
    if (recipe && !meal.placeholder) row.append(el("button", { type: "button", class: "name", onclick: () => handlers.onOpen(recipe, meal, day) }, recipe.name));
    return row;
  }
  if (meal.out) {
    row.append(el("div", { class: "platz" }, "Abend: auswärts"));
    if (handlers.note && handlers.note.date === day.date && handlers.note.slot === "abend") row.append(el("p", { class: "leer" }, NO_FITTING_RECIPE));
    if (handlers.onOut) row.append(el("div", { class: "reihe" }, el("button", { type: "button", onclick: () => handlers.onOut(day.date, false) }, "Doch zu Hause")));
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
    if (meal.slot === "abend" && handlers.onOut) row.append(el("div", { class: "reihe" }, el("button", { type: "button", onclick: () => handlers.onOut(day.date, true) }, "Wir gehen aus")));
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

// «Titel: Rest» (Titel bis 40 Zeichen ohne Punkt und Doppelpunkt, nach dem Doppelpunkt Leerraum und Text) → Titel fett, Doppelpunkt inklusive.
function stepItem(text) {
  const m = /^([^.:]{1,40}):\s+(\S[\s\S]*)$/.exec(text);
  if (!m || !m[1].trim()) return el("li", {}, text);
  return el("li", {}, el("strong", {}, `${m[1]}:`), m[2]);
}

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
  for (const s of recipe.steps) steps.append(stepItem(s));
  if (recipe.tools) {
    box.append(el("h3", {}, "Das brauchst du"), el("ul", { class: "geraete" }, ...recipe.tools.map((t) => el("li", {}, t))));
  }
  box.append(el("h3", {}, "Zutaten"), list, el("h3", {}, "Schritte"), steps);
  return box;
}

export const NO_RECIPE_FOUND = "Kein Rezept gefunden.";

// Rezept zum Stöbern: Personen-Stepper (1 bis 8) über dem Rezept; onChange(n) mit begrenztem Wert.
export function renderBrowserRecipe(recipe, ingById, persons, onChange) {
  const step = (d) => onChange(Math.min(8, Math.max(1, persons + d)));
  return el("div", {}, counter("Personen", persons, step, 1, 8), renderRecipe(recipe, { factor: 1, persons }, ingById));
}

// Rezeptliste mit Suchfeld. getGroups(query) liefert die Gruppen (siehe recipeBrowserGroups).
export function renderRecipeBrowser(getGroups, onOpen) {
  const list = el("div", { class: "rezeptliste" });
  const count = el("p", { class: "info", role: "status" });
  const fill = (query) => {
    const groups = getGroups(query);
    const n = groups.reduce((sum, g) => sum + g.items.length, 0);
    count.replaceChildren(n === 1 ? "1 Rezept" : `${n} Rezepte`);
    if (!groups.length) return list.replaceChildren(el("p", { class: "leer" }, NO_RECIPE_FOUND));
    list.replaceChildren(...groups.flatMap((g) => [
      el("h2", {}, g.title),
      ...g.items.map(({ recipe, kcal }) =>
        el("button", { type: "button", class: "rezept-zeile", onclick: () => onOpen(recipe) },
          el("span", { class: "rezept-name" }, recipe.name),
          " ",
          el("span", { class: "info" }, `${kcal} kcal · ${recipe.minutes} Min.`))),
    ]));
  };
  fill("");
  const search = el("input", { type: "search", placeholder: "Suchen …", "aria-label": "Rezepte suchen", oninput: (e) => fill(e.target.value) });
  return el("div", {}, search, count, list);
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

// info: { names: Map id → Rezeptname, products: Map id → Pausenprodukt, dataDate: ISO-Datum der Rezeptdaten, productsDate }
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
  const prod = el("section", { class: "card" }, el("h2", {}, "Pausenprodukte"));
  const blocked = (state.productDislikes ?? []).map((id) => {
    const p = info.products?.get(id);
    return { id, name: p ? `${p.name} (${STORE_LABEL[p.store] ?? p.store})` : `${id} (nicht mehr in der Liste)` };
  }).sort((a, b) => a.name.localeCompare(b.name, "de-CH"));
  if (!blocked.length) prod.append(el("p", { class: "leer" }, "Nichts gesperrt."));
  for (const e of blocked) {
    prod.append(el(
      "div", { class: "zeile" },
      el("span", { class: "zeile-name" }, e.name),
      el("button", { type: "button", onclick: () => handlers.onAllowProduct(e.id) }, "wieder zulassen"),
    ));
  }
  box.append(prod);
  if (info.dataDate) box.append(el("p", { class: "info" }, `Stand der Rezeptdaten: ${germanDate(info.dataDate)}`));
  if (info.productsDate) box.append(el("p", { class: "info" }, `Pausenliste vom ${germanDate(info.productsDate)}`));
  return box;
}
