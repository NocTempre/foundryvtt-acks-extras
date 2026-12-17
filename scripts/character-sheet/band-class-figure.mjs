// @ts-check
/* global game, Hooks */
/**
 * The class a character's band shows, as an object at rest stores it, so the
 * band draws on the first frame from the actor and loads no class:
 * `flags["acks-extras"].bandClass`, `{name, img}`, the bound class's name and
 * picture. The band's name is the character's own `system.details.class` where
 * it holds text, which core's field stores; the figure's `name` stands in for a
 * binding that left it blank. Its rank line (`details.title`) and the XP target
 * (`details.xp.next`) are core's stored fields and are not copied here.
 *
 * Nothing the figure computes from is a rules table, so it is not registered
 * with the figure keeper and no table write recomputes it. It is settled where
 * the owning seat updates the actor: at creation, at an update that touches the
 * class binding or the typed class name, and at any update of an actor that
 * stores none. A character stored before the figure holds none and draws no
 * class glyph until such an update.
 */
import { MODULE_ID, BAND_CLASS_FLAG } from "./constants.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { FLAG_CLASSES } from "../classes/constants.mjs";
import { classForActor, classForActorAsync } from "../classes/registry.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { replaced, unset } from "../lib/util.mjs";

/** @typedef {{name: string, img: string | null}} BandClass The stored figure: the bound class's name and picture. */

const FLAG_PATH = `flags.${MODULE_ID}.${BAND_CLASS_FLAG}`;

/** The band class figure; see the file header. */
class BandClassFigure extends StoredFigure {
  /** @type {string} */
  id = "bandClass";

  /** @type {number} */
  version = 1;

  /** Names no table: nothing a rules write recomputes. */
  tables = {};

  absent = ABSENT.KEEP;

  /**
   * Every character.
   * @returns {Iterable<import("../lib/rules/stored-figure.mjs").FigureDoc>}
   * @returns {Actor[]}
   */
  targets() {
    return game.actors.filter((actor) => actor.type === "character");
  }

  /**
   * The bound class's name and picture, or null where the actor has no class in hand.
   * @override
   * @param {Actor} actor
   * @returns {BandClass | null}
   */
  compute(actor) {
    const item = /** @type {{name?: string, img?: string | null} | null | undefined} */ (classForActor(actor));
    return item ? { name: item.name ?? "", img: item.img ?? null } : null;
  }

  /**
   * The stored figure, or undefined where the actor holds none.
   * @override
   * @param {Actor} actor
   * @returns {BandClass | undefined}
   */
  read(actor) {
    const flags = /** @type {Record<string, unknown>} */ (actor.flags);
    const own = flags[MODULE_ID];
    const stored = isRecord(own) ? own[BAND_CLASS_FLAG] : undefined;
    if (!isRecord(stored)) return undefined;
    return { name: typeof stored["name"] === "string" ? stored["name"] : "", img: typeof stored["img"] === "string" ? stored["img"] : null };
  }

  /**
   * The write that stores `value` (null: removes the figure), or null where the actor already stores it.
   * @override
   * @param {Actor} actor
   * @param {BandClass | null} value
   * @returns {Record<string, unknown> | null}
   */
  update(actor, value) {
    const stored = this.read(actor);
    if (!value) return stored === undefined ? null : { [FLAG_PATH]: unset() };
    return stored?.name === value.name && stored.img === value.img ? null : { [FLAG_PATH]: replaced(value) };
  }
}

/** The band class figure, kept off the keeper (see the file header). */
export const bandClassFigure = new BandClassFigure();

/**
 * Store a character's band class where it differs from what the actor holds. The
 * class loads first where the binding names one not yet in hand.
 * @param {Actor} actor
 * @returns {Promise<void>}
 */
async function settleBandClass(actor) {
  await classForActorAsync(actor);
  const data = bandClassFigure.update(actor, bandClassFigure.compute(actor));
  if (data) await actor.update(data);
}

/**
 * Whether an update names the class binding or the typed class name, or replaces the module's flags above them.
 * @param {unknown} changes
 * @returns {boolean}
 */
function touchesClass(changes) {
  if (!isRecord(changes)) return false;
  const flags = isRecord(changes["flags"]) ? changes["flags"][MODULE_ID] : undefined;
  const details = isRecord(changes["system"]) ? changes["system"]["details"] : undefined;
  const bound = flags !== undefined && (!isRecord(flags) || FLAG_CLASSES in flags);
  return bound || (isRecord(details) && "class" in details);
}

/** Hook the creation and update of a character to the figure, on the seat that wrote it. Registered once, at `init`. */
export function registerBandClassFigure() {
  /** @param {Actor} actor */
  const settle = (actor) => {
    if (actor.type !== "character" || !actor.isOwner) return;
    settleBandClass(actor).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a band class could not be stored`, error);
    });
  };
  Hooks.on("createActor", (/** @type {Actor} */ actor, /** @type {unknown} */ _options, /** @type {string} */ userId) => {
    if (userId === game.userId) settle(actor);
  });
  Hooks.on("updateActor", (/** @type {Actor} */ actor, /** @type {unknown} */ changes, /** @type {unknown} */ _options, /** @type {string} */ userId) => {
    if (userId === game.userId && (touchesClass(changes) || !bandClassFigure.read(actor))) settle(actor);
  });
}
