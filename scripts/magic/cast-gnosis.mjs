/**
 * The `gnosis` cast procedure's pure core (BTA pp. 120-123, 128): what a
 * ceremonial invocation does on the cast seam (`cast-procedure.mjs`), with
 * nothing live in it. FOUNDRY-FREE: no `game`, `ui`, `Roll` or `foundry` is
 * read here, and every live thing arrives in `deps` (`makeGnosisProcedure`).
 *
 * `perform` reads the tables and the actor, throws the dice the resolver asks
 * for (`throwCeremony`), then writes in a fixed order once every die is
 * resolved: the stigma a failure or a botch leaves, the damage a botch does
 * the picked implement set, and on a success the corruption the spell's kind
 * calls for. Every write is keyed by the cast's id (`ceremony-state.mjs`), so a
 * replay writes nothing twice, each write is caught on its own, and `undo`
 * names only what was written. A figure the world did not import is null and
 * its mark writes nothing: the row shows the page alone.
 *
 * Nothing here reads a user's role. A set is written only where the document
 * says the seat owns it (`isOwner`), and the actor's writes are the casting
 * client's, which owns the caster; whether a seat may revert is the seam's.
 *
 * Sections carry lang KEYS plus data and never English: the casting client
 * localizes them. A section is `{key, titleKey, rows}`; a row is `{key,
 * nameKey, detail, total, tips, ...}` (a roll card row's `name`, `detail`,
 * `total` and tip, before localizing) where `detail` is a fragment or null, a
 * `tips` entry is a list of fragments, and a fragment is `{key, data}` (a lang
 * key under `ACKS-MAGIC.gnosis.tip.<key>`, and the data it formats). A fragment of
 * `tip.cite` with a null `cite` stands for the shipped page reference of its
 * `figure`. A row's `reason` is why a mark was not written
 * (`ACKS-MAGIC.gnosis.reason.<reason>`).
 */
import { MODULE_ID, FLAG_SPELL } from "./constants.mjs";
import { resolveCeremony } from "./ceremony.mjs";
import { PACE_KEYS, cleanCell } from "./ceremony-tables.mjs";
import { effectiveLevel, stigmaCount } from "./ceremony-state.mjs";
import { corruptionKindOf } from "./spell-corruption.mjs";
import { parseDurationLine } from "./spell-logic.mjs";
import { PREFIX, bandParts, citeFrag, extemporaneousTick, extraPartsOf, frag, listedParts, partTips } from "./gnosis-parts.mjs";
import { storeChoices, storeOf, storeTrinket, storingParts, trinketBuckets, unstoreTrinket } from "./gnosis-trinket.mjs";
import { IMPLEMENTS_KEY, implementsBucket } from "./cast-implements.mjs";
import { TIME_UNITS } from "../lib/magic-vocab.mjs";
import { abilityMod as readAbilityMod, classLevel as readClassLevel } from "../lib/actor-read.mjs";

/** @typedef {ReturnType<typeof resolveCeremony>} Resolved */
/** @typedef {import("./gnosis-trinket.mjs").CastCtx} CastCtx */
/** @typedef {import("./gnosis-trinket.mjs").Answer} TrinketAnswer */

/** The tradition kind this procedure registers under. */
export const GNOSIS_KIND = "gnosis";

/** The band's partial; the dialog draws it where the procedure's controls are named `procedure.<key>`. */
export const GNOSIS_BAND_TEMPLATE = "modules/acks-extras/templates/magic/cast-gnosis-band.hbs";

/** The blocks the cast leaves to others: `noRoll` is a dry run's own, and `noSetHighEnough` is the implements bucket's (`noSetReaches`). */
const OWNED_ELSEWHERE = Object.freeze(["noRoll", "noSetHighEnough"]);

/** The printed figure a finding answers to, whose shipped page stands in where the world holds no table to cite. */
const FINDING_FIGURE = Object.freeze({ paceNotImported: "pace", nonHastyInCombat: "pace", targetBlank: "grid" });

