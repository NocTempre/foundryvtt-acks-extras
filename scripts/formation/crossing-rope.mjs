/* global game, ui */
/**
 * Rope work on the crossing: the grappling hook that secures a rope to a sheer
 * climb (RR p. 268), the rig of a rappel's rope and of a crawling traverse (RR
 * p. 269), a climber's belayer (RR p. 270), and the Judge's ruling that a member fell. The rules are
 * `rope-logic.mjs`'s and the printed figures `rope-figures.mjs`'s; this file
 * holds the throws, the presses, the flags and the strip the party sheet draws.
 *
 * The hook is the crossing's `hook` key, `{by, tries, state, loose?}`, written
 * only by a GM client, beside the two setup keys an owner writes, `hookRange`
 * (blank is the obstacle's length) and `hookAc` with the id of the user who set it
 * (`hookAcBy`). A fast hook, loose or not, fixes the rope (`ropeFixed`); a miss
 * may be thrown again without limit and a throw bills no time. The thrower
 * reads the throw's own parts (`attackThrowRowsOf`, the attack seam's itemless
 * read) and rolls `1d20x` where the system rolls attacks so. The throw's card
 * goes to the Judges alone and nothing is said in the chat: every seat reads the
 * stored state as a chip, a loose hook as holding, and only the Judges' view
 * and card tell it loose.
 *
 * A rig is the crossing's `rig` key, `{by, near, far, tight, ropes, elapsed, timed}`,
 * written only by a GM client beside the setup key `ropes` (blank is one rope). A
 * press does the next step (`rigNext`): securing a rappel's rope (per rope) fixes the
 * rope; a crawl secures the near end, throws the far hook (the same throw, which has
 * no loose state there and sets `far` where it holds) and tightens, each once
 * whatever the rope count. A step's rounds are added to the crossing's time only
 * while the party's clock takes it, and the press bills them.
 */
