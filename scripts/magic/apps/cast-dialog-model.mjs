/* global game */
/**
 * What the cast dialog shows and answers, as plain data: Foundry-free, so the
 * window (`cast-dialog.mjs`) is only the wiring around it. The seat's answer
 * lives in one `state` object (mode, picks, kind, weapons by holder, throw
 * splits by token uuid, caster level, situational figure, the save toggle,
 * the tradition's procedure answer, visibility), and `dialogContext(ctx, state)` reads the cast's live questions
 * (`ctx.levelAt`, `ctx.verdictsAt`, `ctx.reachAt`, `ctx.gatesAt`,
 * `ctx.pendingAt`) against it on every render, so a re-render keeps what was
 * typed and a changed bucket re-reads its verdicts. The bucket is the seat's own
 * `game.user.targets`: `resolveDrop` says which token an Actor or Token drop
 * targets, and `untarget` releases one, with no other list kept.
 */
import { rowsForMode } from "../cast-rows.mjs";
import { describeSpellEffect } from "../describe.mjs";
import { instancesTip } from "../cast-instances.mjs";
import { levelTip } from "../cast-ability-tips.mjs";
import { gateReason, gateTip } from "../cast-gates.mjs";
import { rollsAmount, rollsDispel } from "../cast-kinds.mjs";
import { needsBearer, kindChoices, saveModifierOf } from "../cast-mods.mjs";
import { FIELD_KIND } from "../../lib/field-spec.mjs";
import { bucketView, BUCKET_LANG_PREFIX, BUCKET_ACTIONS } from "../../lib/bucket.mjs";
import { makeLoc, tenths } from "../../lib/util.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { invocationFigure } from "../cast-level.mjs";
import { procedureHeading } from "../cast-procedure.mjs";
import { seatLabel } from "../../lib/summons-logic.mjs";
import { rowInInvocationRange } from "../../lib/vocab.mjs";
import { fightPhrase } from "../declared-fight.mjs";

/** The visibility modes the dialog offers, as lib's roll dialog offers them. */
export const VISIBILITY_MODES = ["public", "gm", "blind", "self"];

const CAST_PREFIX = "ACKS-MAGIC.cast";
const loc = makeLoc(CAST_PREFIX);

/** The text of a range verdict's tooltip: the targets out of range with each measured distance, then the range's parts (figure and source) and the spell's page reference. */
export function rangeTip(v, cite) {
  const targets = v.out.map((t) => loc("tip.rangeTarget", { name: t.name, gap: tenths(t.gap) })).join("; ");
  const parts = (v.parts ?? []).map((p) => loc(`tip.rangePart.${p.key}`, { value: Math.round(p.value * 100) / 100 })).join(" · ");
  return loc("tip.range", { targets, limit: tenths(v.limit), parts, cite });
}

/** The text of the count's tooltip: the figure with the parts it is made of (`targetCount`) and the page reference; the page reference alone where the count is blank. */
export function countTip(count, parts, cite) {
  if (count == null || !parts?.length) return cite ? loc("tip.cite", { cite }) : "";
  const made = parts.map((p) => loc(`tip.countPart.${p.key}`, { value: p.value })).join(" · ");
  return loc("tip.count", { count, parts: made, cite });
}

/* -------------------------------------------- */
/*  Effect rows: tone and symbol                */
/* -------------------------------------------- */

/** The tone of a row's cell, in the character sheet's three tones: harm is `neg`, a buff or a grant `pos`, anything else the spell's own record `ts`. */
const ROW_TONE = Object.freeze({
  conditionGrant: "neg",
  ignite: "neg",
  damage: "neg",
  slay: "neg",
  destroyItem: "neg",
  heal: "pos",
  conditionRemove: "pos",
  modifier: "pos",
  ward: "pos",
  modifies: "pos",
  grants: "pos",
  immunity: "pos",
});

/** The glyph a row wears where it has no status image of its own. */
const ROW_ICON = Object.freeze({
  conditionGrant: "fa-solid fa-circle-exclamation",
  ignite: "fa-solid fa-fire",
  damage: "fa-solid fa-burst",
  slay: "fa-solid fa-crow acks-extras-gi--raven",
  destroyItem: "fa-solid fa-hammer",
  heal: "fa-solid fa-heart",
  conditionRemove: "fa-solid fa-eraser",
  modifier: "fa-solid fa-plus-minus",
  ward: "fa-solid fa-shield",
  modifies: "fa-solid fa-sliders",
  grants: "fa-solid fa-hand-sparkles",
  immunity: "fa-solid fa-shield-halved",
  summon: "fa-solid fa-paw",
  transform: "fa-solid fa-frog",
  illusion: "fa-solid fa-masks-theater",
  wall: "fa-solid fa-trowel-bricks",
  limitation: "fa-solid fa-comment",
});

/**
 * One spell row as an effect row of the dialog: the character sheet's cell
 * (tone, and the status image where the row is a condition, else a glyph) and
 * the row read as the card reads it.
 *
 * @param {object} row
 * @param {(id: string) => string|null} [statusImg]  the image of a status id
 * @returns {{tone: string, icon: string, img: string, text: string}}
 */
export function effectRow(row, statusImg = () => null) {
  const status = row?.type === "conditionGrant" ? statusImg(Array.from(row.conditions ?? [])[0]) : null;
  return {
    tone: ROW_TONE[row?.type] ?? "ts",
    icon: ROW_ICON[row?.type] ?? "fa-solid fa-wand-sparkles",
    img: status ?? "",
    text: describeSpellEffect(row).text,
  };
}

/* -------------------------------------------- */
/*  The answer's state                          */
/* -------------------------------------------- */

/** @typedef {Record<string, string>} Picks The option picked in each group, by group id. */

/** @typedef {{value: string, name?: string, amount?: unknown, source?: object | null, opens?: boolean, img?: string}} Creature */

/** @typedef {{id: string, options?: Array<{token: string, rows: Array<{row: object}>}>, rows: Array<{key: string, row: object}>}} PickGroup */

/** @typedef {{uuid: string, weapons: Array<{id: string, name?: string, magic?: boolean}>, pick?: string, sure?: boolean}} WeaponHolder `sure` says exactly one of its weapons is equipped. */

/** @typedef {{value: number | null, source?: string, cap?: number | null, offered?: boolean}} LevelRead */

/** @typedef {{key: string, pick?: string, option?: string, split?: Record<string, number>, row?: object, count?: object}} Split */