/** A figure as a finite number, else null (a blank string and a boolean are none). */
const numeric = (v) => (v === null || v === undefined || v === "" || typeof v === "boolean" || !Number.isFinite(Number(v)) ? null : Number(v));

/** Whether a fight holds the caster at this moment of the cast. */
const inFight = (ctx) => ctx?.moment !== "free";

/**
 * The pace a cast is thrown at: the answer's where it names one of `PACE_KEYS`,
 * else the pace a fight allows (the first) while a fight holds the caster, else
 * the second.
 */
export function paceOf(ctx, answer) {
  const asked = answer?.pace;
  if (PACE_KEYS.includes(asked)) return asked;
  return inFight(ctx) ? PACE_KEYS[0] : PACE_KEYS[1];
}

/** The situational part a seat typed: a trimmed finite number (as a string or a number), else null. */
export function situationalOf(answer) {
  const raw = answer?.situational;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  return numeric(raw.trim());
}

/** The prose figure of the world, null where none was read. */
const proseFigure = (prose, name) => (name === "creates" || name === "souls" ? prose?.corruption?.[name] : prose?.[name]) ?? null;

/** The implement set a cast picked, read through `resolve`: the document, or null. */
function pickedSet(answer, resolve) {
  const uuid = answer?.picked?.[IMPLEMENTS_KEY];
  return typeof uuid === "string" && uuid && typeof resolve === "function" ? (resolve(uuid) ?? null) : null;
}

/** The character's Wisdom score, null where the sheet holds none. */
const scoreOf = (actor) => numeric(actor?.system?.scores?.wis?.value);

/**
 * The input `resolveCeremony` takes, from the cast's ctx and the seat's answer.
 * `invokerLevel` is the caster level the cast resolved; `threshold` is the
 * tradition's cap at the character's own level (`capAt`), null where there is
 * none. The input also carries `wisdomScore`, which the resolver ignores and the
 * sections name.
 *
 * @param {CastCtx|null} ctx  the procedure ctx
 * @param {TrinketAnswer} answer  the procedure's answer
 * @param {{prose?: object|null, capAt?: Function|null, readActorState: Function, abilityMod?: Function, wisdomScore?: Function, characterLevel?: Function, resolve?: Function, abilityParts?: (ctx: object) => object[]}} reads  the live readers; `resolve` falls back to `ctx.resolve`
 */
export function gnosisInput(ctx, answer, { prose = null, capAt = null, readActorState, abilityMod = readAbilityMod, wisdomScore = scoreOf, characterLevel = readClassLevel, resolve, abilityParts } = {}) {
  const set = pickedSet(answer, resolve ?? ctx?.resolve);
  const threshold = typeof capAt === "function" ? capAt(ctx?.classItem ?? null, ctx?.tradition ?? null, characterLevel(ctx?.actor)) : null;
  return {
    invocationLevel: ctx?.invocationLevel ?? null,
    invokerLevel: ctx?.casterLevel ?? null,
    pace: paceOf(ctx, answer),
    wisdomMod: Number(abilityMod(ctx?.actor, "wis")),
    wisdomScore: wisdomScore(ctx?.actor),
    situational: situationalOf(answer),
    set: set ? { effectiveLevel: effectiveLevel(set) } : null,
    marks: { stigmaOnFailure: proseFigure(prose, "stigmaOnFailure"), damageOnBotch: proseFigure(prose, "damageOnBotch") },
    stigma: stigmaCount(readActorState(ctx?.actor)),
    threshold: numeric(threshold),
    inCombat: inFight(ctx),
    extraParts: [...storingParts(ctx, answer, prose), ...extraPartsOf(answer, prose, abilityParts?.(ctx) ?? [])],
  };
}

