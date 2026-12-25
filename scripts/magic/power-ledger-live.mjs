/* global game, foundry, ui */
/**
 * The power ledger as the live world has it (`power-ledger.mjs` is the model):
 * the flag on the actor, the imported lifetimes in the calendar's days,
 * the write a seat makes or asks the GM's client to make, and the API the
 * ritual and sacrifice slices call. Magic owns the ledger; the classes feature
 * hosts its chip (`classes/power-chip.mjs`) and reads it through here.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_POWER, POWER_HANDLER } from "./constants.mjs";
import { castsKind, readRecord } from "./sacrifice-record-live.mjs";
import { POWER_KIND, POWER_KINDS, POWER_OP, POWER_ROW_PREFIX, powerOps, powerRow, kindOfRow, readLedger, nextExpiry, chipModel, checkPowerRequest } from "./power-ledger.mjs";
import { readDivineLifetime, readArcaneLifetime } from "./research-tables.mjs";
import { currentCalendar, dayOfWorldTime, spanDaysOf } from "../lib/world-time.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { commandOps, magicSets } from "./rules.mjs";

/** A string of the ledger's lang group. */
const POWER_PREFIX = `${LANG_PREFIX}.power`;
const loc = makeLoc(POWER_PREFIX);

/**
 * Both powers' lifetimes as the chip and the expiry read them: `{divine, arcane}`,
 * each `{span, lifetime, cite, byHand}`. Divine's `{count, unit}` is imported
 * whole. Arcane's page names the unit and no count, so its count is the ledger's
 * own (written by hand, blank until set). `span` is whole days on the world's
 * calendar (lib `world-time` `spanDaysOf`: a month is the count times the
 * average month, rounded up once, as core converts an effect's month and so as a
 * cast of the same length ends), or null where nothing is imported, the count is
 * blank or the calendar cannot say the unit.
 */
export function lifetimesFor(ledger, { lookup, calendar = currentCalendar() } = {}) {
  const divine = readDivineLifetime(lookup);
  const arcane = readArcaneLifetime(lookup);
  const arcaneSpan = arcane.lifetime ? { unit: arcane.lifetime.unit, count: ledger.arcane.count } : null;
  return {
    divine: { lifetime: divine.lifetime, span: spanDaysOf(divine.lifetime, calendar), cite: divine.cite, byHand: divine.byHand },
    arcane: { lifetime: arcaneSpan, span: spanDaysOf(arcaneSpan, calendar), cite: arcane.cite, byHand: arcane.byHand },
  };
}

/** The dependencies of `powerOps` as this client has them. */
export const liveDeps = () => ({
  read: (actor) => actor?.flags?.[MODULE_ID]?.[FLAG_POWER],
  write: (actor, kind, next) => actor.update({ [`flags.${MODULE_ID}.${FLAG_POWER}.${kind}`]: next }),
  // Whether Foundry lets this user write the actor, never whether the user owns it: a GM writes every actor.
  canWrite: (actor) => actor?.canUserModify?.(game.user, "update") === true,
  // Undefined with no GM to ask, which `powerOps` reports as not written.
  relay: async (request) => (await import("../lib/sockets.mjs")).askActiveGM(POWER_HANDLER, request, undefined),
  today: () => dayOfWorldTime(game.time.worldTime),
  isJudge: () => game.user.isGM === true,
  lifetime: (kind, ledger) => lifetimesFor(ledger)[kind].span,
  newId: () => foundry.utils.randomID(),
  userId: () => game.user?.id ?? "",
});

/** The ops whose span of a lot reads the lifetimes (`lifetimesFor`). */
const LIFETIME_OPS = ["gain", "spend", "undo"];

const ops = () => commandOps(powerOps(liveDeps()), magicSets.research, LIFETIME_OPS);

/** The actor's ledger, cleaned. */
export const ledgerOf = (actor) => readLedger(liveDeps().read(actor));

/**
 * The GM's client runs a request a seat could not write, after it checks who
 * sent it: the sender Foundry attested, never what the payload says. The entry
 * it writes records that sender as the user who pressed.
 */
export async function powerHandler(payload = {}) {
  const { judgeDeclares } = await import("../lib/sockets.mjs");
  const actor = docOf(payload.actorUuid);
  const fromJudge = judgeDeclares(payload.requestUserId);
  const user = game.users.get(payload.requestUserId);
  const verdict = checkPowerRequest(payload, { actor, fromJudge, owns: fromJudge || actor?.testUserPermission?.(user, "OWNER") === true });
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  return ops().apply(actor, payload.kind, payload.op, payload.args ?? {}, fromJudge, String(payload.requestUserId ?? ""));
}

