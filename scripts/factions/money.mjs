// @ts-check
/* global game, foundry, Hooks, ChatMessage */
/**
 * A faction's money: the rows its ledger waits with, the journal the older ones
 * go to, and the wages of its staff. The coin itself is `system.syndicate.treasuryGp`,
 * which any faction has.
 */
import { FACTION_TYPE, LANG_PREFIX } from "./constants.mjs";
import { paidUpTo, sumOf, wageLines } from "./people-logic.mjs";
import { isDead } from "../formation/formation-model.mjs";
import { getManager, isInService } from "../henchmen/acks-adapter.mjs";
import { automationOn, unswitched } from "../lib/automations.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { registerLedger, settleLedger } from "../lib/ledger.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { actorOfUuid, countKey, makeLoc, numOrNull } from "../lib/util.mjs";
import { dateLabel, monthsBetween, nextMonthStart } from "../lib/world-time.mjs";

/** @typedef {import("./people-logic.mjs").Post} Post */
/** @typedef {import("./people-logic.mjs").Staffed} Staffed */
/** @typedef {{id: string, time: number, what: string, who: string, gp: number, hidden: boolean}} MoneyRow */
/** @typedef {{leaderUuid: string, posts: Post[], members: Staffed[], log: MoneyRow[], paidTo: number | null, syndicate: {treasuryGp: number | null}}} Purse */
/** @typedef {Actor.Stored & {system: Purse}} Payer */

/** The kind of ledger a faction keeps. */
export const FACTION_LEDGER = "faction";
/** The rows that stay on the sheet; the older go to the journal. */
const KEEP = 12;
const MONEY_PREFIX = `${LANG_PREFIX}.money`;
const loc = makeLoc(MONEY_PREFIX);
/** What a row can be for; a row typed by hand says so itself. */
const WHATS = new Set(["fee", "takings", "tribute", "fine", "wages", "unpaid", "hand", "taken", "sold", "rent", "prize", "refund", "upkeep", "healer"]);

export const nowTime = () => Math.floor(game.time.worldTime);

/** Whether the module moves a faction's coin and writes it down. */
export const keepsMoney = () => automationOn("automateFactionMoney");

/**
 * The world's faction of a uuid, or null.
 * @param {string} uuid
 */
const payerAt = (uuid) => {
  const actor = /** @type {Payer | null} */ (/** @type {unknown} */ (actorOfUuid(uuid)));
  return String(actor?.type) === FACTION_TYPE ? actor : null;
};

/** @param {{toObject: () => object}} payer a faction's money as plain data, a copy */
export const storedPurse = (payer) => /** @type {{system: Purse}} */ (payer.toObject()).system;

/**
 * A new row of the ledger.
 * @param {Partial<MoneyRow>} row
 * @returns {MoneyRow}
 */
export const moneyRow = (row) => ({ id: foundry.utils.randomID(), time: nowTime(), what: "hand", who: "", gp: 0, hidden: false, ...row });

/** What a row was for, in words. */
export const whatText = (/** @type {string} */ what) => (WHATS.has(what) ? loc(`what.${what}`) : "");

registerLedger(FACTION_LEDGER, {
  keep: KEEP,
  title: (uuid) => (payerAt(uuid) ? loc("ledgerTitle", { name: payerAt(uuid)?.name ?? "" }) : ""),
  owners: () => game.actors.filter((actor) => String(actor.type) === FACTION_TYPE).map(({ uuid }) => uuid),
  waiting: (uuid) => {
    const payer = payerAt(uuid);
    return payer ? storedPurse(payer).log : [];
  },
  rewrite: async (uuid, change) => {
    const payer = payerAt(uuid);
    if (payer) await inTurn(payer, async () => payer.update(/** @type {never} */ ({ "system.log": change(storedPurse(payer).log) })));
  },
  columns: [
    { key: "time", label: `${MONEY_PREFIX}.col.when`, value: ({ time }) => dateLabel(time) },
    { key: "what", label: `${MONEY_PREFIX}.col.what`, value: ({ what }) => whatText(String(what)) },
    { key: "who", label: `${MONEY_PREFIX}.col.who`, edit: "text", value: ({ who }) => (typeof who === "string" ? who : "") },
    { key: "gp", label: `${MONEY_PREFIX}.col.gp`, edit: "number", value: ({ gp }) => numOrNull(gp) ?? 0 },
  ],
});

