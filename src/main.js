// Einstieg der App: lädt Daten, verwaltet Zustand und Ansichten.
import { validateIngredients, validateRecipes, validatePauseProducts } from "./model.js";
import { loadState, saveState } from "./storage.js";
import { planWeek, swapMeal, suggestSnacks } from "./planner.js";
import { setEveningOut } from "./evening-out.js";
import { shoppingList } from "./shopping.js";
import { numbersFor, nutritionIndex } from "./nutrition.js";
import { todayIso } from "./dates.js";
import { swapBasket, setBasketStore, dislikeProduct } from "./pause-ops.js";
import { pauseSource } from "./plan-factors.js";
import { repairStale, dislikeSlot, slotRecipeId } from "./stale.js";
import { recipeBrowserGroups, toggleChecked, stepPersons, newestDate, takeSnack, startDays, carryOverDays, setDayTypeAt, nightBeforeOf, shiftStart, stepMealPersons, newMains, newBasketProducts, dropPlan } from "./state-ops.js";
import { el, renderDayForm, renderPlanDay, renderProductPhoto, renderRecipe, renderBrowserRecipe, renderRecipeBrowser, renderShoppingList, renderNumbers, renderSnackIdeas, renderSettings, NO_PLAN, LOAD_FAILED, DATA_BROKEN, PLAN_LOST } from "./ui.js";

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

let onShow = () => {}; // wird nach dem Laden der Daten gesetzt

function setupNav() {
  const buttons = [...document.querySelectorAll("nav [data-ansicht]")];
  const show = (name) => {
    for (const b of buttons) {
      const on = b.dataset.ansicht === name;
      b.setAttribute("aria-pressed", String(on));
      const section = document.getElementById(b.dataset.ansicht);
      if (section) section.hidden = !on;
    }
    onShow(name);
  };
  for (const b of buttons) b.addEventListener("click", () => show(b.dataset.ansicht));
  show("woche");
}

async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(path);
  return res.json();
}

function showMessage(woche, text) {
  woche.replaceChildren(el("p", { class: "leer" }, text));
}

