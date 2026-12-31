/* global game, ui, Hooks, foundry, ChatMessage */
/**
 * Defeating a container's lock — by picking it, or by breaking the container.
 *
 * A pick is the character's own Lockpicking throw (`pickThrow`, the throw a
 * door's pick makes); a bash is a door's bash (`bashAttempt`, `bashCard`: the
 * basher's own Dungeonbashing throw, the plan, the die and the card). Neither
 * invents a target of its own. RAW constraint enforced: gloves block lockpicking (RR p. 145).
 */
import { MODULE_ID, HOOKS, ITEM_FLAGS } from "./constants.mjs";
import { containerOf, isLocked, setOpened, setJammed, goodsIn, isFragile, lockBypass } from "./containers.mjs";
import { slug, SLOT, outcomeFires } from "../lib/vocab.mjs";
import { heldAbility, holdsAbility } from "../lib/capabilities.mjs";
import { isWorn, slotsOf, declaresSlots } from "../lib/item-model.mjs";
import { proficiencyRows } from "../lib/typed-modifiers.mjs";
import { makeLoc, unset } from "../lib/util.mjs";
import { naturalOf } from "../lib/throws.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { askBash, bashAttempt, bashCard } from "../formation/doors.mjs";
import { equipmentSets } from "./rules.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const METHOD_PREFIX = "ACKS-EQUIPMENT.lock.method";

/** The bash's refusal where its tables did not load: one warning to the presser, and the answer the callers read as `.ok`. */
function refuseBash({ docIds }) {
  notifyGuidance("warn", game.i18n.format("ACKS-LIB.tables.unloaded", { docs: docIds.join(", ") }));
  return { ok: false, reason: "tablesUnloaded" };
}

/**
 * The Lockpicking throws a lock is picked with, as party-check configs
 * (`formation/party-rolls.mjs` `resolveCheck`): the character's own held ability,
 * never the Adventuring figure, read at the method's throw (`rollKey`). `any` has
 * no method and reads the ability's default throw, for an ability that states
 * none. The one reading of a pick, a door's (`formation/door-plan.mjs`) and a
 * chest's alike; its name pattern is also what says a character can pick a lock.
 */
export const PICK_CHECKS = Object.freeze(Object.fromEntries([["hasty", "hasty"], ["methodical", "methodical"], ["any", null]].map(([mode, rollKey]) => [mode, {
  flagKey: "doorLockpicking",
  capability: "kw:lockpicking",
  advKey: null,
  pattern: /lock\s*pick|pick\s*locks?|open\s*locks?/i,
  rollKey,
}])));

/**
 * Proficiency names that break a container. Matched loosely because the books
 * rename them across editions and the shipped system compendium, the RR register
 * and a hand-made item all spell them differently — "Dungeon Bashing" /
 * "Dungeonbashing Expertise". Matching on a normalised prefix covers all of
 * them without this module keeping a rename table it would have to maintain.
 *
 * Only `canBash` reads it, to show the control. The throw is the party check's
 * (`PARTY_CHECKS.dungeonbashing` in `formation/party-rolls.mjs`, a name pattern
 * of its own), and this list must track that pattern: where they disagree the
 * control can show and the press refuse, or hide where the throw would be found.
 */
const BASH_NAMES = ["dungeonbashing", "dungeonbash", "bashing"];

/** A name read as a Lockpicking ability's, spelled as written or run together ("Lock-picking"). */
const isPickName = (name) => PICK_CHECKS.any.pattern.test(name) || PICK_CHECKS.any.pattern.test(slug(name));
const isBashName = (name) => BASH_NAMES.some((want) => slug(name).startsWith(want));

/** The actor's item with this id, or null. */
export const heldItem = (actor, id) => [...(actor?.items ?? [])].find((item) => item.id === id) ?? null;

/**
 * Whether a failed pick breaks in the lock: the unmodified die falls in the band
 * an outcome row of the ability states for this method. A row for no method
 * applies to every method; an ability with no such row, or a row whose band is
 * not imported, jams nothing.
 * @param {object[]|null} effects The ability's effect rows.
 * @param {"hasty"|"methodical"|"any"} mode
 * @param {number|null} natural The unmodified die.
 * @returns {boolean}
 */
