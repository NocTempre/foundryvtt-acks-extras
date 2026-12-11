/* global game, canvas, Hooks */
/**
 * The one writer of width/height for GENERIC tokens. Formation party tokens
 * are the one exception and belong to formation's scene-sync (identified by
 * their formation flag) — each side skips the other's tokens, so a token
 * never has two size owners.
 */

import { MODULE_ID, FLAG_FOOTPRINT, FLAG_FOOTPRINT_LOCK, FLAG_SIZE_STAMP } from "./constants.mjs";
import { sceneSetup } from "./scene-setup.mjs";
import { footprintFeet, tokenSpan } from "./footprint.mjs";
import { sceneFeetPerCell } from "../lib/distance-units.mjs";
import { FLAG_EXTRAS } from "../monsters/constants.mjs";
import { SIZE_DOC, SIZING_TABLES, ensureSizeTables, sizeSquares, sizingInHand } from "../monsters/sizes.mjs";
import { FLAG_FORMATION_ID, PARTY_TYPE } from "../formation/constants.mjs";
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
  const unjudged = { judged: false, feet: null, feetPerCell: 0, source: null, sizeKey: null };
  if (!tokenDoc || tokenDoc.getFlag(MODULE_ID, FLAG_FORMATION_ID)) return unjudged;
  // A party actor's token carries no formation flag where it is the
  // formation's shadow on a hex scene, so the actor's type decides too.
  if (tokenDoc.actor?.type === PARTY_TYPE) return unjudged;
  if (isMarkerActor(tokenDoc.actor)) return unjudged;
  const feetPerCell = sceneFeetPerCell(scene);
  if (!(feetPerCell > 0)) return unjudged;
  const tokenFlag = tokenDoc.getFlag(MODULE_ID, FLAG_FOOTPRINT);
  const actorFlag = tokenDoc.actor?.getFlag(MODULE_ID, FLAG_FOOTPRINT);
  // The token's flag shadows the actor's even where it is unusable, and an
  // unusable override is no override: the figure then comes from the category.
  const override = tokenFlag ?? actorFlag ?? null;
  const sizeKey = tokenDoc.actor?.getFlag(MODULE_ID, FLAG_EXTRAS)?.size ?? null;
  const feet = footprintFeet({ override, sizeKey });
  let source = null;
  if (feet) {
    if (override && override.w > 0 && override.h > 0) source = tokenFlag != null ? "token" : "actor";
    else source = sizeKey ? "size" : "square";
  }
  return { judged: true, feet, feetPerCell, source, sizeKey };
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
 * The change that records a size as the module's own: the stamp a gather reads
 * to tell this size from a hand's. It is nested, so `updateSource` and `update`
 * both take it, and it rides in the write of the size it names.
 */
const stampOf = ({ width, height }) => ({ flags: { [MODULE_ID]: { [FLAG_SIZE_STAMP]: { width, height } } } });

/**
 * Resize every token on the scene to its footprint at the scene's scale.
 * Cheap when nothing changed: only differing tokens are written.
 * Loads the size tables first and writes nothing where they are not in hand
 * (`sizingInHand`).
 * @returns {Promise<number>} how many tokens were resized.
 */
export async function rescaleSceneTokens(scene) {
  if (!scene) return 0;
  await ensureSizeTables();
  if (!sizingInHand()) return 0;
  const updates = [];
  for (const token of scene.tokens) {
    const data = tokenSizeFigure.update(token, sizeForToken(token, scene));
    if (data) updates.push({ _id: token.id, ...data });
  }
  if (updates.length) await scene.updateEmbeddedDocuments("Token", updates);
  return updates.length;
}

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
 * size each token ends at is stamped as the module's, resized or not.
 * @returns {Promise<number>} how many tokens were reset.
 */
