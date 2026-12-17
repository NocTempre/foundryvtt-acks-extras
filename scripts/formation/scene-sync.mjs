/* global game, CONST, foundry */
import { FLAG_PARTY_SIGHT, FLAG_PARTY_SIZE, MODULE_ID } from "./constants.mjs";
import { deployedTokens, isMemberDeployed } from "./deployment.mjs";
import { getFormation, getFormations, getMemberActor, getPartyActor, getPartyToken, partyTokenShape, patchFormation } from "./formation-model.mjs";
import { FLAG_FOOTPRINT_LOCK } from "../battlemap/constants.mjs";
import { ensureMapSession } from "./map-items.mjs";
import { syncMapperKits } from "./mapper-kit.mjs";
import { measureModeFor } from "./mapper-logic.mjs";
import { mappingNeedsLight, mappingOf } from "./mapping.mjs";
import { MEASURE_FLAG, MEASURE_OVERRIDE_FLAG, measureOverrideOf } from "./measure-fuzz.mjs";
import { VISION_MODES, senseFiguresKnown, senseProfile } from "../lib/senses.mjs";
import { lightFiguresKnown } from "../lib/light.mjs";
import { SETTING_MANAGE_VISION, applyTokenLight, applyTokenVision, syncTokenFromActor, visionClaimed } from "../lib/token-sync.mjs";
import { uniform } from "../lib/dice-random.mjs";
import { isPrimaryGM, unset } from "../lib/util.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { columnSpacingKnown } from "./column.mjs";
import { isSceneLeaving, isTokenLeaving } from "./scene-leaving.mjs";

/**
 * Keeps the world in step with formation state (runs on the primary GM client
 * after every formation change):
 *
 * - **Fog of war ↔ the mapper.** Fog exploration (`scene.fog.mode`) stays on only while a formation on the
 *   scene is mapping (`mapping.mjs`): a Mapper who can work, lit where they
 *   stand when the light requirement is on (RR ch. 6). Otherwise the fog is
 *   fully DISABLED, so no map memory accumulates. The scene's original mode is
 *   remembered in a flag and restored when no formation remains.
 *
 * - **Measurement ↔ the mapper.** The scene's measurement flag (`measure-fuzz.mjs`)
 *   follows the same verdict, above the fog switch.
 *
 * - **Party token light: none of its own.** A member's light shines from
 *   that member's place in the column (`column-light.mjs`); a light the Judge
 *   set on the party token by hand stays.
 *
 * - **The mapper's hands.** A member holding the Mapper role carries the
 *   system's Vulnerable condition until the kit is stashed (`mapper-kit.mjs`);
 *   it runs with fog management off.
 *
 * - **Party actor ownership ← member ownership.** Every player who owns a
 *   member of the formation gets owner rights on the party actor.
 */

/**
 * Is this formation mapping now? Its verdict (`mappingOf`): a mapper who can
 * work, lit where they stand, with no fight and no hurry.
 */
function canMap(formation) {
  return mappingOf(formation).mapping;
}

/* -------------------------------------------- */
/*  Fog exploration mode                        */
/* -------------------------------------------- */

const readFogValue = (scene) => scene.fog.mode;

const fogIsEnabled = (value) => value !== CONST.FOG_EXPLORATION_MODES.DISABLED;

/** Whisper the fog closing or reopening to the GMs. */
async function announceFog(sceneName, restored) {
  await postToJudges({
    content: `<div class="acks-formation-card"><em>${foundry.utils.escapeHTML(
      game.i18n.format(restored ? "ACKS-FORMATION.chat.fogRestored" : "ACKS-FORMATION.chat.fogLost", { scene: sceneName }),
    )}</em></div>`,
  });
}

async function syncSceneFog(scene, formationsOnScene) {
  const desired = formationsOnScene.some(canMap);
  // An active map session forces SHARED exploration: all members contribute
  // to, and see, one union that the session archives into the Map item.
  const sessionActive = formationsOnScene.some((f) => f.mapSession?.sceneId === scene.id);
  const original = scene.getFlag(MODULE_ID, "fogOriginal");
  const current = readFogValue(scene);

  // If the GM deliberately runs the scene without fog, don't force it on —
  // unless they explicitly started a map session here.
  if (original === undefined && !fogIsEnabled(current) && !sessionActive) return;

  const modes = CONST.FOG_EXPLORATION_MODES;
  let target;
  if (!desired) target = modes.DISABLED;
  else if (sessionActive) target = modes.SHARED;
  else {
    const restore = original !== undefined ? original : current;
    target = fogIsEnabled(restore) ? restore : modes.INDIVIDUAL;
  }
  if (current === target) return;

  // The pre-management value is remembered in the write that first changes it.
  const remember = original === undefined ? { [`flags.${MODULE_ID}.fogOriginal`]: current } : {};
  await scene.update({ ...remember, "fog.mode": target });
  if (fogIsEnabled(current) !== fogIsEnabled(target)) await announceFog(scene.name, fogIsEnabled(target));
}

