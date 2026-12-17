/* global foundry, game, Roll, ChatMessage, ui */
/**
 * The ability roller: the Rolls tab's buttons and, through roll-wrap.mjs, every
 * other route the game rolls an ability by.
 *
 * An ability's throws live in `flags["acks-extras"].extras.rolls` (core's item
 * holds one). `rollsOf()` is the only read — it folds core's singleton fields
 * in — and `writeRolls()` the only write. Targets resolve against the
 * CHARACTER (rank or level); a shared world item shows the ladder instead.
 */
import { MODULE_ID, FLAG_EXTRAS, ABILITY_TYPE } from "./constants.mjs";
import AbilityExtras from "./ability-extras.mjs";
import { slug, ATTRIBUTES, isMeasure, ITEM_TYPE, capabilityForId, satisfies, TIME_UNITS } from "../lib/vocab.mjs";
import { postSecretThrow } from "../lib/roll-audience.mjs";
import { cookbookId, byCookbookId, byCookbookIdAsync, itemCite, redrawOpen } from "../lib/library.mjs";
import { resolveStacking } from "../lib/typed-modifiers.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { throwResolution, recordParts, rollModsOf } from "../lib/roll-mods.mjs";
import { disguiseRule, disguiseThrowEntries } from "../lib/disguise-rule.mjs";
import { availableRollMods } from "../lib/spell-sources.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { hasCapability, rankOf } from "../lib/capabilities.mjs";
import { abilityMod, ladderLevel } from "../lib/actor-read.mjs";
import { countKey, escape as esc } from "../lib/util.mjs";
import { rollMath, subjectOf } from "../lib/conditions.mjs";
import { ruledOutCircumstances, wornCircumstances } from "../lib/actor-disguise.mjs";
import { auditLine, rollDetailsDialog, situationalLabel, skipDialogFor } from "../lib/roll-dialog.mjs";
import { autoVerdict, d20Natural, explodedD20, rollThrow } from "../lib/throws.mjs";
// The classes registry, not lib: lib cannot see the world's class documents,
// so it answers null for the `progression` kind a borrowed ladder uses.
import { resolveLevelOutcome, classDocuments } from "../classes/registry.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

/** The rank an ability item stands at on its actor (`lib/capabilities.mjs`), read by every consumer through the abilities api. */
export { rankOf };

/** The scales a target may be keyed on, for this actor holding this item. */
export function scalesFor(actor, item) {
  return {
    level: ladderLevel(actor),
    rank: rankOf(actor, item),
  };
}

/** The vocabulary key a proficiency-throw modifier is written against. */
const THROW_TARGET = "proficiencyThrow";

/** Does `forWhat` name this ability? Splits the "A and B" the books write. */
const namesActivity = (forWhat, wanted) =>
  String(forWhat)
    .split(/\s*(?:[,&/]|\band\b|\bor\b)\s*/i)
    .some((part) => slug(part) === wanted);

/** The page an imported item's own stamp names, or the empty string: the citation a figure's tooltip points at. */
export const citeOf = itemCite;

/** An ability as the `{id, provides}` a capability test reasons over. */
const refOf = (item) => ({ id: cookbookId(item) || null, provides: item?.getFlag?.(MODULE_ID, FLAG_EXTRAS)?.provides ?? [] });

/** The capabilities an ability provides, its own id's included, folded. */
const capsOf = (ref) => [...(ref.id ? [capabilityForId(ref.id)] : []), ...ref.provides.map((p) => String(p).toLowerCase())];

/**
 * The handle a spell record's `rollKey` is tested against: the throw's own key,
 * or the `roll<index>` that stands for a keyless one (`keyOf`). Undefined where
 * the caller names no throw, which sends every part scoped to a throw to pending.
 */
function handleOf(item, roll) {
  if (!roll) return undefined;
  if (roll.key) return roll.key;
  const index = rollsOf(item).indexOf(roll);
  return index !== -1 ? `roll${index}` : undefined;
}

/** What `throwResolution` answers for a bearer with no record on a throw. */
const noRecord = () => ({ outcome: "throw", add: [], total: 0, set: null, auto: null, bar: null, dropped: [], pending: [] });

/**
 * What a bearer's spell records do to one throw: `throwResolution` over the
 * throw parts that name this ability, read live at the roll, so a part is gone
 * the moment its record ends. A `set` figure is read as the throw's own type
 * orients it (`below` makes the higher target the better). `circumstances` are
 * the words the throw is made under, which release the parts that wait on one.
 * The Disguise figures a Judge imported (`disguiseThrowEntries`) join the actor's
 * records; a part that names `kw:disguise` reaches no other ability's throw.
 */
function recordThrow(actor, item, roll, { circumstances = null } = {}) {
  if (!actor || !item) return noRecord();
  return throwResolution(actor, { subject: refOf(item), rollKey: handleOf(item, roll), rollType: roll?.rollType || "above", circumstances, entries: [...rollModsOf(actor), ...disguiseThrowEntries(disguiseRule(actor))] });
}

/** A record's part as the `{label, cite, value}` a surface prints: the spell's name, its page and its figure. */
const spoken = (p) => ({ label: p.spell, cite: p.cite ?? "", value: p.value });

/**
 * What a verdict tells of its records, or null where no record touched the
 * throw: the part that made it automatic, the target a part set, the parts that
 * were added, those that yielded (each naming what it yielded to) and those that
 * could not be told (each with its figure, null where it has none, and `when`
 * where it waits on a circumstance a throw can name, `bar` where it would bar
 * the throw). An added part that waited on a circumstance carries it as `when`;
 * a part that bars the throw is `bar`, present only then.
 */
function recordNote(record, { set = record.set, added = record.add, yielded = [] } = {}) {
  const note = {
    auto: record.auto ? spoken(record.auto) : null,
    set: set ? spoken(set) : null,
    added: added.map((p) => ({ ...spoken(p), ...(p.when ? { when: String(p.when) } : {}) })),
    dropped: [...record.dropped.map((p) => ({ ...spoken(p), set: p.mode === "set", yieldsTo: p.yieldsTo })), ...yielded],
    pending: record.pending.map((p) => ({
      label: p.label,
      value: p.value ?? null,
      ...(p.why === "narrow" && p.part?.when ? { when: String(p.part.when) } : {}),
      ...(p.part?.mode === "bar" ? { bar: true } : {}),
    })),
    ...(record.bar ? { bar: spoken(record.bar) } : {}),
  };
  return note.auto || note.set || note.bar || note.added.length || note.dropped.length || note.pending.length ? note : null;
}

/**
 * The `modifies` rows of the character's abilities that act on a subject's
 * proficiency throw, after stacking.
 *
 * A row acts when its `target` is the proficiency throw, it is the holder's own
 * and additive, one of its `refs` names a capability the subject provides, and
 * every `ifHas` is held by the character. Two rows whose abilities provide one
 * capability, or that name each other in `notStacksWith`, do not stack: the
 * larger applies. A row scoped by `appliesToRoll` applies to that throw alone.
 *
 * @param {Actor} actor
 * @param {{id: string|null, provides: string[]}} subject what is being thrown: an
 *   ability's own reference, or the capability an Adventuring figure stands for
 * @param {object} [opts]
 * @param {object} [opts.roll] the throw being resolved
 * @param {boolean} [opts.unskilled] the subject is a figure the character holds
 *   no skill for: a row whose `ifHas` needs the subject itself is left out
 * @returns {{kept: Array<{label: string, value: number, cite: string, itemId: string}>,
 *   dropped: Array<{label: string, value: number, yieldsTo: string}>}}
 */
export function modifiesParts(actor, subject, { roll = null, unskilled = false } = {}) {
  const resolve = globalThis.acksExtras?.lib?.resolveLevelValue;
  const candidates = [];
  const seen = new Set();
  for (const other of actor?.items ?? []) {
    if (other.type !== ITEM_TYPE.ability) continue;
    const name = slug(other.name);
    if (seen.has(name)) continue;
    seen.add(name);
    const extras = other.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {};
    const ref = refOf(other);
    for (const effect of extras.effects ?? []) {
      if (effect?.type !== "modifies" || effect.target !== THROW_TARGET) continue;
      if ((effect.appliesTo ?? "self") !== "self") continue;
      if (effect.mode && effect.mode !== "add") continue;
      if ((effect.refs ?? []).every((token) => !satisfies([subject], token))) continue;
      const needs = effect.ifHas ?? [];
      if (unskilled && needs.some((token) => satisfies([subject], token))) continue;
      if (needs.some((token) => !hasCapability(actor, token))) continue;
      const scoped = String(effect.appliesToRoll ?? "");
      if (scoped && roll?.key !== scoped) continue;
      const scales = scalesFor(actor, other);
      const value = resolve ? resolve(effect.value, scales.level, scales) : (effect.value?.flat ?? null);
      if (typeof value !== "number" || !value) continue;
      candidates.push({
        label: other.name,
        value,
        cite: citeOf(other),
        itemId: other.id,
        ref,
        caps: capsOf(ref),
        stacksWith: effect.stacksWith ?? [],
        notStacksWith: effect.notStacksWith ?? [],
      });
    }
  }
  const { kept, dropped } = resolveStacking(candidates);
  return {
    kept: kept.map(({ label, value, cite, itemId }) => ({ label, value, cite, itemId })),
    dropped: dropped.map(({ label, value, yieldsTo }) => ({ label, value, yieldsTo })),
  };
}

