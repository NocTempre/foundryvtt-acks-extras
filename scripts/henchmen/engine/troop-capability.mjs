/* global game */
/**
 * `troopCapability(subject)`: what a character can do for a hired unit, read
 * from the world and handed to `rules/troop-capability.mjs`. The one answer a
 * hired mercenary officer, a marshal, a henchman and a player's character all
 * take, so a press that sets or reads a unit's officer runs the same code
 * whoever stands in the slot: the chart's drop, a group hire, the officer
 * select and the group sheet's figures all ask here and nothing else reads a
 * specialist type for it.
 *
 * `subject` is an actor or a market candidate. Which source answers is chosen
 * here, once:
 * - a mercenary officer (a hired actor's recorded `rolled.specialistType`, or
 *   a market row's): the imported row of his rank plus his Charisma modifier
 *   where his scores were rolled, with no proficiency read on top;
 * - a marshal: commands no troops of his own;
 * - any other character (a PC, a henchman): his Charisma modifier plus the
 *   non-situational rows of the powers that raise hirelings' morale, with the
 *   situational rows and the powers named with no figure listed, not counted;
 * - a monster, and a market row that is neither an officer nor a marshal:
 *   nothing (`command` is null).
 *
 * Registered as the lib service `troop-capability` (`of(subject)`) when this
 * file loads, which its importers do before any window opens.
 */
import { MODULE_ID, FLAG_RECORD } from "../constants.mjs";
import { optTable, peeking } from "../../lib/tables.mjs";
import { capabilityOf, roleOfType } from "../rules/troop-capability.mjs";
import { henchmenSets } from "../rules.mjs";
import { collectEffectModifiers, unvaluedPowers } from "../effects.mjs";
import * as adapter from "../acks-adapter.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { attributeModifier } from "../../lib/actor-read.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../../lib/vocab.mjs";
import * as services from "../../lib/services.mjs";

/** The Manual of Arms proficiency a trainer's rank is counted from (RR 114). */
const MANUAL_OF_ARMS = "Manual of Arms";

/** The imported mercenary-officer row for a title, or null where none is read. */
const officerRow = (title) => (optTable("wages", "mercenaryOfficers")?.rows ?? []).find((r) => r.title === title) ?? null;

/**
 * The level a mercenary officer's rank begins at (RR 171), read from his row; null for any other specialist type and where the row reads none.
 * @param {string} specialistType
 * @returns {number|null}
 */
export function rankLevelOf(specialistType) {
  const role = roleOfType(specialistType);
  const level = role?.role === "officer" ? officerRow(role.title)?.level : null;
  return Number.isInteger(level) ? level : null;
}

/** Is the subject an actor rather than a market candidate? */
const isActor = (subject) => subject?.documentName === "Actor" || (typeof subject?.getFlag === "function" && Boolean(subject.system));

/** The label of a part the module makes, in the world's language. */
const say = (key) => game.i18n.localize(`ACKS-HENCHMEN.capability.${key}`);

/** The facts `capabilityOf` reads, for a market candidate. */
function candidateFacts(candidate) {
  const role = roleOfType(candidate.specialistType);
  const cha = Number.isInteger(candidate.attributes?.cha) ? attributeModifier(candidate.attributes.cha) : null;
  if (role?.role === "officer") return { kind: "officer", row: officerRow(role.title), chaMod: cha };
  if (role?.role === "marshal") return { kind: "marshal", specialistType: candidate.specialistType };
  return { kind: "none" };
}

/** The words that name a missile fighting style and a bow Weapon Focus, and the mounted skills (RR 114). */
const MISSILE_STYLE = /missile/i;
const BOW_FOCUS = /bow/i;
const MOUNTED_SKILLS = ["Riding", "Mounted Combat"];

/** An ability item's name with the picks recorded for it, as one string to read words from. */
const abilityText = (item) => [item.name, ...(Array.isArray(item.flags?.[MODULE_ID]?.extras?.selections) ? item.flags[MODULE_ID].extras.selections : [])].join(" ");

/**
 * What an actor holds that opens troop types to train (RR 114): his Manual of Arms rank, a mounted
 * skill, and a missile fighting style or a bow Weapon Focus.
 */
function trainFacts(actor) {
  const abilities = [...(actor.items ?? [])].filter((i) => i.type === ITEM_TYPE.ability);
  return {
    rank: abilityRank(actor, MANUAL_OF_ARMS),
    riding: MOUNTED_SKILLS.some((name) => abilityRank(actor, name) > 0),
    missile: abilities.some((i) => {
      const text = abilityText(i);
      return MISSILE_STYLE.test(text) || (/weapon focus/i.test(text) && BOW_FOCUS.test(text));
    }),
  };
}

/** The facts `capabilityOf` reads, for an actor. */
function actorFacts(actor) {
  if (actor.type === ACTOR_TYPE.monster) return { kind: "none" };
  const record = actor.getFlag?.(MODULE_ID, FLAG_RECORD) ?? null;
  const role = roleOfType(record?.rolled?.specialistType);
  const level = adapter.getLevel(actor);
  const train = trainFacts(actor);
  if (role?.role === "officer") {
    // His scores count only where a hire rolled them.
    const rolled = Number.isInteger(record?.rolled?.attributes?.cha);
    return { kind: "officer", row: officerRow(role.title), chaMod: rolled ? adapter.getChaMod(actor) : null, train };
  }
  // A marshal trains the type his first training fixed (`special.trainsType`), else any his row names.
  if (role?.role === "marshal") return { kind: "marshal", specialistType: record.rolled.specialistType, train: { ...train, fixed: record?.special?.trainsType || null } };
  const modifiers = collectEffectModifiers(actor, "henchmanMorale").map(({ label, value, situational, condition, leading }) => ({ label, value, situational: Boolean(situational) && !leading, condition }));
  return { kind: "character", level, chaMod: adapter.getChaMod(actor), modifiers, unvalued: unvaluedPowers(actor, "henchmanMorale"), train };
}

/**
 * What a character can do for a hired unit: the morale figure and command
 * level he brings as its officer, and what he can train.
 * @param {Actor|object|null} subject an actor, or a market candidate row
 * @returns {{command: {level: number|null, moraleBonus: number|null, parts: {label: string, value: number|null, cite: string, counted: boolean}[], leads?: false}|null, train: {types: string[], open: string[], max: number|null, parts: {label: string, value: number|null, cite: string, counted: boolean}[]}}}
 *   `command` is null for a subject that cannot lead a unit (a monster, a market row that is neither officer nor marshal), and a marshal's carries `leads: false` (`leadsUnit` tests both); a null `level` or `moraleBonus` is a figure not read, never zero. `train.types` are the troop types he can train now, `train.open` the types a Judge may set a marshal to, `train.max` the troops he can hold in training at once.
 */
export function troopCapability(subject) {
  if (!subject) return capabilityOf({ kind: "none" }, say);
  // Read inside `peeking`: the org chart draws this at rest, and a press that writes from it awaits `ready` first.
  return peeking(() => capabilityOf(isActor(subject) ? actorFacts(subject) : candidateFacts(subject), say));
}

/** Loads the tables a capability reads (an officer's row, the trainable troops); a press that writes from `of` awaits it first. Never rejects. */
services.register("troop-capability", { of: troopCapability, ready: () => henchmenSets.wages.load() });
