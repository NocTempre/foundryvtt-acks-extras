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
import { conditionNameKey, ensureConditionsFor, rollMath, subjectOf } from "./conditions.mjs";
import { saveKindOf } from "./actor-compat.mjs";
import { actorDefenses, defenseFigures, defenseSaveParts } from "./defenses.mjs";
import { CONDITION_STEP_KEYS, conditionSteps, ownSaveParts, saveModParts, stepLabel, sumSteps } from "./roll-mods.mjs";
import { attackDie, autoVerdict, naturalOf, rollThrow } from "./throws.mjs";
import { locOr } from "./util.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { abilityMod, enteredScore } from "./actor-read.mjs";

/** A finite number from a number or numeric text, else null. */
const figure = (v) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string" || !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** One formula term with an explicit sign, written as the system writes a modifier: `+ 2`, `- 1`, `+ 1d4`. */
function termOf(value) {
  const text = String(value).trim();
  const sign = text.startsWith("-") ? "-" : "+";
  return `${sign} ${text.replace(/^[+-]\s*/, "")}`;
}

/** The wording of one part's label: the lang string, else the plain fallback. */
const word = (key, fallback) => locOr(`${LANG_PREFIX}.saves.part.${key}`, fallback);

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
 * @param {Actor} actor
 * @param {string} save  the system's key for the throw
 * @param {object} [options]
 * @param {boolean} [options.magical=true]  the throw is against magic: a character's own modifier (less the steps its condition effects make, which join every save) and Wisdom modifier join the roll, and a monster's Wisdom modifier where a Judge entered the score
 * @param {boolean} [options.conditions=true]  the creature's conditions lower the target, and the steps its condition effects make to the save modifier join the throw: a character's as roll parts, a non-character's as target parts
 * @param {number|string|null} [options.situational]  a figure for this one throw
 * @param {Array<{key: string, label: string, value: number|string}>} [options.parts]  the caller's parts on the roll
 * @param {object} [options.values]  the conditions' registered figures, in place of the world's
 * @param {{actor: object, token?: object}|null} [options.against]  what the throw is made against: the saver's scoped `save` parts (`roll-mods.mjs`) are settled against it
 * @param {object|null} [options.bearerToken]  the saver's token, read for an enemy test against `against.token`
 * @param {boolean} [options.rollMods=conditions]  the saver's records' `save` parts join the target; off with the conditions, so a caller that opts out of the one opts out of the other. A part narrowed to some saves (`saves`) is read against `save`, and one under a gate is tested through `partHolds`
 * @param {Iterable<string>|null} [options.circumstances]  the conditions catalogue's circumstance words this throw is made under (`fear`): a part of the saver's records narrowed to one (`when`) applies only where it is named, and one that also says `magical` only where this throw is against magic. Named by no caller yet, so such a part is `pending` and told, never added
 * @param {string} [options.occasion]  the occasion this throw is (a gate marked `occasion` holds only where the throw names its status)
 * @param {object[]} [options.ownRows]  the rows of the spell's own save (rows marked `ownSave`: `{label, cite, value, gate, ifHas, saves}`), each tested for this saver (`ownSaveParts`): one that holds lowers the target, one that cannot be told is `pending`. Independent of `rollMods`
 * @param {{types?: Iterable<string>, extraordinary?: boolean|null, silver?: boolean}|null} [options.damage]  the damage the throw resists (`extraordinary` null or absent is a quality not stated, which a band waiting on it sends to `pending`): the saver's defenses (`defenses.mjs`) then join the throw, and the spec carries `auto`. Absent, the spec has no defense part and no `auto` key
 * @param {{sources?: object[], figures?: object}} [options.defenses]  the defenses read and the resistance's figures, in place of the saver's own (`actorDefenses`) and the world's (`defenseFigures`)
 * @returns {{save: string, kind: string, formula: string, baseTarget: number|null,
 *   target: number|null, parts: Array<{key: string, label: string, value: number|string, side: "roll"|"target"}>,
 *   pending: Array<{condition: string, value: number, when: string}|{label: string, value: number, when: "source"|"save"|"gate"}|{label: string, value: null, when: "defense", why?: string}>, unpriced: string[],
 *   auto?: {label: string, source: string, types: string[]}|null}}
 *   a condition's pending row names its `condition`; a record's names its `label`; a defense's has no figure
 *   (blank, or the Judge's case) and says so by `when: "defense"`. `auto` (only with `damage`) is a success with
 *   no roll: every type dealt is one the saver is immune to
 */
export function saveSpec(
  actor,
  save,
  { magical = true, conditions = true, situational = null, parts = [], values, against = null, bearerToken = null, rollMods = conditions, damage = null, defenses = null, occasion, ownRows = null, circumstances = null } = {},
) {
  const kind = saveKindOf(save);
  const stored = actor?.system?.saves?.[save]?.value;
  const baseTarget = typeof stored === "number" && Number.isFinite(stored) ? stored : null;

  const character = actor?.type === ACTOR_TYPE.character;
  // The steps the system's condition effects make to the save modifier reach every save, as core's roll lets
  // them; the rest of the modifier is the magical throw's alone. A character's modifier already holds
  // the steps, so they are named apart and taken out of it; a non-character's field has none of them.
  const steps = conditions ? conditionSteps(actor, CONDITION_STEP_KEYS.save).steps : [];
  const stepTotal = sumSteps(steps);
  const rollParts = [];
  if (magical && character) {
    rollParts.push({ key: "saveMod", label: word("saveMod", "Save modifier"), value: (actor.system?.save?.mod ?? 0) - stepTotal, side: "roll" });
    rollParts.push({ key: "wis", label: word("wis", "Wisdom"), value: actor.system?.scores?.wis?.mod ?? 0, side: "roll" });
  }
  // A monster's Wisdom joins a throw against magic only where a Judge entered the score; a blank is the default specimen, which has none.
  if (magical && !character && enteredScore(actor, "wis") !== null) {
    rollParts.push({ key: "wis", label: word("wis", "Wisdom"), value: abilityMod(actor, "wis"), side: "roll" });
  }
  if (character) {
    for (const step of steps) rollParts.push({ key: step.condition, label: stepLabel(step.effect, step.condition, step.type), value: step.value, side: "roll" });
  }
  if (situational !== null && situational !== undefined && String(situational).trim() !== "") {
    rollParts.push({ key: "situational", label: word("situational", "Situational"), value: situational, side: "roll" });
  }
  for (const part of parts ?? []) {
    if (part && part.value !== null && part.value !== undefined) rollParts.push({ side: "roll", ...part });
  }
  const listed = rollParts.filter((p) => figure(p.value) !== 0);
  const sum = listed.reduce((total, p) => total + (figure(p.value) ?? 0), 0);
  let formula = attackDie();
  if (sum !== 0) formula += ` ${termOf(sum)}`;
  for (const p of listed) if (figure(p.value) === null && String(p.value).trim()) formula += ` ${termOf(p.value)}`;

  const targetParts = [];
  let pending = [];
  let unpriced = [];
  let shift = 0;
  if (conditions) {
    if (!character) {
      for (const step of steps) {
        targetParts.push({ key: step.condition, label: stepLabel(step.effect, step.condition, step.type), value: step.value, side: "target" });
        shift += step.value;
      }
    }
    const subject = subjectOf(actor);
    if (subject?.statuses && [...subject.statuses].length) {
      const math = rollMath("save", subject, values, { save: kind });
      shift += math.total;
      pending = math.pending;
      unpriced = math.unpriced;
      for (const p of math.parts) {
        if (p.value) targetParts.push({ key: p.condition, label: locOr(conditionNameKey(p.condition), p.condition), value: p.value, side: "target" });
      }
    }
  }
  if (rollMods) {
    const mods = saveModParts(actor, { against, bearerToken, save: kind, occasion, circumstances, magical });
    for (const p of mods.parts) {
      targetParts.push(p);
      shift += p.value;
    }
    pending = [...pending, ...mods.pending];
  }
  if (ownRows?.length) {
    const own = ownSaveParts(actor, ownRows, { save: kind, ctx: { token: bearerToken, occasion } });
    for (const p of own.parts) {
      targetParts.push(p);
      shift += p.value;
    }
    pending = [...pending, ...own.pending];
  }
  let auto;
  if (damage) {
    const made = defenseSaveParts(defenses?.sources ?? actorDefenses(actor), damage, defenses?.figures ?? defenseFigures());
    for (const p of made.parts) {
      targetParts.push(p);
      shift += p.value;
    }
    pending = [...pending, ...made.pending];
    auto = made.auto;
  }
  return {
    save,
    kind,
    formula,
    baseTarget,
    target: baseTarget === null ? null : baseTarget - shift,
    parts: [...listed, ...targetParts],
    pending,
    unpriced,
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
 * @param {{natural?: number|null, total: number|null, target: number|null}} read
 * @returns {boolean}
 */
export function saveSucceeds({ natural = null, total, target } = {}) {
  return autoVerdict(natural, { proficient: true }) ?? total >= target;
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
 * @param {Actor} actor
 * @param {string} save
 * @param {object} [options]  `saveSpec`'s, and
 * @param {(formula: string) => Promise<{total: number}>} [options.roll]  the roll, in place of a Foundry `Roll`
 * @returns {Promise<{roll: object|null, natural: number|null, total: number|null, success: boolean|null} & ReturnType<typeof saveSpec>>}
 */
export async function saveThrow(actor, save, { roll = null, ...options } = {}) {
  await ensureConditionsFor(actor);
  const spec = saveSpec(actor, save, options);
  if (spec.auto) return { ...spec, roll: null, natural: null, total: null, success: true };
  if (spec.target === null) return { ...spec, roll: null, natural: null, total: null, success: null };
  let thrown;
  if (roll) {
    const made = await roll(spec.formula);
    thrown = { roll: made, natural: naturalOf(made), total: Number(made?.total) };
  } else {
    thrown = await rollThrow({ formula: spec.formula });
  }
  return { ...spec, ...thrown, success: saveSucceeds({ natural: thrown.natural, total: thrown.total, target: spec.target }) };
}