/**
 * Throw the dice a ceremony asks for and resolve it. The natural `1d20` is
 * thrown unless the invoker was hurt (`input.hurt`); while the resolver names a
 * die it still needs (`mishap.pending`) that die is thrown and the throw is
 * resolved again, at most twice: `1d20` for the mishap throw and the mishap
 * table's own die for its face. A face with no die to throw (a table with no
 * rows) is left pending: no die is ever made up. A die the resolver does not
 * ask for is never thrown.
 *
 * @param {object} input  `gnosisInput`'s answer, `hurt` set by the lost path
 * @param {object|null} tables  `readCeremonyTables("gnosis")`
 * @param {(formula: string, o?: {throw: boolean}) => Promise<{total: number, natural?: number, roll?: object}>} rollDie
 *   the live die; `roll` is what rides the cast card. `o.throw` marks a d20 throw (the die the system's Exploding 20s
 *   makes explode), and the answer's `natural` is then the die's first face
 * @returns {Promise<{result: object, rolls: object[], input: object}>} `input` is the input with the dice folded in
 */
export async function throwCeremony(input, tables, rollDie) {
  const rolls = [];
  const throwIt = async (formula, asThrow = false) => {
    const out = await rollDie(formula, { throw: asThrow });
    if (out?.roll) rolls.push(out.roll);
    const total = Number(out?.total);
    // The die's first face is the natural; what an exploded die added beyond it joins the total only.
    const natural = asThrow && Number.isFinite(out?.natural) ? out.natural : total;
    return { natural, explosion: total - natural };
  };
  const thrown = { ...input };
  if (!thrown.hurt) {
    const made = await throwIt("1d20", true);
    thrown.natural = made.natural;
    thrown.explosion = made.explosion;
  }
  let result = resolveCeremony(thrown, tables);
  for (let i = 0; i < 2 && result.mishap?.pending; i++) {
    if (result.mishap.pending === "mishapNatural") {
      const made = await throwIt("1d20", true);
      thrown.mishapNatural = made.natural;
      thrown.mishapExplosion = made.explosion;
    } else {
      const die = result.mishap.die ?? tables?.mishap?.die ?? null;
      if (!die) break;
      thrown.mishapFace = (await throwIt(die)).natural;
    }
    result = resolveCeremony(thrown, tables);
  }
  return { result, rolls, input: thrown };
}

/**
 * A pace's casting time as the spell's flag holds one, `{shape: "timed", value,
 * unit, note: ""}`, read from the pace row's time cell; null where the cell is
 * blank, will not parse, or does not name a fixed time in a `TIME_UNITS` unit,
 * so the spell's own time stands.
 */
export function paceTime(tables, pace) {
  const row = Object.hasOwn(tables?.pace?.paces ?? {}, pace) ? tables.pace.paces[pace] : null;
  const read = parseDurationLine(cleanCell(row?.time));
  if (read.shape !== "fixed" || !Number.isFinite(read.value) || !Object.hasOwn(TIME_UNITS, read.unit)) return null;
  return { shape: "timed", value: read.value, unit: read.unit, note: "" };
}

/**
 * The findings a dry resolve makes, as the seam reads them: `{key, notice,
 * warn, tip}`. `notice` is a Player's block text, `warn` the Judge's "...
 * anyway" text, `tip` the page the figure answers to (empty where a Judge's
 * hand set it; the shipped page of the figure where no table was imported to cite).
 * `noRoll` and `noSetHighEnough` are dropped: the first belongs to a dry run, the
 * second to the implements bucket.
 *
 * @param {object[]} blocks  `resolveCeremony`'s `blocks`
 * @param {{loc: (key: string, data?: object) => string, tables?: object|null}} o  `loc` takes a full lang key
 */
export function gnosisFindings(blocks, { loc, tables = null } = {}) {
  return (blocks ?? [])
    .filter((b) => b && !OWNED_ELSEWHERE.includes(b.key))
    .map((b) => {
      const found = b.byHand ? null : (b.cite ?? (b.key === "nonHastyInCombat" ? (tables?.pace?.byHand ? null : tables?.pace?.cite) : null) ?? null);
      const figure = FINDING_FIGURE[b.key];
      const cite = found ?? (!b.byHand && figure && !(b.key === "nonHastyInCombat" && tables?.pace?.byHand) ? loc(`${PREFIX}.cite.${figure}`) : null);
      const data = { pace: b.pace ?? "", missing: Array.isArray(b.missing) ? b.missing.join(", ") : "", stigma: b.stigma ?? "", threshold: b.threshold ?? "" };
      return { key: b.key, notice: loc(`${PREFIX}.blocked.${b.key}`, data), warn: loc(`${PREFIX}.verdict.${b.key}`, data), tip: cite ?? "" };
    });
}

