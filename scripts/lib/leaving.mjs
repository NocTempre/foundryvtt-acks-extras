// @ts-check
/* global setTimeout, Hooks, game */
/**
 * The actors, scenes and tokens this client has asked the server to delete. A
 * deleted document stays in its collection until the server answers, and a
 * write sent meanwhile reaches the server after the delete and fails there. A
 * mark goes when the delete is answered and lapses after ten seconds, so a
 * document whose delete was refused is written to again.
 *
 * `installLeavingGuard` marks actors and scenes and holds back every write
 * this client would send to one that is leaving or gone, or to anything it
 * holds: a job begun by one of its items going may only come to its write once
 * the actor is on its way out too. Tokens are marked by the formation
 * subsystem and read by its writers (`isTokenLeaving`), since a token keeps
 * its id when it moves to another scene.
 */

/** @typedef {{id: string | null, documentName?: string, pack?: string | null, parent?: Doc | null}} Doc */

/** How long a mark stands where no answer comes. */
const LAPSE_MS = 10_000;

/** @type {Set<unknown>} the ids marked */
const leaving = new Set();

/**
 * Mark a document whose delete this client has requested.
 * @param {{id: string | null}} doc
 */
export function markLeaving(doc) {
  leaving.add(doc.id);
  setTimeout(() => leaving.delete(doc.id), LAPSE_MS);
}

/**
 * Take the mark off a document whose delete the server has answered: an undone delete brings it back under its own id.
 * @param {{id: string | null}} doc
 */
export function unmarkLeaving(doc) {
  leaving.delete(doc.id);
}

/**
 * Whether a delete of this scene is on its way from this client.
 * @param {unknown} sceneId its id
 */
export const isSceneLeaving = (sceneId) => leaving.has(sceneId);

/**
 * Whether a delete of this token, or of the scene it is on, is on its way from this client.
 * @param {unknown} tokenId its id
 * @param {unknown} sceneId its id
 */
export const isTokenLeaving = (tokenId, sceneId) => leaving.has(tokenId) || leaving.has(sceneId);

/** The world documents guarded, with what each holds at any depth. */
const HELD = {
  Actor: ["Item", "ActiveEffect"],
  Scene: ["Token", "ActorDelta", "Tile", "Wall", "AmbientLight", "AmbientSound", "Drawing", "Note", "Region", "RegionBehavior", "Level"],
};

/**
 * Whether the world actor or scene that `doc` is, or is held by, is leaving or gone. A compendium's is never either.
 * @param {Doc | null | undefined} doc
 * @returns {boolean}
 */
function isRootGone(doc) {
  let root = doc;
  while (root?.parent) root = root.parent;
  if (!root?.id || root.pack || !Object.hasOwn(HELD, root.documentName ?? "")) return false;
  const held = /** @type {{has: (id: string) => boolean} | undefined} */ (root.documentName === "Actor" ? game.actors : game.scenes);
  return leaving.has(root.id) || held?.has(root.id) === false;
}

/** Mark every actor and scene this client deletes, and hold back its writes to one leaving or gone. */
export function installLeavingGuard() {
  const on = /** @type {(name: string, run: (doc: Doc) => boolean | void) => void} */ (/** @type {unknown} */ (Hooks.on.bind(Hooks)));
  const kept = (/** @type {Doc} */ doc) => !isRootGone(doc);
  // A create or a delete is a write to the holder; the document's own delete is what marks it.
  const keptIn = (/** @type {Doc} */ doc) => !isRootGone(doc.parent);
  for (const [root, held] of Object.entries(HELD)) {
    on(`preDelete${root}`, markLeaving);
    on(`delete${root}`, unmarkLeaving);
    on(`preUpdate${root}`, kept);
    for (const name of held) {
      on(`preCreate${name}`, keptIn);
      on(`preUpdate${name}`, kept);
      on(`preDelete${name}`, keptIn);
    }
  }
}
