// @ts-check
/**
 * The printed figures the monster sheet's load readings and attribute
 * fields lean on, read from the Judge's own Monstrous Manual (MM ch. 3,
 * Normal Load and Attributes for Monsters): how far past its normal load a
 * creature can carry and the share of its speed it keeps there, the humanoids'
 * own ladder of the same, and the score a monster's attributes start at. They
 * are imported into the `monsters` registry document's `loadRule`,
 * `humanoidLoad` and `defaultScore` tables. The load rule is
 * stored on each monster actor (`load-rule-figure.mjs`), and `loadRule` reads
 * only that; the default score is read by a window that holds the document.
 * Nothing in source states one, and a figure that was not imported reads as
 * null.
 */
import { citeOf, expectTables, getDoc, hasDoc, inHand, isMissingRow } from "./tables.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { MODULE_ID } from "./constants.mjs";

/** The registry document the figures sit on. */
export const LOAD_DOC = "monsters";

/** The key under `flags["acks-extras"]` of a monster's stored load rule. */
export const MONSTER_LOAD_FLAG = "monsterLoad";

/** The table of `LOAD_DOC` the stored load rule is read from. */
export const LOAD_RULE_TABLE = "loadRule";

/** The table of `LOAD_DOC` the humanoids' own ladder is read from. */
export const HUMANOID_LOAD_TABLE = "humanoidLoad";

// Declared where it is read, so the import names the tables as outstanding
// whichever feature loads first. The ids are the tables below, written as
// literals because the producers gate reads this call from source.
expectTables(LOAD_DOC, ["loadRule", "humanoidLoad", "defaultScore"]);

/** @typedef {{maxMultiple?: unknown, speedShare?: unknown, score?: unknown}} LoadTable */
/** @typedef {{multiple: number | null, share: number | null}} LoadStep how far past the normal load a step reaches, null for no limit known, and the share of speed kept on it */

/**
 * One stored table of the document, or null where it is absent or unread.
 * @param {string} id
 * @returns {LoadTable | null}
 */
function tableOf(id) {
  if (!hasDoc(LOAD_DOC)) return null;
  const table = getDoc(LOAD_DOC).tables?.[id];
  return table && typeof table === "object" && !isMissingRow(table) ? table : null;
}

/**
 * The humanoids' ladder as its table holds it, or null unless every step is a
 * figure a load can follow: each reaching further than the one before, and
 * keeping less speed.
 * @returns {LoadStep[] | null}
 */
function humanoidSteps() {
  const table = /** @type {Record<string, unknown> | null} */ (tableOf(HUMANOID_LOAD_TABLE));
  if (!table) return null;
  const steps = [
    { multiple: 1 + Number(table["step1Extra"]), share: Number(table["step1Speed"]) },
    { multiple: Number(table["step2Multiple"]), share: Number(table["step2Speed"]) },
    { multiple: Number(table["step3Multiple"]), share: Number(table["step3Speed"]) },
  ];
  let last = { multiple: 1, share: 1 };
  for (const step of steps) {
    if (!(step.multiple > last.multiple && step.share < last.share && step.share > 0)) return null;
    last = step;
  }
  return steps;
}

/**
 * The load rule as the tables hold it: the multiple, the share, the humanoids'
 * ladder and the rule's page. Each figure is null where it was not imported or is no figure a load
 * can follow (a multiple at or below one, a share outside zero to one). Reads
 * the tables, so it is for a caller with them in hand.
 * @returns {{maxMultiple: number | null, speedShare: number | null, humanoid: LoadStep[] | null, cite: string | null}}
 */
export function loadFigureFromTables() {
  const rule = tableOf("loadRule");
  const multiple = Number(rule?.maxMultiple);
  const share = Number(rule?.speedShare);
  return {
    maxMultiple: Number.isFinite(multiple) && multiple > 1 ? multiple : null,
    speedShare: Number.isFinite(share) && share > 0 && share < 1 ? share : null,
    humanoid: humanoidSteps(),
    cite: hasDoc(LOAD_DOC) ? citeOf(LOAD_DOC, "loadRule") : null,
  };
}

/**
 * The load rule a monster actor stores, as the figure keeper wrote it, or an empty record where it stores none.
 * @param {{flags?: Record<string, unknown>} | null | undefined} actor
 * @returns {{maxMultiple?: unknown, speedShare?: unknown, humanoid?: unknown, cite?: unknown}}
 */
