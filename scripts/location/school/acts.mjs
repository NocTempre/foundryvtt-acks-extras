// @ts-check
/* global game, foundry, ChatMessage, Roll, Actor */
/**
 * What is done at a gladiator school, on a Judge's seat whoever presses: a
 * fighter taken in, trained, rented out, sent to a place's games or let go,
 * staff taken on and dismissed, and the month's costs paid. The keeper's player
 * may press each of them; the figures and results a press was handed count only
 * from a Judge, and one the terms leave blank is a Judge's to say.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { FACTION_LEDGER, moneyRow, storedPurse, wagesDue, whatText } from "../../factions/money.mjs";
import { sumOf } from "../../factions/people-logic.mjs";
import { getManager, isInService } from "../../henchmen/acks-adapter.mjs";
import { JUDGE_PICK_CLASS } from "../../henchmen/rules/candidates.mjs";
import { employerOwnership } from "../../henchmen/engine/hire-limits.mjs";
import { makeNpc } from "../../henchmen/engine/npc-maker.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { ledgerRows } from "../../lib/ledger.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { registerHandler, relayToGM, senderOwns } from "../../lib/sockets.mjs";
import { isNotImported } from "../../lib/table-not-imported.mjs";
import { actorFolder, makeLoc } from "../../lib/util.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { monthStart, monthsToDays, secondsPerDay } from "../../lib/world-time.mjs";
import { enterFighter, storedGames } from "../games/acts.mjs";
import { countFight, fighterAt } from "../games/record.mjs";
import { WAGES, failsAt, fateOf, feeOf, kept, monthCost, monthPurse, prizeOf, throwsFate } from "./logic.mjs";
import { act, allSchools, awaits, bodyOf, coinLines, countElsewhere, isVeteran, holdsCoin, living, logged, move, movesCoin, nowTime, placeAt, schoolAt, sentOut, settle, storedSchool, unbooked, withFighter, writeSchool } from "./store.mjs";

/** @typedef {import("./fields.mjs").School} School */
/** @typedef {import("./fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("./fields.mjs").Fighter} Fighter */
/** @typedef {import("./fields.mjs").Staff} Staff */
/** @typedef {import("./logic.mjs").Fate} Fate */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {{ok: boolean, reason?: string}} Answer */
/** @typedef {{actorUuid?: string, name?: string, style?: string, trained?: boolean, unfit?: boolean, months?: number | null, gp?: number | null}} Taking */
/** @typedef {{id: string, passed?: boolean}} Finishing */
/** @typedef {{id: string, seen?: number, death?: boolean, rent?: number | null, prize?: number | null, fate?: string}} Renting */
/** @typedef {{id: string, at: string, listId?: string, foe?: string, death?: boolean, rent?: number | null, prize?: number | null}} Sending */
/** @typedef {{id: string, gp?: number}} Leaving */
/** @typedef {{upkeep?: number, wages?: number, healer?: number}} Month */
/** @typedef {{house: SchoolHouse, school: School, judge: boolean}} Desk what an act works at */
/** @typedef {{houseUuid: string, what: string, said: object, requestUserId?: string | null}} Ask */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
const MONEY_PREFIX = "ACKS-FACTIONS.money";
const no = (/** @type {string} */ reason) => ({ ok: false, reason });
const DONE = Object.freeze({ ok: true });

/**
 * @param {SchoolHouse} house
 * @param {object} card what the school's card says
 * @param {Roll[]} [rolls]
 */
const post = (house, card, rolls = []) => ChatMessage.create(/** @type {ChatMessage.CreateData} */ ({ speaker: { alias: house.name }, rolls, content: renderRollCard({ title: house.name, ...card }) }));

/**
 * The card of a press that threw, or whose result a Judge named.
 * @param {SchoolHouse} house
 * @param {object} head
 * @param {Roll | null} roll null where a Judge named it
 * @param {object} row what the throw's row says beside its total
 * @param {string[]} lines
 */
const postThrown = (house, head, roll, row, lines) => post(house, { ...head, ...(roll ? { sections: [{ rows: [{ ...row, total: roll.total }] }], lines } : { lines: [loc("named"), ...lines] }) }, roll ? [roll] : []);