export function jamFires(effects, mode, natural) {
  const band = (Array.isArray(effects) ? effects : []).find((row) => row?.type === "outcome" && row.trigger === "naturalBand"
    && Number.isInteger(row.naturalMax) && row.naturalMax >= 1 && (!row.appliesToRoll || row.appliesToRoll === mode));
  return Boolean(band) && outcomeFires(band, { natural }) === true;
}

/** The proficiency whose own outcome rows stand in place of the skill's (RR p. 113). */
const LOCK_EXPERTISE = Object.freeze({ token: "kw:lockpickingexpertise", pattern: /lock\s*picking\s*expertise/iu, defId: "def.prof.lockpickingExpertise", cite: "RR p.113" });

/**
 * The outcome rows a pick's jam is read from: the held Lockpicking Expertise's
 * row for the method where it states one (a band of zero jams nothing), else the skill's own.
 * @param {Actor.Stored} actor
 * @param {object[]|null|undefined} own the skill's effect rows
 * @param {"hasty"|"methodical"|"any"} mode
 * @returns {object[]|null}
 */
function pickOutcomes(actor, own, mode) {
  const held = proficiencyRows(actor, LOCK_EXPERTISE);
  const states = (/** @type {object[]} */ rows) => rows.filter((row) => row.type === "outcome" && row.trigger === "naturalBand" && row.appliesToRoll === mode && Number.isInteger(row.naturalMax));
  const expert = held ? [held.rows, held.library].map(states).find((rows) => rows.length) : null;
  return expert ?? own ?? null;
}

/**
 * The methods this character's own Lockpicking states a throw for, among
 * `hasty` and `methodical`: empty for an ability with one throw and no method,
 * which is rolled as it stands. Loaded here, not at the top: the party check pulls
 * in the Foundry-bound half of the module.
 * @param {Actor.Stored} actor
 * @returns {Promise<string[]>}
 */
export async function pickModes(actor) {
  const { resolveCheck } = await import("../formation/party-rolls.mjs");
  const { warmBorrowedClasses } = await import("../abilities/ability-rolls.mjs");
  await warmBorrowedClasses(actor);
  return ["hasty", "methodical"].filter((mode) => {
    const check = resolveCheck(actor, PICK_CHECKS[mode]);
    return Boolean(check) && !check.auto && Number.isFinite(check.target) && check.rollKey === mode;
  });
}

/**
 * Throw a character's own Lockpicking at one method, with `extra` on the die
 * (a lock's modifier), and read whether a failure breaks the pick: the throw's
 * die, the check it resolved and the card row, and `jams`, true where the throw
 * failed on a natural die in the imported band for the method (`pickOutcomes`). Null
 * where the character has no figure to throw, or one needs a figure not
 * imported; nothing is rolled then. The one throw a door's pick and a chest's
 * both make.
 *
 * @param {Actor.Stored} actor
 * @param {"hasty"|"methodical"|"any"} mode
 * @param {object} [opts]
 * @param {number} [opts.extra] a bonus on the die beyond the check's own
 * @returns {Promise<{roll: Roll|null, check: object, row: object, natural: number|null, jams: boolean}|null>}
 */
export async function pickThrow(actor, mode, { extra = 0 } = {}) {
  const { rollCheckFor } = await import("../formation/party-rolls.mjs");
  const rolled = await rollCheckFor(actor, PICK_CHECKS[mode], { extra });
  if (!rolled?.row) return null;
  const { roll, check, row } = rolled;
  const natural = naturalOf(roll);
  const effects = heldItem(actor, check.itemId)?.getFlag?.(MODULE_ID, "extras")?.effects;
  return { roll, check, row, natural, jams: !row.success && jamFires(pickOutcomes(actor, effects, mode), mode, natural) };
}

/** Names that read as handwear, for gear nobody has annotated. */
const GLOVE_NAME = /\bglove|gauntlet/i;

/**
 * Is the character wearing gloves? RR p. 145 blocks pickpocketing, lockpicking
 * and trap-breaking while gloved.
 *
 * Tests WORN, never `system.equipped` — a plain `item` carries no `equipped`
 * field (see docs/equipment/DECISIONS.md, "A worn-check gated on
 * `system.equipped` never fires (2026-09-22)").
 *
 * The hands slot answers it outright once gear is annotated; the name test is
 * the fallback for gear that is not, because gloves are ordinary equipment a
 * table may hand-make and no curated list would hold them all.
 */