function storedLoad(actor) {
  const stored = /** @type {{[key: string]: unknown} | undefined} */ (actor?.flags?.[MODULE_ID])?.[MONSTER_LOAD_FLAG];
  return isRecord(stored) ? stored : {};
}

/**
 * @param {unknown} value
 * @returns {number | null} the value where it is a number, else null
 */
const numberOrNull = (value) => (typeof value === "number" ? value : null);

/**
 * Whether a monster carries by the humanoids' ladder: typed humanoid, or
 * beastman and not giant (MM p. 9: a beastman is one or the other).
 * @param {{flags?: Record<string, unknown>} | null | undefined} actor
 * @returns {boolean}
 */
export function carriesAsHumanoid(actor) {
  const extras = /** @type {{extras?: unknown} | undefined} */ (actor?.flags?.[MODULE_ID])?.extras;
  const types = isRecord(extras) ? extras["types"] : null;
  const has = new Set(Array.isArray(types) || types instanceof Set ? types : []);
  return has.has("humanoid") || (has.has("beastman") && !has.has("giant"));
}

/**
 * The load rule a monster stores, by its own type: `steps`, how far past its
 * normal load each step reaches and the share of speed it keeps there, and the
 * last step's two figures as `maxMultiple` and `speedShare`. The general rule is one
 * step; a humanoid's ladder is several (MM p. 13), and with none imported a
 * humanoid has no rule. Each figure is null where the actor stores none.
 * @param {{flags?: Record<string, unknown>} | null | undefined} actor
 * @returns {{maxMultiple: number | null, speedShare: number | null, steps: LoadStep[]}}
 */
export function loadRule(actor) {
  const { maxMultiple, speedShare, humanoid } = storedLoad(actor);
  const steps = carriesAsHumanoid(actor)
    ? (Array.isArray(humanoid) ? humanoid : []).filter(isRecord).map((step) => ({ multiple: numberOrNull(step["multiple"]), share: numberOrNull(step["share"]) }))
    : [{ multiple: numberOrNull(maxMultiple), share: numberOrNull(speedShare) }];
  const last = steps.at(-1);
  return { maxMultiple: last?.multiple ?? null, speedShare: last?.share ?? null, steps };
}

/**
 * The share of its speed a creature keeps under a load past its normal one:
 * the first step that reaches the load, else the last, which a maximum typed
 * on the creature can stand beyond. Null where no step states a share.
 * @param {number} stone
 * @param {number} normal
 * @param {LoadStep[]} steps
 * @returns {number | null}
 */
export function speedUnder(stone, normal, steps) {
  const step = steps.find(({ multiple }) => multiple === null || stone <= normal * multiple) ?? steps.at(-1);
  return step?.share ?? null;
}

/**
 * The score an attribute starts at, or null where it was not imported or is not
 * a whole figure above zero. Reads the table: a window holds the `monsters`
 * document before it asks.
 * @returns {number | null}
 */
export function defaultScore() {
  if (!inHand(LOAD_DOC, ["defaultScore"])) return null;
  const score = Number(tableOf("defaultScore")?.score);
  return Number.isInteger(score) && score > 0 ? score : null;
}

/**
 * The page the monster's stored load rule was read from, or null where it was not read from one.
 * @param {{flags?: Record<string, unknown>} | null | undefined} actor
 * @returns {string | null}
 */
export function loadRuleCite(actor) {
  const { cite } = storedLoad(actor);
  return typeof cite === "string" ? cite : null;
}

/**
 * Where a load stands against its normal load and its ceiling: the bar's fill
 * and tick as percentages and the tone, and the state a sheet names. The
 * ceiling is the creature's own maximum, else the imported multiple of its
 * normal load; with neither, a load past normal is encumbered and never
 * overloaded, and the bar scales to whichever of the two is larger.
 *
 * @param {object} o
 * @param {number} o.stone the load carried
 * @param {number} o.normal the normal load
 * @param {number|null} [o.max] the creature's own maximum load
 * @param {number|null} [o.maxMultiple] `loadRule().maxMultiple`
 * @returns {{ceiling: number|null, denom: number, state: string}}
 */
export function loadStanding({ stone, normal, max = null, maxMultiple = null }) {
  const ceiling = max ?? (maxMultiple != null ? normal * maxMultiple : null);
  const denom = (ceiling != null && ceiling > 0 ? ceiling : Math.max(stone, normal)) || 1;
  let state = "unencumbered";
  if (stone > normal) state = ceiling != null && stone > ceiling ? "overloaded" : "encumbered";
  return { ceiling, denom, state };
}