/**
 * What is asked for a newcomer before a Judge says otherwise, or null where the terms are blank.
 * @param {School} school
 * @param {boolean} trained
 */
export function askingPrice({ terms: { worth, candidate, kit } }, trained) {
  if (trained) return worth;
  return candidate === null && kit === null ? null : (candidate ?? 0) + (kit ?? 0);
}

/**
 * The town a place stands in, with its urban families, or null.
 * @param {GamesPlace | null} place
 */
export function townOf(place) {
  /** @type {Set<string>} */
  const seen = new Set();
  for (let at = place; at && !seen.has(at.uuid);) {
    const { market = null, parentUuid = "" } = /** @type {{parentUuid?: string, market?: {urbanFamilies: number | null} | null}} */ (/** @type {unknown} */ (at.system));
    if (market?.urbanFamilies) return { uuid: at.uuid, families: market.urbanFamilies };
    seen.add(at.uuid);
    at = placeAt(parentUuid);
  }
  return null;
}

/**
 * The place a school stands on, or null.
 * @param {SchoolHouse} house
 */
export const seatOf = ({ system }) => placeAt(system.seatUuid);

/**
 * What a month of the town's games pays this school: the town's whole sum, the school's part of it, what it took this month less what it handed back, and what is left. Null where that is not known.
 * @param {SchoolHouse} house
 * @param {School} school
 */
export function townPurse(house, school) {
  const town = townOf(seatOf(house));
  const share = monthPurse(living(school.fighters).filter(({ state }) => state === "ready").length, school.terms, town?.families ?? null);
  if (share === null) return null;
  const from = monthStart(nowTime()) ?? 0;
  const taken = moneyRows(house, school).filter(({ what, time }) => ["rent", "refund"].includes(what) && time >= from).reduce((sum, { gp }) => sum + gp, 0);
  return { town: (school.terms.fund ?? 0) * (town?.families ?? 0), share, taken, left: Math.max(0, share - taken) };
}

/**
 * What the town's games still pay this school this month, or null where that is not known.
 * @param {SchoolHouse} house
 * @param {School} school
 */
export const purseLeft = (house, school) => townPurse(house, school)?.left ?? null;

/**
 * A school's money, oldest first.
 * @param {SchoolHouse} house
 * @param {School} school
 */
export const moneyRows = (house, school) => /** @type {School["log"]} */ (ledgerRows(FACTION_LEDGER, house.uuid, school.log));

/**
 * What a contest of a fighter is rented and paid at before anybody changes it.
 * @param {School} school
 * @param {Fighter} fighter
 * @param {boolean} death
 * @returns {{rent: number | null, prize: number | null}}
 */
export function contestTerms(school, fighter, death) {
  const fee = feeOf(fighter, school.terms, { veteran: isVeteran(fighter.uuid), death });
  return { rent: fee, prize: prizeOf(fighter, school.terms, fee) };
}

/**
 * The rent and prize a contest goes ahead at: a Judge's word, else the terms'. Null where neither says.
 * @param {Pick<Desk, "school" | "judge">} desk
 * @param {Fighter} fighter
 * @param {{death?: boolean, rent?: number | null, prize?: number | null}} said
 */
function agreed({ school, judge }, fighter, { death = false, rent: fee = null, prize = null }) {
  const plain = contestTerms(school, fighter, death);
  const asked = (judge ? fee : null) ?? plain.rent;
  return asked === null ? null : { rent: asked, prize: (judge ? prize : null) ?? plain.prize ?? 0 };
}

/**
 * The actor of a newcomer: the one named by uuid, else one made with the name, held by whoever holds the keeper.
 * @param {School} school
 * @param {Actor.Stored | null} actor
 * @param {string} name
 */
