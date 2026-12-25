// @ts-check
/**
 * A saving throw as a named list of parts: what the roll adds, what the
 * target is lowered by, and the throw made from them. The system's own
 * `rollSave` posts a card and asks a dialog per call; a feature rolling for
 * several creatures at once composes the same parts here and posts one card.
 *
 * `saveSpec` is pure. It reads the creature's stored target, the roll's
 * bonuses the system adds (a character's modifier against magic and its
 * Wisdom modifier, only when the throw is against magic), the creature's
 * conditions through `rollMath("save", …)` the way the conditions' own
 * wrapper lowers the target, the steps the system's condition effects make to
 * the save modifier (`conditionSteps`, on every save, each part named by its effect: `stepLabel`), the `save` parts of the creature's records
 * (`roll-mods.mjs`, scoped against what the throw is made against), the
 * creature's defenses against the damage the throw resists (`defenses.mjs`,
 * only when the caller names the damage), and whatever the caller adds.
 * `saveThrow` rolls
 * the spec. It never takes states off the creature: the loss a failed save
 * costs is the caller's, through `loseStates` (`status-effects.mjs`), so one
 * place decides who is asked to write it.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { conditionNameKey, rollMath, subjectOf } from "./conditions.mjs";
import { saveKindOf } from "./actor-compat.mjs";
import { actorDefenses, defenseFigures, defenseSaveParts } from "./defenses.mjs";
import { CONDITION_STEP_KEYS, conditionSteps, ownSaveParts, saveModParts, stepLabel, sumSteps } from "./roll-mods.mjs";
import { attackDie, autoVerdict, naturalDecidedLine, naturalOf, rollThrow } from "./throws.mjs";
import { locOr, numOrNull } from "./util.mjs";
import { wordOf } from "./words.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { abilityMod, enteredScore } from "./actor-read.mjs";

/**
 * A creature as a throw reads it: the conditions' view of an actor and its stored saves, modifier and scores.
 * @typedef {import("./conditions.mjs").ActorLike & {system?: {saves?: Record<string, {value?: unknown} | undefined>, save?: {mod?: number}, scores?: {wis?: {mod?: number}}}}} Saver
 */

/** @typedef {{key: string, label: string, value: number | string, side: "roll"}} RollPart */

/** @typedef {{key: string, label: string, value: number, side: "target"}} TargetPart */

/** @typedef {{condition: string, value: number, when: string} | {label: string, value: number, when: "source" | "save" | "gate"} | {label: string, value: null, when: "defense", why?: string}} SavePending */

/** @typedef {{label: string, source: string, types: string[]}} SaveAuto */

/** @typedef {{sources?: object[], figures?: object}} SaveDefenses */

/**
 * What `saveSpec` takes beside the creature and the save.
 * @typedef {object} SaveOptions
 * @property {boolean} [magical]  true unless named: the throw is against magic, so a character's own modifier (less the steps its condition effects make, which join every save) and Wisdom modifier join the roll, and a monster's Wisdom modifier where a Judge entered the score
 * @property {boolean} [conditions]  true unless named: the creature's conditions lower the target, and the steps its condition effects make to the save modifier join the throw: a character's as roll parts, a non-character's as target parts
 * @property {number | string | null} [situational]  a figure for this one throw
 * @property {Array<{key: string, label: string, value: number | string | null | undefined} | null>} [parts]  the caller's parts on the roll
 * @property {import("./conditions.mjs").ConditionValues} [values]  the conditions' registered figures, in place of the world's
 * @property {{actor: object, token?: object} | null} [against]  what the throw is made against: the saver's scoped `save` parts (`roll-mods.mjs`) are settled against it
 * @property {object | null} [bearerToken]  the saver's token, read for an enemy test against `against.token`
 * @property {boolean} [rollMods]  the saver's records' `save` parts join the target; follows `conditions` unless named, so a caller that opts out of the one opts out of the other. A part narrowed to some saves (`saves`) is read against `save`, and one under a gate is tested through `partHolds`
 * @property {Iterable<string> | null} [circumstances]  the conditions catalogue's circumstance words this throw is made under (`fear`): a part of the saver's records narrowed to one (`when`) applies only where it is named, and one that also says `magical` only where this throw is against magic. Named by no caller yet, so such a part is `pending` and told, never added
 * @property {string} [occasion]  the occasion this throw is (a gate marked `occasion` holds only where the throw names its status)
 * @property {Array<{label: string, cite?: string, value: number, gate?: object, ifHas?: string[], saves?: string[], key?: string}> | null} [ownRows]  the rows of the spell's own save (rows marked `ownSave`: `{label, cite, value, gate, ifHas, saves}`), each tested for this saver (`ownSaveParts`): one that holds lowers the target, one that cannot be told is `pending`. Independent of `rollMods`
 * @property {{types?: Iterable<string>, extraordinary?: boolean | null, silver?: boolean} | null} [damage]  the damage the throw resists (`extraordinary` null or absent is a quality not stated, which a band waiting on it sends to `pending`): the saver's defenses (`defenses.mjs`) then join the throw, and the spec carries `auto`. Absent, the spec has no defense part and no `auto` key
 * @property {SaveDefenses | null} [defenses]  the defenses read and the resistance's figures, in place of the saver's own (`actorDefenses`) and the world's (`defenseFigures`)
 */