/**
 * The invocation throw's section: one row, with the target and the outcome.
 * @param {Resolved} result
 * @param {ReturnType<typeof gnosisInput>} input
 */
function throwSection(result, input) {
  const { target, targetSource } = result;
  const targetTips
    = target === null
      ? [citeFrag(targetSource.cite, "grid", targetSource.byHand)]
      : [
          citeFrag(targetSource.cite, "grid", targetSource.byHand),
          frag("tip.target", { level: input.invocationLevel, invoker: input.invokerLevel, column: targetSource.column }),
          ...(result.gridIncludes.length ? [frag("tip.gridIncludes", { parts: [...result.gridIncludes] })] : []),
        ];
  const band = result.pace?.band ?? null;
  const outcomeTips
    = result.outcome !== "botch" ? [] : input.hurt ? [frag("tip.lost")] : [frag("tip.botchBand", { min: band?.min ?? null, max: band?.max ?? null }), citeFrag(result.pace?.cite, "pace", result.pace?.byHand)];
  return {
    key: "throw",
    titleKey: `${PREFIX}.section.throw`,
    rows: [
      {
        key: "throw",
        nameKey: `${PREFIX}.row.throw`,
        detail: frag("row.throwDetail", { pace: input.pace, parts: listedParts(result) }),
        natural: Number.isFinite(input.natural) ? input.natural : null,
        total: result.total,
        target,
        outcome: result.outcome,
        tips: { total: partTips(result, input), target: targetTips, outcome: outcomeTips },
      },
    ],
  };
}

/** The marks section: the corruption and wounds a success wrote, the stigma and set damage a failure or a botch did. Null with nothing to say. */
function marksSection(result, prose, writes) {
  const rows = [];
  const { corruption, stigma, damage } = writes;
  if (corruption) {
    const figure = corruption.kind;
    rows.push({
      key: "corruption",
      nameKey: `${PREFIX}.row.corruption`,
      detail: corruption.written ? frag("row.corruptionDetail", { from: corruption.from, to: corruption.to }) : null,
      total: corruption.written ? corruption.points : null,
      reason: corruption.reason ?? null,
      tips: { total: corruption.multiplier === null ? [citeFrag(prose?.cites?.[figure], figure, prose?.byHand?.[figure] === true)] : [frag("tip.multiplier", { value: corruption.multiplier, level: corruption.level, kind: figure, cite: prose?.cites?.[figure] ?? null, byHand: prose?.byHand?.[figure] === true })] },
    });
    if (corruption.written) {
      rows.push({
        key: "wounds",
        nameKey: `${PREFIX}.row.wounds`,
        detail: frag("row.woundsDetail", { wounds: corruption.wounds, cap: corruption.cap }),
        total: corruption.woundsDue,
        reason: null,
        press: corruption.woundsDue > 0 ? "mortalWounds" : null,
        tips: { total: [frag("tip.wounds", { score: corruption.score, cap: corruption.cap })] },
      });
    }
  }
  if (stigma) {
    rows.push({
      key: "stigma",
      nameKey: `${PREFIX}.row.stigma`,
      detail: stigma.written ? frag("row.stigmaDetail", { from: stigma.from, to: stigma.to, threshold: stigma.threshold }) : null,
      total: stigma.written ? stigma.to : null,
      reason: stigma.reason ?? null,
      tips: { total: [stigma.marks > 0 ? frag("tip.stigmaMarks", { value: stigma.marks, cite: prose?.cites?.stigmaOnFailure ?? null, byHand: prose?.byHand?.stigmaOnFailure === true }) : citeFrag(prose?.cites?.stigmaOnFailure, "stigmaOnFailure", prose?.byHand?.stigmaOnFailure === true)] },
    });
  }
  if (damage) {
    rows.push({
      key: "damage",
      nameKey: `${PREFIX}.row.damage`,
      detail: damage.written ? frag("row.damageDetail", { set: damage.set?.name ?? "", from: damage.from, to: damage.to }) : null,
      total: damage.written ? damage.marks : null,
      reason: damage.reason ?? null,
      tips: { total: [damage.marks > 0 ? frag("tip.damageMarks", { value: damage.marks, cite: prose?.cites?.damageOnBotch ?? null, byHand: prose?.byHand?.damageOnBotch === true }) : citeFrag(prose?.cites?.damageOnBotch, "damageOnBotch", prose?.byHand?.damageOnBotch === true)] },
    });
  }
  return rows.length ? { key: "marks", titleKey: `${PREFIX}.section.marks`, rows } : null;
}

