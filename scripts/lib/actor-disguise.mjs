// @ts-check
/* global game, Hooks, ui */
/**
 * A person's apparent identity: an actor wearing another name and face, the
 * truth kept in a flag, the mask lifted by the same hand that put it on. A
 * client of `apparent-identity.mjs`, whose field mechanics the item mask
 * (`equipment/disguise-logic.mjs`) shares.
 *
 * What a mask writes:
 *   - the actor's name and portrait;
 *   - its prototype token's name, art and ring subject art, and every placed
 *     token that stands for it by link: the token's own name and art, with the
 *     truth on that token's own flag since token names differ;
 *   - for an unlinked token's synthetic actor, that token and its actor delta
 *     alone, the prototype left as it is.
 * The art fields are written only where the mask gives a portrait. The
 * prototype's art is written whenever the portrait is, so core's `_preUpdate`
 * (which copies a new portrait over a blank or default prototype art) can never
 * leave an image the take-off would not restore.
 *
 * The flag, `flags["acks-extras"][FLAG_DISGUISE]` on the actor and on each
 * token, is `{true, apparent, secret, kind, of, made, madeSecret}`: `kind` is
 * `"persona"` (an invented identity) or `"individual"` (a real person's), `of`
 * the impersonated actor's uuid or null, `secret` always null (a person has no
 * prose to hide), `made` whether the disguise was made convincingly (`true`
 * convinces, `false` does not, null not made yet) and `madeSecret` whether that
 * Make was a Judge secret (its card went to the Judges alone), both written on
 * the actor alone by `recordDisguiseMade` and null in every flag a put on writes.
 * Every key of `apparent` is stored, `null` where the field is not masked: a
 * flag update merges, so an omitted key would survive from an earlier mask.
 *
 * Who may write is Foundry's own rule: whoever may update the actor and its
 * tokens. Writes to one actor run one at a time, the actor's flag and fields
 * first, then the tokens, one update per scene.
 *
 * The mask is not a security boundary (the flag rides on the documents), and
 * it reaches only what the documents above hold: a chat message already posted,
 * the players list and what an Observer reads in a sheet keep the true name.
 */
import { MODULE_ID, FLAG_DISGUISE } from "./constants.mjs";
import { CIRCUMSTANCE } from "./vocab.mjs";
import { truthOf, wearPatch, takeOffPatch } from "./apparent-identity.mjs";
import { keyedLanes } from "./lanes.mjs";
import { actorTokens, unset } from "./util.mjs";
import { worldActors } from "./record-holders.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {Actor.Stored | Actor.Implementation} MaskedActor  A saved actor, or one a world walk visits (a token's synthetic actor included). */

/** @typedef {TokenDocument.Stored | TokenDocument.Implementation} MaskedToken  A placed token, or a synthetic actor's own. */

/** @typedef {Scene.Stored | Scene.Implementation} MaskedScene */

/** @typedef {import("./apparent-identity.mjs").MaskField} MaskField */
/** @typedef {import("./apparent-identity.mjs").MaskValues} MaskValues */

/**
 * The flag a mask stores.
 * @typedef {object} DisguiseFlag
 * @property {MaskValues} true
 * @property {MaskValues} [apparent]
 * @property {null} secret
 * @property {string} kind
 * @property {string | null} of
 * @property {boolean | null} made
 * @property {boolean | null} madeSecret
 */

/** @typedef {{kind: string, name: string, img: string, of: string | null}} DisguiseSpec  The mask to wear. */

/** @typedef {{token: MaskedToken, update: Record<string, unknown>}} TokenPlan */

/** @typedef {{actorUpdate: Record<string, unknown>, plans: TokenPlan[], flag: DisguiseFlag | null}} DisguisePlan */

/** The two kinds of mask: an invented identity, and a real person's. */
export const DISGUISE_KIND = Object.freeze({ persona: "persona", individual: "individual" });

/** The write modes an actor mask has: a world actor (with its prototype token), and an unlinked token's synthetic actor (which has none to write). */
const MODE = Object.freeze({ world: "world", synthetic: "synthetic" });

