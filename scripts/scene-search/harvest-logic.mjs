// @ts-check
/**
 * A fallen creature's parts on plain data: which it has, what kind each is, who
 * may take one and how long that takes (MM 371-372). Foundry-free. Every figure
 * and name list is the imported `harvest` document's (`lib/harvest.mjs`),
 * passed in; with none imported a part has no time and waits for the Judge's.
 *
 * What the Judge sets on a part (`state.parts[<item id>]` of the body) stands in
 * place of what is worked out: its kind, its worth, its turns, that anyone may
 * take it, that it is ruined, that it is gone.
 */
import { holdsTrade } from "../lib/body-worth.mjs";
import { REFUSAL, SESSION_REFUSAL } from "./constants.mjs";

/** @typedef {{label: string, ruinedBy?: string, requires?: string}} Row */
/** @typedef {{parts?: Record<string, Row>|null, prerequisites?: Record<string, Row>|null, harvesting?: {freeParts?: string[], freeTurns?: number, perValue?: number, minTurns?: number}|null}} HarvestFigures */
/** @typedef {{kind?: string, value?: number, turns?: number, anyone?: boolean, ruined?: boolean, done?: boolean}} PartEdit */
/** @typedef {import("../lib/body-worth.mjs").BodyPart} BodyPart */
/** @typedef {{ranksOf: (name: string, narrow: string) => number, hasTools: boolean}} Member */
/** @typedef {{id: string, name: string, value: number|null, body?: BodyPart|null}} PartItem `body` how an everyday part (a pelt, meat, horns) is taken, null for a special component. */
/** @typedef {{id: string, name: string, kind: string, value: number|null, free: boolean, turns: number|null, anyone: boolean, ruined: boolean, done: boolean, requires: string[], ruinedBy: string, set: string[], body: BodyPart|null}} Part */

/** The part of a plan option after the body's key: `body:<id>#<item id>`. */
const PART_MARK = "#";

/**
 * The plan option a part is harvested under.
 * @param {string} key the body's entry key
 * @param {string} partId
 * @returns {string}
 */
export const partOption = (key, partId) => `${key}${PART_MARK}${partId}`;

/**
 * The body and the part a plan option names, or null where it names none.
 * @param {unknown} option
 * @returns {{key: string, partId: string}|null}
 */
export function partOfOption(option) {
  const [key, partId] = typeof option === "string" ? option.split(PART_MARK) : [];
  return key && partId ? { key, partId } : null;
}

/**
 * A printed name as one word to compare: letters only, lower case.
 * @type {(value: unknown) => string}
 */
const fold = (value) => (typeof value === "string" ? value : "").toLowerCase().replaceAll(/[^a-z]/gu, "");

/** How many letters two printed names must share to be the same: "external" and "exterior", "oozes" and "ooze". */
const STEM = 5;

/** @type {(a: string, b: string) => boolean} */
const sameStem = (a, b) => Boolean(a) && Boolean(b) && a.slice(0, Math.min(STEM, a.length, b.length)) === b.slice(0, Math.min(STEM, a.length, b.length));

/** The length under which an everyday word is matched whole. */
const SHORT_WORD = 4;

/** Everyday words for a part, by the stem of the kind they most often are. A first guess the Judge can change. */
const EVERYDAY = Object.freeze({
  appen: "antenna arm beak claw fang finger foot hand head horn leg mandible paw pincer snout spike spine stinger tail talon teeth tentacle tooth tongue trunk tusk wing",
  bones: "bone jaw rib skeleton skull shell",
  cover: "carapace feather fleece fur hair hide mane pelt scale skin wool",
  exter: "ear eye genital gill nose testicle",
  inter: "bile blood brain entrail gall gizzard gland heart intestine kidney liver lung sac spleen stomach venom vocal",
  remna: "ash dust ectoplasm essence ichor ooze residue slag slime",
});

/**
 * Is a word this everyday one, or one that opens with it ("feathers", "eyeball")? A short one has to be the word itself or its plural.
 * @type {(word: string, everyday: string) => boolean}
 */
const opensWith = (word, everyday) => (everyday.length < SHORT_WORD ? [everyday, `${everyday}s`].includes(word) : word.startsWith(everyday));

/**
 * The kind of part a name most likely is: a word its printed label gives as an
 * example, else an everyday word for it, else "" for the Judge to say.
 * @param {string} name
 * @param {Record<string, Row>} rows the imported kinds
 * @returns {string} a key of `rows`, or ""
 */
