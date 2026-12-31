/* global game, canvas, Hooks */
/**
 * The one writer of width/height for GENERIC tokens. Formation party tokens
 * are the one exception and belong to formation's scene-sync (identified by
 * their formation flag) — each side skips the other's tokens, so a token
 * never has two size owners.
 */

import { MODULE_ID, FLAG_FOOTPRINT, FLAG_FOOTPRINT_LOCK, FLAG_FRONTAGE, FLAG_SIZE_STAMP } from "./constants.mjs";
import { sceneSetup } from "./scene-setup.mjs";
import { feetFrom, footprintFeet, hasOverride, tokenSpan } from "./footprint.mjs";
import { battlemapSets, refuseQuiet } from "./rules.mjs";
import { sceneFeetPerCell } from "../lib/distance-units.mjs";
import { FLAG_EXTRAS } from "../monsters/constants.mjs";
import { SIZING_TABLES, SQUARE_FEET, frontageOf, sizeSquares } from "../monsters/sizes.mjs";
import { SIZE_DOC } from "../lib/size-bands.mjs";
import { FLAG_FORMATION_ID, PARTY_TYPE } from "../lib/formation-kind.mjs";
import { unset } from "../lib/util.mjs";
import { isMarkerActor } from "../lib/place.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";

const EPSILON = 1e-6;

/** Whether tokens placed on this scene are auto-sized to its scale. */
export function autoScaleEnabled(scene) {
  return sceneSetup(scene).autoScale;
}

/**
 * What a token's body occupies at its scene's scale, and where that figure
 * comes from. Judged is false for the tokens that have no footprint to hold
 * to: a party token (it has no body), a marker's token (it is as big as the
 * Judge drew it: a market square, a guild's banner or a barony is not a
 * creature with a size category to fit to the scene's squares), and a scene
 * without a usable grid distance. A `footprintLock` token IS judged: the lock
 * stops writes to its size, not the reading of it. Judged with `feet` null:
 * the actor's size category frontage is not imported.
 * @param {object} tokenDoc  The token document.
 * @param {object} [scene]  The scene the token is on.
 * @returns {{judged: boolean, feet: {w:number,h:number}|null, feetPerCell: number,
 *   source: "token"|"actor"|"size"|"square"|null, sizeKey: string|null}}
 *   `source` names what `footprintFeet` took the figure from: the flag on the
 *   token, the flag on the actor, the size category's frontage over the
 *   square, or the square alone; null where `feet` is. `feetPerCell` is the
 *   scene's cell in feet, since footprints are in FEET and a scene's cells are
 *   in its own units: six MILES per hex is the case that makes an unconverted
 *   distance size a man as though he were a county.
 */
export function footprintOf(tokenDoc, scene = tokenDoc?.parent) {
  const frame = frameOf(tokenDoc, scene);
  return frame ? described(frame, footprintFeet({ override: frame.override, sizeKey: frame.sizeKey })) : UNJUDGED;
}

const UNJUDGED = Object.freeze({ judged: false, feet: null, feetPerCell: 0, source: null, sizeKey: null });

/**
 * What a judged token's footprint is made of, read from documents alone and no
 * table: the scene's cell in feet, the override a flag holds (the token's
 * shadows the actor's even where it is unusable, and an unusable override is
 * no override: the figure then comes from the category), which flag a usable
 * one is, and the actor's size category. Null where `footprintOf` does not
 * judge the token.
 */