/**
 * The fields of an actor's mask, in the order the truth is stored: the actor's
 * name (always) and portrait, then the prototype token's name (always), art and
 * ring subject art, which only a world actor writes.
 * @type {readonly MaskField[]}
 */
export const ACTOR_FIELDS = Object.freeze([
  { key: "name", path: "name", always: true },
  { key: "img", path: "img", given: Boolean },
  { key: "tokenName", path: "prototypeToken.name", always: true, has: (m) => m === MODE.world },
  { key: "tokenSrc", path: "prototypeToken.texture.src", given: Boolean, has: (m) => m === MODE.world },
  { key: "ring", path: "prototypeToken.ring.subject.texture", given: Boolean, has: (m) => m === MODE.world },
]);

/**
 * The fields of a placed token's mask: its name (always), art and ring subject art.
 * @type {readonly MaskField[]}
 */
export const TOKEN_FIELDS = Object.freeze([
  { key: "name", path: "name", always: true },
  { key: "src", path: "texture.src", given: Boolean },
  { key: "ring", path: "ring.subject.texture", given: Boolean },
]);

/** @type {string} */
const FLAG_PATH = `flags.${MODULE_ID}.${FLAG_DISGUISE}`;

/** One queue per actor, so two writes of one mask never interleave. */
const lanes = keyedLanes();

/**
 * A captured truth with every value stored: the flag merges, so a key left undefined would keep an earlier mask's.
 * @param {MaskValues} truth
 * @returns {MaskValues}
 */
function stored(truth) {
  return Object.fromEntries(Object.entries(truth).map(([k, v]) => [k, v ?? null]));
}

/**
 * The mask flag a document's flags hold, or null where none is worn.
 * @param {unknown} flags a document's `flags`
 * @returns {DisguiseFlag | null}
 */
function maskIn(flags) {
  const scope = isRecord(flags) ? flags[MODULE_ID] : undefined;
  const flag = isRecord(scope) ? scope[FLAG_DISGUISE] : undefined;
  return isRecord(flag) && flag["true"] ? /** @type {DisguiseFlag} */ (flag) : null;
}

/**
 * The mask an actor itself carries: a world actor's flag, and for a synthetic
 * actor its own delta's, never the base actor's that the delta shows through.
 * @param {MaskedActor | null | undefined} actor
 * @returns {DisguiseFlag | null}
 */
function ownFlag(actor) {
  return maskIn(actor?.isToken ? actor.token?.delta?._source.flags : actor?.flags);
}

/**
 * A token's own mask flag, or null.
 * @param {MaskedToken | null | undefined} token
 * @returns {DisguiseFlag | null}
 */
function tokenFlag(token) {
  return maskIn(token?.flags);
}

/**
 * Whether this seat may write a wildcard prototype art. A mask by a seat that may not stores no prototype art, so it never names the path; one written by a seat that may is lifted only by a seat that may, since core refuses that update whole and the truth stays in the flag.
 * @param {{prototypeToken?: {randomImg?: boolean}}} source an actor's source data
 * @returns {boolean}
 */
const mayWriteWildcard = (source) => !source.prototypeToken?.randomImg || seatUser()?.can("FILES_BROWSE") === true;

/**
 * This seat's user, or null before one exists.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The actor's mask as a token's, for a placed token made while the mask was on: the prototype's truth and apparent art.
 * @param {DisguiseFlag} flag
 * @returns {{true: MaskValues, apparent: MaskValues}}
 */
function protoAsToken(flag) {
  const t = flag.true;
  const a = flag.apparent ?? {};
  return { true: { name: t["tokenName"], src: t["tokenSrc"], ring: t["ring"] }, apparent: { name: a["tokenName"], src: a["tokenSrc"], ring: a["ring"] } };
}

/**
 * A worn mask's flag with a portrait chosen since it went on taken as the true
 * one, so a take-off keeps it. A mask that gave no portrait captured none to put back.
 * @param {DisguiseFlag | null} flag
 * @param {unknown} img the actor's portrait now
 * @returns {DisguiseFlag | null}
 */
