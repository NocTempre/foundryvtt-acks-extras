// @ts-check
/* global game, foundry, fromUuid, ChatMessage, Roll */
/**
 * What is done at a place's games, on a Judge's seat whoever presses: the day's
 * card rolled, a contest added, changed, decided or taken off, a bet taken and
 * a character entered. One place's acts run in turn, each reading the place
 * when the one before it has landed. A fixed contest is told to Judges alone.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { grantGold } from "../../henchmen/acks-adapter.mjs";
import { spendGold } from "../../lib/spend-gold.mjs";
import { abilityMod } from "../../lib/actor-read.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { keyedLanes } from "../../lib/lanes.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { htmlText } from "../../lib/secrets.mjs";
import { registerHandler, relayToGM, senderOwns } from "../../lib/sockets.mjs";
import { makeLoc, tenths } from "../../lib/util.mjs";
import { drawDay, fighter, openingOdds, someone, tableOf, throwOn } from "./draw.mjs";
import { countBout, fighterAt, isFallen, markFallen, recordOf } from "./record.mjs";
import { boutOver } from "../school/store.mjs";
import { LEAST, SIDES, chanceOf, handedBack, houseSide, membersOf, otherSide, roomToBet, roundsToWin, settled, unfought } from "./logic.mjs";
import { isOpen } from "./crowd-logic.mjs";
import { heldLess } from "./sponsor-logic.mjs";
import { teach, worthOfBeating } from "./ring-xp.mjs";

/** @typedef {import("./fields.mjs").Games} Games */
/** @typedef {import("./fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("./fields.mjs").Bout} Bout */
/** @typedef {import("./fields.mjs").Bet} Bet */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{placeUuid: string, boutId: string, actorUuid: string, side: string, stake: number, requestUserId?: string | null}} BetAsk */
/** @typedef {{placeUuid: string, listId: string, actorUuid: string, requestUserId?: string | null}} EntryAsk */
/** @typedef {{winner?: string, fix?: number, oddsA?: number, oddsB?: number, xp?: {a: number | null, b: number | null}, famed?: boolean}} Ruling figures a Judge put in the press's place: `xp` is what each side's win teaches, `famed` that the winner earned a nickname */
/** @typedef {{uuid: string, repute: "good" | "bad"}} Renown a fighter who earned a nickname, and how it is meant */
/** @typedef {{names: string, stake: number, back: number}} Told */

const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);
const inTurn = keyedLanes();

/**
 * @template T
 * @param {string} uuid
 * @returns {Promise<T | null>}
 */
const read = async (uuid) => /** @type {T | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (uuid)) : null));

/**
 * The games of a place as plain data, a copy.
 * @param {GamesPlace} place
 */
export const storedGames = (place) => /** @type {{system: {games: Games}}} */ (/** @type {unknown} */ (place.toObject())).system.games;

/**
 * Write some of a place's games.
 * @param {GamesPlace} place
 * @param {Partial<Games>} patch
 */
export const writeGames = (place, patch) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { games: patch } })));

/**
 * One act on a place's games, after those before it.
 * @template T
 * @param {GamesPlace} place
 * @param {(games: Games) => Promise<T>} work
 * @returns {Promise<T>}
 */
export const act = (place, work) => /** @type {Promise<T>} */ (inTurn(place.uuid, () => work(storedGames(place))));

/**
 * Two names of one contest.
 * @param {Bout} bout
 */
export const versus = ({ a, b }) => (b.name ? loc("versus", { a: a.name, b: b.name }) : a.name);

/** @param {string[]} names */
const joined = (names) => game.i18n.getListFormatter().format(names);

/**
 * Hand open bets their stakes back.
 * @param {Bet[]} bets
 */
async function refund(bets) {
  for (const bet of bets.filter((one) => one.coin)) {
    const actor = /** @type {Actor.Stored | null} */ (await read(bet.who));
    if (actor) await grantGold(/** @type {never} */ (actor), bet.stake, { gate: false });
  }
}

/**
 * Hand a sponsor back what it paid for contests that never came to be fought.
 * @param {Bout[]} bouts
 */