/** @typedef {{mode: string, picks: Picks, pickKind: string, items: Record<string, string>, allocation: Record<string, Record<string, string>>, allowed: string[], casterLevel: string | number, invocationLevel: string | number | null, situational: string | number, saveMod: boolean, amount: string | number, procedure: Record<string, unknown>, visibility: string, ritualLocation: string, summon?: {ref?: string, count?: string, name?: string, img?: string}}} DialogState What the window holds. */

/**
 * The cast's context (`askContext` in `cast-spell.mjs`), as far as the window's state and answer read it.
 * @typedef {object} DialogCtx
 * @property {boolean} [board]  a right click asked for the whole window
 * @property {boolean} [project]  the cast is a finished ritual project's, pressed from its Choose… and not from a Cast
 * @property {Partial<DialogState> | null} [saved]  what the spell keeps of an earlier board
 * @property {(entry: object | null) => unknown} [keep]
 * @property {boolean} [stage]  whether the seat views a scene a target could stand on
 * @property {Record<string, unknown> | null} [initial]
 * @property {{locations?: Array<{uuid: string}>, level?: number}} [ritual]
 * @property {{creatures?: Creature[], open?: {amount?: unknown} | null, at?: (pick: object, at: object) => object | null, where?: (inv: number | null, picks: Picks) => {open: {amount: number} | null} | null, party?: {name?: string} | null} | null} [summon]
 * @property {string[]} [modes]
 * @property {{key: string, label: string, source: {key: string, icon: string}, selected: boolean}[]} [payLists]  the lists the spell is held for
 * @property {object[]} [rows]
 * @property {Record<string, PickGroup[]>} [groups]
 * @property {(mode: string, invocation: number | null) => PickGroup[]} [groupsAt]
 * @property {LevelRead} [level]
 * @property {boolean} [levelNeeded]
 * @property {(typed: string | number, mode?: string) => LevelRead} [levelAt]
 * @property {Record<string, LevelRead>} [invocation]
 * @property {(mode: string, typed: string | number | null) => LevelRead} [invocationAt]
 * @property {WeaponHolder[]} [holders]
 * @property {Array<{uuid: string, name?: string, img?: string}>} [targets]
 * @property {Record<string, Split[]>} [instances]
 * @property {(mode: string, invocation: number | null) => Split[]} [instancesAt]
 * @property {{at: (mode: string, answer: object, level: number | null, invocation: number | null) => {answer?: object, buckets?: object[]}} | null} [procedure]
 * @property {(mode: string, picks: Picks, level: number | null, allocation: object, invocation: number | null, procedure: object, summons?: object | null) => Array<{key: string, severity: string}>} [verdictsAt]
 * @property {() => DialogCtx} [refresh]
 */

/**
 * The context as it stands at an invocation level and under the picks: a spell whose summoning is of other levels or options summons nothing here, and an open band opens on the standing row's count.
 * @param {DialogCtx} ctx
 * @param {number | null} inv
 * @param {Picks} picks
 * @returns {DialogCtx}
 */
function summoningAt(ctx, inv, picks) {
  if (!ctx.summon?.where) return ctx;
  const here = ctx.summon.where(inv, picks);
  return { ...ctx, summon: here && { ...ctx.summon, ...here } };
}

/** The label a seat reads for a creature it cannot open. */
const neutralLabel = () => game.i18n.localize("ACKS-LIB.summons.neutral");

/**
 * The creatures the Summon band offers, flat: each row's creature where the spell names one. `amount` is the count a row opens on; `opens` is whether the seat can open the creature, true only where the cast says so. A creature no row names at the invocation level `inv` is left out. Empty where the cast summons nothing or the rows name no creature (the band then takes a dropped one).
 * @param {DialogCtx} ctx
 * @param {number|null|undefined} inv
 * @returns {Array<Creature & {name: string, amount: number}>}
 */
function summonOptions(ctx, inv) {
  const s = ctx.summon;
  if (!s?.creatures?.length) return [];
  const known = Number.isInteger(inv);
  const standing = s.creatures.flatMap((c) => {
    const rung = known ? c.rungs?.find((r) => rowInInvocationRange(r, inv)) : c.rungs?.[0];
    return known && c.rungs?.length && !rung ? [] : [{ ...c, amount: rung?.amount ?? c.amount }];
  });
  return standing.map((c, i) => ({ value: c.value, name: c.name || game.i18n.format("ACKS-LIB.summons.creatureN", { n: i + 1 }), amount: Number(c.amount) || 0, source: c.source ?? null, opens: c.opens === true }));
}

/**
 * The creature dropped on an open Summon band, with its name and picture read
 * from the world; null where none is held. The open row's own count is the one
 * it opens on. The drop handler took only a creature the seat can open, so a
 * dropped creature opens.
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @returns {(Creature & {name: string, amount: number}) | null}
 */
function droppedCreature(ctx, state) {
  const ref = (state.summon?.ref ?? "").trim();
  if (!ctx.summon?.open || !ref) return null;
  const doc = /** @type {{name?: string, img?: string} | null} */ (globalThis.fromUuidSync?.(ref) ?? null);
  return { value: ref, name: state.summon?.name ?? doc?.name ?? "", img: state.summon?.img ?? doc?.img ?? "", amount: Number(ctx.summon.open.amount) || 0, source: null, opens: true };
}

/**
 * The creature and count the Summon band stands on: the seat's creature where
 * it is still offered, else the first, or on an open band the creature dropped
 * on it; the seat's typed count, else the row's own count, else one. Null where
 * the cast summons nothing or no creature is offered or dropped.
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @returns {{ref: string, count: number, name: string, source: object|null, opens: boolean}|null}
 */
export function summonPick(ctx, state) {
  const options = summonOptions(ctx, invocationOf(ctx, state, state.mode).value);
  const chosen = options.find((o) => o.value === state.summon?.ref) ?? options[0] ?? droppedCreature(ctx, state);
  if (!chosen) return null;
  const typed = (state.summon?.count ?? "").trim();
  // A count under one reads as one, as the cast does (`ANSWER_FIELDS.summon`), so the band shows and judges the figure the cast uses.
  const count = typed !== "" && Number.isFinite(Number(typed)) ? Math.max(1, Math.trunc(Number(typed))) : chosen.amount || 1;
  return { ref: chosen.value, count, name: chosen.name, source: chosen.source, opens: chosen.opens, ...(chosen.img !== undefined ? { img: chosen.img } : {}) };
}

/**
 * The first option of every group the spell offers, by group id.
 * @param {DialogCtx} ctx
 * @returns {Picks}
 */
const firstPicks = (ctx) =>
  Object.fromEntries((ctx.modes ?? []).flatMap((m) => (ctx.groups?.[m] ?? []).map((g) => [g.id, (g.options ?? g.rows.map((e) => ({ token: e.key })))[0]?.token ?? ""])));