/**
 * The mishap section of a botch: the mishap throw, then the degree or the lost set, then the imported cell. Shown, never run.
 * @param {Resolved} result
 * @param {ReturnType<typeof gnosisInput>} input
 */
function mishapSection(result, input) {
  const m = result.mishap;
  if (!m?.throw) return null;
  const rows = [
    {
      key: "mishapThrow",
      nameKey: `${PREFIX}.row.mishapThrow`,
      detail: null,
      natural: m.throw.natural,
      total: m.throw.total,
      target: result.target,
      passed: m.passed === true,
      tips: { total: partTips(result, input) },
    },
  ];
  if (!m.passed) {
    if (m.setLost) rows.push({ key: "setLost", nameKey: `${PREFIX}.row.setLost`, detail: null, total: null, tips: { detail: [citeFrag(m.cite, "degrees", m.byHand)] } });
    else if (m.degree !== null || result.blocks.some((b) => b.key === "degreeUnreadable")) {
      rows.push({ key: "degree", nameKey: `${PREFIX}.row.degree`, detail: m.degree === null ? null : frag("row.degreeDetail", { word: m.degreeWord ?? "", level: m.shiftedLevel }), total: m.degree, tips: { detail: [citeFrag(m.cite, "degrees", m.byHand)] } });
    }
    if (m.face !== null) {
      rows.push({ key: "mishap", nameKey: `${PREFIX}.row.mishap`, detail: frag("row.mishapDetail", { die: m.die, face: m.face }), cell: m.cell, total: m.face, tips: { detail: [citeFrag(m.cite, "mishap", m.byHand)] } });
    }
  }
  return { key: "mishap", titleKey: `${PREFIX}.section.mishap`, rows };
}

/**
 * The sections a performed cast shows: the invocation throw, the marks it
 * wrote (or would not), and on a botch the mishap. Lang keys and data only.
 *
 * @param {{result: object, input: object, prose: object|null, writes: {stigma: object|null, damage: object|null, corruption: object|null}}} o  `result` and `input` are `throwCeremony`'s; `writes` is what the writes step recorded
 * @returns {object[]}
 */
export function gnosisSections({ result, input, prose = null, writes }) {
  const sections = [throwSection(result, input)];
  const marks = marksSection(result, prose, writes ?? {});
  if (marks) sections.push(marks);
  const mishap = result.outcome === "botch" ? mishapSection(result, input) : null;
  if (mishap) sections.push(mishap);
  return sections;
}

/** Run a write that may throw: its answer, or a `failed` answer after logging, so one write never stops the next. */
async function attempt(fn) {
  try {
    return (await fn()) ?? { written: false, reason: "failed" };
  } catch (error) {
    console.error(`${MODULE_ID} | a gnosis mark could not be written`, error);
    return { written: false, reason: "failed" };
  }
}

/**
 * Write what a resolved throw calls for, in order: stigma (failure, botch),
 * the set's damage (botch), corruption (success). Returns the per-mark record
 * the sections read and the `undo` the card keeps (null where nothing was
 * written).
 */
