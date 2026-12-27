/**
 * One-line readings of a spell's effect rows for the Mechanics tab. Spell
 * kinds read their own parameters; the shared kinds read the fields an
 * ability's row would. Foundry-free.
 */
import * as V from "../lib/vocab.mjs";
import { HEAL_DEEDS, vocabLabel, printedFrequencyText, BUILD_ORIGIN, PRINTED_ORIGIN, REGISTER_ORIGIN } from "../lib/magic-vocab.mjs";
import { ownDurationShape } from "./cast-duration.mjs";
import { displayDuration } from "./spell-logic.mjs";

const label = (enumObj, key) => enumObj?.[key]?.label ?? key ?? "";
// Not lib's `signed`: an absent figure is "" and a negative keeps the ASCII hyphen of the row's plain-text summary.
const signed = (x) => (x == null ? "" : `${x >= 0 ? "+" : ""}${x}`);
const list = (set) => [...(set ?? [])].join(", ");

/** How far a fraction may be from the whole step it stands for. */
const STEP_SLACK = 1e-9;

/**
 * A level value as a short phrase: a flat number, or "N (+M/level)". One read at
 * an invocation level is a bare number (`cast-rows.mjs` `flattenAt`).
 * @param {number|{kind?: string, base?: number|null, per?: number, flat?: number|string|null, breakpoints?: Array<{value: number|string, atLevel: number}>}|null|undefined} v
 * @param {(value: number|string) => string} [labelOf]
 * @returns {string}
 */
export function valueText(v, labelOf) {
  if (typeof v === "number") return labelOf ? labelOf(v) : String(v);
  if (!v) return "";
  // A step gained once in several levels reads as the page writes it, never as a fraction.
  if (v.kind === "perLevel" && v.base != null && v.per && v.per > 0 && v.per < 1) {
    const every = Math.round(1 / v.per);
    if (Math.abs(every * v.per - 1) < STEP_SLACK) return Math.abs(v.base - v.per) < STEP_SLACK ? `1 per ${every} levels` : `${v.base} (+1 per ${every} levels)`;
  }
  if (v.kind === "perLevel" && v.base != null) {
    if (v.base === v.per) return `${v.base}/level`;
    return `${v.base} (${signed(v.per)}/level)`;
  }
  if (v.kind === "breakpoints" && v.breakpoints?.length) {
    return v.breakpoints.map((b) => `${b.value} @${b.atLevel}`).join(", ");
  }
  if (v.flat == null) return "";
  return labelOf ? labelOf(v.flat) : String(v.flat);
}

/**
 * A rolled row's dice with what its caster level adds, as the page's formula reads.
 * @param {{roll?: string, rollBonus?: Parameters<typeof valueText>[0], rollBonusMax?: Parameters<typeof valueText>[0], throwDice?: Parameters<typeof valueText>[0], throwDiceMax?: Parameters<typeof valueText>[0]}} e
 */
const rollText = (e) => {
  const added = valueText(e.rollBonus);
  const most = valueText(e.rollBonusMax);
  const dice = valueText(e.throwDice);
  const mostDice = valueText(e.throwDiceMax);
  return [e.roll, dice && `× ${dice} a hit`, dice && mostDice && `(at most ${mostDice})`, added && `plus ${added}`, added && most && `(at most ${most})`].filter(Boolean).join(" ");
};

/** The subject that leads a line when it is not the caster's own. */
const subject = (e) => (e.appliesTo && e.appliesTo !== "self" ? `${label(V.EFFECT_SUBJECTS, e.appliesTo)}: ` : "");

const qualifier = (e, extra = []) => {
  const parts = [...extra, e.condition, e.note].filter(Boolean);
  return parts.length ? ` (${parts.join("; ")})` : "";
};