async function start() {
  const woche = document.getElementById("woche");
  setupNav();
  let recipes;
  let ingredients;
  let products;
  try {
    [ingredients, recipes, products] = await Promise.all([loadJson("data/ingredients.json"), loadJson("data/recipes.json"), loadJson("data/pause-products.json")]);
  } catch {
    showMessage(woche, LOAD_FAILED);
    return;
  }
  try {
    if (validateIngredients(ingredients).length || validateRecipes(recipes, ingredients).length || validatePauseProducts(products).length) throw new Error("ungültig");
  } catch {
    showMessage(woche, DATA_BROKEN);
    return;
  }

  const recipesById = new Map(recipes.map((r) => [r.id, r]));
  const ingById = new Map(ingredients.map((i) => [i.id, i]));
  const productsById = new Map(products.map((p) => [p.id, p]));
  const state = loadState(undefined, new Set(recipesById.keys()), new Set(productsById.keys()));
  const ctx = () => ({ recipes, ingredients, products, dislikes: state.dislikes, productDislikes: state.productDislikes, history: state.history, rng: Math.random });
  const nutr = nutritionIndex(recipes, ingredients, products);
  let formDays = null; // null: Plan zeigen
  // Nachtdienst am Tag vor dem ersten Formulartag (aus dem zuvor gespeicherten Plan).
  const nightBefore = () => (formDays && formDays.length ? nightBeforeOf(state.plan, formDays[0].date) : false);
  let lost = false; // der gespeicherte Plan liess sich nicht laden

  const persist = () => saveState(state);

  // Plan verwerfen, Formular zeigen. Darf selbst nie werfen.
  const recover = () => {
    try {
      Object.assign(state, dropPlan(state));
      persist();
      formDays = startDays(null, todayIso(), state.persons);
    } catch {
      formDays = null;
    }
    lost = true;
  };
  // Fehler in Planung oder Anzeige führen zum ruhigen Neustart statt zu einer leeren Seite.
  const safe = (fn) => (...args) => {
    try {
      return fn(...args);
    } catch {
      recover();
      render();
    }
  };
  // Neue Hauptgerichte im Plan (Tausch, Reparatur) in den Verlauf schreiben.
  const remember = (before, after) => state.history.push(...newMains(before, after), ...newBasketProducts(before, after));

  try {
    if (state.plan && state.plan.days.some((d) => d.meals.some((m) => m.stale))) {
      const before = state.plan;
      state.plan = repairStale(state.plan, ctx());
      remember(before, state.plan);
      persist();
    }
  } catch {
    recover();
  }

  const openRecipe = safe((recipe, meal, day) => {
    const lunchPlusOne = day.meals.some((m) => m.recipeId && pauseSource(m) === meal.slot);
    const dlg = document.getElementById("dlg-rezept");
    const close = el("button", { type: "button", onclick: () => dlg.close() }, "Schliessen");
    dlg.replaceChildren(renderRecipe(recipe, lunchPlusOne ? { ...meal, persons: meal.persons + 1 } : meal, ingById), close);
    dlg.showModal();
  });

  const openPhoto = safe((product) => {
    const dlg = document.getElementById("dlg-foto");
    const close = el("button", { type: "button", onclick: () => dlg.close() }, "Schliessen");
    dlg.replaceChildren(renderProductPhoto(product), close);
    dlg.showModal();
  });

  const basketKey = (plan, date) => [...(plan.days.find((d) => d.date === date)?.meals.find((m) => m.basket)?.basket.items ?? [])].sort().join("|");
  let note = null; // kurzer Hinweis «Keine andere Idee», nicht gespeichert
  const draw = () => {
    if (formDays) {
      const change = (i, fn) => { formDays = formDays.map((d, j) => (j === i ? fn(d) : d)); state.days = formDays; persist(); render(); };
      const form = renderDayForm(formDays, {
        onStart: (iso) => { formDays = shiftStart(formDays, iso); state.days = formDays; persist(); render(); },
        onType: (i, type) => { formDays = setDayTypeAt(formDays, i, type); state.days = formDays; persist(); render(); },
        onPersons: (i, slot, delta) => change(i, (d) => ({ ...d, persons: stepPersons(d.persons, slot, delta) })),
        onTakeaway: (i, value) => change(i, (d) => ({ ...d, takeaway: value })),
        onOut: (i, value) => change(i, (d) => ({ ...d, out: value })),
        onPlan: safe(() => {
          const plan = planWeek(formDays, { ...ctx(), nightBefore: nightBefore() });
          state.days = formDays;
          state.plan = plan;
          remember({ days: [] }, plan);
          formDays = null;
          lost = false;
          note = null;
          state.checked = [];
          persist();
          render();
        }),
      }, todayIso(), nightBefore());
      const head = [el("h2", {}, "Woche planen")];
      if (lost) head.push(el("p", { class: "leer", role: "status" }, PLAN_LOST));
      if (state.plan) head.push(el("button", { type: "button", onclick: () => { formDays = null; render(); } }, "Zurück zum Plan"));
      woche.replaceChildren(...head, form);
      return;
    }
    const handlers = {
      onOpen: openRecipe,
      products: productsById,
      onPhoto: openPhoto,
      onStore: safe((date, store) => {
        const old = state.plan;
        state.plan = setBasketStore(old, date, store, ctx());
        remember(old, state.plan);
        note = null;
        persist();
        render();
      }),
      onBasketOther: safe((date) => {
        const old = state.plan;
        state.plan = swapBasket(old, date, ctx());
        remember(old, state.plan);
        note = basketKey(old, date) === basketKey(state.plan, date) ? { date, slot: "pause" } : null;
        persist();
        render();
      }),
      onProductDislike: safe((date, productId) => {
        const old = state.plan;
        if (!state.productDislikes.includes(productId)) state.productDislikes.push(productId);
        state.plan = dislikeProduct(old, date, productId, ctx(), todayIso());
        remember(old, state.plan);
        note = null;
        persist();
        render();
      }),
      get note() { return note; },
      onOther: safe((date, slot) => {
        const old = state.plan;
        const before = slotRecipeId(old, date, slot);
        state.plan = swapMeal(old, date, slot, ctx());
        remember(old, state.plan);
        note = slotRecipeId(state.plan, date, slot) === before ? { date, slot } : null;
        persist();
        render();
      }),
      onDislike: safe((date, slot, id) => {
        const old = state.plan;
        if (!state.dislikes.includes(id)) state.dislikes.push(id);
        state.plan = dislikeSlot(old, date, slot, ctx());
        remember(old, state.plan);
        note = null;
        persist();
        render();
      }),
      onOut: safe((date, out) => {
        const old = state.plan;
        const takeaway = state.days?.find((d) => d.date === date)?.takeaway === true;
        state.plan = setEveningOut(old, date, out, { ...ctx(), takeaway });
        remember(old, state.plan);
        // Ohne passendes Rezept bleibt der Abend auswärts: Hinweis.
        note = !out && state.plan.days.find((d) => d.date === date)?.meals.some((m) => m.slot === "abend" && m.out) ? { date, slot: "abend" } : null;
        persist();
        render();
      }),
      onPersons: safe((date, slot, delta) => {
        state.plan = { ...state.plan, days: state.plan.days.map((d) => (d.date === date ? stepMealPersons(d, slot, delta, nutr) : d)) };
        persist();
        render();
      }),
    };
    const again = el("button", { type: "button", class: "haupt", onclick: () => { formDays = carryOverDays(state.days, todayIso(), state.persons, nightBeforeOf(state.plan, todayIso())); state.days = formDays; render(); } }, "Neue Woche planen");
    woche.replaceChildren(again, ...state.plan.days.map((d) => renderPlanDay(d, recipesById, handlers)));
  };
  // Zeichnen schlägt es fehl (z. B. beschädigter Plan), wird der Plan verworfen und das Formular gezeigt.
  const render = () => {
    try {
      draw();
    } catch {
      if (lost) return showMessage(woche, PLAN_LOST);
      recover();
      try {
        draw();
      } catch {
        showMessage(woche, PLAN_LOST);
      }
    }
  };

  const closeButton = (dlg) => el("button", { type: "button", onclick: () => dlg.close() }, "Schliessen");

  const renderShopping = safe(() => {
    const box = document.getElementById("einkauf");
    if (!state.plan) return box.replaceChildren(el("p", { class: "leer" }, NO_PLAN));
    const toggle = (id) => {
      state.checked = toggleChecked(state.checked, id);
      persist();
      renderShopping();
    };
    box.replaceChildren(renderShoppingList(shoppingList(state.plan, recipes, ingredients), new Set(state.checked), {
      onToggle: toggle,
      onReset: () => { state.checked = []; persist(); renderShopping(); },
    }));
  });

  const renderSettingsView = () => {
    const dataDate = newestDate(ingredients);
    const productsDate = newestDate(products);
    const handlers = {
      onPersons: (slot, delta) => {
        state.persons = stepPersons(state.persons, slot, delta);
        persist();
        renderSettingsView();
      },
      onAllow: (id) => { state.dislikes = state.dislikes.filter((x) => x !== id); persist(); renderSettingsView(); },
      onAllowProduct: (id) => { state.productDislikes = state.productDislikes.filter((x) => x !== id); persist(); renderSettingsView(); },
    };
    document.getElementById("einstellungen").replaceChildren(renderSettings(state, handlers, { names: new Map(recipes.map((r) => [r.id, r.name])), products: productsById, dataDate, productsDate }));
  };

  const openBrowserRecipe = (recipe, persons = 1, focusLabel = null) => {
    const dlg = document.getElementById("dlg-rezept");
    dlg.replaceChildren(renderBrowserRecipe(recipe, ingById, persons, (n) => openBrowserRecipe(recipe, n, n > persons ? "mehr" : "weniger")), closeButton(dlg));
    if (!dlg.open) dlg.showModal();
    if (focusLabel) {
      // Fokus bleibt am gedrückten Knopf; ist er am Anschlag gesperrt, wandert er zum Gegenknopf.
      const btn = dlg.querySelector(`.zaehler button[aria-label$="${focusLabel}"]`);
      (btn && !btn.disabled ? btn : dlg.querySelector(".zaehler button:not([disabled])"))?.focus();
    }
  };
  const renderRecipesView = safe(() => {
    document.getElementById("rezepte").replaceChildren(renderRecipeBrowser((q) => recipeBrowserGroups(recipes, nutr, state.dislikes, q, ingById), (r) => openBrowserRecipe(r)));
  });

  onShow = (name) => {
    if (name === "rezepte") renderRecipesView();
    if (name === "einkauf") renderShopping();
    if (name === "einstellungen") renderSettingsView();
  };

  document.getElementById("btn-zahlen").addEventListener("click", safe(() => {
    const dlg = document.getElementById("dlg-zahlen");
    const content = state.plan
      ? renderNumbers(numbersFor(state.plan, state.snacksTaken, todayIso(), recipes, ingredients, products))
      : el("p", { class: "leer" }, NO_PLAN);
    dlg.replaceChildren(content, closeButton(dlg));
    dlg.showModal();
  }));

  const showSnacks = () => {
    const dlg = document.getElementById("dlg-snack");
    const snacks = suggestSnacks({ recipes, dislikes: state.dislikes, rng: Math.random });
    dlg.replaceChildren(renderSnackIdeas(snacks, {
      onTake: (r) => {
        state.snacksTaken = takeSnack(state.snacksTaken, r.id, todayIso());
        persist();
        dlg.replaceChildren(el("p", { role: "status" }, "Eingetragen"));
        setTimeout(() => dlg.close(), 900);
      },
      onOpen: (r) => {
        const rdlg = document.getElementById("dlg-rezept");
        rdlg.replaceChildren(renderRecipe(r, { slot: "snack", persons: 1, factor: 1 }, ingById), closeButton(rdlg));
        rdlg.showModal();
      },
      onOther: showSnacks,
    }), closeButton(dlg));
    if (!dlg.open) dlg.showModal();
  };
  document.getElementById("btn-snack").addEventListener("click", showSnacks);

  if (!lost) formDays = state.plan ? null : startDays(state.days, todayIso(), state.persons);
  render();
}

start();
