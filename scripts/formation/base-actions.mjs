// @ts-check
/* global game, fromUuid */
/**
 * The presses of the party sheet's Base part. Each asks for what it needs on a
 * board and sends it through `requestPartyAction`, so a player's press and the
 * Judge's are the one path (`base.mjs`). Only the throw for wandering monsters
 * is rolled here, on the Judge's own seat.
 */
import { tokenGapFeet } from "../lib/distance-units.mjs";
import { isPhysical, stackCountOf } from "../lib/item-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { containedInOf } from "../lib/storage-logic.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { deploymentOf } from "../vehicles/deploy.mjs";
import { BASE_PREFIX } from "./constants.mjs";
import { baseOf, thingsAt } from "./base-errands.mjs";
import { atBase, turnsOneWay } from "./base-logic.mjs";
import { delveZones } from "./encounter-zone.mjs";
import { explorationSpeedOf, getMemberActor, getPartyToken, memberActorById, partyCarriers, realMembers } from "./formation-model.mjs";
import { requestPartyAction } from "./player-requests.mjs";
import { encounterCheck, getEncounterParams } from "./turn-engine.mjs";

const loc = makeLoc(BASE_PREFIX);

/** @typedef {import("./base-errands.mjs").Party} Party */
/** @typedef {import("./base-logic.mjs").Fetched} Fetched */
/** @typedef {{formation: Party|null, render: () => unknown}} Sheet */
/** @typedef {import("./base-errands.mjs").Thing} Thing */
/** @typedef {(name: string) => string|null} Said */

/* ------------------------- the boards ------------------------- */

const once = (/** @type {string} */ key, /** @type {string} */ icon) => ({ icon: `fa-solid ${icon}`, label: loc(key) });

/**
 * @param {string} label
 * @param {string} control
 */
const row = (label, control) => `<div class="form-group"><label>${esc(label)}</label><div class="form-fields">${control}</div></div>`;

/**
 * @param {string} name
 * @param {string} label
 * @param {boolean} on
 */
const tick = (name, label, on) => `<label class="acks-check"><input type="checkbox" name="${esc(name)}"${on ? " checked" : ""}> ${esc(label)}</label>`;

/**
 * @param {string} name
 * @param {number|null} value
 * @param {number} min
 * @param {number|null} [max]
 */
const count = (name, value, min, max = null) => `<input type="number" name="${esc(name)}" value="${value ?? ""}" min="${min}"${max === null ? "" : ` max="${max}"`} step="1">`;

const hint = (/** @type {string} */ key) => `<p class="hint">${esc(loc(key))}</p>`;

/**
 * A row for every thing, asking how many of it: none, until a hand says so.
 * @param {Thing[]} items
 */
const thingRows = (items) => items.map((item) => row(loc("ofThem", { name: item.name, n: stackCountOf(item) ?? 1 }), count(`n.${item.id}`, 0, 0, stackCountOf(item) ?? 1))).join("");

/**
 * @param {Thing[]} items
 * @param {Said} said
 * @returns {Fetched[]}
 */
const thingsSaid = (items, said) => items.map((item) => ({ id: item.id, n: numOrNull(said(`n.${item.id}`)) ?? 0, name: item.name })).filter(({ n }) => n > 0);

/**
 * The members in the ranks this seat may send.
 * @param {Party} formation
 * @returns {Actor.Stored[]}
 */
const mine = (formation) => /** @type {(Actor.Stored|null)[]} */ (realMembers(formation).filter((/** @type {unknown} */ member) => !atBase(member)).map(getMemberActor)).flatMap((actor) => (actor?.isOwner ? [actor] : []));

/**
 * @param {Actor.Stored[]} actors
 * @param {Said} said
 */
const ticked = (actors, said) => actors.filter(({ id }) => said(`stay.${id}`)).map(({ id }) => id);

/**
 * @param {Actor.Stored[]} actors
 */
const stayRows = (actors) => row(loc("staying"), actors.map(({ id, name }) => tick(`stay.${id}`, name, false)).join(""));