/**
 * What this character's other abilities do to THIS ability's throws: the
 * proficiency-throw modifiers naming it in `forWhat`, and the `modifies` rows
 * naming a capability it provides (`modifiesParts`). Each ability counts once
 * (a second copy is rank, RR §III.3); one scoped by `appliesToRoll` applies to
 * that throw alone; a conditioned one naming no throw is returned in `pending`,
 * unapplied. See docs/abilities/DECISIONS.md, "A modifier must name what it
 * modifies, and may name the throw".
 *
 * A third source is the character's spell records (`recordThrow`): the bonuses
 * they add, resolved among themselves, join `bonus` and `parts`, each part
 * named for its spell with its page. The `set` and `auto` of a record are not
 * a bonus and belong to `throwOutcome`.
 *
 * @param {object} [roll] the throw being resolved; omit for the ability's
 *   unscoped total
 * @param {object} [opts]
 * @param {object} [opts.record] `throwResolution`'s answer for this throw, when the caller already holds it
 * @returns {{bonus: number, pending: Array<{name: string, amount: number, condition: string}>,
 *   parts: Array<{label: string, value: number, cite: string, itemId: string|null}>}}
 *   `parts` itemizes `bonus`, one entry per ability or spell record that contributed
 */
export function throwModifiers(actor, item, roll = null, { record = null } = {}) {
  const out = { bonus: 0, pending: [], parts: [] };
  if (!actor || !item) return out;
  const mine = slug(item.name);
  const resolve = globalThis.acksExtras?.lib?.resolveLevelValue;

  const seen = new Set();
  for (const other of actor.items ?? []) {
    if (other.type !== item.type) continue;
    const name = slug(other.name);
    if (seen.has(name)) continue;
    seen.add(name);

    for (const effect of other.getFlag(MODULE_ID, FLAG_EXTRAS)?.effects ?? []) {
      if (effect?.type !== "modifier" || effect.target !== THROW_TARGET) continue;
      // A penalty imposed on the ability's victims is not its holder's.
      if ((effect.appliesTo ?? "self") !== "self") continue;
      if (effect.mode && effect.mode !== "add") continue;
      // `forWhat` may name several activities; any member matching is a match.
      if (!effect.forWhat || !namesActivity(effect.forWhat, mine)) continue;

      const scales = scalesFor(actor, other);
      const amount = resolve ? resolve(effect.value, scales.level, scales) : (effect.value?.flat ?? null);
      if (typeof amount !== "number" || !amount) continue;

      const scoped = String(effect.appliesToRoll ?? "");
      if (scoped) {
        // Named a throw: it applies to that one and to no other.
        if (roll && roll.key === scoped) {
          out.bonus += amount;
          out.parts.push({ label: other.name, value: amount, cite: citeOf(other), itemId: other.id });
        }
        continue;
      }
      if (effect.condition) out.pending.push({ name: other.name, amount, condition: effect.condition });
      else {
        out.bonus += amount;
        out.parts.push({ label: other.name, value: amount, cite: citeOf(other), itemId: other.id });
      }
    }
  }

  for (const part of modifiesParts(actor, refOf(item), { roll }).kept) {
    out.bonus += part.value;
    out.parts.push(part);
  }
  for (const part of (record ?? recordThrow(actor, item, roll)).add) {
    out.bonus += part.value;
    out.parts.push({ ...spoken(part), itemId: null });
  }
  return out;
}

/** A number with its sign always shown. Its text lands in roll formulas, so a negative keeps the ASCII hyphen; lib's `signed` writes U+2212, which a formula cannot parse. */
const signed = (n) => `${n >= 0 ? "+" : ""}${n}`;

/**
 * Is this throw a MEASURE — dice with nothing to beat? The one predicate every
 * surface asks; a measure and an unresolved target both carry a null target.
 */
export const measures = (roll) => isMeasure(roll?.rollType);

/**
 * What a throw is called when it has no label of its own: the unnamed-throw
 * wording, or the unnamed-measure wording for a measure.
 */
export const labelOf = (roll) =>
  roll?.label || game.i18n.localize(measures(roll) ? "ACKS-ABILITIES.roll.unnamedMeasure" : "ACKS-ABILITIES.roll.unnamed");

/**
 * The label each of one item's throws takes on a row, in order: its own label
 * or the fallback (`labelOf`), and where two or more of the item's throws would
 * read alike, each of those adds its target, so the rows can be told apart. A
 * throw whose target text is blank keeps its plain label. The throw's label on
 * the item sheet is the override that ends the collision.
 *
 * @param {object[]} rolls the item's throws
 * @param {(roll: object, index: number) => string} targetText how a throw's target reads on a control
 * @returns {string[]} one label per throw
 */
export function rollLabels(rolls, targetText) {
  const labels = rolls.map((r) => labelOf(r));
  return labels.map((label, i) => {
    if (labels.indexOf(label) === labels.lastIndexOf(label)) return label;
    const target = targetText(rolls[i], i);
    return target ? game.i18n.format("ACKS-ABILITIES.roll.labelTarget", { label, target }) : label;
  });
}

/**
 * What an ability score contributes to this throw — its modifier times
 * `times` — or null when the throw declares no score or there is no character.
 *
 * @param {object} roll the throw
 * @param {Actor} actor the character holding it
 * @returns {{key: string, label: string, times: number, mod: number, bonus: number}|null}
 */
export function scoreTerm(roll, actor) {
  const key = roll?.score?.key;
  if (!key || !actor) return null;
  const mod = abilityMod(actor, key);
  const raw = Number(roll.score.times ?? 1);
  // A blank multiplier reads as once, never as zero.
  const times = Number.isFinite(raw) ? raw : 1;
  return { key, label: ATTRIBUTES[key]?.label ?? key.toUpperCase(), times, mod, bonus: mod * times };
}

/**
 * Does a throw's score term move its target? Not on an exact-match throw or a
 * measure, where the term is stated rather than applied. Every surface that
 * prints the term asks here.
 */
export const scoreApplies = (roll) => {
  const type = roll?.rollType || "above";
  return type !== "result" && type !== "measure";
};

/**
 * A score term as one line — "WIL +2", or "WIL +2 × 4 = +8" when multiplied —
 * written as the modifier, not the target it moved. Given a throw the term does
 * not move, the line says where it lands instead: in a measure's result, or
 * nowhere on an exact-match throw.
 */
export function scoreText(term, roll = null) {
  const written = scoreWritten(term);
  if (!written || !roll || scoreApplies(roll)) return written;
  const key = measures(roll) ? "ACKS-ABILITIES.roll.scoreInResult" : "ACKS-ABILITIES.roll.scoreUnapplied";
  return game.i18n.format(key, { term: written });
}

/** The term as the modifier it is written as, with no claim about the target. */
function scoreWritten(term) {
  if (!term) return "";
  const where = { score: term.label, mod: signed(term.mod) };
  return term.times === 1
    ? game.i18n.format("ACKS-ABILITIES.roll.scoreTerm", where)
    : game.i18n.format("ACKS-ABILITIES.roll.scoreTermTimes", { ...where, times: term.times, total: signed(term.bonus) });
}

