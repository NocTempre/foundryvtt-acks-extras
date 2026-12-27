// @ts-check
/* global foundry, Roll, fromUuid */
/**
 * What is done to a place that burns: the throw when a party comes back, the
 * fire with its cause, the blame once it is out, the rebuilding, and the
 * opening. Everyone is told that it burns and whom the town blames. The cause
 * stays with the Judges, as does the day it opens, and that a throw will burn
 * it until the party goes there.
 */
import { siteSet } from "../../domains/site.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { postToJudges, postToTable } from "../../lib/roll-audience.mjs";
import { daysPerWeek, secondsPerWeek } from "../../lib/world-time.mjs";
import { resultsAt } from "../table-result.mjs";
import { forget } from "./choices.mjs";
import { FIRE, HOW } from "./fields.mjs";
import { catches, isDown, isRebuilt, opensAt } from "./logic.mjs";
import { beginWork, dropWork, openingAt, opensText } from "./rebuild.mjs";
import { cardOf, inTurn, lastFire, loc, nowTime, places, storedFire, writeFire, writeLast } from "./store.mjs";

/** @typedef {import("./fields.mjs").Fire} Fire */
/** @typedef {import("./fields.mjs").FirePlace} FirePlace */

/** The buttons of the fire cards. */
export const PRESS = Object.freeze({ throw: "acksExtrasFireThrow", out: "acksExtrasFireOut", meet: "acksExtrasFireMeet", spare: "acksExtrasFireSpare", deed: "acksExtrasFireDeed" });

/**
 * Whether a place is shut by a fire, while its switch is on.
 * @param {FirePlace} place
 */
export const isShut = (place) => automationOn("automateFireShut") && isDown(place.system.fire);

/**
 * What a fire not yet met waits for, in words.
 * @param {FirePlace} place
 * @returns {string}
 */
export const dueText = ({ system: { fire: { dueFor } } }) => (dueFor ? loc("dueFor", { party: dueFor }) : loc("due"));

/** @typedef {{text: string, secret: string, who: string, what: string, row: number | null, rolls: Roll[]}} Thrown */

/** @type {Readonly<Thrown>} What a table that is not there gives. */
const NOTHING = Object.freeze({ text: "", secret: "", who: "", what: "", row: null, rolls: [] });
const kindOf = (/** @type {{uuid: string}} */ { uuid }) => foundry.utils.parseUuid(uuid).type;
const words = (/** @type {string[]} */ ...parts) => parts.filter(Boolean).join(" ");

/**
 * Throw on one of a place's tables; blank where it has none. `secret` is what a
 * Judge reads, `text` what players may, `who` an actor the row stands for, whom
 * the players read of in the row's place, and `what` the first other thing it
 * hands out. A row that hands out a table is thrown on that one in turn.
 * @param {string} uuid
 * @param {string[]} [past] the tables thrown on before this one
 * @returns {Promise<Thrown>}
 */
async function throwOn(uuid, past = []) {
  const table = /** @type {RollTable.Stored | null} */ (uuid ? await fromUuid(/** @type {`RollTable.${string}`} */ (uuid)) : null);
  if (!table?.formula) return NOTHING;
  const roll = await new Roll(table.formula).evaluate();
  const { text, secret, goods, row = null } = resultsAt(table, roll.total);
  const seen = [...past, uuid];
  const next = goods.find((good) => kindOf(good) === "RollTable" && !seen.includes(good.uuid));
  const inner = next ? await throwOn(next.uuid, seen) : NOTHING;
  const given = goods.filter((good) => good !== next);
  const named = given.map(({ name }) => name);
  const person = goods.find((good) => kindOf(good) === "Actor") ?? { uuid: inner.who, name: inner.text };
  return { text: person.uuid ? person.name : words(text, ...named, inner.text), secret: words(secret || text, ...named, inner.secret), who: person.uuid, what: given[0]?.uuid ?? inner.what, row, rolls: [roll, ...inner.rolls] };
}

/**
 * The Judges' card of one throw, with a button where something is left to press.
 * @param {FirePlace} place
 * @param {"cause" | "blame"} key
 * @param {Thrown} thrown
 * @param {import("./store.mjs").CardButton[]} [buttons]
 */
const tellJudges = (place, key, { secret, rolls }, buttons = []) => postToJudges({
  ...cardOf(place, { title: loc("judgeTitle"), rows: rolls.slice(0, 1).map((roll) => ({ name: loc(key), total: roll.total ?? 0, detail: secret })), lines: rolls.length ? [] : [loc(`${key}NoTable`)], buttons }),
  rolls,
});

/**
 * Set a place on fire: everyone is told, and its cause is thrown for the Judges.
 * A place already down burns anew, since a half-built one can.
 * @param {FirePlace} place
 * @param {string} [how] what set it off
 */
export const burn = (place, how = HOW.hand) => inTurn(place.uuid, async () => {
  const { causeUuid, fires } = storedFire(place);
  const cause = await throwOn(causeUuid);
  await dropWork(place);
  await writeFire(place, { state: FIRE.burning, due: false, dueFor: "", until: null, workId: "", fires: [...fires, { id: foundry.utils.randomID(), at: nowTime(), how, cause: cause.secret, causeRow: cause.row, whatUuid: cause.what, blame: "", whoUuid: "", row: null, view: "", choices: [] }] });
  await postToTable(cardOf(place, { title: loc("burns") }));
  await tellJudges(place, "cause", cause, [{ action: PRESS.out, label: loc("out"), data: { place: place.uuid } }]);
});