/**
 * Maintain the measurement-fuzz flag read by the wrapped rulers: exact with a
 * proficient mapper who is mapping, ~fuzzed with an unproficient one, "?" when
 * no party on the scene is mapping (`measureModeFor`). Combat is round-scale
 * and tactical, so measurement stays exact during it. The Judge's own word on
 * the scene (`measureOverrideOf`) outranks both, a fight included.
 */
async function syncMeasureFlag(scene, formationsOnScene) {
  const current = scene.getFlag(MODULE_ID, MEASURE_FLAG);
  if (!game.settings.get(MODULE_ID, "fuzzMeasurement")) {
    if (current) await scene.unsetFlag(MODULE_ID, MEASURE_FLAG);
    return;
  }
  const mode = measureModeFor(formationsOnScene.map(mappingOf), {
    combat: formationsOnScene.some((f) => f.combat?.active),
    override: measureOverrideOf(scene),
  });
  // The hidden error factor is rolled once per scene and kept.
  const factor = current?.factor ?? Math.round((0.8 + uniform() * 0.45) * 100) / 100;
  if (current?.mode === mode && current?.factor === factor) return;
  await scene.setFlag(MODULE_ID, MEASURE_FLAG, { mode, factor });
}

/**
 * Run `fn` against a scene only while the world still holds it and its delete
 * is not on its way, resolved at call time because the caller awaits between
 * steps. The check is made once, on entry, so `fn` writes the scene in one
 * request: a delete requested while a first write is out reaches the server
 * ahead of a second.
 */
function withLiveScene(sceneId, fn) {
  const scene = isSceneLeaving(sceneId) ? null : game.scenes.get(sceneId);
  return scene ? fn(scene) : null;
}

/** The party's token, or null while a delete of it or of its scene is on its way: what a token step writes to. */
const livePartyToken = (formation) => (isTokenLeaving(formation.tokenId, formation.sceneId) ? null : getPartyToken(formation));

async function releaseMeasureFlag(scene) {
  const held = [MEASURE_FLAG, MEASURE_OVERRIDE_FLAG].filter((key) => scene.getFlag(MODULE_ID, key) !== undefined);
  if (held.length) await scene.update(Object.fromEntries(held.map((key) => [`flags.${MODULE_ID}.${key}`, unset()])));
}

async function releaseSceneFog(scene) {
  const original = scene.getFlag(MODULE_ID, "fogOriginal");
  if (original === undefined) return;
  await scene.update({ "fog.mode": original, [`flags.${MODULE_ID}.fogOriginal`]: unset() });
}

/* -------------------------------------------- */
/*  Party actor ownership                       */
/* -------------------------------------------- */

/**
 * Grant owner rights on the party actor to every player who owns one of the
 * member actors: while their character rides inside the formation, they see
 * through the party token (vision needs OBSERVER+) and may move it.
 */
async function syncPartyActorOwnership(formation) {
  const partyActor = getPartyActor(formation);
  if (!partyActor) return;
  const LEVELS = CONST.DOCUMENT_OWNERSHIP_LEVELS;

  const desired = {
    default: game.settings.get(MODULE_ID, "playersMoveParty") ? LEVELS.OWNER : LEVELS.NONE,
  };
  const memberActors = formation.members.map((m) => getMemberActor(m)).filter(Boolean);
  for (const user of game.users) {
    if (user.isGM) continue;
    const level = Math.max(0, ...memberActors.map((a) => a.getUserLevel(user) ?? 0));
    if (level >= LEVELS.OWNER) desired[user.id] = LEVELS.OWNER;
  }

  // Compare against current explicit ownership before writing.
  const current = partyActor.ownership ?? {};
  const keys = new Set([...Object.keys(current), ...Object.keys(desired)]);
  let dirty = false;
  for (const key of keys) {
    if ((current[key] ?? LEVELS.NONE) !== (desired[key] ?? LEVELS.NONE)) {
      dirty = true;
      break;
    }
  }
  if (dirty) await partyActor.update({ ownership: desired }, { diff: false, recursive: false });
}