function frameOf(tokenDoc, scene) {
  if (!tokenDoc || tokenDoc.getFlag(MODULE_ID, FLAG_FORMATION_ID)) return null;
  // A party actor's token carries no formation flag where it is the
  // formation's shadow on a hex scene, so the actor's type decides too.
  if (tokenDoc.actor?.type === PARTY_TYPE) return null;
  if (isMarkerActor(tokenDoc.actor)) return null;
  const feetPerCell = sceneFeetPerCell(scene);
  if (!(feetPerCell > 0)) return null;
  const tokenFlag = tokenDoc.getFlag(MODULE_ID, FLAG_FOOTPRINT);
  const actorFlag = tokenDoc.actor?.getFlag(MODULE_ID, FLAG_FOOTPRINT);
  const override = tokenFlag ?? actorFlag ?? null;
  const own = hasOverride(override) ? (tokenFlag != null ? "token" : "actor") : null;
  const sizeKey = tokenDoc.actor?.getFlag(MODULE_ID, FLAG_EXTRAS)?.size ?? null;
  return { feetPerCell, override, own, sizeKey };
}

/**
 * What the token stores of the size tables' answer for its category
 * (`FLAG_FRONTAGE`), while it is for the category the actor holds now: a
 * stored figure of another category, or none, is no figure.
 */
function storedFrontage(tokenDoc, sizeKey) {
  const held = tokenDoc.getFlag(MODULE_ID, FLAG_FRONTAGE);
  return held && (held.sizeKey ?? null) === (sizeKey ?? null) ? held : null;
}

/**
 * The footprint of a token as it is at rest: `footprintOf`'s answer built from
 * the documents and the frontage the token stores, with no table read and no
 * load. A token that stores none for its category has no footprint unless an
 * override or the lack of a category answers it (a square's stated worth).
 * `frontage` is the stored figure the answer stands on, or null.
 * @returns {ReturnType<typeof footprintOf> & {frontage: object|null}}
 */
export function footprintAtRest(tokenDoc, scene = tokenDoc?.parent) {
  const frame = frameOf(tokenDoc, scene);
  if (!frame) return { ...UNJUDGED, frontage: null };
  const frontage = storedFrontage(tokenDoc, frame.sizeKey);
  const feet = feetFrom({ override: frame.override, sizeKey: frame.sizeKey, squares: frontage?.squares ?? null, squareFeet: frontage?.squareFeet ?? SQUARE_FEET });
  return { ...described(frame, feet), frontage };
}

/** What the size tables say of the token's category, to be stored (`frontageOf`), or null where the token is not judged or nothing is imported. */
function frontageFor(tokenDoc, scene) {
  const frame = frameOf(tokenDoc, scene);
  return frame ? frontageOf(frame.sizeKey) : null;
}

/** A `footprintOf` answer for a judged token whose footprint, in feet, is `feet`. */
function described({ feetPerCell, own, sizeKey }, feet) {
  return { judged: true, feet, feetPerCell, source: feet ? own ?? (sizeKey ? "size" : "square") : null, sizeKey };
}

/** Whether a token is ours to size, `resolveSize`'s test, which reads no table: judged and not locked. */
function isOurs(tokenDoc, scene) {
  return !tokenDoc?.getFlag(MODULE_ID, FLAG_FOOTPRINT_LOCK) && Boolean(frameOf(tokenDoc, scene));
}

/**
 * Whether a token is ours to size, and the size it takes. Not ours: whatever
 * `footprintOf` does not judge, and locked tokens. Ours with no size: the
 * footprint is not imported, so it keeps the size it has. `sizeKey` is the
 * token's size category, which the report of what a kept token lacks reads.
 * @returns {{ours: boolean, size: {width:number, height:number}|null, sizeKey: string|null}}
 */
function resolveSize(tokenDoc, scene) {
  const notOurs = { ours: false, size: null, sizeKey: null };
  if (!tokenDoc || tokenDoc.getFlag(MODULE_ID, FLAG_FOOTPRINT_LOCK)) return notOurs;
  const { judged, feet, feetPerCell, sizeKey } = footprintOf(tokenDoc, scene);
  if (!judged) return notOurs;
  return { ours: true, size: feet ? { width: tokenSpan(feet.w, feetPerCell), height: tokenSpan(feet.h, feetPerCell) } : null, sizeKey };
}

/**
 * The size (in grid squares) this token should occupy on its scene, or null
 * when the token is not ours to size (party tokens, locked tokens, markers,
 * scenes without a usable grid distance) or its actor's size category
 * frontage is not imported.
 * @returns {{width:number, height:number}|null}
 */
