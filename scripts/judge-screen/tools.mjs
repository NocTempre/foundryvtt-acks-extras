// @ts-check
/* global canvas, game, ui, getDocumentClass */
/**
 * The module's own tool behind each table of the screen. A tool is worked the
 * way a hand works it: the sheet it lives on opens at its tab and its own button
 * is pressed, or the chosen tokens make the roll their sheets make. One that
 * finds nothing to work on answers false, and the screen throws the printed
 * table itself (`rolls.mjs`).
 */
import { pickOne } from "../lib/ask.mjs";
import { matchCondition } from "../lib/conditions.mjs";
import { openCoreWindow } from "../lib/core-windows.mjs";
import { ride } from "../lib/mount.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { asksBoard } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { MODULE_ID, STATUS_RUNNING } from "../lib/constants.mjs";
import { openAtTab } from "../lib/open-at-tab.mjs";
import { rollById } from "../character-sheet/rolls.mjs";
import { SAVE_KEYS } from "../character-sheet/constants.mjs";
import { rollManeuver } from "../equipment/special-rolls.mjs";
import { getFormations } from "../formation/formation-model.mjs";
import { openDoorApp } from "../formation/door-app.mjs";
import { openRewards } from "../formation/rewards-app.mjs";
import { openTrapbreakApp } from "../formation/trapbreak-app.mjs";
import { openLoyaltyRoll, openObedienceRoll } from "../henchmen/engine/events.mjs";
import { locationOfScene } from "../location/scene-link.mjs";
import { acksExtras } from "../namespace.mjs";
import { plain } from "./figures.mjs";
import { ACTION_CONDITIONS, isHeading, TITLE_ROW } from "./blocks.mjs";
import { LANG } from "./state.mjs";

/** @typedef {import("./blocks.mjs").Spot} Spot */
/** @typedef {import("./press.mjs").Lines} Lines */
/** @typedef {{spot: Spot, lines: Lines, event: unknown}} Press */
/** @typedef {{id: string, name: string, actorId: string, members: {actorId: string}[]}} Party */
/** @typedef {(press: Press) => Promise<boolean> | boolean} Tool answers whether it did what the table is for */
/** @typedef {import("../lib/open-at-tab.mjs").TabbedWindow & {options: {actions: Record<string, unknown>}}} Sheet */

const loc = makeLoc(LANG);

const PLACE = `${MODULE_ID}.location`;
const DOMAIN = `${MODULE_ID}.domain`;
const VEHICLE = `${MODULE_ID}.vehicle`;
const MERCHANDISE = `${MODULE_ID}.merchandise`;

/** @returns {Token.Implementation[]} the tokens the Judge has chosen, none before a scene is drawn */
const chosenTokens = () => (canvas.ready ? canvas.tokens.controlled : []);

/** @returns {Actor.Stored[]} the actors of the tokens the Judge has chosen */
const chosenActors = () => /** @type {Actor.Stored[]} */ (chosenTokens().map((token) => token.actor).filter((actor) => actor !== null));

/**
 * @param {Actor.Stored | null | undefined} actor
 * @returns {Sheet | null}
 */
const sheetOf = (actor) => /** @type {Sheet | null} */ (/** @type {unknown} */ (actor?.sheet ?? null));

/**
 * @param {string} key
 * @param {Record<string, string>} [data]
 * @returns {false} said once, and the caller falls back
 */
function say(key, data) {
  notifyGuidance("info", loc(`need.${key}`, data));
  return false;
}

/**
 * Press a sheet's own control as a hand would: a click, or the right click that opens its board.
 * @param {Element} control
 * @param {unknown} event
 */
function pressControl(control, event) {
  const board = asksBoard(event);
  control.dispatchEvent(new MouseEvent(board ? "auxclick" : "click", { bubbles: true, cancelable: true, button: board ? 2 : 0 }));
}

/** @type {(place: Actor.Stored) => boolean} */
const hasMarket = ({ system }) => /** @type {{hasMarket?: boolean}} */ (/** @type {unknown} */ (system)).hasMarket === true;

/**
 * Open a sheet at a tab and press one of its controls.
 * @param {Actor.Stored} actor
 * @param {{tab?: string, press?: string[], event: unknown}} how `press` names the actions to look for, the first one drawn is pressed
 * @returns {Promise<boolean>} whether the sheet had what was asked
 */
