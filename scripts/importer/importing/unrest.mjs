// @ts-check
/**
 * What stirs in a place, filled from the book that prints it (`unrest-read.mjs`).
 * It fills what is empty and leaves what a Judge set, and runs once the places
 * and tables stand.
 */
import * as unrestRecords from "../transforms/unrest-records.mjs";
import { figureOf } from "../transforms/games-records.mjs";
import { listed } from "./entry-import.mjs";
import { picturesOf, rowsOfBook } from "./games.mjs";
import { cookbookCite } from "./state.mjs";
import { importedActor } from "./target.mjs";
import { altarsOf, clearingOf, noiseOf, parasOf, sleeperOf, wakingOf } from "./unrest-read.mjs";

/** @typedef {import("../../location/unrest/fields.mjs").Unrest} Unrest */
/** @typedef {import("../../location/unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./unrest-read.mjs").StatedUnrest} StatedUnrest */
/** @typedef {import("./unrest-read.mjs").Find} Find */

const SPEC = Object.freeze({ label: "unrest", noun: "unrest", serves: unrestRecords.serves });
const { timeAt } = unrestRecords;

/**
 * Fill one place's unrest, each part only where a Judge has none of it yet.
 * @param {string} bookId
 * @param {string} id
 * @param {StatedUnrest} stated
 * @param {Find} tableOf
 */
async function fillPlace(bookId, id, { noise, kept, waking, sleeper, clearing, altars, pictures, pages }, tableOf) {
  const place = /** @type {UnrestPlace | null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));
  if (!place) return;
  const { unrest: held } = place.system;
  /** @type {{[K in keyof Unrest]?: Partial<Unrest[K]>}} */
  const patch = {};
  const art = await picturesOf(bookId, pictures, held.pictures, "unrest");
  if (Object.keys(art).length) patch.pictures = art;
  const cite = cookbookCite(noise.entry);
  const cites = Object.fromEntries(Object.entries(pages)
    .filter(([key]) => !held.cites[/** @type {keyof Unrest["cites"]} */ (key)]).map(([key, on]) => [key, on.map((page) => cite.replace(/\d+$/u, String(page))).join(", ")]));
  if (Object.keys(cites).length) patch.cites = cites;
  if (!held.noise.levels.length) patch.noise = await noiseOf(noise);
  if (!held.kept.uuid) {
    const paras = await parasOf(kept.entry);
    patch.kept = { uuid: (await tableOf(kept.table))?.uuid ?? "", every: figureOf(timeAt(paras, kept.every)), arrive: timeAt(paras, kept.arrive) };
  }
  if (!held.waking.reasons.length && !held.waking.uuid) patch.waking = await wakingOf(waking, tableOf);
  if (!held.sleeper.uuid) patch.sleeper = await sleeperOf(sleeper);
  if (!held.clearing.rooms.length && !held.clearing.bands.length) patch.clearing = await clearingOf(clearing, tableOf);
  if (!held.altars.list.length) patch.altars = await altarsOf(altars, (held.noise.levels.length ? held.noise : patch.noise)?.levels?.[altars.level]?.id ?? "");
  if (Object.keys(patch).length) await place.update(/** @type {Actor.UpdateData} */ (/** @type {unknown} */ ({ system: { unrest: patch } })));
}

/**
 * Fill what stirs in every place a book prints it of.
 * @param {string} bookId
 * @param {Find} tableOf the imported table of a cookbook id
 */
export async function fillUnrest(bookId, tableOf) {
  for (const [id, { unrest }] of Object.entries(rowsOfBook(bookId))) if (unrest && listed(SPEC, id)) await fillPlace(bookId, id, unrest, tableOf);
}