async function unspent(bouts) {
  for (const { sponsor, paid } of bouts) {
    const purse = paid > 0 ? fighterAt(sponsor) : null;
    if (purse) await grantGold(/** @type {never} */ (purse), paid, { gate: false });
  }
}

/**
 * Take contests off the card, their open bets handed back and an unfought one's cost to its sponsor.
 * @param {GamesPlace} place
 * @param {(bout: Bout) => boolean} which
 */
export const takeOff = (place, which) => act(place, async (games) => {
  const gone = new Set(games.card.filter(which).map((bout) => bout.id));
  await refund(games.bets.filter((bet) => gone.has(bet.bout) && !bet.done));
  const unheld = games.card.filter((bout) => gone.has(bout.id) && !bout.winner && bout.cost > 0);
  await unspent(unheld);
  await writeGames(place, { card: games.card.filter((bout) => !gone.has(bout.id)), bets: games.bets.filter((bet) => !gone.has(bet.bout)), ...(unheld.length > 0 ? { held: heldLess(games.held, unheld.reduce((sum, { cost }) => sum + cost, 0)) } : {}) });
});

/**
 * Give one open bet back, and strike it.
 * @param {GamesPlace} place
 * @param {string} betId
 */
export const callOff = (place, betId) => act(place, async (games) => {
  const held = games.bets.filter((bet) => bet.id === betId);
  await refund(held.filter((bet) => !bet.done));
  await writeGames(place, { bets: games.bets.filter((bet) => bet.id !== betId) });
});

/**
 * Roll the day's contests in the place of the ones that stand, and tell the Judges what was thrown.
 * One a sponsor paid for stays until it is fought, and one whose loser waits for the crowd until that is settled.
 * @param {GamesPlace} place
 */
export async function rollDay(place) {
  await takeOff(place, (bout) => (bout.winner ? bout.losers.every(({ verdict }) => !isOpen(verdict)) : bout.cost === 0));
  await act(place, async (games) => {
    const drawing = { games, used: /** @type {Set<string>} */ (new Set()), join: joined, dice: /** @type {Roll[]} */ ([]) };
    const { drawn, wanted, short } = await drawDay(drawing);
    const card = drawn.map((bout) => ({ ...bout, id: foundry.utils.randomID(), winner: "" }));
    await writeGames(place, { card: [...games.card, ...card] });
    const worth = card.reduce((sum, bout) => sum + (bout.value ?? 0), 0);
    await postToJudges({
      rolls: wanted ? [wanted] : [],
      content: renderRollCard({
        title: loc("dayTitle", { place: place.name }),
        labels: { name: loc("contest"), total: loc("oddsHead") },
        sections: [{ rows: card.map((bout) => ({ name: versus(bout), total: bout.oddsA + bout.oddsB > 0 ? `${bout.oddsA} : ${bout.oddsB}` : loc("noOdds"), detail: bout.kind })) }],
        lines: [
          ...(wanted ? [loc("dayCount", { formula: wanted.formula, n: wanted.total })] : []),
          ...(worth ? [loc("dayWorth", { gp: gpText(worth) })] : []),
          ...(short ? [loc("dayShort")] : []),
        ],
      }),
    });
  });
}

/**
 * A contest thrown for by the rounds each side needs, each shifted by a throw on
 * the place's table: the sooner wins, and a tie is thrown again. Null where a
 * fighter's figures or the table are missing.
 * @param {Bout} bout
 * @param {Games} games
 */
async function race(bout, { initStep, shiftUuid }) {
  const rounds = roundsToWin(bout, initStep);
  const table = rounds && await tableOf(shiftUuid);
  if (!rounds || !table) return null;
  for (let i = 0; i < TIES; i++) {
    const [a, b] = [await throwOn(table, false), await throwOn(table, false)];
    const [timeA, timeB] = [Math.max(LEAST, rounds.a + shift(a.result)), Math.max(LEAST, rounds.b + shift(b.result))];
    if (timeA === timeB) continue;
    const winner = timeA < timeB ? "a" : "b";
    const row = (/** @type {"a" | "b"} */ side, /** @type {typeof a} */ thrown, /** @type {number} */ time) => ({ name: bout[side].name, total: thrown.roll.total ?? 0, detail: loc("raceParts", { need: tenths(rounds[side]), shift: signed(shift(thrown.result)), time: tenths(time) }), outcome: side === winner ? loc("sooner") : "", emphasis: /** @type {const} */ ("neutral") });
    return { winner, rows: [row("a", a, timeA), row("b", b, timeB)], rolls: [a.roll, b.roll] };
  }
  return null;
}

