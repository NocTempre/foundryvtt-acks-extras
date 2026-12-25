/* global game, Hooks, console */
/**
 * A character's scarring standing as an Active Effect (RR p. 517): the standing
 * the recorded wounds add up to (`woundStanding`), written as one managed effect
 * whose roll parts carry what the standing carries, so an influence reaction
 * roll and a Disguise throw read it without knowing wounds.
 *
 * `scarringPlan` is the one reading of what the effect should be; the writer
 * and the Effects row read it or the effect it wrote. Every figure is the
 * Judge's own import (`scarringRule`): with the scarring row not imported there
 * is no plan and nothing is written, an effect already held is left alone, and
 * a standing below notable holds none. The parts, in the order the row lists
 * them:
 *
 * - intimidation: a `reaction` part narrowed to the intimidation tone;
 * - other reactions: a `reaction` part narrowed to every other tone;
 * - impersonation (notable): a `throw` part on the Disguise proficiency;
 * - impersonation barred (gruesome): a `throw` part of mode `bar`, with no figure.
 *
 * A throw part names `when: "impersonation"`, a circumstance the Disguise throw's
 * roll window offers as a box: unticked, the throw reads the part as pending and
 * never adds it; ticked, the figure is added and the bar stops a player's throw.
 * The lib reader keeps a part's label at the effect, so every part shares the effect's
 * label and its cite; each part's own `label` is the sheet's wording for it.
 *
 * There is only ever one such effect on a character, rewritten whole where its
 * parts differ. It is written by the client that made the change to a wound
 * (a wound created, deleted, suppressed or re-enabled, or its tier or scar count
 * written), and only by a seat that owns the character; a hand cannot delete
 * it. Where the effect's decisions were made is `docs/character-sheet/DECISIONS.md`.
 */
import { MODULE_ID, LANG, WOUND_FLAG } from "./constants.mjs";
import { FLAG_ROLL_MODS } from "../lib/constants.mjs";
import { managedDelete, registerManagedEffect } from "../lib/managed-effects.mjs";
import { signed } from "../lib/frame-model.mjs";
import { scarringModifiers, scarringRule } from "../lib/wounds.mjs";
import { characterSheetSets, refuseQuiet } from "./rules.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE, CIRCUMSTANCE, INFLUENCE_TONES } from "../lib/vocab.mjs";
import { isWoundEffect, woundStanding } from "./wounds.mjs";

const loc = makeLoc(LANG);

/** The flag under `flags["acks-extras"]` that marks the scarring effect and holds the standing it was written for. */
export const SCARRING_EFFECT_FLAG = "scarringEffect";

/** The icon the scarring effect wears: a core `icons/svg` path, referenced and never copied. */
const ICON = "icons/svg/skull.svg";

/** The proficiency a throw part is read on. */
const DISGUISE_REF = "kw:disguise";

/** The circumstance a throw part waits on; a throw that does not name it tells the part and never adds it. */
const IMPERSONATION = CIRCUMSTANCE.impersonation;

/** The tone a gruesome standing's intimidation figure is read on. */
const INTIMIDATION = "intimidation";

/** The parts' names, in the order the row lists them. */
const NAMES = Object.freeze(["intimidation", "impersonation", "barred", "otherReactions"]);

/** The key a part of one name carries in the roll-mod flag. */
const keyOf = (name) => `scarring${name[0].toUpperCase()}${name.slice(1)}`;

/** One part's words: `intimidation +2`, `impersonation barred`. */
function phrase(key, value) {
  return loc(`scarring.phrase.${key}`, { figure: Number.isFinite(value) ? signed(value) : "" });
}

/**
 * What a character's scarring effect should be now, or null where the scarring
 * row is not imported. `wanted` is false below notable and where the standing
 * carries no part; `rollMods` is lib's flag.
 * @param {object} actor
 * @param {{exclude?: string|null}} [options] a wound to leave out of the standing, one that is being deleted
 * @returns {{wanted: boolean, tier: string, name: string, rollMods: object|null}|null}
 */
export function scarringPlan(actor, { exclude = null } = {}) {
  const rule = scarringRule();
  if (!rule) return null;
  const standing = woundStanding(actor, rule, { exclude });
  const mods = scarringModifiers(standing, rule);
  const name = loc("wounds.standing", { tier: loc(`wounds.tier.${standing.tier}`) });
  const part = (key, on, extra) => ({ on, key: keyOf(key), label: loc("scarring.part", { part: phrase(key, extra.value) }), ...extra });
  const others = Object.keys(INFLUENCE_TONES).filter((tone) => tone !== INTIMIDATION);
  const parts = [];
  if (mods.intimidation) parts.push(part("intimidation", "reaction", { value: mods.intimidation, tones: [INTIMIDATION] }));
  if (mods.impersonation) parts.push(part("impersonation", "throw", { value: mods.impersonation, ref: DISGUISE_REF, when: IMPERSONATION }));
  if (mods.impersonationBarred) parts.push(part("barred", "throw", { ref: DISGUISE_REF, when: IMPERSONATION, mode: "bar" }));
  if (mods.otherReactions) parts.push(part("otherReactions", "reaction", { value: mods.otherReactions, tones: others }));
  return {
    wanted: parts.length > 0,
    tier: standing.tier,
    name,
    rollMods: parts.length ? { id: null, label: name, cite: rule.cite ?? "", sourceAlignment: null, parts } : null,
  };
}

/** Is this the character's scarring effect? */
export const isScarringEffect = (effect) => Boolean(effect?.getFlag?.(MODULE_ID, SCARRING_EFFECT_FLAG));