/**
 * The Summon band's reading: the context as it stands here (`summoningAt`), the creature and count the band stands on, and that pick weighed.
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @param {{mode: string, level: number|null, inv: number|null, picks: Picks, declaring: boolean}} at
 */
function summoningRead(ctx, state, at) {
  const here = summoningAt(ctx, at.inv, at.picks);
  const pick = summonPick(here, state);
  return { here, pick, judged: pick ? (here.summon?.at?.(pick, at) ?? null) : null };
}

/**
 * The state a fresh dialog starts on: the first form, the first option of each
 * group, the first kind, no weapon yet (a holder's pick starts on its default),
 * no typed split, no typed level, the save toggle off, the tradition's procedure
 * answering nothing yet. A context that carries
 * `initial` (a declaration reopened at the turn) starts on that answer instead,
 * each field it names: the answer is copied, so the stored record is never
 * written through. One that carries `saved` (what the spell keeps, `cast-click.mjs`)
 * starts on the fields it names.
 *
 * @param {DialogCtx} ctx
 * @param {{visibility?: string}} [o]
 * @returns {DialogState}
 */
export function initialState(ctx, { visibility = "public" } = {}) {
  // Where the level is asked it opens on the one the cast stands at (an item's own), else on the tradition's cap (R.1); with neither it opens blank, never defaulted.
  const first = ctx.invocation?.[ctx.modes?.[0] ?? "normal"];
  const preset = first?.offered ? String(invocationFigure(first.value) ?? invocationFigure(first.cap) ?? "") : "";
  // The Summon band opens on the first creature it offers, its count blank so the row's own count stands until the seat types one.
  const offered = summonOptions(ctx, invocationFigure(preset));
  const base = { mode: ctx.modes?.[0] ?? "normal", picks: firstPicks(ctx), pickKind: "", items: {}, allocation: {}, allowed: [], casterLevel: "", invocationLevel: preset, situational: "", saveMod: false, amount: "", procedure: {}, visibility, ritualLocation: "", ...(ctx.summon ? { summon: { ref: offered[0]?.value ?? "", count: "" } } : {}) };
  const from = ctx.initial;
  if (!from) return ctx.saved ? { ...base, ...ctx.saved, picks: { ...base.picks, ...ctx.saved.picks } } : base;
  const given = Object.fromEntries(Object.keys(base).filter((key) => key !== "summon" && from[key] !== undefined && from[key] !== null).map((key) => [key, from[key]]));
  return {
    ...base,
    ...given,
    // A declared summons reopens on its creature and count, copied.
    ...(ctx.summon && from.summon?.ref ? { summon: { ref: String(from.summon.ref), count: from.summon.count != null ? String(from.summon.count) : "" } } : {}),
    picks: { ...base.picks, ...from.picks },
    items: { ...from.items },
    // The procedure's answer is plain data, copied so the stored record is never written through.
    procedure: JSON.parse(JSON.stringify(from.procedure ?? {})),
    allocation: Object.fromEntries(Object.entries(from.allocation ?? {}).map(([row, split]) => [row, { ...split }])),
  };
}

/**
 * The invocation level as the seat holds it, read by the cast (`ctx.invocationAt`): `{value, source, cap, reads, offered, ladder, classLevel}`; a context that reads none offers none.
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @param {string} mode
 * @returns {LevelRead}
 */
function invocationOf(ctx, state, mode) {
  if (ctx.invocationAt) return ctx.invocationAt(mode, state.invocationLevel);
  // A context that reads the level only as it opened holds the level it stands at, and none where it is not asked.
  const held = ctx.invocation?.[mode] ?? {};
  return { ...held, value: held.offered === true ? (held.value ?? null) : null };
}

/**
 * The pick groups of a mode at an invocation level: the cast's own reading at that level, else the groups it opened with.
 * @param {DialogCtx} ctx
 * @param {string} mode
 * @param {number | null} inv
 * @returns {PickGroup[]}
 */
const groupsOf = (ctx, mode, inv) => (ctx.groupsAt ? ctx.groupsAt(mode, inv) : (ctx.groups?.[mode] ?? []));

/**
 * The tokens each pick group of a mode offers.
 * @param {DialogCtx} ctx
 * @param {string} mode
 * @param {number | null} inv
 * @returns {Array<{id: string, tokens: string[]}>}
 */
export const optionsOf = (ctx, mode, inv) => groupsOf(ctx, mode, inv).map((g) => ({ id: g.id, tokens: (g.options ?? g.rows.map((e) => ({ token: e.key }))).map((o) => o.token) }));

/**
 * The picks that stand for a mode: the state's, else each group's first option; a pick the level's groups no longer offer starts on the group's first again.
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @param {string | null} [mode]
 * @param {number | null} [inv]
 * @returns {Picks}
 */
function picksOf(ctx, state, mode = null, inv = null) {
  const held = { ...firstPicks(ctx), ...state.picks };
  if (!ctx.groupsAt || !mode) return held;
  for (const group of groupsOf(ctx, mode, inv)) {
    const tokens = (group.options ?? group.rows.map((e) => ({ token: e.key }))).map((o) => o.token);
    if (!tokens.includes(held[group.id])) held[group.id] = tokens[0] ?? "";
  }
  return held;
}

/**
 * The weapon this holder's pick stands on: the seat's pick where the holder still carries it, else the holder's default.
 * @param {WeaponHolder} holder
 * @param {DialogState} state
 * @returns {string | undefined}
 */
const weaponOf = (holder, state) => {
  const asked = state.items[holder.uuid];
  return holder.weapons.some((w) => w.id === asked) ? asked : holder.pick;
};

/**
 * The kinds a `pickKind` select offers for the rows that stand, and the one that stands (the seat's, else the first).
 * @param {Array<{row: object}>} kept
 * @param {DialogState} state
 * @returns {{options: string[], value: string}}
 */
const kindOf = (kept, state) => {
  const options = kindChoices(kept);
  return { options, value: options.includes(state.pickKind) ? state.pickKind : (options[0] ?? "") };
};

/** The location a ritual dialog stands on: the seat's pick where the caster is still linked to it, else the first location. */
export const ritualLocationOf = (ctx, state) => {
  const places = ctx.ritual?.locations ?? [];
  return places.some((l) => l.uuid === state.ritualLocation) ? state.ritualLocation : (places[0]?.uuid ?? "");
};

/**
 * What the ritual dialog shows: the caster and the spell, the Ritual band (the locations the caster is linked to, or the reason there is none)
 * and a footer whose one answer opens the project. Nothing of the ordinary cast's bands is drawn.
 */