import { MODULE_ID } from "./constants.mjs";
import { holdOnce } from "../lib/hold-once.mjs";
import { carriersOf } from "./mapper-kit.mjs";
import { OBSTACLES, stretchFeet } from "./obstacles.mjs";
import { carriedLoad, getPartyActor } from "./formation-model.mjs";
import { PARTY_CHECKS, resolveCheck } from "./party-rolls.mjs";
import { SETTLED, STALLED, fallFromClimb, fallFromRope } from "./crossing-logic.mjs";
import { HOOK_KEYS, HOOK_KIND, HOOK_KINDS, RIG_KINDS, belayCascade, belayRead, belayRefusal, belayTarget, hookKey, hookOverride, hookPublic, hookRead, hookRow, hookStep, rigNext, rigRow, rigStep } from "./rope-logic.mjs";
import { belayBand, belayMargin, grappleAcHint, grappleBands, grappleSlip, rappelSecureRounds, traverseSecureRounds, traverseTightenRounds } from "./rope-figures.mjs";
import {
  CROSSING_FLAG,
  billCrossing,
  citeFor,
  clockOpen,
  crawlLoadFor,
  crossingMembers,
  crossingReadsReady,
  fallWords,
  judgeModSetBy,
  paceOfRow,
  readCrossing,
  refusalText,
  rowFor,
  spelunkingRef,
  standingOf,
  stoneFor,
  syncHeld,
  targetTooltip,
  writeMemberPatches,
} from "./crossing-record.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { keyOf, keyedThrow } from "./edit-keys.mjs";
import { askThrow, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { attackThrowRowsOf, modifiedFormula } from "../lib/patches/attack-throw.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { attackDie, autoVerdict, explodesTwenties, rollThrow } from "../lib/throws.mjs";
import { makeLoc, tenths, unset } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc("ACKS-FORMATION");

const crossingPath = (key) => `flags.${MODULE_ID}.${CROSSING_FLAG}.${key}`;

/** The hook throws in flight, keyed by crossing, so a second press is refused as busy until the first has landed. */
const flying = new Set();

/** The page every hook figure names where none was imported. */
const hookCite = () => citeFor("grappleRangePenalties") ?? spelunkingRef();

/** The system's own attack throw of a member, or null where it is no number. */
const throwOf = (actor) => {
  const value = actor?.system?.attack?.throw;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

/** One member's hook row for a seat, from the crossing as stored. */
function rowOf(crossing, entry, seat) {
  return hookRow({
    kind: crossing.kind,
    range: crossing.hookRange,
    length: crossing.length,
    ac: crossing.hookAc,
    bands: grappleBands(),
    slipBand: grappleSlip(),
    attackThrow: throwOf(entry.actor),
    seat,
    standing: standingOf(entry.member, entry.actor),
    member: crossing.members?.[entry.member.actorId] ?? null,
    hook: crossing.hook ?? null,
    rig: crossing.rig ?? null,
  });
}

/** The reason a hook's press is refused for a row: `absence` for a figure nobody imported, else the reason; null when it may go ahead. */
const refusedOf = (row) => (row.can ? null : row.refusal?.cls === "absence" ? "absence" : row.refusal?.reason ?? "member");

/**
 * The throw's target as a tooltip: the attack throw, the Armor Class with who
 * set it, the distance and the penalty it puts on the roll, then the page.
 */
function targetTip(crossing, row) {
  const parts = row.parts.map((part) => (part.key === "ac"
    ? loc("crossing.hook.part.ac", { value: part.value, by: judgeModSetBy(crossing.hookAcBy) })
    : loc("crossing.hook.part.throw", { value: part.value })));
  if (row.feet !== null && row.penalty) parts.push(loc("crossing.hook.part.range", { feet: row.feet, value: signed(-row.penalty) }));
  return [...parts, hookCite()].join(" · ");
}

/**
 * Whether this client's seat may press the hook for a member now, and why not:
 * the refusal `throwHook` would give, read for the seat. A press that cannot
 * succeed is said here and never sent.
 * @returns {string|null} a refusal reason, `absence` for a figure never imported, or null
 */
export function hookPressRefusal(formation, actorId) {
  const crossing = readCrossing(formation);
  if (!crossing) return "closed";
  if (!HOOK_KINDS.includes(crossing.kind)) return "notHook";
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  if (!entry) return "member";
  const judge = game.user.isGM;
  return refusedOf(rowOf(crossing, entry, { judge, owns: judge || (entry.actor.isOwner ?? false) }));
}

/**
 * Write the hook, and the rope it fixes, only while the crossing the caller
 * worked from still stands, in one update. A `null` hook unsets it; `ropeFixed`
 * null leaves the setup key as it is; `far` sets the rig's far step, which a
 * crawl's hook that holds takes the place of `ropeFixed` by, and is written only
 * while the near end is secured and the far end is not yet.
 * @returns {Promise<boolean>} whether the write was made
 */
async function writeHook(formation, crossingId, { hook, ropeFixed = null, far = false }) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  const current = readCrossing(formation);
  if (!current || current.id !== crossingId) return false;
  if (far && (current.rig?.near !== true || current.rig?.far === true)) return false;
  const update = {};
  const stored = current.hook ?? null;
  if (hook === null) {
    if (stored) update[crossingPath("hook")] = unset();
  } else if (!stored) {
    // No hook stands yet, so the whole object is written and nothing is unset beneath a parent that is not there.
    update[crossingPath("hook")] = { state: hook.state, tries: hook.tries, ...(hook.by ? { by: hook.by } : {}), ...(hook.loose === true ? { loose: true } : {}) };
  } else {
    update[crossingPath("hook.state")] = hook.state;
    update[crossingPath("hook.tries")] = hook.tries;
    if (hook.by) update[crossingPath("hook.by")] = hook.by;
    else if ("by" in stored) update[crossingPath("hook.by")] = unset();
    if (hook.loose === true) update[crossingPath("hook.loose")] = true;
    else if ("loose" in stored) update[crossingPath("hook.loose")] = unset();
  }
  if (ropeFixed !== null) update[crossingPath("ropeFixed")] = ropeFixed;
  if (far) update[crossingPath("rig.far")] = true;
  await actor.update(update);
  return true;
}

/** @typedef {{label: string, value: number|string}} HookPart */

/** @typedef {{target: number|null, penalty?: number, refusal?: unknown, warn?: unknown}} HookRow What a hook's throw reads of its row (`rowOf`). */

/**
 * The rows a hook's throw adds to the die: the thrower's own and the range's penalty as a labelled row.
 * @param {import("./party-record.mjs").Body["actor"]} actor
 * @param {HookRow} row
 * @returns {Promise<HookPart[]>}
 */
async function throwRowsOf(actor, row) {
  const own = (await attackThrowRowsOf(actor, "thrown")) ?? [];
  return row.penalty ? [...own, { label: loc("crossing.hook.part.rangeRow"), value: -row.penalty }] : own;
}

/**
 * What the rows add as whole numbers, a row written as dice left out.
 * @param {HookPart[]} rows
 */
const rowsSum = (rows) => rows.reduce((sum, r) => sum + (Number(r.value) || 0), 0);

/**
 * The override board of the hook throw, on the seat that pressed; a saved change is
 * kept on the thrower. A press the row refuses asks nothing, and the throw says why.
 * @param {unknown} formation
 * @param {string} actorId
 * @param {unknown} [event]
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdit|null>} `throwHook`'s `edit`; null when the board was closed or saved
 */
export async function askHook(formation, actorId, event = null) {
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  if (!crossing || hookPressRefusal(formation, actorId)) return {};
  /** @type {import("./party-record.mjs").Body[]} */
  const bodies = crossingMembers(formation);
  const entry = bodies.find((e) => e.member.actorId === actorId);
  if (!entry) return {};
  /** @type {HookRow} */
  const row = rowOf(crossing, entry, { judge: game.user.isGM, owns: true });
  const rows = await throwRowsOf(entry.actor, row);
  return askThrow({
    title: loc("crossing.hook.card.title"), name: entry.actor.name, source: [targetTip(crossing, row), ...rows.map((r) => `${r.label} ${r.value}`)].join(" · "),
    modifier: rowsSum(rows), target: row.target, holder: entry.actor, id: "hook", event,
  });
}

/** The words of a throw's outcome. */
const outcomeWords = (read) => loc(`crossing.hook.outcome.${read}`);

/**
 * The Judges' card for one throw: the thrower, the total against the target, each part and the outcome, the loose hook told.
 * @param {{crossing: unknown, entry: import("./party-record.mjs").Body, row: HookRow, roll: {total: number}, natural: number|null, read: string, made: {modifiers: HookPart[]}, thrown: ReturnType<typeof editedThrow>, warn?: unknown}} thrown
 */
function throwCard({ crossing, entry, row, roll, natural, read, made, thrown, warn }) {
  const modifiers = made.modifiers.map((m) => `${m.label} ${m.value}`);
  const foot = [];
  if (warn) foot.push(loc("crossing.card.overRefusal", { reason: refusalText(row.refusal, entry.actor) || loc("crossing.card.overRefusalBare") }));
  return renderRollCard({
    title: loc("crossing.hook.card.title"),
    subtitle: entry.actor.name,
    note: [targetTip(crossing, row), ...modifiers].join(" · "),
    sections: [{
      rows: [{
        name: entry.actor.name,
        total: roll.total,
        target: thrown.target,
        targetTooltip: targetTip(crossing, row),
        detail: loc("crossing.card.botch", { natural }),
        trace: traceLine(roll),
        changed: thrown.changed,
        outcome: outcomeWords(read),
        emphasis: read === "missed" ? "failure" : "success",
      }],
    }],
    footnote: foot.join(" · "),
  });
}

/**
 * Throw the hook for one member, from a GM client: the Judge's own press or the
 * executing client of a relayed one. The member's attack throw is the throw's
 * target with the counterweight's Armor Class added, and the roll carries the
 * member's own parts and the distance's penalty (`hookRow`, `attackThrowRowsOf`).
 * A hook that holds, loose or not, fixes the rope; a miss changes nothing but
 * the count. The record is written only while the crossing still stands, the
 * throw bills no time, and the card goes to the Judges.
 *
 * @param {object} formation
 * @param {string} actorId the thrower's actor id
 * @param {object} [o]
 * @param {boolean} [o.player] read the row for a player's seat, which blocks where a Judge is warned
 * @param {string|null} [o.crossingId] the crossing the requester saw; null skips the check
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} [o.edit] what a hand changed before the throw (`askHook`)
 * @returns {Promise<{ok: boolean, refused?: string, message?: object, read?: string}>}
 *   `refused` is `notGM`, `closed`, `stale`, `notHook`, `member`, `busy`, `absence` (a figure was never imported) or the row's reason
 */
export async function throwHook(formation, actorId, { player = false, crossingId = null, edit = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossingId !== null && crossingId !== crossing.id) return { ok: false, refused: "stale" };
  if (!HOOK_KINDS.includes(crossing.kind)) return { ok: false, refused: "notHook" };
  const crawl = crossing.kind !== HOOK_KIND;
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  if (!entry) return { ok: false, refused: "member" };
  const row = rowOf(crossing, entry, player ? { judge: false, owns: true } : { judge: true, owns: true });
  const refused = refusedOf(row);
  if (refused) return { ok: false, refused };
  const key = `${crossing.id}:hook`;
  return holdOnce(flying, key, { ok: false, refused: "busy" }, async () => {
    if (row.warn) notifyGuidance("warn", refusalText(row.refusal, entry.actor) || loc("crossing.card.overRefusalBare"));
    const rows = await throwRowsOf(entry.actor, row);
    const thrown = editedThrow({ modifier: rowsSum(rows), target: row.target }, edit, savedChange(entry.actor, "hook"));
    const made = modifiedFormula(attackDie(), rows);
    const { roll, natural } = await rollThrow({ formula: made.formula, asked: thrown.asked, data: entry.actor.getRollData?.() ?? {} });
    // A crawl's hook has no loose state: the page prints none, so no natural is read against a slip band there.
    const read = hookRead({ natural, total: roll.total, target: thrown.target, slipBand: crawl ? null : grappleSlip(), exploding20s: explodesTwenties() });
    if (!(await writeHook(formation, crossing.id, hookStep(crossing.hook, actorId, read, { far: crawl })))) return { ok: false, refused: "stale" };
    const message = await postToJudges({
      content: throwCard({ crossing, entry, row, roll, natural, read, made, thrown, warn: row.warn }),
      speaker: { alias: formation.name },
      rolls: [roll],
    });
    return { ok: true, message, read };
  });
}

/**
 * Let a loose hook go: the hook becomes `slipped` and the rope is no longer
 * fixed, in one update, only while the hook is still the loose one the caller
 * read. Nothing is rolled and no fall is figured; the throw that caused it stands.
 * @returns {Promise<boolean>} whether the hook slipped
 */
export async function slipHook(formation, crossingId) {
  const current = readCrossing(formation);
  if (!current || current.id !== crossingId || current.hook?.loose !== true || current.hook?.state !== "fast") return false;
  const patch = hookOverride("slipped", current.hook);
  return writeHook(formation, crossingId, patch);
}

/**
 * The Judge's setting of the hook by hand: `""` for not thrown, `fast`, `loose`
 * or `slipped`, each with the rope it leaves (`hookOverride`). A GM client's work.
 * @param {object} formation
 * @param {string} key one of `HOOK_KEYS`
 * @param {{crossingId?: string|null}} [o]
 * @returns {Promise<{ok: boolean, refused?: string}>} `refused` is `notGM`, `closed`, `stale`, `notHook` or `badKey`
 */
export async function setHookState(formation, key, { crossingId = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  const crossing = readCrossing(formation);
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossingId !== null && crossingId !== crossing.id) return { ok: false, refused: "stale" };
  if (crossing.kind !== HOOK_KIND) return { ok: false, refused: "notHook" };
  const patch = hookOverride(key, crossing.hook);
  if (!patch) return { ok: false, refused: "badKey" };
  return (await writeHook(formation, crossing.id, patch)) ? { ok: true } : { ok: false, refused: "stale" };
}

/**
 * Mark a member fell, for a ruling the throws did not make (a rope that let go,
 * a hold lost): the record becomes `fell`, what the crossing held on the member
 * comes off and the card to the Judges reports the fall from the member's
 * stretches covered, hit points untouched. A member with a belayer named is
 * caught or not by that throw (`belayFall`): held, the record becomes stalled and the
 * conditions stay; failed, the fall is the rope's length. A GM client's work; a
 * member whose crossing is over is refused.
 *
 * @param {object} formation
 * @param {string} actorId the member's actor id
 * @param {{crossingId?: string|null}} [o]
 * @returns {Promise<{ok: boolean, refused?: string, message?: object}>}
 *   `refused` is `notGM`, `closed`, `stale`, `notClimb`, `member` or `settled`
 */
export async function markFell(formation, actorId, { crossingId = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossingId !== null && crossingId !== crossing.id) return { ok: false, refused: "stale" };
  if (!Object.hasOwn(OBSTACLES, crossing.kind)) return { ok: false, refused: "notClimb" };
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  if (!entry) return { ok: false, refused: "member" };
  const record = crossing.members?.[actorId] ?? null;
  if (SETTLED.includes(record?.state)) return { ok: false, refused: "settled" };
  const { row } = rowFor(formation, crossing, entry, { judge: true });
  const length = Number(crossing.length);
  const fall = fallFromClimb({ kind: row.effective ?? crossing.kind, covered: record?.covered ?? 0, feet: length > 0 ? length : null, depth: crossing.depth });
  // A member with a belayer named is caught or not by that throw (`belayFall`).
  const belay = await belayFall(formation, crossing, actorId);
  const caught = belay?.engaged === true && belay.held;
  const set = caught ? { "state": STALLED, "last.belayed": true } : { state: "fell", ...(belay?.engaged && belay.rope ? { belayFall: belay.rope } : {}) };
  const patches = [{ id: actorId, set, unset: record?.balance?.due === true ? ["balance.due"] : [] }, ...(belay?.engaged ? belay.others : [])];
  if (!(await writeMemberPatches(formation, crossing.id, patches))) return { ok: false, refused: "stale" };
  if (!caught) await syncHeld(carriersOf(entry.member), crossing.id, []);
  const message = await postToJudges({
    content: renderRollCard({
      title: loc("crossing.fellRule.card"), subtitle: entry.actor.name, note: spelunkingRef(), bare: true,
      footnote: caught ? loc("crossing.belay.stalled", { name: entry.actor.name }) : fallWords(belay?.engaged ? belay.fall : fall, true),
    }),
    speaker: { alias: formation.name },
  });
  if (belay) await finishBelay(formation, crossing, belay);
  return { ok: true, message };
}

/** The chip words and tooltip for what a seat reads of the hook. */
function chipOf(hook) {
  return { label: loc(`crossing.hook.chip.${hookPublic(hook)}`), tip: hookCite() };
}

/**
 * The Rope strip for the party sheet, or null off a sheer climb: the distance
 * and Armor Class fields (an owner's to write, read-only chips for any other
 * seat), the By select of the members this seat may throw for, the Throw hook
 * press, the chip every seat reads (not thrown, missed, holds, slipped) and, for
 * a Judge, the loose chip and the select that sets the hook by hand. A figure
 * nobody imported leaves the press out and the page alone in the fields' tooltip.
 *
 * @param {object} crossing the open crossing
 * @param {Array<{member: object, actor: object}>} entries the crossing's members
 * @param {{canSetup: boolean}} o whether this seat owns the party actor
 */
export function hookView(crossing, entries, { canSetup }) {
  if (!HOOK_KINDS.includes(crossing.kind)) return null;
  const judge = game.user.isGM;
  // A crawl's far hook is pressed by the rig's one press, so only its fields and the chip every seat reads are drawn here.
  if (crossing.kind !== HOOK_KIND) {
    return {
      canSetup,
      range: crossing.hookRange ?? "",
      ac: crossing.hookAc ?? "",
      acHint: grappleAcHint() ? loc("crossing.hook.acHint", grappleAcHint()) : "",
      rangeTip: hookCite(),
      acTip: [loc("crossing.hook.acBy", { by: judgeModSetBy(crossing.hookAcBy) }), hookCite()].join(" · "),
      by: null,
      canThrow: false,
      said: "",
      chip: chipOf(crossing.hook ?? null),
      loose: null,
      state: null,
    };
  }
  const hook = crossing.hook ?? null;
  const seated = entries
    .map((entry) => ({ entry, seat: { judge, owns: judge || (entry.actor.isOwner ?? false) } }))
    .filter(({ seat }) => seat.owns)
    .map(({ entry, seat }) => ({ entry, row: rowOf(crossing, entry, seat) }));
  const ready = seated.filter(({ row }) => row.can);
  const chosen = seated.find(({ entry }) => entry.member.actorId === hook?.by) ?? ready[0] ?? seated[0] ?? null;
  const hint = grappleAcHint();
  const press = ready.find(({ row }) => !row.warn) ?? ready[0] ?? null;
  const blocked = !ready.length ? seated.find(({ row }) => row.refusal?.cls !== "absence") ?? null : null;
  return {
    canSetup,
    range: crossing.hookRange ?? "",
    ac: crossing.hookAc ?? "",
    acHint: hint ? loc("crossing.hook.acHint", hint) : "",
    rangeTip: hookCite(),
    acTip: [loc("crossing.hook.acBy", { by: judgeModSetBy(crossing.hookAcBy) }), hookCite()].join(" · "),
    by: {
      options: seated.map(({ entry, row }) => {
        const reason = row.can ? "" : refusalText(row.refusal, entry.actor);
        return {
          value: entry.member.actorId,
          label: reason ? loc("crossing.hook.byBlocked", { name: entry.actor.name, reason }) : entry.actor.name,
          selected: entry.member.actorId === chosen?.entry.member.actorId,
          disabled: !row.can,
        };
      }),
      tip: chosen ? targetTip(crossing, chosen.row) : hookCite(),
    },
    canThrow: Boolean(press),
    label: loc(press?.row.warn ? "crossing.hook.throwAnyway" : "crossing.hook.throw"),
    said: blocked ? refusalText(blocked.row.refusal, blocked.entry.actor) : "",
    chip: chipOf(hook),
    loose: judge && hook?.loose === true && hook?.state === "fast" ? { label: loc("crossing.hook.chip.loose"), tip: hookCite() } : null,
    state: judge
      ? { tip: hookCite(), options: HOOK_KEYS.map((value) => ({ value, label: loc(`crossing.hook.key.${value || "none"}`), selected: hookKey(hook) === value })) }
      : null,
  };
}

/* -------------------------------------------- */
/*  Rigging                                     */
/* -------------------------------------------- */

/** The rounds the rig's steps take, from what the importer read: a rappel's `secure` is per rope. */
const rigFigures = (kind) => (kind === "rappel"
  ? { secure: rappelSecureRounds(), tighten: null }
  : { secure: traverseSecureRounds(), tighten: traverseTightenRounds() });

/** One member's rig row for a seat, from the crossing as stored. */
function rigRowOf(crossing, entry, seat, step = null) {
  return rigRow({
    kind: crossing.kind,
    rig: crossing.rig ?? null,
    ropeFixed: Boolean(crossing.ropeFixed),
    ropes: crossing.ropes,
    figures: rigFigures(crossing.kind),
    step,
    seat,
    standing: standingOf(entry.member, entry.actor),
    member: crossing.members?.[entry.member.actorId] ?? null,
  });
}

/** The page every rig figure names where none was imported. */
const rigCite = () => citeFor("rappelSecureRounds") ?? citeFor("traverseSecureRounds") ?? spelunkingRef();

/**
 * Whether this client's seat may press a rig step for a member now, and why not:
 * the refusal `rigPress` would give, read for the seat; the far hook is the hook's
 * press (`hookPressRefusal`).
 * @returns {string|null} a refusal reason, `absence` for a figure never imported, or null
 */
export function rigPressRefusal(formation, actorId, step) {
  const crossing = readCrossing(formation);
  if (!crossing) return "closed";
  if (!RIG_KINDS.includes(crossing.kind)) return "notRig";
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  if (!entry) return "member";
  const judge = game.user.isGM;
  return refusedOf(rigRowOf(crossing, entry, { judge, owns: judge || (entry.actor.isOwner ?? false) }, step));
}

/**
 * Write one rig step only while the crossing the caller worked from still stands
 * and the step is still the next one on a fresh read, in one update: the rig as
 * `rigStep` made it, and the rope fixed where it is complete. A rig not yet
 * stored is written whole, so nothing is set beneath a parent that is not there.
 * @returns {Promise<boolean>} whether the write was made
 */
async function writeRig(formation, crossingId, { rig, step, ropeFixed }) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  const current = readCrossing(formation);
  if (!current || current.id !== crossingId || rigNext({ kind: current.kind, rig: current.rig }) !== step) return false;
  const update = {};
  if (!current.rig) update[crossingPath("rig")] = rig;
  else {
    for (const key of ["by", "near", "tight", "ropes", "elapsed", "timed"]) if (rig[key] !== undefined) update[crossingPath(`rig.${key}`)] = rig[key];
  }
  if (ropeFixed) update[crossingPath("ropeFixed")] = true;
  await actor.update(update);
  return true;
}

