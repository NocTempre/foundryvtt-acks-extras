// @ts-check
/* global Hooks, game */
/**
 * The writers of a condition's stored figures (`condition-figures.mjs`): the
 * figures are put on an effect when it is made, when its statuses change and
 * when an actor arrives carrying it, and again on every effect in the world
 * when the `conditions` table is written. Every reader of a creature's
 * conditions reads the stored figures and no table.
 *
 * THE WRITER RULE (`tables.mjs` `inHand`): nothing is written from a table that is
 * still `pending`. A condition toggled while the table is unloaded waits for it
 * (`ensureFiguresFor` in the toggle's wrapper; the creating or updating
 * client's own hook for an effect made or changed any other way) and stores the
 * figures after.
 *
 * A table is in hand (`inHand`) when the rules compendium's index holds it
 * (`packHoldsTable`) and the registry holds it (`held`). Where
 * the compendium no longer holds it (Remove ALL imports), the table-write pass
 * strips every stored figure; a table the compendium holds but the load did not
 * bring writes nothing and strips nothing. Nothing is written at load (the
 * keeper's `ready` rerun acts only where a figure's mark asks), and a Judge's hand edit of one stored row stands until the next write of the table
 * rewrites it.
 *
 * The writers by case: the toggle's `ensureFiguresFor` (W1); `preCreateActiveEffect`
 * where the table is in hand (W2); `createActiveEffect` on the creating client,
 * after the load, for an effect made while it was pending (W3);
 * `updateActiveEffect` on the updating client where `statuses` changed (W4);
 * `createActor` and `createItem` on the creating client, whose embedded effects
 * fire no effect hook (W5); effects on an actor, an unlinked token's delta or an
 * item an actor owns (W6); the table write (W7), which the figure keeper runs on
 * one seat (`ConditionFigure`, below).
 */
import { MODULE_ID } from "./constants.mjs";
import { CONDITIONS_DOC, CONDITIONS_TABLE, conditionValues, ensureConditionTables } from "./conditions.mjs";
import { figuredOf, figuresOf, reconcileFigures } from "./condition-figures.mjs";
import { changePathOf, isStoredFigure, listAt, sourceOf } from "./condition-figure-keys.mjs";
import { packHoldsTable } from "./table-codecs.mjs";
import { held } from "./tables.mjs";
import { StoredFigure, ABSENT } from "./rules/stored-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/** @typedef {import("./condition-figure-keys.mjs").FigureEffect} FigureEffect */
/** @typedef {import("./rules/stored-figure.mjs").FigureDoc} FigureDoc */
/** @typedef {Record<string, Record<string, number>>} FigureTable The figures `figuresOf` gives: `{<condition>: {<slot>: figure}}`. */

/**
 * What an effect lives on: an actor, an unlinked token's delta, or an item.
 * @typedef {{
 *   documentName?: string,
 *   name?: string,
 *   id?: string | null,
 *   parent?: {documentName?: string} | null,
 *   updateEmbeddedDocuments(type: string, updates: object[]): Promise<unknown>,
 * }} EffectParent
 */

/**
 * An effect document as these writers read it; its `system` and `_source` are read only through `figureEffectOf`.
 * @typedef {Omit<FigureEffect, "system" | "_source"> & FigureDoc & {system?: object | null, _source?: object | null, parent: EffectParent | null, statuses?: Iterable<string> | null, updateSource(data: object): unknown}} EffectDoc
 */

/**
 * The effect as the figure readers take it: core types a document's `system` as a data model, which their `{changes}` shape does not name.
 * @param {EffectDoc} effect
 * @returns {FigureEffect}
 */
const figureEffectOf = (effect) => /** @type {FigureEffect} */ (effect);

/**
 * A document that carries effects, directly or through items: an actor, a token's delta, or an item.
 * @typedef {{
 *   documentName?: string,
 *   name?: string | null,
 *   parent?: {documentName?: string} | null,
 *   effects?: Iterable<EffectDoc> | null,
 *   items?: Iterable<{effects?: Iterable<EffectDoc> | null}> | null,
 * }} EffectOwner
 */

/** @typedef {{actorLink?: boolean, delta?: EffectOwner | null}} TokenOwner */

/**
 * The world's actors, or undefined before setup creates them, which the platform's types do not allow for.
 * @returns {Iterable<EffectOwner> | undefined}
 */
const worldActorList = () => game.actors;

/**
 * The world's scenes, or undefined before setup creates them, which the platform's types do not allow for.
 * @returns {Iterable<{tokens?: Iterable<TokenOwner> | null}> | undefined}
 */
const worldSceneList = () => game.scenes;

/** Whether the compendium holds the conditions table. */
const packHolds = () => packHoldsTable(CONDITIONS_DOC, CONDITIONS_TABLE);

/** Whether the table can be written from now: the compendium holds it and the registry has it loaded. */
const inHand = () => packHolds() && held(CONDITIONS_DOC, [CONDITIONS_TABLE]);

