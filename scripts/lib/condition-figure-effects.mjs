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
 * (`packHoldsTable`) and the registry holds it (`held`): either alone answers
 * true from a table an older import left in the `importedTables` setting. Where
 * the compendium no longer holds it (Remove ALL imports), the table-write pass
 * strips every stored figure; a table the compendium holds but the load did not
 * bring writes nothing and strips nothing. Nothing is ever written at load or at
 * `ready`, and a Judge's hand edit of one stored row stands until the next write
 * of the table rewrites it.
 *
 * The writers by case: the toggle's `ensureFiguresFor` (W1); `preCreateActiveEffect`
 * where the table is in hand (W2); `createActiveEffect` on the creating client,
 * after the load, for an effect made while it was pending (W3);
 * `updateActiveEffect` on the updating client where `statuses` changed (W4);
 * `createActor` and `createItem` on the creating client, whose embedded effects
 * fire no effect hook (W5); effects on an actor, an unlinked token's delta or an
 * item an actor owns (W6); the table write, on the writing Judge's seat (W7).
 */
import { MODULE_ID } from "./constants.mjs";
import { CONDITIONS_DOC, CONDITIONS_TABLE, conditionValues, ensureConditionTables } from "./conditions.mjs";
import { figuredOf, figuresOf, reconcileFigures } from "./condition-figures.mjs";
import { changePathOf, isStoredFigure, listAt, sourceOf } from "./condition-figure-keys.mjs";
import { packHoldsTable } from "./table-codecs.mjs";
import { held, onTablesWritten } from "./tables.mjs";

/** Whether the compendium holds the conditions table. */
const packHolds = () => packHoldsTable(CONDITIONS_DOC, CONDITIONS_TABLE);

/** Whether the table can be written from now: the compendium holds it and the registry has it loaded. */
const inHand = () => packHolds() && held(CONDITIONS_DOC, [CONDITIONS_TABLE]);

/** Whether an effect belongs to an actor: its own, an unlinked token's delta, or an item the actor owns. */
const onActor = (effect) => {
  const parent = effect?.parent;
  return ["Actor", "ActorDelta"].includes(parent?.documentName) || (parent?.documentName === "Item" && parent.parent?.documentName === "Actor");
};