function kindOfPart(name, rows) {
  const words = name.toLowerCase().split(/[^a-z]+/u).filter((word) => word.length > 2);
  const entries = Object.entries(rows);
  const named = entries.find(([, row]) => {
    const examples = (/(?<=\()[^)]*/u.exec(row.label)?.[0] ?? "").toLowerCase().split(/[^a-z]+/u).filter((word) => word.length >= SHORT_WORD);
    return words.some((word) => examples.some((example) => word === example || word === `${example}s` || `${word}s` === example));
  });
  if (named) return named[0];
  const [stem] = Object.entries(EVERYDAY).find(([, list]) => list.split(" ").some((everyday) => words.some((word) => opensWith(word, everyday)))) ?? [];
  return entries.find(([, row]) => stem !== undefined && sameStem(fold(row.label), stem))?.[0] ?? "";
}

/**
 * The prerequisites printed for a creature of these types, each type's cell as printed.
 * @param {readonly string[]} types the creature's types
 * @param {Record<string, Row>} rows
 * @returns {string[]}
 */
const requirementsOf = (types, rows) => Object.values(rows).filter((row) => types.some((type) => sameStem(fold(row.label), fold(type)))).map((row) => row.requires ?? "").filter(Boolean);

/** @type {(value: unknown) => number|null} */
const positive = (value) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null);

/**
 * The turns a part takes: the open kinds' own, else a turn for each step of its
 * worth, a part of a step counting whole, and never under the printed least.
 * @param {{free: boolean, value: number|null}} part
 * @param {NonNullable<HarvestFigures["harvesting"]>} figures
 * @returns {number|null}
 */
function turnsOf({ free, value }, figures) {
  if (free) return positive(figures.freeTurns);
  const step = positive(figures.perValue);
  const least = positive(figures.minTurns);
  return step === null || least === null || value === null ? null : Math.max(least, Math.ceil(value / step));
}

/**
 * An everyday part of a body: its own turns and trades stand on its item, and
 * one that is not whole is worth what the page leaves of it.
 * @param {PartItem} item
 * @param {BodyPart} body
 * @param {PartEdit} edit
 * @returns {Part}
 */
function everydayPart(item, body, edit) {
  const ruined = edit.ruined === true;
  return {
    id: item.id, name: item.name, kind: edit.kind ?? "", value: edit.value ?? (ruined ? body.damagedGp : item.value), free: body.trades.length === 0, turns: edit.turns ?? body.turns,
    anyone: edit.anyone === true, ruined, done: edit.done === true, requires: body.trades.length > 0 ? [body.trades.join(", ")] : [], ruinedBy: "", set: Object.keys(edit), body,
  };
}

/**
 * What a part costs this member and brings them: a hand without the trade
 * takes longer over an everyday part and gets less of it (MM 368).
 * @param {Part} part
 * @param {Pick<Member, "ranksOf">|null} member
 * @returns {{turns: number|null, share: number}}
 */
export function takingOf({ turns, body, anyone }, member) {
  const clumsy = body?.untrained && !anyone && member && !holdsTrade(body.trades, member.ranksOf) ? body.untrained : null;
  return clumsy ? { turns: turns === null ? null : turns * clumsy.times, share: clumsy.share } : { turns, share: 1 };
}

/**
 * The parts of one body, the Judge's settings laid over what is worked out.
 * @param {object} input
 * @param {readonly PartItem[]} input.items the parts its sheet lists
 * @param {readonly string[]} input.types the creature's types
 * @param {Record<string, PartEdit>} input.edits by item id
 * @param {HarvestFigures} input.figures
 * @param {boolean} [input.spent] that this creature holds no special component, whatever its sheet lists
 * @returns {Part[]}
 */
export function partsOf({ items, types, edits, figures, spent = false }) {
  const kinds = figures.parts ?? {};
  const harvesting = figures.harvesting ?? {};
  const requires = requirementsOf(types, figures.prerequisites ?? {});
  return items.map((item) => {
    const edit = edits[item.id] ?? {};
    if (item.body) return everydayPart(item, item.body, edit);
    const kind = edit.kind ?? kindOfPart(item.name, kinds);
    const value = edit.value ?? item.value;
    const label = fold(kinds[kind]?.label);
    const free = (harvesting.freeParts ?? []).some((name) => sameStem(fold(name), label));
    return {
      id: item.id,
      name: item.name,
      kind,
      value,
      free,
      turns: edit.turns ?? turnsOf({ free, value }, harvesting),
      anyone: edit.anyone === true,
      ruined: edit.ruined ?? spent,
      done: edit.done === true,
      requires: free ? [] : requires,
      ruinedBy: kinds[kind]?.ruinedBy ?? "",
      set: Object.keys(edit),
      body: null,
    };
  });
}