/**
 * The party token sheds no light of the module's: each bearer's light shines
 * from their cell in the column (`column-light.mjs`). Writing 0/0 through
 * `applyTokenLight` clears a light the module wrote and leaves one the Judge
 * set by hand, which the `managedLight` flag tells apart.
 */
async function syncPartyTokenLight(formation) {
  const token = livePartyToken(formation);
  if (!token) return;
  await applyTokenLight(token, { bright: 0, dim: 0 });
}

/**
 * The party token sees as well as its best-sighted member: a party with a
 * lightless-vision member is not blind merely because it rides in one token.
 * A blinded member lends nothing and takes nothing from the rest. Members who have left the token do not lend it their eyes.
 */
async function syncPartyTokenVision(formation) {
  const token = livePartyToken(formation);
  if (!token) return;
  // A party token sees, whatever the vision setting: the first sync to read one
  // neither it nor the vision pass has claimed switches its sight on and stamps
  // it; sight a hand turns off after that stays off.
  if (!token.getFlag(MODULE_ID, FLAG_PARTY_SIGHT) && !visionClaimed(token)) {
    await token.update({
      ...(token.sight?.enabled ? {} : { "sight.enabled": true }),
      [`flags.${MODULE_ID}.${FLAG_PARTY_SIGHT}`]: true,
    });
  }
  // Written directly, not through syncTokenFromActor (the party actor has no
  // senses), so the vision-pass switch is honoured here.
  if (!game.settings.get(MODULE_ID, SETTING_MANAGE_VISION)) return;
  // A sense reach not yet known reads as a blank, and the party would be written sightless; the figure's setting hook sweeps again once it lands.
  if (!senseFiguresKnown()) return;
  let best = { seesInDark: false, sightRange: 0, visionMode: VISION_MODES.BASIC };
  for (const member of formation.members) {
    if (!member?.actorId || member.blank || isDeployed(formation, member.actorId)) continue;
    const actor = getMemberActor(member);
    if (!actor) continue;
    const profile = senseProfile(actor);
    // A blinded member lends no eyes, and its touch must not outrank a sighted member's.
    if (profile.blinded) continue;
    if (profile.sightRange > best.sightRange) best = profile;
  }
  // Asked again: the claim above may have been a write of its own.
  if (livePartyToken(formation)) await applyTokenVision(token, best);
}

/** Is the member holding this actor currently out of the party token? */
function isDeployed(formation, actorId) {
  if (!actorId) return false;
  return formation.members.some((m) => m?.actorId === actorId && isMemberDeployed(m));
}

/**
 * A member out of the party token is synced from their actor like any
 * standalone creature's token, except that `bearerLights` finds their light in
 * the formation's record. A member out as a STACK is synced body by body, each
 * on its own token over its own actor.
 */
async function syncDeployedMemberTokens(formation) {
  const scene = getPartyToken(formation)?.parent ?? game.scenes.get(formation.sceneId);
  if (!scene) return;
  for (const member of formation.members) {
    if (!isMemberDeployed(member)) continue;
    for (const token of deployedTokens(member, scene)) {
      if (!isTokenLeaving(token.id, scene.id)) await syncTokenFromActor(token);
    }
  }
}

/**
 * Marks a token update as the party token's own RESIZE, so the movement hook
 * knows the party turned rather than walked: a size change holding the centre
 * still moves the top-left corner the hook's consumers measure from.
 */
export const RESIZE_OPTION = `${MODULE_ID}.partyResize`;

/** How long a resize waits for the party's step to finish, in ms. */
const STEP_WAIT_MS = 4000;

/**
 * Wait for a token's movement animation, but never longer than `STEP_WAIT_MS`:
 * a Region behaviour can pause movement indefinitely, leaving the animation
 * promise pending, and the sweep's other steps queue behind this one. A
 * rejected animation counts as settled.
 */
export function stepFinished(token) {
  const animation = token?.object?.movementAnimationPromise;
  if (!animation) return Promise.resolve();
  return Promise.race([
    Promise.resolve(animation).catch(() => null),
    new Promise((resolve) => setTimeout(resolve, STEP_WAIT_MS)),
  ]);
}