async function openAt(actor, { tab = "", press = [], event }) {
  const sheet = sheetOf(actor);
  if (!sheet) return false;
  const opened = await openAtTab(sheet, tab);
  if (opened === "closed") return true;
  const isPlace = String(actor.type) === PLACE;
  if (opened === "missing" && isPlace) return hasMarket(actor) ? false : say("market", { name: actor.name });
  if (press.length === 0) return true;
  const control = press.map((action) => sheet.element.querySelector(`[data-action="${action}"]:not(:disabled)`)).find((found) => found !== null);
  if (!control) return false;
  pressControl(control, event);
  return true;
}

/**
 * The actor of a type the press is about: a chosen token's, the one `near`
 * names, the only one there is, or the one the Judge picks.
 * @param {string} type
 * @param {string} need the word for what is missing where there is none
 * @param {() => unknown} [near]
 * @returns {Promise<Actor.Stored | null>}
 */
async function oneOf(type, need, near = () => null) {
  const here = chosenActors().find((actor) => String(actor.type) === type) ?? /** @type {Actor.Stored | null} */ (near());
  if (here) return here;
  const all = game.actors.filter((actor) => String(actor.type) === type);
  if (all.length === 0) say(need);
  return oneAmong(need, all);
}

/**
 * The travel party the press is about: the one the chosen tokens lead or belong to, the only one there is, or the one the Judge picks.
 * @returns {Promise<Party | null>}
 */
async function party() {
  const all = /** @type {Party[]} */ (Object.values(getFormations()));
  const chosen = new Set(chosenActors().map(({ id }) => id));
  const here = all.filter(({ actorId, members }) => chosen.has(actorId) || members.some((member) => chosen.has(member.actorId)));
  // Tokens of two parties name neither, so those two are asked about.
  const among = here.length > 0 ? here : all;
  if (among.length === 0) say("party");
  return oneAmong("party", among);
}

/**
 * The only one of a list, or the one the Judge picks.
 * @template {{id: string | null, name: string}} T
 * @param {string} need the word for what is picked
 * @param {T[]} among
 * @returns {Promise<T | null>}
 */
async function oneAmong(need, among) {
  if (among.length < 2) return among[0] ?? null;
  const id = await pickOne({ title: loc(`pick.${need}`), options: among.map(({ id: value, name: label }) => ({ value: value ?? "", label })) });
  return among.find((one) => one.id === id) ?? null;
}

/** @returns {Promise<Actor.Stored | null>} the chosen character who pays; the Judge picks among several, and is told where there is none */
export async function chosenPayer() {
  const payers = chosenActors().filter((actor) => String(actor.type) === ACTOR_TYPE.character);
  if (payers.length === 0) notifyGuidance("info", loc("choosePayer"));
  return oneAmong("payer", payers);
}

/**
 * @param {string} tab
 * @param {string[]} [press]
 * @returns {Tool}
 */
const onParty = (tab, press = []) => async ({ event }) => {
  const actor = game.actors.get((await party())?.actorId ?? "");
  return actor ? openAt(actor, { tab, press, event }) : false;
};

/**
 * One of the party's checks, by the name its sheet gives it.
 * @param {(spot: Spot) => string} which
 * @returns {Tool}
 */
const partyCheck = (which) => async ({ spot, event }) => {
  const actor = game.actors.get((await party())?.actorId ?? "");
  const sheet = sheetOf(actor);
  if (!actor || !sheet) return false;
  if (await openAtTab(sheet) === "closed") return true;
  const cell = document.createElement("button");
  cell.dataset["action"] = "partyCheck";
  cell.dataset["check"] = which(spot);
  const entry = sheet.options.actions["partyCheck"];
  const handler = /** @type {((event: unknown, target: HTMLElement) => unknown) | undefined} */ (typeof entry === "function" ? entry : /** @type {{handler?: unknown} | undefined} */ (entry)?.handler);
  if (!handler) return false;
  await handler.call(sheet, event, cell);
  return true;
};

/**
 * @param {string} tab
 * @param {string[]} [press]
 * @returns {Tool}
 */
const onPlace = (tab, press = []) => async ({ event }) => {
  const place = await oneOf(PLACE, "place", () => locationOfScene(canvas.scene ?? null));
  return place ? openAt(place, { tab, press, event }) : false;
};

/**
 * @param {string} tab
 * @returns {Tool}
 */
const onDomain = (tab) => async ({ event }) => {
  const domain = await oneOf(DOMAIN, "domain");
  return domain ? openAt(domain, { tab, event }) : false;
};

