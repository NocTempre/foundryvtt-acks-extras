// @ts-check
/**
 * The picture and the family of each kind a market hires out: a drawing for
 * a kind no document stands for, and the specialists that share one row.
 */
import { iconFor } from "../lib/icons.mjs";

/** The specialists whose kinds share one row, by how their keys start. */
const FAMILIES = Object.freeze(["animalTrainer", "artisan", "creatureHandler", "healer", "laborer", "mariner", "marshal", "mercOfficer", "ruffian", "writer"]);

/** The page of "Offered here" a family or a lone specialist stands on; the rest are trades. */
const PAGE_OF = Object.freeze(/** @type {Record<string, string>} */ ({
  animalTrainer: "animals", creatureHandler: "animals",
  alchemist: "learned", copyist: "learned", engineer: "learned", healer: "learned", lawyer: "learned", sage: "learned", translator: "learned", writer: "learned",
  artillerist: "war", mariner: "war", marshal: "war", mercOfficer: "war", quartermaster: "war", scout: "war", siegeEngineer: "war",
}));

/** Each kind's drawing, with the Font Awesome glyph that stands in for it. */
const DRAWN = Object.freeze(/** @type {Record<string, [string, string]>} */ ({
  everyone: ["tavern-sign", "fa-people-group"], level: ["person", "fa-user"], proficiency: ["book-cover", "fa-book"],
  lightInfantry: ["spartan", "fa-shield-halved"], heavyInfantry: ["pikeman", "fa-shield"], slinger: ["sling", "fa-circle-dot"], bowman: ["bowman", "fa-bullseye"],
  crossbowman: ["crossbow", "fa-crosshairs"], compositeBowmanLongbowman: ["high-shot", "fa-arrow-up-long"], lightCavalry: ["horse-head", "fa-horse-head"],
  mountedCrossbowman: ["mounted-knight", "fa-horse"], horseArcher: ["cavalry", "fa-horse"], mediumCavalry: ["horseshoe", "fa-horse"], heavyCavalry: ["battle-gear", "fa-horse"],
  cataphractCavalry: ["armored-pants", "fa-horse"], camelArcher: ["camel-head", "fa-horse"], camelLancer: ["camel", "fa-horse"], warElephant: ["elephant", "fa-hippo"], beastRider: ["wolf-head", "fa-paw"],
  alchemist: ["round-bottom-flask", "fa-flask"], animalTrainer: ["whip", "fa-dog"], armorer: ["anvil", "fa-hammer"], artillerist: ["ballista", "fa-bomb"], artisan: ["anvil-impact", "fa-screwdriver-wrench"],
  copyist: ["quill-ink", "fa-feather"], creatureHandler: ["paw", "fa-paw"], engineer: ["trowel", "fa-trowel-bricks"], healer: ["caduceus", "fa-staff-snake"], laborer: ["hammer-nails", "fa-person-digging"],
  lawyer: ["scales", "fa-scale-balanced"], mariner: ["ship-wheel", "fa-dharmachakra"], marshal: ["spartan-helmet", "fa-user-shield"], mercOfficer: ["rank-3", "fa-ranking-star"],
  quartermaster: ["knapsack", "fa-box"], ruffian: ["hood", "fa-mask"], sage: ["book-cover", "fa-book-open"], scout: ["footprint", "fa-shoe-prints"], siegeEngineer: ["catapult", "fa-chess-rook"],
  translator: ["conversation", "fa-language"], writer: ["quill", "fa-pen-nib"], local: ["wax-seal", "fa-stamp"],
}));

/**
 * The family a specialist's key belongs to, or the key itself.
 * @param {string} type
 */
export const familyOf = (type) => FAMILIES.find((name) => type.startsWith(name)) ?? type;

/** Whether a row holds more than one kind. */
export const isFamily = (/** @type {string} */ name) => FAMILIES.includes(name);

/** The page of a place's offers a specialist stands on. */
export const pageOf = (/** @type {string} */ type) => PAGE_OF[familyOf(type)] ?? "trades";

/**
 * The drawing of a kind, as `templates/lib/glyph.hbs` takes it.
 * @param {string} kind a troop, a specialist or its family, or one of the board's own words
 */
export function artOfKind(kind) {
  const [name, fallback] = DRAWN[kind] ?? DRAWN["local"] ?? ["", ""];
  return iconFor(name, `fa-solid ${fallback}`);
}
