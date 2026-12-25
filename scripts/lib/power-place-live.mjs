// @ts-check
/* global CONFIG, CONST, Hooks, Roll, foundry, game */
/**
 * The live half of a place of power (`power-place.mjs`): the Region behavior's
 * sub-type and its form, the fill of its figures from the table, the card the
 * Judges get as somebody first walks in, and the throw for whether a body that
 * dies in a place of chaos rises again.
 */
import { MODULE_ID } from "./constants.mjs";
import { endAtZero } from "./actor-read.mjs";
import { effectActor } from "./effect-scan.mjs";
import { POWER_BEHAVIOR_TYPE, POWER_DOC, POWER_FIGURES, POWER_RANKS, POWER_SOURCES, POWER_TABLE, POWER_WORDS, powerLines, powerName, powersOf } from "./power-place.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { STATUS_DEAD } from "./status-effects.mjs";
import { ensure, optTable } from "./tables.mjs";
import { isPrimaryGM, makeLoc } from "./util.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";

/** @typedef {import("./power-place.mjs").Power} Power */

const LANG_PREFIX = "ACKS-LIB.powerPlace";
const loc = makeLoc(LANG_PREFIX);

/** The behaviors whose card was posted since this window loaded. */
const told = new Set();

/**
 * Tell the Judges what a place does, as a character or a party first walks in.
 * @param {{uuid: string, name: string, system: Power}} behavior
 * @param {{actor?: Actor.Implementation | null, name?: string} | undefined} token
 */
async function tellOf(behavior, token) {
  const type = /** @type {string | undefined} */ (token?.actor?.type);
  if (!isPrimaryGM() || told.has(behavior.uuid) || (type !== ACTOR_TYPE.character && type !== `${MODULE_ID}.party`)) return;
  told.add(behavior.uuid);
  await postToJudges({ content: renderRollCard({ title: powerName(behavior.system), subtitle: token?.name ?? "", lines: powerLines(behavior.system), footnote: loc("cite") }) });
}

/** The behavior class, built when asked so a Node import needs no `foundry`. */
function buildBehavior() {
  const fields = foundry.data.fields;
  /**
   * @param {string[]} keys
   * @param {string} group
   */
  const choices = (keys, group) => () => Object.fromEntries(keys.map((key) => [key, loc(`${group}.${key}`)]));
  const Base = /** @type {new () => {parent: unknown}} */ (/** @type {unknown} */ (foundry.data.regionBehaviors.RegionBehaviorType));
  return class PowerPlaceBehavior extends Base {
    static LOCALIZATION_PREFIXES = [LANG_PREFIX];

    static defineSchema() {
      return {
        source: new fields.StringField({ required: true, blank: false, initial: "chaos", choices: choices(Object.keys(POWER_SOURCES), "source") }),
        rank: new fields.StringField({ required: true, blank: false, initial: "minor", choices: choices([...POWER_RANKS], "rank") }),
        ...Object.fromEntries(POWER_FIGURES.map((key) => [key, new fields.NumberField({ required: true, nullable: true, initial: null, integer: true })])),
        ...Object.fromEntries(POWER_WORDS.map((key) => [key, new fields.StringField({ required: true, blank: true, initial: "" })])),
      };
    }

    static events = {
      [CONST.REGION_EVENTS.TOKEN_ENTER]:
        /**
         * @this {{parent: unknown}}
         * @param {{data?: {token?: Parameters<typeof tellOf>[1]}}} event
         */
        async function onEnter(event) {
          await tellOf(/** @type {Parameters<typeof tellOf>[0]} */ (this.parent), event.data?.token);
        },
    };
  };
}

/** Register the behavior sub-type, at `init`. */
export function registerPowerPlace() {
  Object.assign(CONFIG.RegionBehavior.dataModels, { [POWER_BEHAVIOR_TYPE]: buildBehavior() });
  Object.assign(CONFIG.RegionBehavior.typeIcons, { [POWER_BEHAVIOR_TYPE]: "fa-solid fa-place-of-worship" });
}

/**
 * Fill a behavior's figures from the table's row for its source and rank; one the row does not hold is blanked.
 * Nothing is written where the table is not imported.
 * @param {{system: Power, update: (data: object) => Promise<unknown>}} behavior
 */
async function fill(behavior) {
  await ensure(POWER_DOC, [POWER_TABLE]);
  const table = /** @type {{rows?: Array<Omit<Power, "source"> & {source: string, rank: string}>} | null} */ (optTable(POWER_DOC, POWER_TABLE));
  const { source, rank } = behavior.system;
  const row = table?.rows?.find((one) => one.source === POWER_SOURCES[source] && one.rank === rank);
  if (!row) return;
  /** @type {Array<[string, unknown]>} */
  const figures = [...POWER_FIGURES, ...POWER_WORDS].map((key) => [key, row[key] ?? (POWER_WORDS.includes(key) ? "" : null)]);
  await behavior.update({ system: Object.fromEntries(figures) });
}

/**
 * Whether a body that died here rises, and when: the chance and the wait its place of chaos holds.
 * @param {Actor.Implementation} actor
 */
async function throwToRise(actor) {
  const power = powersOf(actor).find((one) => one.source === "chaos" && Number(one["chance"]) > 0);
  if (!power || endAtZero(actor) === "destroyed") return;
  const chance = Number(power["chance"]);
  const thrown = await new Roll("1d100").evaluate();
  const rises = thrown.total <= chance;
  const [dice = "", ...unit] = String(power["every"] ?? "").split(" ");
  const wait = rises && Roll.validate(dice) ? await new Roll(dice).evaluate() : null;
  const outcome = rises ? loc(wait ? "rise.after" : "rise.rises", { wait: `${wait?.total ?? ""} ${unit.join(" ")}` }) : loc("rise.stays");
  await postToJudges({
    content: renderRollCard({
      title: loc("rise.title"),
      subtitle: powerName(power),
      sections: [{ rows: [{ name: actor.name, total: thrown.total, target: chance, targetSuffix: "-", outcome, emphasis: rises ? "failure" : "neutral" }] }],
      footnote: loc("rise.cite"),
    }),
    rolls: wait ? [thrown, wait] : [thrown],
  });
}

/**
 * Run one write, a failure logged and never thrown.
 * @param {Promise<void>} work
 */
const logged = (work) => {
  work.catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | a place of power could not be worked`, error);
  });
};

/** Listen for places being set and for deaths in them. Once, at `ready`. */
export function installPowerPlace() {
  const onSet = (/** @type {unknown} */ document, /** @type {unknown} */ changed, /** @type {string} */ userId) => {
    const behavior = /** @type {{type: string} & Parameters<typeof fill>[0]} */ (document);
    if (behavior.type !== POWER_BEHAVIOR_TYPE || userId !== game.user.id) return;
    const system = /** @type {{system?: object}} */ (changed).system ?? {};
    // A figure typed beside the change is a hand's, and stands.
    if (("source" in system || "rank" in system) && (changed === document || POWER_FIGURES.every((key) => !(key in system)))) logged(fill(behavior));
  };
  Hooks.on("createRegionBehavior", (behavior, _options, userId) => {
    onSet(behavior, behavior, userId);
  });
  Hooks.on("updateRegionBehavior", (behavior, changed, _options, userId) => {
    onSet(behavior, changed, userId);
  });
  Hooks.on("createActiveEffect", (/** @type {ActiveEffect.Implementation} */ effect) => {
    const actor = effect.statuses.has(STATUS_DEAD) && isPrimaryGM() ? effectActor(effect) : null;
    if (actor) logged(throwToRise(/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor))));
  });
}