/**
 * @param {string} tab
 * @param {string[]} [press]
 * @returns {Tool}
 */
const onVehicle = (tab, press = []) => async ({ event }) => {
  const vehicle = await oneOf(VEHICLE, "vehicle");
  return vehicle ? openAt(vehicle, { tab, press, event }) : false;
};

/**
 * Something every chosen token's actor does, one after the other.
 * @param {(actor: Actor.Stored, press: Press) => unknown} act answers false where it could not
 * @returns {Tool}
 */
const byChosen = (act) => async (press) => {
  const actors = chosenActors();
  if (actors.length === 0) return say("token");
  let done = false;
  for (const actor of actors) done = (await act(actor, press)) !== false || done;
  return done;
};

/**
 * Put a condition on an actor, or take it off.
 * @param {Actor.Stored} actor
 * @param {string | null | undefined} condition
 * @returns {Promise<boolean>}
 */
async function takeOn(actor, condition) {
  if (!condition) return false;
  await actor.toggleStatusEffect(condition);
  return true;
}

/**
 * @param {string | null | undefined} condition
 * @returns {Tool}
 */
const takeCondition = (condition) => byChosen((actor) => takeOn(actor, condition));

/**
 * @param {string} name
 * @returns {string}
 */
const folded = (name) => name.normalize("NFKD").toLowerCase().replaceAll(/[^a-z0-9]+/gu, " ").trim();

/** @typedef {{collection: Iterable<{name: string, type: string, sheet: {render: (options: object) => unknown} | null}>, documentName: "Actor" | "Item"}} World */

/**
 * Open the sheet of the thing a line names: the world's own first, then a compendium's.
 * @param {"Actor" | "Item"} documentName
 * @param {string[]} types the types it may be, none for any
 * @returns {Tool}
 */
const openNamed = (documentName, types = []) => async ({ spot, lines }) => {
  if (isHeading(spot)) return false;
  const name = folded(lines[spot.row]?.[0]?.text ?? "");
  if (!name) return false;
  // "Horse, Light" on the page is "Light Horse" on many a sheet.
  const names = new Set([name, folded((lines[spot.row]?.[0]?.text ?? "").split(",").toReversed().join(" "))]);
  /** @param {{name?: string | undefined, type?: string | undefined}} entry */
  const isIt = (entry) => names.has(folded(entry.name ?? "")) && (types.length === 0 || types.includes(entry.type ?? ""));
  const collection = /** @type {Iterable<{name: string, type: string, sheet: {render: (options: object) => unknown} | null}>} */ (/** @type {unknown} */ (documentName === "Actor" ? game.actors : game.items));
  const own = [...collection].find(isIt);
  if (own) {
    own.sheet?.render({ force: true });
    return true;
  }
  for (const pack of game.packs.filter((one) => one.documentName === documentName && one.visible)) {
    const index = await pack.getIndex();
    const entry = /** @type {{_id: string, name?: string, type?: string}[]} */ (/** @type {unknown} */ ([...index])).find(isIt);
    if (!entry) continue;
    const found = /** @type {{sheet?: {render: (options: object) => unknown} | null} | null} */ (/** @type {unknown} */ (await pack.getDocument(entry._id)));
    found?.sheet?.render({ force: true });
    return true;
  }
  return say("named");
};

/** Which save each column of a class's table is, as the page prints them after the level. */
const saveAt = (/** @type {number} */ col) => SAVE_KEYS[Math.max(1, col) - 1];

/** The party's check each way of searching is, by its column; the last column listens. */
const SEARCHES = Object.freeze(["searchHasty", "searchHasty", "searchMethodical"]);

/** The adventuring throw a column of the thief's table is, where a character's sheet has one of its own. */
const SKILL_COLUMNS = Object.freeze(/** @type {Record<number, string>} */ ({ 1: "climb", 3: "listening", 6: "searching", 8: "trapbreaking" }));

/** The maneuver each line of the page is, from its second line down. */
const MANEUVER_LINES = Object.freeze(["", "unarmed", "clamber", "coupDeGrace", "disarm", "forceBack", "incapacitate", "knockDown", "overrun", "sunder", "sweep", "wrestling"]);

/** The line of the round's actions that is the attack itself. */
const ATTACK_LINE = 18;

/**
 * @param {Actor.Stored} actor
 * @returns {Item.Stored | null} the weapon in hand
 */
const weaponOf = (actor) => /** @type {Item.Stored | null} */ (actor.items.find((item) => String(item.type) === "weapon" && /** @type {{equipped?: boolean}} */ (/** @type {unknown} */ (item.system)).equipped === true) ?? null);

