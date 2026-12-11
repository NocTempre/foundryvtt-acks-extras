/* global setTimeout */
/**
 * The scenes this client has asked the server to delete. A deleted scene stays
 * in `game.scenes` until the server answers, and a write sent meanwhile reaches
 * the server after the delete and fails there. A mark lapses after ten seconds,
 * so a scene whose delete was refused is written to again. `preDeleteScene`
 * sets it (`markSceneLeaving`); every writer that reaches into a scene it
 * did not delete itself reads it (`isSceneLeaving`).
 */

const leaving = new Set();

/** Mark a scene whose delete this client has requested. */
export function markSceneLeaving(scene) {
  leaving.add(scene.id);
  setTimeout(() => leaving.delete(scene.id), 10000);
}

/** Whether a delete of this scene (an id) is on its way from this client. */
export const isSceneLeaving = (sceneId) => leaving.has(sceneId);
