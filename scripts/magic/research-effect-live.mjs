// @ts-check
/**
 * Takes a finished project's effect at once: opens its cast on the requester's own client.
 */
import { docOf as resolve } from "../lib/util.mjs";

/** A document of a uuid, loading a compendium's if need be; null for none. */
const resolveAsync = (/** @type {unknown} */ uuid) => (uuid ? fromUuid(/** @type {*} */ (uuid)).catch(() => null) : Promise.resolve(null));

/**
 * Take the effect of a cast ritual at once: the researcher's own spell item (the project's subject where it is theirs, else
 * the one of that name they hold) goes through the ordinary cast with nothing spent (`castFromProject`). Runs on the
 * requester's own client, since the cast opens a dialog there; a cancel answers `{ok: false, reason: "cancelled"}`.
 * @param {{researcher: string, subject: {uuid: string, name: string}}} project
 * @param {Event} [event]  the press, whose right click opens the whole cast window
 */
export async function takeEffectNow(project, event) {
  /** @type {*} */
  const actor = resolve(project.researcher);
  let spell = await resolveAsync(project.subject.uuid);
  if (spell?.parent !== actor) {
    const { foldName } = await import("../lib/spell-sources.mjs");
    spell = [...(actor?.items ?? [])].find((i) => i.type === "spell" && foldName(i.name) === foldName(project.subject.name)) ?? null;
  }
  if (!spell || spell.parent !== actor) return { ok: false, reason: "spellGone" };
  const { castFromProject } = await import("./cast-spell.mjs");
  return castFromProject(/** @type {*} */ (spell), undefined, event);
}