let registered = false;

/** Register the ledger's relay handler. Once, at `init`. */
export function registerPower() {
  if (registered) return;
  registered = true;
  void import("../lib/sockets.mjs").then(({ registerHandler }) => registerHandler(POWER_HANDLER, powerHandler));
}

/**
 * The chip's model for an actor, as the viewing user sees it: its controls are
 * drawn where the user owns the actor (`isOwner`, which holds for a GM), and an
 * entry by hand is named for the user who pressed where the world still has them.
 * Which kinds show is the character's own: the traditions its class casts and
 * the sacrifice record's class-power mark, read here and handed to the model.
 */
export function chipModelFor(actor) {
  const ledger = ledgerOf(actor);
  const userName = (id) => game.users?.get(id)?.name ?? "";
  const casts = Object.fromEntries(POWER_KINDS.map((kind) => [kind, castsKind(actor, kind)]));
  const model = { ledger, today: liveDeps().today(), loc, judge: game.user.isGM === true, owns: actor?.isOwner === true, userName, casts, classPower: readRecord(actor).power === true };
  // The lifetimes are read only for a character the chip draws for: any other draws nothing, and reads no table.
  const bare = chipModel(model);
  return bare.any ? chipModel({ ...model, lifetimes: lifetimesFor(ledger) }) : bare;
}

/**
 * Tell the user what a refused or short write came to.
 * @param {unknown} answer what the ledger answered
 * @returns {boolean} whether it was written
 */
export function announce(answer) {
  const result = /** @type {{ok?: boolean, reason?: string, warn?: string} | null | undefined} */ (answer);
  if (!result) return false;
  if (result.ok === false) notifyGuidance("warn", loc(`refused.${result.reason}`));
  else if (result.warn) notifyGuidance("warn", loc(`warn.${result.warn}`));
  return result.ok === true;
}

/**
 * The ledger's API, `acksExtras.magic.power`: what the ritual and sacrifice
 * slices read and write. Every write answers `{ok, ...}`; a refusal is
 * `{ok: false, reason}` and a short Judge's spend is `{ok: true, warn: "short"}`.
 */
export const powerApi = {
  KIND: POWER_KIND,
  KINDS: POWER_KINDS,
  OP: POWER_OP,
  ROW_PREFIX: POWER_ROW_PREFIX,
  /** The actor's ledger, cleaned: `{divine: {entries}, arcane: {entries, count}}`. */
  read: ledgerOf,
  /** Both lifetimes as read now: `{divine, arcane}`, each `{span, lifetime, cite, byHand}`. */
  lifetimes: (actor) => lifetimesFor(ledgerOf(actor)),
  /** The whole power of a kind the actor holds today, expiry applied. */
  balance: (actor, kind) => ops().balance(actor, kind),
  /** The next power to fade: `{day, amount, inDays}`, or null when nothing fades. */
  expiry(actor, kind) {
    const ledger = ledgerOf(actor);
    return POWER_KINDS.includes(kind) ? nextExpiry(ledger[kind].entries, liveDeps().today(), lifetimesFor(ledger)[kind].span) : null;
  },
  /** Power gained: `gain(actor, kind, {amount, name, img, ref})`; `stays: true` writes a lot that never expires, and `by: "judge"` marks a press by hand. */
  gain: (actor, kind, args) => ops().gain(actor, kind, args),
  /** Power spent: `spend(actor, kind, {amount, name, img, ref})`, which draws fading lots first and then lots that stay. `fromStays: true` draws on the lots that stay alone. */
  spend: (actor, kind, args) => ops().spend(actor, kind, args),
  /** An entry taken back by its id: a spend, or a gain none of which was spent (`reason: "spent"` otherwise). */
  undo: (actor, kind, id) => ops().undo(actor, kind, id),
  /** The arcane lifetime's count, `null` to blank it. */
  setCount: (actor, count) => ops().setCount(actor, count),
  /** The bucket row for a power, capped by the balance; null when none is held. */
  row(actor, kind, { amount = 1, name, value = null, fit = "" } = {}) {
    return powerRow({ kind, name: name ?? loc(`kind.${kind}`), balance: ops().balance(actor, kind), amount, value, fit });
  },
  /** The kind a bucket's power row names, or null. */
  kindOfRow,
  /** Spend what a settlement handed back for a power row (`applySettlement`'s `handed`). */
  settle(actor, step, { name, img, ref } = {}) {
    const kind = kindOfRow(step?.uuid);
    if (!kind) return Promise.resolve({ ok: false, reason: "kind" });
    return ops().spend(actor, kind, { amount: step.qty, name, img, ref });
  },
};
