// @ts-check
/* global ui */
/**
 * Roll gates on the attack throw and the damage roll: a typed modifier whose
 * gate is read at the roll (`registerGate`'s `at: "roll"`: the light gate, and
 * the five of `roll-gate-kinds.mjs`) becomes a labelled row on the attacker's
 * throw (target `attackThrow`) or damage roll (target `damage`) while the gate
 * answers yes. The loadout never writes such a row (`modifierDisposition`
 * answers "at the roll"), so this is the only place one takes effect, and it
 * reaches monsters as well as characters.
 *
 * A `damageDice` row (a `CONSUMED_TARGETS` entry, so no labelled row) multiplies
 * the count of the weapon's dice in the formula the system builds, under the
 * same gates, and the table is told once per attack which part did it. The
 * formula is asked under the delivery the throw's answer recorded on the context.
 *
 * The row's label is the ability's name, what its gate names (`gateLabel`), and the
 * ability's page reference where the import stamped one, because the system's
 * dialog shows a label and a value and nothing else. A spec with no figure
 * adds nothing, and a gate that cannot decide (no token for the attacker) adds
 * nothing either: the roll is never changed on a guess.
 */
import { itemCite } from "./library.mjs";
import { addAttackContributor as addContributor, attackInFlight as inFlightOf } from "./patches/attack-throw.mjs";
import { consumedRows as consumedRowsOf, gateVerdict as verdictOf, rollGatedModifiers as gatedModifiersOf } from "./typed-modifiers.mjs";
import { conditionLabel } from "./conditions.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { locOr } from "./util.mjs";
import { racesReady } from "./actor-read.mjs";
import "./roll-gate-kinds.mjs";

/** @typedef {import("./library.mjs").LibraryDoc} ItemDoc an ability item, or a stand-in */
/** @typedef {import("./roll-gate-kinds.mjs").RollGate & {kind?: unknown, light?: unknown}} Gate a gate as the import wrote it */
/** @typedef {import("./roll-gate-kinds.mjs").GateContext} GateContext */
/** @typedef {{label: string, value: number}} AttackRow one labelled row of a throw or a damage roll */
/** @typedef {readonly [key: string, fallback: string]} Phrase a lang key and its English fallback */
/** @typedef {"targetCondition" | "combatRound" | "combatRoundRange" | "combatRoundFrom" | "combatRoundTo" | "outnumbering" | "outnumbered" | "rangeBand" | "melee" | "diceMultiplied"} PhraseKey */

/**
 * The attack in flight, as the attack seam records it.
 * @typedef {GateContext & {actor?: object | undefined, delivery?: string | null}} AttackCtx
 */

/** @typedef {{item: ItemDoc, spec: {forWhat?: unknown, gate?: Gate | null}, index: number, gate: Gate, value: number}} GatedRow a modifier a roll gate decides */
/** @typedef {{item: ItemDoc, spec: {gate?: Gate | null}, index: number, value: number | null}} ConsumedRow a row of a consumed target */

/**
 * What the attack seam asks of a contributor; `ready` is asked with the attack and answers once loaded.
 * @typedef {object} AttackContributor
 * @property {() => Promise<void>} ready
 * @property {string[]} carriers
 * @property {(ctx: AttackCtx | null | undefined, attackType: string, modifiers: AttackRow[]) => AttackRow[]} attack
 * @property {(ctx: AttackCtx | null | undefined, attackType: string, modifiers: AttackRow[]) => AttackRow[]} damage
 * @property {(item: (NonNullable<GateContext["item"]> & {parent?: object | null}) | null | undefined, mode: unknown, formula: unknown) => unknown} damageFormula
 */

/**
 * The rows the attacker's roll-gated modifiers hold for a target; `typed-modifiers.mjs` carries no types, so its answer is stated here.
 * @type {(actor: object, target: string) => GatedRow[]}
 */
const rollGatedModifiers = gatedModifiersOf;

/**
 * The rows of a consumed target; `typed-modifiers.mjs` carries no types, so its answer is stated here.
 * @type {(actor: object, target: string) => ConsumedRow[]}
 */
const consumedRows = consumedRowsOf;

/**
 * A gate's verdict, null where it cannot decide; `typed-modifiers.mjs` carries no types, so its answer is stated here.
 * @type {(actor: object | null | undefined, gate: unknown, ctx?: GateContext) => boolean | null}
 */
const gateVerdict = verdictOf;

/**
 * The attack an actor has in flight; `patches/attack-throw.mjs` carries no types, so its answer is stated here.
 * @type {(actor: object | null | undefined) => AttackCtx | null}
 */
const attackInFlight = inFlightOf;

/**
 * Register an attack contributor; `patches/attack-throw.mjs` carries no types, so its signature is stated here.
 * @type {(contributor: AttackContributor) => void}
 */