/**
 * Whether an effect belongs to an actor: its own, an unlinked token's delta, or an item the actor owns.
 * @param {{parent?: EffectParent | null} | null | undefined} effect
 * @returns {boolean}
 */
const onActor = (effect) => {
  const parent = effect?.parent;
  const name = parent?.documentName;
  return name === "Actor" || name === "ActorDelta" || (name === "Item" && parent?.parent?.documentName === "Actor");
};

/**
 * Load the conditions table when any of `statuses` is a condition with a row of
 * figures, or brings one, so the effect about to be made stores them from it.
 * Never rejects; resolves at once for a status that has none.
 * @param {Iterable<string>} statuses
 * @returns {Promise<void>}
 */
export const ensureFiguresFor = (statuses) => (figuredOf(statuses).length ? ensureConditionTables() : Promise.resolve());

/**
 * The update that makes an effect carry the figures the held table gives its
 * statuses, or null: the table not in hand, or the effect already right. An
 * effect whose statuses have no row is stripped of any figure it carries.
 * @param {EffectDoc} effect  an effect document
 * @returns {object|null}
 */
function updateFor(effect) {
  if (!inHand()) return null;
  return conditionFigure.update(effect, conditionFigure.compute(effect));
}

/**
 * Write `[effect, update]` entries, each effect to its own parent, one call per parent; resolves to how many effects were written.
 * @param {Array<[EffectDoc, object | null]>} entries
 * @returns {Promise<number>}
 */
async function writeByParent(entries) {
  /** @type {Map<EffectParent, object[]>} */
  const byParent = new Map();
  for (const [effect, update] of entries) {
    const { parent } = effect;
    if (update && parent) byParent.set(parent, [...(byParent.get(parent) ?? []), { _id: effect.id, ...update }]);
  }
  let written = 0;
  for (const [parent, updates] of byParent) {
    try {
      await parent.updateEmbeddedDocuments("ActiveEffect", updates);
      written += updates.length;
    } catch (error) {
      console.error(`${MODULE_ID} | condition figures could not be stored on ${parent.name ?? parent.id}'s effects`, error);
    }
  }
  return written;
}

/**
 * Write the updates of `effects`, each to its own parent; resolves to how many effects were written.
 * @param {EffectDoc[]} effects
 * @returns {Promise<number>}
 */
const writeUpdates = (effects) => writeByParent(effects.map(/** @returns {[EffectDoc, object | null]} */ (effect) => [effect, updateFor(effect)]));

/**
 * A copy of an actor in memory carrying exactly these effects, each with the figures it would be stored with. Nothing is written.
 * @param {Actor.Implementation} actor
 * @param {object[]} effects  effect data
 * @returns {Promise<Actor.Implementation>}
 */
export async function figuredCopy(actor, effects) {
  await ensureConditionTables();
  const copy = actor.clone(/** @type {never} */ ({ effects }), { keepId: true });
  for (const effect of copy.effects) {
    const update = updateFor(/** @type {never} */ (effect));
    if (update) effect.updateSource(update);
  }
  copy.reset();
  return copy;
}

/**
 * `preCreateActiveEffect` (W2): the figures go into the effect's own data where the table is already in hand.
 * @param {EffectDoc} effect
 */
function onPreCreate(effect) {
  if (!onActor(effect)) return;
  try {
    const update = updateFor(effect);
    if (update) effect.updateSource(update);
  } catch (error) {
    console.error(`${MODULE_ID} | a condition's figures could not be stored on its effect`, error);
  }
}

/**
 * `createActiveEffect` (W3): the creating client stores the figures after the table loads, for an effect made while it was pending.
 * @param {EffectDoc} effect
 * @param {unknown} _options
 * @param {string} userId
 */
async function onCreate(effect, _options, userId) {
  if (userId !== game.userId || !onActor(effect) || !figuredOf(effect.statuses).length) return;
  try {
    await ensureConditionTables();
    const update = updateFor(effect);
    if (update) await effect.update(update);
  } catch (error) {
    console.error(`${MODULE_ID} | a condition's figures could not be stored on its effect`, error);
  }
}

/**
 * `updateActiveEffect` (W4): the updating client stores the figures of the statuses an update set, which a restore, a wound or a hand edit does.
 * @param {EffectDoc} effect
 * @param {object | null | undefined} changes
 * @param {unknown} _options
 * @param {string} userId
 */
async function onUpdate(effect, changes, _options, userId) {
  if (userId !== game.userId || !onActor(effect) || !Object.hasOwn(changes ?? {}, "statuses")) return;
  try {
    if (figuredOf(effect.statuses).length) await ensureConditionTables();
    const update = updateFor(effect);
    if (update) await effect.update(update);
  } catch (error) {
    console.error(`${MODULE_ID} | a condition's figures could not be stored on its effect`, error);
  }
}