/** Whether two token sizes are the same size. */
function sameSize(a, b) {
  return Math.abs(Number(a?.width) - Number(b?.width)) < 1e-6 && Math.abs(Number(a?.height) - Number(b?.height)) < 1e-6;
}

/**
 * The size this party token should be written to, or null to leave it alone.
 *
 * - The footprint lock means never resize, in every shape.
 * - `order`: the token is the one-cell head of the drawn column, and the
 *   module owns its size, so a hand resize goes back.
 * - `fixed`: the size is the Judge's. A token still at the size the module
 *   last stamped goes to one cell once; one whose size changed since the stamp
 *   is never written. A token with no stamp counts as the module's.
 *
 * Exported for the offline suite. Pure over its arguments.
 * @param {{width: number, height: number}} size the token's stored size
 * @param {{width: number, height: number}|null|undefined} stamp `FLAG_PARTY_SIZE`
 * @param {object} opts
 * @param {string} opts.shape a `PARTY_TOKEN_SHAPES` entry
 * @param {boolean} [opts.locked] the token carries the footprint lock
 * @returns {{width: number, height: number}|null}
 */
export function partySizeTarget(size, stamp, { shape, locked = false }) {
  if (locked) return null;
  const head = { width: 1, height: 1 };
  if (shape === "fixed" && stamp && !sameSize(size, stamp)) return null;
  return sameSize(size, head) ? null : head;
}

/**
 * Size the party token for its shape (`partySizeTarget`). Generic tokens are
 * sized by battlemap/token-scale.mjs; the party token is its one exemption and
 * is sized here only.
 */
export async function syncPartyTokenSize(formation) {
  if (!livePartyToken(formation)) return;

  // `animate: false` calls `stopAnimation`, so a size write issued mid-move
  // would cancel the move: wait out the step first.
  await stepFinished(getPartyToken(formation));

  const token = livePartyToken(formation);
  if (!token) return;
  const stored = token._source ?? token;
  const stamp = token.getFlag(MODULE_ID, FLAG_PARTY_SIZE);
  const target = partySizeTarget(stored, stamp, {
    shape: partyTokenShape(formation),
    locked: Boolean(token.getFlag(MODULE_ID, FLAG_FOOTPRINT_LOCK)),
  });
  if (!target) {
    // Claim a one-cell token with no stamp, so a Judge's later resize reads as theirs.
    if (!stamp && sameSize(stored, { width: 1, height: 1 })) {
      await token.update({ [`flags.${MODULE_ID}.${FLAG_PARTY_SIZE}`]: { width: 1, height: 1 } });
    }
    return;
  }
  const { width, height } = target;

  const before = { x: token.x, y: token.y };
  // `resize`, never `update({width, height})`: width and height are MOVEMENT
  // fields, so a raw write anchors by the top-left corner and is measured and
  // wall-constrained like a walk; `resize` holds the centre still and carries
  // `ignoreWalls`/`ignoreCost`. Never animate a size write.
  await token.resize({ width, height }, { animate: false, [RESIZE_OPTION]: true });
  await token.update({ [`flags.${MODULE_ID}.${FLAG_PARTY_SIZE}`]: { width, height } });

  // The clock measures from the top-left corner, which holding the centre still
  // moves: re-baseline it.
  if (token.x === before.x && token.y === before.y) return;
  await patchFormation(formation.id, (record) => {
    if (!record.clock?.lastPosition) return false;
    record.clock.lastPosition = { x: token.x, y: token.y };
  });
}

/** The sweep in flight, and whether another was asked for while it ran. */
let inFlight = null;
let repeat = false;

/**
 * Reconcile fog and token light everywhere. Cheap when nothing changed (every
 * write is compared first), so it is safe to call after each formation update.
 *
 * Sweeps are COALESCED, never concurrent: a request arriving mid-sweep is
 * absorbed and replayed once at the end, so a caller still awaits a sweep that
 * saw its own change. See docs/formation/DECISIONS.md, "2026-08-20 — Environment sweeps coalesce, and a vanished target is not a fault".
 * Reads no rules document: the column's frontage is the figure the party actor
 * stores (`at-rest.mjs`), so a sweep at ready loads no table. A party whose
 * figure is not known (`columnSpacingKnown`) is left out, since fog, light and
 * vision written from an unspaced column would stand until the next sweep; the
 * actor's own update hook sweeps again when the figure is stored.
 */