/**
 * The target side of a spec while it is built: the parts that lower the number to roll, what could not be told, and the shift they make.
 * @typedef {{targetParts: TargetPart[], pending: SavePending[], unpriced: string[], shift: number}} TargetSide
 */

/**
 * A finite number from a number or numeric text, else null.
 * @param {unknown} v
 * @returns {number | null}
 */
const figure = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * One formula term with an explicit sign, written as the system writes a modifier: `+ 2`, `- 1`, `+ 1d4`.
 * @param {number | string} value
 * @returns {string}
 */
function termOf(value) {
  const text = String(value).trim();
  const sign = text.startsWith("-") ? "-" : "+";
  return `${sign} ${text.replace(/^[+-]\s*/u, "")}`;
}

/**
 * The wording of one part's label.
 * @param {string} key
 * @returns {string}
 */
const word = (key) => wordOf(`${LANG_PREFIX}.saves.part.${key}`);

/**
 * An option's value, or the fallback where the option is not given (not where it is null).
 * @template T
 * @param {T | undefined} value
 * @param {T} fallback
 * @returns {T}
 */
const orDefault = (value, fallback) => (value === undefined ? fallback : value);

/**
 * The parts a roll adds, before the zero ones are left out: a character's modifier and Wisdom against magic, a monster's Wisdom where entered, a character's condition steps, the situational figure and the caller's parts.
 * @param {Saver} actor
 * @param {boolean} character
 * @param {ReturnType<typeof conditionSteps>["steps"]} steps
 * @param {SaveOptions} options
 * @returns {RollPart[]}
 */
function rollPartsOf(actor, character, steps, options) {
  const magical = orDefault(options.magical, true);
  /** @type {RollPart[]} */
  const rollParts = [];
  if (magical && character) {
    rollParts.push({ key: "saveMod", label: word("saveMod"), value: (actor.system?.save?.mod ?? 0) - sumSteps(steps), side: "roll" });
    rollParts.push({ key: "wis", label: word("wis"), value: actor.system?.scores?.wis?.mod ?? 0, side: "roll" });
  }
  // A monster's Wisdom joins a throw against magic only where a Judge entered the score; a blank is the default specimen, which has none.
  if (magical && !character && enteredScore(actor, "wis") !== null) {
    rollParts.push({ key: "wis", label: word("wis"), value: abilityMod(actor, "wis"), side: "roll" });
  }
  if (character) {
    for (const step of steps) rollParts.push({ key: step.condition, label: stepLabel(step.effect, step.condition, step.type), value: step.value, side: "roll" });
  }
  return [...rollParts, ...callerParts(options)];
}

/**
 * The parts the caller adds to the roll: the situational figure, then its own parts that carry a value.
 * @param {SaveOptions} options
 * @returns {RollPart[]}
 */
function callerParts(options) {
  const situational = orDefault(options.situational, null);
  /** @type {RollPart[]} */
  const out = [];
  if (situational !== null && String(situational).trim() !== "") {
    out.push({ key: "situational", label: word("situational"), value: situational, side: "roll" });
  }
  for (const part of options.parts ?? []) {
    if (part && part.value !== null && part.value !== undefined) out.push({ side: "roll", ...part, value: part.value });
  }
  return out;
}

/**
 * The roll's parts that add something, and the formula they make: the d20 throw's die, one signed term for the number parts, and each part that is not a number as written.
 * @param {RollPart[]} rollParts
 * @returns {{listed: RollPart[], formula: string}}
 */