function ritualContext(ctx, st) {
  const places = ctx.ritual.locations ?? [];
  const chosen = ritualLocationOf(ctx, st);
  const none = places.length === 0;
  return {
    header: {
      portrait: ctx.caster?.img ?? "",
      spell: ctx.spell?.name ?? loc("dialog.title"),
      caster: ctx.caster?.name ?? "",
      level: { line: ctx.ritual.level ? loc("dialog.ritualLevel", { level: ctx.ritual.level }) : loc("dialog.ritualOnly"), tip: loc("tip.ritualLevel") },
      hasModes: false,
      modes: [],
    },
    ritual: {
      show: true,
      legend: loc("dialog.ritualLegend"),
      caption: loc("dialog.ritualCaption"),
      label: loc("dialog.ritualLocation"),
      hint: loc("dialog.ritualHint"),
      none,
      noneText: loc("dialog.ritualNone", { name: ctx.caster?.name ?? "" }),
      locations: places.map((l) => ({ uuid: l.uuid, name: l.name, selected: l.uuid === chosen })),
    },
    spell: { show: false },
    invocation: { show: false },
    saves: { show: false },
    bucket: { count: { n: 0, over: false, text: "", tip: "" }, rows: [], empty: true, rangeNote: "" },
    footer: { declaring: "", visibility: [], capacity: {}, verdicts: [], blocked: none, cast: loc("dialog.openRitual"), castNow: null, ritual: true },
  };
}

/**
 * The targets the spell leaves out that a Judge let in; no other seat's answer names any.
 * @param {DialogCtx} ctx
 * @param {Partial<DialogState>} state
 * @returns {string[]}
 */
function allowedOf(ctx, state) {
  if (ctx.isGM !== true) return [];
  const here = new Set((ctx.targets ?? []).map((t) => t.uuid));
  return (state.allowed ?? []).filter((uuid) => here.has(uuid));
}

/**
 * What a target's row says of the gates: `off` where the spell leaves it out, `allows` where a Judge's
 * right click lets it in or takes that back, the reason in words, its tip and its chips.
 * @param {Partial<ReturnType<typeof import("../cast-gates.mjs").castGate>>|undefined} gate
 * @param {{isGM: boolean, allowed: boolean, name: string, cite: string}} of
 * @returns {{off: boolean, allows: boolean, reason: string, tip: string, chips: Array<{gold?: boolean, text: string, tip: string}>}}
 */
function refusalView(gate, { isGM, allowed, name, cite }) {
  const out = gate?.affected === false;
  const refused = out ? gate.why : gate?.some;
  if (!refused) return { off: false, allows: false, reason: "", tip: "", chips: [] };
  const words = gateReason(refused, loc);
  const tip = gateTip(refused, loc, { name, cite });
  const part = out ? [] : [{ text: loc("dialog.leftOutPart"), tip }];
  return { off: out && !allowed, allows: isGM, reason: out ? words : loc("dialog.gateSome", { reason: words }), tip, chips: allowed ? [{ gold: true, text: loc("dialog.allowed"), tip }] : part };
}

/**
 * What the seat answered, as the cast reads it. The weapon of a holder is
 * answered only where its pick was shown, and a throw split only where its row
 * was shown.
 *
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @returns {{mode: string, picks: Record<string, string>, pickKind: string|null, items: Record<string, string>, allocation: Record<string, Record<string, string>>, casterLevel: string, situational: string, saveMod: boolean, procedure: object, visibility: string, summon?: {ref: string, count: number}}}
 */
export function answerOf(ctx, state) {
  if (ctx.ritual) return { ritual: { locationUuid: ritualLocationOf(ctx, state) }, visibility: "public" };
  const mode = (ctx.modes ?? []).includes(state.mode) ? state.mode : (ctx.modes?.[0] ?? "normal");
  const inv = invocationOf(ctx, state, mode).value ?? null;
  const picks = picksOf(ctx, state, mode, inv);
  const kept = rowsForMode(ctx.rows ?? [], mode, picks, { invocationLevel: inv });
  const items = {};
  for (const holder of weaponHolders(ctx, kept)) if (holder.weapons.length) items[holder.uuid] = weaponOf(holder, state);
  const allocation = {};
  for (const item of ctx.instancesAt ? ctx.instancesAt(mode, inv) : (ctx.instances?.[mode] ?? [])) {
    if (item.pick && picks[item.pick] !== item.option) continue;
    allocation[item.key] = Object.fromEntries((ctx.targets ?? []).map((t) => [t.uuid, String(state.allocation?.[item.key]?.[t.uuid] ?? item.split?.[t.uuid] ?? 0)]));
  }
  const kind = kindOf(kept, state);
  const summon = summonPick(summoningAt(ctx, inv, picks), state);
  return {
    mode,
    picks: Object.fromEntries(groupsOf(ctx, mode, inv).map((g) => [g.id, picks[g.id]])),
    pickKind: kind.options.length ? kind.value : null,
    items,
    allocation,
    allowed: allowedOf(ctx, state),
    casterLevel: String(state.casterLevel),
    // The whole level the seat holds where the cast asks for one, else null: the cast reads it (`castSpellRun`) and a declaration stores it.
    invocationLevel: inv,
    situational: String(state.situational),
    saveMod: state.saveMod,
    amount: String(state.amount),
    // The tradition's procedure answers its fields, its band's controls, its buckets and the pick of each; a cast whose tradition has none answers nothing.
    procedure: procedureOf(ctx, state, mode, inv)?.answer ?? {},
    visibility: state.visibility || "public",
    // The Summon band's creature and count, where the cast summons and the band offers a creature.
    ...(summon ? { summon: { ref: summon.ref, count: summon.count } } : {}),
  };
}

/**
 * The tradition's procedure read against the seat's answer: its fields, the answer they coerce to (the band's controls and the buckets kept), and its band. Null where the tradition has none.
 * @param {DialogCtx} ctx
 * @param {DialogState} state
 * @param {string} mode
 * @param {number | null} [inv]
 */
export function procedureOf(ctx, state, mode, inv = null) {
  if (!ctx.procedure) return null;
  const level = ctx.levelAt ? ctx.levelAt(state.casterLevel, mode) : ctx.level;
  return ctx.procedure.at(mode, state.procedure, level?.value ?? null, inv);
}

/** The buckets the tradition's procedure asks for at the seat's answer: each with the rows it holds, the list that answers for it and the pick it stands on (`bucketStates`). Empty where the tradition has none. */
export function bucketsOf(ctx, state) {
  const mode = (ctx.modes ?? []).includes(state.mode) ? state.mode : (ctx.modes?.[0] ?? "normal");
  return procedureOf(ctx, state, mode, invocationOf(ctx, state, mode).value ?? null)?.buckets ?? [];
}

