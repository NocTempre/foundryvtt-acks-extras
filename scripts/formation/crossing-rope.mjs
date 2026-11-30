/* global game, Roll, ui */
/**
 * Rope work on the crossing: the grappling hook that secures a rope to a sheer
 * climb (RR p. 268), and the Judge's ruling that a member fell. The rules are
 * `rope-logic.mjs`'s and the printed figures `rope-figures.mjs`'s; this file
 * holds the throw, the flag and the strip the party sheet draws.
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
 */
import { MODULE_ID } from "./constants.mjs";
import { getPartyActor } from "./formation-model.mjs";
import { carriersOf } from "./mapper-kit.mjs";
import { OBSTACLES } from "./obstacles.mjs";
import { SETTLED, fallFromClimb } from "./crossing-logic.mjs";
import { HOOK_KEYS, HOOK_KIND, hookKey, hookOverride, hookPublic, hookRead, hookRow, hookStep } from "./rope-logic.mjs";
import { grappleAcHint, grappleBands, grappleSlip } from "./rope-figures.mjs";
import {
  CROSSING_FLAG, citeFor, crossingMembers, fallWords, judgeModSetBy, readCrossing, refusalText, rowFor, spelunkingRef, standingOf, syncHeld, writeMemberPatches,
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
  if (crossing.kind !== HOOK_KIND) return "notHook";
  const entry = crossingMembers(formation).find((e) => e.member.actorId === actorId);
  if (!entry) return "member";
  const judge = game.user.isGM;
  return refusedOf(rowOf(crossing, entry, { judge, owns: judge || (entry.actor.testUserPermission?.(game.user, "OWNER") ?? false) }));
}

/**
 * Write the hook, and the rope it fixes, only while the crossing the caller
 * worked from still stands, in one update. A `null` hook unsets it; `ropeFixed`
 * null leaves the setup key as it is.
 * @returns {Promise<boolean>} whether the write was made
 */
async function writeHook(formation, crossingId, { hook, ropeFixed = null }) {
  const actor = getPartyActor(formation);
  if (!actor || !game.user.isGM) return false;
  const current = readCrossing(formation);
  if (!current || current.id !== crossingId) return false;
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
  if (crossing.kind !== HOOK_KIND) return { ok: false, refused: "notHook" };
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
    const read = hookRead({ natural, total: roll.total, target: row.target, slipBand: grappleSlip(), exploding20s: explodes() });
    if (!(await writeHook(formation, crossing.id, hookStep(crossing.hook, actorId, read)))) return { ok: false, refused: "stale" };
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
  if (crossing.kind !== HOOK_KIND) return null;
  const judge = game.user.isGM;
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
