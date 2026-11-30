/* global game, Roll, ui */
/**
 * Rope work on the crossing: the grappling hook that secures a rope to a sheer
 * climb (RR p. 268), the rig of a rappel's rope and of a crawling traverse (RR
 * p. 269), and the Judge's ruling that a member fell. The rules are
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
import { getPartyActor } from "./formation-model.mjs";
import { carriersOf } from "./mapper-kit.mjs";
import { OBSTACLES } from "./obstacles.mjs";
import { SETTLED, fallFromClimb } from "./crossing-logic.mjs";
import { HOOK_KEYS, HOOK_KIND, HOOK_KINDS, RIG_KINDS, hookKey, hookOverride, hookPublic, hookRead, hookRow, hookStep, rigNext, rigRow, rigStep } from "./rope-logic.mjs";
import { grappleAcHint, grappleBands, grappleSlip, rappelSecureRounds, traverseSecureRounds, traverseTightenRounds } from "./rope-figures.mjs";
import {
  CROSSING_FLAG, billCrossing, citeFor, clockOpen, crawlLoadFor, crossingMembers, fallWords, judgeModSetBy, readCrossing, refusalText, rowFor, spelunkingRef, standingOf, syncHeld, writeMemberPatches,
} from "./crossing.mjs";
import { attackThrowRowsOf, modifiedFormula } from "../lib/patches/attack-throw.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { proficiencyTermsReady } from "../lib/typed-modifiers.mjs";
import { makeLoc, unset } from "../lib/util.mjs";

const loc = makeLoc("ACKS-FORMATION");

const crossingPath = (key) => `flags.${MODULE_ID}.${CROSSING_FLAG}.${key}`;

/** The hook throws in flight, keyed by crossing, so a second press is refused as busy until the first has landed. */
const flying = new Set();

/** A signed figure as a tooltip prints it. */
const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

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
  return refusedOf(rowOf(crossing, entry, { judge, owns: judge || (entry.actor.testUserPermission?.(game.user, "OWNER") ?? false) }));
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

/** The roll's formula: the system's attack die, the thrower's own rows and the range's penalty as a labelled row. */
function formulaOf(rows, penalty) {
  const range = penalty ? [{ label: loc("crossing.hook.part.rangeRow"), value: -penalty }] : [];
  return modifiedFormula(explodes() ? "1d20x" : "1d20", [...rows, ...range]);
}

/** Whether the system rolls its attack die exploding, which the hook's throw mirrors; false where the setting cannot be read. */
function explodes() {
  try {
    return !!game.settings.get("acks", "exploding20s");
  } catch {
    return false;
  }
}

/** The words of a throw's outcome. */
const outcomeWords = (read) => loc(`crossing.hook.outcome.${read}`);

