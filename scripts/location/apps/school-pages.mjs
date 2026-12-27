// @ts-check
/* global game, console */
/**
 * The pages a gladiator school adds to its faction's window: the yard, where a
 * fighter's portrait stands is how it stands; the staff as sockets, how many
 * against how many it needs; a month's costs and the town's games beside the
 * faction's ledger; and the terms, a Judge's. The keeper's player presses what a
 * Judge does, though the faction itself is not theirs to edit.
 */
import { LANG_PREFIX, LOCATION_TYPE, MODULE_ID } from "../constants.mjs";
import { fighterAt, recordOf, writeRecord } from "../games/record.mjs";
import { kindOfLevel } from "../games/sponsor-logic.mjs";
import { ask, contestTerms, onPayroll, owing, seatOf, townOf, townPurse } from "../school/acts.mjs";
import { ROLES, TERM_DICE, TERM_GROUPS } from "../school/fields.mjs";
import { COUNTED, WAGES, failsAt, hasEarnedOut, have, kept, monthCost, needed, shortOf, throwsFate } from "../school/logic.mjs";
import { settleIn } from "../school/settle-in.mjs";
import { act, awaits, bodyOf, isSchool, living, markSlain, movesCoin, nowTime, storedSchool, withFighter, writeSchool } from "../school/store.mjs";
import { hurtOf } from "../../factions/apps/members-tab.mjs";
import { FACTION_LEDGER, whatText } from "../../factions/money.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { actorSocket, isBeing } from "../../lib/actor-socket.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { ledgerLink } from "../../lib/ledger.mjs";
import { spendableGp } from "../../lib/money.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { boardView, bindBoard, pickedOn, pictureOf } from "../../lib/portrait-board.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import { postView } from "../../lib/staff-posts.mjs";
import { asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { countKey, makeLoc } from "../../lib/util.mjs";
import { daysPerWeek, daysUntil } from "../../lib/world-time.mjs";
import { askFighter, askMonth, askPassed, askRent, askSale, askSend, askStaff, askTake, inYear, orDash } from "./school-boards.mjs";

/** @typedef {import("../school/fields.mjs").School} School */
/** @typedef {import("../school/fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("../school/fields.mjs").Fighter} Fighter */
/** @typedef {import("../school/fields.mjs").Staff} Staff */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {{actor: SchoolHouse, element: HTMLElement, isEditable: boolean, render: () => unknown}} Sheet */
/** @typedef {ReturnType<typeof import("../../factions/apps/money-tab.mjs").moneyView>} MoneyView */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
const MONEY_PREFIX = "ACKS-FACTIONS.money";
const moneyLoc = makeLoc(MONEY_PREFIX);
/** The yard's sockets: one takes a trainee in, one sends a fighter to games. */
const SOCKETS = Object.freeze({ take: "schoolTake", send: "schoolSend" });
const ZONES = Object.freeze({ training: "fa-solid fa-person-running", ready: "fa-solid fa-house", games: "fa-solid fa-hand-fist", resting: "fa-solid fa-bed", gone: "fa-solid fa-skull" });
/** The heads of the terms, by the column they stand in. */
const COLUMNS = Object.freeze([["taking", "month", "town"], ["staff", "training"], ["renting", "fate"]]);

const roleKey = (/** @type {string} */ role) => `school-${role}`;

/**
 * Whether this seat runs a school: a Judge, or whoever holds its keeper.
 * @param {SchoolHouse} house
 */
export const runsSchool = (house) => isSchool(house) && (game.user.isGM || fighterAt(house.system.leaderUuid)?.isOwner === true);

/* ------------------------- the yard ------------------------- */

/**
 * How a fighter's training stands, in words.
 * @param {Fighter} fighter
 */
function trainingLeft({ ready }) {
  if (ready === null) return "";
  const days = daysUntil(ready);
  if (days <= 0) return loc("state.over");
  const n = Math.ceil(days / daysPerWeek());
  return loc(countKey("state.weeksLeft", n), { n });
}

/**
 * What a Judge should know of a fighter: too many contests in a year, or a contract fought out.
 * @param {School} school
 * @param {Fighter} fighter
 * @param {{won: number, lost: number}} record
 */
function warnings({ terms }, fighter, record) {
  if (fighter.state !== "ready") return [];
  const year = inYear(fighter).length;
  return [
    ...(terms.fightsYear !== null && year > terms.fightsYear ? [{ text: loc("warn.often", { n: year, most: terms.fightsYear }), tip: loc("warn.oftenTip") }] : []),
    ...(hasEarnedOut(record, terms) ? [{ text: loc("warn.free"), tip: loc("warn.freeTip") }] : []),
  ];
}

/**
 * Where a fighter stands in the yard, and why.
 * @param {Fighter} fighter
 * @param {Actor.Stored | null} actor
 * @param {{won: number, lost: number}} record
 * @returns {{zone: keyof typeof ZONES, reason: string}}
 */
function placeOf(fighter, actor, record) {
  const { state } = fighter;
  if (state === "out" || state === "dead") return { zone: "gone", reason: loc(`state.${state}`) };
  if (bodyOf(fighter.uuid) === "dead") return { zone: "gone", reason: loc("state.dead") };
  if (state === "training") return { zone: "training", reason: trainingLeft(fighter) };
  const sent = awaits(fighter);
  if (sent) return { zone: "games", reason: fighterAt(sent.place)?.name ?? "" };
  // Whoever runs the school sees its wounded.
  const hurt = hurtOf(actor, true);
  if (hurt) return { zone: "resting", reason: hurt };
  return { zone: "ready", reason: record.won + record.lost > 0 ? loc("wins", record) : "" };
}

/**
 * The least level of a champion, as the games of this school's town have it, or null where none say.
 * @param {SchoolHouse} house
 */
function championLevel(house) {
  const town = townOf(seatOf(house))?.uuid;
  for (const place of game.actors.filter(({ type }) => String(type) === LOCATION_TYPE)) {
    const at = /** @type {GamesPlace} */ (/** @type {unknown} */ (place));
    const { championAt } = at.system.games.sponsoring;
    if (championAt !== null && (!town || townOf(at)?.uuid === town)) return championAt;
  }
  return null;
}

/**
 * The fighter picked, as the page beside the board draws it.
 * @param {SchoolHouse} house
 * @param {School} school
 * @param {Fighter} fighter
 */
function pickedView(house, school, fighter) {
  const actor = fighterAt(fighter.uuid);
  const record = recordOf(actor);
  const { zone, reason } = placeOf(fighter, actor, record);
  const { rent, prize } = contestTerms(school, fighter, false);
  const championAt = championLevel(house);
  const kind = kindOfLevel(classLevel(/** @type {never} */ (actor)) || 0, championAt);
  const worth = fighter.worth ?? (kind === "ordinary" ? school.terms.worth : null);
  const { hp } = /** @type {{hp?: {value: number, max: number}}} */ (actor?.system ?? {});
  const year = inYear(fighter).length;
  const where = [loc(`zone.${zone}`), reason].filter(Boolean).join(": ");
  const free = isFree(fighter);
  const training = fighter.state === "training";
  const body = bodyOf(fighter.uuid);
  const bed = free && body === "bed";
  // A press that waits is drawn grey with why; a Judge's right click on it goes ahead for one in bed, and else opens the board that sets how the fighter stands.
  const lock = (/** @type {boolean} */ open) => (open ? null : { why: game.user.isGM ? loc(bed ? "lockedBed" : "lockedJudge", { why: where }) : where, held: !game.user.isGM });
  return {
    id: fighter.id, uuid: fighter.uuid, img: pictureOf(actor?.img), name: actor?.name ?? (fighter.name || loc("gone")), held: Boolean(actor),
    nickname: record.nickname, style: fighter.style, where,
    scale: scaleOf({ label: loc("standing"), steps: ["ordinary", "veteran", ...(championAt === null ? [] : ["champion"])].map((value) => ({ value, label: loc(`kind.${value}`) })), on: kind }),
    warnings: warnings(school, fighter, record),
    figures: [
      ...(hp ? [["hp", loc("of", { n: hp.value, of: hp.max })]] : []),
      ["record", loc("record", record)],
      ["year", school.terms.fightsYear === null ? String(year) : loc("of", { n: year, of: school.terms.fightsYear })],
      ["worth", orDash(worth)], ["rent", orDash(rent)], ["prize", orDash(prize)],
    ].map(([key = "", value = ""]) => ({ label: loc(`figure.${key}`), value })),
    locked: lock(free && !body), training, trainingLocked: lock(game.user.isGM || (fighter.ready ?? 0) <= nowTime()),
  };
}

/**
 * The yard: every fighter where they stand, and the one picked.
 * @param {Sheet} sheet
 */
function yardView(sheet) {
  const { actor: house } = sheet;
  const school = storedSchool(house);
  const keyOf = ({ uuid = "", id = "" }) => uuid || id;
  const tiles = school.fighters.map((fighter) => {
    const actor = fighterAt(fighter.uuid);
    const record = recordOf(actor);
    return {
      key: keyOf(fighter), uuid: fighter.uuid, name: actor?.name ?? (fighter.name || loc("gone")), img: actor?.img ?? "", missing: fighter.uuid !== "" && !actor,
      what: fighter.style, ...placeOf(fighter, actor, record), careful: warnings(school, fighter, record).map(({ text }) => text).join(", "),
    };
  });
  const picked = pickedOn(sheet, tiles.map(({ key }) => key));
  const one = school.fighters.find((fighter) => keyOf(fighter) === picked);
  const socket = (/** @type {string} */ key, /** @type {string} */ words) => socketView({ key, legend: loc(`${words}.legend`), hint: loc(`${words}.drop`), listed: true, makeLabel: key === SOCKETS.take ? loc("takeTrainee") : "" });
  /** @type {Record<string, object>} */
  const adds = { training: socket(SOCKETS.take, "take"), ...(tiles.some(({ zone }) => zone === "ready") ? { games: socket(SOCKETS.send, "sendOne") } : {}) };
  const zones = Object.entries(ZONES).filter(([id]) => id !== "gone" || tiles.some(({ zone }) => zone === id)).map(([id, icon]) => ({ id, icon, title: loc(`zone.${id}`), add: adds[id] ?? null }));
  return { board: boardView({ zones, tiles, picked }), who: one ? pickedView(house, school, one) : null, judge: game.user.isGM };
}

/* ------------------------- staff, money, terms ------------------------- */

/**
 * What one of the staff is called where nobody is named.
 * @param {Staff} member
 */
const roleName = ({ role, note }) => (role === "other" && note ? note : loc(`role.${role}`));

/**
 * The staff, a socket for each role with how many it has and needs.
 * @param {School} school
 */
function staffPosts(school) {
  const fighters = living(school.fighters);
  const heads = kept(fighters).length;
  const short = new Set(shortOf({ ...school, fighters }).map(({ role }) => role));
  const headText = (/** @type {number} */ held, /** @type {number | null} */ need) => (need === null ? loc("haveAny", { have: held }) : loc("have", { have: held, need }));
  return ROLES.filter((role) => role !== "other" || have(school.staff, role) > 0).map((role) => {
    const per = Object.hasOwn(COUNTED, role) ? school.terms[/** @type {"perTrainer"} */ (COUNTED[/** @type {"trainer"} */ (role)])] : null;
    const wage = Object.hasOwn(WAGES, role) ? school.terms[WAGES[/** @type {"trainer"} */ (role)]] : null;
    const holders = school.staff.filter((one) => one.role === role).map((one) => ({
      uuid: one.uuid, name: fighterAt(one.uuid)?.name ?? (one.name || roleName(one)), quantity: one.count,
      caption: onPayroll(school)(one) ? loc("payroll") : loc("eachMonth", { gp: orDash(one.wage) }),
      ...(game.user.isGM ? { extra: { partial: `modules/${MODULE_ID}/templates/location/school-staff-edit.hbs`, id: one.id } } : {}),
    }));
    const visiting = role === "healer" && holders.length === 0 && school.terms.healEach !== null ? loc("visiting", { gp: gpText(school.terms.healEach) }) : "";
    return {
      role, short: short.has(role), foot: visiting || (wage === null || holders.length > 0 ? "" : loc("wageIs", { gp: gpText(wage) })),
      bucket: postView({ id: roleKey(role), name: loc(`role.${role}`), need: needed(heads, per) }, holders, { editable: true, hint: loc("staffDrop"), icon: "fa-user-tie", headText }),
    };
  });
}

/**
 * The Money page of a school over the one of its faction: its own costs before the faction's posts, the town's games, and the purse the coin goes through.
 * @param {SchoolHouse} house
 * @param {MoneyView} money
 */
function schoolMoney(house, money) {
  const school = storedSchool(house);
  const fighters = living(school.fighters);
  const heads = kept(fighters).length;
  const elsewhere = onPayroll(school);
  const { upkeep, healer } = monthCost({ ...school, fighters }, elsewhere);
  const { months, monthly, ...due } = owing(house, school);
  const owed = due.upkeep + due.wages + due.healer;
  const master = fighterAt(school.keeper);
  const purseGp = master ? spendableGp(/** @type {never} */ (master)) : 0;
  const purse = townPurse(house, school);
  const lacks = Boolean(movesCoin() && master && owed > purseGp);
  const waits = owed > 0 ? "refused.purse" : "nothingOwed";
  const each = (/** @type {number} */ n, /** @type {number | null} */ gp) => loc("eachOf", { n, gp: orDash(gp) });
  return {
    ...money,
    lines: [
      ...(upkeep > 0 ? [{ name: whatText("upkeep"), of: each(heads, school.terms.upkeep), gp: gpText(upkeep) }] : []),
      ...school.staff.filter((one) => !elsewhere(one)).map((one) => ({ name: roleName(one), of: each(one.count, one.wage), gp: gpText(one.count * (one.wage ?? 0)) })),
      ...(healer > 0 ? [{ name: whatText("healer"), of: each(heads, school.terms.healEach), gp: gpText(healer) }] : []),
      ...money.lines,
    ],
    monthly: gpText(monthly),
    owed: months > 0 && owed > 0 ? moneyLoc(countKey("owed", months), { n: months }) : "",
    short: lacks && master ? moneyLoc("short", { gp: gpText(owed - purseGp) }) : "",
    pay: owed > 0 ? loc(countKey("payMonths", months), { n: months, gp: gpText(owed) }) : loc("payNone"),
    payIsDue: true, payAction: "payMonth", payTip: `${SCHOOL_PREFIX}.payTip`,
    payLocked: lacks || owed <= 0 ? { why: loc(game.user.isGM ? `${waits}Judge` : waits), held: !game.user.isGM } : null,
    notes: school.terms.upkeep === null && heads > 0 ? loc("noUpkeep") : "",
    town: purse ? [["town", purse.town], ["share", purse.share], ["taken", purse.taken], ["left", purse.left]].map(([key = "", gp = 0]) => ({ label: loc(`purse.${key}`), gp: gpText(Number(gp)) })) : null,
    keeper: master ? loc(movesCoin() ? "keptBy" : "keptByPlain", { name: master.name, gp: gpText(purseGp) }) : loc("noKeeper"),
    ledger: ledgerLink(FACTION_LEDGER, house.uuid),
    school: true,
    // Its coin is the keeper's; a treasury shows only where somebody typed one.
    hidesTreasury: money.treasuryGp === null,
  };
}

/**
 * The terms, a list of heads for each column of the page.
 * @param {School["terms"]} terms
 */
const termColumns = (terms) => COLUMNS.map((groups) => groups.map((group) => {
  const dice = /** @type {Record<string, string | undefined>} */ (TERM_DICE)[group];
  const field = (/** @type {string} */ key, /** @type {boolean} */ text) => {
    const hint = `${SCHOOL_PREFIX}.termHint.${key}`;
    return { key, text, label: loc(`term.${key}`), hint: game.i18n.has(hint) ? game.i18n.localize(hint) : "", value: terms[/** @type {"rent"} */ (key)] };
  };
  return { legend: loc(`termHead.${group}`), fields: [...(dice ? [field(dice, true)] : []), ...TERM_GROUPS[/** @type {"fate"} */ (group)].map((key) => field(key, false))] };
}));

/**
 * What a faction's window draws of the school it is, for a seat that runs it; null for any other.
 * @param {Sheet} sheet
 * @param {() => MoneyView} money
 */
export function schoolPages(sheet, money) {
  const { actor: house } = sheet;
  if (!runsSchool(house)) return null;
  const school = storedSchool(house);
  return { yard: yardView(sheet), staff: staffPosts(school), money: schoolMoney(house, money()), terms: game.user.isGM ? termColumns(school.terms) : null };
}

/**
 * Everybody a school's own rows name, whom its yard and staff show already.
 * @param {SchoolHouse} house
 */
export const schoolUuids = (house) => {
  const { fighters, staff } = storedSchool(house);
  return new Set([...fighters, ...staff].map(({ uuid }) => uuid).filter(Boolean));
};

/* ------------------------- the presses ------------------------- */

/**
 * The fighter whose panel a control stands in.
 * @param {SchoolHouse} house
 * @param {HTMLElement} target
 */
const fighterOf = (house, target) => {
  const id = /** @type {HTMLElement | null} */ (target.closest("[data-fighter]"))?.dataset["fighter"];
  return storedSchool(house).fighters.find((one) => one.id === id) ?? null;
};

/** @param {Fighter} fighter whether nothing the school wrote of them keeps them from a contest */
const isFree = (fighter) => fighter.state === "ready" && !awaits(fighter);

/**
 * Take somebody in: whoever was dropped, or one the board makes.
 * @param {SchoolHouse} house
 * @param {Actor.Stored | null} actor
 */
export async function pressTake(house, actor) {
  const said = await askTake(storedSchool(house), actor);
  if (said) await ask(house, "take", said);
}

/**
 * Send a fighter to a place's games.
 * @param {SchoolHouse} house
 * @param {string} [chosen]
 */
async function pressSend(house, chosen) {
  const said = await askSend(storedSchool(house), chosen);
  if (said) await ask(house, "send", said);
}

/**
 * The Judge's board of all that is written of a fighter.
 * @param {SchoolHouse} house
 * @param {Fighter} fighter
 */
async function setFighter(house, fighter) {
  const said = game.user.isGM ? await askFighter(house, fighter) : null;
  if (!said) return;
  const actor = fighterAt(fighter.uuid);
  if (actor) await writeRecord(actor, said.record);
  if (actor && fighter.state === "dead" && said.row.state !== "dead") await markSlain(actor, false);
  await act(house, (school) => writeSchool(house, { fighters: withFighter(school, fighter.id, said.row) }));
  await writeMember(house, fighter.uuid, said.member);
}

/**
 * Write what a Judge's board said of a person's own row on the roster.
 * @param {SchoolHouse} house
 * @param {string} uuid
 * @param {import("./school-boards.mjs").MemberSaid | null} said null for somebody with no row
 */
const writeMember = (house, uuid, said) => said && inTurn(house, async () => {
  const { members } = /** @type {{system: {members: {uuid: string}[]}}} */ (house.toObject()).system;
  await house.update(/** @type {never} */ ({ "system.members": members.map((row) => (row.uuid === uuid ? { ...row, ...said } : row)) }));
});

/** @type {(press: (house: SchoolHouse, fighter: Fighter, event: Event) => Promise<unknown>) => (this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */
const onFighter = (press) => async function pressed(event, target) {
  const fighter = runsSchool(this.actor) ? fighterOf(this.actor, target) : null;
  if (!fighter) return;
  const locked = target.classList.contains("is-locked");
  if (locked && !(game.user.isGM && asksBoard(event))) return;
  await (locked && !(isFree(fighter) && bodyOf(fighter.uuid) === "bed") ? setFighter : press)(this.actor, fighter, event);
};

/** @type {(press: (house: SchoolHouse, target: HTMLElement, event: Event) => Promise<unknown>) => (this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */
const run = (press) => async function pressed(event, target) {
  if (runsSchool(this.actor)) await press(this.actor, target, event);
};

/**
 * Dismiss one of the staff.
 * @param {SchoolHouse} house
 * @param {Staff | undefined} member
 */
async function dismiss(house, member) {
  if (!member) return;
  const name = fighterAt(member.uuid)?.name ?? (member.name || roleName(member));
  if (await confirmDelete({ text: loc("dismissAsk", { name }) })) await ask(house, "dismiss", { id: member.id });
}

/** The pages' presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const SCHOOL_ACTIONS = {
  sendToGames: rollAction(onFighter((house, { id }) => pressSend(house, id))),
  finishTraining: rollAction(onFighter(async (house, fighter, event) => {
    const { terms } = storedSchool(house);
    const throws = movesCoin() && failsAt(terms, fighter.unfit) !== null;
    const said = game.user.isGM && (asksBoard(event) || !throws) ? await askPassed(fighter, throws) : {};
    if (said) await ask(house, "finish", { id: fighter.id, ...said });
  })),
  rentOut: rollAction(onFighter(async (house, fighter, event) => {
    const school = storedSchool(house);
    const throws = movesCoin() && throwsFate(school.terms, false);
    const asks = asksBoard(event) || (game.user.isGM && (!throws || contestTerms(school, fighter, false).rent === null));
    const said = asks ? await askRent(house, school, fighter) : {};
    if (said) await ask(house, "rent", { id: fighter.id, seen: fighter.fights.length, ...said });
  })),
  editFighter: onFighter(setFighter),
  letGo: onFighter(async (house, fighter) => {
    const name = fighterAt(fighter.uuid)?.name ?? loc("gone");
    const gp = game.user.isGM && fighter.state !== "dead" ? await askSale(name) : Number(await confirmDelete({ text: loc("letGoAsk", { name }) })) - 1;
    if (gp !== null && gp >= 0) await ask(house, "letGo", { id: fighter.id, gp });
  }),
  addStaff: run(async (house) => {
    const school = storedSchool(house);
    const said = await askStaff(house, school, { id: "", role: "trainer", uuid: "", name: "", count: 1, wage: school.terms.wageTrainer, note: "" });
    if (said) await ask(house, "hire", said.staff);
  }),
  editStaff: run(async (house, target) => {
    const school = storedSchool(house);
    const member = school.staff.find(({ id }) => id === target.dataset["staff"]);
    const said = member && game.user.isGM ? await askStaff(house, school, member) : null;
    if (said && (await ask(house, "hire", said.staff))) await writeMember(house, member?.uuid ?? "", said.member);
  }),
  payMonth: rollAction(run(async (house, target, event) => {
    if (target.classList.contains("is-locked") && !(game.user.isGM && asksBoard(event))) return;
    const said = game.user.isGM && (asksBoard(event) || !movesCoin()) ? await askMonth(house, storedSchool(house)) : {};
    if (said) await ask(house, "pay", said);
  })),
};

/**
 * Settle a school in, wire the yard's and the staff's sockets, and give the keeper's player the buttons core disables on a faction that is not theirs to edit.
 * @param {Sheet} sheet
 */
export function bindSchool(sheet) {
  const { actor: house, element } = sheet;
  if (!runsSchool(house)) return;
  settleIn(house).catch(console.error);
  const yard = /** @type {HTMLElement | null} */ (element.querySelector('.tab[data-tab="yard"]'));
  if (yard) bindBoard(sheet, yard);
  for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (element.querySelectorAll("[data-school] button:not(.is-locked)"))) button.disabled = false;
  const free = () => storedSchool(house).fighters.filter((one) => isFree(one) && ["", ...(game.user.isGM ? ["bed"] : [])].includes(bodyOf(one.uuid)));
  const wageOf = (/** @type {string} */ role) => (Object.hasOwn(WAGES, role) ? storedSchool(house).terms[WAGES[/** @type {"trainer"} */ (role)]] : null);
  bindSockets(element, {
    [SOCKETS.take]: { ...actorSocket({ write: (uuid) => pressTake(house, fighterAt(uuid)), fits: (actor) => actor.isOwner }), make: async () => {
      await pressTake(house, null);
      return null;
    } },
    [SOCKETS.send]: {
      takes: ({ uuid }) => free().some((one) => one.uuid === uuid), refusal: loc("notFree"),
      choices: () => free().map(({ uuid }) => ({ uuid, name: fighterAt(uuid)?.name ?? "", img: fighterAt(uuid)?.img ?? "" })),
      write: (uuid) => pressSend(house, free().find((one) => one.uuid === uuid)?.id),
    },
    ...Object.fromEntries(ROLES.map((role) => [roleKey(role), {
      ...actorSocket({
        takes: isBeing, fits: (actor) => actor.isOwner,
        write: (uuid) => ask(house, "hire", { id: "", role, uuid, name: "", count: 1, wage: wageOf(role), note: "" }),
      }),
      remove: (/** @type {number} */ at) => dismiss(house, storedSchool(house).staff.filter((one) => one.role === role)[at]),
    }])),
  });
}

/**
 * Whether a changed document is somebody the yard shows.
 * @param {SchoolHouse} house
 * @param {{uuid: string}} actor
 */
export const showsActor = (house, actor) => runsSchool(house) && (actor.uuid === house.system.leaderUuid || schoolUuids(house).has(actor.uuid));