export async function newcomer({ keeper }, actor, name) {
  if (actor) return actor;
  const folder = (await actorFolder(loc("folder")))?.id ?? null;
  // A world without the people's tables gets a bare character.
  const made = await makeNpc({ level: 0, classKey: JUDGE_PICK_CLASS, alignment: "Neutral", folder }).catch((/** @type {unknown} */ error) => {
    if (isNotImported(error)) return null;
    throw error;
  });
  const master = fighterAt(keeper);
  const own = { name, prototypeToken: { name }, ...(master ? { ownership: employerOwnership(/** @type {never} */ (master)) } : {}) };
  if (made?.actor) return /** @type {Actor.Stored | undefined} */ (await made.actor.update(/** @type {never} */ (own))) ?? made.actor;
  const bare = /** @type {Actor.Stored | undefined} */ (/** @type {unknown} */ (await Actor.create(/** @type {never} */ ({ ...own, type: ACTOR_TYPE.character, folder, system: { details: { level: 0 } } }))));
  return bare ?? null;
}

/** @type {(school: School, uuid: string) => boolean} */
const holds = ({ fighters }, uuid) => kept(fighters).some((one) => one.uuid === uuid);

/**
 * A school that keeps a fighter, or null.
 * @param {string} uuid
 */
const keptAt = (uuid) => allSchools().find((house) => holds(storedSchool(house), uuid)) ?? null;

/**
 * Why a newcomer is not taken in, or "". One in another school is the Judge's to take, with a line that says so.
 * @param {School} school
 * @param {Taking} said
 * @param {string | null} user
 */
function unfitToTake(school, { actorUuid = "", name = "" }, user) {
  const held = fighterAt(actorUuid);
  if (actorUuid ? !held || !senderOwns(user, held) : !name.trim()) return "nobody";
  if (held && holds(school, held.uuid)) return "already";
  return user && held && keptAt(held.uuid) ? "elsewhere" : "";
}

/**
 * The card of a fighter taken in: another school that still keeps them, and the sum paid.
 * @param {SchoolHouse} house
 * @param {School} school
 * @param {{name: string, trained: boolean, other: SchoolHouse | null, price: number}} taken
 */
const postTaken = (house, school, { name, trained, other, price }) => post(house, {
  subtitle: name, flavor: loc(trained ? "takenTrained" : "takenToTrain"),
  lines: [...(other ? [loc("alsoAt", { name: other.name })] : []), ...(price ? [loc("paidOut", { gp: gpText(price) })] : []), ...handLine(school)],
});

/** @param {School} school */
const handLine = ({ keeper }) => (movesCoin() && fighterAt(keeper) ? [] : [loc("byHand")]);

/**
 * A row for a fighter just taken in.
 * @param {string} uuid
 * @param {string} style
 * @param {{trained: boolean, unfit: boolean, span: number | null}} how `span` is the months of training
 * @returns {Fighter}
 */
function enrolled(uuid, style, { trained, unfit, span }) {
  const days = trained ? null : monthsToDays(span);
  return { id: foundry.utils.randomID(), uuid, name: "", style, state: trained ? "ready" : "training", unfit, ready: days === null ? null : nowTime() + days * secondsPerDay(), worth: null, rent: null, prize: null, fights: [], booked: unbooked(), last: { bout: "", rent: 0 } };
}

/**
 * Take a fighter in, for a sum: to be trained, or trained already.
 * @param {Desk} desk
 * @param {Taking} said
 * @param {string | null} user
 * @returns {Promise<Answer>}
 */
async function take({ house, school, judge }, said, user) {
  const { trained = false, unfit = false, months = null, gp = null } = said;
  const [actorUuid, name, style] = [said.actorUuid, said.name, said.style].map((text) => (text ?? "").trim());
  const refused = unfitToTake(school, said, user);
  if (refused) return no(refused);
  const price = (judge ? gp : null) ?? askingPrice(school, trained);
  const other = keptAt(actorUuid ?? "");
  const span = (judge ? months : null) ?? school.terms.months;
  if (price === null) return no("askJudge");
  if (!holdsCoin(school, price)) return no("purse");
  // Made before the coin moves: a price is never paid for nobody.
  const actor = await newcomer(school, fighterAt(actorUuid ?? ""), name ?? "");
  if (!actor) return no("nobody");
  if (!(await move(school, -price, loc("takeNote", { place: house.name })))) return no("purse");
  const fighter = enrolled(actor.uuid, style ?? "", { trained, unfit, span });
  // Read again: the money or the making of an actor may have taken a while.
  const now = storedSchool(house);
  await writeSchool(house, { fighters: [...now.fighters.filter(({ uuid }) => uuid !== actor.uuid), fighter], paidTo: now.paidTo ?? nowTime(), log: logged(now, [{ what: "taken", who: actor.name, gp: -price }]) });
  await postTaken(house, school, { name: actor.name, trained, other, price });
  return DONE;
}

