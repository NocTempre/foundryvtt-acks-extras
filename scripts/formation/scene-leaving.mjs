/* global setTimeout */
/**
 * The scenes and tokens this client has asked the server to delete. A deleted
 * document stays in its collection until the server answers, and a write sent
 * meanwhile reaches the server after the delete and fails there. A mark goes
 * when the delete is answered and lapses after ten seconds, so a document whose
 * delete was refused is written to again. `preDeleteScene` and
 * `preDeleteToken` set it (`markLeaving`), `deleteToken` takes it off
 * (`unmarkLeaving`: an undone delete brings a token back under its own id);
 * every writer that reaches into a scene or a token it did not delete itself
 * reads it (`isSceneLeaving`, `isTokenLeaving`).
 */

const leaving = new Set();

/** Mark a scene or a token whose delete this client has requested. */
export function markLeaving(doc) {
  leaving.add(doc.id);
  setTimeout(() => leaving.delete(doc.id), 10_000);
}

/** Take the mark off a document whose delete the server has answered. */
export const unmarkLeaving = (doc) => void leaving.delete(doc.id);

/** Whether a delete of this scene (an id) is on its way from this client. */
export const isSceneLeaving = (sceneId) => leaving.has(sceneId);

/** Whether a delete of this token (an id), or of the scene it is on, is on its way from this client. */
export const isTokenLeaving = (tokenId, sceneId) => leaving.has(tokenId) || leaving.has(sceneId);