/**
 * The rounds a result of the shift table reads as; none where it holds no number.
 * @param {import("./draw.mjs").Result | null} result
 */
function shift(result) {
  const text = result?.description ? htmlText(result.description) : (result?.name ?? "");
  const rounds = Number.parseFloat(text.replace("\u{2212}", "-"));
  return Number.isNaN(rounds) ? 0 : rounds;
}

/** How often a tied race is thrown again. */
const TIES = 20;

/**
 * How a contest was settled: by a hand, by the house, or by the die.
 * @param {Bout} bout
 * @param {Games} games
 * @param {string} [winner] the side a Judge named
 */
async function throwFor(bout, games, winner = "") {
  const { bets } = games;
  if (winner) return { winner, rows: [], rolls: [], line: loc("named") };
  /** @type {Roll[]} */
  const rolls = [];
  const rows = [];
  if (bout.fix > 0) {
    const roll = await new Roll("1d100").evaluate();
    rolls.push(roll);
    const fixed = roll.total <= bout.fix;
    rows.push({ name: loc("fixThrow"), total: roll.total, target: bout.fix, targetSuffix: "-", outcome: loc(fixed ? "fixed" : "fair"), emphasis: /** @type {const} */ ("neutral") });
    const side = fixed ? houseSide(bout, bets) : "";
    if (side) return { winner: side, rows, rolls, line: loc("houseWins", { name: bout[/** @type {"a" | "b"} */ (side)].name }) };
  }
  const timed = await race(bout, games);
  if (timed) return { ...timed, rows: [...rows, ...timed.rows], rolls: [...rolls, ...timed.rolls], line: "" };
  const { die, upTo } = chanceOf(bout);
  const roll = await new Roll(`1d${die}`).evaluate();
  rolls.push(roll);
  const side = roll.total <= upTo ? "a" : "b";
  rows.push({ name: loc("boutThrow", { name: bout.a.name, die }), total: roll.total, target: upTo, targetSuffix: "-", outcome: bout[side].name, emphasis: /** @type {const} */ ("neutral") });
  return { winner: side, rows, rolls, line: "" };
}

/**
 * Count a character's wins in a row, and throw for a visit after each.
 * @param {Games} games
 * @param {Bet[]} done
 */
async function luck(games, done) {
  const streaks = new Map(games.streaks.map((row) => [row.who, row.count]));
  const rows = [];
  /** @type {Roll[]} */
  const rolls = [];
  for (const bet of done) {
    const won = bet.back > 0;
    const run = won ? (streaks.get(bet.who) ?? 0) + 1 : 0;
    streaks.set(bet.who, run);
    if (!won || !games.visitRoll || games.visitAt === null) continue;
    const actor = /** @type {Actor.Stored | null} */ (await read(bet.who));
    const charm = actor ? abilityMod(/** @type {never} */ (actor), "cha") : 0;
    const roll = await new Roll(games.visitRoll).evaluate();
    rolls.push(roll);
    const total = roll.total + charm - run;
    const visit = total <= games.visitAt;
    rows.push({ name: loc("luck", { name: bet.name }), total, target: games.visitAt, targetSuffix: "-", detail: loc("luckParts", { roll: roll.total, charm: signed(charm), run }), outcome: loc(visit ? "visit" : "noVisit"), emphasis: visit ? /** @type {const} */ ("failure") : /** @type {const} */ ("muted") });
  }
  return { streaks: [...streaks].flatMap(([who, count]) => (count ? [{ who, count }] : [])), rows, rolls };
}