export function sizeForToken(tokenDoc, scene = tokenDoc?.parent) {
  return resolveSize(tokenDoc, scene).size;
}

/**
 * How many tokens on the scene are ours to size but have no footprint because
 * their size category's frontage is not imported: they keep the size they have.
 */
export function unsizedTokenCount(scene) {
  return unsizedTokenReport(scene).count;
}

/**
 * The tokens `unsizedTokenCount` counts, and what they wait on: `frontage`
 * where a kept token's size category has no frontage cell, which is true
 * whenever any token is kept.
 * @returns {{count: number, frontage: boolean}}
 */
export function unsizedTokenReport(scene) {
  const report = { count: 0, frontage: false };
  for (const token of scene?.tokens ?? []) {
    const { ours, size, sizeKey } = resolveSize(token, scene);
    if (!ours || size) continue;
    report.count++;
    if (sizeKey && !sizeSquares(sizeKey)) report.frontage = true;
  }
  return report;
}

/**
 * Whether the size a token STORES differs from `size`. The prepared
 * `width`/`height` are core's animated values: a token animation merges its
 * frames into the document, and its first frame runs synchronously, so right
 * after an update (or with the ticker frozen) the prepared width is the tween's
 * start and not what was written. `_source` is the stored size, and is what
 * `updateSource` writes inside `preCreateToken`.
 */
const changed = (tokenDoc, size) => {
  const stored = tokenDoc._source ?? tokenDoc;
  return Math.abs(stored.width - size.width) > EPSILON || Math.abs(stored.height - size.height) > EPSILON;
};

/**
 * Resize every token on the scene to its footprint at the scene's scale.
 * Cheap when nothing changed: only differing tokens are written. An entry of
 * the `sizing` set: it loads the size tables first and, where they did not
 * load, writes nothing and says so once.
 * @returns {Promise<number|undefined>} how many tokens were resized (a token that only stored its frontage is not counted); undefined where the tables did not load.
 */
export const rescaleSceneTokens = battlemapSets.sizing.command(async (scene) => {
  if (!scene) return 0;
  const updates = [];
  for (const token of scene.tokens) {
    const data = tokenSizeFigure.update(token, { size: sizeForToken(token, scene), frontage: frontageFor(token, scene) });
    if (data) updates.push({ _id: token.id, ...data });
  }
  if (updates.length) await scene.updateEmbeddedDocuments("Token", updates);
  return updates.filter((update) => update.width !== undefined).length;
});

/**
 * Stamp a footprint override (feet) on the selected tokens and resize them —
 * the size chips' handler. Party tokens are skipped: their size is the
 * formation's face, not a chip.
 * @returns {Promise<number>} how many tokens were stamped.
 */
export async function applyFootprintToSelected({ w, h }) {
  if (!(w > 0) || !(h > 0)) return 0;
  let count = 0;
  for (const placeable of canvas?.tokens?.controlled ?? []) {
    const token = placeable.document;
    if (token.getFlag(MODULE_ID, FLAG_FORMATION_ID)) continue;
    const distance = sceneFeetPerCell(token.parent);
    const size = distance > 0 ? { width: tokenSpan(w, distance), height: tokenSpan(h, distance) } : {};
    await token.update({ [`flags.${MODULE_ID}.${FLAG_FOOTPRINT}`]: { w, h }, ...size });
    count++;
  }
  return count;
}

/**
 * Clear the footprint override from the selected tokens and re-derive their
 * size from size category / default. A reset is the Judge saying "auto", so the
 * size each token ends at is stamped as the module's, resized or not. An entry
 * of the `sizing` set: where the tables did not load it changes no token and
 * says so once.
 * @returns {Promise<number|undefined>} how many tokens were reset; undefined where the tables did not load.
 */