/**
 * What a spell row says about when it lasts, where it repeats and who is
 * exempt, as short phrases from the vocabulary's own labels: a lasting that is
 * not the plain once or the whole duration, a repeat with its moment, throw and
 * target, a size exemption, a reach of Hit Dice, a figure multiplied against a kind, a row no saving throw governs, what ends its record
 * and the conditions it writes with no clock. The figure of a `rounds` lasting is
 * the row's formula as it was read, shown beside the lasting.
 * @param {Record<"lasts"|"rounds"|"recur"|"recurAt"|"recurSave"|"recurTarget"|"saveEffect", string|undefined> & {exemptSizeFrom?: string, exemptSizeOver?: string, endsOn?: Iterable<string>, type?: string, hdCap?: object, hdBelow?: object, lastsFor?: {value?: number|null, unit?: string, perLevel?: boolean}, timesVs?: {times?: number|null, kinds?: string[]}}} e
 */
export function castParts(e) {
  const out = [];
  if (e.lasts === "nextTurn" || e.lasts === "followingTurn") out.push(vocabLabel("effectLasts", e.lasts));
  else if (e.lasts === "rounds") out.push([vocabLabel("effectLasts", e.lasts), e.rounds].filter(Boolean).join(" "));
  else if (e.lasts === "own") out.push(displayDuration(ownDurationShape(e)) || vocabLabel("effectLasts", e.lasts));
  if (e.recur && e.recur !== "none") {
    out.push(
      [vocabLabel("effectRecur", e.recur), e.recurAt && vocabLabel("effectRecurMoment", e.recurAt), e.recurSave && vocabLabel("effectRecurSave", e.recurSave), e.recurTarget && vocabLabel("effectRecurTarget", e.recurTarget)]
        .filter(Boolean)
        .join(", "),
    );
  }
  if (e.saveEffect === "none" || e.saveEffect === "passed") out.push(vocabLabel("saveEffect", e.saveEffect));
  if (e.endsOn?.length) out.push(`ends on: ${list(e.endsOn)}`);
  if (e.untimed?.length) out.push(`no clock: ${[...e.untimed].map((c) => label(V.CONDITION_KEYS, c)).join(", ")}`);
  if (valueText(e.hdCap)) out.push(`up to ${valueText(e.hdCap)} HD`);
  if (valueText(e.hdBelow)) out.push(`under ${valueText(e.hdBelow)} HD`);
  if (e.timesVs?.times && e.timesVs.kinds?.length) out.push(`×${e.timesVs.times} against ${list(e.timesVs.kinds)}`);
  if (e.exemptSizeFrom) out.push(`exempt from size: ${label(globalThis.acksExtras?.monsters?.config?.SIZES, e.exemptSizeFrom)}`);
  if (e.exemptSizeOver) out.push(`exempt above size: ${label(globalThis.acksExtras?.monsters?.config?.SIZES, e.exemptSizeOver)}`);
  return out;
}

/**
 * A row's reading. A summon row names its creature through `nameOf`, a
 * synchronous lookup the caller passes (the spell sheet resolves the ref in
 * the world); a ref it cannot name reads as written.
 * @param {object} e  the effect row
 * @param {{nameOf?: (ref: string) => string|null}} [o]
 * @returns {{kind: string, text: string, option: string}} the row's kind label, its
 *   reading, and the name of its option within its choice group (blank for none)
 */
export function describeSpellEffect(e, o = {}) {
  const { kind, text, lead } = readEffect(e, o);
  // A line read alone (a card, a dialog row) names a tracked kind; a list with its own kind column does not.
  return { kind, text: lead ? (text === "—" ? kind : `${kind}: ${text}`) : text, option: e.pickOption || "" };
}

/**
 * One effect row as the Mechanics tab lists it: its reading and option, whether
 * the import wrote it (`register`) or a hand did, and the fields a capture left
 * blank, named by the editor's labels. The page reference rides beside the list;
 * no wording says the figure is missing beyond that the field is blank.
 * @param {object} row  the effect row
 * @param {number} index  its place in the spell's rows
 * @param {object} [o]
 * @param {(ref: string) => string|null} [o.nameOf]  a summon row's creature lookup
 * @param {string} [o.cite]  the spell's page reference
 * @param {(name: string) => string} [o.fieldLabel]  a field's editor label
 * @param {(key: string, data?: object) => string} [o.say]  the sheet's lang reader, `ACKS-MAGIC.<key>`
 */
