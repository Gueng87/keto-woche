// Feste Regeln und Grenzwerte der Keto-Woche.

export const DAY_KCAL = 1700;
export const DAY_CARBS = 50;
export const CARB_CATCHUP_MAX = 15;
export const PAUSE_PLACEHOLDER = { kcal: 600, carbs: 10 };
export const MAX_MINUTES_WORKDAY = 40;
export const MAX_MINUTES_QUICK = 25; // nur das Abendessen am Mitteldienst
export const DAY_TYPES = ["frei", "frueh", "mittel", "spaet", "nacht"];
export const FACTOR_MIN = 0.75;
export const FACTOR_MAX = 1.5;
export const FACTOR_STEP = 0.05;
export const LUNCH_SHARE = 0.45; // Anteil Mittag am Budget, wenn Mittag und Abend zählen
export const DEFAULT_PERSONS = { mittag: 1, abend: 3 };
export const EXCLUDED_TAGS = ["blumenkohl", "brokkoli", "zucchetti", "fenchel", "kohl", "zuckererbsen", "sellerie", "rosenkohl", "fisch", "xylit"];
export const STARCH_TAG = "staerke";
export const CATEGORIES = ["gemuese-fruechte", "fleisch-meeresfruechte", "milch-eier", "vorrat"];
export const CARB_LIMITS = { hauptgericht: 15, hauptgerichtStaerke: 30, dessert: 8, snack: 5 }; // g pro Grundportion
export const BREAKFAST_ID = "fruehstueck-standard";