/**
 * What a throw comes to for this character — the whole verdict, read at the
 * roll's own `scale` and resolved through the classes registry (which completes
 * the `progression` kind lib cannot see).
 *
 * @param {object} [opts]
 * A spell record on the character acts here, the one place every surface reads:
 * a record's `auto` answers "auto" with no roll, a `set` target is the figure
 * the throw is rolled against (the better of two by the throw's type, and
 * nothing else is added to it but the character's conditions), and a record's
 * bonuses join `parts`. `record` on the answer names what each did.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.conditions=true] fold the character's conditions into
 *   the target; false leaves them out, for a caller whose own roll applies them
 * @param {boolean} [opts.records=true] read the character's spell records; false answers the character's own throw, as a printed sheet and its check do
 * @param {string[]|null} [opts.circumstances] the circumstance words the throw is made under (a part of a record that waits on one applies only where it is named). Left out, they are the actor's worn mask's (`wornCircumstances`); an array, empty included, or null is used as given, so such a part is told in `record.pending` and never applied
 * @param {number|null} [opts.level] read the target at this level, not the character's (a granted proficiency's `atLevel`)
 * @param {{spell: string, cite: string, value: number|null}|null} [opts.grant] a granted proficiency's set target,
 *   which competes with a record's own `set`; a null `value` is a blank figure and leaves the target unresolved
 * @returns {{outcome: string, target: number|null, text: string,
 *   parts?: Array<{kind: string, label: string, value: number, cite: string}>,
 *   record?: {auto: object|null, set: object|null, added: object[], dropped: object[], pending: object[], bar?: object}}
 *   `outcome` is "throw" (roll against `target`), "auto" (no roll — it happens)
 *   or "none" (not available to this character yet); `text` is the printed cell.
 *   `parts` itemizes what moved the target, one entry per ability, spell, score and
 *   conditions source, and is present on a throw. `record` is present only where a spell touched it.
 */
export function throwOutcome(roll, actor, item, { conditions = true, level = null, grant = null, records = true, circumstances } = {}) {
  const none = (target = null, text = "") => ({ outcome: "throw", target, text });
  // A measure has no target, whatever the target fields still hold.
  if (measures(roll)) return none();
  const record = records ? recordThrow(actor, item, roll, { circumstances: circumstances === undefined ? wornCircumstances(actor) : circumstances }) : noRecord();
  if (record.auto) return { outcome: "auto", target: null, text: "", record: recordNote(record) };
  const set = betterTarget(roll?.rollType || "above", [grant, record.set]);
  if (set) {
    const standing = conditions && actor ? conditionParts(actor) : [];
    const to = set.cite ? `${set.spell} (${set.cite})` : set.spell;
    const yielded = [
      ...record.add.map((p) => ({ ...spoken(p), yieldsTo: to })),
      ...[grant, record.set].filter((p) => p && p !== set).map((p) => ({ ...spoken(p), set: true, yieldsTo: to })),
    ];
    return {
      outcome: "throw",
      target: set.value == null ? null : withModifiers(Number(set.value), roll, standing),
      text: "",
      parts: itemized(standing),
      record: recordNote(record, { set, added: [], yielded }),
    };
  }
  const target = roll?.target;
  const scales = scalesFor(actor, item);
  if (level != null) scales.level = level;
  const at = scales[roll?.scale || "level"];
  // A scale nothing here supplies (Arcane Value, Hit Dice): a flat target still
  // answers; a ladder does not, and the sheet shows it whole.
  if (at == null) return none((target?.kind ?? "flat") === "flat" ? (target?.flat ?? null) : null);

  let verdict;
  try {
    verdict = resolveLevelOutcome(target, at, scales);
  } catch (error) {
    console.error(`${MODULE_ID} | could not resolve a throw's target`, error);
    return none(target?.flat ?? null);
  }
  if (verdict.outcome !== "throw") return verdict;
  const parts = typeof verdict.target === "number" ? targetModifiers(roll, actor, item, { conditions, record }) : [];
  const note = recordNote(record);
  return { ...verdict, target: withModifiers(verdict.target, roll, parts), parts: itemized(parts), ...(note ? { record: note } : {}) };
}

/**
 * The target among `sets` the throw takes: the better figure by the throw's
 * type (the lower for "above" and an exact match, the higher for "below"), or
 * the first with no figure where none has one, or null with nothing to choose.
 */
function betterTarget(type, sets) {
  const live = sets.filter(Boolean);
  const figured = live.filter((p) => p.value != null && Number.isFinite(Number(p.value)));
  if (!figured.length) return live[0] ?? null;
  return figured.reduce((best, p) => ((type === "below" ? Number(p.value) > Number(best.value) : Number(p.value) < Number(best.value)) ? p : best));
}

/** What a character's conditions do to a proficiency throw, as the one part they make, or none. */
function conditionParts(actor) {
  const value = rollMath("throw", subjectOf(actor)).total;
  return value ? [{ kind: "conditions", label: "", value }] : [];
}

/**
 * A throw's standing bonuses with the abilities' share broken out by ability:
 * one entry per source that moved the target, `kind` "abilities", "score" or
 * "conditions", `label` the ability's or the score's name (blank for
 * conditions) and `cite` the page an ability's import names.
 */
function itemized(parts) {
  return parts.flatMap((part) =>
    part.kind === "abilities" && part.parts?.length
      ? part.parts.map(({ label, value, cite }) => ({ kind: "abilities", label, value, cite }))
      : [{ kind: part.kind, label: part.label, value: part.value, cite: "" }],
  );
}

/**
 * How a throw READS on a control — "15+", "3-", "12", a measure's dice, the
 * cell a lettered rung prints, or "—" when nothing resolved.
 *
 * The one place this string is built, for every surface that shows it (the
 * Rolls tab, the expanded row's tag strip, Favorites, the cycle control's
 * tooltip). `records: false` reads the character's own throw, with no spell record on it.
 */
export function throwText(roll, actor, item, { records = true } = {}) {
  if (measures(roll)) return roll?.formula || "1d20";
  return readText(roll, throwOutcome(roll, actor, item, { records }));
}

/** A verdict as the cell a control prints: the target with its sign, the table's cell, "auto", or "—". */
function readText(roll, { outcome, target, text }) {
  if (outcome !== "throw") return text || (outcome === "auto" ? game.i18n.localize("ACKS-ABILITIES.roll.autoShort") : "—");
  if (target == null) return text || "—";
  const type = roll?.rollType || "above";
  return `${target}${type === "below" ? "-" : type === "result" ? "" : "+"}`;
}

/**
 * Resolve a roll's target number, or null when it cannot be known here — the
 * number half of `throwOutcome`. An automatic or unavailable rung has none.
 * `records: false` reads the character's own throw, with no spell record on it.
 */
export const targetOf = (roll, actor, item, { records = true } = {}) => throwOutcome(roll, actor, item, { records }).target;

/**
 * The standing bonuses a throw's target carries, one entry per source that
 * contributes: other abilities' modifiers (`abilities`), the throw's score term
 * (`score`, labelled with the score's name) and what the character's
 * conditions do to a proficiency throw (`conditions`). The one place the three
 * are read, so the number a surface shows and the parts it itemizes agree.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.conditions=true] false leaves the conditions source out
 * @param {object} [opts.record] `throwResolution`'s answer for this throw, when the caller already holds it
 * @returns {Array<{kind: "abilities"|"score"|"conditions", label: string, value: number}>}
 *   sources that come to nothing are left out; `[]` with no character
 */
export function targetModifiers(roll, actor, item, { conditions = true, record = null } = {}) {
  if (!actor) return [];
  const term = scoreTerm(roll, actor);
  const mods = throwModifiers(actor, item, roll, { record });
  return [
    { kind: "abilities", label: "", value: mods.bonus, parts: mods.parts },
    { kind: "score", label: term?.label ?? "", value: term?.bonus ?? 0 },
    ...(conditions ? conditionParts(actor) : []),
  ].filter((part) => part.value);
}

/** The sum of a throw's standing bonuses. */
const modifierTotal = (parts) => parts.reduce((sum, part) => sum + part.value, 0);

/**
 * A resolved target with the character's standing bonuses folded in
 * (`targetModifiers`, already read by the caller). A bonus lowers an "above"
 * target and raises a "below" one; an exact-match throw takes neither. Applied
 * here, once, so every surface reads the same number.
 */
function withModifiers(target, roll, parts) {
  if (typeof target !== "number") return target;
  const bonus = modifierTotal(parts);
  if (!bonus) return target;
  const type = roll?.rollType || "above";
  if (type === "result") return target;
  return type === "below" ? target + bonus : target - bonus;
}

/**
 * Every roll an ability offers: the read path. Folds core's singleton fields
 * in when this module's store is empty; core's schema defaults (`1d20`,
 * target 0) are not a roll.
 *
 * @param {Item} item
 * @returns {object[]} rolls in presentation order (possibly empty)
 */
export function rollsOf(item) {
  const stored = item?.getFlag(MODULE_ID, "extras")?.rolls ?? [];
  if (stored.length) return stored;

  const s = item?.system ?? {};
  const hasTarget = Number(s.rollTarget ?? 0) !== 0;
  const hasFormula = Boolean(s.roll) && s.roll !== "1d20";
  if (!hasTarget && !hasFormula) return [];

  return [
    {
      key: "primary",
      label: "",
      formula: s.roll || "1d20",
      rollType: s.rollType || "above",
      target: { kind: "flat", flat: Number(s.rollTarget ?? 0) },
      scale: "level",
      condition: "",
    },
  ];
}

/**
 * The handle a roll answers to: its stored key, or `roll<index>` when it has
 * none. The one rule every lookup uses — never gate a lookup on the stored key
 * alone.
 */