async function settle({ ctx, input, result, prose, set, castId, deps }) {
  const actor = ctx.actor;
  const at = deps.now?.() ?? ctx.now?.() ?? null;
  const writes = { stigma: null, damage: null, corruption: null };
  const undo = { castId, itemUuid: null, stigma: 0, damage: 0, corruption: null };
  let wrote = false;
  const outcome = result.outcome;

  if (outcome === "failure" || outcome === "botch") {
    const marks = result.stigmaMarks;
    const from = input.stigma ?? 0;
    const w = { marks, written: false, reason: marks > 0 ? null : "noFigure", from, to: from, threshold: input.threshold };
    if (marks > 0) {
      const a = await attempt(() => deps.recordStigma(actor, { castId, at, cause: outcome, marks }));
      w.written = a.written === true;
      w.reason = w.written ? null : (a.reason ?? "failed");
      if (w.written) {
        w.to = stigmaCount(a.state);
        undo.stigma = marks;
        wrote = true;
      }
    }
    writes.stigma = w;
  }

  if (outcome === "botch") {
    const marks = result.damageMarks;
    const w = { marks, written: false, reason: null, set: set ? { uuid: set.uuid ?? null, name: set.name ?? "" } : null, from: null, to: null };
    if (result.mishap?.setLost) w.reason = "setLost";
    else if (!set) w.reason = "noSet";
    else if (marks === 0) w.reason = "noFigure";
    else if (set.isOwner === false) w.reason = "notOwner";
    else {
      w.from = effectiveLevel(set);
      const a = await attempt(() => deps.markItemDamage(set, { castId, marks }));
      w.written = a.written === true;
      w.reason = w.written ? null : (a.reason ?? "failed");
      if (w.written) {
        w.to = Math.max(0, (a.state?.implementLevel ?? 0) - (a.state?.damage ?? 0));
        undo.damage = marks;
        undo.itemUuid = set.uuid ?? null;
        wrote = true;
      }
    }
    writes.damage = w;
  }

  if (outcome === "success") {
    const kind = corruptionKindOf(ctx.spell?.flags?.[MODULE_ID]?.[FLAG_SPELL]?.corruption);
    if (kind !== "none") {
      const multiplier = proseFigure(prose, kind);
      const level = numeric(input.invocationLevel);
      const points = multiplier !== null && level !== null ? multiplier * level : null;
      const w = { kind, multiplier, level, points, written: false, reason: points === null ? "noFigure" : null, from: 0, to: 0, wounds: 0, woundsDue: 0, cap: input.threshold, score: input.wisdomScore };
      if (points !== null) {
        w.from = deps.readActorState(actor).corruption.points;
        w.to = w.from;
        const a = await attempt(() => deps.recordCorruption(actor, { castId, at, points, wisdomScore: input.wisdomScore, cap: input.threshold }));
        w.written = a.written === true;
        w.reason = w.written ? null : (a.reason ?? "failed");
        if (w.written) {
          w.to = a.state.corruption.points;
          w.wounds = a.state.corruption.wounds;
          w.woundsDue = a.woundsDue ?? 0;
          undo.corruption = { points, wounds: w.woundsDue };
          wrote = true;
        }
      }
      writes.corruption = w;
    }
  }
  return { writes, undo: wrote ? undo : null };
}

/**
 * Build the `gnosis` procedure for `registerCastProcedure("gnosis", ...)`.
 *
 * @param {object} deps  every live thing
 * @param {(formula: string) => Promise<{total: number, roll?: object}>} deps.rollDie  throws one die; `roll` rides the cast card
 * @param {(setKey: string) => object|null} deps.readTables  `readCeremonyTables`
 * @param {(actor: object) => object} deps.readActorState  `ceremony-state`'s reader
 * @param {Function} deps.recordStigma  `ceremony-state`'s
 * @param {Function} deps.markItemDamage  `ceremony-state`'s
 * @param {Function} deps.recordCorruption  `ceremony-state`'s
 * @param {Function} deps.unrecordCast  `ceremony-state`'s
 * @param {Function} deps.unmarkItemDamage  `ceremony-state`'s
 * @param {((classItem: object|null, tradition: object|null, level: number) => number|null)|null} [deps.capAt]  the classes feature's `traditionCapAt`
 * @param {(actor: object, key: string) => number} [deps.abilityMod]  defaults to `lib/actor-read`'s
 * @param {(actor: object) => number|null} [deps.wisdomScore]  a character's `system.scores.wis.value`
 * @param {(actor: object) => number} [deps.characterLevel]  defaults to `lib/actor-read`'s `classLevel`
 * @param {(actor: object) => object|null} [deps.classFor]  the class item of an actor, where the ctx names none
 * @param {(uuid: string) => object|null} [deps.resolve]  reads a document synchronously where the ctx has no `resolve`
 * @param {(ctx: object) => object[]} [deps.abilityParts]  the caster's abilities' `ceremony` parts for the spell (`matchAbilities`)
 * @param {(actor: unknown) => boolean} [deps.improvises]  whether the actor may perform an extemporaneous invocation
 * @param {(key: string, data?: object) => string} deps.loc  localizes a full lang key
 * @param {((card: object, options: {rolls: object[], mode: string}) => Promise<*>)|null} [deps.postCastCard]  posts the card `lost` makes
 * @param {() => number} [deps.now]  the world's clock
 * @param {((key: string, data?: object) => string)|null} [deps.bucketLoc]  words the implements bucket, where the default needs the live language
 */
