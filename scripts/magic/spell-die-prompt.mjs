/* global game, ui, ChatMessage */
/**
 * The damage prompt of a spell whose damage row states no die: the window a
 * cast opens in place of a throw or a roll with no damage in it, and the card
 * that offers the Judge the same die for every copy.
 *
 * The window and the card are the shared die prompt's (`lib/die-offer.mjs`, the
 * strike's too) with the spell's words. The window has the spell's
 * field: it accepts whatever the row's own roll field holds and the dice roller
 * parses, a flat figure included, and refuses the rest on the window, which
 * stays open. What the seat is offered to keep the die on depends on what it may
 * write: a seat that may modify world settings keeps it on every copy of the
 * spell that has none (`spell-die.mjs`); a seat that may update its own copy of
 * the spell keeps it there, and the Judge is whispered a card whose one press
 * does the world's save; any other seat is given the field and Attack alone.
 * Closing the window cancels the attack.
 *
 * A cast asks once for a row: a thrown row is thrown once per instance and each
 * reads the answer the first gave.
 *
 * The card holds no state. What it says is read from the world when it is drawn:
 * a copy or the entry still blank (the press is offered), or none (it was saved).
 */
import { SPELL_DIE_OFFER_FLAG } from "./constants.mjs";
import { endBusy } from "../lib/busy-mark.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { makeLoc } from "../lib/util.mjs";
import { askDie, bindOffer, drawOffer, judgeSeats, offerMarkup, offerParts, postOffer, registerOfferCard } from "../lib/die-offer.mjs";
import { addAttackContributor, carrierOf } from "../lib/patches/attack-throw.mjs";
import { byCookbookId, libraryTwinReady } from "../lib/library.mjs";
import { damageBlank } from "./cast-rows.mjs";
import { planKeepForAll, blankCount, keepOn, keepForAll } from "./spell-die.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { spellOfUuid } from "./item-spell.mjs";

const SPELL_DIE_PREFIX = "ACKS-MAGIC.spellDie";
const loc = makeLoc(SPELL_DIE_PREFIX);

/** The document field a weapon's base damage formula lives in; the carrier takes the answer there for this throw. */
const DAMAGE_FIELD = "system.damage.base.formula";

const PARTS = offerParts("spell-die-offer");

const liveLookups = () => ({ byCookbookId, fromUuidSync: (uuid) => globalThis.fromUuidSync?.(uuid) });

/** Whether this seat may keep a die for every copy. */
const mayKeepForAll = () => Boolean(game.user?.can?.("SETTINGS_MODIFY"));

/**
 * Which keep this seat is offered for `spell`: `"all"` where it may modify world
 * settings, else `"copy"` where Foundry lets it update the spell item, else null.
 * @returns {"all"|"copy"|null}
 */
export function keepScopeFor(spell) {
  if (mayKeepForAll()) return "all";
  if (spell?.canUserModify?.(game.user, "update")) return "copy";
  return null;
}

/** The prompt's lang keys, and what the keep box and its parts say by what it keeps the die on. */
const WORDS = Object.freeze({
  errorMark: "data-spell-die-error",
  keys: Object.freeze({
    label: "label",
    fieldTip: "fieldTip",
    hint: "hint",
    hintNone: "hintNone",
    invalid: "invalid",
    attack: "attack",
    save: "save",
    attackTip: "attackTip",
    attackTipNone: "attackTipNone",
  }),
  keep: Object.freeze({
    all: { label: "allLabel", hint: "allHint", tip: "allTip", save: "allSaveTip" },
    copy: { label: "copyLabel", hint: "copyHint", tip: "copyTip", save: "copySaveTip" },
  }),
});

/** The formula the dice roller parses, trimmed; null for none. */
function formulaOf(text) {
  const formula = String(text ?? "").trim();
  if (!formula) return null;
  try {
    return throwsAsDamage(formula) ? formula : null;
  } catch {
    return null;
  }
}

/**
 * Open the window. Resolves `{die, keep}`, or null when it is closed.
 * @param {{scope: "all"|"copy"|null, fill: object}} options  `fill` is the strings' names: `spell`, `name`, `count`
 */