/**
 * Press the next step of a rappel's or a crawl's rig for one member, from a GM
 * client: the Judge's own press or the executing client of a relayed one. The
 * step's rounds are the printed count (a rappel's times the ropes), added to the
 * crossing's time and billed only while the clock takes them; a complete rig fixes
 * the rope. The crawl's far hook is `throwHook`'s, not this press's.
 *
 * @param {object} formation
 * @param {string} actorId the member who rigs
 * @param {object} [o]
 * @param {"secure"|"tighten"|null} [o.step] the step asked for; the next when null
 * @param {boolean} [o.player] read the row for a player's seat, which blocks where a Judge is warned
 * @param {string|null} [o.crossingId] the crossing the requester saw; null skips the check
 * @returns {Promise<{ok: boolean, refused?: string, step?: string}>}
 *   `refused` is `notGM`, `closed`, `stale`, `notRig`, `member`, `busy`, `absence` or the row's reason
 */
export async function rigPress(formation, actorId, { step = null, player = false, crossingId = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  const crossing = readCrossing(formation);
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossingId !== null && crossingId !== crossing.id) return { ok: false, refused: "stale" };
  if (!RIG_KINDS.includes(crossing.kind)) return { ok: false, refused: "notRig" };
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  if (!entry) return { ok: false, refused: "member" };
  const row = rigRowOf(crossing, entry, player ? { judge: false, owns: true } : { judge: true, owns: true }, step);
  const refused = refusedOf(row);
  if (refused) return { ok: false, refused };
  const key = `${crossing.id}:rig`;
  return holdOnce(flying, key, { ok: false, refused: "busy" }, async () => {
    if (row.warn) notifyGuidance("warn", refusalText(row.refusal, entry.actor) || loc("crossing.card.overRefusalBare"));
    const billed = clockOpen(formation.id, formation);
    const made = rigStep({ rig: crossing.rig, kind: crossing.kind, step: row.next, by: actorId, ropes: row.ropes, rounds: row.rounds, billed });
    if (!(await writeRig(formation, crossing.id, { rig: made.rig, step: row.next, ropeFixed: made.done }))) return { ok: false, refused: "stale" };
    if (billed) await billCrossing(formation.id, crossing.id);
    return { ok: true, step: row.next };
  });
}

