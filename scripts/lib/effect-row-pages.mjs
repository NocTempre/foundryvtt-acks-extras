// @ts-check
/**
 * The pages of the effect row window: which field stands on which, and the
 * pages a row of one kind has. A page the kind has no field for is left out.
 */

/** @type {Readonly<Record<string, readonly string[]>>} The page each field is edited on; one that is not named here says what the row is, and stands on `row`. Every figure that can be a ladder stands on `amount`, over the one bar that saves them all. */
const PAGE_FIELDS = Object.freeze({
  effects: ["effects", "conditions"],
  amount: ["value", "amount", "roll", "rollType", "rollBonus", "rollBonusMax", "max", "maxHd", "hdCap", "hdBelow", "perDie", "throwDice", "throwDiceMax", "times", "choose", "range", "timesVs.times", "timesVs.kinds", "naturalMax", "belowFraction", "atLevelNum", "atLevelDen", "casterLevelDelta", "lightBands.daylight", "lightBands.bright", "lightBands.dim"],
  time: ["lasts", "lastsFor.value", "lastsFor.unit", "lastsFor.perLevel", "rounds", "recur", "recurAt", "recurSave", "recurTarget", "untimed", "endsOn", "frequency", "wait", "waitUnit", "period"],
  save: ["saveEffect", "delivery", "extraordinary", "ownSave", "exemptSizeFrom", "exemptSizeOver"],
  limits: ["vsKinds", "vsAlignment", "vsAlignmentOf", "vsAlignmentMode", "vsEnemy", "anyOf", "pickKind", "restriction", "appliesToRoll", "gate.armourMax", "gate.noShield", "gate.light", "gate.status", "gate.occasion", "gate.ambush", "notEngaged", "attackKinds", "ifHas", "stacksWith", "notStacksWith", "schools", "elements", "bySelection", "saveCategories", "pick", "pickOption", "invocationFrom", "invocationTo", "reversed"],
  notes: ["condition", "note", "reach"],
});

/** The page that says what the row is, which every row has. */
const FIRST = "row";

/** The window's pages in order. */
const ROW_PAGES = Object.freeze([FIRST, ...Object.keys(PAGE_FIELDS)]);

/** @type {(name: string) => string} */
const pageOf = (name) => Object.entries(PAGE_FIELDS).find(([, names]) => names.includes(name))?.[0] ?? FIRST;

/**
 * The row's fields by page, and the tabs of those pages. An open page the kind has lost gives way to the first.
 * @param {{name: string}[]} fields
 * @param {Record<string, object>} tabs every page's tab, as core prepared them
 * @param {Record<string, string | null>} open the window's `tabGroups`, written where the open page is gone
 * @returns {{pages: object[], tabs: Record<string, object>}}
 */
export function rowPages(fields, tabs, open) {
  const pages = ROW_PAGES.map((id) => ({ id, isRow: id === FIRST, fields: fields.filter(({ name }) => pageOf(name) === id) })).filter((page) => page.isRow || page.fields.length > 0);
  if (pages.every(({ id }) => id !== open["primary"])) open["primary"] = FIRST;
  /** @type {(id: string) => {active: boolean, cssClass: string}} */
  const stand = (id) => ({ active: id === open["primary"], cssClass: id === open["primary"] ? "active" : "" });
  /** @type {Record<string, object>} The page that says who the row reaches is called so. */
  const named = pages.some((page) => page.id === "notes" && page.fields.some(({ name }) => name === "reach")) ? { notes: { ...tabs["notes"], label: "ACKS-LIB.effectEditor.page.reach" } } : {};
  return {
    pages: pages.map((page) => ({ ...page, ...stand(page.id) })),
    tabs: Object.fromEntries(pages.map(({ id }) => [id, { ...tabs[id], ...named[id], ...stand(id) }])),
  };
}