export const keyOf = (roll, index) => roll?.key || `roll${index}`;

/** `base`, suffixed until nothing in `taken` holds it. */
function uniqueKey(base, taken) {
  let key = base;
  for (let n = 2; taken.has(key); n++) key = `${base}${n}`;
  taken.add(key);
  return key;
}

/**
 * Give every roll a unique key. An existing key is never rewritten (macros and
 * importing modules hold it), and all existing keys are claimed before blank
 * ones are filled from labels.
 */
function settleKeys(rolls) {
  const settled = rolls.map((roll) => ({ ...roll }));
  const taken = new Set();
  for (const roll of settled) if (roll.key) roll.key = uniqueKey(roll.key, taken);
  settled.forEach((roll, i) => {
    if (!roll.key) roll.key = uniqueKey(slug(roll.label) || `roll${i}`, taken);
  });
  return settled;
}

/**
 * The key of the throw a bare roll reaches — the stored default, or the first.
 * A stored key naming no current throw (deleted, or re-imported away) reads as
 * the first; it is resolved on read, never repaired on write.
 */
export function defaultKeyOf(item) {
  const rolls = rollsOf(item);
  if (!rolls.length) return null;
  const stored = item?.getFlag(MODULE_ID, FLAG_EXTRAS)?.defaultRoll || "";
  const found = rolls.findIndex((r, i) => keyOf(r, i) === stored);
  return found !== -1 ? stored : keyOf(rolls[0], 0);
}

/** Make one throw the ability's default. Writes the key, never the index, so a reorder cannot move it. */
export async function setDefaultKey(item, key) {
  const raw = foundry.utils.deepClone(item.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {});
  raw.defaultRoll = String(key ?? "");
  await item.update({ [`flags.${MODULE_ID}.${FLAG_EXTRAS}`]: AbilityExtras.normalize(raw) });
  return raw.defaultRoll;
}

/** The throw AFTER the current default, wrapping — what the cycle control steps to. */
export function nextKeyAfter(item, key) {
  const rolls = rollsOf(item);
  if (rolls.length < 2) return null;
  const keys = rolls.map((r, i) => keyOf(r, i));
  const at = keys.indexOf(key);
  return keys[(at + 1) % keys.length];
}

/** A new, empty roll — what "add a roll" puts in the list. */
export const blankRoll = () => ({
  key: "",
  label: "",
  formula: "1d20",
  rollType: "above",
  target: { kind: "flat", flat: null },
  scale: "level",
  score: { key: "", times: 1 },
  condition: "",
  secrecy: "",
  duration: { amount: null, unit: "" },
  note: "",
});

/** Every roll, as a detached copy safe to mutate and hand back to writeRolls. */
export const readRolls = (item) => foundry.utils.deepClone(rollsOf(item));

/**
 * Persist an ability's rolls: the write path. Settles keys first. An emptied
 * list also resets core's singleton roll fields to their schema initials, or
 * rollsOf() would fold the deleted throw back in.
 */
export async function writeRolls(item, rolls) {
  const settled = settleKeys(rolls);
  const raw = foundry.utils.deepClone(item.getFlag(MODULE_ID, FLAG_EXTRAS) ?? {});
  raw.rolls = settled;
  let cleaned;
  try {
    cleaned = AbilityExtras.normalize(raw);
  } catch (error) {
    console.error(`${MODULE_ID} | roll normalization failed; saving as-is`, error);
    cleaned = raw;
  }
  const update = { [`flags.${MODULE_ID}.${FLAG_EXTRAS}`]: cleaned };
  if (!settled.length) {
    update["system.roll"] = "1d20";
    update["system.rollTarget"] = 0;
  }
  await item.update(update);
  return cleaned.rolls;
}

/**
 * Who reads a throw's result: "secret" (the Judges alone) or "open". The throw's
 * own `secrecy` decides; a throw that states none follows its ability's
 * `system.blindroll` (core's checkbox), so "open" opens one throw of a blind
 * ability and "secret" closes one throw of an open one.
 *
 * @param {object} roll the throw
 * @param {Item} item the ability holding it
 * @returns {"secret"|"open"}
 */
export function secrecyOf(roll, item) {
  if (roll?.secrecy === "secret" || roll?.secrecy === "open") return roll.secrecy;
  return item?.system?.blindroll ? "secret" : "open";
}

/**
 * The time a throw takes as `{amount, unit}`, or null when it states none. It
 * counts only with an amount above zero and a unit `TIME_UNITS` names; a throw
 * folded in from core's singleton fields has no duration at all.
 */
export function durationOf(roll) {
  const amount = Number(roll?.duration?.amount);
  const unit = String(roll?.duration?.unit ?? "");
  return amount > 0 && Object.hasOwn(TIME_UNITS, unit) ? { amount, unit } : null;
}

/** A duration as the words the card prints: the amount with its unit in the plural form the locale picks. */
export function durationText({ amount, unit }) {
  return game.i18n.format(countKey(`ACKS-ABILITIES.roll.time.${unit}`, amount), { amount });
}

/**
 * The die core's ability model starts a throw at: the initial value of its
 * `roll` field, read from the registered data model. "1d20" stands in only
 * where the model is not registered (a bare test harness).
 */
export function coreThrowDie() {
  const initial = globalThis.CONFIG?.Item?.dataModels?.[ABILITY_TYPE]?.schema?.fields?.roll?.initial;
  const die = typeof initial === "function" ? initial() : initial;
  return typeof die === "string" && die.trim() ? die.trim() : "1d20";
}

/**
 * A throw's formula, or core's own throw die when it is blank or unparseable.
 * An unparseable one also warns, naming the throw and the die used — Foundry's
 * parser would otherwise throw inside this async roller as an unhandled
 * rejection.
 */
function rollableFormula(roll, item) {
  const formula = String(roll?.formula ?? "").trim();
  const fallback = coreThrowDie();
  if (!formula) return fallback;
  if (Roll.validate(formula)) return formula;
  notifyFault("warn",
    game.i18n.format("ACKS-ABILITIES.roll.badFormula", {
      name: [item?.name, roll?.label].filter(Boolean).join(" — ") || labelOf(roll),
      formula,
      fallback,
    }),
  );
  return fallback;
}

/**
 * The formula to roll: a measure's dice with its score term appended (in the
 * formula, not the total, so Foundry's dice box agrees); any other throw's
 * formula unchanged — its score is already in the target.
 */
function measuredFormula(roll, item, actor) {
  const formula = rollableFormula(roll, item);
  if (!measures(roll)) return formula;
  const bonus = scoreTerm(roll, actor)?.bonus ?? 0;
  return bonus ? `${formula} ${signed(bonus)}` : formula;
}

/**
 * The system's OWN throw card — the template it posts every save, reaction and
 * exploration roll through. Nothing here re-templates it, so a system restyle
 * carries ability throws along. See docs/abilities/DECISIONS.md, "A
 * proficiency throw wears the system's own chat card".
 */
const CARD_TEMPLATE = "systems/acks/templates/chat/roll-result.hbs";

/**
 * Why a scored throw has no target — a shared world item (no character to read
 * against), or an owned one below its ladder's first rung — or "" when it has
 * one.
 */
function missingTargetText(target, actor) {
  if (target != null) return "";
  return game.i18n.localize(actor ? "ACKS-ABILITIES.roll.noRung" : "ACKS-ABILITIES.roll.noTarget");
}

/**
 * Why a throw is automatic, as a sentence: the spell that made it
 * automatic where a record did, else the table's own cell.
 */
export function autoText(verdict) {
  const by = verdict?.record?.auto;
  if (by) return game.i18n.format("ACKS-ABILITIES.roll.autoRecord", { spell: by.cite ? `${by.label} (${by.cite})` : by.label });
  return game.i18n.format("ACKS-ABILITIES.roll.autoDetail", { cell: verdict?.text || "—" });
}

/**
 * The card's time line, "Time: 1 turn", with the page the ability's own import
 * cites as its tooltip; the empty string where the throw states no time.
 */
function timeLine(roll, item) {
  const duration = durationOf(roll);
  if (!duration) return "";
  const line = esc(game.i18n.format("ACKS-ABILITIES.roll.duration", { time: durationText(duration) }));
  const cite = citeOf(item);
  return cite ? `<span data-tooltip-text="${esc(cite)}">${line}</span>` : line;
}

/**
 * The card's context in the shape core's template reads. The target rides
 * core's success row; the details slot carries the natural die behind a total
 * that is more than dice, the throw's condition, its stated time and any
 * unresolved-target reason. A measure is unscored and carries no target line.
 * `lines` are the sentences a ticked circumstance adds (`circumstanceLines`).
 */