/** The Judges' card for one throw: the thrower, the total against the target, each part and the outcome, the loose hook told. */
function throwCard({ crossing, entry, row, roll, natural, read, made, warn }) {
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
        target: row.target,
        targetTooltip: targetTip(crossing, row),
        detail: loc("crossing.card.botch", { natural }),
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
 * @returns {Promise<{ok: boolean, refused?: string, message?: object, read?: string}>}
 *   `refused` is `notGM`, `closed`, `stale`, `notHook`, `member`, `busy`, `absence` (a figure was never imported) or the row's reason
 */
export async function throwHook(formation, actorId, { player = false, crossingId = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  await proficiencyTermsReady();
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
  if (flying.has(key)) return { ok: false, refused: "busy" };
  flying.add(key);
  try {
    if (row.warn) ui.notifications.warn(refusalText(row.refusal, entry.actor) || loc("crossing.card.overRefusalBare"));
    const rows = (await attackThrowRowsOf(entry.actor, "thrown")) ?? [];
    const made = formulaOf(rows, row.penalty);
    const roll = await new Roll(made.formula, entry.actor.getRollData?.() ?? {}).evaluate();
    const natural = roll.dice?.[0]?.results?.[0]?.result ?? roll.dice?.[0]?.total ?? roll.total;
    // A crawl's hook has no loose state: the page prints none, so no natural is read against a slip band there.
    const read = hookRead({ natural, total: roll.total, target: row.target, slipBand: crawl ? null : grappleSlip(), exploding20s: explodes() });
    if (!(await writeHook(formation, crossing.id, hookStep(crossing.hook, actorId, read, { far: crawl })))) return { ok: false, refused: "stale" };
    const message = await postToJudges({
      content: throwCard({ crossing, entry, row, roll, natural, read, made, warn: row.warn }),
      speaker: { alias: formation.name },
      rolls: [roll],
    });
    return { ok: true, message, read };
  } finally {
    flying.delete(key);
  }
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
 * stretches covered, hit points untouched. A GM client's work; a member whose
 * crossing is over is refused.
 *
 * @param {object} formation
 * @param {string} actorId the member's actor id
 * @param {{crossingId?: string|null}} [o]
 * @returns {Promise<{ok: boolean, refused?: string, message?: object}>}
 *   `refused` is `notGM`, `closed`, `stale`, `notClimb`, `member` or `settled`
 */
export async function markFell(formation, actorId, { crossingId = null } = {}) {
  if (!game.user.isGM) return { ok: false, refused: "notGM" };
  await proficiencyTermsReady();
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
  if (!(await writeMemberPatches(formation, crossing.id, [{ id: actorId, set: { state: "fell" }, unset: record?.balance?.due === true ? ["balance.due"] : [] }]))) return { ok: false, refused: "stale" };
  await syncHeld(carriersOf(entry.member), crossing.id, []);
  const message = await postToJudges({
    content: renderRollCard({ title: loc("crossing.fellRule.card"), subtitle: entry.actor.name, note: spelunkingRef(), bare: true, footnote: fallWords(fall, true) }),
    speaker: { alias: formation.name },
  });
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
    .map((entry) => ({ entry, seat: { judge, owns: judge || (entry.actor.testUserPermission?.(game.user, "OWNER") ?? false) } }))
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
    canThrow: !!press,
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
    ropeFixed: !!crossing.ropeFixed,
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
  return refusedOf(rigRowOf(crossing, entry, { judge, owns: judge || (entry.actor.testUserPermission?.(game.user, "OWNER") ?? false) }, step));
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
  if (flying.has(key)) return { ok: false, refused: "busy" };
  flying.add(key);
  try {
    if (row.warn) ui.notifications.warn(refusalText(row.refusal, entry.actor) || loc("crossing.card.overRefusalBare"));
    const billed = clockOpen(formation.id, formation);
    const made = rigStep({ rig: crossing.rig, kind: crossing.kind, step: row.next, by: actorId, ropes: row.ropes, rounds: row.rounds, billed });
    if (!(await writeRig(formation, crossing.id, { rig: made.rig, step: row.next, ropeFixed: made.done }))) return { ok: false, refused: "stale" };
    if (billed) await billCrossing(formation.id, crossing.id);
    return { ok: true, step: row.next };
  } finally {
    flying.delete(key);
  }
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
  if (!crossingMembers(formation).some((e) => e.member.actorId === actorId)) return { ok: false, refused: "member" };
  await getPartyActor(formation).update({ [crossingPath("rig.by")]: actorId });
  return { ok: true };
}

/** The load chip of a crawl: the load against what the ropes bear, a figure nobody imported or could read blank. */
function loadChip(formation, crossing) {
  const rope = crawlLoadFor(formation, crossing);
  const figure = (n) => (n === null ? loc("crossing.rig.blank") : String(Math.round(n * 10) / 10));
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
  const rigged = !!crossing.ropeFixed || next === "done";
  const seated = entries
    .map((entry) => ({ entry, seat: { judge, owns: judge || (entry.actor.testUserPermission?.(game.user, "OWNER") ?? false) } }))
    .filter(({ seat }) => seat.owns)
    .map(({ entry, seat }) => ({
      entry,
      row: next === "hook" ? rowOf(crossing, entry, seat) : rigRowOf(crossing, entry, seat),
    }));
  const open = seated.filter(({ row }) => row.can);
  const chosen = seated.find(({ entry }) => entry.member.actorId === crossing.rig?.by) ?? open[0] ?? seated[0] ?? null;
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
