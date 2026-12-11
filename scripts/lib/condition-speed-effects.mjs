/* global Hooks, game */
/**
 * The writers of a slowing condition's stored speed figure (`condition-speed.mjs`):
 * the figure is put on an effect when it is made, and again on every effect in
 * the world when the `conditions` table is written. The movement wrap reads the
 * stored figures and no table.
 *
 * THE WRITER RULE (`tables.mjs` `held`): nothing is written from a table that is
 * still `pending`. A condition toggled while the table is unloaded waits for it
 * (`ensureSpeedFor` in the toggle's wrapper; the creating client's
 * `createActiveEffect` for an effect made any other way) and stores the figure
 * after. A table nothing supplies (`absent`) stores nothing, and the effect
 * reads as unpriced.
 */
import { MODULE_ID } from "./constants.mjs";
import { CONDITIONS_DOC, CONDITIONS_TABLE, conditionValues, ensureConditionTables } from "./conditions.mjs";
import { reconcileSpeed, slowingOf, speedFigures } from "./condition-speed.mjs";
import { held, onTablesWritten } from "./tables.mjs";

const inHand = () => held(CONDITIONS_DOC, [CONDITIONS_TABLE]);

/** Whether an effect belongs to an actor (a world actor or an unlinked token's), the only owner of a condition. */
const onActor = (effect) => ["Actor", "ActorDelta"].includes(effect?.parent?.documentName);

/**
 * Load the conditions table when any of `statuses` is a slowing condition or
 * brings one, so the effect about to be made stores its figure from it. Never
 * rejects; resolves at once for a status that slows nothing.
 * @param {Iterable<string>} statuses
 * @returns {Promise<void>}
 */
export const ensureSpeedFor = (statuses) => (slowingOf(statuses).length ? ensureConditionTables() : Promise.resolve());

/**
 * The update that makes an effect carry the figures the held table gives its
 * statuses, or null: nothing to store, the table not in hand, or the effect
 * already right.
 * @param {object} effect  an effect document
 * @returns {Record<string, object[]>|null}
 */
function updateFor(effect) {
  const statuses = [...(effect?.statuses ?? [])];
  if (!slowingOf(statuses).length || !inHand()) return null;
  return reconcileSpeed(effect, speedFigures(statuses, conditionValues()));
}

/** `preCreateActiveEffect`: the figure goes into the effect's own data where the table is already held. */
function onPreCreate(effect) {
  if (!onActor(effect)) return;
  try {
    const update = updateFor(effect);
    if (update) effect.updateSource(update);
  } catch (err) {
    console.error(`${MODULE_ID} | a condition's speed figure could not be stored on its effect`, err);
  }
}

/** `createActiveEffect`: the creating client stores the figure after the table loads, for an effect made while it was pending. */
async function onCreate(effect, _options, userId) {
  if (userId !== game.userId || !onActor(effect) || !slowingOf(effect.statuses).length) return;
  try {
    await ensureConditionTables();
    const update = updateFor(effect);
    if (update) await effect.update(update);
  } catch (err) {
    console.error(`${MODULE_ID} | a condition's speed figure could not be stored on its effect`, err);
  }
}

/** Every actor whose effects can carry a condition: the world's, and each unlinked token's own. */
function actorsInWorld() {
  const seen = new Set();
  const out = [];
  const add = (actor) => {
    if (actor && !seen.has(actor)) {
      seen.add(actor);
      out.push(actor);
    }
  };
  for (const actor of game.actors ?? []) add(actor);
  for (const scene of game.scenes ?? []) for (const token of scene.tokens ?? []) if (!token.actorLink) add(token.actor);
  return out;
}

/**
 * Store the held table's figures on every effect in the world whose stored
 * figure differs from them. Writes only the effects that differ, so a second
 * pass writes none. Resolves to how many effects it wrote; zero where the table
 * is not in hand after loading.
 * @returns {Promise<number>}
 */
export async function reconcileWorldSpeeds() {
  await ensureConditionTables();
  if (!inHand()) return 0;
  let written = 0;
  for (const actor of actorsInWorld()) {
    const updates = [];
    for (const effect of actor.effects ?? []) {
      const update = updateFor(effect);
      if (update) updates.push({ _id: effect.id, ...update });
    }
    if (!updates.length) continue;
    try {
      await actor.updateEmbeddedDocuments("ActiveEffect", updates);
      written += updates.length;
    } catch (err) {
      console.error(`${MODULE_ID} | speed figures could not be stored on ${actor.name}'s effects`, err);
    }
  }
  return written;
}

/** The pass in flight, so a write signalled twice runs its passes one after the other. */
let pass = Promise.resolve();

/**
 * Hook the writers. At `ready` with the other condition seams. A write to the
 * conditions table is acted on by the Judge's seat that wrote it alone
 * (`onTablesWritten`'s `userId`).
 */
export function installConditionSpeed() {
  Hooks.on("preCreateActiveEffect", onPreCreate);
  Hooks.on("createActiveEffect", onCreate);
  onTablesWritten(({ docId, tableIds, userId }) => {
    if (docId !== CONDITIONS_DOC || !tableIds.includes(CONDITIONS_TABLE)) return;
    if (userId !== game.userId || !game.user?.isGM) return;
    pass = pass.then(reconcileWorldSpeeds).catch((err) => console.error(`${MODULE_ID} | storing the conditions' speed figures failed`, err));
  });
}