const addAttackContributor = addContributor;

/**
 * The lang key and English fallback of what each gate kind names; `{x}` marks a figure filled at render.
 * @type {Readonly<Record<PhraseKey, Phrase>>}
 */
const GATE_PHRASES = Object.freeze({
  targetCondition: ["ACKS-LIB.gate.targetCondition", "against a target that is {condition}"],
  combatRound: ["ACKS-LIB.gate.combatRound", "in round {round}"],
  combatRoundRange: ["ACKS-LIB.gate.combatRoundRange", "in rounds {from} to {to}"],
  combatRoundFrom: ["ACKS-LIB.gate.combatRoundFrom", "from round {from}"],
  combatRoundTo: ["ACKS-LIB.gate.combatRoundTo", "through round {to}"],
  outnumbering: ["ACKS-LIB.gate.outnumbering", "while outnumbering"],
  outnumbered: ["ACKS-LIB.gate.outnumbered", "while outnumbered"],
  rangeBand: ["ACKS-LIB.gate.rangeBand", "at {band} range"],
  melee: ["ACKS-LIB.gate.melee", "in melee"],
  diceMultiplied: ["ACKS-LIB.gate.diceMultiplied", "Damage dice ×{times}: {part}"],
});

/** The `modifier` target whose rows multiply a weapon's dice (a `CONSUMED_TARGETS` entry read here). */
export const DAMAGE_DICE_TARGET = "damageDice";

/**
 * The band words, by band; a lang key and its English fallback.
 * @type {Readonly<Record<string, Phrase>>}
 */
const BAND_WORDS = Object.freeze({
  melee: ["ACKS-LIB.gate.band.melee", "melee"],
  short: ["ACKS-LIB.gate.band.short", "short"],
  medium: ["ACKS-LIB.gate.band.medium", "medium"],
  long: ["ACKS-LIB.gate.band.long", "long"],
});

/**
 * A phrase localized, its `{x}` marks filled from `data`.
 * @param {Phrase} phraseOf
 * @param {Record<string, string | number>} [data]
 * @returns {string}
 */
function phrase([key, fallback], data = {}) {
  return locOr(key, fallback).replaceAll(/\{(?<name>\w+)\}/gu, (/** @type {string} */ mark, /** @type {string} */ name) => {
    const figure = data[name];
    return figure === undefined ? mark : String(figure);
  });
}

/**
 * The words of a value that is one string or a list, joined for a label.
 * @param {unknown} value
 * @param {(word: string) => string} word
 * @returns {string}
 */
const listed = (value, word) =>
  (Array.isArray(value) ? /** @type {unknown[]} */ (value) : [value])
    .filter(/** @returns {w is string} */ (w) => typeof w === "string" && w.trim() !== "")
    .map((w) => word(w.trim()))
    .join(", ");

/**
 * Whether a spec's `forWhat` lets it ride an attack of this kind: unnarrowed, or
 * narrowed to the same delivery. A row narrowed to any other activity is a
 * different roll's.
 * @param {unknown} forWhat
 * @param {string | null | undefined} attackType
 * @returns {boolean}
 */
function reaches(forWhat, attackType) {
  const narrowed = (typeof forWhat === "string" ? forWhat : "").trim().toLowerCase();
  return !narrowed || narrowed === (attackType ?? "").toLowerCase();
}

/**
 * A round figure a gate names: a number or a string, else blank.
 * @param {unknown} value
 * @returns {string | number}
 */
const figureOf = (value) => (typeof value === "number" || typeof value === "string" ? value : "");

/**
 * What a `combatRound` gate names: one round, a span, or a round it runs from or through.
 * @param {unknown} round a figure, or `{from, to}`
 * @returns {string}
 */
function roundLabel(round) {
  if (!isRecord(round)) return phrase(GATE_PHRASES.combatRound, { round: figureOf(round) });
  const from = figureOf(round["from"]);
  const to = figureOf(round["to"]);
  if (from !== "" && String(from) === String(to)) return phrase(GATE_PHRASES.combatRound, { round: from });
  if (from !== "" && to !== "") return phrase(GATE_PHRASES.combatRoundRange, { from, to });
  return phrase(from !== "" ? GATE_PHRASES.combatRoundFrom : GATE_PHRASES.combatRoundTo, { from, to });
}

/**
 * What a `rangeBand` gate names.
 * @param {unknown} band one band or a list of them
 * @returns {string}
 */
function bandLabel(band) {
  const bands = Array.isArray(band) ? /** @type {unknown[]} */ (band) : [band];
  if (bands.length === 1 && bands[0] === "melee") return phrase(GATE_PHRASES.melee);
  return phrase(GATE_PHRASES.rangeBand, {
    band: listed(band, (word) => {
      const words = BAND_WORDS[word];
      return words ? phrase(words) : word;
    }),
  });
}

