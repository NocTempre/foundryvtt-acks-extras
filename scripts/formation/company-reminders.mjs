// @ts-check
/* global foundry, Hooks */
/**
 * Reminders to the Judges of who is along where it matters: mercenaries in a
 * dungeon or in unsettled country, for the terms they serve on (RR p. 169), and
 * beasts of burden that are not sure-footed in a dungeon (RR p. 147). They tell
 * and stop nothing. A card is posted when a party goes in with some and when one
 * joins it there; what each client has told of is held in memory, so a reload
 * tells of no party it finds already there.
 */
import { hirelingKind } from "../lib/actor-read.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { getFormations, SETTING_FORMATIONS } from "./formation-model.mjs";
import { unsureBeast } from "./burden-beasts.mjs";
import { bodiesOf, isParty } from "./party-record.mjs";
import { travelOf } from "./travel-state.mjs";

const HIRED_PREFIX = "ACKS-FORMATION.hiredTroops";
const BEASTS_PREFIX = "ACKS-FORMATION.burdenBeasts";

/**
 * @typedef {object} Reminder who of a party it is about, by the name the card lists, and where
 * @property {(key: string) => string} loc
 * @property {readonly string[]} places
 * @property {(actor: {name: string}) => string | null} named
 */

/** @type {readonly Reminder[]} */
const REMINDERS = Object.freeze([
  { loc: makeLoc(HIRED_PREFIX), places: ["dungeon", "unsettled"], named: (actor) => (hirelingKind(actor) === "mercenary" ? actor.name : null) },
  { loc: makeLoc(BEASTS_PREFIX), places: ["dungeon"], named: (actor) => unsureBeast(actor)?.name ?? null },
]);

/** One change of a party can write it several times; the read waits for the last. */
const SETTLE_MS = 250;

/** @typedef {{place: string, ids: string[]}} Told */

/**
 * Where a party is, as the reminder names it; null where the terms do not matter.
 * A party that stands on no scene is nowhere yet.
 * @param {import("./party-record.mjs").PartyRecord} formation
 * @returns {"dungeon" | "unsettled" | null}
 */
function placeOf(formation) {
  if (!Reflect.get(formation, "sceneId")) return null;
  /** @type {{mode: unknown, territory?: unknown}} */
  const travel = travelOf(formation);
  if (travel.mode === "delve") return "dungeon";
  return travel.mode === "journey" && travel.territory === "unsettled" ? "unsettled" : null;
}

/**
 * Whether the Judges are to be told, given what they were told before: the party
 * went somewhere new, or somebody new came along.
 * @param {Told | undefined} before
 * @param {{place: string | null, ids: string[]}} now
 * @returns {now is Told}
 */
function isNews(before, now) {
  if (now.place === null || now.ids.length === 0) return false;
  return before?.place !== now.place || now.ids.some((id) => !before.ids.includes(id));
}

/** What each party was last told of, by its id, for each reminder. */
const told = REMINDERS.map(() => /** @type {Map<string, Told>} */ (new Map()));

/**
 * Read every party, and tell of the news.
 * @param {{quiet?: boolean}} [opts] `quiet` only takes note
 */
async function readParties({ quiet = false } = {}) {
  for (const [id, formation] of Object.entries(getFormations())) {
    if (!isParty(formation)) continue;
    const at = placeOf(formation);
    for (const [index, { loc, places, named }] of REMINDERS.entries()) {
      const known = told[index];
      const along = bodiesOf(formation).flatMap(({ member, actor }) => {
        const name = named(actor);
        return name === null ? [] : [{ id: member.actorId, name }];
      });
      const now = { place: at !== null && places.includes(at) ? at : null, ids: along.map(({ id: who }) => who) };
      const news = isNews(known?.get(id), now);
      if (now.place === null) known?.delete(id);
      else known?.set(id, { place: now.place, ids: now.ids });
      if (!news || quiet) continue;
      await postToJudges({
        content: renderRollCard({ title: loc("title"), subtitle: formation.name, note: loc(`note.${now.place}`), lines: along.map(({ name }) => name), footnote: loc("cite") }),
        speaker: { alias: formation.name },
      });
    }
  }
}

/** Take note of where the parties are, then listen for what changes. Once, at `ready`. */
export function installCompanyReminders() {
  /** @param {{quiet?: boolean}} [opts] */
  const read = (opts) => {
    if (!isPrimaryGM()) return;
    readParties(opts).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | who is with a party could not be read`, error);
    });
  };
  read({ quiet: true });
  const soon = foundry.utils.debounce(read, SETTLE_MS);
  const onSetting = (/** @type {{key?: string}} */ setting) => {
    if (setting.key === `${MODULE_ID}.${SETTING_FORMATIONS}`) soon();
  };
  Hooks.on("createSetting", onSetting);
  Hooks.on("updateSetting", onSetting);
}