export function openSpellDieWindow({ scope, fill }) {
  return askDie({ say: loc, words: WORDS, scope, title: loc("title", fill), fill, hintFill: fill, validate: formulaOf });
}

/** The answers given, by cast and row; a thrown row asks once however many instances throw. */
const answers = new Map();
const REMEMBERED = 40;

/**
 * Ask for the die of a spell row that states none, keep it where the seat may and
 * it was ticked, and resolve it. Resolves null when the window is closed.
 *
 * @param {{caster: Actor|null, spell: Item, rowKey: string, castId?: string|null, lookups?: object}} options
 * @returns {Promise<string|null>}
 */
export async function askSpellDie({ caster, spell, rowKey, castId = null, lookups: given = null }) {
  const memo = castId ? `${castId}|${rowKey}` : null;
  if (memo && answers.has(memo)) return answers.get(memo);
  // The live lookups read the spell's twin from memory: it is loaded before the plan counts its blanks and before a keep writes.
  if (!given) await libraryTwinReady(spell);
  const lookups = given ?? liveLookups();
  const scope = keepScopeFor(spell);
  const fill = { spell: spell?.name ?? "", name: caster?.name ?? "", count: scope === "all" ? blankCount(planKeepForAll(spell, rowKey, { lookups })) : 0 };
  // A cast that opens no cast window reaches the seat here; the sheet control's busy mark ends with the window (`lib/busy-mark.mjs`).
  endBusy(spell?.uuid);
  const answer = await openSpellDieWindow({ scope, fill });
  if (!answer) return null;
  if (answer.keep && scope === "all") {
    const made = await keepForAll(spell, rowKey, answer.die, { lookups });
    if (made.failed || made.entry === "failed") notifyFault("warn", loc("keepFailed"));
  } else if (answer.keep && scope === "copy" && (await keepOn(spell, rowKey, answer.die))) {
    await offerToJudge({ caster, spell, rowKey, die: answer.die, lookups });
  } else if (answer.keep) notifyFault("warn", loc("keepFailed"));
  if (memo) {
    answers.set(memo, answer.die);
    if (answers.size > REMEMBERED) answers.delete(answers.keys().next().value);
  }
  return answer.die;
}

/**
 * The contributor's `prepare` for a spell carrier whose damage row states no
 * die: ask once for the cast, and carry the answer on this throw's weapon.
 * Resolves false, cancelling the attack, when the window is closed. Anything
 * that is not such a carrier is left to the weapon prompt.
 */
export async function prepareSpellDie(ctx) {
  const weapon = ctx?.weapon;
  const carrier = carrierOf(weapon);
  if (!carrier || !damageBlank(carrier.row)) return true;
  const spell = carrier.spellUuid ? spellOfUuid(carrier.spellUuid) : null;
  if (!spell) return true;
  const die = await askSpellDie({ caster: weapon.parent ?? null, spell, rowKey: carrier.rowKey, castId: carrier.castId });
  if (!die) return false;
  weapon.updateSource({ [DAMAGE_FIELD]: die });
  return true;
}

/* -------------------------------------------- */
/*  The offer card                               */
/* -------------------------------------------- */

/**
 * What the card says now: `sent` for a seat that cannot write the world, `offered`
 * for one that can with a copy or the entry still blank, `saved` with none, and
 * `gone` where the spell is no longer in the world.
 * @param {{count: number, mayKeep: boolean, found: boolean}} world
 * @returns {"sent"|"offered"|"saved"|"gone"}
 */
export function offerState({ count, mayKeep, found }) {
  if (!found) return "gone";
  if (count === 0) return "saved";
  return mayKeep ? "offered" : "sent";
}

/** The card's markup: the title, the sentence, the one press, what ignoring it does and what it never reaches. */
export function offerContent({ player, character, spell, die, count = 0 }) {
  return offerMarkup({ say: loc, parts: PARTS, fill: { player, character, spell, die, count }, ignoreMore: loc("offer.unlinked") });
}