export function wearingGloves(actor) {
  return Boolean(actor?.items?.find((i) => {
    if (!isWorn(i)) return false;
    return declaresSlots(i) ? slotsOf(i).includes(SLOT.hands) : GLOVE_NAME.test(i.name ?? "");
  }));
}

/**
 * Roll one of an actor's abilities through the abilities feature, with `extra`
 * on the die.
 *
 * Returns `{ rolled: false }` when the roll cannot be made here — no ability,
 * no roller, or the ability carries no throw. The caller reports that rather
 * than substituting a number.
 */
async function rollProficiency(item, { extra = 0 } = {}) {
  const api = globalThis.acksExtras?.abilities;
  if (!api?.rollAbility) return { rolled: false, reason: "noAbilitiesModule" };
  // rollsOf is the module's single read path; an ability with no throw is a
  // real answer, not a failure to look.
  const rolls = api.rollsOf?.(item) ?? [];
  if (!rolls.length) return { rolled: false, reason: "noThrow" };

  // Rolled without the dialog: this path reads the result to open the lock.
  const result = await api.rollAbility(item, rolls[0].key, { skipDialog: true, bonus: extra });
  // `success` is null when the target could not be resolved — a shared item, or
  // a ladder with no character behind it. Unknown is not failure.
  return { rolled: true, success: result?.success ?? null, total: result?.total ?? null };
}

/**
 * Ask how a lock is picked, where the character's Lockpicking states a throw for
 * more than one method. Dismissing the question picks nothing.
 * @param {string[]} modes
 * @param {string} name the container
 * @returns {Promise<string|null>} the method chosen, or null
 */
async function askPickMode(modes, name) {
  const loc = makeLoc(METHOD_PREFIX);
  const chosen = await foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("title"), icon: "fa-solid fa-key" },
    content: `<p>${loc("hint", { name: foundry.utils.escapeHTML(String(name ?? "")) })}</p>`,
    buttons: modes.map((mode, i) => ({ action: mode, default: i === 0, icon: "fa-solid fa-key", label: loc(mode), callback: () => mode })),
  });
  return modes.includes(chosen) ? chosen : null;
}

/** The pick's card in chat: the throw's own row, and what it did to the lock. */
async function postPickCard(actor, container, { roll, row }, outcome, emphasis, detail) {
  const { renderRollCard } = await import("../lib/roll-card.mjs");
  const shown = { name: actor.name, detail, total: row.total, ...(row.target == null ? {} : { target: row.target }), targetTooltip: row.sourceTip, decided: row.decided, outcome, emphasis };
  const content = renderRollCard({ title: game.i18n.format("ACKS-EQUIPMENT.lock.pickCard", { name: container.name }), subtitle: actor.name, sections: [{ rows: [shown] }] });
  await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor }), ...(roll ? { rolls: [roll] } : {}) });
}

/**
 * Attempt to pick a container's lock, as the door's pick does: with the
 * character's own Lockpicking at the method (`opts.mode`, else asked where the
 * ability states a throw for each of hasty and methodical), the lock's modifier on
 * the die, and a jam where the failed die falls in the ability's imported band
 * (the lock then cannot be picked again until the Judge clears it). An ability
 * with one throw and no method is rolled as it stands, and so is a throw the party
 * check does not read, with the lock's modifier on the die. No clock time is spent.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} container
 * @param {object} [opts]
 * @param {"hasty"|"methodical"} [opts.mode] the method, where the caller already knows it
 * @returns {Promise<{ok:boolean, reason?:string, success?:boolean|null, jammed?:boolean}>}
 */
