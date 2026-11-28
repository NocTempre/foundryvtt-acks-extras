/**
 * A lair: a place that is the lair of one library monster. The place carries
 * `flags["acks-extras"].lair` (`{of, group, noted}`), which only this file writes:
 * `of` is the monster's cookbook id, `group` the encounter group the lair rolled
 * (once), `noted` the reason the Judges were last told nothing could be rolled.
 */
import { MODULE_ID, LAIR_LANG_PREFIX } from "./constants.mjs";
import { byCookbookIdAsync } from "./library.mjs";
import { citeOf, countTip, makeEncounter, rollEncounter } from "./group-encounter.mjs";
import { LAIR_KEY, NOT_IMPORTED, isShelved, lairOf, planLair } from "./lair-logic.mjs";
import { occupantRow } from "./place.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { docOf, escape as esc, makeLoc } from "./util.mjs";

export { LAIR_KEY, isShelved, lairData, lairForCopy, lairOf, planLair } from "./lair-logic.mjs";

const loc = makeLoc(LAIR_LANG_PREFIX);

/** The line a lair rolls on unless the caller names another: the wilderness line. */
const DEFAULT_CONTEXT = "wilderness";

/**
 * The library's own actor of the monster a place is the lair of, or null where
 * it is not imported.
 * @param {object} place
 * @returns {Promise<Actor|null>}
 */
export async function lairMonster(place) {
  const of = lairOf(place)?.of;
  if (!of) return null;
  return byCookbookIdAsync("Actor", of, { original: true });
}

/** The words for a refusal: why a lair made no group, "" for a monster that is not imported. */
export function lairWhy(reason, { count = "", unit = "" } = {}) {
  if (reason === NOT_IMPORTED) return "";
  return loc(`why.${reason}`, { count, unit });
}

/**
 * The page a monster that is not imported prints on, from the importer's cookbook:
 * "" before the importer has loaded, with no importer, or for an id it does not know.
 * Read through the importer's api, since lib never imports the importer.
 */
function monsterPage(of) {
  try {
    return String(globalThis.acksExtras?.importer?.cookbookCite?.(of) ?? "");
  } catch {
    return "";
  }
}

/** The group a lair holds, or null where it holds none or the Judge deleted it. */
const heldGroup = (lair) => (lair?.group ? docOf(lair.group) : null);

/**
 * Tell the Judges once why a lair made nothing, where the reason has words; the reason is written before the post.
 */
async function note(place, lair, refusal) {
  if (lair.noted === refusal.reason) return;
  await place.update({ [`flags.${MODULE_ID}.${LAIR_KEY}.noted`]: refusal.reason });
  const why = lairWhy(refusal.reason, refusal);
  if (!why) return;
  await postToJudges({
    content: `<p>${esc(loc("noted", { place: place.name, why }))}</p>`,
    speaker: { alias: loc("speaker") },
  });
}

/** One roll of one lair; `rollLair` queues these per place. */
async function rollOnce(place, { context }) {
  const lair = lairOf(place);
  if (!lair) return { ok: false, reason: "notLair" };
  if (isShelved(place)) return { ok: false, reason: "shelved", text: lairWhy("shelved") };
  const held = heldGroup(lair);
  if (held) return { ok: false, reason: "rolled", group: held, text: lairWhy("rolled") };

  const monster = await lairMonster(place);
  const plan = planLair(monster, context);
  if (!plan.ok) {
    await note(place, lair, plan);
    return { ok: false, reason: plan.reason, text: lairWhy(plan.reason, plan) };
  }

  const group = await makeEncounter(monster);
  const stackKey = group?.system?.stacks?.[0]?.key;
  const rolled = stackKey ? await rollEncounter(group, stackKey, { context, state: "lair" }) : { ok: false, reason: "made" };
  if (!rolled.ok) {
    // A group that rolled nothing is not left behind to answer for a lair.
    await group?.delete?.();
    const reason = rolled.reason === "side" ? "invalid" : "failed";
    await note(place, lair, { reason });
    return { ok: false, reason, text: lairWhy(reason) };
  }

  // The previous group's row stays on the roster after the Judge deleted it; it goes with the new row's write.
  const kept = (place.system?.roster ?? [])
    .map((row) => row.toObject?.() ?? row)
    .filter((row) => row.uuid !== lair.group && row.uuid !== group.uuid);
  await place.update({
    "system.roster": [...kept, occupantRow(group, { hidden: true })],
    [`flags.${MODULE_ID}.${LAIR_KEY}.group`]: group.uuid,
    [`flags.${MODULE_ID}.${LAIR_KEY}.noted`]: "",
  });
  return { ok: true, group, total: rolled.total };
}

/** The tail of each place's rolls, which run one at a time. */
const queues = new Map();

/**
 * Roll a lair's encounter once. Refused on a compendium place and where the place
 * already holds a group that still exists; calls for one place run one at a time.
 * The caller is a GM's window, since the place and the group are world documents.
 *
 * @param {Actor} place the lair
 * @param {object} [options]
 * @param {"dungeon"|"wilderness"} [options.context] the encounter line
 * @returns {Promise<{ok: boolean, reason?: string, text?: string, group?: Actor, total?: number}>}
 */
export function rollLair(place, { context = DEFAULT_CONTEXT } = {}) {
  const key = place?.uuid ?? "";
  const run = (queues.get(key) ?? Promise.resolve()).then(() => rollOnce(place, { context }));
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return run;
}

/**
 * What the location sheet shows of a lair: its monster, its group with its count,
 * whether the place is shelved, and whether a Roll would do anything and why not.
 * `monsterCite` is the page the monster prints on, read only while the monster is
 * not imported ("" otherwise, and where the cookbook does not know it). Null for a
 * place that is no lair.
 * @param {Actor} place
 * @param {{context?: "dungeon"|"wilderness"}} [options]
 */
export async function lairState(place, { context = DEFAULT_CONTEXT } = {}) {
  const lair = lairOf(place);
  if (!lair) return null;
  const monster = await lairMonster(place);
  const held = heldGroup(lair);
  const plan = planLair(monster, context);
  const shelved = isShelved(place);
  const stack = held?.system?.stacks?.[0];
  return {
    monster: monster ? { uuid: monster.uuid, name: monster.name, cite: citeOf(monster) } : null,
    monsterCite: monster ? "" : monsterPage(lair.of),
    group: held ? { uuid: held.uuid, name: held.name, total: stack?.rolled?.total ?? null, tip: stack ? countTip(stack, monster) : "" } : null,
    shelved,
    canRoll: plan.ok && !held && !shelved,
    why: shelved ? lairWhy("shelved") : held ? lairWhy("rolled") : plan.ok ? "" : lairWhy(plan.reason, plan),
  };
}