/**
 * The Judge's override of who rigged: the rig's `by` becomes a member of the party,
 * which the crawl's assistance reads. A GM client's work; nothing is written until
 * the rig is complete, since the select also picks who throws the far hook and
 * tightens, and that pick is the press's own staging.
 * @returns {Promise<{ok: boolean, refused?: string}>} `refused` is `notGM`, `closed`, `stale`, `notRig`, `member` or `none`
 */
export async function setRigger(formation, actorId, { crossingId = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  const crossing = readCrossing(formation);
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossingId !== null && crossingId !== crossing.id) return { ok: false, refused: "stale" };
  if (!RIG_KINDS.includes(crossing.kind)) return { ok: false, refused: "notRig" };
  if (!crossing.rig || rigNext({ kind: crossing.kind, rig: crossing.rig }) !== "done") return { ok: false, refused: "none" };
  if (crossingMembers(formation).every((e) => !(e.member.actorId === actorId))) return { ok: false, refused: "member" };
  await getPartyActor(formation).update({ [crossingPath("rig.by")]: actorId });
  return { ok: true };
}

/** The load chip of a crawl: the load against what the ropes bear, a figure nobody imported or could read blank. */
function loadChip(formation, crossing) {
  const rope = crawlLoadFor(formation, crossing);
  const figure = (n) => (n === null ? loc("crossing.rig.blank") : String(tenths(n)));
  return {
    text: loc("crossing.rig.load", { load: figure(rope.load), limit: figure(rope.limit) }),
    tip: [loc("crossing.rig.loadTip"), citeFor("traverseLoadPerRope") ?? spelunkingRef()].join(" · "),
  };
}