/** Whether an effect's data holds a stored figure. */
const carriesFigures = (effect) => {
  const source = sourceOf(effect);
  return (listAt(source, changePathOf(source)) ?? []).some(isStoredFigure);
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
 * effect whose statuses have no row is stripped of any figure it carries; with
 * `strip` every figure goes, whatever the table holds.
 * @param {object} effect  an effect document
 * @param {{strip?: boolean}} [o]
 * @returns {Record<string, object[]>|null}
 */
function updateFor(effect, { strip = false } = {}) {
  if (strip) return reconcileFigures(effect, {});
  if (!inHand()) return null;
  return reconcileFigures(effect, figuresOf([...(effect?.statuses ?? [])], conditionValues()));
}

/** Write the updates of `effects`, each to its own parent; resolves to how many effects were written. */
async function writeUpdates(effects, o) {
  const byParent = new Map();
  for (const effect of effects) {
    const update = updateFor(effect, o);
    if (update) byParent.set(effect.parent, [...(byParent.get(effect.parent) ?? []), { _id: effect.id, ...update }]);
  }
  let written = 0;
  for (const [parent, updates] of byParent) {
    try {
      await parent.updateEmbeddedDocuments("ActiveEffect", updates);
      written += updates.length;
    } catch (err) {
      console.error(`${MODULE_ID} | condition figures could not be stored on ${parent.name ?? parent.id}'s effects`, err);
    }
  }
  return written;
}

/** `preCreateActiveEffect` (W2): the figures go into the effect's own data where the table is already in hand. */
function onPreCreate(effect) {
  if (!onActor(effect)) return;
  try {
    const update = updateFor(effect);
    if (update) effect.updateSource(update);
  } catch (err) {
    console.error(`${MODULE_ID} | a condition's figures could not be stored on its effect`, err);
  }
}

/** `createActiveEffect` (W3): the creating client stores the figures after the table loads, for an effect made while it was pending. */
async function onCreate(effect, _options, userId) {
  if (userId !== game.userId || !onActor(effect) || !figuredOf(effect.statuses).length) return;
  try {
    await ensureConditionTables();
    const update = updateFor(effect);
    if (update) await effect.update(update);
  } catch (err) {
    console.error(`${MODULE_ID} | a condition's figures could not be stored on its effect`, err);
  }
}

/** `updateActiveEffect` (W4): the updating client stores the figures of the statuses an update set, which a restore, a wound or a hand edit does. */
async function onUpdate(effect, changes, _options, userId) {
  if (userId !== game.userId || !onActor(effect) || !Object.hasOwn(changes ?? {}, "statuses")) return;
  try {
    if (figuredOf(effect.statuses).length) await ensureConditionTables();
    const update = updateFor(effect);
    if (update) await effect.update(update);
  } catch (err) {
    console.error(`${MODULE_ID} | a condition's figures could not be stored on its effect`, err);
  }
}

/**
 * `createActor` and `createItem` (W5): effects that arrive inside a new actor or
 * item (a compendium drag, a duplicate, an adventure import) fire no effect
 * hook, so the creating client stores their figures once. An item counts where
 * an actor owns it.
 */
async function onCreateOwner(owner, _options, userId) {
  if (userId !== game.userId) return;
  if (owner?.documentName === "Item" && owner.parent?.documentName !== "Actor") return;
  try {
    const effects = [...(owner?.effects ?? []), ...[...(owner?.items ?? [])].flatMap((item) => [...(item.effects ?? [])])];
    if (effects.some((effect) => figuredOf(effect.statuses).length)) await ensureConditionTables();
    await writeUpdates(effects);
  } catch (err) {
    console.error(`${MODULE_ID} | the conditions' figures could not be stored on ${owner?.name ?? "a new document"}'s effects`, err);
  }
}

/** Every effect in the world a condition can ride on: a world actor's, its owned items', and each unlinked token's own delta's. */
function effectsInWorld() {
  const seen = new Set();
  const out = [];
  const add = (list) => {
    for (const effect of list ?? []) {
      if (!effect || seen.has(effect)) continue;
      seen.add(effect);
      out.push(effect);
    }
  };
  for (const actor of game.actors ?? []) {
    add(actor.effects);
    for (const item of actor.items ?? []) add(item.effects);
  }
  for (const scene of game.scenes ?? []) {
    for (const token of scene.tokens ?? []) {
      if (token.actorLink) continue;
      add(token.delta?.effects);
      for (const item of token.delta?.items ?? []) add(item.effects);
    }
  }
  return out;
}

/**
 * The pass of a table write (W7). Loads the table, then: where the compendium
 * holds it and it is held, stores its figures on every effect in the world whose
 * stored figures differ (a second pass writes none); where the compendium holds
 * it and the load did not bring it, writes nothing; where the compendium no
 * longer holds it, strips every stored figure. Resolves to how many effects it
 * wrote.
 * @returns {Promise<number>}
 */
export async function reconcileWorldFigures() {
  await ensureConditionTables();
  if (packHolds()) return inHand() ? writeUpdates(effectsInWorld()) : 0;
  return writeUpdates(effectsInWorld().filter(carriesFigures), { strip: true });
}

/** The pass in flight, so a write signalled twice runs its passes one after the other. */
let pass = Promise.resolve();

/**
 * Hook the writers. At `ready` with the other condition seams. A write to the
 * conditions table is acted on by the Judge's seat that wrote it alone
 * (`onTablesWritten`'s `userId`).
 */
export function installConditionFigures() {
  Hooks.on("preCreateActiveEffect", onPreCreate);
  Hooks.on("createActiveEffect", onCreate);
  Hooks.on("updateActiveEffect", onUpdate);
  Hooks.on("createActor", onCreateOwner);
  Hooks.on("createItem", onCreateOwner);
  onTablesWritten(({ docId, tableIds, userId }) => {
    if (docId !== CONDITIONS_DOC || !tableIds.includes(CONDITIONS_TABLE)) return;
    if (userId !== game.userId || !game.user?.isGM) return;
    pass = pass.then(reconcileWorldFigures).catch((err) => console.error(`${MODULE_ID} | storing the conditions' figures failed`, err));
  });
}