export async function pickLock(actor, container, { mode = null } = {}) {
  if (!isLocked(container)) return { ok: false, reason: "notLocked" };

  if (wearingGloves(actor)) {
    notify("warn", "gloved");
    return { ok: false, reason: "gloved" };
  }

  const ability = heldAbility(actor, PICK_CHECKS.any.capability, isPickName);
  if (!ability) {
    notify("warn", "noPickProficiency", { name: actor?.name });
    return { ok: false, reason: "noProficiency" };
  }

  const record = containerOf(container);
  if (record?.jammed) {
    notify("warn", "pickJammed", { name: container.name });
    return { ok: false, reason: "jammed" };
  }

  const modes = await pickModes(actor);
  const how = modes.includes(mode) ? mode : modes.length > 1 ? await askPickMode(modes, container.name) : (modes[0] ?? "any");
  if (!how) return { ok: false, reason: "cancelled" };

  const lockMod = Number(record?.lockMod) || 0;
  const thrown = await pickThrow(actor, how, { extra: lockMod });
  let success;
  let jams = false;
  if (thrown) {
    success = Boolean(thrown.row.success);
    jams = thrown.jams;
  } else {
    // A throw the party check does not read (a flat target, a name it does not match) is rolled
    // as the ability states it: no method, no jam, the lock's modifier still on the die.
    const rolled = await rollProficiency(ability, { extra: lockMod });
    if (!rolled.rolled) {
      notify("info", `manual.${rolled.reason}`, { ability: ability.name });
      return { ok: false, reason: rolled.reason };
    }
    // An unresolved target leaves the outcome to the table: the roll is in chat,
    // and the Judge opens the lock (or does not) with the manual control.
    if (rolled.success === null) {
      notify("info", "manual.unresolved", { name: container.name });
      return { ok: true, success: null };
    }
    success = rolled.success;
  }

  const modText = lockMod ? `${lockMod < 0 ? "−" : "+"}${Math.abs(lockMod)} ${game.i18n.localize("ACKS-EQUIPMENT.lock.mod")}` : "";
  const said = (key, level, emphasis) => thrown
    ? postPickCard(actor, container, thrown, game.i18n.format(`ACKS-EQUIPMENT.lock.${key}`, { name: container.name }), emphasis, modText)
    : notify(level, key, { name: container.name });
  if (success) {
    await setOpened(container, true);
    await said("picked", "info", "success");
    Hooks.callAll(HOOKS.LOCK_PICKED, actor, container);
    return { ok: true, success: true };
  }
  if (jams) await setJammed(container, true);
  await said(jams ? "pickJams" : "pickFailed", "warn", "failure");
  return { ok: true, success: false, jammed: jams };
}

/**
 * Attempt to break a container open, as a door is bashed: the character's own
 * Dungeonbashing throw through `bashAttempt` (alone and unaided: no partner,
 * crowbar, size or Judge's term), and the door's card (`bashCard`) naming the
 * container. A jammed lock does not stop a bash.
 *
 * On success the container is DESTROYED, not merely opened — that is what
 * bashing a chest does. Its contents spill onto the actor, except that a
 * container marked `fragile` takes its contents with it: bashing a crate of
 * potions is how you end up with no potions.
 *
 * Contents are only ever destroyed for a `fragile` container, and the caller is
 * expected to have confirmed — see the sheet control, which asks first.
 *
 * Refused, with a warning at the press and no die rolled, as `{ok: false,
 * reason: "noThrow"}` where the character has no Dungeonbashing throw,
 * `{ok: false, reason: "missing", missing}` where a figure the bash needs is
 * not imported (`missing` names them), and `{ok: false, reason: "noContainer"}`
 * with no container. A rolled bash answers `{ok: true, success, botch, damage,
 * natural, total}`; `damage` is the rebound the card reports and never writes.
 * The bash is an entry of the equipment's set (the door's figures are the
 * formation's): where those tables did not load it throws no die, warns once,
 * and answers `{ok: false, reason: "tablesUnloaded"}`.
 *
 * With `ask` a right click's `event` opens the override board first (`askBash`),
 * and `confirm` is then asked before the die, since a bash cannot be undone. The
 * board closed or saved, or a refusal to confirm, answers `{ok: false, reason:
 * "closed"}`, and nothing is rolled.
 *
 * @param {Actor} actor
 * @param {Item} container
 */