/** One procedure field as the template draws it: the input's name, its kind as a flag, and the value it stands on. */
function fieldView(spec, answer) {
  const value = answer[spec.key];
  return {
    key: spec.key,
    name: `procedure.${spec.key}`,
    label: spec.label || spec.key,
    hint: spec.hint ?? "",
    isNumber: spec.kind === FIELD_KIND.number,
    isText: spec.kind === FIELD_KIND.text,
    isCheck: spec.kind === FIELD_KIND.boolean,
    isSelect: spec.kind === FIELD_KIND.select,
    isProse: spec.kind === FIELD_KIND.prose,
    value: value ?? "",
    checked: value === true,
    hasMin: Number.isFinite(spec.min),
    min: Number.isFinite(spec.min) ? spec.min : "",
    hasMax: Number.isFinite(spec.max),
    max: Number.isFinite(spec.max) ? spec.max : "",
    choices: spec.kind === FIELD_KIND.select ? (spec.choices ?? []).map((c) => ({ value: c.value, label: c.label ?? c.value, selected: c.value === value })) : [],
  };
}

/**
 * The holders whose weapon pick shows for these rows: every holder where a row destroys a weapon, the one holder where a row waits on a weapon.
 * @param {DialogCtx} ctx
 * @param {Array<{row: {type?: string}}>} kept
 * @returns {WeaponHolder[]}
 */
export function weaponHolders(ctx, kept) {
  const holders = ctx.holders ?? [];
  if (kept.some(({ row }) => row.type === "destroyItem")) return holders;
  return needsBearer(kept) && holders.length === 1 ? holders : [];
}

/* -------------------------------------------- */
/*  The bucket                                  */
/* -------------------------------------------- */

/**
 * Which token a drop on the bucket targets. An Actor drop reads the actor's
 * tokens on the viewed scene: one is the answer, none says so, and several say
 * to target the one meant. A Token drop is that token. Anything else is no drop.
 *
 * @param {{type?: string, uuid?: string}|null} data  the drag event's data
 * @param {{fromUuid: (uuid: string) => Promise<object|null>}} deps
 * @returns {Promise<{token: object}|{notice: "noToken"|"manyTokens"|"noDrop", name?: string}>}
 */
export async function resolveDrop(data, { fromUuid }) {
  if (data?.type === "Token") {
    const token = await fromUuid(data.uuid);
    return token?.documentName === "Token" || token?.actor ? { token } : { notice: "noDrop" };
  }
  if (data?.type !== "Actor") return { notice: "noDrop" };
  const actor = await fromUuid(data.uuid);
  return resolveActor(actor);
}

/** The token an actor stands for in the bucket: its only token on the viewed scene, else the reason there is none. */
export function resolveActor(actor) {
  if (!actor) return { notice: "noDrop" };
  const tokens = actor.getActiveTokens?.(false, true) ?? [];
  if (tokens.length === 1) return { token: tokens[0] };
  return { notice: tokens.length ? "manyTokens" : "noToken", name: actor.name ?? "" };
}

/**
 * Take a token into the bucket: target it for this seat, keeping the others.
 * @param {object} token  a token document
 * @returns {boolean} whether there was a canvas token to target
 */
export function addTarget(token) {
  const object = token?.object;
  if (!object?.setTarget) return false;
  object.setTarget(true, { releaseOthers: false });
  return true;
}

/**
 * Take one token out of the bucket: release this seat's target on it, keeping
 * the others.
 *
 * @param {Iterable<object>} targets  `game.user.targets`
 * @param {string} uuid  the token document's uuid
 * @returns {boolean} whether a target was released
 */
export function untarget(targets, uuid) {
  for (const t of targets ?? []) {
    if ((t.document ?? t).uuid !== uuid) continue;
    t.setTarget?.(false, { releaseOthers: false });
    return true;
  }
  return false;
}

/* -------------------------------------------- */
/*  The invocation level and the buckets        */
/* -------------------------------------------- */

/**
 * The invocation-level control: one select over the levels 1 up to the top of the
 * tradition's cap ladder (or the cap, if higher), or a number box where the cast
 * offers the level and has no ladder to list. A level above the cap is disabled
 * for a Player and chosen, in the warn tone, by a Judge; with no cap read every
 * level is offered. Hidden where the cast asks for no level.
 *
 * @param {object} ctx
 * @param {object} st  the seat's state
 * @param {object} read  `ctx.invocationAt`'s answer for the mode
 */
export function levelView(ctx, st, read) {
  if (read?.offered !== true) return { show: false };
  const cap = invocationFigure(read.cap);
  const value = read.value ?? null;
  const top = Math.max(Number(read.ladder?.top) || 0, cap ?? 0);
  const judge = ctx.isGM === true;
  const over = value !== null && cap !== null && value > cap;
  const base = { show: true, label: loc("dialog.invocationLevel"), tone: over && judge ? "warn" : "", cap: cap === null ? "" : loc("dialog.invocationCap", { cap }) };
  if (top < 1) return { ...base, isSelect: false, value: st.invocationLevel ?? "", tip: loc("tip.invocation.hand", { value: value ?? "" }), hand: loc("dialog.invocationHand") };
  const options = Array.from({ length: top }, (_, i) => {
    const n = i + 1;
    const above = cap !== null && n > cap;
    return { value: n, selected: n === value, disabled: above && !judge, over: above, label: above ? loc(judge ? "dialog.invocationOver" : "dialog.invocationAbove", { n }) : cap === n ? loc("dialog.invocationAtCap", { n }) : loc("dialog.invocationOption", { n }) };
  });
  if (value === null) options.unshift({ value: "", selected: true, disabled: false, over: false, label: loc("dialog.invocationNone") });
  const tip = cap === null ? [read.ladder?.label, loc("tip.invocation.uncapped")].filter(Boolean).join(" · ") : loc("tip.invocation.cap", { cap, ladder: read.ladder?.label ?? "", level: read.classLevel ?? "" });
  return { ...base, isSelect: true, options, tip };
}

/**
 * Each bucket a procedure asks for, as lib's `bucketView` draws it: the entries
 * the window resolved (`entries[key]`, from `entriesFromAnswer`), the pick the
 * cast reads, and each row's caption, diamonds, dimming and reason from the
 * policy's `rowView`. The policy supplies its own heading, icon and wording,
 * already localized.
 *
 * @param {{buckets?: object[]}|null} proc  `procedureOf`'s view
 * @param {Record<string, object[]>} entries
 * @param {object} ctx
 */