export async function syncEnvironments() {
  if (inFlight) {
    repeat = true;
    return inFlight;
  }
  inFlight = (async () => {
    try {
      do {
        repeat = false;
        await runEnvironmentSync();
      } while (repeat);
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

async function runEnvironmentSync() {
  if (!game.user.isGM) return;
  const formations = Object.values(getFormations()).filter((formation) => columnSpacingKnown(formation));

  /**
   * Run one sweep step, fault-isolated: a failing step costs only itself. See
   * docs/formation/DECISIONS.md, "Every sync step is fault-isolated".
   */
  const step = async (label, fn, survives) => {
    try {
      await fn();
    } catch (error) {
      // A write that lost a race with a delete is not a fault; whether the
      // TARGET is still here is asked, never the error's wording. See
      // docs/formation/DECISIONS.md, "2026-08-20 — Environment sweeps coalesce, and a vanished target is not a fault".
      if (survives && !survives()) {
        console.debug(`${MODULE_ID} | environment sync step "${label}" skipped: its target was deleted mid-sweep`);
        return;
      }
      console.error(`${MODULE_ID} | environment sync step "${label}" failed`, error);
    }
  };

  // Unconditional: it only clears a light the module wrote.
  for (const formation of formations) {
    await step("token light", () => syncPartyTokenLight(formation), () => Boolean(livePartyToken(formation)));
  }

  for (const formation of formations) {
    await step("party ownership", () => syncPartyActorOwnership(formation), () => Boolean(getPartyActor(formation)));
    await step("token size", () => syncPartyTokenSize(formation), () => Boolean(livePartyToken(formation)));
    await step("party vision", () => syncPartyTokenVision(formation), () => Boolean(livePartyToken(formation)));
    await step("member tokens", () => syncDeployedMemberTokens(formation), () => Boolean(getPartyActor(formation)));
  }

  // The mapper's hands (RR ch. 6): above the fog switch. The primary GM alone
  // writes it, so two seats never race the same effect.
  await step("mapper kit", () => (isPrimaryGM() ? syncMapperKits(formations) : null));

  const byScene = new Map();
  for (const formation of formations) {
    if (!formation.sceneId || !formation.members.length) continue;
    if (!byScene.has(formation.sceneId)) byScene.set(formation.sceneId, []);
    byScene.get(formation.sceneId).push(formation);
  }

  // Measurement answers to the mapping verdict, so it too stands above the fog
  // switch; a scene the formations have left lets go of it here. Ids, not held
  // documents: the scene is re-resolved per step, since a scene deleted
  // mid-sweep still reads its flags and only the write fails.
  // The mapping verdict reads a flame's reach, and a reach not yet known reads as a lit flame, so measurement, fog and a map session wait until the light figure is known (its setting hook sweeps again).
  const lightPending = mappingNeedsLight() && !lightFiguresKnown();
  for (const [sceneId, group] of byScene) {
    if (!game.scenes.has(sceneId) || lightPending) continue;
    await step("measurement", () => withLiveScene(sceneId, (scene) => syncMeasureFlag(scene, group)), () => game.scenes.has(sceneId));
  }
  for (const sceneId of [...game.scenes].map((s) => s.id)) {
    if (byScene.has(sceneId)) continue;
    await step("release measurement", () => withLiveScene(sceneId, releaseMeasureFlag), () => game.scenes.has(sceneId));
  }

  if (!game.settings.get(MODULE_ID, "manageFog")) return;

  for (const [sceneId, group] of byScene) {
    if (!game.scenes.has(sceneId) || lightPending) continue;
    await step("scene fog", () => withLiveScene(sceneId, (scene) => syncSceneFog(scene, group)), () => game.scenes.has(sceneId));
    // Assigning a Mapper IS "start mapping": open a session automatically.
    for (const held of group) {
      // The held copy can predate a fight that began mid-sweep: read the record as it stands.
      const formation = getFormation(held.id) ?? held;
      if (canMap(formation) && !formation.mapSession) {
        try {
          await ensureMapSession(formation);
        } catch (error) {
          console.error(`${MODULE_ID} | auto map session failed`, error);
        }
      }
    }
  }

  // Scenes we managed previously but that no longer host a formation.
  for (const sceneId of [...game.scenes].map((s) => s.id)) {
    if (byScene.has(sceneId)) continue;
    if (game.scenes.get(sceneId)?.getFlag(MODULE_ID, "fogOriginal") !== undefined) {
      await step("release fog", () => withLiveScene(sceneId, releaseSceneFog), () => game.scenes.has(sceneId));
    }
  }
}