/**
 * What a gate names, by its kind, as a phrase that says what the gate is and
 * states no rule: a light level, "against a target that is {condition}", "in
 * round {round}", "while outnumbering", "at {band} range". A conjunction
 * (`allOf`) joins its gates' phrases. A kind with no phrase is named by the kind.
 * @param {Gate | null | undefined} gate
 * @returns {string}
 */
export function gateLabel(gate) {
  switch (gate?.kind) {
    case "targetCondition":
      return phrase(GATE_PHRASES.targetCondition, { condition: listed(gate.condition, conditionLabel) });
    case "combatRound":
      return roundLabel(gate.round);
    case "outnumbering":
      return phrase(gate.side === "against" ? GATE_PHRASES.outnumbered : GATE_PHRASES.outnumbering);
    case "rangeBand":
      return bandLabel(gate.band);
    case "allOf": {
      const parts = Array.isArray(gate.of) ? /** @type {unknown[]} */ (gate.of) : [];
      return parts.map((part) => gateLabel(isRecord(part) ? part : null)).filter(Boolean).join(", ");
    }
    default: {
      const light = gate?.light;
      if (typeof light === "string" && light !== "") return locOr(`ACKS-LIB.light.level.${light}`, light);
      return typeof gate?.kind === "string" ? gate.kind : "";
    }
  }
}

/**
 * The label of one gated row: `{name} · {what the gate names} (cite)`.
 * @param {{item: ItemDoc, gate: Gate | null | undefined}} row
 * @returns {string}
 */
function labelOf({ item, gate }) {
  const level = gateLabel(gate);
  const cite = itemCite(item);
  return `${item.name ?? ""}${level ? ` · ${level}` : ""}${cite ? ` (${cite})` : ""}`;
}

/**
 * What the gates of one attack are asked with.
 * @param {AttackCtx | null | undefined} ctx
 * @param {string} attackType
 * @returns {{actor: object | undefined, asked: GateContext}}
 */
function askedOf(ctx, attackType) {
  /** @type {AttackCtx} */
  const read = ctx ?? {};
  const { actor, token = null, target = null, targetActor = null, item = null } = read;
  return { actor, asked: { token, target, targetActor, item, type: attackType } };
}

/**
 * The labelled rows of the attacker's roll-gated modifiers for one target, each whose gate answers yes.
 * @param {AttackCtx | null | undefined} ctx
 * @param {string} attackType
 * @param {string} target
 * @returns {AttackRow[]}
 */
function gatedRows(ctx, attackType, target) {
  const { actor, asked } = askedOf(ctx, attackType);
  if (!actor) return [];
  return rollGatedModifiers(actor, target)
    .filter((row) => reaches(row.spec.forWhat, attackType))
    .filter((row) => gateVerdict(actor, row.gate, asked) === true)
    .map((row) => ({ label: labelOf(row), value: row.value }));
}

/**
 * The rows the attacker's gated modifiers add to an attack throw: one per
 * modifier whose gate answers yes for the attacker's token. Pure over the
 * attack's context; asked once per attack type and again for the preview.
 *
 * @param {AttackCtx | null | undefined} ctx the attack in flight
 * @param {string} attackType `melee` or `missile`
 * @returns {AttackRow[]}
 */
export function rollGateRows(ctx, attackType) {
  return gatedRows(ctx, attackType, "attackThrow");
}

/**
 * The attacker's roll-gated modifiers an attack of this kind does NOT carry now:
 * the ones whose gate answers no, or cannot answer for this context (a gate that
 * reads a target, asked with none). Each is labelled as `rollGateRows` labels a
 * row, so its source and the case it waits on read in one line. They are
 * listed apart and never summed: a gate that holds at the roll adds the row.
 *
 * @param {AttackCtx | null | undefined} ctx the attack, as `rollGateRows` reads it
 * @param {string} attackType `melee`, `missile` or `thrown`
 * @returns {{attack: AttackRow[], damage: AttackRow[]}}
 */
export function rollGateHeldBack(ctx, attackType) {
  const { actor, asked } = askedOf(ctx, attackType);
  /**
   * @param {string} target
   * @returns {AttackRow[]}
   */
  const heldBack = (target) =>
    (actor ? rollGatedModifiers(actor, target) : [])
      .filter((row) => reaches(row.spec.forWhat, attackType))
      .filter((row) => gateVerdict(actor, row.gate, asked) !== true)
      .map((row) => ({ label: labelOf(row), value: row.value }));
  return { attack: heldBack("attackThrow"), damage: heldBack("damage") };
}