/**
 * Things a character can put down: whole piles and packs, never what lies inside one.
 * @param {Actor.Stored} actor
 * @returns {Thing[]}
 */
const leavable = (actor) => actor.items.contents.filter((item) => isPhysical(item) && !containedInOf(item));

/**
 * @param {Party} formation
 * @returns {Promise<Record<string, unknown>|null>}
 */
function askSetUp(formation) {
  const wagons = /** @type {Actor.Stored[]} */ (partyCarriers(formation)).filter((wagon) => wagon.isOwner && !deploymentOf(wagon));
  const actors = mine(formation);
  const options = [...wagons.map(({ uuid, name }) => `<option value="${esc(uuid)}">${esc(name)}</option>`), `<option value="">${esc(loc("plainCamp"))}</option>`].join("");
  return askBoard({
    title: loc("setUp"),
    content: `${hint("setUpHint")}${row(loc("name"), `<input type="text" name="name" placeholder="${esc(formation.name)}">`)}${row(loc("with"), `<select name="vehicle">${options}</select>`)}${stayRows(actors)}`,
    read: (said) => ({ name: said("name") ?? "", vehicleUuid: said("vehicle") ?? "", actorIds: ticked(actors, said) }),
    once: once("setUp", "fa-campground"),
    cancel: true,
  });
}

/**
 * Who, where only one of several can be meant; nobody is asked about a lone one.
 * @param {Actor.Stored[]} actors
 * @param {string} title
 * @returns {Promise<Actor.Stored|null>}
 */
async function askWho(actors, title) {
  if (actors.length < 2) return actors[0] ?? null;
  const id = /** @type {string|null} */ (await askBoard({
    title,
    content: row(loc("who"), `<select name="who">${actors.map((actor) => `<option value="${esc(actor.id)}" data-uuid="${esc(actor.uuid)}">${esc(actor.name)}</option>`).join("")}</select>`),
    read: (said) => said("who"),
    once: once("next", "fa-arrow-right"),
    cancel: true,
  }));
  return actors.find((actor) => actor.id === id) ?? null;
}

/* ------------------------- the presses ------------------------- */

/**
 * Send one press and say why it was refused.
 * @param {Sheet} sheet
 * @param {string} op
 * @param {Record<string, unknown>} [args]
 * @returns {Promise<boolean>}
 */
async function send(sheet, op, args = {}) {
  if (!sheet.formation) return false;
  const answer = /** @type {{ok?: boolean, refused?: string}|undefined} */ (await requestPartyAction(sheet.formation.id, "base", { op, ...args }));
  if (answer?.refused) notifyGuidance("warn", loc(`refused.${answer.refused}`));
  sheet.render();
  return answer?.ok === true;
}

/**
 * @param {(sheet: Sheet, formation: Party, target: HTMLElement) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const pressed = (press) => async function run(_event, target) {
  if (this.formation) await press(this, this.formation, target);
};

/**
 * @param {HTMLElement} target
 */
const actorIdOf = (target) => target.dataset["actorId"] ?? "";

/**
 * @param {Sheet} sheet
 * @param {Party} formation
 */
async function leaveGear(sheet, formation) {
  const actor = await askWho(mine(formation), loc("gear"));
  if (!actor) return;
  const items = leavable(actor);
  if (items.length === 0) {
    notifyGuidance("info", loc("nothingToLeave", { name: actor.name }));
    return;
  }
  const things = /** @type {Fetched[]|null} */ (await askBoard({
    title: loc("gearOf", { name: actor.name }),
    content: `${hint("gearHint")}${thingRows(items)}`,
    read: (said) => thingsSaid(items, said),
    once: once("gear", "fa-box-open"),
    cancel: true,
  }));
  if (things && things.length > 0) await send(sheet, "gear", { actorId: actor.id, things });
}

/**
 * @param {Sheet} sheet
 * @param {Party} formation
 */
