// Pausenkorb: waehlt 2 bis 4 Produkte eines Ladens nach festen Regeln.
import {
  PAUSE_KCAL_MIN, PAUSE_KCAL_MAX, PAUSE_CARBS_MAX, PAUSE_PROTEIN_MIN, PAUSE_EIWEISS_PER_WEEK,
} from "./rules.js";

// Gleiches Gewicht wie bei den Rezepten (planner.js): Produkte aus den letzten 14 Tagen zaehlen weniger.
const HISTORY_WEIGHT = 0.3;

// Schlüssel für den Wochenzähler der Eiweiss-Produkte: die Sorte (group), sonst die id.
export const eiweissKey = (p) => p.group ?? p.id;

const round1 = (x) => Math.round(x * 10) / 10;

// Summe der Werte eines Korbs (auf 0.1 gerundet, damit Grenzvergleiche nicht an Fliesskommafehlern scheitern).
export function basketValues(items, byId) {
  let kcal = 0, carbs = 0, protein = 0;
  for (const id of items) {
    const p = byId.get(id);
    kcal += p.kcal;
    carbs += p.carbsG;
    protein += p.proteinG;
  }
  return { kcal: round1(kcal), carbs: round1(carbs), protein: round1(protein) };
}

// Alle Zusammensetzungen: 1 oder 2 Eiweiss, höchstens 1 Beilage, höchstens 1 Ergänzung, insgesamt 2 bis 4.
function* combinations(eiweiss, beilagen, ergaenzungen) {
  const eiweissSets = [];
  for (let i = 0; i < eiweiss.length; i++) {
    eiweissSets.push([eiweiss[i]]);
    for (let j = i + 1; j < eiweiss.length; j++) eiweissSets.push([eiweiss[i], eiweiss[j]]);
  }
  for (const e of eiweissSets) {
    for (const b of [null, ...beilagen]) {
      for (const g of [null, ...ergaenzungen]) {
        const items = [...e, ...(b ? [b] : []), ...(g ? [g] : [])];
        if (items.length >= 2) yield items;
      }
    }
  }
}

export function pickBasket(products, opts) {
  const { store, rng, dislikes, avoid, recent, eiweissCount, carbBase, carbTarget, maxKcal = PAUSE_KCAL_MAX } = opts;
  const pool = products.filter((p) => p.store === store && !dislikes.has(p.id));
  const eiweiss = pool.filter((p) => p.role === "eiweiss" && (eiweissCount.get(eiweissKey(p)) ?? 0) < PAUSE_EIWEISS_PER_WEEK);
  const beilagen = pool.filter((p) => p.role === "beilage");
  const ergaenzungen = pool.filter((p) => p.role === "ergaenzung");
  const avoidKey = avoid ? [...avoid].sort().join("|") : null;

  const valid = [];
  for (const items of combinations(eiweiss, beilagen, ergaenzungen)) {
    // Zwei Produkte derselben Sorte nie im selben Korb.
    const groups = items.map((p) => p.group).filter(Boolean);
    if (new Set(groups).size < groups.length) continue;
    let kcal = 0, carbs = 0, protein = 0;
    for (const p of items) { kcal += p.kcal; carbs += p.carbsG; protein += p.proteinG; }
    kcal = round1(kcal); carbs = round1(carbs); protein = round1(protein);
    if (kcal < PAUSE_KCAL_MIN || kcal > Math.min(maxKcal, PAUSE_KCAL_MAX) || carbs > PAUSE_CARBS_MAX || protein < PAUSE_PROTEIN_MIN) continue;
    const ids = items.map((p) => p.id);
    valid.push({ ids, carbs, weight: ids.reduce((w, id) => w * (recent.has(id) ? HISTORY_WEIGHT : 1), 1) });
  }
  if (valid.length === 0) return null;

  // Nicht derselbe Korb wie zuvor, ausser es gibt keinen anderen.
  const others = avoidKey ? valid.filter((c) => [...c.ids].sort().join("|") !== avoidKey) : valid;
  const list = others.length ? others : valid;

  // Bevorzugt Körbe, mit denen das Tagesziel hält; sonst der mit den wenigsten Kohlenhydraten.
  const fitting = list.filter((c) => carbBase + c.carbs <= carbTarget);
  let chosen;
  if (fitting.length) {
    let x = rng() * fitting.reduce((a, c) => a + c.weight, 0);
    chosen = fitting[fitting.length - 1];
    for (const c of fitting) {
      x -= c.weight;
      if (x < 0) { chosen = c; break; }
    }
  } else {
    chosen = list.reduce((best, c) => (c.carbs < best.carbs ? c : best));
  }
  return { store, items: chosen.ids };
}