function withNewArt(flag, img) {
  const worn = flag?.apparent?.["img"];
  return flag && worn && img && img !== worn ? { ...flag, true: { ...flag.true, img } } : flag;
}

/**
 * Every write a mask on or off needs, read before the first is made.
 * @param {MaskedActor} actor
 * @param {DisguiseSpec | null} spec the mask to wear, or null to take off
 * @returns {DisguisePlan | null} null where nothing is worn and nothing was asked
 */
function planOf(actor, spec) {
  const mode = actor.isToken ? MODE.synthetic : MODE.world;
  const source = actor.toObject();
  const existing = withNewArt(ownFlag(actor), source.img);
  if (!spec && !existing) return null;

  const truth = existing?.true ?? stored(truthOf([...ACTOR_FIELDS], source));
  const actorUpdate = { ...(existing ? takeOffPatch([...ACTOR_FIELDS], mode, existing) : {}) };
  const wearing = spec ? { spec, apparent: apparentOf(spec, mode, truth, source) } : null;
  if (wearing) Object.assign(actorUpdate, wearPatch([...ACTOR_FIELDS], mode, wearing.apparent, truth));
  const flag = wearing ? flagOf(wearing.spec, truth, wearing.apparent) : null;
  // A token's delta keeps a key that a deletion names, so a synthetic actor's
  // mask comes off as null, which ownFlag reads as no mask.
  if (wearing) actorUpdate[FLAG_PATH] = flag;
  else actorUpdate[FLAG_PATH] = mode === MODE.synthetic ? null : unset();

  const tokens = tokensOf(actor, mode);
  const plans = tokens.map((token) => tokenPlan(token, wearing, existing && mode === MODE.world ? existing : null));
  return { actorUpdate, plans, flag };
}

/**
 * The apparent values a mask puts on an actor: every key stored, null where the mask leaves the field alone.
 * @param {DisguiseSpec} spec
 * @param {string} mode
 * @param {MaskValues} truth
 * @param {{prototypeToken?: {randomImg?: boolean}}} source the actor's source data
 * @returns {MaskValues}
 */
function apparentOf(spec, mode, truth, source) {
  const face = spec.img || null;
  const wild = mode === MODE.world && !mayWriteWildcard(source);
  const named = spec.name || null;
  return {
    name: named,
    img: face,
    tokenName: mode === MODE.world ? named : null,
    tokenSrc: mode === MODE.world && face && !wild ? face : null,
    ring: mode === MODE.world && face && truth["ring"] ? face : null,
  };
}

/**
 * The flag a mask on an actor or token stores.
 * @param {DisguiseSpec} spec
 * @param {MaskValues} truth
 * @param {MaskValues} apparent
 * @returns {DisguiseFlag}
 */
const flagOf = (spec, truth, apparent) => ({ true: truth, apparent, secret: null, kind: spec.kind, of: spec.of, made: null, madeSecret: null });

/**
 * The placed tokens a mask on `actor` reaches: every token linked to a world actor, the one token of a synthetic one.
 * @param {MaskedActor} actor
 * @param {string} mode
 * @returns {MaskedToken[]}
 */
function tokensOf(actor, mode) {
  if (mode === MODE.world) return actorTokens(actor, { linked: true });
  return actor.token ? [actor.token] : [];
}

/**
 * One placed token's write: its old mask comes off, the new one goes on.
 * @param {MaskedToken} token
 * @param {{spec: DisguiseSpec, apparent: MaskValues} | null} wearing  the mask to wear, or null to take off
 * @param {DisguiseFlag | null} protoMask  the world actor's own mask, standing for a token made while it was on
 * @returns {TokenPlan}
 */