function formulaOf(rollParts) {
  const listed = rollParts.filter((p) => figure(p.value) !== 0);
  const sum = listed.reduce((total, p) => total + (figure(p.value) ?? 0), 0);
  let formula = attackDie();
  if (sum !== 0) formula += ` ${termOf(sum)}`;
  for (const p of listed) if (figure(p.value) === null && String(p.value).trim()) formula += ` ${termOf(p.value)}`;
  return { listed, formula };
}

/**
 * Add the target parts a creature's conditions make: a non-character's condition steps, and the conditions' own math.
 * @param {TargetSide} side
 * @param {Saver} actor
 * @param {ReturnType<typeof conditionSteps>["steps"]} steps
 * @param {{character: boolean, kind: string, values: SaveOptions["values"]}} read  whether the saver is a character, the kind of save, and the registered figures
 */
function addConditionParts(side, actor, steps, { character, kind, values }) {
  if (!character) {
    for (const step of steps) {
      side.targetParts.push({ key: step.condition, label: stepLabel(step.effect, step.condition, step.type), value: step.value, side: "target" });
      side.shift += step.value;
    }
  }
  const subject = subjectOf(actor);
  if (subject?.statuses && [...subject.statuses].length) {
    const math = rollMath("save", subject, values, { save: kind });
    side.shift += math.total;
    side.pending = math.pending;
    side.unpriced = math.unpriced;
    for (const p of math.parts) {
      if (p.value) side.targetParts.push({ key: p.condition, label: locOr(conditionNameKey(p.condition), p.condition), value: p.value, side: "target" });
    }
  }
}

/**
 * Add target parts and pending rows a record's reader answered.
 * @param {TargetSide} side
 * @param {{parts: TargetPart[], pending: SavePending[]}} read
 */
function addRead(side, read) {
  for (const p of read.parts) {
    side.targetParts.push(p);
    side.shift += p.value;
  }
  side.pending = [...side.pending, ...read.pending];
}

/**
 * Add the saver's defenses against the damage the throw resists.
 * @param {TargetSide} side
 * @param {Saver} actor
 * @param {NonNullable<SaveOptions["damage"]>} damage
 * @param {SaveDefenses | null | undefined} defenses
 * @returns {SaveAuto | null} the success with no roll, where every type dealt is one the saver is immune to
 */
function addDefenseParts(side, actor, damage, defenses) {
  const made = defenseSaveParts(defenses?.sources ?? actorDefenses(actor), damage, defenses?.figures ?? defenseFigures(actor));
  addRead(side, /** @type {{parts: TargetPart[], pending: SavePending[]}} */ (made));
  return made.auto;
}

/**
 * The throw one creature makes against one saving-throw key, as parts.
 *
 * A part is `{key, label, value, side}`. A `roll` part's value is added to
 * the die; a `target` part's value is the figure that LOWERS the number to
 * roll, so a positive value helps the roller on either side. A roll's number
 * parts are summed into one signed term (`1d20 + 3`, the die being the d20
 * throw's: it explodes while the system's Exploding 20s is on); a part that is not a
 * number (`1d4`) is appended as written. A part of zero adds nothing and is
 * not listed.
 *
 * @param {Saver} actor
 * @param {string} save  the system's key for the throw
 * @param {SaveOptions} [options]
 * @returns {{save: string, kind: string, formula: string, baseTarget: number|null,
 *   target: number|null, parts: Array<RollPart | TargetPart>,
 *   pending: SavePending[], unpriced: string[],
 *   auto?: SaveAuto|null}}
 *   a condition's pending row names its `condition`; a record's names its `label`; a defense's has no figure
 *   (blank, or the Judge's case) and says so by `when: "defense"`. `auto` (only with `damage`) is a success with
 *   no roll: every type dealt is one the saver is immune to
 */