/**
 * The rig half of the Rope strip, or null off a rappel and a crawl: the Ropes
 * field (an owner's to write, a read-only chip for any other seat), the Rigged by
 * select of the members this seat may press for, the one press of the next step
 * (Secure, then for a crawl Throw hook and Tighten), the Rigged chip once the rope
 * is fixed and, for a crawl, the load against what the ropes bear. A press that
 * cannot succeed is said where the seat reads it; a figure nobody imported leaves
 * the press out and the page alone in the tooltip.
 */
function rigView(formation, crossing, entries, { canSetup }) {
  if (!RIG_KINDS.includes(crossing.kind)) return null;
  const judge = game.user.isGM;
  const crawl = crossing.kind !== "rappel";
  const next = rigNext({ kind: crossing.kind, rig: crossing.rig ?? null });
  const rigged = Boolean(crossing.ropeFixed) || next === "done";
  const seated = entries
    .map((entry) => ({ entry, seat: { judge, owns: judge || (entry.actor.isOwner ?? false) } }))
    .filter(({ seat }) => seat.owns)
    .map(({ entry, seat }) => ({
      entry,
      row: next === "hook" ? rowOf(crossing, entry, seat) : rigRowOf(crossing, entry, seat),
    }));
  const open = seated.find(({ row }) => row.can);
  const chosen = seated.find(({ entry }) => entry.member.actorId === crossing.rig?.by) ?? open ?? seated[0] ?? null;
  const press = rigged || !chosen ? null : chosen.row;
  const blocked = !rigged && press && !press.can && press.refusal?.cls !== "absence" ? press : null;
  return {
    canSetup,
    ropes: crossing.ropes ?? "",
    ropesTip: rigCite(),
    by: {
      options: seated.map(({ entry, row }) => {
        const reason = rigged || row.can ? "" : refusalText(row.refusal, entry.actor);
        return {
          value: entry.member.actorId,
          label: reason ? loc("crossing.hook.byBlocked", { name: entry.actor.name, reason }) : entry.actor.name,
          selected: entry.member.actorId === chosen?.entry.member.actorId,
          disabled: !rigged && !row.can,
        };
      }),
      tip: crossing.rig?.by ? loc("crossing.rig.rigger", { name: game.actors?.get?.(crossing.rig.by)?.name ?? "" }) : rigCite(),
    },
    rigged: rigged ? { label: loc("crossing.rig.rigged"), tip: rigCite() } : null,
    button: !rigged && next && next !== "done" && press?.can
      ? {
          step: next,
          label: loc(press.warn ? `crossing.rig.button.${next}Anyway` : `crossing.rig.button.${next}`),
          tip: [loc("crossing.rig.stepTip"), rigCite()].join(" · "),
        }
      : null,
    said: blocked ? refusalText(blocked.refusal, chosen.entry.actor) : "",
    load: crawl ? loadChip(formation, crossing) : null,
  };
}

/**
 * The Rope strip the party sheet draws under the setup, or null off a sheer
 * climb, a rappel and a crawl: `hook` (`hookView`) and `rig` (`rigView`), each null
 * where its kind has none.
 */
export function ropeView(formation, crossing, entries, { canSetup }) {
  const hook = hookView(crossing, entries, { canSetup });
  const rig = rigView(formation, crossing, entries, { canSetup });
  return hook || rig ? { hook, rig } : null;
}

/* -------------------------------------------- */
/*  Belaying                                    */
/* -------------------------------------------- */

/** The page every belay figure names where none was imported. */
const belayCite = () => citeFor("belayDangerBand") ?? spelunkingRef();