/**
 * Attack with the weapon in hand, from a distance where it does nothing else: at once on a plain press, through its board on a right one.
 * @param {Actor.Stored} actor
 * @param {unknown} event
 */
const attack = (actor, event) => {
  const weapon = weaponOf(actor);
  const { melee, missile } = /** @type {{melee?: boolean, missile?: boolean}} */ (/** @type {unknown} */ (weapon?.system ?? {}));
  const way = missile === true && melee !== true ? "missile" : "melee";
  return rollById(actor, weapon ? `wpn:${weapon.id}:atk:${way}` : "atk:melee", { event, asFilled: true });
};

/** Start the fight with the chosen tokens, begin it, or go to its next turn. */
async function stepFight() {
  const { combat } = game;
  if (combat?.started) await combat.nextTurn();
  else if (combat?.turns.length) await combat.startCombat();
  else {
    const tokens = chosenTokens();
    if (tokens.length === 0) return say("token");
    await getDocumentClass("Token").createCombatants(/** @type {never} */ (tokens.map((token) => token.document)));
  }
  ui.sidebar.changeTab("combat", "primary");
  return true;
}

/** @type {Tool} The tracker moves to the first combatant due at the pressed count. */
async function countTo({ spot, lines }) {
  const { combat } = game;
  if (!combat?.started) return say("fight");
  const count = Number(plain(lines[0]?.[spot.col]?.text ?? ""));
  const turn = combat.turns.findIndex(({ initiative }) => initiative !== null && initiative <= count);
  if (turn !== -1) await combat.update({ turn });
  return true;
}

/** @type {Tool} The rider and the mount are the two chosen tokens; a character rides. */
async function takeSeat() {
  const actors = chosenActors();
  const rider = actors.find((actor) => String(actor.type) === ACTOR_TYPE.character);
  const mount = actors.find((actor) => actor !== rider);
  if (!rider || !mount || actors.length !== 2) return say("mount");
  await ride(rider, mount);
  return true;
}

/**
 * @param {{mode?: string, target?: boolean}} [how]
 * @returns {Tool}
 */
const influence = ({ mode, target = false } = {}) => () => {
  const [first = null, second = null] = chosenActors();
  const { influence: api } = /** @type {{influence?: {open: (actor: unknown, options: object) => unknown}}} */ (/** @type {unknown} */ (acksExtras));
  if (!api) return false;
  const named = target ? { targetActor: second ?? first } : {};
  api.open(target && !second ? null : first, { ...(mode ? { mode } : {}), ...named });
  return true;
};

/**
 * One chosen creature's reaction, as its sheet's own button rolls it, to the character chosen with it if there is one. Any other choice names no single creature, and the window asks.
 * @type {Tool}
 */
const reaction = async (press) => {
  const chosen = chosenActors();
  const [creature, ...others] = chosen.filter((actor) => String(actor.type) === ACTOR_TYPE.monster);
  const speakers = chosen.filter((actor) => String(actor.type) === ACTOR_TYPE.character);
  const isOne = creature !== undefined && others.length === 0 && speakers.length < 2;
  if (isOne) await /** @type {{rollReaction: (options: object) => unknown}} */ (/** @type {unknown} */ (creature)).rollReaction({ event: press.event });
  return isOne || influence()(press);
};