async function cardData(item, actor, roll, { target, success, suffix, verdict, evaluated, lines = [] }) {
  const term = scoreTerm(roll, actor);
  const outcome = verdict?.outcome ?? "throw";
  const details = [
    evaluated ? esc(auditLine(evaluated)) : "",
    // An automatic or unavailable rung prints its cell, not a missing-target line.
    outcome !== "throw"
      ? esc(outcome === "auto" ? autoText(verdict) : game.i18n.format("ACKS-ABILITIES.roll.noneDetail", { cell: verdict.text || "—" }))
      : measures(roll)
        ? ""
        : esc(missingTargetText(target, actor)),
    // Names the score term that moved the target.
    term ? esc(scoreText(term, roll)) : "",
    ...lines.map(esc),
    roll.condition ? `<em>${esc(roll.condition)}</em>` : "",
    timeLine(roll, item),
  ].filter(Boolean).join("<br>");

  return {
    title: [item.name, roll.label].filter(Boolean).join(" — "),
    // The card carries its own dice: Foundry substitutes roll HTML only for
    // content with no child elements, and this template opens with a section.
    rollACKS: evaluated ? await evaluated.render() : null,
    data: {
      item: { img: item.img },
      actor: { img: actor?.img ?? item.img },
      // Core's template hides a blind card's body; a secret throw is posted to
      // the Judges alone, and an open throw of a blind ability shows its body.
      roll: { blindroll: secrecyOf(roll, item) === "secret" },
    },
    result: {
      details,
      isSuccess: success === true,
      isFailure: success === false,
      // On an automatic rung the success row carries the printed cell.
      target: outcome === "auto" ? verdict.text || game.i18n.localize("ACKS-ABILITIES.roll.autoShort") : target == null ? "" : `${target}${suffix}`,
    },
  };
}

/** @type {(roll: {target?: {as?: string}}|null|undefined) => boolean} whether a throw's target borrows a class's table */
const borrowsClass = (roll) => Boolean(roll?.target?.as);

/** @type {(value: unknown) => value is {items: Iterable<Item>}} whether a value holds items, as an actor does */
const holdsItems = (value) => typeof value === "object" && value !== null && "items" in value;

/** @type {(value: unknown) => value is Item} whether a value is an item, as a document answers its flags */
const isItem = (value) => typeof value === "object" && value !== null && "getFlag" in value;

/**
 * Loads the class Items a throw that borrows a class's table (`target.as`) reads, which the library may have let go.
 * Waits only when a throw held borrows one. A writer that reads a throw's figure awaits it first.
 * @param {unknown} itemOrActor an ability, or an actor whose items are checked
 * @returns {Promise<void>}
 */
export async function warmBorrowedClasses(itemOrActor) {
  if (!itemOrActor) return;
  const items = (holdsItems(itemOrActor) ? [...itemOrActor.items] : [itemOrActor]).filter(isItem);
  if (items.some((i) => rollsOf(i).some(borrowsClass))) await classDocuments();
}

/**
 * The throw a call reaches and what it comes to for the holder: the one named
 * by `key`, else the ability's default, else the first. No key means the
 * default throw: every route that cannot pass one arrives so.
 *
 * @param {Actor|null} [actor] the holder; the ability's own parent by default
 * @returns {{roll: object, actor: Actor|null, verdict: object}|null} null when the ability has no throw
 */
function pickThrow(item, key, actor = item.actor ?? null) {
  const rolls = rollsOf(item);
  const wanted = key ?? defaultKeyOf(item);
  const roll = rolls.find((r, i) => keyOf(r, i) === wanted) ?? rolls[0];
  if (!roll) return null;
  return { roll, actor, verdict: throwOutcome(roll, actor, item) };
}

/** Did this total meet this target? Null when no target is known; "above" meets or beats, "below" meets or stays under, "result" matches. */
function successOf(type, total, target) {
  if (target == null) return null;
  return type === "below" ? total <= target : type === "result" ? total === target : total >= target;
}

/**
 * Roll a throw's formula, with an optional situational term, and score it
 * against its target. The one place a throw is evaluated.
 *
 * A throw rolled high against a target whose first die is a single d20 reads the
 * general rule on its natural die first (`autoVerdict`); `proficient` is whether
 * the thrower holds the ability. Any other throw, and any throw with no target,
 * is scored by its total alone.
 */
async function castThrow({ base, extra, type, target, proficient }) {
  // A throw the general rule reads rolls the d20 throw's die: the exploding one while the system's Exploding 20s is on.
  const { roll: evaluated, total } = await rollThrow({
    formula: type === "above" && target != null ? explodedD20(base) : base,
    parts: [{ value: Math.trunc(Number(extra)) || 0, label: situationalLabel() }],
  });
  const scored = successOf(type, total, target);
  const auto = type === "above" && target != null ? autoVerdict(d20Natural(evaluated), { proficient }) : null;
  return { evaluated, total, success: auto ?? scored };
}

/**
 * Roll one of an ability's throws (its default when `key` is omitted) and
 * return what it came to, posting nothing and asking nothing. For a caller that
 * rolls several characters' throws and shows them on a card of its own.
 *
 * `outcome` is "throw" (rolled), "auto" (the rung needs no throw: `success` is
 * true, nothing was rolled) or "none" (not available to this character yet:
 * nothing was rolled). `target` is the number rolled against, with the
 * character's standing bonuses folded in; `base` is the same before them, and
 * `modifiers` itemizes the difference (`targetModifiers`), so a surface can
 * show where the number came from. Both are null on a measure and where no
 * target resolves.
 *
 * @param {Item} item
 * @param {string} [key] the throw; the ability's default when omitted
 * @param {object} [opts]
 * @param {number} [opts.bonus] a situational modifier, joined to the formula as its own term
 * @returns {Promise<{roll: object, actor: Actor|null, verdict: object, outcome: string, type: string, total: number|null, target: number|null, base: number|null, modifiers: Array<{kind: string, label: string, value: number}>, success: boolean|null, evaluated: Roll|null}|null>}
 *   null when the ability has no throw
 */
export async function evaluateThrow(item, key, { bonus = 0 } = {}) {
  await warmBorrowedClasses(item);
  const picked = pickThrow(item, key);
  if (!picked) return null;
  const { roll, actor, verdict } = picked;
  const type = roll.rollType || "above";
  const out = {
    roll,
    actor,
    verdict,
    outcome: verdict.outcome,
    type,
    total: null,
    target: null,
    base: null,
    modifiers: [],
    success: verdict.outcome === "auto" ? true : null,
    evaluated: null,
  };
  if (verdict.outcome !== "throw") return out;

  const target = verdict.target;
  const { evaluated, total, success } = await castThrow({
    base: measuredFormula(roll, item, actor),
    extra: Math.trunc(Number(bonus)) || 0,
    type,
    target,
    proficient: actor != null,
  });
  const modifiers = target == null ? [] : verdict.record?.set ? verdict.parts : targetModifiers(roll, actor, item);
  // An exact-match throw takes no bonus, so its base is its target.
  const shift = type === "result" ? 0 : type === "below" ? -modifierTotal(modifiers) : modifierTotal(modifiers);
  return { ...out, total, target, base: target == null ? null : target + shift, modifiers, success, evaluated };
}

/**
 * Roll one of an ability's throws (its default when `key` is omitted) and post
 * the result. The one place an ability's throw is posted, so a secret throw
 * (`secrecyOf`) is the Judges' wherever the roll started. Success is scored only when a target is known; a
 * measure's total is the whole answer.
 *
 * A throw asks for a situational modifier first, unless `skipDialog` is true
 * or the system's skip key is held on `event`; the modifier joins the formula
 * as its own term, never the target. A rung with nothing to roll asks nothing.
 *
 * @param {Item} item
 * @param {string} [key] the throw; the ability's default when omitted
 * @param {object} [opts]
 * @param {Event} [opts.event]          the gesture that asked, read for the skip key
 * @param {boolean} [opts.skipDialog]   true rolls without asking
 * @param {number} [opts.bonus]         the situational modifier, or what the dialog opens on
 * @param {string} [opts.messageMode]   the visibility, or what the dialog opens on; a secret throw overrides it
 * @param {boolean} [opts.post=true]     false posts nothing: the caller shows the result on a card of its own, and the answer adds `evaluated`, `ticked` and `lines`
 * @param {string} [opts.audience]       with `post: false`, who reads the caller's card, already localized: the window states it in place of a visibility choice (a secret throw states its own)
 * @returns {Promise<{total: number|null, target: number|null, success: boolean|null, outcome: string, secret?: true, evaluated?: Roll|null, ticked?: string[], lines?: string[]}|null>}
 *   null when the ability has no throw or the dialog was closed; `secret` is
 *   present on a throw posted to the Judges (`secrecyOf`). With `post: false`,
 *   `evaluated` is the roll (null where nothing was rolled), `ticked` the
 *   circumstance words the throw was made under and `lines` the card lines
 *   they and a bar earned.
 */