function tokenPlan(token, wearing, protoMask) {
  const before = tokenFlag(token) ?? (protoMask ? protoAsToken(protoMask) : null);
  /** @type {Record<string, unknown>} */
  const update = { ...(before ? takeOffPatch([...TOKEN_FIELDS], "token", before) : {}) };
  if (wearing) {
    const face = wearing.spec.img || null;
    const ttruth = before?.true ? stored(before.true) : stored(truthOf([...TOKEN_FIELDS], token.toObject()));
    const tapparent = { name: wearing.apparent["name"], src: face, ring: face && ttruth["ring"] ? face : null };
    Object.assign(update, wearPatch([...TOKEN_FIELDS], "token", tapparent, ttruth));
    update[FLAG_PATH] = flagOf(wearing.spec, ttruth, tapparent);
  } else {
    update[FLAG_PATH] = unset();
  }
  return { token, update };
}

/**
 * The scene a token sits on, or null for one that sits on none.
 * @param {MaskedToken} token
 * @returns {MaskedScene | null}
 */
function sceneOf(token) {
  return token.parent;
}

/**
 * One update per scene for the tokens a plan touches.
 * @param {TokenPlan[]} plans
 * @returns {Promise<void>}
 */
async function writeTokens(plans) {
  /** @type {Map<MaskedScene, Record<string, unknown>[]>} */
  const byScene = new Map();
  for (const { token, update } of plans) {
    const scene = sceneOf(token);
    if (!scene) continue;
    const updates = byScene.get(scene) ?? [];
    updates.push({ _id: token.id, ...update });
    byScene.set(scene, updates);
  }
  for (const [scene, updates] of byScene) await scene.updateEmbeddedDocuments("Token", updates);
}

/**
 * The actor's write, then its tokens'.
 * @param {MaskedActor} actor
 * @param {DisguisePlan} plan
 * @returns {Promise<void>}
 */
async function carryOut(actor, plan) {
  await actor.update(plan.actorUpdate);
  await writeTokens(plan.plans);
}

/**
 * Put an apparent identity on a person. A linked or world actor takes it on
 * its fields, its prototype token and every token linked to it; an unlinked
 * token's synthetic actor on that token and its own delta only. A mask already
 * worn is put back first and its captured truth kept, so a field the new mask
 * leaves blank shows the true value again and a second mask never loses the
 * first's truth.
 * @param {MaskedActor | null | undefined} actor
 * @param {object} mask
 * @param {"persona"|"individual"} [mask.kind] an invented identity (the default), or a real person's
 * @param {string} [mask.name] the apparent name; blank keeps the true one
 * @param {string} [mask.img] the apparent portrait; blank leaves every image as it is
 * @param {string|null} [mask.of] the impersonated actor's uuid, for an `individual`
 * @returns {Promise<DisguiseFlag|null>} the flag written, or null where there is no actor
 */
export function wearDisguise(actor, { kind = DISGUISE_KIND.persona, name = "", img = "", of = null } = {}) {
  if (!actor) return Promise.resolve(null);
  const individual = kind === DISGUISE_KIND.individual;
  /** @type {DisguiseSpec} */
  const spec = { kind: individual ? kind : DISGUISE_KIND.persona, name, img, of: individual && of ? of : null };
  return lanes(actor.uuid, async () => {
    const plan = planOf(actor, spec);
    if (!plan) return null;
    await carryOut(actor, plan);
    return plan.flag;
  });
}

/**
 * Lift the mask a person wears: each field the mask wrote comes back from the
 * captured truth, a field it never wrote keeps the owner's later edits, and
 * the flag goes. A token made while the mask was on has no flag of its own and
 * comes back from the actor's captured prototype truth.
 * @param {MaskedActor | null | undefined} actor
 * @returns {Promise<boolean>} whether a mask was lifted
 */
export function takeOffDisguise(actor) {
  if (!actor) return Promise.resolve(false);
  return lanes(actor.uuid, async () => {
    const plan = planOf(actor, null);
    if (!plan) return false;
    await carryOut(actor, plan);
    return true;
  });
}