/**
 * One belay as a seat reads it: `belayRefusal` over the belayer's own
 * Dungeonbashing figure (`resolveCheck`, Strength included) with the climber's
 * stone as its penalty (`belayTarget`), the belayer's two proficiencies read from
 * his own row on this crossing.
 *
 * @param {object} formation
 * @param {object} crossing
 * @param {{member: object, actor: object}} climber
 * @param {{member: object, actor: object}} belayer
 * @param {number|string|null} rope the rope's length in feet
 * @param {{judge?: boolean, owns?: boolean}} seat `owns` is the seat's ownership of the belayer
 */
function belayRowOf(formation, crossing, climber, belayer, rope, seat) {
  const figure = resolveCheck(belayer.actor, PARTY_CHECKS.dungeonbashing);
  const held = rowFor(formation, crossing, belayer, { judge: true }).row.proficiency.held;
  const stone = stoneFor(climber.actor, carriedLoad(formation));
  const belay = belayTarget({
    figure: Number.isFinite(figure?.target) ? figure.target : null,
    stone: Number.isFinite(stone) ? stone : null,
    exempt: held.climbing && held.mountaineering,
  });
  const row = belayRefusal({
    climberId: climber.member.actorId,
    belayerId: belayer.member.actorId,
    belayer: crossing.members?.[belayer.member.actorId] ?? null,
    climber: crossing.members?.[climber.member.actorId] ?? null,
    length: crossing.length,
    stretch: stretchFeet(),
    rope,
    standing: standingOf(belayer.member, belayer.actor),
    belay,
    band: belayBand(),
    margin: belayMargin(),
    seat,
  });
  return { ...row, belay, figure, stone, exempt: held.climbing && held.mountaineering };
}

/** The id a belayer's throw to hold a fall is kept under. */
const BELAY_THROW = "belay";

/** The id a belayer's own Climbing throw, after a failed belay, is kept under. */
const BELAY_CLIMB = "belayClimb";

/** The belayer's own Climbing throw, at his own figure on this crossing with the climber's stone and no exemption; its target null where a figure is not read. */
function belayClimb(formation, crossing, belayer, stone) {
  /** @type {{target: number|null, figure: object, judgeMod: number, judgeModBy: string|null, traverse: object, proficiency?: {route: string|null}}} */
  const own = rowFor(formation, crossing, belayer, { judge: true }).row;
  return { own, target: Number.isFinite(own.target) && Number.isFinite(stone) ? own.target + Math.max(0, stone) : null };
}

/**
 * The override board's rows of the belays a climber's fall may call, each
 * belayer's two throws, up the chain of those who belay one another.
 * @param {object} formation
 * @param {{members?: Record<string, {belay?: {by: string, rope: number|null}}|undefined>}} crossing
 * @param {string} climberId
 * @returns {import("../lib/throw-dialog.mjs").ThrowRow[]}
 */
export function belayRows(formation, crossing, climberId) {
  /** @type {import("./party-record.mjs").Body[]} */
  const entries = crossingMembers(formation);
  const entryOf = (/** @type {string} */ id) => entries.find((e) => e.member.actorId === id) ?? null;
  /** @type {import("../lib/throw-dialog.mjs").ThrowRow[]} */
  const rows = [];
  /** @type {Set<string>} */
  const met = new Set();
  const linkOf = (/** @type {string} */ id) => crossing.members?.[id]?.belay;
  let climber = climberId;
  for (let link = linkOf(climber); link?.by && !met.has(link.by); link = linkOf(climber)) {
    met.add(link.by);
    const [c, b] = [entryOf(climber), entryOf(link.by)];
    const row = c && b ? belayRowOf(formation, crossing, c, b, link.rope, { judge: true, owns: true }) : null;
    if (!row?.can) break;
    const of = { modifier: 0, holder: b.actor };
    rows.push({ ...of, key: keyOf(BELAY_THROW, link.by), id: BELAY_THROW, name: b.actor.name, source: loc("crossing.belay.card.title"), target: row.belay.target });
    const { target } = belayClimb(formation, crossing, b, row.stone);
    if (target !== null) rows.push({ ...of, key: keyOf(BELAY_CLIMB, link.by), id: BELAY_CLIMB, name: loc("crossing.belay.climbRow", { name: b.actor.name }), target });
    climber = link.by;
  }
  return rows;
}

/** The belayer's target as a tooltip: his own figure with its parts, the climber's stone or the exemption, then the page. */
function belayTip(row) {
  const parts = [targetTooltip(row.figure, 0)];
  if (row.belay.parts.some((p) => p.key === "stone")) parts.push(loc("crossing.belay.part.stone", { value: tenths(row.stone) }));
  else if (row.exempt) parts.push(loc("crossing.belay.part.exempt"));
  parts.push(belayCite());
  return parts.join(" · ");
}

/** Whether a crossing's kind is one a belay is thrown on: an obstacle, not a jump, a swim or a squeeze. */
const belays = (crossing) => Object.hasOwn(OBSTACLES, crossing.kind);

/**
 * The reason naming a belayer is refused for a seat, from the crossing as it
 * stands: `absence` for a figure nobody imported, else the reason; null when it
 * may go ahead. An empty `belayerId` clears and asks only that a belay is named.
 *
 * @param {object} formation
 * @param {string} climberId
 * @param {string} belayerId
 * @param {number|string|null} rope
 * @param {{judge?: boolean, owns?: boolean}|null} [seat] the seat this client is, by default
 * @returns {string|null}
 */
export function belayPressRefusal(formation, climberId, belayerId, rope, seat = null) {
  const crossing = readCrossing(formation);
  if (!crossing) return "closed";
  if (!belays(crossing)) return "notClimb";
  const entries = crossingMembers(formation);
  const climber = entries.find((e) => e.member.actorId === climberId);
  if (!climber) return "member";
  if (!belayerId) return null;
  const belayer = entries.find((e) => e.member.actorId === belayerId);
  if (!belayer) return "member";
  const judge = seat?.judge ?? game.user.isGM;
  const owns = seat?.owns ?? (judge || (belayer.actor.isOwner ?? false));
  return refusedOf(belayRowOf(formation, crossing, climber, belayer, rope, { judge, owns }));
}