export async function rollAbility(item, key, { event, skipDialog, bonus = 0, messageMode, post = true, audience = "" } = {}) {
  await warmBorrowedClasses(item);
  const picked = pickThrow(item, key);
  if (!picked) return null;
  return rollPicked(item, picked, { event, skipDialog, bonus, messageMode, post, audience });
}

/**
 * One throw as the one-line row of the party card (`renderRollCard`): who
 * rolled, what it was made of, the total, the target and the verdict. A throw
 * with no target prints no verdict, and an automatic one prints its word with no
 * total, as the party card does. `audit` is the die behind the total, for its tooltip.
 */
function lineCard({ title, actor, detail, tip, audit = "", total, target, suffix, success, auto }) {
  const told = game.i18n.localize("ACKS-ABILITIES.roll.autoShort");
  const verdict = success == null ? {} : { outcome: game.i18n.localize(success ? "ACKS-ABILITIES.roll.success" : "ACKS-ABILITIES.roll.failure"), emphasis: success ? "success" : "failure" };
  const row = auto
    ? { name: actor?.name ?? "", detail, total: told, targetText: told, targetTooltip: tip, ...verdict }
    : { name: actor?.name ?? "", detail, total, ...(audit ? { tooltipText: audit } : {}), ...(target == null ? {} : { target, targetSuffix: suffix, targetTooltip: tip }), ...verdict };
  return renderRollCard({ title, subtitle: actor?.name ?? "", sections: [{ rows: [row] }] });
}

/** The form name the box of one circumstance word answers by. */
const circumstanceName = (word) => `circumstance-${word}`;

/**
 * The record parts a throw told and left unapplied because they wait on a
 * circumstance a throw can name, grouped by that word, each as the verdict's
 * pending entry. Empty where the throw has none.
 *
 * @param {{record?: {pending: Array<{when?: string}>}}} verdict
 * @returns {Map<string, object[]>}
 */
function waitingOn(verdict) {
  const waiting = new Map();
  for (const entry of verdict?.record?.pending ?? []) {
    if (!entry.when) continue;
    if (!waiting.has(entry.when)) waiting.set(entry.when, []);
    waiting.get(entry.when).push(entry);
  }
  return waiting;
}

