// @ts-check
/* global game, foundry, Hooks */
/**
 * A group's token in a fight. Adding it to a combat sends out every body its stacks
 * hold, as a row dragged onto the map does, gives each body its own combatant, drops
 * the group's own and hides the token; ending the combat recalls the bodies and puts
 * the token back. Adding the token again while it fights gathers them early. See
 * docs/lib/GROUPS.md, "In a fight".
 *
 * Only the primary GM acts, since a deploy places tokens and a recall writes the
 * group. Each gang among the bodies, a group of two or more, is then grouped for
 * initiative by the system's own tracker call, `groupGangs`; a group inside the one
 * that joined, already in the combat, fights as one of its gangs. `deploy` and `recall` arrive as arguments to `registerGroupCombat`, so this
 * file imports nothing from group.mjs, which registers it.
 *
 * A party's group is left to the party: lib cannot import the formation, so the
 * party token's flag and the formation setting are read here by key.
 */
import { GROUP_LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { MEMBER_FLAG, deployedTree, gangPartition, groupTree, isGroupActor } from "./group-logic.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { isPrimaryGM, makeLoc, unset } from "./util.mjs";
import { noticeOnce, tokenlessNames } from "./patches/tokenless-combat.mjs";
import { serialLane } from "./lanes.mjs";
import { isRecord } from "./sheet-rows.mjs";

const loc = makeLoc(GROUP_LANG_PREFIX);

/**
 * The flag a group token carries while its bodies fight: `{combatId, wasHidden}`,
 * the combat that sent them out and whether the Judge had hidden the token before.
 */
export const COMBAT_FLAG = "groupCombat";

/** The flag the formation's party token carries (formation/constants.mjs, `FLAG_FORMATION_ID`). */
const PARTY_TOKEN_FLAG = "formationId";

/** The world setting holding the formations' records (formation/constants.mjs, `SETTING_FORMATIONS`). */
const FORMATIONS_SETTING = "formations";

/** The bodies a deploy lays out abreast before it starts a new rank. */
const ABREAST = 5;

/** How often, in ms, `groupGangs` reads the stored list, and how long it waits for a group to appear there. */
const POLL_INTERVAL = 10;
const POLL_TIMEOUT = 3000;

/** @typedef {{key: string, size?: {current?: number} | null}} StackRow */
/** @typedef {{id: string | null, uuid: string | null, name: string, type: string, system: {stacks?: StackRow[] | null}}} GroupDoc a group actor, as far as this file reads it */
/** @typedef {Combat.Implementation & {manageGroup?: (tokens: TokenDocument[]) => unknown}} GroupCombat a combat, with the system's tracker call */
/** @typedef {(group: GroupDoc, scene: Scene.Implementation, options: {stackKey: string, count: number, place: (index: number) => {x: number, y: number}}) => Promise<unknown[]>} Deploy */
/** @typedef {(group: GroupDoc, options: {scene: Scene.Implementation}) => Promise<unknown>} Recall */
/** @typedef {{combatId: string | null, wasHidden: boolean}} Fight what the combat flag records */

/**
 * Whether an actor is a group; the type test only.
 * @param {unknown} actor
 * @returns {actor is GroupDoc}
 */
const isGroup = (actor) => isGroupActor(actor);

/**
 * The flag a group token carries while its bodies fight, or null.
 * @param {{getFlag(scope: string, key: string): unknown}} token
 * @returns {Fight | null}
 */
function fightOf(token) {
  const flag = token.getFlag(MODULE_ID, COMBAT_FLAG);
  if (!isRecord(flag)) return null;
  const { combatId, wasHidden } = flag;
  return { combatId: typeof combatId === "string" ? combatId : null, wasHidden: Boolean(wasHidden) };
}

/**
 * Whether a combat is running in this world.
 * @param {string | null | undefined} id
 * @returns {boolean}
 */
const combatExists = (id) => typeof id === "string" && game.combats.has(id);

/**
 * Does a party own this group? Its own token is the party's, and an actor a
 * formation records as a member is deployed and fought by that formation.
 * @param {TokenDocument.Implementation} token
 * @param {{id: string | null}} group
 * @returns {boolean}
 */
function belongsToParty(token, group) {
  if (token.getFlag(MODULE_ID, PARTY_TOKEN_FLAG)) return true;
  if (!settingStore().settings.has(`${MODULE_ID}.${FORMATIONS_SETTING}`)) return false;
  /** @type {unknown} */
  const formations = settingStore().get(MODULE_ID, FORMATIONS_SETTING) ?? {};
  if (!isRecord(formations)) return false;
  return Object.values(formations).some((f) => {
    const members = isRecord(f) ? f["members"] : undefined;
    return Array.isArray(members) && members.some((m) => isRecord(m) && m["actorId"] === group.id);
  });
}

/**
 * The world's settings as this file reads them: the module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown, settings: {has: (key: string) => boolean}}}
 */
function settingStore() {
  return /** @type {ReturnType<typeof settingStore>} */ (/** @type {unknown} */ (game.settings));
}

/**
 * One whispered line to the GMs, spoken by the group.
 * @param {{name: string}} group
 * @param {string} text
 * @returns {Promise<void>}
 */
export async function whisperJudges(group, text) {
  await postToJudges({
    content: `<p><em>${foundry.utils.escapeHTML(text)}</em></p>`,
    speaker: { alias: group.name },
  });
}

/**
 * The token's write that ends its fight: back to the visibility it had, flag gone.
 * @param {Fight} fight
 * @returns {Record<string, unknown>}
 */
const released = (fight) => ({ hidden: fight.wasHidden, [`flags.${MODULE_ID}.${COMBAT_FLAG}`]: unset() });

/**
 * Put every body the group's stacks hold, and every body of every group inside
 * it, on the group token's scene, from the token's square, five abreast and one
 * stack after another. A body already out stays where it stands.
 * @param {TokenDocument.Implementation} token
 * @param {GroupDoc} group
 * @param {Deploy} deploy
 * @returns {Promise<number>} how many bodies were placed
 */
async function placeBodies(token, group, deploy) {
  const scene = /** @type {Scene.Implementation} */ (token.parent);
  const step = scene.grid.size;
  /**
   * @param {number} i
   * @returns {{x: number, y: number}}
   */
  const spot = (i) => ({ x: token.x + (i % ABREAST) * step, y: token.y + Math.floor(i / ABREAST) * step });
  let placed = 0;
  for (const owner of groupTree(group).filter(isGroup)) {
    const keys = (owner.system.stacks ?? []).filter((s) => (s.size?.current ?? 0) > 0).map((s) => s.key);
    for (const stackKey of keys) {
      const first = placed;
      const made = await deploy(owner, scene, { stackKey, count: Infinity, place: (k) => spot(first + k) });
      placed += made.length;
    }
  }
  return placed;
}

/**
 * The group token joined a combat that none of its bodies fight in: send them all
 * out, one combatant each, and take the group's own combatant and the token off the
 * field. The token is flagged before the combatants exist, so a failure part way
 * still leaves the combat's end something to gather the bodies by.
 * @param {Combatant.Implementation} combatant
 * @param {TokenDocument.Implementation} token
 * @param {GroupDoc} group
 * @param {Deploy} deploy
 * @returns {Promise<void>}
 */
async function sendOut(combatant, token, group, deploy) {
  const combat = /** @type {GroupCombat} */ (combatant.parent);
  const scene = /** @type {Scene.Implementation} */ (token.parent);
  await placeBodies(token, group, deploy);
  const bodies = deployedTree(group, [scene]);
  if (!bodies.length) {
    await whisperJudges(group, loc("combat.nothing", { name: group.name }));
    return;
  }

  await token.update({
    hidden: true,
    flags: { [MODULE_ID]: { [COMBAT_FLAG]: { combatId: combat.id, wasHidden: token.hidden } } },
  });
  const fighting = new Set([...combat.combatants].map((c) => c.tokenId));
  const created = bodies
    .filter((b) => !fighting.has(b.id))
    .map((b) => ({ tokenId: b.id, actorId: b.actorId, sceneId: scene.id, hidden: combatant.hidden }));
  if (created.length) await combat.createEmbeddedDocuments("Combatant", created);
  if (combatant.id !== null && combat.combatants.has(combatant.id)) await combatant.delete();
  await absorbNested(combat, group, deploy);
  await groupGangs(combat, group, deployedTree(group, [scene]));
}

/**
 * A group inside the one that joined whose own token is a combatant here fights as one
 * of the joining group's gangs: it goes out the way a token added to the combat does,
 * which leaves it no entry of its own. A token fighting in another combat is left to
 * it, and so is a party's.
 * @param {GroupCombat} combat
 * @param {GroupDoc} group
 * @param {Deploy} deploy
 * @returns {Promise<void>}
 */
async function absorbNested(combat, group, deploy) {
  const inside = new Set(groupTree(group).slice(1).map((g) => /** @type {GroupDoc} */ (g).uuid));
  if (!inside.size) return;
  const rows = [...combat.combatants].filter((c) => {
    const token = c.token;
    return token !== null && inside.has(token.actor?.uuid ?? null) && !token.getFlag(MODULE_ID, MEMBER_FLAG) && !belongsToParty(token, /** @type {{id: string | null}} */ (token.actor));
  });
  for (const row of rows) {
    const token = /** @type {TokenDocument.Implementation} */ (row.token);
    if (combatExists(fightOf(token)?.combatId)) continue;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- a combatant of the combat's own collection; the rule reads its type as no constructor's
    await sendOut(row, token, /** @type {GroupDoc} */ (token.actor), deploy);
  }
}

/**
 * The groups the system's tracker holds for `combat`; a plain read, since the namespace is the system's.
 * @param {GroupCombat} combat
 * @returns {unknown[]}
 */
function storedGroups(combat) {
  /** @type {unknown} */
  const flags = combat.flags;
  const acks = isRecord(flags) ? flags["acks"] : undefined;
  const groups = isRecord(acks) ? acks["groups"] : undefined;
  return Array.isArray(groups) ? groups : [];
}

/**
 * Does the stored list hold a group of exactly these token ids?
 * @param {GroupCombat} combat
 * @param {(string | null)[]} ids
 * @returns {boolean}
 */
function holdsGroup(combat, ids) {
  return storedGroups(combat).some((g) => {
    const tokens = isRecord(g) ? g["tokens"] : undefined;
    return Array.isArray(tokens) && tokens.length === ids.length && ids.every((id) => tokens.includes(id));
  });
}

/**
 * Poll `test` every `interval` ms until it holds or `timeout` ms pass; says whether it held.
 * @param {() => boolean} test
 * @param {{interval: number, timeout: number}} timing
 * @returns {Promise<boolean>}
 */
async function until(test, { interval, timeout }) {
  const end = Date.now() + timeout;
  while (!test()) {
    if (Date.now() >= end) return false;
    await new Promise((resolve) => {
      setTimeout(resolve, interval);
    });
  }
  return true;
}

/**
 * Group each gang of a fight for initiative by the system's own call, the one the
 * tracker's group control makes, `combat.manageGroup(tokens)`, once for each group in
 * `group`'s tree that has two bodies fighting. A group the stored list already holds as
 * it is stands untouched, because a call replaces it and clears the roll it carried.
 *
 * Each call is awaited: patches/group-initiative.mjs makes the call return its write, so
 * the next call starts from a list that has the group. The stored list is then read until
 * it holds the group, which passes at once when the write landed and still orders the calls
 * where that patch stands down and the system's call returns nothing. That wait writes
 * nothing. Where the list never holds the group the wait ends at `timeout` and the next
 * gang goes on.
 * @param {GroupCombat} combat
 * @param {GroupDoc} group the group actor whose token joined
 * @param {Iterable<TokenDocument>} bodies the tokens of the group's tree on the scene
 * @param {{interval?: number, timeout?: number}} [options] polling step and limit, in ms
 * @returns {Promise<void>}
 */
export async function groupGangs(combat, group, bodies, { interval = POLL_INTERVAL, timeout = POLL_TIMEOUT } = {}) {
  if (typeof combat.manageGroup !== "function") return;
  // The group control is refused while the combat holds a combatant with no token; the Judge sees its notice once.
  if (tokenlessNames(combat).length) {
    noticeOnce(combat);
    return;
  }
  try {
    const fighting = new Set([...combat.combatants].map((c) => c.tokenId));
    for (const { group: gang, tokens } of gangPartition(group, bodies, /** @type {Set<string>} */ (fighting))) {
      const ids = tokens.map((t) => t.id);
      if (holdsGroup(combat, ids)) continue;
      await combat.manageGroup(tokens);
      if (!(await until(() => holdsGroup(combat, ids), { interval, timeout }))) {
        console.warn(`${MODULE_ID} | the tracker never stored a group for ${/** @type {GroupDoc} */ (gang).name}`);
      }
    }
  } catch (err) {
    console.error(`${MODULE_ID} | grouping a fight's gangs failed`, err);
  }
}

/**
 * The group token joined the combat its bodies already fight in: bring them back.
 * Their combatants leave the combat first, the bodies fold into their stacks and the
 * token is put back. The combatant just added stays, so the group fights as one token.
 * @param {Combatant.Implementation} combatant
 * @param {TokenDocument.Implementation} token
 * @param {GroupDoc} group
 * @param {Recall} recall
 * @param {Fight} fight the token's flag, which names this combat
 * @returns {Promise<void>}
 */
async function gather(combatant, token, group, recall, fight) {
  const combat = /** @type {GroupCombat} */ (combatant.parent);
  const scene = /** @type {Scene.Implementation} */ (token.parent);
  const ids = new Set(deployedTree(group, [scene]).map((b) => b.id));
  const held = [...combat.combatants].filter((c) => ids.has(c.tokenId)).map((c) => c.id);
  if (held.length) await combat.deleteEmbeddedDocuments("Combatant", held);
  await recall(group, { scene });
  await token.update(released(fight));
}

/**
 * A combatant was created: act on it if it is a group's own token. Bodies carry the
 * member flag, a body's actor is no group, and a party's group is the party's.
 * @param {Combatant.Implementation} combatant
 * @param {{deploy: Deploy, recall: Recall}} ops
 * @returns {Promise<void>}
 */
async function onCombatantCreated(combatant, { deploy, recall }) {
  const token = combatant.token;
  const group = token?.actor;
  if (!token || !isGroup(group) || token.getFlag(MODULE_ID, MEMBER_FLAG) || belongsToParty(token, group)) return;

  const fight = fightOf(token);
  if (fight?.combatId === combatant.parent.id) {
    await gather(combatant, token, group, recall, fight);
    return;
  }
  if (combatExists(fight?.combatId)) {
    await combatant.delete();
    await whisperJudges(group, loc("combat.elsewhere", { name: group.name }));
    return;
  }
  await sendOut(combatant, token, group, deploy);
}

/**
 * A combat ended: every group token its flag names recalls its bodies and goes back
 * as it was. A token whose group is gone only loses the flag.
 * @param {Combat.Implementation} combat
 * @param {{recall: Recall}} ops
 * @returns {Promise<void>}
 */
async function onCombatDeleted(combat, { recall }) {
  for (const scene of game.scenes) {
    for (const token of [...scene.tokens]) {
      const fight = fightOf(token);
      if (fight?.combatId !== combat.id) continue;
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment -- a world scene from `game.scenes`; the rule reads its stored type as no constructor's
      if (isGroup(token.actor)) await recall(token.actor, { scene });
      await token.update(released(fight));
    }
  }
}

/** This client's combat work, which runs one at a time. */
const combatLane = serialLane();

/**
 * Install the combat hooks. `ops` carries the lifecycle `deploy` and `recall` of
 * group.mjs. Each runs in turn on the primary GM's window, which the trigger reads
 * once: a deploy, an early gather and an end never overlap.
 * @param {{deploy: Deploy, recall: Recall}} ops
 */
export function registerGroupCombat(ops) {
  /** @param {() => Promise<void>} work */
  const inTurn = (work) => {
    combatLane(work).catch(
      /** @param {unknown} err */
      (err) => {
        console.error(`${MODULE_ID} | group combat failed`, err);
      },
    );
  };
  Hooks.on("createCombatant", (combatant) => {
    if (!isPrimaryGM()) return;
    // A row with no token joining a combat that already holds a group: the Judge sees the combat's one notice.
    const parent = combatant.parent;
    const groups = parent.getFlag("acks", "groups");
    if (!combatant.token && Array.isArray(groups) && groups.length) noticeOnce(parent);
    inTurn(() => onCombatantCreated(combatant, ops));
  });
  Hooks.on("deleteCombat", (combat) => {
    if (isPrimaryGM()) inTurn(() => onCombatDeleted(combat, ops));
  });
}