/**
 * Name, change or clear the belayer of a climber, from a GM client: the
 * climber's record takes `belay`, `{by, rope}`, the rope's length in feet being
 * the one the seat typed. `belayerId` "" clears. A player's choice reaches it
 * through the relay, which has checked who owns the belayer, and passes `player`:
 * it is refused where a Judge's is warned (a belayer not further along, a rope
 * shorter than the distance between the two, a belayer who is down). A Judge's
 * choice is written; a belayer who is the climber or fell, and a blank rope,
 * refuse both; a figure nobody imported refuses both and says nothing.
 *
 * @param {object} formation
 * @param {string} climberId
 * @param {string} belayerId
 * @param {number|string|null} rope
 * @param {{crossingId?: string|null, player?: boolean}} [o]
 * @returns {Promise<{ok: boolean, refused?: string}>} `refused` is `notGM`, `closed`, `stale`, `notClimb`, `member`, `absence` or the row's reason
 */
export async function setBelay(formation, climberId, belayerId, rope, { crossingId = null, player = false } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  await crossingReadsReady(formation);
  const crossing = readCrossing(formation);
  if (!crossing) return { ok: false, refused: "closed" };
  if (crossingId !== null && crossingId !== crossing.id) return { ok: false, refused: "stale" };
  if (!belays(crossing)) return { ok: false, refused: "notClimb" };
  const entries = crossingMembers(formation);
  const climber = entries.find((e) => e.member.actorId === climberId);
  if (!climber) return { ok: false, refused: "member" };
  const record = crossing.members?.[climberId] ?? null;
  if (!belayerId) {
    if (!record?.belay) return { ok: true };
    return (await writeMemberPatches(formation, crossing.id, [{ id: climberId, unset: ["belay"] }])) ? { ok: true } : { ok: false, refused: "stale" };
  }
  const belayer = entries.find((e) => e.member.actorId === belayerId);
  if (!belayer) return { ok: false, refused: "member" };
  const row = belayRowOf(formation, crossing, climber, belayer, rope, player ? { judge: false, owns: true } : { judge: true, owns: true });
  const refused = refusedOf(row);
  if (refused) return { ok: false, refused };
  if (row.warn) notifyGuidance("warn", refusalText(row.refusal, belayer.actor) || loc("crossing.card.overRefusalBare"));
  const patch = { id: climberId, set: { belay: { by: belayerId, rope: row.rope } } };
  return (await writeMemberPatches(formation, crossing.id, [patch])) ? { ok: true } : { ok: false, refused: "stale" };
}

/**
 * The fall a belayer who dropped makes: from his own stretches covered on a
 * climb, or the depth the Judge gave on a traverse.
 */
function ownFall(formation, crossing, entry) {
  const record = crossing.members?.[entry.member.actorId] ?? null;
  const row = rowFor(formation, crossing, entry, { judge: true }).row;
  const length = Number(crossing.length);
  return fallFromClimb({ kind: row.effective ?? crossing.kind, covered: record?.covered ?? 0, feet: length > 0 ? length : null, depth: crossing.depth });
}

/**
 * Resolve a climber's belay when he falls, from a GM client: the belayer's
 * Dungeonbashing throw, and where it leaves the fall the belayer's own Climbing
 * throw and his own belayer's throw in turn (`belayCascade`). Nothing is written
 * here: the answer is what the caller writes with the climber's record, in one
 * `writeMemberPatches`, and what `finishBelay` does after the write. A climber
 * with no belayer named answers null. One whose belay cannot be thrown (the
 * belayer left the party or fell, a figure nobody imported or a rope no length)
 * answers `engaged: false` and says why in `foot`: his fall stands as it was.
 * A belayer further down the chain whose belay cannot be thrown leaves his faller
 * to fall free, and says so.
 *
 * @param {object} formation
 * @param {object} crossing the open crossing as read before the throw
 * @param {string} climberId
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits} [edits] what a hand changed about the belayers' throws (`belayRows`)
 * @returns {Promise<null|{engaged: boolean, held: boolean, fall: object|null, rope: number|null, others: Array<{id: string, set: object}>,
 *   released: string[], foot: string[], rows: object[], rolls: object[], subtitle: string}>}
 *   `held` is that the belay stopped the climber's fall, `fall` the fall he makes where it did not, `others` the records of the belayers it dropped
 */
export async function belayFall(formation, crossing, climberId, edits = {}) {
  const link = crossing.members?.[climberId]?.belay;
  if (!link?.by) return null;
  const entries = crossingMembers(formation);
  const entryOf = (id) => entries.find((e) => e.member.actorId === id) ?? null;
  const first = entryOf(climberId);
  const foot = [];
  const rows = [];
  const rolls = [];
  const skipped = new Set();
  const skip = (climber, why) => {
    skipped.add(climber);
    foot.push(loc("crossing.belay.skipped", { name: entryOf(climber)?.actor.name ?? loc("crossing.relay.unnamed"), reason: loc(`crossing.belay.skip.${why}`) }));
    return { held: false };
  };
  const chain = Object.fromEntries(Object.entries(crossing.members ?? {}).filter(([, record]) => record?.belay?.by).map(([id, record]) => [id, record.belay]));
  const steps = await belayCascade({
    fallen: climberId,
    belays: chain,
    read: async ({ climber, belayer, rope }) => {
      const c = entryOf(climber);
      const b = entryOf(belayer);
      if (!c || !b) return skip(climber, "gone");
      if (crossing.members?.[belayer]?.state === "fell") return skip(climber, "fell");
      const row = belayRowOf(formation, crossing, c, b, rope, { judge: true, owns: true });
      if (!row.can) return skip(climber, row.unknown.length ? "figure" : "rope");
      const { asked, target: needed, changed } = keyedThrow(edits, BELAY_THROW, b.actor, { target: row.belay.target });
      const { roll, natural } = await rollThrow({ asked });
      rolls.push(roll);
      // The belay is a Dungeonbashing check, so its holder is the belay figure's own `proficient`.
      const auto = autoVerdict(natural, { proficient: row.figure?.proficient === true });
      const read = belayRead({ natural, total: roll.total, target: needed, band: belayBand(), margin: belayMargin(), auto });
      rows.push({
        name: b.actor.name,
        total: roll.total,
        target: needed,
        targetTooltip: belayTip(row),
        changed,
        detail: loc("crossing.card.botch", { natural }),
        outcome: loc(`crossing.belay.outcome.${read.held ? "held" : read.danger ? "danger" : "failed"}`),
        emphasis: read.held ? "success" : "failure",
      });
      if (!read.danger) return read;
      const { own, target: figured } = belayClimb(formation, crossing, b, row.stone);
      if (figured === null) {
        foot.push(loc("crossing.belay.climbUnread", { name: b.actor.name }));
        return { ...read, drops: false };
      }
      const { asked: climbAsked, target, changed: climbChanged } = keyedThrow(edits, BELAY_CLIMB, b.actor, { target: figured });
      const { roll: climb, natural: climbNatural } = await rollThrow({ asked: climbAsked });
      rolls.push(climb);
      // The climb's holder is whoever the row's way in names (Climbing, a mountaineer or an assist), or anyone with Adventuring.
      const drops = !(autoVerdict(climbNatural, { proficient: own.proficiency?.route != null || own.figure.proficient === true }) ?? climb.total >= target);
      rows.push({
        name: loc("crossing.belay.climbRow", { name: b.actor.name }),
        total: climb.total,
        target,
        targetTooltip: [targetTooltip(own.figure, own.judgeMod, paceOfRow(own), own.judgeModBy, own.traverse), loc("crossing.belay.part.stone", { value: tenths(row.stone) }), belayCite()].join(" · "),
        detail: loc("crossing.card.botch", { natural: climbNatural }),
        changed: climbChanged,
        outcome: loc(`crossing.belay.climb.${drops ? "falls" : "holds"}`),
        emphasis: drops ? "failure" : "success",
      });
      return { ...read, drops };
    },
  });
  const [head, ...rest] = steps;
  if (skipped.has(head.id) || !head.by) return { engaged: false, held: false, fall: null, rope: null, others: [], released: [], foot, rows, rolls, subtitle: first?.actor.name ?? "" };
  const out = { engaged: true, held: head.held, fall: head.held ? null : fallFromRope(head.rope), rope: head.held ? null : head.rope, others: [], released: [], foot, rows, rolls, subtitle: first?.actor.name ?? "" };
  if (!head.held) foot.push(`${first.actor.name}: ${fallWords(out.fall, true)}`);
  for (const step of rest) {
    const entry = entryOf(step.id);
    if (!entry) continue;
    const record = crossing.members?.[step.id] ?? null;
    const free = !step.by || skipped.has(step.id);
    if (!free && step.held) {
      out.others.push({ id: step.id, set: record?.state === "across" ? { "last.belayed": true } : { "state": STALLED, "last.belayed": true } });
      foot.push(loc("crossing.belay.stalled", { name: entry.actor.name }));
      continue;
    }
    const fall = free ? ownFall(formation, crossing, entry) : fallFromRope(step.rope);
    out.others.push({ id: step.id, set: { state: "fell", ...(free ? {} : { belayFall: step.rope }) } });
    out.released.push(step.id);
    foot.push(loc("crossing.belay.drops", { name: entry.actor.name, fall: fallWords(fall, true) }));
  }
  return out;
}