/**
 * Pay what a decided contest owes: its bets, and its prize to a character who won it.
 * @param {Bout} bout
 * @param {Bet[]} done
 */
async function payOut(bout, done) {
  const rows = [];
  for (const bet of done) {
    const actor = /** @type {Actor.Stored | null} */ (bet.coin && bet.back ? await read(bet.who) : null);
    if (actor) await grantGold(/** @type {never} */ (actor), bet.back, { gate: false });
    rows.push({ name: loc("betOf", { name: bet.name, on: bout[/** @type {"a" | "b"} */ (bet.side)].name }), total: gpText(bet.back), detail: loc(bet.coin ? "stakeOf" : "stakeByHand", { gp: gpText(bet.stake) }), outcome: loc(bet.back ? "won" : "lost"), emphasis: bet.back ? /** @type {const} */ ("success") : /** @type {const} */ ("muted") });
  }
  const winner = bout[/** @type {"a" | "b"} */ (bout.winner)];
  const champion = /** @type {{type: string, name: string} | null} */ (await read(winner.uuid));
  if (!bout.prize || champion?.type !== "character") return { rows, prize: "" };
  if (automationOn("automateBets")) await grantGold(/** @type {never} */ (champion), bout.prize, { gate: false });
  return { rows, prize: loc(automationOn("automateBets") ? "prizePaid" : "prizeOwed", { name: champion.name, gp: gpText(bout.prize) }) };
}

/**
 * The beaten side of a contest the crowd judges, one row for each who still lives, with the record each came in on.
 * @param {Bout} bout
 * @returns {import("./fields.mjs").Loser[]}
 */
function losersOf(bout) {
  const side = bout[/** @type {"a" | "b"} */ (otherSide(bout.winner))];
  if (bout.ends !== "crowd" || !side.name) return [];
  const uuids = membersOf(side);
  return (uuids.length > 0 ? uuids.filter((uuid) => !isFallen(uuid)) : [""]).map((uuid) => {
    const { won, lost } = recordOf(fighterAt(uuid));
    return { id: foundry.utils.randomID(), uuid, name: fighterAt(uuid)?.name ?? side.name, won, lost, verdict: "", maneuvers: 0, broke: false, cheated: false, other: 0 };
  });
}

/**
 * The winner who earned a good nickname: one a Judge says so of, or one without any who beat a fighter with one.
 * @param {Bout} bout
 * @param {boolean} famed
 * @returns {Renown | null}
 */
function renownOf(bout, famed) {
  const [winner, loser] = [bout.winner, otherSide(bout.winner)].map((side) => membersOf(bout[/** @type {"a" | "b"} */ (side)]));
  const [uuid] = winner ?? [];
  if (!uuid || winner?.length !== 1 || !fighterAt(uuid)) return null;
  const beatFame = recordOf(fighterAt(uuid)).repute !== "good" && (loser ?? []).some((one) => recordOf(fighterAt(one)).repute === "good");
  return famed || (automationOn("automateCrowd") && beatFame) ? { uuid, repute: "good" } : null;
}

/**
 * Decide a contest: throw or take the Judge's word, settle its bets, and post
 * the result to the table and what fed it to the Judges.
 * @param {GamesPlace} place
 * @param {string} boutId
 * @param {Ruling} [ruling]
 * @returns {Promise<Renown | null>} a winner who earned a nickname
 */