export const resetSelectedFootprints = battlemapSets.sizing.command(async () => {
  let count = 0;
  for (const placeable of canvas?.tokens?.controlled ?? []) {
    const token = placeable.document;
    if (token.getFlag(MODULE_ID, FLAG_FORMATION_ID)) continue;
    await token.update({ [`flags.${MODULE_ID}.${FLAG_FOOTPRINT}`]: unset(), [`flags.${MODULE_ID}.${FLAG_FOOTPRINT_LOCK}`]: unset() });
    const stored = token._source ?? token;
    const ends = sizeForToken(token) ?? { width: stored.width, height: stored.height };
    const size = Number.isFinite(ends.width) && Number.isFinite(ends.height) ? { width: ends.width, height: ends.height } : null;
    const write = tokenSizeFigure.update(token, { size, frontage: frontageFor(token, token.parent) }, { stamp: true });
    if (write) await token.update(write);
    count++;
  }
  return count;
});

const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const sameNumber = (a, b) => Math.abs(a - b) <= EPSILON;

/**
 * Whether a token being created keeps the size it arrives with. A hand's size
 * differs from the prototype's, and differs from the module's own last write,
 * which the token carries as its `sizeStamp`; a size that matches the stamp is
 * the module's and is fitted again, and so is the prototype's own size (a fresh
 * placement). A token with no stamp and an off-prototype size was never sized by
 * the module, so the size is a hand's. Without numbers for both the stored size
 * and the prototype's there is nothing to compare, and the token is fitted.
 * @param {{width: number, height: number}} stored  the created token's stored size
 * @param {{width: number, height: number}|null} proto  its actor's prototype token size
 * @param {{width: number, height: number}|null} [stamp]  the token's `sizeStamp`, where it has one
 * @returns {boolean} true to leave the size alone
 */
export function keepsCreatedSize(stored, proto, stamp = null) {
  if (!isNumber(stored?.width) || !isNumber(stored?.height) || !isNumber(proto?.width) || !isNumber(proto?.height)) return false;
  if (sameNumber(stored.width, proto.width) && sameNumber(stored.height, proto.height)) return false;
  const stamped = isNumber(stamp?.width) && isNumber(stamp?.height);
  return !stamped || !sameNumber(stored.width, stamp.width) || !sameNumber(stored.height, stamp.height);
}

/** Operation-option key a creation carries when its tokens were placed with the size tables still unloaded: `createToken` on the creating client sizes them once they load. */
const SIZE_LATER = "sizeLater";

/**
 * The size the module fits a token to, or null where it keeps the one it has:
 * not ours to size, no footprint, or a size a hand set (`keepsCreatedSize`).
 */
function fitSize(doc, scene) {
  const size = sizeForToken(doc, scene);
  if (!size) return null;
  const proto = (doc.baseActor ?? game.actors?.get?.(doc.actorId))?.prototypeToken;
  return keepsCreatedSize(doc._source ?? doc, proto, doc.getFlag(MODULE_ID, FLAG_SIZE_STAMP)) ? null : size;
}

/** The size a token being created should be fitted to, or null where it keeps the one it arrives with, `fitSize`'s or its size already. */
function createdFit(doc, scene) {
  const size = fitSize(doc, scene);
  return size && changed(doc, size) ? size : null;
}

/**
 * Whether the module sized this token and no hand has since: it stores the size
 * its stamp records, or, with no stamp, the size its actor's prototype carries
 * (a placement the module never fitted). Stricter than `keepsCreatedSize`,
 * which a creation uses: a pass over placed tokens refits only what it can tell
 * is the module's, so a stamped token a hand resized, even back to the
 * prototype's size, keeps it.
 */
function moduleSized(token) {
  const stored = token._source ?? token;
  const stamp = token.getFlag(MODULE_ID, FLAG_SIZE_STAMP);
  const same = (a, b) => isNumber(a?.width) && isNumber(a?.height) && isNumber(b?.width) && isNumber(b?.height) && sameNumber(a.width, b.width) && sameNumber(a.height, b.height);
  if (isNumber(stamp?.width) && isNumber(stamp?.height)) return same(stored, stamp);
  return same(stored, (token.baseActor ?? game.actors?.get?.(token.actorId))?.prototypeToken);
}