/**
 * What follows a belay's write: the conditions the crossing held come off the
 * belayers it dropped, and the one card of the belay goes to the Judges. A belay
 * that was not engaged posts the card only where it has something to say.
 *
 * @param {object} formation
 * @param {object} crossing
 * @param {object} belay `belayFall`'s answer
 * @returns {Promise<object|null>} the card's message, or null where none was posted
 */
export async function finishBelay(formation, crossing, belay) {
  for (const id of belay.released) {
    const entry = crossingMembers(formation).find((e) => e.member.actorId === id);
    if (entry) await syncHeld(carriersOf(entry.member), crossing.id, []);
  }
  if (!belay.rows.length && !belay.foot.length) return null;
  return postToJudges({
    content: renderRollCard({
      title: loc("crossing.belay.card.title"),
      subtitle: belay.subtitle,
      note: belayCite(),
      sections: belay.rows.length ? [{ rows: belay.rows }] : [],
      bare: !belay.rows.length,
      footnote: belay.foot.join(" · "),
    }),
    speaker: { alias: formation.name },
    rolls: belay.rolls,
  });
}

/**
 * The belay controls of one climber's row, or null for a member whose crossing
 * is over: the Belayed by select (the members this seat owns, each marked with
 * the reason it is refused where it is, disabled for a player and left open to a
 * Judge's warning) and the Rope field, for a seat that may set it; a chip naming
 * the belayer and the rope for any other seat. The belayer's target and its
 * parts are the select's tooltip.
 *
 * @param {object} formation
 * @param {object} crossing
 * @param {Array<{member: object, actor: object, row: object}>} entries
 * @param {{member: object, actor: object, row: object}} entry the climber
 */
export function belayView(formation, crossing, entries, entry) {
  const climberId = entry.member.actorId;
  if (!belays(crossing) || SETTLED.includes(entry.row.state)) return null;
  const judge = game.user.isGM;
  const record = crossing.members?.[climberId] ?? null;
  const link = record?.belay ?? null;
  const named = link?.by ? entries.find((e) => e.member.actorId === link.by) ?? null : null;
  const owns = (e) => judge || (e.actor.isOwner ?? false);
  const stored = Number(link?.rope) > 0 ? Number(link.rope) : null;
  // A mark names why a belayer is not one yet; a rope not yet typed is not a reason, so the marks read the rope as long enough.
  const reach = stored ?? Number.MAX_SAFE_INTEGER;
  const listed = entries.filter((e) => e.member.actorId !== climberId && owns(e)).map((e) => ({ e, row: belayRowOf(formation, crossing, entry, e, reach, { judge, owns: true }) }));
  const canSet = listed.length > 0 && (judge || !named || owns(named));
  const chosen = named ? listed.find(({ e }) => e === named)?.row ?? belayRowOf(formation, crossing, entry, named, reach, { judge, owns: true }) : null;
  const options = [{ value: "", label: loc("crossing.belay.none"), selected: !named, disabled: false }];
  for (const { e, row } of listed) {
    const reason = row.refusal && row.refusal.cls !== "absence" ? refusalText(row.refusal, e.actor) : "";
    options.push({
      value: e.member.actorId,
      label: reason || e.actor.name,
      selected: e === named,
      disabled: !row.can,
    });
  }
  if (named && listed.every(({ e }) => !(e === named))) options.push({ value: named.member.actorId, label: named.actor.name, selected: true, disabled: true });
  const last = record?.last ?? null;
  return {
    actorId: climberId,
    canSet,
    current: named ? named.actor.name : "",
    currentId: named?.member.actorId ?? "",
    options,
    rope: stored ?? "",
    tip: chosen ? belayTip(chosen) : belayCite(),
    selectAria: loc("crossing.belay.selectFor", { name: entry.actor.name }),
    ropeAria: loc("crossing.belay.ropeFor", { name: entry.actor.name }),
    chip: named && !canSet ? { label: loc("crossing.belay.chip", { name: named.actor.name, rope: stored ?? "—" }), tip: chosen ? belayTip(chosen) : belayCite() } : null,
    held: last?.belayed === true && record?.state === STALLED ? { label: loc("crossing.belay.heldChip"), tip: belayCite() } : null,
  };
}