export const decide = (place, boutId, ruling = {}) => act(place, async (games) => {
  const found = games.card.find((one) => one.id === boutId);
  if (!found || found.winner) return null;
  const { winner: named = "", xp, famed = false, ...figures } = ruling;
  const bout = { ...found, ...figures };
  // Odds a Judge changed for this throw are what it is thrown by, whatever the fighters' figures say.
  const edited = bout.oddsA !== found.oddsA || bout.oddsB !== found.oddsB;
  const { winner, rows, rolls, line } = await throwFor(bout, edited ? { ...games, shiftUuid: "" } : games, named);
  /** @type {Bout} */
  const over = { ...bout, winner };
  over.losers = losersOf(over);
  const renown = renownOf(over, famed);
  const done = settled(over, games.bets);
  const run = await luck(games, done);
  // Written before any coin moves, so a second press finds it decided.
  await writeGames(place, { card: games.card.map((one) => (one.id === boutId ? over : one)), bets: games.bets.map((bet) => done.find((one) => one.id === bet.id) ?? bet), streaks: run.streaks });
  const { rows: paid, prize } = await payOut(over, done);
  await countBout(over);
  await boutOver(place.uuid, over, { prizePaid: Boolean(prize) });
  const [victor, beaten] = [over[/** @type {"a" | "b"} */ (winner)], over[/** @type {"a" | "b"} */ (otherSide(winner))]];
  if (over.ends === "death" && automationOn("automateCrowd")) for (const uuid of membersOf(beaten)) await fall(uuid);
  const worked = automationOn("automateBoutXp") ? worthOfBeating(beaten, games.xpBy) : 0;
  const lessons = beaten.name ? await teach(victor, xp ? xp[/** @type {"a" | "b"} */ (winner)] : worked) : [];
  const won = victor.name;
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
    speaker: { alias: place.name },
    content: renderRollCard({
      title: place.name, subtitle: over.kind, flavor: loc("wins", { name: won, other: beaten.name }), bare: true,
      labels: { name: loc("bettor"), total: loc("handedBack") }, sections: paid.length ? [{ rows: paid }] : [], lines: [...(prize ? [prize] : []), ...lessons],
    }),
  }));
  await postToJudges({
    rolls: [...rolls, ...run.rolls],
    content: renderRollCard({ title: loc("judgeTitle"), subtitle: versus(over), flavor: loc("wins", { name: won, other: beaten.name }), labels: { total: loc("rolled"), target: loc("orLess") }, sections: [{ rows: [...rows, ...run.rows] }], lines: [...(over.oddsA + over.oddsB > 0 ? [loc("oddsWere", { a: over.oddsA, b: over.oddsB })] : []), ...(line ? [line] : [])] }),
  });
  return renown;
});

/**
 * Mark a slain fighter, where it is an actor.
 * @param {string} uuid
 */
export async function fall(uuid) {
  const actor = fighterAt(uuid);
  if (actor) await markFallen(actor);
}

/**
 * Take a bet, on a Judge's seat.
 * @param {BetAsk} ask
 * @returns {Promise<Answer>}
 */
async function betHere({ placeUuid, boutId, actorUuid, side, stake, requestUserId = null }) {
  const [place, actor] = [/** @type {GamesPlace | null} */ (await read(placeUuid)), /** @type {Actor.Stored | null} */ (await read(actorUuid))];
  if (!place || !actor || !senderOwns(requestUserId, actor)) return { ok: false, reason: "gone" };
  return act(place, async (games) => {
    const bout = games.card.find((one) => one.id === boutId && !one.winner);
    const reason = bout ? refusal(bout, games.bets, { actor, side, stake, judge: !requestUserId }) : "closed";
    if (reason || !bout) return { ok: false, reason };
    const win = handedBack(bout, side, stake, games.fee) ?? 0;
    const coin = automationOn("automateBets");
    if (coin && !(await spendGold(/** @type {never} */ (actor), stake, loc("stakeNote", { place: place.name }), { chat: false, gate: false }))) return { ok: false, reason: "purse" };
    await writeGames(place, { bets: [...games.bets, { id: foundry.utils.randomID(), bout: boutId, who: actor.uuid, name: actor.name, side, stake, win, coin, done: false, back: 0 }] });
    await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: renderRollCard({ title: loc("betTitle", { place: place.name }), subtitle: actor.name, flavor: versus(bout), lines: [loc(coin ? "betLine" : "betLineByHand", { gp: gpText(stake), name: bout[/** @type {"a" | "b"} */ (side)].name, back: gpText(win) })] }),
    }));
    return { ok: true };
  });
}

/**
 * Why a bet is not taken, or "". A Judge may pass the contest's value, which holds a player.
 * @param {Bout} bout
 * @param {Bet[]} bets
 * @param {{actor: Actor.Stored, side: string, stake: number, judge: boolean}} bet
 */