/**
 * End a fighter's training: by the terms' throw, or a Judge's word.
 * @param {Desk} desk
 * @param {Finishing} said
 * @returns {Promise<Answer>}
 */
async function finish({ house, school, judge }, { id, passed }) {
  const fighter = school.fighters.find((one) => one.id === id && one.state === "training");
  if (!fighter) return no("gone");
  if (!judge && (fighter.ready ?? 0) > nowTime()) return no("notDue");
  const fails = failsAt(school.terms, fighter.unfit);
  const named = judge ? passed : undefined;
  if (named === undefined && (fails === null || !movesCoin())) return no("askJudge");
  const roll = named === undefined ? await new Roll(school.terms.gradRoll).evaluate() : null;
  const through = named ?? (roll?.total ?? 0) > (fails ?? 0);
  await writeSchool(house, { fighters: withFighter(school, id, { state: through ? "ready" : "out", ready: null }) });
  const outcome = loc(through ? "passed" : "failed");
  const row = { name: loc("training"), target: (fails ?? 0) + 1, targetSuffix: "+", outcome, emphasis: through ? "success" : "failure" };
  await postThrown(house, { subtitle: fighterAt(fighter.uuid)?.name ?? "", flavor: outcome, labels: { total: loc("rolled"), target: loc("orMore") } }, roll, row, []);
  return DONE;
}

/**
 * Throw for how a rented fighter fares; no fate where the switch is off or the terms do not say.
 * @param {School} school
 * @param {boolean} death
 */
async function throwFate({ terms }, death) {
  const roll = movesCoin() && throwsFate(terms, death) ? await new Roll(terms.fateRoll).evaluate() : null;
  return { roll, fate: roll && fateOf(roll.total, terms, death) };
}

/**
 * Whether a fighter's body keeps them from a contest: the dead always, one in bed unless a Judge sends them.
 * @param {Fighter} fighter
 * @param {boolean} judge
 */
function keepsFrom({ uuid }, judge) {
  const body = bodyOf(uuid);
  return body === "dead" || (body === "bed" && !judge);
}

/**
 * Rent a fighter out for one contest elsewhere, and learn how it went.
 * @param {Desk} desk
 * @param {Renting} said
 * @returns {Promise<Answer>}
 */
async function rent(desk, said) {
  const { house, school, judge } = desk;
  const { id, death = false } = said;
  const fighter = school.fighters.find((one) => one.id === id && one.state === "ready");
  if (!fighter) return no("gone");
  if (awaits(fighter)) return no("booked");
  if (keepsFrom(fighter, judge)) return no("unable");
  // Pressed on a row that has fought since it was drawn: a second press, or another seat's.
  if (said.seen !== undefined && said.seen !== fighter.fights.length) return no("fought");
  const coin = agreed(desk, fighter, said);
  const named = judge ? /** @type {Fate | ""} */ (said.fate ?? "") : "";
  const { fate, roll } = named ? { fate: named, roll: null } : await throwFate(school, death);
  if (!coin || !fate) return no("askJudge");
  const left = purseLeft(house, school);
  const pastPurse = left !== null && coin.rent > left ? [loc("pastPurse", { gp: gpText(coin.rent - Math.max(0, left)) })] : [];
  const paid = await settle(house, school, fighter, { fate, ...coin });
  await countFight(fighter.uuid, fate === "won");
  const bands = death ? loc("deathBand", { slain: school.terms.slainDeath }) : loc("contestBands", { slain: school.terms.slain, lost: school.terms.lost });
  const row = { name: loc(death ? "toTheDeath" : "contest"), detail: bands, outcome: loc(`fateWord.${fate}`), emphasis: fate === "won" ? "success" : "failure" };
  await postThrown(house, { subtitle: fighterAt(fighter.uuid)?.name ?? "", flavor: loc(`fate.${fate}`), labels: { total: loc("rolled") } }, roll, row, [...coinLines(school, paid), ...pastPurse]);
  return DONE;
}