/**
 * The rows the attacker's gated `damage` modifiers add to the damage roll, as
 * `rollGateRows` reads the throw's: same context, same label, a row only under a
 * gate that answers yes.
 * @param {AttackCtx | null | undefined} ctx
 * @param {string} attackType
 * @returns {AttackRow[]}
 */
export function rollGateDamageRows(ctx, attackType) {
  return gatedRows(ctx, attackType, "damage");
}

/**
 * The gated multiple of a weapon's dice an attack earns: the largest whole
 * `damageDice` value (two or more) among the actor's rows whose gate answers
 * yes for the attack, as `{times, row}`, or null. A row with no gate always
 * answers; one the gate cannot decide, and an attack whose delivery is not
 * known (`ctx.delivery`, which the `attack` answer records), earns none.
 *
 * @param {AttackCtx | null | undefined} ctx the attack in flight
 * @param {NonNullable<GateContext["item"]> | null | undefined} weapon the weapon
 * @returns {{times: number, row: ConsumedRow} | null}
 */
export function diceMultipleOf(ctx, weapon) {
  const item = weapon ?? null;
  /** @type {AttackCtx} */
  const read = ctx ?? {};
  const { actor, token = null, target = null, targetActor = null, delivery = null } = read;
  if (!actor || !delivery) return null;
  /** @type {GateContext} */
  const asked = { token, target, targetActor, item, type: delivery };
  /** @type {{times: number, row: ConsumedRow} | null} */
  let best = null;
  for (const row of consumedRows(actor, DAMAGE_DICE_TARGET)) {
    if (typeof row.value !== "number" || !Number.isInteger(row.value) || row.value < 2) continue;
    if (row.spec.gate?.kind && gateVerdict(actor, row.spec.gate, asked) !== true) continue;
    if (!best || row.value > best.times) best = { times: row.value, row };
  }
  return best;
}

/** A dice term of a formula: a count (blank for one) and a die, not part of a longer word, a marker or a decimal. */
const DICE_TERM = /(?<![\w@.])(?<count>\d*)d(?<sides>\d+)/giu;

/**
 * A damage formula with the count of every dice term multiplied by `times`
 * (`1d6 + 2` at 2 is `2d6 + 2`), flat terms left alone; null when the formula
 * holds no dice term.
 * @param {string | null | undefined} formula
 * @param {number} times
 * @returns {string | null}
 */
export function multiplyDice(formula, times) {
  const text = formula ?? "";
  if (text.search(DICE_TERM) === -1) return null;
  return text.replaceAll(DICE_TERM, (/** @type {string} */ _m, /** @type {string} */ count, /** @type {string} */ sides) => `${(count === "" ? 1 : Number(count)) * times}d${sides}`);
}

/**
 * The attacks already told about their multiplied dice, so the notice comes once per attack.
 * @type {WeakSet<AttackCtx>}
 */
const toldDice = new WeakSet();

/** @returns {typeof ui.notifications | null} the notification log, null before the interface has one */
function notifier() {
  return typeof ui === "undefined" ? null : ui.notifications;
}

/**
 * The attack seam's contributor.
 * @type {AttackContributor}
 */
const rollGateContributor = {
  // A gate scoped to a race reads the other side's kinds, which come from the classes and races.
  ready: racesReady,
  // A spell carrier's attack throw reads the attacker's gates; its damage has none.
  carriers: ["attack"],
  attack(ctx, attackType, modifiers) {
    // The system's builder asks the throw's modifiers for the chosen type, then the formula, in one build:
    // the delivery recorded here is the one `damageFormula` is asked under.
    if (ctx) ctx.delivery = attackType;
    const rows = rollGateRows(ctx, attackType);
    return rows.length ? [...modifiers, ...rows] : modifiers;
  },
  damage(ctx, attackType, modifiers) {
    const rows = rollGateDamageRows(ctx, attackType);
    return rows.length ? [...modifiers, ...rows] : modifiers;
  },
  damageFormula(item, _mode, formula) {
    const ctx = attackInFlight(item?.parent);
    if (!ctx || typeof formula !== "string") return formula;
    const multiple = diceMultipleOf(ctx, item);
    const multiplied = multiple ? multiplyDice(formula, multiple.times) : null;
    if (multiple === null || multiplied === null) return formula;
    if (!toldDice.has(ctx)) {
      toldDice.add(ctx);
      const part = labelOf({ item: multiple.row.item, gate: multiple.row.spec.gate });
      notifier()?.info(phrase(GATE_PHRASES.diceMultiplied, { times: multiple.times, part }));
    }
    return multiplied;
  },
};

/** Put the roll-gated modifiers on the attack throw. At `ready`, beside the conditions. */
export function installRollGates() {
  addAttackContributor(rollGateContributor);
}
