// @ts-check
/* global game */
/** What the fires of a place are read from and written to, the turn their writes wait, and the card every one of them posts. */
import { automationOn } from "../../lib/automations.mjs";
import { keyedLanes } from "../../lib/lanes.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { LANG_PREFIX, LOCATION_TYPE } from "../constants.mjs";
import { dueTable } from "./logic.mjs";

/** @typedef {import("./fields.mjs").Fire} Fire */
/** @typedef {import("./fields.mjs").FireRow} FireRow */
/** @typedef {import("./fields.mjs").FirePlace} FirePlace */
/** @typedef {{action: string, label: string, rolls?: boolean, data: Record<string, string>}} CardButton */

const FIRE_PREFIX = `${LANG_PREFIX}.fire`;
export const loc = makeLoc(FIRE_PREFIX);

/** The turn of each place's fires, by its uuid. */
export const inTurn = keyedLanes();

/** The world's time in seconds. */
export const nowTime = () => Math.floor(game.time.worldTime);

/** The calendar day it is. */
export const today = () => dayOfWorldTime(game.time.worldTime) ?? 0;

/**
 * The fires of a place as plain data, a copy.
 * @param {FirePlace} place
 * @returns {Fire}
 */
export const storedFire = (place) => /** @type {{system: {fire: Fire}}} */ (/** @type {unknown} */ (place.toObject())).system.fire;

/**
 * Write some of a place's fires.
 * @param {FirePlace} place
 * @param {Partial<Fire>} patch
 */
export const writeFire = (place, patch) => place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { fire: patch } })));

/**
 * The fire a place burns by, or burned by last.
 * @param {Pick<Fire, "fires">} fire
 * @returns {FireRow | null}
 */
export const lastFire = ({ fires }) => fires.at(-1) ?? null;

/**
 * Write some of a place's last fire.
 * @param {FirePlace} place
 * @param {(row: FireRow) => Partial<FireRow>} change
 */
export async function writeLast(place, change) {
  const { fires } = storedFire(place);
  const row = fires.at(-1);
  if (row) await writeFire(place, { fires: fires.with(-1, { ...row, ...change(row) }) });
}

/** Every place of the world. */
export const places = () => /** @type {FirePlace[]} */ (/** @type {unknown} */ (game.actors.filter(({ type }) => /** @type {string} */ (type) === LOCATION_TYPE)));

/**
 * The encounter table a town reads now, in place of the one its map or district names.
 * @param {string} uuid
 * @returns {string}
 */
export const encounterTableDue = (uuid) => (uuid && automationOn("automateFireTables") ? dueTable(uuid, places().map(({ system }) => system.fire)) : uuid);

/**
 * @param {FirePlace} place
 * @param {{title: string, lines?: string[], rows?: import("../../lib/roll-card.mjs").RollCardRow[], buttons?: CardButton[]}} card
 */
export const cardOf = (place, { title, lines = [], rows = [], buttons = [] }) => ({
  speaker: { alias: place.name },
  content: renderRollCard({ title, subtitle: place.name, bare: !rows.length, sections: rows.length ? [{ rows }] : [], lines, buttons }),
});