/**
 * Put a fighter on the card of a place's games. The rent and prize are paid once that contest is decided.
 * @param {SchoolHouse} house
 * @param {Sending} said
 * @param {string | null} user
 * @returns {Promise<Answer>}
 */
async function send(house, said, user) {
  const { id, at, listId = "", foe = "" } = said;
  const school = storedSchool(house);
  const fighter = school.fighters.find((one) => one.id === id && one.state === "ready");
  const actor = fighterAt(fighter?.uuid ?? "");
  const games = placeAt(at);
  if (!fighter || !actor || !games) return no("gone");
  if (awaits(fighter)) return no("booked");
  if (keepsFrom(fighter, !user)) return no("unable");
  // A way to end that is to the death is so whatever the sender said of it.
  const death = said.death === true || storedGames(games).lists.some((list) => list.id === listId && list.ends === "death");
  const coin = agreed({ school, judge: !user }, fighter, { ...said, death });
  if (!coin) return no("askJudge");
  // The school's turn is taken inside the games', as a decided contest takes them, and never the other way round.
  const booking = (/** @type {string} */ bout) => act(house, (now) => writeSchool(house, { fighters: withFighter(now, id, { booked: { place: games.uuid, bout, ...coin, death } }) }));
  const entered = await enterFighter(games, actor, { listId, foe: foe.trim(), ends: death ? "death" : "crowd", worth: fighter.worth ?? (isVeteran(fighter.uuid) ? null : school.terms.worth), booking });
  return entered.ok ? DONE : no(entered.reason === "entered" ? "booked" : "closed");
}

/**
 * Let a fighter go, for a sum where it is sold.
 * @param {Desk} desk
 * @param {Leaving} said
 * @returns {Promise<Answer>}
 */
async function letGo({ house, school, judge }, { id, gp = 0 }) {
  const fighter = school.fighters.find((one) => one.id === id);
  if (!fighter) return no("gone");
  if (sentOut(fighter)) return no("booked");
  const sum = judge ? gp : 0;
  const who = fighterAt(fighter.uuid)?.name ?? "";
  await writeSchool(house, { fighters: school.fighters.filter((one) => one.id !== id), log: logged(school, [{ what: "sold", who, gp: sum }]) });
  await move(school, sum, loc("sellNote", { name: who }));
  return DONE;
}

/**
 * Whether a staff row is a hireling already on the keeper's own payroll.
 * @param {School} school
 * @returns {(member: Staff) => boolean}
 */
export const onPayroll = ({ keeper }) => ({ uuid }) => {
  const actor = fighterAt(uuid);
  return Boolean(actor && keeper && isInService(/** @type {never} */ (actor)) && getManager(/** @type {never} */ (actor))?.uuid === keeper);
};

/**
 * Take somebody on the staff, or change who is held under the same id.
 * @param {Desk} desk
 * @param {Staff} said
 * @returns {Promise<Answer>}
 */
async function hire({ house, school, judge }, said) {
  const held = school.staff.some(({ id }) => id === said.id);
  if (!judge && held) return no("askJudge");
  const wage = judge ? said.wage : school.terms[/** @type {"wageTrainer"} */ (WAGES[/** @type {"trainer"} */ (said.role)])] ?? null;
  if (!judge && wage === null && !onPayroll(school)(said)) return no("askJudge");
  const member = { ...said, id: said.id || foundry.utils.randomID(), count: Math.max(1, Math.round(said.count || 1)), wage };
  await writeSchool(house, { staff: held ? school.staff.map((one) => (one.id === member.id ? member : one)) : [...school.staff, member], paidTo: school.paidTo ?? nowTime() });
  return DONE;
}

/**
 * Dismiss somebody of the staff.
 * @param {Desk} desk
 * @param {{id: string}} said
 * @returns {Promise<Answer>}
 */
async function dismiss({ house, school }, { id }) {
  await writeSchool(house, { staff: school.staff.filter((one) => one.id !== id) });
  return DONE;
}

/**
 * What a school owes now: the months since it was last paid up, and each part of their cost. The faction's own posts are paid with the staff.
 * @param {SchoolHouse} house
 * @param {School} school
 * @param {boolean} [judge] whether the posts of those the players were never told of are counted
 */