export function saveSpec(actor, save, options = {}) {
  const kind = saveKindOf(save);
  const stored = actor.system?.saves?.[save]?.value;
  const baseTarget = typeof stored === "number" && Number.isFinite(stored) ? stored : null;
  const character = actor.type === ACTOR_TYPE.character;
  const conditions = orDefault(options.conditions, true);
  // The steps the system's condition effects make to the save modifier reach every save, as core's roll lets
  // them; the rest of the modifier is the magical throw's alone. A character's modifier already holds
  // the steps, so they are named apart and taken out of it; a non-character's field has none of them.
  const steps = conditions ? conditionSteps(actor, CONDITION_STEP_KEYS.save).steps : [];
  const { listed, formula } = formulaOf(rollPartsOf(actor, character, steps, options));
  /** @type {TargetSide} */
  const side = { targetParts: [], pending: [], unpriced: [], shift: 0 };
  if (conditions) addConditionParts(side, actor, steps, { character, kind, values: options.values });
  if (orDefault(options.rollMods, conditions)) {
    const { against = null, bearerToken = null, occasion, circumstances = null } = options;
    addRead(side, saveModParts(actor, { against, bearerToken, save: kind, ...(occasion === undefined ? {} : { occasion }), circumstances, magical: orDefault(options.magical, true) }));
  }
  const ownRows = orDefault(options.ownRows, null);
  if (ownRows?.length) addRead(side, ownSaveParts(actor, ownRows, { save: kind, ctx: { token: orDefault(options.bearerToken, null), occasion: options.occasion } }));
  const damage = orDefault(options.damage, null);
  const auto = damage ? addDefenseParts(side, actor, damage, options.defenses) : null;
  return {
    save,
    kind,
    formula,
    baseTarget,
    target: baseTarget === null ? null : baseTarget - side.shift,
    parts: [...listed, ...side.targetParts],
    pending: side.pending,
    unpriced: side.unpriced,
    ...(damage ? { auto } : {}),
  };
}

/**
 * Whether a saving throw succeeds: the general rule's verdict on its natural die
 * first (RR p. 303: every saver takes both edges, the proficiency condition of
 * the introduction does not apply), the total against the target where the die
 * decides nothing. With no edge imported, or no `natural` (a card posted before
 * the die was kept), the total decides. The one reader of a save's verdict: the
 * throw (`saveThrow`) and the relays that recompute it on the GM's client.
 *
 * @param {{natural?: number|null, total?: number|null, target?: number|null}} read
 * @returns {boolean}
 */
export function saveSucceeds({ natural = null, total, target } = {}) {
  return autoVerdict(natural, { proficient: true }) ?? Number(total) >= Number(target);
}

/** @typedef {{total?: unknown, dice?: Array<{results?: Array<{result?: number}>}>}} RolledSave the Roll a save answers with */

/**
 * A saving throw the system rolled, read against the figure it was made on: the
 * natural die, the verdict (null where the roll or the figure is missing) and
 * the card line for a die that decided it (`naturalDecidedLine`).
 * @param {unknown} roll
 * @param {unknown} target
 * @returns {{natural: number|null, success: boolean|null, decided: string|null}}
 */
export function readSave(roll, target) {
  const rolled = /** @type {RolledSave|null|undefined} */ (roll) ?? null;
  const natural = naturalOf(rolled);
  const total = numOrNull(rolled?.total);
  const wanted = numOrNull(target);
  if (total === null || wanted === null) return { natural, success: null, decided: null };
  const success = saveSucceeds({ natural, total, target: wanted });
  return { natural, success, decided: naturalDecidedLine({ natural, total, target: wanted, success }) };
}

/**
 * Make the throw `saveSpec` describes, through the one roller (`rollThrow`).
 * With no target the creature has no throw to make: nothing is rolled and
 * `roll`, `natural`, `total` and `success` are null. The die's first face
 * (`natural`) is read first, as the general rule (`saveSucceeds`); a natural
 * between the edges lets a total at or above the target succeed.
 * A spec with `auto` is a success with nothing rolled: `roll`, `natural` and
 * `total` are null and `success` is true, with or without a target.
 *
 * @param {Saver} actor
 * @param {string} save
 * @param {SaveOptions & {roll?: ((formula: string) => Promise<{total?: number | string, dice?: Array<{results?: Array<{result?: number}>}>} | null | undefined>) | null}} [options]  `saveSpec`'s, and the roll in place of a Foundry `Roll`
 * @returns {Promise<{roll: object|null, natural: number|null, total: number|null, success: boolean|null} & ReturnType<typeof saveSpec>>}
 */
export async function saveThrow(actor, save, { roll = null, ...options } = {}) {
  const spec = saveSpec(actor, save, options);
  if (spec.auto) return { ...spec, roll: null, natural: null, total: null, success: true };
  if (spec.target === null) return { ...spec, roll: null, natural: null, total: null, success: null };
  /** @type {{roll: object | null, natural: number | null, total: number}} */
  let thrown;
  if (roll) {
    const made = await roll(spec.formula);
    thrown = { roll: made ?? null, natural: naturalOf(made ?? null), total: Number(made?.total) };
  } else {
    // The typed modifier (`situational`) is a term of the formula already.
    thrown = await rollThrow({ formula: spec.formula, asked: null });
  }
  return { ...spec, ...thrown, success: saveSucceeds({ natural: thrown.natural, total: thrown.total, target: spec.target }) };
}