/**
 * One printed prerequisite as what it asks: every alternative a name, the word a
 * bracket right after the name narrows it to, and its ranks. Where ranks may be
 * combined, the names add up to the one figure. A bracket after a figure is a
 * condition on the creature, which the Judge reads.
 * @param {string} cell
 * @returns {{combined: boolean, options: {name: string, narrow: string, ranks: number}[]}}
 */
function readRequirement(cell) {
  const combined = /combined/iu.test(cell);
  const options = cell
    .replaceAll(/\([^)]*combined[^)]*\)/giu, "")
    .split(/\s+and\/or\s+|,\s*or\s+|,\s*|\s+or\s+/u)
    .map((said) => /^(?<name>[^\d()]+)(?:\((?<narrow>[^)]*)\) ?)?(?<ranks>\d+)?(?: ?\([^)]*\))?$/u.exec(said.replaceAll(/\s+/gu, " ").trim())?.groups)
    .filter((read) => read !== undefined)
    .map((read) => ({ name: (read["name"] ?? "").trim(), narrow: read["narrow"] ?? "", ranks: Number(read["ranks"] ?? 1) }));
  return { combined, options };
}

/**
 * Whether a member meets any of a part's prerequisites.
 * @param {readonly string[]} cells as printed, any one of which will do
 * @param {(name: string, narrow: string) => number} ranksOf the member's ranks in a proficiency
 * @returns {boolean}
 */
function meetsRequirement(cells, ranksOf) {
  return cells.some((cell) => {
    const { combined, options } = readRequirement(cell);
    if (!combined) return options.some((option) => ranksOf(option.name, option.narrow) >= option.ranks);
    return options.length > 0 && options.reduce((sum, option) => sum + ranksOf(option.name, option.narrow), 0) >= Math.max(...options.map((option) => option.ranks));
  });
}

/**
 * Why a member may not take a part, or null when they may.
 * @param {Part|undefined} part
 * @param {Member} member
 * @returns {string|null} a `scene:` code
 */
export function partRefusal(part, { ranksOf, hasTools }) {
  if (!part) return SESSION_REFUSAL.UNKNOWN_ENTRY;
  if (part.done) return REFUSAL.ALREADY_FOUND;
  if (part.ruined && !part.body?.damagedGp) return REFUSAL.PART_RUINED;
  if (part.turns === null) return REFUSAL.NOT_IMPORTED;
  if (part.free || part.anyone) return null;
  if (part.body) {
    if (!part.body.untrained && !holdsTrade(part.body.trades, ranksOf)) return REFUSAL.PART_UNTRAINED;
    return part.body.tools && !hasTools ? REFUSAL.PART_TOOLS : null;
  }
  if (!meetsRequirement(part.requires, ranksOf)) return REFUSAL.PART_UNTRAINED;
  return hasTools ? null : REFUSAL.PART_TOOLS;
}

/** What each field of a part takes, from what a control holds; null clears the Judge's setting. */
const PART_FIELDS = Object.freeze({
  kind: (/** @type {unknown} */ value) => (typeof value === "string" && value ? value : null),
  value: (/** @type {unknown} */ value) => (value !== "" && Number(value) >= 0 ? Number(value) : null),
  turns: (/** @type {unknown} */ value) => (Number.isInteger(Number(value)) && Number(value) >= 1 ? Number(value) : null),
  anyone: (/** @type {unknown} */ value) => (value === true ? true : null),
  ruined: (/** @type {unknown} */ value) => (typeof value === "boolean" ? value : null),
  done: (/** @type {unknown} */ value) => (value === true ? true : null),
});

/**
 * The body's settings with one field of one part changed.
 * @param {Record<string, PartEdit>} edits
 * @param {string} partId
 * @param {string} field
 * @param {unknown} value
 * @returns {Record<string, PartEdit>|null} null for a field a part does not have
 */
export function withPartEdit(edits, partId, field, value) {
  if (!(field in PART_FIELDS)) return null;
  const read = PART_FIELDS[/** @type {keyof typeof PART_FIELDS} */ (field)](value);
  const { [field]: _old, ...rest } = /** @type {Record<string, unknown>} */ (edits[partId] ?? {});
  return { ...edits, [partId]: /** @type {PartEdit} */ (read === null ? rest : { ...rest, [field]: read }) };
}