export const bashOpen = equipmentSets.bash.command(async (actor, container, /** @type {{ask?: boolean, event?: Event|null, confirm?: (() => Promise<unknown>)|null}} */ { ask = false, event = null, confirm = null } = {}) => {
  if (!container) return { ok: false, reason: "noContainer" };

  const edit = ask ? await askBash({ actor, title: game.i18n.format("ACKS-EQUIPMENT.lock.bashCard", { name: container.name }), event }) : null;
  if ((ask && !edit) || (confirm && !(await confirm()))) return { ok: false, reason: "closed" };
  const attempt = await bashAttempt({ actor, edit });
  if (!attempt.ok) {
    notify("warn", attempt.reason === "missing" ? "bashMissing" : "bashNoThrow", { name: actor?.name });
    return { ok: false, reason: attempt.reason, ...(attempt.reason === "missing" ? { missing: attempt.missing } : {}) };
  }

  const { success, botch, damage, natural, total } = attempt;
  await bashCard({
    actor,
    attempt,
    opened: game.i18n.localize("ACKS-EQUIPMENT.lock.bashBreaks"),
    flavor: game.i18n.format("ACKS-EQUIPMENT.lock.bashCard", { name: foundry.utils.escapeHTML(String(container.name ?? "")) }),
  });
  if (success) await destroyContainer(actor, container);
  return { ok: true, success, botch, damage, natural, total };
}, { refuse: refuseBash });

/**
 * Break the container: contents spill (or break, if fragile), then it is gone.
 * Separate from bashOpen so a Judge can apply the outcome without a roll.
 */
export async function destroyContainer(actor, container) {
  const contents = goodsIn(actor, container.id);
  const fragile = isFragile(container);

  if (contents.length) {
    if (fragile) {
      await actor.deleteEmbeddedDocuments("Item", contents.map((i) => i.id));
      notify("warn", "bashedFragile", { name: container.name, n: contents.length });
    } else {
      // Spilled, not destroyed: nothing is deleted by a UI action unless the
      // rule says it breaks.
      await actor.updateEmbeddedDocuments(
        "Item",
        contents.map((i) => ({ _id: i.id, [`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`]: unset() })),
      );
      notify("info", "bashedSpilled", { name: container.name, n: contents.length });
    }
  } else {
    notify("info", "bashed", { name: container.name });
  }

  Hooks.callAll(HOOKS.CONTAINER_BASHED, actor, container, { fragile });
  await actor.deleteEmbeddedDocuments("Item", [container.id]);
  return true;
}

/** Is a lock-defeating action available to this actor at all? */
export const canPick = (actor) => holdsAbility(actor, PICK_CHECKS.any.capability, isPickName);
/**
 * Whether the Bash control is shown: the character holds an ability `isBashName`
 * reads, or its sheet stores an Adventuring Dungeonbashing figure (the field
 * `adventuringThrow` reads first: null and "" are none). It answers where the
 * door's throw could find a figure and decides nothing; `bashOpen` refuses at
 * the press where it finds none. Synchronous, because the sheets call it while
 * drawing, so it does not resolve the party check.
 */
export function canBash(actor) {
  const raw = actor?.system?.adventuring?.dungeonbashing;
  return (raw != null && raw !== "" && Number.isFinite(Number(raw))) || holdsAbility(actor, null, isBashName);
}

/**
 * Settle whether a locked container may be opened by `action` (`unlock`,
 * `empty` or `unmake`) without beating its lock, and say so when it cannot or
 * when only the Judge's seat lets it through (`lockBypass`). Resolves false for
 * a Player with no key, who is told what was refused, and true otherwise; a
 * Judge's pass without the key carries a warning naming the action.
 */
export async function passLock(actor, container, action) {
  const { allowed, warn } = lockBypass(actor, container);
  if (allowed && !warn) return true;
  const data = {
    name: container.name,
    actor: actor?.name ?? "",
    action: game.i18n.localize(`ACKS-EQUIPMENT.lock.bypassAction.${action}`),
  };
  notifyGuidance("warn", game.i18n.format(allowed ? "ACKS-EQUIPMENT.lock.bypassWarn" : "ACKS-EQUIPMENT.lock.bypassBlocked", data));
  return allowed;
}

/** Localised notification; falls back to the key when unlocalised. */
function notify(level, key, data = {}) {
  const full = `ACKS-EQUIPMENT.lock.${key}`;
  const msg = game.i18n?.has?.(full) ? game.i18n.format(full, data) : full;
  notifyGuidance(level, msg);
  void containerOf;
}