/**
 * Whisper the offer to every seat that may modify world settings.
 * @returns {Promise<ChatMessage|null>} null where no seat can be told
 */
export async function offerToJudge({ caster, spell, rowKey, die, lookups: given = null }) {
  const to = judgeSeats();
  if (!to.length) return null;
  if (!given) await libraryTwinReady(spell);
  const lookups = given ?? liveLookups();
  const plan = planKeepForAll(spell, rowKey, { lookups });
  return postOffer({
    to,
    content: offerContent({ player: game.user.name, character: caster?.name ?? "", spell: spell.name, die, count: blankCount(plan) }),
    speaker: caster ? ChatMessage.getSpeaker({ actor: caster }) : undefined,
    flags: { [SPELL_DIE_OFFER_FLAG]: { die, rowKey, spellUuid: spell.uuid, spell: spell.name, character: caster?.name ?? "" } },
    failed: "the spell die offer was not sent",
  });
}

/** The line that follows a press: how many copies took the die, how many kept their own, and what became of the entry. */
export function doneLine(made) {
  const parts = [loc("offer.done", { written: made.written, kept: made.kept })];
  if (made.entry === "written") parts.push(loc("offer.entryWritten"));
  else if (made.entry === "locked") parts.push(loc("offer.entryLocked"));
  else if (made.entry === "failed") parts.push(loc("offer.entryFailed"));
  if (made.failed) parts.push(loc("offer.copiesFailed", { count: made.failed }));
  return parts.join(" ");
}

/** The lookups a drawn card reads the world's spells with; the live ones unless a test registered its own. */
let cardLookups = liveLookups;

/** Draw the card for the world as it is: the press, or the line that replaces it. */
function draw(root, offer, said = "") {
  const spell = offer.spellUuid ? spellOfUuid(offer.spellUuid) : null;
  const count = spell ? blankCount(planKeepForAll(spell, offer.rowKey, { lookups: cardLookups() })) : 0;
  const state = offerState({ count, mayKeep: mayKeepForAll(), found: Boolean(spell) });
  drawOffer(root, PARTS, { offered: state === "offered", text: said || (state === "offered" ? "" : loc(`offer.${state}`, { spell: offer.spell, die: offer.die })) });
}

/** The load of the spell's library twin a card's read waits on, or null where the card reads through lookups of its own (which hold their own); a failed load is reported by `libraryTwinReady` and the card reads what is held. */
function twinHeld(spell) {
  if (cardLookups !== liveLookups) return null;
  return libraryTwinReady(spell);
}

/** Draw the card once its spell's twin is held. The render hook is synchronous: it starts this and returns, and the card shows its markup's own state (the press offered) until the draw lands. */
function drawHeld(root, offer) {
  const held = twinHeld(offer.spellUuid ? spellOfUuid(offer.spellUuid) : null);
  if (held) void held.then(() => draw(root, offer));
  else draw(root, offer);
}

/** Draw a card and wire its one press. */
function bind(root, offer) {
  const spellOf = () => (offer.spellUuid ? spellOfUuid(offer.spellUuid) : null);
  bindOffer(root, PARTS, {
    first: () => drawHeld(root, offer),
    refresh: () => draw(root, offer),
    may: () => mayKeepForAll() && Boolean(spellOf()),
    act: async () => {
      const spell = spellOf();
      await twinHeld(spell);
      const made = await keepForAll(spell, offer.rowKey, offer.die, { lookups: cardLookups() });
      draw(root, offer, doneLine(made));
    },
    failed: "the spell die offer could not be saved",
  });
}

/**
 * Take the prompt's seat at the attack throw and draw every offer card this client renders.
 * @param {() => object} [lookups]  the world lookups a drawn card reads with
 */
export function registerSpellDiePrompt(lookups = liveLookups) {
  cardLookups = lookups;
  addAttackContributor(Object.freeze({ prepare: prepareSpellDie }));
  registerOfferCard(PARTS, SPELL_DIE_OFFER_FLAG, bind);
}