/**
 * `createActor` and `createItem` (W5): effects that arrive inside a new actor or
 * item (a compendium drag, a duplicate, an adventure import) fire no effect
 * hook, so the creating client stores their figures once. An item counts where
 * an actor owns it.
 * @param {EffectOwner | null | undefined} owner
 * @param {unknown} _options
 * @param {string} userId
 */
async function onCreateOwner(owner, _options, userId) {
  if (userId !== game.userId) return;
  if (owner?.documentName === "Item" && owner.parent?.documentName !== "Actor") return;
  try {
    const effects = [...(owner?.effects ?? []), ...[...(owner?.items ?? [])].flatMap((item) => [...(item.effects ?? [])])];
    if (effects.some((effect) => figuredOf(effect.statuses).length)) await ensureConditionTables();
    await writeUpdates(effects);
  } catch (error) {
    console.error(`${MODULE_ID} | the conditions' figures could not be stored on ${owner?.name ?? "a new document"}'s effects`, error);
  }
}

/**
 * Every effect in the world a condition can ride on: a world actor's, its owned items', and each unlinked token's own delta's.
 * @returns {EffectDoc[]}
 */
function effectsInWorld() {
  /** @type {Set<EffectDoc>} */
  const seen = new Set();
  /** @type {EffectDoc[]} */
  const out = [];
  /** @param {Iterable<EffectDoc | null | undefined> | null | undefined} list */
  const add = (list) => {
    for (const effect of list ?? []) {
      if (!effect || seen.has(effect)) continue;
      seen.add(effect);
      out.push(effect);
    }
  };
  for (const actor of worldActorList() ?? []) {
    add(actor.effects);
    for (const item of actor.items ?? []) add(item.effects);
  }
  for (const scene of worldSceneList() ?? []) {
    for (const token of scene.tokens ?? []) {
      if (token.actorLink) continue;
      add(token.delta?.effects);
      for (const item of token.delta?.items ?? []) add(item.effects);
    }
  }
  return out;
}

/**
 * The condition figures of every effect in the world (W7: the keeper recomputes
 * them when the `conditions` table is written, on one seat). An effect stores
 * its figures as changes of its one change list (`reconcileFigures`); a pass
 * stores the effects whose figures differ, one write per parent, and where the
 * compendium no longer holds the table it strips every effect carrying them.
 */
class ConditionFigure extends StoredFigure {
  id = "conditions";

  version = 1;

  tables = { [CONDITIONS_DOC]: [CONDITIONS_TABLE] };

  absent = ABSENT.STRIP;

  /**
   * @returns {EffectDoc[]}
   * @override
   */
  targets() {
    return effectsInWorld();
  }

  /**
   * The figures the effect's statuses store; `{}` for statuses with no row, so a stale one is removed.
   * @param {EffectDoc} effect
   * @returns {FigureTable}
   * @override
   */
  compute(effect) {
    return figuresOf([...(effect.statuses ?? [])], conditionValues());
  }

  /**
   * The stored figure changes of the effect, or undefined where it carries none.
   * @param {EffectDoc} effect
   * @override
   */
  read(effect) {
    const source = sourceOf(figureEffectOf(effect));
    const stored = (listAt(source, changePathOf(source)) ?? []).filter(isStoredFigure);
    return stored.length ? stored : undefined;
  }

  /**
   * @param {EffectDoc} effect
   * @param {FigureTable | null | undefined} value
   * @override
   */
  update(effect, value) {
    return reconcileFigures(figureEffectOf(effect), value ?? {});
  }

  /**
   * @param {EffectDoc} effect
   * @param {FigureTable | null | undefined} value
   * @returns {boolean}
   * @override
   */
  differs(effect, value) {
    return this.update(effect, value) !== null;
  }

  /**
   * @param {Array<[EffectDoc, FigureTable | null | undefined]>} pairs
   * @returns {Promise<number>}
   * @override
   */
  store(pairs) {
    return writeByParent(pairs.map(/** @returns {[EffectDoc, object | null]} */ ([effect, value]) => [effect, this.update(effect, value)]));
  }
}

/** The conditions' figure, registered with the keeper. */
const conditionFigure = figureKeeper.register(new ConditionFigure());

/**
 * Hook the writers. At `ready` with the other condition seams. The table
 * write (W7) is the keeper's.
 */
export function installConditionFigures() {
  Hooks.on("preCreateActiveEffect", onPreCreate);
  Hooks.on("createActiveEffect", (effect, options, userId) => {
    void onCreate(effect, options, userId);
  });
  Hooks.on("updateActiveEffect", (effect, changes, options, userId) => {
    void onUpdate(effect, changes, options, userId);
  });
  Hooks.on("createActor", (owner, options, userId) => {
    void onCreateOwner(owner, options, userId);
  });
  Hooks.on("createItem", (owner, options, userId) => {
    void onCreateOwner(owner, options, userId);
  });
}