async function sendSomeone(sheet, formation) {
  const base = baseOf(formation);
  const actor = base ? await askWho(mine(formation), loc("sendTitle")) : null;
  if (!base || !actor) return;
  const items = thingsAt(base.place).filter((item) => !containedInOf(item));
  const feet = tokenGapFeet(base.token, /** @type {TokenDocument|null} */ (/** @type {unknown} */ (getPartyToken(formation))));
  const turns = turnsOneWay(feet, explorationSpeedOf(actor));
  const asked = /** @type {Record<string, unknown>|null} */ (await askBoard({
    title: loc("sendOf", { name: actor.name }),
    content: `${hint("sendHint")}${row(loc("there"), count("there", turns, 1))}${row(loc("back"), count("back", turns, 1))}${thingRows(items)}`,
    read: (said) => ({ there: numOrNull(said("there")), back: numOrNull(said("back")), things: thingsSaid(items, said) }),
    once: once("send", "fa-person-walking-arrow-right"),
    cancel: true,
  }));
  if (asked) await send(sheet, "errand", { actorId: actor.id, ...asked });
}

/**
 * @param {Sheet} sheet
 * @param {Party} formation
 */
async function gatherIn(sheet, formation) {
  const base = baseOf(formation);
  const stores = /** @type {boolean|null} */ (await askBoard({
    title: loc("gather"),
    content: `${hint("gatherHint")}${base ? tick("stores", loc("storesBack"), !base.wagon) : ""}`,
    read: (said) => Boolean(said("stores")),
    once: once("gather", "fa-people-group"),
    cancel: true,
  }));
  if (stores !== null) await send(sheet, "gather", { stores });
}

/**
 * The wandering monster throw for whoever keeps the base, from the zones it stands in.
 * @param {Party} formation
 * @param {Event} event
 */
async function meet(formation, event) {
  const base = baseOf(formation);
  if (!base) return;
  const figures = getEncounterParams(formation, { zones: delveZones(formation, base.token ? { token: base.token } : {}) });
  if (asksBoard(event)) {
    const target = /** @type {number|null} */ (await askBoard({ title: loc("encounter"), content: row(loc("target"), count("target", figures.target, 1)), read: (said) => numOrNull(said("target")) }));
    if (target === null) return;
    figures.target = target;
  }
  if (figures.die === null || figures.target === null) {
    notifyGuidance("warn", loc("noFigures"));
    return;
  }
  await encounterCheck(formation, { manual: true, params: /** @type {never} */ (figures), base: base.name });
}

/** The Base part's actions, spread into the party sheet's own. */
export const BASE_ACTIONS = {
  baseSetUp: pressed(async (sheet, formation) => {
    const asked = await askSetUp(formation);
    if (asked) await send(sheet, "setUp", asked);
  }),
  baseStay: pressed(async (sheet, formation) => {
    const actors = mine(formation);
    const actorIds = /** @type {string[]|null} */ (await askBoard({ title: loc("stay"), content: stayRows(actors), read: (said) => ticked(actors, said), once: once("stay", "fa-campground"), cancel: true }));
    if (actorIds && actorIds.length > 0) await send(sheet, "stay", { actorIds });
  }),
  baseGear: pressed(leaveGear),
  baseSend: pressed(sendSomeone),
  baseGather: pressed(gatherIn),
  baseMove: pressed((sheet) => send(sheet, "move")),
  baseStand: pressed((sheet) => send(sheet, "standOut")),
  baseBring: pressed((sheet, _formation, target) => send(sheet, "rejoin", { actorIds: [actorIdOf(target)] })),
  baseOpen: pressed(async (_sheet, formation, target) => {
    const actor = /** @type {Actor.Stored|null} */ (target.dataset["actorId"] ? memberActorById(formation, actorIdOf(target)) : await fromUuid(/** @type {never} */ (target.dataset["uuid"] ?? "")));
    await /** @type {{render: (options: object) => unknown}|null|undefined} */ (/** @type {unknown} */ (actor?.sheet))?.render({ force: true });
  }),
  baseEncounter: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function roll(event) {
    if (this.formation && game.user.isGM) await meet(this.formation, event);
  })),
};