/** @type {Record<string, Tool>} */
const TOOLS = {
  animalSheet: openNamed("Actor"),
  vehicleSheet: openNamed("Actor", [VEHICLE]),
  merchandise: openNamed("Item", [MERCHANDISE]),
  mount: takeSeat,
  boardVehicle: onVehicle("aboard"),
  fight: stepFight,
  initiative: countTo,
  surprise: async (press) => {
    // The line is posted too, since it says what the other side rolls.
    if (chosenActors().length > 0) await byChosen((actor) => rollById(actor, "surprise:avoid", { event: press.event }))(press);
    return false;
  },
  morale: byChosen((actor, { event }) => /** @type {{rollMorale: (options: object) => unknown}} */ (/** @type {unknown} */ (actor)).rollMorale({ event, asFilled: !asksBoard(event) })),
  saves: byChosen((actor, { spot, event }) => (spot.row === TITLE_ROW ? openAt(actor, { tab: "rolls", event }) : rollById(actor, `save:${saveAt(spot.col)}`, { event }))),
  attack: byChosen((actor, { event }) => attack(actor, event)),
  declare: byChosen(async (actor, { spot, event }) => {
    if (spot.row === ATTACK_LINE) return attack(actor, event);
    return takeOn(actor, ACTION_CONDITIONS[spot.row]);
  }),
  maneuver: byChosen(async (actor, { spot, event }) => {
    const key = MANEUVER_LINES[spot.row] ?? "";
    if (!key) return false;
    if (key === "unarmed") return rollById(actor, "unarmed", { event, asFilled: true });
    const weapon = weaponOf(actor);
    return weapon ? rollManeuver(`man:${key}`, actor, weapon, event, true) : say("weapon");
  }),
  mortalWounds: byChosen((actor) => openCoreWindow("mortalWounds", actor)),
  bedRest: byChosen((actor, { event }) => openAt(actor, { tab: "effects", event })),
  rewards: async () => {
    const formation = await party();
    if (!formation) return false;
    openRewards(formation);
    return true;
  },
  partyDungeon: onParty("mode"),
  pace: onParty("mode", ["togglePace"]),
  restTurn: onParty("mode", ["restTurn"]),
  listen: partyCheck(() => "listen"),
  search: partyCheck(({ col }) => SEARCHES[col] ?? "listen"),
  traps: async () => {
    const formation = await party();
    return formation ? Boolean(openTrapbreakApp(formation.id)) : false;
  },
  door: () => (openDoorApp() ? true : say("door")),
  encounter: onParty("mode", ["travelEncounterThrow", "encounterNow"]),
  crossing: onParty("mode"),
  thiefSkills: byChosen((actor, { spot, event }) => {
    const key = SKILL_COLUMNS[spot.col];
    return key ? rollById(actor, `adv:${key}`, { event }) : openAt(actor, { tab: "rolls", event });
  }),
  light: onParty("kit"),
  drowning: takeCondition("drowning"),
  running: takeCondition(STATUS_RUNNING),
  partyTravel: onParty("mode"),
  partyCamp: onParty("camp"),
  nightRest: onParty("night"),
  navigation: onParty("judge", ["navigationThrowNow"]),
  searchHex: onParty("mode", ["searchHour"]),
  forage: onParty("mode", ["forageDay"]),
  weather: onParty("mode", ["travelWeatherRoll"]),
  wind: onParty("mode", ["seaWindRoll"]),
  partyCity: onParty("mode"),
  townEncounter: onParty("mode", ["encounterNow"]),
  condition: async (press) => {
    const { spot, lines } = press;
    if (isHeading(spot)) return false;
    const found = (lines[spot.row] ?? []).slice(0, 2).map(({ text }) => matchCondition(text)).find((id) => id !== null);
    return found ? takeCondition(found)(press) : false;
  },
  vesselTravel: onVehicle("travel"),
  armies: onPlace("battles"),
  battle: onPlace("battles"),
  siege: onPlace("sieges"),
  pillage: onDomain("encounters"),
  recon: onDomain("encounters"),
  domainMonth: onDomain("ledger"),
  domainSheet: onDomain("overview"),
  shop: onPlace("trade"),
  guildhouse: onPlace("ventures"),
  recruit: onPlace("recruitment"),
  hiring: influence({ mode: "hiring", target: true }),
  influence: influence(),
  reaction,
  loyalty: byChosen((actor, { event }) => openLoyaltyRoll(/** @type {never} */ (actor), { asFilled: !asksBoard(event) })),
  obedience: byChosen((actor, { event }) => openObedienceRoll(/** @type {never} */ (actor), { asFilled: !asksBoard(event) })),
  identify: onPlace("trade"),
  magicServices: onPlace("spells"),
  magicItems: onPlace("trade"),
  market: onPlace("trade"),
  venture: onPlace("ventures"),
};

/** The tools that read the modifiers picked on a page themselves, as rows of their own page or terms of their throw (`picks.mjs`). */
const TAKES_PICKS = new Set(["attack", "maneuver", "morale", "loyalty", "obedience", "hiring", "influence", "reaction"]);

/**
 * @param {string | undefined} key
 * @returns {boolean}
 */
export const takesPicks = (key) => key !== undefined && TAKES_PICKS.has(key);

/**
 * Work the tool a block names.
 * @param {string} key
 * @param {Press} press
 * @returns {Promise<boolean>} false where the screen is to answer the press itself
 */
export async function runTool(key, press) {
  const tool = TOOLS[key];
  return tool ? tool(press) : false;
}