/** The scarring effects a character carries: the one, and any stray a hand made by copying it. */
export const scarringEffects = (actor) => [...(actor?.effects ?? [])].filter(isScarringEffect);

/** The parts an effect's roll-mod flag holds as `{name, part}`, in the order the row lists them. */
function partsOf(effect) {
  const parts = effect?.flags?.[MODULE_ID]?.[FLAG_ROLL_MODS]?.parts;
  const list = Array.isArray(parts) ? parts : [];
  return NAMES.map((name) => ({ name, part: list.find((p) => p?.key === keyOf(name)) })).filter((p) => p.part);
}

/** The row's line: each part's words in the order the row lists them, `Intimidation +2 · impersonation barred · other reactions −2`. */
export function scarringEffectLine(effect) {
  const [first, ...rest] = partsOf(effect).map(({ name, part }) => phrase(name, part.value));
  return first ? [first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(" · ") : "";
}

/** The row's tooltip: each part's label with the page it is read from. */
export function scarringEffectTip(effect) {
  const flag = effect?.flags?.[MODULE_ID]?.[FLAG_ROLL_MODS];
  const cite = flag?.cite ? ` (${flag.cite})` : "";
  return partsOf(effect).map(({ part }) => `${part.label}${cite}`).join(" · ");
}

/** Does an effect carry exactly the plan: its name, its standing and its roll-mod flag? */
function carries(effect, plan) {
  const flag = effect.flags?.[MODULE_ID];
  return effect.name === plan.name && flag?.[SCARRING_EFFECT_FLAG]?.tier === plan.tier && JSON.stringify(flag?.[FLAG_ROLL_MODS] ?? null) === JSON.stringify(plan.rollMods);
}

/** One write at a time per character, so two changes in a row cannot create two effects. */
const queue = new Map();

/**
 * Write the character's scarring effect to what `scarringPlan` gives now: rewrite
 * the one it holds where its parts differ (never `disabled`), create it where
 * there is none, delete it where none is wanted. Writes nothing where the
 * scarring row is not imported, for a seat that does not own the character, or
 * for anything but a character.
 * @param {object} actor
 * @param {{exclude?: string|null}} [options] a wound to leave out of the standing, one that is being deleted
 * @returns {Promise<"written"|"deleted"|"none"|null>} what was done: `none` where no effect is wanted and none was held; null where nothing could be written
 */
export function writeScarringEffect(actor, options = {}) {
  if (!actor || actor.type !== ACTOR_TYPE.character || !actor.isOwner) return Promise.resolve(null);
  const run = (queue.get(actor.id) ?? Promise.resolve()).catch(() => {}).then(() => write(actor, options));
  queue.set(actor.id, run);
  return run.finally(() => {
    if (queue.get(actor.id) === run) queue.delete(actor.id);
  });
}

/** The body of `writeScarringEffect`, run in its character's turn. It is an entry of the wounds set: a pass whose document did not load writes nothing and answers null. */
const write = characterSheetSets.wounds.command(async (actor, options) => {
  const plan = scarringPlan(actor, options);
  if (!plan) return null;
  const [mine, ...strays] = scarringEffects(actor);
  if (!plan.wanted) {
    if (!mine) return "none";
    await actor.deleteEmbeddedDocuments("ActiveEffect", [mine, ...strays].map((e) => e.id), managedDelete());
    return "deleted";
  }
  if (strays.length) await actor.deleteEmbeddedDocuments("ActiveEffect", strays.map((e) => e.id), managedDelete());
  const marker = { tier: plan.tier };
  if (mine) {
    if (!carries(mine, plan)) await mine.update({ name: plan.name, [`flags.${MODULE_ID}.${SCARRING_EFFECT_FLAG}`]: marker, [`flags.${MODULE_ID}.${FLAG_ROLL_MODS}`]: plan.rollMods });
    return "written";
  }
  await actor.createEmbeddedDocuments("ActiveEffect", [
    {
      name: plan.name,
      img: ICON,
      transfer: false,
      disabled: false,
      flags: { [MODULE_ID]: { [SCARRING_EFFECT_FLAG]: marker, [FLAG_ROLL_MODS]: plan.rollMods } },
    },
  ]);
  return "written";
}, { refuse: refuseQuiet });

/** Whether an update to a wound moves what the standing reads: its switch or its record. */
const movesStanding = (changes) => Boolean(changes) && ("disabled" in changes || changes.flags?.[MODULE_ID]?.[WOUND_FLAG] !== undefined);

/** Rewrites the effect on the client that made a change to a wound. */
async function onWoundChange(effect, options, userId, { exclude = null } = {}) {
  if (userId !== game.userId || !isWoundEffect(effect) || !effect.parent) return;
  try {
    await writeScarringEffect(effect.parent, { exclude });
  } catch (error) {
    console.error(`${MODULE_ID} | the scarring effect could not be written`, error);
  }
}

/**
 * Claims the scarring effect's marker, so a hand cannot delete it, and watches
 * wounds for the changes that move the standing. Called once at init.
 */
export function registerScarringEffect() {
  registerManagedEffect(SCARRING_EFFECT_FLAG, "ACKS-CHARACTER.scarring.owner");
  Hooks.on("createActiveEffect", (effect, options, userId) => onWoundChange(effect, options, userId));
  Hooks.on("updateActiveEffect", (effect, changes, options, userId) => (movesStanding(changes) ? onWoundChange(effect, options, userId) : undefined));
  Hooks.on("deleteActiveEffect", (effect, options, userId) => onWoundChange(effect, options, userId, { exclude: effect.id }));
}