export function makeGnosisProcedure(deps) {
  const reads = (ctx, answer) => {
    const tables = deps.readTables(GNOSIS_KIND) ?? null;
    const prose = tables?.prose ?? null;
    const classItem = ctx?.classItem ?? deps.classFor?.(ctx?.actor) ?? null;
    const full = { ...ctx, classItem };
    const input = gnosisInput(full, answer, { prose, capAt: deps.capAt ?? null, readActorState: deps.readActorState, abilityMod: deps.abilityMod, wisdomScore: deps.wisdomScore, characterLevel: deps.characterLevel, resolve: ctx?.resolve ?? deps.resolve, abilityParts: deps.abilityParts });
    return { tables, prose, full, input };
  };
  const dry = (/** @type {CastCtx} */ ctx, /** @type {TrinketAnswer} */ answer) => {
    const { tables, input, full } = reads(ctx, answer);
    return { tables, input, full, result: resolveCeremony({ ...input, natural: null }, tables) };
  };

  /** Throw, write and word one cast: the shared body of `perform` and `lost`. */
  const run = async (/** @type {CastCtx} */ ctx, /** @type {TrinketAnswer} */ answer, { hurt = false, castId }) => {
    const { tables, prose, full, input } = reads(ctx, answer);
    const thrown = await throwCeremony({ ...input, hurt }, tables, deps.rollDie);
    const set = pickedSet(answer, full.resolve ?? deps.resolve);
    const { writes, undo } = await settle({ ctx: full, input: thrown.input, result: thrown.result, prose, set, castId, deps });
    const sections = gnosisSections({ result: thrown.result, input: thrown.input, prose, writes });
    const kept = await storeTrinket({ ctx: { ...full, resolve: full.resolve ?? deps.resolve }, answer, outcome: thrown.result.outcome, costs: tables?.trinkets ?? null, loc: deps.loc });
    if (!kept) return { ...thrown, sections, undo, stored: false };
    return { ...thrown, sections: [...sections, kept.section], undo: kept.undo ? { castId, ...undo, trinket: kept.undo } : undo, stored: true };
  };

  return {
    label: `${PREFIX}.label`,

    buckets: (/** @type {CastCtx} */ ctx, /** @type {TrinketAnswer} */ answer) => {
      const tables = deps.readTables(GNOSIS_KIND) ?? null;
      const cite = tables?.grid?.byHand ? "" : (tables?.grid?.cite ?? "");
      // A talisman that aids the invocation stands in for the implements (BTA p. 126), so no set is asked for.
      const free = (deps.abilityParts?.(ctx) ?? []).some((p) => p.applies && p.gear);
      return [...(free ? [] : [implementsBucket(ctx, { cite, ...(deps.bucketLoc ? { loc: deps.bucketLoc } : {}) })]), ...trinketBuckets({ ctx, answer, costs: tables?.trinkets ?? null, loc: deps.loc })];
    },

    band: (/** @type {CastCtx} */ ctx, /** @type {import("./gnosis-parts.mjs").Answer & {situational?: unknown} & TrinketAnswer | undefined} */ answer) => {
      const { tables, input, result } = dry(ctx, answer);
      const paceTable = /** @type {import("./gnosis-parts.mjs").PaceTable | undefined} */ (tables?.pace);
      const pace = paceTable?.paces?.[input.pace];
      return {
        template: GNOSIS_BAND_TEMPLATE,
        context: {
          pace: input.pace,
          store: storeChoices(ctx, answer),
          extemporaneous: extemporaneousTick(answer, deps.improvises?.(ctx?.actor) === true),
          situational: typeof answer?.situational === "string" ? answer.situational : (input.situational ?? ""),
          paces: PACE_KEYS.map((key) => {
            const row = tables?.pace?.paces?.[key] ?? null;
            return { key, selected: key === input.pace, time: row?.time ?? null, modifier: row?.modifier ?? null, tip: citeFrag(row?.cite ?? tables?.pace?.cite, "pace", row?.byHand === true) };
          }),
          parts: bandParts(result, input, pace, paceTable),
        },
      };
    },

    verdicts: (/** @type {CastCtx} */ ctx, /** @type {TrinketAnswer} */ answer) => {
      const { tables, result } = dry(ctx, answer);
      return gnosisFindings(result.blocks, { loc: deps.loc, tables });
    },

    stores: (/** @type {CastCtx} */ ctx, /** @type {TrinketAnswer} */ answer) => storeOf(ctx, answer) !== null,

    castingTime: (ctx, answer) => paceTime(deps.readTables(GNOSIS_KIND) ?? null, paceOf(ctx, answer)),

    perform: async (/** @type {CastCtx & {castId: string}} */ ctx, /** @type {TrinketAnswer} */ answer) => {
      const done = await run(ctx, answer, { castId: ctx.castId });
      return { proceed: done.result.outcome === "success" && !done.stored, sections: done.sections, rolls: done.rolls, undo: done.undo };
    },

    lost: async (ctx, declaration) => {
      const pending = declaration?.pending ?? {};
      const castId = ctx.castId ?? declaration?.castId;
      const actor = ctx.actor;
      const characterLevel = deps.characterLevel ?? readClassLevel;
      const invocationLevel = numeric(ctx.invocationLevel) ?? numeric(pending.invocationLevel);
      const casterLevel = numeric(ctx.casterLevel) ?? numeric(pending.casterLevel) ?? characterLevel(actor);
      const lostCtx = { ...ctx, castId, invocationLevel, casterLevel, moment: "resolve", resolve: ctx.resolve ?? deps.resolve };
      const done = await run(lostCtx, pending.procedure ?? {}, { hurt: true, castId });
      if (typeof deps.postCastCard !== "function") return;
      await deps.postCastCard(
        {
          castId,
          spellUuid: ctx.spell?.uuid ?? pending.spellUuid ?? null,
          spellName: ctx.spell?.name ?? "",
          casterUuid: actor?.uuid ?? null,
          casterName: actor?.name ?? "",
          invocationLevel,
          rows: {},
          order: [],
          targets: {},
          entries: {},
          lines: [deps.loc(`${PREFIX}.line.lost`)],
          procedure: { kind: GNOSIS_KIND, sections: done.sections, undo: done.undo },
        },
        { rolls: done.rolls, mode: pending.visibility || "public" },
      );
    },

    revert: async (ctx, undo) => {
      const resolve = ctx.resolve ?? deps.resolve;
      const failures = [];
      const step = async (fn) => {
        try {
          await fn();
        } catch (error) {
          failures.push(error);
        }
      };
      if (undo?.castId && (undo.stigma > 0 || undo.corruption)) await step(() => deps.unrecordCast(ctx.actor, { castId: undo.castId }));
      const item = undo?.castId && undo.itemUuid && typeof resolve === "function" ? resolve(undo.itemUuid) : null;
      if (item) await step(() => deps.unmarkItemDamage(item, { castId: undo.castId }));
      if (undo?.trinket) await step(() => unstoreTrinket({ actor: ctx.actor, undo: undo.trinket, resolve }));
      if (failures.length) throw failures[0];
    },
  };
}
