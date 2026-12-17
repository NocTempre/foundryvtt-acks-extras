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
import { replaced, unset } from "../lib/util.mjs";

const FLAG_PATH = `flags.${MODULE_ID}.${BAND_CLASS_FLAG}`;

/** The band class figure; see the file header. */
class BandClassFigure extends StoredFigure {
  id = "bandClass";

  version = 1;

  /** Names no table: nothing a rules write recomputes. */
  tables = {};

  absent = ABSENT.KEEP;

  /** Every character. */
  targets() {
    return (game.actors ?? []).filter((actor) => actor.type === "character");
  }

  /** The bound class's name and picture, or null where the actor has no class in hand. */
  compute(actor) {
    const item = classForActor(actor);
    return item ? { name: String(item.name ?? ""), img: item.img ?? null } : null;
  }

  /** The stored figure, or undefined where the actor holds none. */
  read(actor) {
    const stored = actor?.flags?.[MODULE_ID]?.[BAND_CLASS_FLAG];
    return stored && typeof stored === "object" ? stored : undefined;
  }

  /** The write that stores `value` (null: removes the figure), or null where the actor already stores it. */
  update(actor, value) {
    const stored = this.read(actor);
    if (!value) return stored === undefined ? null : { [FLAG_PATH]: unset() };
    return stored?.name === value.name && (stored?.img ?? null) === value.img ? null : { [FLAG_PATH]: replaced(value) };
  }
}

/** The band class figure, kept off the keeper (see the file header). */
export const bandClassFigure = new BandClassFigure();

/**
 * Store a character's band class where it differs from what the actor holds. The
 * class loads first where the binding names one not yet in hand. Resolves to
 * whether it wrote.
 * @param {Actor} actor
 * @returns {Promise<boolean>}
 */
async function settleBandClass(actor) {
  await classForActorAsync(actor);
  const data = bandClassFigure.update(actor, bandClassFigure.compute(actor));
  if (!data) return false;
  await actor.update(data);
  return true;
}

/**
 * Whether an update names the class binding or the typed class name, or replaces the module's flags above them.
 * @param {object} changes
 * @returns {boolean}
 */
const touchesClass = (changes) => {
  const flags = changes?.flags?.[MODULE_ID];
  const typed = changes?.system?.details;
  return (flags !== undefined && (flags === null || typeof flags !== "object" || FLAG_CLASSES in flags)) || (typed !== undefined && typed !== null && "class" in typed);
};

/** Hook the creation and update of a character to the figure, on the seat that wrote it. Registered once, at `init`. */
export function registerBandClassFigure() {
  const settle = (actor) => {
    if (actor.type !== "character" || !actor.isOwner) return;
    settleBandClass(actor).catch((error) => console.error(`${MODULE_ID} | a band class could not be stored`, error));
  };
  Hooks.on("createActor", (actor, _options, userId) => {
    if (userId === game.userId) settle(actor);
  });
  Hooks.on("updateActor", (actor, changes, _options, userId) => {
    if (userId === game.userId && (touchesClass(changes) || !bandClassFigure.read(actor))) settle(actor);
  });
}
