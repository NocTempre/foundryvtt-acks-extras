/* global game, Hooks */
/**
 * A character's homeland as an object at rest stores it, so the tags under the
 * portrait, the Abilities tab's homeland line and the tag's tooltip read the
 * actor and no people table: `flags["acks-extras"].homeland`, the figure
 * `lib/vitals.mjs` `homelandFigureOf` reads back. (The same key on a language
 * ITEM, `classes/languages.mjs` `HOMELAND_FLAG`, is the id of the people the item
 * was filled for; the two live on different document types.)
 *
 * The figure is `{culture, label, language, origin, cite}`, every key written
 * every time so a rewrite never leaves an old key standing. `culture` is the id
 * the vitals state (or a hireling's rolled one), which a reader checks against
 * the vitals now, so a figure left behind by a write that did not reach its
 * entries draws as none. `label` is the people's name as the import wrote it,
 * `language` the paired language's reference (never a resolved name: a name is a
 * document read, which the tag resolves where it draws), `origin` and `cite` what
 * the tag's tooltip says of where the label was read. With no people imported
 * the figure is the culture id alone and draws blank.
 *
 * It is computed from the actor's homeland and the `people` document by:
 * `settleHomelandFigure`, which a homeland's own update calls (Edit Tags, a
 * hire's rolled identity, a class grant's language) through the hook below and
 * through `settleHomelandLanguage`; and the figure keeper, on a write of the
 * cultures or the Judge's homeland languages (the Homeland languages form's Save
 * included). A character stored before the figure holds none, draws the place as
 * written and no people, and has it written at the first GM `ready` (version 2).
 */
import { MODULE_ID } from "./constants.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { HOMELAND_FIGURE_FLAG, VITALS_FLAG, homelandFigureOf, homelandLanguageRef, homelandOf, peopleOrigin, peopleRows } from "../lib/vitals.mjs";
import { replaced, unset } from "../lib/util.mjs";
import { characterSheetSets, refuseQuiet } from "./rules.mjs";

const FLAG_PATH = `flags.${MODULE_ID}.${HOMELAND_FIGURE_FLAG}`;

/** The key a hireling's record sits under; its identity states the culture the hireling was rolled in. */
const HIRELING_RECORD = "record";

/** The language reference a figure holds, as a comparable string. */
const tongueKey = (language) => (language ? `${language.entry ?? ""}\0${language.key ?? ""}\0${language.from ?? ""}` : "");

/** Whether two stored figures say the same thing. */
const sameFigure = (a, b) =>
  !!a && !!b && a.culture === b.culture && (a.label ?? "") === (b.label ?? "") && (a.origin ?? "") === (b.origin ?? "")
  && (a.cite ?? null) === (b.cite ?? null) && tongueKey(a.language) === tongueKey(b.language);

/** The homeland figure; see the file header. */
class HomelandFigure extends StoredFigure {
  id = "homeland";

  /** Raised from 1 so the first `ready` of a world updated to this figure stores it on the characters it holds. */
  version = 2;

  /** The cultures (the label, the pairing key, where it was read) and the Judge's homeland languages. */
  tables = { people: ["cultures", "homelandLanguages"] };

  /**
   * Compute from blank reads and store: with the compendium holding neither table
   * the figure is the culture id alone, which draws blank. Never `keep`, which
   * would leave the label of a table that was removed, and never `strip`, which
   * would drop the culture id the reader's staleness test compares.
   */
  absent = ABSENT.BLANK;

  /** The `homeland` set: the one document the figure reads. */
  get set() {
    return characterSheetSets.homeland;
  }

  /** Every actor that states a homeland, and any that still stores a figure to clear. */
  targets() {
    return (game.actors ?? []).filter((actor) => homelandOf(actor).culture || this.read(actor) !== undefined);
  }

  /** The figure for `actor`'s homeland, or null where it states none (the stored figure goes). */
  compute(actor) {
    const { culture } = homelandOf(actor);
    if (!culture) return null;
    const ref = homelandLanguageRef(actor);
    const { origin, cite } = peopleOrigin();
    return {
      culture,
      label: peopleRows().find((row) => row.id === culture)?.label ?? "",
      language: ref ? { entry: ref.entry, key: ref.key, from: ref.from } : null,
      origin,
      cite: origin === "import" ? cite : null,
    };
  }

  /** The stored figure, or undefined where the actor holds none. */
  read(actor) {
    const stored = actor?.flags?.[MODULE_ID]?.[HOMELAND_FIGURE_FLAG];
    return stored && typeof stored === "object" ? stored : undefined;
  }

  differs(actor, value) {
    return this.update(actor, value) !== null;
  }

  /** The write that stores `value` (null or undefined: removes the figure), or null where the actor already stores it. */
  update(actor, value) {
    const stored = this.read(actor);
    if (value === null || value === undefined) return stored === undefined ? null : { [FLAG_PATH]: unset() };
    return sameFigure(stored, value) ? null : { [FLAG_PATH]: replaced(value) };
  }
}

/** The homeland figure, registered with the keeper. */
export const homelandFigure = figureKeeper.register(new HomelandFigure());

/**
 * Store an actor's homeland figure where it differs from what the actor holds.
 * An entry of the `homeland` set: the people document loads first, and where it
 * did not load nothing is written and nothing is said. Resolves to whether it
 * wrote.
 * @param {Actor} actor
 * @returns {Promise<boolean>}
 */
export const settleHomelandFigure = characterSheetSets.homeland.command(async function settleHomelandFigure(actor) {
  const data = homelandFigure.update(actor, homelandFigure.compute(actor));
  if (!data) return false;
  await actor.update(data);
  return true;
}, { refuse: refuseQuiet });

/**
 * Whether an update names `path` under the module's flags, or replaces
 * something above it (a null or a value that is not an object).
 */
function reaches(flags, ...path) {
  let at = flags;
  for (const key of path) {
    if (at === undefined) return false;
    if (at === null || typeof at !== "object") return true;
    at = at[key];
  }
  return at !== undefined;
}

/** Whether an update changes the culture a character's homeland reads: the vitals' own, or a hireling's rolled one. */
const touchesHomeland = (changes) => {
  const flags = changes?.flags?.[MODULE_ID];
  return reaches(flags, VITALS_FLAG, "homeland", "culture") || reaches(flags, HIRELING_RECORD, "identity", "culture");
};

/**
 * Hook an actor's creation and its update to the figure: the seat that wrote a
 * homeland (Edit Tags, a hire's record, a sheet's API write) stores the figure
 * for it, where it owns the actor and none is stored for that people yet.
 * Registered once, at `init`.
 */
export function registerHomelandFigure() {
  const settle = (actor) => {
    if (!actor.isOwner || homelandFigureOf(actor)) return;
    settleHomelandFigure(actor).catch((err) => console.error(`${MODULE_ID} | a homeland figure could not be stored`, err));
  };
  Hooks.on("createActor", (actor, _options, userId) => {
    if (userId === game.userId && homelandOf(actor).culture) settle(actor);
  });
  Hooks.on("updateActor", (actor, changes, _options, userId) => {
    if (userId === game.userId && touchesHomeland(changes)) settle(actor);
  });
}