export function owing(house, school, judge = game.user.isGM) {
  const { open, secret, months } = wagesDue(storedPurse(house), judge);
  const { upkeep, wages: staff, healer } = monthCost({ ...school, fighters: living(school.fighters) }, onPayroll(school));
  const wages = staff + sumOf([...open, ...secret]);
  return { months, upkeep: upkeep * months, wages: wages * months, healer: healer * months, monthly: upkeep + wages + healer };
}

/**
 * Pay what the school owes up to now.
 * @param {Desk} desk
 * @param {Month} said the parts a Judge changed
 * @returns {Promise<Answer>}
 */
async function pay({ house, school, judge }, said) {
  const due = owing(house, school, judge);
  const { untold } = wagesDue(storedPurse(house), judge);
  const parts = { upkeep: due.upkeep, wages: due.wages, healer: due.healer, ...(judge ? said : {}) };
  const sum = parts.upkeep + parts.wages + parts.healer;
  // Before a month has begun only sums a Judge typed are taken, and the month still runs from the last payment.
  if (due.months === 0 && (!judge || Object.keys(said).length === 0 || sum <= 0)) return no("notDue");
  if (!(await move(school, -sum, loc("monthNote", { place: house.name })))) return no("purse");
  const rows = /** @type {const} */ (["upkeep", "wages", "healer"]).map((what) => ({ what, who: "", gp: -parts[what] }));
  // The Judge finds a row about the posts the player was never told of.
  const unpaid = untold > 0 ? [moneyRow({ what: "unpaid", who: makeLoc(MONEY_PREFIX)("untold", { gp: gpText(untold * due.months) }), hidden: true })] : [];
  await writeSchool(house, { ...(due.months > 0 ? { paidTo: nowTime() } : {}), log: [...logged(school, rows), ...unpaid] });
  await post(house, {
    flavor: loc("monthPaid", { months: due.months }),
    labels: { name: loc("col.what"), total: loc("col.gp") },
    sections: [{ rows: rows.filter(({ gp }) => gp !== 0).map(({ what, gp }) => ({ name: whatText(what), total: gpText(-gp) })) }],
    lines: [loc("monthTotal", { gp: gpText(sum) }), ...handLine(school)],
  });
  return DONE;
}

/** The acts that work at the school's desk, by the word a press asks with. */
const ACTS = /** @type {Readonly<Record<string, (desk: Desk, said: never, user: string | null) => Promise<Answer>>>} */ (Object.freeze({ take, finish, rent, letGo, hire, dismiss, pay }));

/**
 * Do what a press asked, on a Judge's seat.
 * @param {Ask} ask
 * @returns {Promise<Answer>}
 */
async function doHere({ houseUuid, what, said, requestUserId = null }) {
  const house = schoolAt(houseUuid);
  const master = house && fighterAt(storedSchool(house).keeper);
  if (!house || (requestUserId && (!master || !senderOwns(requestUserId, master)))) return no("gone");
  if (what === "send") return send(house, /** @type {Sending} */ (said), requestUserId);
  const work = Object.hasOwn(ACTS, what) ? ACTS[what] : null;
  if (!work) return no("gone");
  const answer = await act(house, (school) => work({ house, school, judge: !requestUserId }, /** @type {never} */ (said), requestUserId));
  // Another school's turn is taken only once this one's is given back.
  if (what === "rent" && answer.ok) await countElsewhere(house, storedSchool(house).fighters.find(({ id }) => id === /** @type {Renting} */ (said).id)?.uuid ?? "");
  return answer;
}

/**
 * Ask the Judge's seat for one of the school's acts, and say why where it was refused.
 * @param {SchoolHouse} house
 * @param {string} what
 * @param {object} said
 */
export async function ask(house, what, said) {
  const { ok, reason = "gone" } = /** @type {Answer} */ (await relayToGM("schoolDo", { houseUuid: house.uuid, what, said }, /** @type {never} */ (doHere)));
  if (!ok && reason !== "relay") notifyGuidance("warn", loc(`refused.${reason}`));
  return ok;
}

registerHandler("schoolDo", (asked) => doHere(/** @type {Ask} */ (asked)));