/** Whether two frontage figures say the same thing. */
const sameFrontage = (a, b) => {
  const key = (f) => JSON.stringify([f?.sizeKey ?? null, f?.squares?.w ?? null, f?.squares?.h ?? null, f?.squareFeet ?? null, f?.cite ?? null]);
  return key(a) === key(b);
};

/**
 * A token's size on a scene that auto-scales, and what the size tables said of
 * its category on any scene. The value is `{size, frontage}`.
 *
 * `size` is core's `width` and `height`, stamped (`sizeStamp`) so a later write
 * tells the module's size from a hand's. A write of a size table (`frontage`
 * or the square's worth) fits again the tokens the module sized
 * (`moduleSized`), on every auto-scaling scene (the figure keeper); a token a
 * hand sized, or one the module does not size, keeps its size (`size` null).
 *
 * `frontage` is `FLAG_FRONTAGE`: the category's frontage, a square's worth and
 * the page, which the not-to-scale mark's hover readout reads at rest
 * (`footprintAtRest`), so a hover reads no table. It is stored for every judged
 * token of an auto-scaling scene, a hand-sized one included; a scene that does
 * not scale its tokens stores none, and its tokens draw no footprint for a
 * category. With the tables gone every token keeps the size it has and the
 * frontage is removed.
 */
class TokenSizeFigure extends StoredFigure {
  id = "tokenSize";

  /** The value carries the frontage, so a token stored before the figure had one draws none until the next GM `ready` stores it (the keeper reruns a figure whose version moved). */
  version = 2;

  tables = { [SIZE_DOC]: [...SIZING_TABLES] };

  absent = ABSENT.STRIP;

  /** The `sizing` set: the one document the figure reads. */
  get set() {
    return battlemapSets.sizing;
  }

  targets() {
    return [...(game.scenes ?? [])].filter(autoScaleEnabled).flatMap((scene) => [...scene.tokens]);
  }

  /** The size to fit the token to (null where it keeps the one it has) and its frontage, or undefined where the token is not judged. */
  compute(token) {
    const scene = token.parent;
    if (!frameOf(token, scene)) return undefined;
    return { size: autoScaleEnabled(scene) && moduleSized(token) ? sizeForToken(token, scene) : null, frontage: frontageFor(token, scene) };
  }

  /** The size the token stores and its frontage, or undefined where it stores no frontage. */
  read(token) {
    const frontage = token.getFlag(MODULE_ID, FLAG_FRONTAGE);
    if (!frontage) return undefined;
    const { width, height } = token._source ?? token;
    return { size: { width, height }, frontage };
  }

  /**
   * The write of the size, its stamp (the nested flag a gather reads to tell
   * the module's size from a hand's, which `updateSource` and `update` both
   * take) and the frontage, or null where the token
   * stores what `value` carries. `value` `undefined` removes the frontage and
   * leaves the size. `stamp` writes the size's stamp though the size is stored
   * already (a reset is the Judge saying "auto").
   * @param {object} token
   * @param {{size: {width: number, height: number}|null, frontage: object|null}|undefined} value
   * @param {{stamp?: boolean}} [options]
   */
  update(token, value, { stamp = false } = {}) {
    if (value === undefined) return token.getFlag(MODULE_ID, FLAG_FRONTAGE) ? { [`flags.${MODULE_ID}.${FLAG_FRONTAGE}`]: unset() } : null;
    const { size, frontage } = value ?? {};
    const sized = Boolean(size) && (stamp || changed(token, size));
    const stored = Boolean(frontage) && !sameFrontage(token.getFlag(MODULE_ID, FLAG_FRONTAGE), frontage);
    if (!sized && !stored) return null;
    const flags = {};
    if (sized) flags[FLAG_SIZE_STAMP] = { width: size.width, height: size.height };
    if (stored) flags[FLAG_FRONTAGE] = frontage;
    return { ...(sized ? { width: size.width, height: size.height } : {}), flags: { [MODULE_ID]: flags } };
  }