export function effectRowView(row, index, { nameOf, cite = "", fieldLabel = (name) => name, say = (key) => key } = {}) {
  const blank = [...(row.unread ?? [])].map(fieldLabel);
  return {
    index,
    ...rowReading(row, nameOf),
    ...originOf(row.origin, say),
    unread: blank.length ? say("mech.unread", { fields: blank.join(", ") }) : "",
    cite,
  };
}

/**
 * The mark of each hand a row may come from: the import's, the Build tab's, or a person's.
 * @type {Record<string, [icon: string, words: string]>}
 */
const ORIGINS = { [REGISTER_ORIGIN]: ["fa-book", "mech.originRegister"], [BUILD_ORIGIN]: ["fa-hammer", "mech.originBuild"], [PRINTED_ORIGIN]: ["fa-hammer", "mech.originPrinted"], hand: ["fa-hand", "mech.originHand"] };

/**
 * Who wrote a row, and its mark on the list.
 * @param {string | undefined} written
 * @param {(key: string) => string} say
 */
function originOf(written, say) {
  const origin = written && Object.hasOwn(ORIGINS, written) ? written : "hand";
  const [originIcon = "", words = ""] = ORIGINS[origin] ?? [];
  return { origin, originIcon, originLabel: say(words) };
}

/** The kind and text a list with its own kind column shows: the text never repeats the kind. */
function rowReading(row, nameOf) {
  const { kind, text } = readEffect(row, { nameOf });
  return { kind, text, option: row.pickOption || "" };
}

/**
 * A summon row's creature by the caller's lookup, or its ref as written where the lookup names none or fails.
 * @param {{ref?: string}} row
 * @param {((ref: string) => string | null) | undefined} nameOf
 * @returns {string}
 */
export function creatureOf({ ref = "" }, nameOf) {
  if (!ref || typeof nameOf !== "function") return ref;
  try {
    return nameOf(ref) || ref;
  } catch {
    return ref;
  }
}

/**
 * What a row does: its kind, and its reading with its subject and its qualifiers.
 * @param {object} e
 * @param {{nameOf?: (ref: string) => string | null}} [o]
 * @returns {{kind: string, text: string, lead?: boolean}}
 */