/** The word's name on a control: the lang key where the module words it, else the label of the first record part that waits on it. */
function circumstanceLabel(word, entries) {
  const key = `ACKS-ABILITIES.roll.circumstance.${word}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : entries[0].label;
}

/**
 * One box a throw's roll window offers for a circumstance record parts wait on,
 * unticked unless `worn` (the thrower's mask names it) and drawn locked when
 * `locked`. Its hint names each part with its figure, or as a bar.
 */
function circumstanceField(word, entries, { worn = false, locked = false } = {}) {
  const hint = entries
    .map((p) => (p.bar ? game.i18n.format("ACKS-ABILITIES.roll.circumstance.bars", { name: p.label }) : `${p.label} ${Number.isFinite(p.value) ? signed(p.value) : ""}`.trim()))
    .join(" · ");
  return { name: circumstanceName(word), label: circumstanceLabel(word, entries), kind: "checkbox", value: worn, locked, hint };
}

/**
 * The card's lines for the circumstances a throw was made under: each ticked
 * word with the parts it added, a warning for each word the worn mask names that
 * a Judge left unticked (`unworn`), a warning for each word the worn mask rules
 * out that a Judge ticked (`against`), and a warning where a part bars the throw
 * (a Judge's, which posts).
 */
function circumstanceLines(ticked, waiting, verdict, barring, unworn = [], against = []) {
  const lines = [];
  for (const word of ticked) {
    const parts = (verdict.record?.added ?? []).filter((p) => p.when === word);
    if (parts.length) {
      lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.line", { word: circumstanceLabel(word, waiting.get(word)), parts: parts.map((p) => `${cited(p)} ${signed(p.value)}`).join(" · ") }));
    }
  }
  for (const word of unworn) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.unticked", { word: circumstanceLabel(word, waiting.get(word)) }));
  for (const word of against) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.against", { word: circumstanceLabel(word, waiting.get(word)) }));
  if (barring) lines.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.warned", { name: barring }));
  return lines;
}

/**
 * Roll and post a throw `pickThrow` (or a granted one) resolved; the one place a
 * throw is posted. `line` (`{detail, tip}`) posts it as a one-line party card in
 * place of the system's own card.
 */
async function rollPicked(item, picked, { event, skipDialog, bonus = 0, messageMode, line = null, post = true, audience = "" } = {}) {
  await warmBorrowedClasses(item);
  const { roll, actor } = picked;
  let { verdict } = picked;

  // An unavailable rung posts nothing; the clicker is told why.
  if (verdict.outcome === "none") {
    ui.notifications.info(
      game.i18n.format("ACKS-ABILITIES.roll.notAvailable", {
        name: [item.name, roll.label].filter(Boolean).join(" — "),
        cell: verdict.text || "—",
      }),
    );
    return { total: null, target: null, success: null, outcome: "none" };
  }

  const label = [item.name, roll.label].filter(Boolean).join(" — ");
  // A secret throw's reader is the Judges, not the roller's choice: the dialog
  // states it, and the post goes to them through `postSecretThrow`.
  const secret = secrecyOf(roll, item) === "secret";
  const told = secret ? { secret: true } : {};
  let mode = secret ? "blind" : messageMode;

  // What a caller that posts for itself (`post: false`) is handed besides the verdict.
  const handed = (evaluated, ticked, lines) => (post ? {} : { evaluated, ticked, lines });

  // An automatic rung posts its card with no dice.
  if (verdict.outcome === "auto") {
    if (!post) return { total: null, target: null, success: true, outcome: "auto", ...told, ...handed(null, [], []) };
    if (line) {
      const data = { speaker: ChatMessage.getSpeaker({ actor }), content: lineCard({ title: label, actor, ...line, success: true, auto: true }) };
      await postThrow({ secret, actor, label, mode, data });
    } else await postAutomatic(item, actor, roll, verdict, mode, secret);
    return { total: null, target: null, success: true, outcome: "auto", ...told };
  }

  const type = roll.rollType || "above";
  const base = measuredFormula(roll, item, actor);
  let extra = Math.trunc(Number(bonus)) || 0;

  // The throw read under no circumstance: the boxes are built from what it
  // leaves waiting, and a bar is judged against it, so a bar the worn mask or a
  // ticked box brings is told from one the throw already had. A throw a party
  // card carries (`line`) asks for no circumstance: it rolls the throw as read.
  const open = throwOutcome(roll, actor, item, { circumstances: [] });
  const waiting = line ? new Map() : waitingOn(open);
  const worn = wornCircumstances(actor).filter((word) => waiting.has(word));
  const ruledOut = ruledOutCircumstances(actor).filter((word) => waiting.has(word));
  const mine = (word) => worn.includes(word) && !game.user.isGM;
  // A word the worn mask rules out is locked unticked on a player's seat.
  const barredFor = (word) => ruledOut.includes(word) && !game.user.isGM;
  // With no window the throw is made under the worn words alone.
  let ticked = worn;
  if (!skipDialogFor(event, skipDialog)) {
    const asked = await rollDetailsDialog({
      title: label,
      formula: base,
      messageMode: mode,
      lockMode: secret || !post,
      visibilityText: post || secret ? "" : audience,
      bonus: extra,
      hint: type === "below" ? game.i18n.localize("ACKS-ABILITIES.roll.belowHint") : "",
      fields: [...waiting].map(([word, entries]) => circumstanceField(word, entries, { worn: worn.includes(word), locked: mine(word) || barredFor(word) })),
    });
    if (!asked) return null;
    extra = asked.bonus;
    mode = asked.messageMode;
    // A locked box is the mask's to say, never the form's.
    ticked = [...waiting.keys()].filter((word) => mine(word) || (!barredFor(word) && asked.fields[circumstanceField(word, waiting.get(word)).name]));
  }
  // A Judge may leave a worn word unticked, and the card says so.
  const unworn = worn.filter((word) => !ticked.includes(word));
  // A Judge may tick a word the mask rules out, and the card says so.
  const against = ruledOut.filter((word) => ticked.includes(word));
  // The final words are read afresh (`line` keeps the grant's own figure, which has no box to change).
  if (!line) verdict = throwOutcome(roll, actor, item, { circumstances: ticked });
  // A bar the final words bring stops a player's throw and warns a Judge's.
  const bar = verdict.record?.bar;
  const barring = bar && !open.record?.bar ? cited(bar) : "";
  if (barring && !game.user.isGM) {
    notifyGuidance("warn", game.i18n.format("ACKS-ABILITIES.roll.circumstance.refused", { name: barring }));
    return { total: null, target: null, success: null, outcome: "none" };
  }
  if (!line && verdict.outcome === "auto") {
    if (post) await postAutomatic(item, actor, roll, verdict, mode, secret);
    return { total: null, target: null, success: true, outcome: "auto", ...told, ...handed(null, ticked, []) };
  }
  const lines = line ? [] : circumstanceLines(ticked, waiting, verdict, barring, unworn, against);
  const target = verdict.target;
  const { evaluated, total, success } = await castThrow({ base, extra, type, target, proficient: actor != null });
  if (!post) return { total, target, success, outcome: "throw", ...told, ...handed(evaluated, ticked, lines) };

  const suffix = type === "above" ? "+" : type === "below" ? "-" : "";

  // The card, or a plain line when it cannot render (a moved or renamed core
  // template): a missing template costs the throw its banner, never its result.
  let content = null;
  if (line) content = lineCard({ title: label, actor, ...line, audit: auditLine(evaluated), total, target: measures(roll) ? null : target, suffix, success });
  else {
    try {
      content = await foundry.applications.handlebars.renderTemplate(
        CARD_TEMPLATE,
        await cardData(item, actor, roll, { target, success, suffix, verdict, evaluated, lines }),
      );
    } catch (error) {
      console.error(`${MODULE_ID} | could not render ${CARD_TEMPLATE}; posting the throw without its card`, error);
    }
  }

  const targetText = measures(roll)
    ? ""
    : target == null
      ? missingTargetText(target, actor)
      : `${game.i18n.localize("ACKS-ABILITIES.roll.target")} ${target}${suffix}`;
  const word
    = success == null ? "" : success ? game.i18n.localize("ACKS-ABILITIES.roll.success") : game.i18n.localize("ACKS-ABILITIES.roll.failure");

  await postThrow({
    secret,
    actor,
    label,
    mode,
    rolled: evaluated,
    data: {
      speaker: ChatMessage.getSpeaker({ actor }),
      // The card renders the dice (`rollACKS`); the Roll is still attached for
      // Dice So Nice and roll inspection.
      ...(content
        ? { content }
        : {
            flavor: `${esc(label)}${
              targetText || word
                ? `<br><span class="acks-abilities-roll-target">${targetText}${
                  word ? `${targetText ? " — " : ""}<strong>${word}</strong>` : ""
                }</span>`
                : ""
            }${roll.condition ? `<br><em>${esc(roll.condition)}</em>` : ""}`,
          }),
    },
  });
  return { total, target, success, outcome: "throw", ...told };
}

/**
 * Post one throw's message. A secret throw goes through `postSecretThrow`: the
 * public line, then the card to the Judges with the roller's seat having
 * evaluated it; its Roll is handed over, never attached to a Foundry-blind
 * message, which every seat would read as a "privately rolled" line. Any other
 * throw posts in `mode` (undefined falls through to the seat's own default).
 */
function postThrow({ secret, actor, label, mode, data, rolled = null }) {
  if (secret) return postSecretThrow({ actor, notice: label, ...data, rolls: rolled ? [rolled] : [] });
  if (rolled) return rolled.toMessage(data, { messageMode: mode });
  return ChatMessage.create(data, { messageMode: mode });
}

/**
 * The card for a rung that needs no throw — same banner, no dice — posted as a
 * plain message because there is no Roll. A secret throw's goes to the Judges.
 */
async function postAutomatic(item, actor, roll, verdict, messageMode, secret = false) {
  let content = null;
  try {
    content = await foundry.applications.handlebars.renderTemplate(
      CARD_TEMPLATE,
      await cardData(item, actor, roll, { target: null, success: true, suffix: "", verdict }),
    );
  } catch (error) {
    console.error(`${MODULE_ID} | could not render ${CARD_TEMPLATE}; posting the automatic result without its card`, error);
  }
  const label = [item.name, roll.label].filter(Boolean).join(" — ");
  await postThrow({
    secret,
    actor,
    label,
    mode: messageMode,
    data: {
      speaker: ChatMessage.getSpeaker({ actor }),
      ...(content
        ? { content }
        : {
            content: `<p>${esc(label)} — <strong>${esc(autoText(verdict))}</strong></p>`,
          }),
    },
  });
}

/* -------------------------------------------- */
/*  What spell records tell of a throw           */
/* -------------------------------------------- */

/** The throw's sign: "-" under, nothing on an exact match, "+" otherwise. */
const suffixOf = (roll) => (roll?.rollType === "below" ? "-" : roll?.rollType === "result" ? "" : "+");

/** A spoken part with its page: "Spell (RR p.1)". */
const cited = (p) => (p.cite ? `${p.label} (${p.cite})` : p.label);

/**
 * The parts behind a throw a spell record touched, as one line for a tooltip:
 * what made it automatic, the target a part set, every bonus with its source
 * (abilities, spells, the score, conditions), what yielded to what and a part
 * that bars the throw. Empty where no record touched the throw.
 */
function provenance(roll, verdict) {
  const note = verdict?.record;
  if (!note) return "";
  const bits = [];
  if (note.auto) bits.push(`${cited(note.auto)} ${game.i18n.localize("ACKS-ABILITIES.roll.autoShort")}`);
  if (note.set) bits.push(note.set.value == null ? cited(note.set) : `${cited(note.set)} = ${note.set.value}${suffixOf(roll)}`);
  for (const part of verdict.parts ?? []) {
    const label = part.kind === "conditions" ? game.i18n.localize("ACKS-LIB.statusPalette.source.condition") : part.label;
    bits.push(`${part.cite ? `${label} (${part.cite})` : label} ${signed(part.value)}`.trim());
  }
  for (const p of note.dropped) {
    const name = `${cited(p)} ${p.set ? (p.value == null ? "" : `${p.value}${suffixOf(roll)}`) : signed(p.value)}`.trim();
    bits.push(game.i18n.format("ACKS-LIB.rollMods.yields", { name, to: p.yieldsTo }));
  }
  // A part the throw cannot tell applies is named and never added, so the Judge sees it beside the figure.
  for (const p of note.pending) {
    const name = `${p.label} ${Number.isFinite(p.value) ? signed(p.value) : ""}`.trim();
    bits.push(game.i18n.format("ACKS-ABILITIES.roll.pendingShort", { name }));
  }
  // A part that bars the throw is named, so a tooltip read while a mask is worn says why a player cannot roll it.
  if (note.bar) bits.push(game.i18n.format("ACKS-ABILITIES.roll.circumstance.bars", { name: cited(note.bar) }));
  return bits.join(" · ");
}

/**
 * Where a throw's figure came from, for `data-tooltip-text`: the parts a spell
 * record added or set, each with its page, what yielded, and what could not be
 * told to apply, left to the Judge. The empty string
 * where no record touched the throw, so the surface keeps the tooltip it had.
 */
export function throwProvenance(roll, actor, item) {
  if (!roll || measures(roll)) return "";
  return provenance(roll, throwOutcome(roll, actor, item));
}

/**
 * What a character's spell records do to a throw no held ability has a roll
 * for: the Adventuring proficiency's stored figures. The same `throwResolution`
 * read as a held throw, for a subject the caller names, as an "above" throw.
 *
 * @param {Actor} actor
 * @param {{id: string|null, provides: string[]}} subject what the throw is of
 * @param {string} rollKey the throw's key
 * @returns {{auto: object|null, set: object|null, added: object[], dropped: object[], pending: object[], total: number}|null}
 *   the record's note (as a verdict's `record`) with the `total` of its added parts, or null where no record touched the throw
 */
export function recordNoteFor(actor, subject, rollKey) {
  if (!actor) return null;
  const resolved = throwResolution(actor, { subject, rollKey, rollType: "above" });
  const note = recordNote(resolved);
  return note ? { ...note, total: resolved.total } : null;
}

/**
 * A record note's tooltip line: what made the throw automatic, the figure a
 * part set, and what yielded to what. The bonuses a note added are the caller's
 * to list with the parts it itemizes. Empty with no note.
 */
export function noteProvenance(note) {
  return note ? provenance({ rollType: "above" }, { record: note, parts: [] }) : "";
}

/* -------------------------------------------- */
/*  Throws a spell record grants                 */
/* -------------------------------------------- */

/** The level a grant's `atLevel` names: a number, or `{value, parts}`; null where it names none. */
function levelOf(atLevel) {
  const raw = atLevel && typeof atLevel === "object" ? atLevel.value : atLevel;
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

/**
 * A stand-in for the proficiency a grant names, shaped as the ability the roller
 * reads (its cookbook id, what it provides, a name and an image) and held by no
 * one: the grant makes the character count as holding it only while its record
 * lasts, so nothing is added to the character.
 */
function standIn(actor, ref, def, spell) {
  const flags = { [MODULE_ID]: { cookbook: sourceStamp({ id: ref }, { run: false, require: ["id"] }), [FLAG_EXTRAS]: { provides: def?.getFlag?.(MODULE_ID, FLAG_EXTRAS)?.provides ?? [] } } };
  return {
    id: null,
    type: ABILITY_TYPE,
    name: def?.name || spell,
    img: def?.img || actor?.img || "icons/svg/d20.svg",
    system: {},
    flags,
    actor,
    getFlag: (scope, key) => flags[scope]?.[key],
  };
}

/** The throw of a grant whose definition is not imported: a die and no target. */
const blankGrantRoll = () => ({ key: "grant", label: "", formula: coreThrowDie(), rollType: "above", scale: "level", target: { kind: "flat", flat: null }, condition: "" });

/**
 * The tooltip of a granted throw's figure: the spell(s) with the page alone
 * where there is no figure; else the spell, the level the definition is read at
 * with what that level is made of, and the parts behind the figure. `names` is
 * every spell that gives the throw, each with its page, where more than one does.
 */
function grantTip(hit, roll, verdict, level, names = [hit.label]) {
  if (verdict.target == null && verdict.outcome !== "auto") return names.join(" · ");
  const bits = [];
  // A set figure's own provenance names the spell that set it; the others still say they give the throw.
  if (!verdict.record?.set) bits.push(names.join(" · "));
  else bits.push(...names.filter((n) => n !== hit.label));
  if (level != null && !verdict.record?.set) {
    const made = (hit.atLevel?.parts ?? []).map((p) => `${p?.label ?? ""} ${p?.value ?? ""}`.trim()).filter(Boolean);
    bits.push([game.i18n.format("ACKS-ABILITIES.roll.grantedAt", { level }), ...made].join(" · "));
  }
  bits.push(provenance(roll, verdict));
  return bits.filter(Boolean).join(" · ");
}

/** The proficiencies `entries` grant a throw of, by their reference. */
function grantRefs(actor, entries) {
  const probe = recordParts(actor, "grant", { entries });
  return new Set(
    [...probe.kept, ...probe.dropped, ...probe.pending.map((p) => ({ refTo: [].concat(p.part?.ref ?? p.part?.refs ?? [])[0] }))]
      .map((p) => p.refTo)
      .filter(Boolean),
  );
}

/** The redraw target of an actor's granted throws, one object per actor so `libraryHeld` joins the asks of one render: every rendered window of the actor. */
const redrawTargets = new WeakMap();

/** @param {object} actor */
function redrawOf(actor) {
  if (!redrawTargets.has(actor)) redrawTargets.set(actor, redrawOpen((doc) => doc === actor));
  return redrawTargets.get(actor);
}

/**
 * The grant rows `entries` give, one per proficiency and throw: the parts are
 * read through `recordParts`, so a grant is narrowed, tested and stacked exactly
 * as a recorded one is. A row is `latent` where the part that won is one no
 * record holds (an available cast's, `effect` null). A definition the library
 * does not hold is loaded by id and the actor's windows redraw when it lands
 * (`redraw`); until then its row is the blank grant.
 */
function grantRows(actor, entries, { redraw = redrawOf(actor) } = {}) {
  const out = [];
  for (const ref of grantRefs(actor, entries)) {
    const def = byCookbookId("Item", ref, { original: true, redraw });
    const all = def ? rollsOf(def) : [];
    const throws = all.map((roll, i) => ({ roll, key: keyOf(roll, i) })).filter(({ roll }) => !measures(roll));
    for (const { roll, key } of throws.length ? throws : [{ roll: blankGrantRoll(), key: "grant" }]) {
      const read = recordParts(actor, "grant", { rollType: roll.rollType || "above", rollKey: key, entries });
      const hit = read.kept.find((p) => p.refTo === ref);
      if (!hit) continue;
      const latent = hit.effect == null;
      // Every spell that gives this throw: the winner and the ones that yielded to it.
      const given = latent ? [hit, ...read.dropped.filter((p) => p.refTo === ref && p.effect == null)] : [hit];
      const spells = [...new Set(given.map((p) => p.spell))];
      const names = [...new Set(given.map((p) => p.label))];
      const item = standIn(actor, ref, def, hit.spell);
      const set = hit.mode === "set" ? { spell: hit.spell, cite: hit.cite ?? "", value: hit.value } : null;
      const level = set ? null : levelOf(hit.atLevel);
      const verdict = throwOutcome(roll, actor, item, { level, grant: set });
      const tip = grantTip(hit, roll, verdict, level, names);
      out.push({
        id: `grant:${ref}:${key}`,
        latent,
        effectId: hit.effect?.id ?? "",
        ref,
        key,
        name: item.name,
        label: roll.label || "",
        spell: spells.join(", "),
        spells,
        cite: hit.cite ?? "",
        tip: latent ? game.i18n.format("ACKS-ABILITIES.roll.grantLatent", { detail: tip }) : tip,
        text: readText(roll, verdict),
        outcome: verdict.outcome,
        target: verdict.target ?? null,
        type: roll.rollType || "above",
        level,
        roll,
        item,
        verdict,
      });
    }
  }
  return out;
}

/**
 * The throws a character's spell records grant: one per throw of each
 * proficiency a `grant` part names, while that record lasts and the character
 * holds no ability that provides it. Read live at every call; a record on the
 * character counts whoever cast it.
 *
 * A grant with a `set` mode is rolled against its figure (a blank one has no
 * target: "—"); a grant with no mode is the definition's own throw, read at
 * the grant's `atLevel` or the character's level. A definition that is not
 * imported leaves the figure blank. Two grants of one proficiency leave the
 * better target for that throw's type (`recordParts`).
 *
 * @param {Actor} actor
 * @returns {Array<{id: string, latent: false, effectId: string, ref: string, key: string, name: string, label: string,
 *   spell: string, spells: string[], cite: string, tip: string, text: string, outcome: string, target: number|null,
 *   type: string, level: number|null, roll: object, item: object, verdict: object}>}
 *   `id` is `grant:<ref>:<key>` (the proficiency's reference and the throw's key, the same
 *   whichever record or caster gives it); `text` is what the throw reads as (`throwText`'s
 *   cell); `tip` is for `data-tooltip-text`
 */
export function grantedThrows(actor) {
  if (!actor) return [];
  return grantRows(actor, rollModsOf(actor)).filter((g) => !g.latent);
}

/**
 * The throws the character could have by casting a spell on itself and has not:
 * the register's available grants (`availableRollMods`) stacked after the
 * recorded ones, so one is narrowed and tested as a recorded grant is. Display
 * only. A proficiency and throw a record already grants (`grantedThrows`) is left
 * out, and two spells giving one throw make one row naming both. The sources read
 * what is held, so a caller that can wait awaits `spellSourcesReady` first.
 *
 * @param {Actor} actor
 * @param {object} [options]
 * @param {object|null} [options.viewer]  who is asking, passed to the register's sources
 * @returns {Array<object>} `grantedThrows`' shape, `latent` true, `spells` every spell that gives the throw
 */
export function availableThrows(actor, { viewer = null } = {}) {
  if (!actor) return [];
  const held = new Set(grantedThrows(actor).map((g) => g.id));
  const entries = [...rollModsOf(actor), ...availableRollMods(actor, { viewer })];
  return grantRows(actor, entries).filter((g) => g.latent && !held.has(g.id));
}

/**
 * Roll a throw `grantedThrows` listed and post it as a one-line row on the
 * party card. Resolved afresh: a grant whose record has ended since the list was
 * read is gone, and nothing is rolled (null); a latent row is never rolled,
 * since `grantedThrows` does not list it. The definitions the grants name are
 * loaded first, so the throw rolled is the one the list showed and not the
 * blank one a definition not yet held reads as. Takes `rollAbility`'s options.
 *
 * @param {Actor} actor
 * @param {{id: string}} grant a `grantedThrows` entry
 * @returns {Promise<{total: number|null, target: number|null, success: boolean|null, outcome: string}|null>}
 */
export async function rollGrantedThrow(actor, grant, opts = {}) {
  await Promise.all([...grantRefs(actor, rollModsOf(actor))].map((ref) => byCookbookIdAsync("Item", ref, { original: true })));
  if (grantedThrows(actor).some((g) => borrowsClass(g.roll))) await classDocuments();
  const live = grantedThrows(actor).find((g) => g.id === grant?.id);
  if (!live) return null;
  return rollPicked(live.item, { roll: live.roll, actor, verdict: live.verdict }, { ...opts, line: { detail: live.spell, tip: live.tip } });
}