export function bucketViews(proc, entries, ctx = {}) {
  const bucketLoc = makeLoc(BUCKET_LANG_PREFIX);
  return (proc?.buckets ?? []).map((s) => {
    const held = entries?.[s.key] ?? [];
    const rows = Object.fromEntries(held.map((entry) => [entry.uuid, s.policy.rowView?.(entry, s.rows.find((r) => r.uuid === entry.uuid) ?? null, ctx) ?? {}]));
    return bucketView(s.policy, held, { key: s.key, loc: bucketLoc, legend: s.policy.legend ?? s.key, icon: s.policy.icon ?? "", picked: s.picked, rows, dropText: s.policy.dropText ?? "", emptyText: s.policy.emptyText ?? "" });
  });
}

/* -------------------------------------------- */
/*  The Summon band                             */
/* -------------------------------------------- */

/**
 * The Summon band the template draws for a summons: the creature select (the
 * rows' creatures, else the shelves), the count with the ceiling beside it and
 * the placement line. A ceiling's tooltip names its figure, the creature and
 * the caster level it was read at (the neutral label for a creature the seat
 * cannot open, as in the creature select), with the spell's page reference; a blank
 * ceiling shows the reference alone. The template draws no Targets band beside it.
 *
 * @param {object} ctx
 * @param {{ref: string, count: number, name: string}|null} pick  `summonPick`'s
 * @param {{ceiling: number|null, calling: boolean, range?: number|null}|null} judged  `ctx.summon.at`'s reading of the pick
 * @param {{cite: string, level: number|null, inv: number|null}} read
 */
function summonView(ctx, pick, judged, { cite, level, inv }) {
  const options = summonOptions(ctx, inv);
  const flat = ctx.summon.creatures?.length > 0;
  const mark = (o) => ({ value: o.value, label: seatLabel({ name: o.name, opens: o.opens, neutral: neutralLabel() }), opens: o.opens, selected: o.value === pick?.ref });
  const ceiling = judged?.ceiling ?? null;
  const parens = cite ? ` (${cite})` : "";
  const feet = Number.isFinite(judged?.range) ? tenths(judged.range) : null;
  // A caster who marches in a party makes the creatures its members: no place is clicked, so no range or calling line applies.
  const placement = ctx.summon.party
    ? { text: loc("dialog.summonJoins", { party: ctx.summon.party.name ?? "" }), tip: "" }
    : judged?.calling
      ? { text: loc("dialog.summonCalled"), tip: "" }
      : feet !== null
        ? { text: loc("dialog.summonWithin", { feet, name: ctx.caster?.name ?? "" }), tip: loc(level != null ? "tip.summonRange" : "tip.summonRangeFlat", { feet, level: level ?? "", cite: parens }) }
        : { text: loc("dialog.summonOpen"), tip: cite };
  const creatureLabel = game.i18n.localize("ACKS-LIB.summons.creature");
  // An open band is lib's inventory bucket with one row at most: the creature dropped on it, with an X, and the drop zone (`templates/lib/bucket.hbs`, drawn from this object).
  const dropped = !flat && ctx.summon.open && pick ? { uuid: pick.ref, name: pick.name, img: pick.img ?? "" } : null;
  const drop = !flat && ctx.summon.open
    ? {
        key: "summon",
        legend: creatureLabel,
        icon: "",
        head: null,
        empty: !dropped,
        emptyText: loc("dialog.summonEmpty"),
        canDrop: true,
        dropLabel: loc("dialog.summonDrop"),
        rows: dropped
          ? [{ uuid: dropped.uuid, kind: "actor", name: dropped.name, img: dropped.img || "icons/svg/mystery-man.svg", removeAction: BUCKET_ACTIONS.remove, removeLabel: game.i18n.format(`${BUCKET_LANG_PREFIX}.remove`, { name: dropped.name }), chips: [], caption: "", showValue: false, diamonds: [] }]
          : [],
      }
    : null;
  return {
    show: true,
    none: !flat && !drop,
    noneText: game.i18n.localize("ACKS-LIB.summons.noMonsters"),
    legend: loc("dialog.summon"),
    drop,
    // The count stands only once there is a creature to count.
    counted: flat || Boolean(dropped),
    creature: {
      label: creatureLabel,
      options: flat ? options.map(mark) : [],
    },
    count: {
      label: loc("dialog.summonCount"),
      value: pick?.count ?? "",
      of: ceiling === null ? "" : loc("dialog.summonOf", { max: ceiling }),
      over: ceiling !== null && Number(pick?.count) > ceiling,
      // The figure's provenance; with nothing imported the reference alone.
      tip: ceiling === null ? cite : loc(level != null ? "tip.summonCeiling" : "tip.summonCeilingFlat", { max: ceiling, name: pick ? seatLabel({ name: pick.name, opens: pick.opens, neutral: neutralLabel() }) : "", level: level ?? "", cite: parens }),
    },
    placement: { label: loc("dialog.summonPlacement"), ...placement },
  };
}

/* -------------------------------------------- */
/*  The view                                    */
/* -------------------------------------------- */

/**
 * What an option says of its target's will, in a choice between moving, changing or helping one that is willing and one that saves against it.
 * @param {{rows: {row: {type?: string, pick?: string, saveEffect?: string, appliesTo?: string}}[]}[]} options
 * @param {{row: {type?: string, pick?: string, saveEffect?: string, appliesTo?: string}}[]} rows the option's own
 * @returns {string[]}
 */
function consentOf(options, rows) {
  const saves = (/** @type {typeof rows} */ of) => of.some(({ row }) => (row.pick === "will" || ["capability", "movement", "teleport"].includes(row.type ?? "")) && row.appliesTo === "target" && row.saveEffect === "negates");
  return options.some((option) => saves(option.rows)) ? [loc(saves(rows) ? "dialog.unwilling" : "dialog.willing")] : [];
}

/**
 * The template's data from the cast's context and the seat's state.
 *
 * @param {object} ctx  the cast's context (`askContext` in `cast-spell.mjs`)
 * @param {object} [state]  the seat's answer so far; what it leaves out starts as `initialState` has it
 * @param {{modeLabel?: (key: string) => string, visibilityLabel?: (key: string) => string, statusImg?: (id: string) => string|null, visibility?: string}} [labels]
 */