function refusal(bout, bets, { actor, side, stake, judge }) {
  if (SIDES.every((one) => one !== side) || Number.isNaN(stake) || Math.round(stake * 100) <= 0) return "stake";
  if (handedBack(bout, side, stake) === null) return "noPrice";
  if (!judge && stake > (roomToBet(bout, bets, actor.uuid) ?? Infinity)) return "limit";
  return automationOn("automateBets") && spendableGp(/** @type {never} */ (actor)) < stake ? "purse" : "";
}

/**
 * Put a fighter on a place's card against somebody named, or drawn from the way to end.
 * @param {GamesPlace} place
 * @param {Actor.Stored} actor
 * @param {{listId: string, foe?: string, volunteer?: boolean, ends?: string, worth?: number | null, booking?: (boutId: string) => Promise<unknown>}} how `volunteer` where the place has to let characters step in; `booking` writes what must stand before the contest does, so a reload between the two leaves none that nobody is booked for
 * @returns {Promise<Answer>}
 */
export const enterFighter = (place, actor, { listId, foe = "", volunteer = false, ends, worth = null, booking }) => act(place, async (games) => {
  const list = games.lists.find((one) => one.id === listId);
  if ((volunteer && !games.volunteers) || (listId && !list)) return { ok: false, reason: "closed" };
  if (games.card.some((bout) => !bout.winner && SIDES.some((side) => bout[side].uuid === actor.uuid))) return { ok: false, reason: "entered" };
  const used = new Set(games.card.flatMap((bout) => [bout.a.name, bout.b.name]));
  const drawn = list?.fighters && !foe ? await someone({ games, used, join: joined, dice: [] }, list.tableUuid, list.fresh) : null;
  const [a, b] = [{ ...fighter(actor), worth }, drawn ?? { name: foe || loc("toBeNamed"), img: "", uuid: "" }];
  const bout = { ...unfought(ends ?? list?.ends), id: foundry.utils.randomID(), kind: list?.name ?? "", a, b, ...openingOdds(a, b, games), value: null, prize: list?.prize ?? null, fix: 0, winner: "" };
  await booking?.(bout.id);
  await writeGames(place, { card: [...games.card, bout] });
  await ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({ speaker: ChatMessage.getSpeaker({ actor }), content: renderRollCard({ title: place.name, subtitle: bout.kind, flavor: loc("stepsIn", { name: actor.name, foe: bout.b.name }), bare: true }) }));
  return { ok: true };
});

/**
 * Enter a character, against somebody drawn from the list, on a Judge's seat.
 * @param {EntryAsk} ask
 * @returns {Promise<Answer>}
 */
async function enterHere({ placeUuid, listId, actorUuid, requestUserId = null }) {
  const [place, actor] = [/** @type {GamesPlace | null} */ (await read(placeUuid)), /** @type {Actor.Stored | null} */ (await read(actorUuid))];
  if (!place || !actor || !listId || !senderOwns(requestUserId, actor)) return { ok: false, reason: "gone" };
  const { ok, reason } = await enterFighter(place, actor, { listId, volunteer: true });
  return reason ? { ok, reason } : { ok };
}

/**
 * Put an ask to the Judge's seat, and say why where it was refused.
 * @param {string} action
 * @param {object} ask
 * @param {(ask: never) => Promise<Answer>} here
 */
async function put(action, ask, here) {
  const { ok, reason = "gone" } = /** @type {Answer} */ (await relayToGM(action, ask, /** @type {never} */ (here)));
  if (!ok && reason !== "relay") notifyGuidance("warn", loc(`refused.${reason}`));
  return ok;
}

/**
 * Bet on a contest.
 * @param {BetAsk} ask
 */
export const bet = (ask) => put("gamesBet", ask, betHere);
/**
 * Enter a character in a contest.
 * @param {EntryAsk} ask
 */
export const enter = (ask) => put("gamesEnter", ask, enterHere);

registerHandler("gamesBet", (ask) => betHere(/** @type {BetAsk} */ (ask)));
registerHandler("gamesEnter", (ask) => enterHere(/** @type {EntryAsk} */ (ask)));