/** Send a faction's older rows to its journal whenever its list grows, whoever's press made it. */
export function installFactionMoney() {
  Hooks.on("updateActor", unswitched((actor, changes) => {
    const { log } = /** @type {{log?: unknown[]}} */ (changes.system ?? {});
    if (String(actor.type) === FACTION_TYPE && log && log.length > KEEP) settleLedger(FACTION_LEDGER, String(actor.uuid)).catch(console.error);
  }));
}

/**
 * Whether somebody of the staff draws nothing from the faction: they are dead, or a hireling on the leader's own payroll.
 * @param {string} leaderUuid
 * @returns {(member: {uuid: string}) => boolean}
 */
const onPayroll = (leaderUuid) => ({ uuid }) => {
  const actor = /** @type {Actor.Stored | null} */ (actorOfUuid(uuid));
  return Boolean(actor && isDead(actor)) || Boolean(actor && leaderUuid && isInService(actor) && getManager(actor)?.uuid === leaderUuid);
};

/**
 * What a month of the staff costs, as this seat may read it, and the months owed.
 * @param {Purse} purse
 * @param {boolean} judge
 */
export function wagesDue({ posts, members, leaderUuid, paidTo }, judge) {
  const elsewhere = onPayroll(leaderUuid);
  const open = wageLines(posts, members.filter(({ hidden }) => !hidden), elsewhere);
  const secret = wageLines(posts, members.filter(({ hidden }) => hidden), elsewhere);
  return { open, secret: judge ? secret : [], untold: judge ? 0 : sumOf(secret), months: paidTo === null ? 0 : monthsBetween(paidTo, nowTime()) };
}

/** @typedef {{months: number, gp: number | null}} Paying `gp` is a sum typed over what the lines come to */

/**
 * Pay the staff: the coin, a row for the ledger and the card. A player pays those they know of, and the Judge finds a row about the rest.
 * @param {Payer} payer
 * @param {Paying} paying
 */
export async function payWages(payer, { months, gp }) {
  const { paidTo } = storedPurse(payer);
  const judge = game.user.isGM;
  const { open, secret, untold } = wagesDue(storedPurse(payer), judge);
  const worked = sumOf([...open, ...secret]) * months;
  const paid = gp ?? worked;
  const hiddenGp = secret.length > 0 ? Math.max(0, paid - sumOf(open) * months) : 0;
  const who = loc(countKey("months", months), { n: String(months) });
  /** @type {string[]} */
  const notes = [];
  const done = await inTurn(payer, async () => {
    const purse = storedPurse(payer);
    const held = purse.syndicate.treasuryGp;
    const moves = keepsMoney() && held !== null;
    // A press made before the last one was written has been paid by it.
    if (purse.paidTo !== paidTo) return false;
    if (moves && held < paid && !judge) {
      notifyGuidance("warn", loc("short", { gp: gpText(paid - held) }));
      return false;
    }
    if (!moves) notes.push(loc("byHand"));
    else if (held < paid) notes.push(loc("short", { gp: gpText(paid - held) }));
    const rows = [
      moneyRow({ what: "wages", who, gp: hiddenGp - paid }),
      moneyRow({ what: "wages", who, gp: 0 - hiddenGp, hidden: true }),
    ].filter((row) => row.gp !== 0);
    if (untold > 0) rows.push(moneyRow({ what: "unpaid", who: loc("untold", { gp: gpText(untold * months) }), hidden: true }));
    await payer.update(/** @type {never} */ ({
      "system.log": [...purse.log, ...rows],
      "system.paidTo": paidUpTo(purse.paidTo ?? nowTime(), months, nextMonthStart),
      ...(moves ? { "system.syndicate.treasuryGp": held - paid } : {}),
    }));
    return true;
  });
  if (!done) return;
  const lines = [...open, ...secret].map((line) => ({ name: line.name, detail: loc("line", { n: String(line.heads), wage: gpText(line.wage), months: who }), total: gpText(line.gp * months) }));
  // A card that names somebody the players were never told of stays with the Judges.
  const post = secret.length > 0 ? postToJudges : postInChatMode;
  await post(/** @type {never} */ ({
    speaker: ChatMessage.getSpeaker({ actor: payer }),
    content: renderRollCard({
      title: loc("paid"), subtitle: payer.name, labels: { name: loc("col.what"), total: loc("col.gp") }, sections: [{ rows: lines }],
      lines: [gp === null || gp === worked ? loc("total", { gp: gpText(paid) }) : loc("totalTyped", { gp: gpText(paid), worked: gpText(worked) }), ...notes],
    }),
  }));
}