export function dialogContext(ctx, state = {}, { modeLabel = (k) => k, visibilityLabel = (k) => k, statusImg = () => null, visibility = "public", entries = {} } = {}) {
  const st = { ...initialState(ctx, { visibility }), ...state };
  if (ctx.ritual) return ritualContext(ctx, st);
  const mode = (ctx.modes ?? []).includes(st.mode) ? st.mode : (ctx.modes?.[0] ?? "normal");
  // The invocation level the seat holds: every question below is asked at it.
  const read = invocationOf(ctx, st, mode);
  const inv = read.value ?? null;
  const picks = picksOf(ctx, st, mode, inv);
  const kept = rowsForMode(ctx.rows ?? [], mode, picks, { invocationLevel: inv });
  const level = ctx.levelAt ? ctx.levelAt(st.casterLevel, mode) : (ctx.level ?? {});
  const resolved = level?.value ?? null;
  const cite = ctx.cite ?? "";

  // The spell: each group's options as effect rows, the level field, the creature kind.
  const groups = groupsOf(ctx, mode, inv).map((group) => ({
    id: group.id,
    legend: loc("dialog.pickLegend"),
    label: loc("dialog.pick"),
    options: (group.options ?? group.rows.map((entry) => ({ token: entry.key, rows: [entry] }))).map(({ token, rows }, _at, all) => ({
      key: token,
      selected: token === picks[group.id],
      rows: rows.map(({ row }) => effectRow(row, statusImg)),
      label: [...rows.map(({ row }) => describeSpellEffect(row).text), ...consentOf(all, rows)].join(" · "),
    })),
  }));
  const kind = kindOf(kept, st);
  const stand = (ctx.level ?? {});
  // The tradition's procedure, and where the cast falls once the seat's answer to it is in (its casting time can make the cast `long`).
  const proc = procedureOf(ctx, st, mode, inv);
  const moment = ctx.momentAt ? ctx.momentAt(mode, resolved, st.procedure, inv) : ctx.moment;
  // A summons: the creature and count the band stands on, weighed at this level so the count and a missing GM show in the footer before the confirm.
  const { here, pick, judged } = summoningRead(ctx, st, { mode, level: resolved, inv, picks, declaring: moment === "declare" });
  const found = ctx.verdictsAt ? ctx.verdictsAt(mode, picks, resolved, st.allocation, inv, st.procedure, judged) : (ctx.verdicts?.[mode] ?? []);
  // An open Summon band with no creature dropped on it has nothing to cast: Cast waits for the drop, on every seat.
  const verdicts = here.summon?.open && !pick ? [...found, { severity: "block", key: "summonNone" }] : found;
  const blocks = verdicts.some((v) => v.severity === "block");
  // At any moment of a begun fight but the caster's turn the button declares the spell: the footer's note names the fight and says what the turn does (a summoning's creatures are placed there, any other cast is cast).
  const fight = moment === "declare" ? fightPhrase(ctx.fight, (key, data) => loc(`dialog.${key}`, data)) : "";
  const declaring = fight ? loc(here.summon ? "dialog.declaringIn" : "dialog.declaringInCast", { fight, name: ctx.caster?.name ?? "" }) : "";
  // A Judge's seat at that moment may cast outside the fight instead: the press and the warning that names the holding fight. The seat's role sets the severity ("players get blocks, judges get warnings", as `castVerdicts` reads `isGM`); the press is no permission, and the run honours it from a GM seat only (`castSpellRun`).
  const castNowOffered = moment === "declare" && ctx.isGM === true;
  const heldLine = castNowOffered && fight ? [{ severity: "warn", text: loc("notice.verdict.heldByFight", { name: ctx.caster?.name ?? "", fight }), tip: "" }] : [];

  // The saves: the situational figure, ruling 126's toggle, and the parts that stand.
  const modifier = saveModifierOf({ modifier: ctx.saveModifier }, resolved);
  const unvalued = modifier == null;
  const applied = st.saveMod && !unvalued;
  const situationalNumber = Number(st.situational);
  const parts = [
    ...(String(st.situational).trim() !== "" && Number.isFinite(situationalNumber) && situationalNumber !== 0 ? [{ label: loc("dialog.situational"), value: signed(situationalNumber) }] : []),
    ...(applied ? [{ label: ctx.spell?.name ?? "", value: signed(modifier) }] : []),
    ...(ctx.saveParts?.[mode] ?? []).map((p) => ({ label: p.label, value: signed(p.value) })),
  ];

  // The bucket: one row per token, with what the seat answers for it folded in.
  const reach = ctx.reachAt ? ctx.reachAt(resolved, inv, mode, picks) : null;
  const gates = ctx.gatesAt ? ctx.gatesAt(resolved, inv, mode, picks) : {};
  const pending = ctx.pendingAt ? ctx.pendingAt(mode, picks, resolved, inv) : {};
  const holders = new Map((ctx.holders ?? []).map((h) => [h.uuid, h]));
  const pickHolders = new Set(weaponHolders(ctx, kept).map((h) => h.uuid));
  const destroying = kept.some(({ row }) => row.type === "destroyItem");
  const shownSplits = (ctx.instancesAt ? ctx.instancesAt(mode, inv) : (ctx.instances?.[mode] ?? [])).filter((item) => !item.pick || picks[item.pick] === item.option);
  const rows = (ctx.targets ?? []).map((t) => {
    const gap = ctx.gaps?.[t.uuid];
    const gate = gates[t.uuid];
    const { off, allows, reason, tip: refusal, chips } = refusalView(gate, { isGM: ctx.isGM === true, allowed: allowedOf(ctx, st).includes(t.uuid), name: t.name, cite });
    const away = Number.isFinite(gap) ? loc("dialog.gap", { gap: tenths(gap) }) : loc("dialog.gapUnknown");
    const far = (reach?.range?.out ?? []).find((o) => o.key === t.uuid);
    const holder = holders.get(t.uuid);
    const on = holder ? weaponOf(holder, st) : "";
    return {
      uuid: t.uuid,
      name: t.name,
      img: t.img ?? "",
      off,
      far: Boolean(far),
      allows,
      line: [away, reason].filter(Boolean).join(" · "),
      tip:
        off
          ? refusal
          : far
            ? rangeTip({ out: [far], limit: reach.range.limit, parts: reach.range.parts }, cite)
            : Number.isFinite(gap) ? loc("tip.gap", { name: t.name, gap: tenths(gap) }) : loc("dialog.rangeUnmeasured"),
      removeLabel: loc("dialog.remove", { name: t.name }),
      pills: pickHolders.has(t.uuid)
        ? holder.weapons.map((w) => ({ id: w.id, label: w.magic ? loc("dialog.weaponMagic", { name: w.name }) : w.name, on: w.id === on, magic: w.magic }))
        : [],
      noWeapon: pickHolders.has(t.uuid) && destroying && !holder.weapons.length,
      weaponLabel: loc("dialog.weapon"),
      splits: shownSplits.map((item) => ({
        key: item.key,
        label: describeSpellEffect(item.row).text,
        value: st.allocation?.[item.key]?.[t.uuid] ?? item.split?.[t.uuid] ?? 0,
        tip: instancesTip(item.count, cite, loc),
      })),
      chips: [
        ...chips,
        ...((pending[t.uuid] ?? []).length ? [{ text: loc("dialog.ownSavePending"), tip: pending[t.uuid].join("; ") }] : []),
      ],
    };
  });
  const max = reach?.count ?? null;
  const over = verdicts.some((v) => v.key === "tooManyTargets");

  return {
    header: {
      portrait: ctx.caster?.img ?? "",
      spell: ctx.spell?.name ?? loc("dialog.title"),
      caster: ctx.caster?.name ?? "",
      level: {
        line: resolved ? loc("dialog.levelLine", { value: resolved }) : "",
        tip: [stand.source ? "" : loc("tip.level.hand", { value: "" }), levelTip(level, loc)].filter(Boolean).join(" · "),
      },
      hasModes: (ctx.modes?.length ?? 0) > 1,
      modes: (ctx.modes ?? []).map((key) => ({ key, label: modeLabel(key), selected: key === mode })),
      payLists: (ctx.payLists?.length ?? 0) > 1 ? ctx.payLists : null,
    },
    spell: {
      show: groups.length > 0 || kind.options.length > 0 || ctx.board === true || Boolean(ctx.levelNeeded && !stand.value),
      groups,
      // The board shows the level worked out and takes another in its place; a click's window asks only for one nothing gave.
      level: { show: ctx.board === true || Boolean(ctx.levelNeeded && !stand.value), needed: Boolean(ctx.levelNeeded && !stand.value), value: st.casterLevel === "" && ctx.board === true ? (resolved ?? "") : st.casterLevel, tip: [loc("tip.level.hand", { value: "" }), levelTip(level, loc)].filter(Boolean).join(" · ") },
      kind: { show: kind.options.length > 0, options: kind.options.map((key) => ({ key, selected: key === kind.value })), rows: kept.filter(({ row }) => row.pickKind === true).map(({ row }) => effectRow(row, statusImg)) },
      amount: { show: ctx.board === true && (rollsAmount(kept) || rollsDispel(kept)), value: st.amount, ...(rollsDispel(kept) ? { label: "ACKS-MAGIC.cast.dialog.throwBy", tip: "ACKS-MAGIC.cast.tip.throwBy" } : { label: "ACKS-MAGIC.cast.dialog.amount", tip: "ACKS-MAGIC.cast.tip.amount" }) },
    },
    summon: here.summon ? summonView(here, pick, judged, { cite, level: resolved, inv }) : { show: false },
    // One band, between the spell and the saves: the procedure's fields, then its band. Its heading is the tradition's: the procedure's own label, else the tradition's name.
    invocation: (() => {
      const lvl = levelView(ctx, st, read);
      const buckets = bucketViews(proc, entries, ctx);
      return {
        show: lvl.show || Boolean(proc && (proc.specs.length || proc.band || buckets.length)),
        title: procedureHeading({ label: ctx.procedure?.label, traditionLabel: ctx.procedure?.traditionLabel ?? ctx.traditionLabel }, { localize: (key) => game.i18n.localize(key), fallback: loc("dialog.invocation") }),
        level: lvl,
        buckets,
        fields: (proc?.specs ?? []).map((spec) => fieldView(spec, proc.answer)),
        band: proc?.band ?? null,
      };
    })(),
    saves: {
      show: Boolean(ctx.saves),
      situational: st.situational,
      situationalTip: loc("tip.situational"),
      toggle: {
        checked: applied,
        disabled: unvalued,
        label: loc("dialog.saveModifier"),
        // A figure carries where it came from; with none imported the field stays blank and only the page reference shows.
        tip: unvalued ? cite : loc("tip.saveModifier", { figure: signed(modifier), cite }),
      },
      parts,
    },
    bucket: {
      count: { n: rows.length, max, over, text: max == null ? loc("dialog.countOnly", { n: rows.length }) : loc("dialog.count", { n: rows.length, max }), tip: countTip(max, reach?.countParts, cite) },
      rows,
      empty: !rows.length,
      allowNote: rows.some((r) => r.allows) ? loc("dialog.allowNote") : "",
      rangeNote: ctx.rangeUnmeasured ? loc("dialog.rangeUnmeasured") : "",
    },
    footer: {
      declaring,
      visibility: VISIBILITY_MODES.map((key) => ({ key, label: visibilityLabel(key), selected: key === st.visibility })),
      capacity: (() => {
        const cap = ctx.capacity;
        return cap && cap.verdict !== "unknown" && cap.max != null
          ? { line: loc(cap.source === "pool" ? "dialog.capacityPoints" : "dialog.capacity", { cost: cap.cost ?? "", used: cap.used, max: cap.max, level: cap.spellLevel ?? "" }), tip: loc("tip.capacity", { source: loc(`tip.capacitySource.${cap.source}`) }) }
          : {};
      })(),
      verdicts: [
        ...verdicts.map((v) => ({
          severity: v.severity,
          // A finding a procedure worded itself reads in its own words: a Judge's warning in the Judge's wording where it has one.
          text: (v.severity === "warn" && v.warn) || v.notice || loc(`notice.${v.severity === "block" ? "blocked" : "verdict"}.${v.key}`, { name: ctx.caster?.name ?? "", names: (v.out ?? []).map((o) => o.name).join(", "), max: v.max ?? "", over: v.over ?? "" }),
          tip: v.tip || (v.key === "outOfRange" ? rangeTip(v, cite) : v.key === "tooManyTargets" ? countTip(max, reach?.countParts, cite) : v.key === "summonCount" && cite ? loc("tip.cite", { cite }) : ""),
        })),
        ...heldLine,
      ],
      blocked: blocks,
      cast: moment === "declare" ? loc("dialog.declare") : loc(ctx.board === true ? "dialog.castOnce" : "dialog.cast"),
      // The board alone keeps an answer on the spell, on a seat that owns it.
      keep: ctx.board === true && typeof ctx.keep === "function",
      kept: Boolean(ctx.saved),
      // The Judge's second answer at a declare moment, drawn between Cancel and Declare; null on every other seat and moment.
      castNow: castNowOffered ? { label: loc("dialog.castNow"), tip: loc("dialog.castNowTip"), aria: `${loc("dialog.castNow")}. ${loc("dialog.castNowTip")}` } : null,
    },
  };
}