export function readEffect(e, { nameOf } = {}) {
  const kind = label(V.EFFECT_TYPES, e.type);
  const /** @type {{value?: Parameters<typeof valueText>[0], max?: Parameters<typeof valueText>[0], hdCap?: Parameters<typeof valueText>[0], healKind?: string}} */ figures = e;
  const n = valueText(figures.value);
  switch (e.type) {
    case "modifier": {
      // A flat number reads signed; a per-level phrase reads as written.
      const amount = n === "" ? "" : Number.isFinite(Number(n)) ? signed(Number(n)) : n;
      const extra = [e.forWhat, e.mode === "set" ? "set" : "", e.attackKinds?.length ? list(e.attackKinds) : "", e.ownSave ? "on the spell's own save" : "", e.pickKind ? "kind picked at the cast" : ""];
      return {
        kind,
        text: `${subject(e)}${label(V.MODIFIER_TARGETS, e.target) || e.target || ""} ${amount}${qualifier(e, extra)}`.trim(),
      };
    }
    case "damage":
      return { kind, text: `${subject(e)}${[rollText(e) || n, list(e.damage)].filter(Boolean).join(" ")}${qualifier(e, castParts(e))}` };
    case "heal":
      return { kind, text: `${subject(e)}${[label(HEAL_DEEDS, figures.healKind), rollText(e) || n].filter(Boolean).join(": ")}${qualifier(e, castParts(e))}` };
    case "ignite":
      return { kind, text: `${subject(e)}${qualifier(e, castParts(e)).trim()}`.trim() || "—" };
    case "summon": {
      const creature = creatureOf(e, nameOf);
      // `max` is the count's ceiling at the caster level (a level value, read as `value` is).
      const ceiling = valueText(figures.max);
      const cap = valueText(figures.hdCap);
      return {
        kind,
        text: `${[vocabLabel("summonFormat", e.summonFormat), e.amount ? `${e.amount}×` : "", ceiling ? `up to ${ceiling}${e.maxHd ? " HD in all" : ""}` : "", [...(e.vsKinds ?? [])].join(" or "), creature, cap ? `of ${cap} HD at most` : "", n ? `${n} HD` : "", vocabLabel("controlKind", e.control)]
          .filter(Boolean)
          .join(" ")}${qualifier(e)}`,
      };
    }
    case "control":
      return { kind, text: `${subject(e)}${vocabLabel("controlKind", e.control)}${qualifier(e)}`.trim() || "—" };
    case "conditionGrant":
    case "conditionRemove": {
      const conds = [...(e.conditions ?? [])].map((c) => label(V.CONDITION_KEYS, c)).join(", ");
      return { kind, text: `${subject(e)}${e.type === "conditionRemove" ? "cures " : ""}${conds || "—"}${qualifier(e, castParts(e))}` };
    }
    case "immunity":
    case "resistance":
    case "susceptibility":
      return {
        kind,
        text: `${subject(e)}${[list(e.damage), list(e.effects), list(e.conditions)].filter(Boolean).join("; ") || (e.note ? "" : "—")}${qualifier(e)}`,
      };
    case "sense":
      return { kind, text: `${subject(e)}${label(V.SENSE_TYPES, e.sense) || label(V.VISION_TYPES, e.vision)}${e.range ? ` ${e.range}'` : ""}${qualifier(e)}` };
    case "movement":
      return { kind, text: `${subject(e)}${label(V.MOVEMENT_TYPES, e.movementMode)}${n ? ` ${n}'` : ""}${qualifier(e)}` };
    case "spellLike":
      return { kind, text: [e.spellRef?.name || e.spell, printedFrequencyText(e.frequency, e.frequencyText) || label(V.SPELL_LIKE_FREQ, e.frequency)].filter(Boolean).join(" — ") || "—" };
    case "resource":
      return { kind, text: `${e.action || ""} ${label(V.RESOURCE_KINDS, e.resource)}${e.amount ? ` ×${e.amount}` : ""}`.trim() || "—" };
    case "throw":
      return { kind, text: `${e.forWhat ? `${e.forWhat} ` : ""}throw ${n}+${qualifier(e)}` };
    case "limitation":
    case "capability":
      return { kind, text: `${e.restriction || e.note || e.condition || "—"}${e.attackKinds?.length ? ` (${list(e.attackKinds)})` : ""}` };
    default: {
      // The tracked-only spell kinds (wall, illusion, teleport, …) read as
      // their kind, their subject, their value, the effects a row holds back
      // and their qualifier: what a cast records.
      const held = [...(e.effects ?? [])].map((k) => label(V.EFFECT_KEYS, k)).join(", ");
      // A light row also reads the radius it sheds at each level it has one for.
      const radii = e.type === "light" ? ["daylight", "bright", "dim"].filter((band) => Number.isFinite(e.lightBands?.[band])).map((band) => `${band} ${e.lightBands[band]}'`).join(", ") : "";
      const bits = [n, e.type === "ward" ? list(e.vsKinds) : "", e.range ? `${e.range}'` : "", radii, held].filter(Boolean).join(" ");
      const rest = `${subject(e)}${bits}${qualifier(e)}`.replaceAll(/ {2,}/g, " ").trim();
      return { kind, text: rest || "—", lead: true };
    }
  }
}