/**
 * Throw for whom the town blames, and tell everyone. What a side did about
 * somebody blamed before is no choice about this one, and its deed is taken back.
 * @param {FirePlace} place
 */
async function throwBlame(place) {
  const blame = await throwOn(storedFire(place).blameUuid);
  if (blame.rolls.length) {
    const { choices = [] } = lastFire(storedFire(place)) ?? {};
    await forget(place, choices.filter(({ stage }) => stage !== "fire"));
    await writeLast(place, () => ({ blame: blame.text, whoUuid: blame.who, row: blame.row, view: "", choices: choices.filter(({ stage }) => stage === "fire") }));
  }
  if (blame.text) await postToTable(cardOf(place, { title: loc("blame"), lines: [loc("blamed", { who: blame.text })] }));
  await tellJudges(place, "blame", blame);
}

/**
 * Throw anew for whom the town blames.
 * @param {FirePlace} place
 */
export const blameAnew = (place) => inTurn(place.uuid, () => throwBlame(place));

/**
 * Throw anew for what caused the last fire, for the Judges alone.
 * @param {FirePlace} place
 */
export const causeAnew = (place) => inTurn(place.uuid, async () => {
  const cause = await throwOn(storedFire(place).causeUuid);
  if (cause.rolls.length) await writeLast(place, () => ({ cause: cause.secret, causeRow: cause.row, whatUuid: cause.what }));
  await tellJudges(place, "cause", cause);
});

/**
 * Say what caused the last fire, by hand.
 * @param {FirePlace} place
 * @param {{cause?: string, causeRow?: number | null, whatUuid?: string}} patch
 */
export const writeCause = (place, patch) => inTurn(place.uuid, () => writeLast(place, () => patch));

/**
 * Say who is blamed, or what the town takes them for, by hand.
 * @param {FirePlace} place
 * @param {{whoUuid?: string, blame?: string, row?: number | null, view?: string}} patch
 */
export const writeBlame = (place, patch) => inTurn(place.uuid, () => writeLast(place, () => patch));

/**
 * The throw when a party comes back. One that burns the place is kept until the party goes there.
 * @param {FirePlace} place
 * @param {{roll?: string, on?: number | null}} [edit] the figures a press changed
 * @param {string} [party] the name of the party that came back
 * @returns {Promise<boolean>} whether the place will burn
 */
export async function throwForFire(place, edit = {}, party = "") {
  const { roll: formula, on } = { ...storedFire(place), ...edit };
  if (!formula || on === null) return false;
  const roll = await new Roll(formula).evaluate();
  const burns = catches(roll.total, on);
  if (burns) await writeFire(place, { due: true, dueFor: party });
  const data = { place: place.uuid };
  await postToJudges({
    ...cardOf(place, { title: loc("throwTitle"), rows: [{ name: loc("roll", { formula }), total: roll.total, detail: loc("needs", { on }), outcome: loc(burns ? "caught" : "spared"), emphasis: burns ? "failure" : "success" }], lines: burns ? [dueText(place)] : [], buttons: burns ? [{ action: PRESS.meet, label: loc("meet"), data }, { action: PRESS.spare, label: loc("spare"), data }] : [] }),
    rolls: [roll],
  });
  return burns;
}

/**
 * The party goes there, and finds the place burning.
 * @param {FirePlace} place
 */
export const meetFire = async (place) => (storedFire(place).due ? burn(place, HOW.return) : undefined);

/**
 * Call off a fire not yet met.
 * @param {FirePlace} place
 */
export const spare = (place) => writeFire(place, { due: false, dueFor: "" });

/**
 * The fire is out: the town finds somebody to blame, and the rebuilding begins,
 * as a construction project where the place has a cost.
 * @param {FirePlace} place
 * @param {number | null} [weeks] typed over the place's own
 */
export const putOut = (place, weeks = storedFire(place).weeks) => inTurn(place.uuid, async () => {
  const { state, cost = null } = storedFire(place);
  if (state !== FIRE.burning) return;
  await siteSet.load();
  await writeFire(place, { state: FIRE.rebuilding, until: opensAt(nowTime(), weeks, secondsPerWeek()) });
  if (cost && weeks !== 0) await beginWork(place, cost, weeks && Math.max(1, Math.round(weeks * daysPerWeek())));
  await postToTable(cardOf(place, { title: loc("outTitle") }));
  const date = opensText(place);
  await postToJudges(cardOf(place, { title: loc("rebuilding"), lines: [date ? loc("opensOn", { date }) : loc("opensUnknown")] }));
  await throwBlame(place);
});

/**
 * Open a place that was down, and say so.
 * @param {FirePlace} place
 */
export const reopen = (place) => inTurn(place.uuid, async () => {
  if (!isDown(storedFire(place))) return;
  await dropWork(place);
  await writeFire(place, { state: FIRE.standing, until: null, workId: "" });
  await postToTable(cardOf(place, { title: loc("opens") }));
});

/** Open every place whose rebuilding is over. */
export const openRebuilt = async () => {
  const down = places().filter(({ system }) => system.fire.state === FIRE.rebuilding);
  if (down.length) await siteSet.load();
  for (const place of down) if (isRebuilt({ state: FIRE.rebuilding, until: openingAt(place) }, nowTime())) await reopen(place);
};

/**
 * Ask the Judges for a place's throw, a party having come back.
 * @param {FirePlace} place
 * @param {string} party its name
 */
export const askForThrow = (place, party) => postToJudges(cardOf(place, {
  title: loc("throwTitle"),
  lines: [loc("back", { party })],
  buttons: [{ action: PRESS.throw, label: loc("throw"), rolls: true, data: { place: place.uuid, party } }],
}));