export async function resetSelectedFootprints() {
  await ensureSizeTables();
  const inHand = sizingInHand();
  let count = 0;
  for (const placeable of canvas?.tokens?.controlled ?? []) {
    const token = placeable.document;
    if (token.getFlag(MODULE_ID, FLAG_FORMATION_ID)) continue;
    await token.update({ [`flags.${MODULE_ID}.${FLAG_FOOTPRINT}`]: unset(), [`flags.${MODULE_ID}.${FLAG_FOOTPRINT_LOCK}`]: unset() });
    const size = inHand ? sizeForToken(token) : null;
    const stored = token._source ?? token;
    const ends = size ?? { width: stored.width, height: stored.height };
    const write = tokenSizeFigure.update(token, size) ?? (Number.isFinite(ends.width) && Number.isFinite(ends.height) ? stampOf(ends) : null);
    if (write) await token.update(write);
    count++;
  }
  return count;
}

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

/**
 * A token's size on a scene that auto-scales: core's `width` and `height`,
 * stamped (`sizeStamp`) so a later write tells the module's size from a hand's.
 * A write of a size table (`frontage` or the square's worth) fits again the
 * tokens the module sized (`moduleSized`), on every auto-scaling scene (the
 * figure keeper); a token a hand sized, or one the module does not size, keeps its size, and
 * with the tables gone every token keeps the size it has.
 */
class TokenSizeFigure extends StoredFigure {
  id = "tokenSize";

  version = 1;

  tables = { [SIZE_DOC]: [...SIZING_TABLES] };

  absent = ABSENT.KEEP;

  targets() {
    return [...(game.scenes ?? [])].filter(autoScaleEnabled).flatMap((scene) => [...scene.tokens]);
  }

  /** The size to fit the token to, or undefined where it keeps the one it has. */
  compute(token) {
    const size = sizeForToken(token, token.parent);
    return size && moduleSized(token) ? size : undefined;
  }

  read(token) {
    const { width, height } = token._source ?? token;
    return { width, height };
  }

  /** The write of the size and its stamp, or null where `value` is none or the token stores it already. */
  update(token, value) {
    return value && changed(token, value) ? { ...value, ...stampOf(value) } : null;
  }

  differs(token, value) {
    return !!value && changed(token, value);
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
      } catch (err) {
        console.error(`${MODULE_ID} | token sizes could not be stored on scene ${scene.name ?? scene.id}`, err);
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
 * With the size tables in hand the token is sized in that hook. With one still
 * unloaded (`sizingInHand`) the token is created at the size it arrives with,
 * the creation is marked, and the creating client loads the tables and resizes
 * it once in `createToken`, with the stamp: the pre-hook is synchronous and
 * core's drop path awaits the created token, so neither can wait for a load. A
 * failed load, a token that was deleted or resized meanwhile, and a scene whose
 * auto-scale was switched off leave the token as it was created.
 */
export function installTokenAutoScale() {
  Hooks.on("preCreateToken", (doc, _createData, options, userId) => {
    if (userId !== game.userId) return;
    const scene = doc.parent;
    if (!autoScaleEnabled(scene)) return;
    if (!sizingInHand()) {
      if (options && resolveSize(doc, scene).ours) options[MODULE_ID] = { ...options[MODULE_ID], [SIZE_LATER]: true };
      return;
    }
    const data = tokenSizeFigure.update(doc, createdFit(doc, scene));
    if (data) doc.updateSource(data);
  });
  Hooks.on("createToken", async (doc, options, userId) => {
    if (userId !== game.userId || !options?.[MODULE_ID]?.[SIZE_LATER]) return;
    const scene = doc.parent;
    const { width, height } = doc._source ?? doc;
    try {
      await ensureSizeTables();
      const stored = doc._source ?? doc;
      if (!sizingInHand() || !scene?.tokens?.get(doc.id) || !autoScaleEnabled(scene)) return;
      if (stored.width !== width || stored.height !== height) return;
      const data = tokenSizeFigure.update(doc, createdFit(doc, scene));
      if (data) await doc.update(data);
    } catch (err) {
      console.error(`${MODULE_ID} | a placed token could not be sized once the size tables loaded`, err);
    }
  });
}