  differs(token, value) {
    return Boolean(value) && ((Boolean(value.size) && changed(token, value.size)) || (Boolean(value.frontage) && !sameFrontage(token.getFlag(MODULE_ID, FLAG_FRONTAGE), value.frontage)));
  }

  /** One write per scene. */
  async store(pairs) {
    const byScene = new Map();
    for (const [token, value] of pairs) {
      const data = this.update(token, value);
      if (data) byScene.set(token.parent, [...(byScene.get(token.parent) ?? []), { _id: token.id, ...data }]);
    }
    let written = 0;
    for (const [scene, updates] of byScene) {
      try {
        await scene.updateEmbeddedDocuments("Token", updates);
        written += updates.length;
      } catch (error) {
        console.error(`${MODULE_ID} | token sizes could not be stored on scene ${scene.name ?? scene.id}`, error);
      }
    }
    return written;
  }
}

/** The token size figure, registered with the keeper. */
const tokenSizeFigure = figureKeeper.register(new TokenSizeFigure());

/**
 * Auto-size tokens as they are placed on scenes that opted in (the assistant
 * sets the scene's autoScale flag on apply; the scene-config row toggles it).
 * preCreateToken runs on the initiating client, so the mutation lands before
 * the document is created — redeploys and drags both flow through here. A token
 * whose size a hand set (`keepsCreatedSize`) is left as it is, which is how a
 * token that formation or a paste re-creates keeps the size set in its Token
 * Config; the base actor's prototype is the size a fresh placement carries.
 *
 * With the size tables in hand (the `sizing` set) the token is sized in that
 * hook, which reads and starts nothing else. With them not in hand the token
 * is created at the size it arrives with, the creation is marked, and the
 * creating client's `createToken` is the entry that loads the set and resizes
 * it once, with the stamp: the pre-hook is synchronous and core's drop path
 * awaits the created token, so neither can wait for a load. A failed load, a
 * token that was deleted or resized meanwhile, and a scene whose auto-scale
 * was switched off leave the token as it was created.
 */
export function installTokenAutoScale() {
  Hooks.on("preCreateToken", (doc, _createData, options, userId) => {
    if (userId !== game.userId) return;
    const scene = doc.parent;
    if (!autoScaleEnabled(scene)) return;
    if (!battlemapSets.sizing.inHand()) {
      if (options && isOurs(doc, scene)) options[MODULE_ID] = { ...options[MODULE_ID], [SIZE_LATER]: true };
      return;
    }
    const data = tokenSizeFigure.update(doc, { size: createdFit(doc, scene), frontage: frontageFor(doc, scene) });
    if (data) doc.updateSource(data);
  });
  Hooks.on("createToken", async (doc, options, userId) => {
    if (userId !== game.userId || !options?.[MODULE_ID]?.[SIZE_LATER]) return;
    const { width, height } = doc._source ?? doc;
    try {
      await sizeAfterLoad(doc, width, height);
    } catch (error) {
      console.error(`${MODULE_ID} | a placed token could not be sized once the size tables loaded`, error);
    }
  });
}

/**
 * The entry of `createToken`'s resize: loads the `sizing` set, then fits the
 * token it was created too early for, where it still stores the size it was
 * created at (`width`, `height`, read before the load). A refusal says nothing.
 */
const sizeAfterLoad = battlemapSets.sizing.command(
  async (doc, width, height) => {
    const scene = doc.parent;
    const stored = doc._source ?? doc;
    if (!scene?.tokens?.get(doc.id) || !autoScaleEnabled(scene)) return;
    if (stored.width !== width || stored.height !== height) return;
    const data = tokenSizeFigure.update(doc, { size: createdFit(doc, scene), frontage: frontageFor(doc, scene) });
    if (data) await doc.update(data);
  },
  { refuse: refuseQuiet },
);