/**
 * Keep the result of making the disguise on the mask: `true` where it convinces,
 * `false` where it does not, null for not made. It writes the actor's own flag
 * key alone (a synthetic actor's lands in its token's delta; the prototype and
 * the placed tokens keep their copies, which nothing reads for `made`), and
 * nothing where no mask is worn by the time the write runs. A put on or a
 * take off ends the result with the mask. `secret` is kept beside it
 * (`madeSecret`), so a seat the Make's card was kept from can be shown that a
 * Make happened without its verdict; a null result keeps no secret.
 * @param {MaskedActor | null | undefined} actor
 * @param {boolean|null} made
 * @param {{secret?: boolean}} [opts] `secret` where the Make's card went to the Judges alone
 * @returns {Promise<boolean>} whether a result was written
 */
export function recordDisguiseMade(actor, made, { secret = false } = {}) {
  if (!actor) return Promise.resolve(false);
  return lanes(actor.uuid, async () => {
    if (!ownFlag(actor)) return false;
    const result = made === true || made === false ? made : null;
    await actor.update({
      [`${FLAG_PATH}.made`]: result,
      [`${FLAG_PATH}.madeSecret`]: result === null ? null : secret,
    });
    return true;
  });
}

/**
 * The mask a person wears, or null where none is worn. A synthetic actor reads
 * its own delta's mask, never the base actor's.
 * @param {MaskedActor | null | undefined} actor
 * @returns {DisguiseFlag | null}
 */
export function disguiseOf(actor) {
  return ownFlag(actor);
}

/**
 * The circumstance words a throw by this person is made under: impersonation
 * while the mask names a real person, persona while it is an invented identity,
 * none with no mask.
 * @param {MaskedActor | null | undefined} actor
 * @returns {string[]}
 */
export function wornCircumstances(actor) {
  const worn = disguiseOf(actor);
  if (!worn) return [];
  return worn.kind === DISGUISE_KIND.individual ? [CIRCUMSTANCE.impersonation] : [CIRCUMSTANCE.persona];
}

/**
 * The circumstance words the worn mask rules out: persona while the mask names a
 * real person, whose face is not an invented one. A player's box for such a word
 * is locked unticked and a Judge's is free (the card warns when it is ticked).
 * @param {MaskedActor | null | undefined} actor
 * @returns {string[]}
 */
export function ruledOutCircumstances(actor) {
  return disguiseOf(actor)?.kind === DISGUISE_KIND.individual ? [CIRCUMSTANCE.persona] : [];
}

/**
 * Lift every mask in the world: each world actor's and each unlinked token's
 * synthetic actor's, one after another. The uninstall runs it before stripping,
 * since a mask leaves a false name in core's own fields.
 * @returns {Promise<number>} how many masks were lifted
 */
export async function revealAllDisguises() {
  let lifted = 0;
  for (const actor of worldActors()) {
    if (ownFlag(actor) && (await takeOffDisguise(actor))) lifted++;
  }
  return lifted;
}

/**
 * Keep the combat tracker on the face. A combatant takes its name and image
 * from its token once, when the document is initialised, and a token update
 * never initialises it again. On every seat, a token update that writes the
 * mask flag resets the combatants of that token, so a row made before the mask
 * shows the face while it is worn and the truth once it is off.
 */
export function installDisguiseTracker() {
  Hooks.on("updateToken", (token, changes) => {
    const touched = changes.flags?.[MODULE_ID];
    if (!touched || Object.keys(touched).every((key) => !key.endsWith(FLAG_DISGUISE))) return;
    const combats = loadedCombats();
    if (!combats) return;
    let reset = false;
    for (const combat of combats) {
      for (const combatant of combat.combatants) {
        if (combatant.tokenId !== token.id || combatant.sceneId !== token.parent?.id) continue;
        combatant.reset();
        reset = true;
      }
    }
    if (reset) void combatTracker()?.render();
  });
}

/**
 * The world's combats, or undefined before they are loaded.
 * @returns {typeof game.combats | undefined}
 */
function loadedCombats() {
  return typeof game === "undefined" ? undefined : game.combats;
}

/**
 * The combat tracker, or undefined before it is drawn.
 * @returns {typeof ui.combat | undefined}
 */
function combatTracker() {
  return typeof ui === "undefined" ? undefined : ui.combat;
}
