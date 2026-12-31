/* global game, foundry, Actor, ChatMessage */
/**
 * Writing what a filled official sheet says onto a character.
 *
 * The order is forced. The class goes first, because binding one writes the
 * values a class decides (saves, attack throw, title, hit die) and the sheet's
 * copies of those become checks rather than writes. Abilities, languages,
 * gear and spells come next, because their Active Effects are what the sheet's
 * totals already include. Only then are the plain values written, and any one
 * an effect now touches is reported as a check, never written as a base. The
 * open language slots are counted on those values, and checks are read off the
 * prepared character last. See docs/character-sheet/DECISIONS.md,
 * "An editable field holds the stored value".
 *
 * Re-importing onto the same character adds what is missing and doubles
 * nothing: abilities count the copies held, gear and spells are matched by
 * name, coin is only ever credited up to the sheet's count.
 */
import { MODULE_ID, unattendedOperation } from "../../lib/constants.mjs";
import { creatorOwns, makeLoc } from "../../lib/util.mjs";
import { stripForCopy } from "../../lib/doc-copy.mjs";
import { ACTOR_TYPE, ALIGNMENTS, ITEM_TYPE, SLOT, slug } from "../../lib/vocab.mjs";
import { savesUpdateData } from "../../lib/actor-compat.mjs";
import { healRate } from "../../lib/heal-rate.mjs";
import { wearableSlots } from "../../equipment/profiles.mjs";
import { damageShownOf } from "../../equipment/properties.mjs";
import { goodsForRow } from "../../lib/bundles-logic.mjs";
import { deliverItems } from "../../lib/bundles.mjs";
import { coinTemplate, creditCoin, ownCoin } from "../../lib/money.mjs";
import { applyClass, grantFixedAwards } from "../../classes/apply.mjs";
import { FLAG_CLASSES } from "../../classes/constants.mjs";
import { normalizeHd } from "../../classes/hitpoints.mjs";
import { rankedCopies } from "../../classes/grants.mjs";
import { buysTongues, ensureLanguage, settleOpenSlots } from "../../classes/languages.mjs";
import { HAND_PLACES, placeItem } from "../../equipment/placement.mjs";
import { handsLabel, holdHands, settleHands } from "../../equipment/hands-settle.mjs";
import { wearLocation } from "../../equipment/wear.mjs";
import { refreshLoadout } from "../../equipment/enforce.mjs";
import { acReadings } from "../../equipment/loadout.mjs";
import { containedIn, isContainer, storeIn } from "../../equipment/containers.mjs";
import { isInUse, isStackable } from "../../lib/storage-logic.mjs";
import { oneAtATime } from "../../lib/item-model.mjs";
import { rollsOf, targetOf } from "../../abilities/ability-rolls.mjs";
import { enrollHenchman } from "../../henchmen/engine/hire.mjs";
import { clampScore, moraleBounds } from "../../lib/score-bounds.mjs";
import { VITALS_FLAG } from "../../lib/vitals.mjs";
import { LANG, PDF_RECORD_FLAG as RECORD_FLAG } from "../constants.mjs";
import { sizeKeyOfText } from "../vitals-form.mjs";
import { saveLabel } from "../snapshot.mjs";
import { filledValues } from "./form.mjs";
import { diceText, finite, numbers } from "./parse.mjs";
import { sheetDomain, weaponThrow } from "./export.mjs";
import { contributorsReady } from "../../lib/patches/attack-throw.mjs";
import { domainChecks, domainPagePlan, domainUpdate } from "./domain-page.mjs";
import { DOMAIN_TYPE, seenVassalsOf } from "../../lib/realm.mjs";
import { normalizeDomain } from "../../domains/domain-logic.mjs";
import { familiesOf, ledgerFor, placeFamilies } from "../../domains/domains.mjs";
import { recordOf, writeStructures } from "../../domains/structures.mjs";
import { ADVENTURING_KEYS, COIN_KEYS, MOVE_KEYS, PLACE_CONTAINER, SAVE_BOOK_KEYS, SCORE_KEYS, buildPlan } from "./plan.mjs";
import { COIN_METALS, answerGear, classUnbound, coinsHeld, isCoinOf, matchAbility, matchClass, matchHenchman, matchLanguage, matchReady, matchSpell, ownedCopies, ownedNamed, ownedWeapon, typedGear, weaponKey } from "./match.mjs";
import { notesBlock, replaceNotesBlock } from "./notes.mjs";
import { storedScoreFor, writeAgeEffect } from "../age-effect.mjs";
import { writeStartingBook } from "../../magic/spell-known-live.mjs";

const loc = makeLoc(LANG);

/** The update paths a bound class writes; with a class bound the sheet's copy is checked, not written. */
const CLASS_PATHS = new Set(["system.details.title", "system.details.xp.next", "system.hp.hd", "system.attack.throw", "system.fight.cleaves"]);
const isClassPath = (path) => CLASS_PATHS.has(path) || path.startsWith("system.saves.") || /^system\.spells\.\d\.max$/.test(path);

/** Where each sheet place puts what it lists; `worn` asks the item first. */
const PLACE_SLOT = Object.freeze({ armor: SLOT.body, mainHand: SLOT.mainHand, offHand: SLOT.offHand, head: SLOT.head, back: SLOT.back, belt: SLOT.belt, worn: SLOT.worn });
/** The item types a gear line can name. */
const GEAR_TYPES = new Set([ITEM_TYPE.item, ITEM_TYPE.weapon, ITEM_TYPE.armor]);

const same = (a, b) => String(a ?? "").replaceAll(/\s+/g, "").toLowerCase() === String(b ?? "").replaceAll(/\s+/g, "").toLowerCase();

/** A label for a field of the sheet, in this module's words. */
export function fieldLabel(key) {
  const [root, sub] = key.split(".", 2);
  if (root === "save") return saveLabel(sub);
  if (root === "saveMod" && sub) return loc("pdf.field.saveModOf", { save: saveLabel(sub) });
  if (root === "score") return loc(`pdf.score.${sub}`);
  if (root === "scoreMod") return loc("pdf.field.scoreMod", { score: loc(`pdf.score.${sub}`) });
  if (root === "adventuring") return game.i18n.localize(`ACKS.adventuring.${sub}`);
  if (root === "move") return loc("pdf.field.move", { mode: loc(`pdf.move.${sub}`) });
  if (root === "attack") return loc("pdf.field.attackVs", { ac: sub });
  if (root === "coin") return loc(`pdf.coin.${sub}`);
  if (root === "spells") return loc("pdf.field.perDay", { level: key.split(".", 3)[2] });
  return loc(`pdf.field.${key}`);
}

/**
 * The report an import builds as it goes, shown in the window afterwards.
 * A `checks` row carries `keep: {path, value}` where the sheet's value may
 * still be written over the class's, by the reader's choice, and `effect`
 * where an Active Effect holds the value and writing it would double it.
 * `domain` says where the domain page went: `{outcome, name, uuid}`, null for
 * a sheet whose page is blank. `hands` is `{used, budget, carried}` when the
 * gear's placements asked for more hands than the character has and some were
 * carried instead (`landGear`), null otherwise.
 */
function newReport(actor) {
  return { actor, created: false, written: [], checks: [], unmatched: [], notes: [], henchmen: [], granted: [], domain: null, hands: null };
}

/* -------------------------------------------- */
/*  Matching and granting                        */
/* -------------------------------------------- */

/**
 * Bind `cls` at `level`, unless the character already holds that class at
 * that level. Binding again rewrites the class's values over any the reader
 * kept, and recreates its training, which the loadout reads as untrained
 * until it is back.
 * `unattended` opens no election prompt (`applyClass`): an elected damage
 * bonus is left unmade.
 * @returns {Promise<{bound: boolean, applied: boolean}>} `applied` when this call bound it
 */
async function bindClass(actor, cls, level, { unattended = false } = {}) {
  const held = actor.getFlag(MODULE_ID, FLAG_CLASSES);
  const key = cls.system?.key || cls.name.toLowerCase();
  const sameClass = held?.uuid === cls.uuid || held?.key === key;
  if (sameClass && (!finite(level) || Number(actor.system?.details?.level) === Number(level))) return { bound: true, applied: false };
  const result = await applyClass(actor, cls, { level: finite(level) ? level : undefined, confirm: false, unattended });
  return { bound: Boolean(result.applied), applied: Boolean(result.applied) };
}

/**
 * Grant every proficiency and class feature the sheet lists, to its written
 * rank. `unattended` creates them with no seat watching, so no create hook
 * opens a companion picker for one.
 */
async function grantAbilities(actor, abilities, report, { verifyThrows = true, unattended = false } = {}) {
  for (const entry of abilities) {
    const match = matchAbility(entry);
    if (!match) {
      report.unmatched.push({ kind: entry.kind, name: entry.selection ? `${entry.name} (${entry.selection})` : entry.name });
      continue;
    }
    const missing = entry.rank - ownedCopies(actor, match).length;
    if (missing > 0) {
      const copies = rankedCopies(match.doc, { rank: missing, selection: match.selection, ref: match.ref });
      await actor.createEmbeddedDocuments("Item", copies, unattendedOperation(unattended));
      report.granted.push(missing > 1 ? `${copies[0].name} ×${missing}` : copies[0].name);
    }
    if (!verifyThrows || entry.throw === null) continue;
    const check = throwCheck(actor, ownedCopies(actor, match)[0], entry);
    if (check) report.checks.push(check);
  }
}

/**
 * The check a sheet's stated throw earns against the proficiency the character
 * holds: its label, what the sheet states and the figure in force, or null where
 * they agree or the character has no figure. The sheet states the character's own
 * throw, so a spell record's figure is not what it is checked against.
 *
 * @param {Actor} actor
 * @param {Item|undefined} owned the held copy
 * @param {{throw: number, throwText: string}} entry the sheet's row
 * @returns {{label: string, sheet: string, inForce: string}|null}
 */
export function throwCheck(actor, owned, entry) {
  const roll = owned ? rollsOf(owned)[0] : null;
  const target = roll ? targetOf(roll, actor, owned, { records: false }) : null;
  return finite(target) && Number(target) !== entry.throw ? { label: owned.name, sheet: entry.throwText, inForce: `${target}+` } : null;
}

/** Every language the sheet lists that the world knows; the rest go to notes. */
async function grantLanguages(actor, names, report) {
  for (const name of names) {
    const doc = await matchLanguage(name);
    if (!doc) {
      report.unmatched.push({ kind: "language", name });
      continue;
    }
    const { created } = await ensureLanguage(actor, doc.name);
    if (created) report.granted.push(doc.name);
  }
}

/** The actor's container a sheet place stores into: one whose name carries the place's word. */
function containerFor(actor, place) {
  const words = PLACE_CONTAINER[place] ?? [];
  return actor.items.find((i) => isContainer(i) && words.some((w) => slug(i.name).includes(w))) ?? null;
}

/**
 * The row a gear line places, read from the actor's live items so no row is
 * placed by two lines. A line's item that is no stack (a copy with effects of
 * its own) is its own row. A stack's row is, among the unplaced rows of its
 * name: one already `there`, else the line's own row, else a row at rest.
 * Null when every row of the stack is placed or in use elsewhere.
 * @param {Actor} actor
 * @param {Item} item the row that answered the line
 * @param {Set<string>} used ids of the rows earlier lines placed
 * @param {(row: Item) => boolean} there whether a row already stands where the line puts it
 * @returns {Item|null}
 */
function unitFor(actor, item, used, there) {
  if (!isStackable(item)) return item;
  const key = slug(item.name);
  const rows = actor.items.filter((i) => GEAR_TYPES.has(i.type) && slug(i.name) === key && isStackable(i) && !used.has(i.id));
  return rows.find(there) ?? rows.find((row) => row.id === item.id) ?? rows.find((row) => !isInUse(row)) ?? null;
}

/**
 * The book a ready-made character comes from, "" for any other: which of two books' things of one name its lines mean.
 * @param {{getFlag?: unknown}} actor
 * @returns {string}
 */
function bookOfPerson(actor) {
  const person = /** @type {{getFlag?: (scope: string, key: string) => {book?: string}|undefined}} */ (actor);
  return person.getFlag?.(MODULE_ID, "cookbook")?.book ?? "";
}

/**
 * Land every gear line on the actor and put it where the sheet lists it. What
 * the actor already carries answers the lines (`answerGear`), so a second
 * import lands nothing twice. A stack is every row the actor carries under a
 * name (the one in hand and the rest resting beside it are one stack, as
 * equipping takes one off it): it answers every line naming the item, is
 * checked against their summed count, and the row already worn is the one
 * placed. A name carried as separate copies is answered by one copy for each
 * unit a line lists, so two lines naming a dagger are two daggers. A count
 * that differs from the sheet's is reported, never changed.
 *
 * Every line places a unit of its own. A line naming a stack places the row it
 * finds when it is placed, not the one that answered it, and no row is placed
 * by two lines: the body's lines and then the containers' share one set of
 * placed rows. A body place takes the row already worn there, else the line's
 * own row, else a resting row of the stack (one in a hand is divided again by
 * the equip path); a container takes the row already stored in it, else the
 * line's own, else a resting one. A line with no unit left moves nothing and
 * is reported, so a sheet listing more units than the actor holds is told so.
 * The equip hook divides a stack after the write that asked for it returns,
 * so each line reads the rows only once the actor's queued divides and folds
 * have landed (`oneAtATime`).
 * A name carried as separate copies places each line's own row.
 * While the lines are put on the body the actor's hands are held and then
 * settled once (`hands-settle.mjs`): where they overflow, the sheet's placements
 * are kept in the sheet's order, first fit, then what was held before the
 * import, and the rest is carried. `report.hands` says so
 * (`{used, budget, carried}`); an import raises no notification of its own.
 *
 * @param {Actor} actor
 * @param {{name: string, qty: number, place: string, wielded?: boolean}[]} gear the sheet's gear lines, `wielded` where its weapons table names one too
 * @param {object} report the import report the checks and notes are appended to
 * @param {object} [deps] stand-ins for the writes (`placeItem`, `storeIn`,
 *   `deliverItems`, `typedGear`, `wearLocation`, `settle`, `holdHands`,
 *   `settleHands`, plus `settleHands`'s own `loadoutOf`), for the unit suite
 */
export async function landGear(actor, gear, report, deps = {}) {
  const place = deps.placeItem ?? placeItem;
  const store = deps.storeIn ?? storeIn;
  const deliver = deps.deliverItems ?? deliverItems;
  const build = deps.typedGear ?? typedGear;
  const wearAt = deps.wearLocation ?? wearLocation;
  const settle = deps.settle ?? ((holder) => oneAtATime(holder, async () => null));
  const book = bookOfPerson(actor);
  const used = new Set();
  const answers = answerGear(gear, actor.items.filter((i) => GEAR_TYPES.has(i.type)));
  const placed = [];
  for (const [at, line] of gear.entries()) {
    const { owed, check } = answers[at];
    let { item } = answers[at];
    if (check) report.checks.push(check);
    if (owed > 0) {
      const { data } = await build(line.name, { wielded: line.wielded, book });
      const { created, updated } = await deliver(actor, goodsForRow(data, owed));
      report.granted.push(owed > 1 ? `${data.name} ×${owed}` : data.name);
      item ??= created[0] ?? updated[0] ?? null;
    }
    if (item) placed.push({ line, item });
  }
  // Everything is put on the body before anything is packed, so a backpack
  // on the back is there to take the backpack's list. The actor's hands are
  // held while it is (`holdHands`), and settled once after the last placement:
  // a placement that stays in hand and one carried instead are decided together
  // (`settleHands`), never by the overflow each placement alone would cause. The
  // sheet's order is recorded before the already-there test, so a re-import
  // ranks the placements it did not need to write the same as it did the first time.
  const sheetPlaced = [];
  const putOnBody = async () => {
    for (const { line, item: answered } of placed) {
      // A weapon listed as worn hangs at the first place it may be worn that is not a hand.
      const first = wearableSlots(answered).find((s) => answered.type !== ITEM_TYPE.weapon || !HAND_PLACES.includes(s));
      const slot = line.place === "worn" ? (first ?? PLACE_SLOT.worn) : PLACE_SLOT[line.place];
      if (!slot) continue;
      await settle(actor);
      const item = unitFor(actor, answered, used, (row) => wearAt(actor, row) === slot);
      if (!item) {
        report.checks.push({ label: answered.name, sheet: loc(`pdf.place.${line.place}`), inForce: loc("pdf.check.notWorn") });
        continue;
      }
      used.add(item.id);
      sheetPlaced.push({ item, label: handsLabel(item.name, line.qty) });
      // Already there: a wear that writes nothing answers false, which is not a refusal.
      if (wearAt(actor, item) === slot) continue;
      if (!(await place(actor, item, slot))) report.checks.push({ label: item.name, sheet: loc(`pdf.place.${line.place}`), inForce: loc("pdf.check.notWorn") });
    }
    await settle(actor);
    const hands = await (deps.settleHands ?? settleHands)(actor, sheetPlaced, deps);
    if (hands) report.hands = hands;
  };
  // A sheet that puts nothing at a place needs no hold, and a henchman's loose gear writes nothing here.
  if (placed.some(({ line }) => PLACE_SLOT[line.place])) await (deps.holdHands ?? holdHands)(actor, putOnBody);
  for (const { line, item: answered } of placed) {
    if (!PLACE_CONTAINER[line.place]) continue;
    const box = containerFor(actor, line.place);
    if (!box) {
      report.checks.push({ label: answered.name, sheet: loc(`pdf.place.${line.place}`), inForce: loc("pdf.check.loose") });
      continue;
    }
    if (box.id === answered.id) continue;
    await settle(actor);
    const item = unitFor(actor, answered, used, (row) => containedIn(row) === box.id);
    if (!item) {
      report.checks.push({ label: answered.name, sheet: loc(`pdf.place.${line.place}`), inForce: loc("pdf.check.loose") });
      continue;
    }
    used.add(item.id);
    await store(actor, item, box);
  }
  const hidden = placed.filter((p) => p.line.place === "hidden").map((p) => p.item.name);
  if (hidden.length) report.notes.push({ label: loc("pdf.place.hidden"), text: hidden.join(", ") });
}

/** The weapons table: matched to the weapons now carried, the rest landed loose. */
async function landWeapons(actor, weapons, report) {
  for (const row of weapons) {
    let item = ownedWeapon(actor, row.name);
    if (!item) {
      const { data, resolution } = await typedGear(row.name, { wielded: true, book: bookOfPerson(actor) });
      // A weapon nothing in the library answers for takes its numbers from the sheet.
      if (resolution !== "base" && data.type === ITEM_TYPE.weapon) {
        if (row.damage) foundry.utils.setProperty(data, "system.damage.base.formula", row.damage);
        for (const band of ["short", "medium", "long"]) if (finite(row.range[band])) foundry.utils.setProperty(data, `system.range.${band}`, row.range[band]);
      }
      const { created } = await deliverItems(actor, goodsForRow(data, 1));
      item = created[0] ?? null;
      if (item) report.granted.push(item.name);
    }
    const formula = item?.type === ITEM_TYPE.weapon ? damageShownOf(item) : "";
    if (formula && row.damage && !same(diceText(formula), row.damage)) {
      report.checks.push({ label: loc("pdf.field.weaponDamage", { name: item.name }), sheet: row.damageText, inForce: formula });
    }
  }
}

/**
 * The coin a box's credit is copied from: the actor's own row of that coin,
 * else the world's coin named for the metal, else any money item whose name
 * starts with it. A coin is never built from a rate this module would have to
 * state.
 */
async function coinSourceFor(actor, box) {
  const own = ownCoin(actor).find((row) => isCoinOf(row, box));
  if (own) return typeof own.toObject === "function" ? own.toObject() : own;
  return (await coinTemplate({ name: COIN_METALS[box] })) ?? game.items?.find((i) => i.type === ITEM_TYPE.money && isCoinOf(i, box))?.toObject() ?? null;
}

/** Coin up to each box's count; a box counting fewer than are carried is reported, never taken. */
async function landCoin(actor, coins, report) {
  for (const box of COIN_KEYS) {
    const { count, text } = coins[box] ?? {};
    if (!finite(count)) {
      if (text) report.notes.push({ label: fieldLabel(`coin.${box}`), text });
      continue;
    }
    if (text && String(count) !== text.replaceAll(/[,\s]/g, "")) report.notes.push({ label: fieldLabel(`coin.${box}`), text });
    const held = coinsHeld(actor, box);
    if (count > held) {
      const source = await coinSourceFor(actor, box);
      if (!source) {
        report.unmatched.push({ kind: "coin", name: `${fieldLabel(`coin.${box}`)} ${count}`, box });
        continue;
      }
      await creditCoin(actor, [{ source, count: count - held }]);
      report.written.push({ label: fieldLabel(`coin.${box}`), value: String(count) });
    } else if (count < held) {
      report.checks.push({ label: fieldLabel(`coin.${box}`), sheet: String(count), inForce: String(held) });
    }
  }
}

/** Spells the sheet lists by level, and the rituals; what the library lacks goes to notes. */
async function landSpells(actor, spells, report) {
  const entries = [...spells.known, ...spells.rituals.map((name) => ({ level: null, name }))];
  for (const { level, name } of entries) {
    const doc = matchSpell(name);
    if (!doc) {
      report.unmatched.push({ kind: "spell", name });
      continue;
    }
    if (finite(level) && Number(doc.system?.lvl) !== level) {
      report.checks.push({ label: doc.name, sheet: loc("pdf.check.level", { level }), inForce: loc("pdf.check.level", { level: doc.system?.lvl }) });
    }
    if (ownedNamed(actor, doc.name, [ITEM_TYPE.spell])) continue;
    await actor.createEmbeddedDocuments("Item", [stripForCopy(doc.toObject())]);
    report.granted.push(doc.name);
  }
}

/* -------------------------------------------- */
/*  Plain values                                 */
/* -------------------------------------------- */

/** An alignment as the system writes it, when the sheet's names one of the three. */
function alignmentOf(text) {
  const hit = Object.values(ALIGNMENTS).find((a) => slug(a.label) === slug(text));
  return hit?.label ?? text;
}

/** The single modifier every save box agrees on, or null when they differ or are empty. */
function sharedSaveMod(plan) {
  const mods = SAVE_BOOK_KEYS.map((s) => plan.saveMods[s]);
  return finite(mods[0]) && mods.every((m) => m === mods[0]) ? mods[0] : null;
}

/**
 * Every plain value the sheet sets, as `{key, path, value, sheet}`. `size` is
 * the size category the sheet's size box names (`sizeKeyOfText`), null where
 * it names none; the birthplace and that size are the character's vitals.
 */
function plainWrites(plan, { bound, size = null }) {
  const out = [];
  const add = (key, path, value, sheet = value) => {
    if (value === null || value === undefined || value === "") return;
    out.push({ key, path, value, sheet: String(sheet) });
  };
  add("alignment", "system.details.alignment", plan.alignment ? alignmentOf(plan.alignment) : null, plan.alignment);
  add("age", "system.details.age", plan.age);
  add("birthplace", `flags.${MODULE_ID}.${VITALS_FLAG}.homeland.place`, plan.birthplace || null);
  add("size", `flags.${MODULE_ID}.${VITALS_FLAG}.size`, size, plan.sizeText);
  add("title", "system.details.title", plan.title || null);
  if (!bound) {
    add("class", "system.details.class", plan.className || null);
    add("level", "system.details.level", plan.level);
  }
  add("xp", "system.details.xp.value", plan.xp);
  add("xpNext", "system.details.xp.next", plan.xpNext);
  add("xpBonus", "system.details.xp.bonus", plan.xpBonus);
  add("hitDie", "system.hp.hd", plan.hitDie ? normalizeHd(plan.hitDie) : null, plan.hitDie);
  for (const s of SCORE_KEYS) add(`score.${s}`, `system.scores.${s}.value`, plan.scores[s]);
  add("hp.max", "system.hp.max", plan.hp.max, plan.hp.maxText);
  add("hp.value", "system.hp.value", plan.hp.value, plan.hp.valueText);
  for (const s of SAVE_BOOK_KEYS) {
    if (!finite(plan.saves[s])) continue;
    const [[path, value] = []] = Object.entries(savesUpdateData({ [s]: plan.saves[s] }));
    if (path) add(`save.${s}`, path, value, `${value}+`);
  }
  add("saveMod", "system.save.mod", sharedSaveMod(plan));
  if (finite(plan.attack[0])) add("attack.0", "system.attack.throw", plan.attack[0], `${plan.attack[0]}+`);
  add("surprise", "system.surprise.surpriseothers", plan.surprise);
  add("avoidSurprise", "system.surprise.avoidsurprise", plan.avoidSurprise);
  for (const a of ADVENTURING_KEYS) if (finite(plan.adventuring[a])) add(`adventuring.${a}`, `system.adventuring.${a}`, plan.adventuring[a], `${plan.adventuring[a]}+`);
  add("mortalWounds", "system.fight.mortalwounds", plan.mortalWounds);
  add("cleaves", "system.fight.cleaves", plan.cleaves);
  for (let n = 1; n <= 6; n++) add(`spells.perDay.${n}`, `system.spells.${n}.max`, plan.spells.perDay[n]);
  return out;
}

/**
 * Write the plain values: with a class bound its own values become checks,
 * and any value an Active Effect touches now is reported rather than written.
 * The exception is a score no effect but the age's changes: the sheet's box is
 * the score in force at the age the sheet states, so the stored score written
 * is the figure less that age's adjustments, and the age effect is written
 * after the update (whether or not the age moved) to carry them.
 */
async function writePlain(actor, plan, report, { bound, size = null }) {
  const update = {};
  const age = finite(plan.age) ? plan.age : Number(actor._source?.system?.details?.age);
  for (const w of plainWrites(plan, { bound, size })) {
    const label = fieldLabel(w.key);
    const now = foundry.utils.getProperty(actor, w.path);
    if (bound && isClassPath(w.path)) {
      if (!same(now, w.value)) report.checks.push({ label, sheet: w.sheet, inForce: String(now ?? "—"), keep: { path: w.path, value: w.value } });
      continue;
    }
    const stored = storedScoreFor(actor, w.path, w.value, { age });
    if (foundry.utils.getProperty(actor.overrides ?? {}, w.path) !== undefined && !(stored.score && !stored.other)) {
      if (!same(now, w.value)) report.checks.push({ label, sheet: w.sheet, inForce: String(now ?? "—"), effect: true });
      continue;
    }
    if (same(foundry.utils.getProperty(actor._source, w.path), stored.value)) continue;
    update[w.path] = stored.value;
    report.written.push({ label, value: w.sheet });
  }
  if (!bound && Object.values(plan.spells.perDay).some((n) => finite(n) && n > 0)) update["system.spells.enabled"] = true;
  if (Object.keys(update).length) await actor.update(update);
  await writeAgeEffect(actor);
}

/**
 * Write the age and its effect ahead of the gear, whose equips bring the loadout effect, so the two stand in one order
 * however long an equip takes; `writePlain` writes the age effect again on the scores it stores.
 * @param {Actor} actor
 * @param {{age?: unknown}} plan
 * @param {{written: {label: string, value: string}[]}} report
 * @returns {Promise<void>}
 */
async function writeAgeFirst(actor, plan, report) {
  const age = "system.details.age";
  if (!finite(plan.age)) return;
  if (!same(foundry.utils.getProperty(actor._source, age), plan.age)) {
    await actor.update({ [age]: plan.age });
    report.written.push({ label: fieldLabel("age"), value: String(plan.age) });
  }
  await writeAgeEffect(actor);
}

/* -------------------------------------------- */
/*  Checks read off the prepared character       */
/* -------------------------------------------- */

/** Compare what the sheet says with what the system works out for itself. */
function verify(actor, plan, report) {
  const sys = actor.system ?? {};
  const check = (key, sheet, inForce) => {
    if (!finite(sheet) || !finite(inForce) || Number(sheet) === Number(inForce)) return;
    report.checks.push({ label: fieldLabel(key), sheet: String(sheet), inForce: String(inForce) });
  };
  for (const s of SCORE_KEYS) check(`scoreMod.${s}`, plan.scoreMods[s], sys.scores?.[s]?.mod);
  const T = Number(sys.attack?.throw);
  for (let n = 1; n <= 10; n++) check(`attack.${n}`, plan.attack[n], finite(sys.attack?.throw) ? T + n : null);
  const ac = sys.ac ?? {};
  check("ac.shield", plan.ac.shield, ac.value);
  const readings = acReadings(actor);
  check("ac.armour", plan.ac.armour, finite(ac.value) ? Number(ac.value) - readings.shield : null);
  check("ac.naked", plan.ac.naked, readings.unarmoured);
  if (sys.config?.movementAuto !== false) for (const m of MOVE_KEYS) check(`move.${m}`, plan.move[m], sys.movementacks?.[m]);
  check("initiative", plan.initiative, sys.initiative?.value);
  check("encumbrance", plan.encumbrance, finite(sys.encumbrance?.value6) ? Math.floor(Number(sys.encumbrance.value6) / 6) : null);
  for (const row of plan.weapons) {
    const item = ownedWeapon(actor, row.name);
    const inForce = item?.type === ITEM_TYPE.weapon ? weaponThrow(actor, item) : null;
    if (finite(row.attack) && finite(inForce) && Number(row.attack) !== inForce) {
      report.checks.push({ label: loc("pdf.field.weaponAttack", { name: item.name }), sheet: row.attackText, inForce: `${inForce}+` });
    }
  }
  const bhr = healRate(actor)?.die ?? sys.fight?.healingrate;
  if (plan.healingRate && bhr && !same(diceText(bhr) ?? bhr, plan.healingRate)) {
    report.checks.push({ label: fieldLabel("healingRate"), sheet: plan.healingRate, inForce: String(bhr) });
  }
}

/* -------------------------------------------- */
/*  Notes                                        */
/* -------------------------------------------- */

/** What the sheet says that this module keeps no field for, as label / text rows. */
function unmodelledNotes(plan) {
  const rows = [];
  const add = (label, text) => {
    if (text !== null && text !== undefined && String(text).trim()) rows.push({ label, text: String(text) });
  };
  for (const [k, text] of Object.entries(plan.unmodelled)) add(fieldLabel(k), text);
  if (plan.ageText && !finite(plan.age)) add(fieldLabel("age"), plan.ageText);
  if (plan.hp.valueText && String(plan.hp.value) !== plan.hp.valueText) add(fieldLabel("hp.value"), plan.hp.valueText);
  if (plan.hp.maxText && String(plan.hp.max) !== plan.hp.maxText) add(fieldLabel("hp.max"), plan.hp.maxText);
  if (sharedSaveMod(plan) === null) {
    add(fieldLabel("saveMod"), SAVE_BOOK_KEYS.filter((s) => finite(plan.saveMods[s])).map((s) => `${saveLabel(s)} ${plan.saveMods[s]}`).join(", "));
  }
  add(fieldLabel("gems"), plan.gems);
  add(fieldLabel("classProfGained"), plan.classProfGained);
  for (const [grid, counts] of Object.entries(plan.ticks)) {
    const ticked = counts.map((n, row) => (n ? loc("pdf.note.tickRow", { row: row + 1, count: n }) : "")).filter(Boolean);
    if (ticked.length) add(loc(`pdf.field.ticks.${grid}`), ticked.join(", "));
  }
  for (const [k, text] of Object.entries(plan.spells.magic)) add(loc(`pdf.field.magic.${k}`), text);
  if (plan.spells.formulae.length) add(loc("pdf.field.formulae"), plan.spells.formulae.join(", "));
  for (const w of plan.weapons) if (finite(w.init)) add(loc("pdf.field.weaponInit", { name: w.name }), w.init);
  return rows;
}

/* -------------------------------------------- */
/*  Henchmen                                     */
/* -------------------------------------------- */

/** The plain values of one henchman slot, as an actor update. Loyalty is the roster's, never written here. */
function henchmanUpdate(h) {
  const update = {};
  if (h.className) update["system.details.class"] = h.className;
  if (finite(h.level)) update["system.details.level"] = h.level;
  if (finite(h.xp)) update["system.details.xp.value"] = h.xp;
  if (h.alignment) update["system.details.alignment"] = alignmentOf(h.alignment);
  // "5/8" is five of eight; a single number is both.
  const hp = numbers(h.hpText);
  if (hp.length) {
    update["system.hp.value"] = hp[0];
    update["system.hp.max"] = hp.at(-1);
  }
  for (const s of SCORE_KEYS) if (finite(h.scores[s])) update[`system.scores.${s}.value`] = h.scores[s];
  if (finite(h.morale)) update["system.details.morale"] = clampScore(h.morale, moraleBounds(ACTOR_TYPE.character));
  return update;
}

/** One henchman slot written out whole, for notes. */
function henchmanText(h) {
  const parts = [h.name, h.className, finite(h.level) ? loc("pdf.check.level", { level: h.level }) : ""];
  const scores = SCORE_KEYS.filter((s) => finite(h.scores[s])).map((s) => `${loc(`pdf.score.${s}`)} ${h.scores[s]}`);
  if (scores.length) parts.push(scores.join(" "));
  if (h.hpText) parts.push(`${fieldLabel("hp.value")} ${h.hpText}`);
  if (h.powers.length) parts.push(h.powers.join(", "));
  if (h.equipment.length) parts.push(h.equipment.map((g) => (g.qty > 1 ? `${g.qty} ${g.name}` : g.name)).join(", "));
  const rest = Object.entries(h.rest).filter(([, t]) => t);
  if (rest.length) parts.push(rest.map(([k, t]) => `${loc(`pdf.field.hench.${k}`)}: ${t}`).join("; "));
  return parts.filter(Boolean).join(" · ");
}

/** Bring one henchman up to their slot: class, values, abilities and equipment. `unattended` is `bindClass`'s. */
async function fillHenchman(hench, h, report, { unattended = false } = {}) {
  const cls = matchClass(h.className);
  const update = henchmanUpdate(h);
  // A score box is the score in force: the henchman's age adjustments are taken
  // out of it before it is stored, and its age effect is written after the update.
  const age = Number(hench._source?.system?.details?.age);
  for (const path of Object.keys(update)) update[path] = storedScoreFor(hench, path, update[path], { age }).value;
  if (cls) {
    delete update["system.details.class"];
    delete update["system.details.level"];
    await bindClass(hench, cls, h.level, { unattended });
  }
  if (Object.keys(update).length) await hench.update(update);
  await writeAgeEffect(hench);
  const sub = newReport(hench);
  await grantAbilities(hench, h.powers.map((p) => ({ name: p, selection: null, rank: 1, kind: "power", throw: null })), sub, { verifyThrows: false, unattended });
  await landGear(hench, h.equipment.map((g) => ({ ...g, place: "loose" })), sub);
  report.unmatched.push(...sub.unmatched.map((u) => ({ ...u, name: `${u.name} (${hench.name})` })));
  report.granted.push(...sub.granted.map((g) => `${g} (${hench.name})`));
  if (finite(h.ac) && finite(hench.system?.ac?.value) && Number(hench.system.ac.value) !== h.ac) {
    report.checks.push({ label: loc("pdf.field.henchAc", { name: hench.name }), sheet: String(h.ac), inForce: String(hench.system.ac.value) });
  }
  const rest = Object.entries(h.rest).filter(([, t]) => t);
  if (rest.length) report.notes.push({ label: hench.name, text: rest.map(([k, t]) => `${loc(`pdf.field.hench.${k}`)}: ${t}`).join("; ") });
}

/**
 * Every henchman slot: a roster member of that name is brought up to the
 * sheet; one not on the roster is made and enrolled where `createHenchmen` is
 * on and the seat may create actors, and goes to notes otherwise.
 * `unattended` is passed to each henchman's class bind.
 */
async function landHenchmen(employer, henchmen, report, { createHenchmen = false, unattended = false } = {}) {
  for (const h of henchmen) {
    const label = h.name || loc("pdf.note.henchSlot", { slot: h.slot + 1 });
    const toNotes = () => {
      report.henchmen.push({ name: label, outcome: "notes" });
      report.notes.push({ label, text: henchmanText(h) });
    };
    const hench = h.name ? matchHenchman(employer, h.name) : null;
    if (hench) {
      if (!hench.isOwner) {
        toNotes();
        continue;
      }
      await fillHenchman(hench, h, report, { unattended });
      const loyalty = hench.system?.retainer?.loyalty;
      if (finite(h.loyalty) && finite(loyalty) && Number(loyalty) !== h.loyalty) {
        report.checks.push({ label: loc("pdf.field.henchLoyalty", { name: hench.name }), sheet: String(h.loyalty), inForce: String(loyalty) });
      }
      report.henchmen.push({ name: hench.name, outcome: "updated", uuid: hench.uuid });
      continue;
    }
    if (!createHenchmen || !h.name || !game.user.can("ACTOR_CREATE")) {
      toNotes();
      continue;
    }
    const made = await Actor.create({ name: h.name, type: ACTOR_TYPE.character }, { renderSheet: false });
    if (!made) {
      toNotes();
      continue;
    }
    // Enrolled last, so the record's starting level and the wage read the
    // henchman the sheet describes rather than a blank first-level actor.
    await fillHenchman(made, h, report, { unattended });
    await enrollHenchman(employer, made, { loyalty: h.loyalty, morale: h.morale });
    report.henchmen.push({ name: made.name, outcome: "created", uuid: made.uuid });
  }
}

/* -------------------------------------------- */
/*  The domain page                              */
/* -------------------------------------------- */

/** A domain page label: a line or a classification in the domain's words, any other box in this module's. */
function domainLabel(key, data = {}) {
  if (key.startsWith("line.") || key.startsWith("classification.")) return game.i18n.format(`ACKS-DOMAINS.${key}`, data);
  return loc(`pdf.domain.${key}`, data);
}

/**
 * Can this seat write the domain page into this domain, or into a new one
 * where none answers? An existing domain is written by a seat that owns it; a
 * new one by a seat allowed to create actors, and the sub-type must be
 * registered, which takes a world relaunch after the module first adds it.
 * @param {Actor|null} domain the domain that answers (`sheetDomain`), or null for none
 * @returns {"ok"|"notOwner"|"noCreate"|"noType"}
 */
export function domainWritable(domain = null) {
  if (domain) return domain.isOwner ? "ok" : "notOwner";
  if (!game.documentTypes?.Actor?.includes(DOMAIN_TYPE)) return "noType";
  return game.user?.can("ACTOR_CREATE") ? "ok" : "noCreate";
}

/**
 * Write the domain page into the domain the character rules (`sheetDomain`),
 * making one where none answers. A seat that is not the Judge's lays the page
 * over what it is shown of the domain (`domainUpdate`'s `seesSecrets`), and
 * a refusal names no domain. What the page says that the domain keeps no
 * field for goes to a notes block on the domain, replaced on the next import;
 * what the domain works out for itself is checked. Where the page is not
 * written, it stays in the character's notes and this returns null.
 * @param {{uuid: string, notes: string}|null} previous the last import's domain, from the record
 * @returns {Promise<{uuid: string, notes: string}|null>} the domain written, and the block in its notes
 */
async function landDomain(character, plan, report, { writeDomain, previous }) {
  if (!Object.keys(plan.domain).length) return null;
  const page = domainPagePlan(plan.domain);
  const outcome = (key, doc = null) => {
    report.domain = { outcome: key, name: doc?.name ?? page.name, uuid: doc?.uuid ?? "" };
  };
  let domain = sheetDomain(character, { name: page.name });
  const writable = domainWritable(domain);
  if (!writeDomain || writable !== "ok") {
    outcome(writeDomain ? writable : "notes");
    return null;
  }
  let created = false;
  if (!domain) {
    domain = await Actor.create({ name: page.name || game.i18n.localize("ACKS-DOMAINS.sheet.unnamed"), type: DOMAIN_TYPE, ...creatorOwns() }, { renderSheet: false });
    if (!domain) {
      outcome("createFailed");
      return null;
    }
    created = true;
  }
  const current = recordOf(domain);
  const { system, notes, unplaced } = domainUpdate(page, current, {
    rulerUuid: character.uuid,
    rulerName: character.name,
    vassalNames: seenVassalsOf(domain).map((d) => d.name),
    placeFamilies,
    seesSecrets: Boolean(game.user?.isGM),
    makeId: () => foundry.utils.randomID(),
    label: domainLabel,
  });
  const block = notesBlock({ rows: notes });
  system.notes = replaceNotesBlock(current.notes ?? "", previous?.uuid === domain.uuid ? previous.notes : "", block);
  const { structures, ...record } = system;
  await domain.update(page.name && page.name !== domain.name ? { name: page.name, system: record } : { system: record });
  await writeStructures(domain, structures);
  const checks = domainChecks(page, {
    record: normalizeDomain(recordOf(domain)),
    families: familiesOf(domain),
    ledger: ledgerFor(domain),
    unplaced,
  }, { label: domainLabel });
  for (const c of checks) report.checks.push({ ...c, label: loc("pdf.domain.checkLabel", { domain: domain.name, field: c.label }) });
  outcome(created ? "created" : "updated", domain);
  return { uuid: domain.uuid, notes: block };
}

/* -------------------------------------------- */
/*  The import                                   */
/* -------------------------------------------- */

/**
 * Import a read form onto `actor`, or onto a new character when none is given.
 * @param {object} options
 * @param {Actor|null} [options.actor] the character to update; null makes one (needs `ACTOR_CREATE`)
 * @param {Record<string, string|boolean>} options.values what the form holds (`readForm`)
 * @param {boolean} [options.createHenchmen] make and enroll henchmen the roster lacks
 * @param {boolean} [options.writeDomain] write the domain page into a domain, where the seat may
 * @param {boolean} [options.unattended] open no dialog while binding the class of the character
 *   or of a henchman: an elected damage bonus is left unmade for the Class tab, never asked;
 *   every ability created is marked unattended too, so none opens a companion picker and the
 *   slot is left to fill from the character sheet's Equipment tab
 * @param {boolean} [options.record] write the notes block, the import record and the chat card;
 *   false leaves all three to the caller, which reads the notes rows off `report.noted`
 * @param {boolean} [options.fixedAwards] with a class bound, also grant the class's fixed awards at
 *   the held level, after the sheet's own abilities so none the sheet names is doubled
 * @returns {Promise<object>} the report: `{actor, created, written, checks, unmatched, notes, henchmen, granted, domain, hands}`,
 *   with `noted` (the notes rows besides the unmatched) when `record` is false
 */
export async function importSheet({ actor = null, values, createHenchmen = false, writeDomain = true, unattended = false, record = true, fixedAwards = false } = {}) {
  await matchReady();
  const plan = buildPlan(values);
  let target = actor;
  let created = false;
  if (!target) {
    if (!game.user.can("ACTOR_CREATE")) throw new Error(loc("pdf.error.cannotCreate"));
    target = await Actor.create({ name: plan.name || loc("pdf.unnamed"), type: ACTOR_TYPE.character }, { renderSheet: false });
    if (!target) throw new Error(loc("pdf.error.createFailed"));
    created = true;
  } else if (target.type !== ACTOR_TYPE.character) throw new Error(loc("pdf.error.notCharacter"));
  if (!target.isOwner) throw new Error(loc("pdf.error.notOwner", { name: target.name }));
  // The check of the weapons' throws reads the attack's parts back.
  await contributorsReady({ actor: target });
  const report = newReport(target);
  report.created = created;

  if (plan.name && target.name !== plan.name) {
    await target.update({ name: plan.name });
    report.written.push({ label: fieldLabel("name"), value: plan.name });
  }
  const cls = matchClass(plan.className);
  let bound = false;
  if (cls) {
    const result = await bindClass(target, cls, plan.level, { unattended });
    bound = result.bound;
    if (result.applied) report.written.push({ label: fieldLabel("class"), value: `${cls.name} ${target.system?.details?.level ?? ""}`.trim() });
  }
  // A class the world names but cannot bind (a stub, or a bind that did not take)
  // leaves the class as written text, and the report says so as it does for a name no class answers.
  if (plan.className && classUnbound(cls, bound)) report.unmatched.push({ kind: "className", name: plan.className });

  await grantAbilities(target, plan.abilities, report, { unattended });
  if (fixedAwards && bound) {
    const grants = await grantFixedAwards(target, cls, Number(target.system?.details?.level) || 1, [], { unattended });
    for (const g of grants) {
      if (g.missing) report.unmatched.push({ kind: "power", name: g.name });
      else report.granted.push(g.name);
    }
  }
  await grantLanguages(target, plan.languages, report);
  await writeAgeFirst(target, plan, report);
  const wielded = new Set(plan.weapons.map((row) => weaponKey(row.name)));
  await landGear(target, plan.gear.map((line) => ({ ...line, wielded: wielded.has(weaponKey(line.name)) })), report);
  await landWeapons(target, plan.weapons, report);
  await landCoin(target, plan.coins, report);
  await landSpells(target, plan.spells, report);
  await writeStartingBook(target);
  // A size box that names no category is not written; the review lists it and the notes keep it.
  const size = sizeKeyOfText(plan.sizeText);
  if (plan.sizeText && !size) report.unmatched.push({ kind: "size", name: plan.sizeText });
  await writePlain(target, plan, report, { bound, size });
  // An ability that buys tongues opens slots as it lands, on the Intellect held before the sheet's: counted again here.
  if (bound && target.items.some((i) => buysTongues(i, i))) await settleOpenSlots(target, cls);
  // The loadout effect lands after the equip that asked for it, and the checks read the figures it leaves (RR p. 15).
  await refreshLoadout(target);
  verify(target, plan, report);
  // What the character's own boxes named and the world could not answer; an
  // export writes these back, since the character never received them.
  const unanswered = report.unmatched.filter((u) => u.kind !== "className" && u.kind !== "size").map(({ kind, name, box }) => (box ? { kind, name, box } : { kind, name }));

  await landHenchmen(target, plan.henchmen, report, { createHenchmen, unattended });
  const held = target.getFlag(MODULE_ID, RECORD_FLAG) ?? {};
  const landed = await landDomain(target, plan, report, { writeDomain, previous: held.domain ?? null });
  if (!record) {
    report.noted = [...unmodelledNotes(plan), ...report.notes];
    return report;
  }
  const rows = [...report.unmatched.map((u) => ({ label: loc(`pdf.unmatched.${u.kind}`), text: u.name })), ...unmodelledNotes(plan), ...report.notes];
  const block = notesBlock({ rows, domain: landed ? {} : plan.domain });
  const previous = held.notes ?? "";
  // The record is replaced whole, so a box this sheet leaves empty does not
  // keep the last sheet's value. An update expands dotted keys, so the boxes
  // are stored expanded and read back flat (`recordedFields`).
  await target.update({
    "system.details.notes": replaceNotesBlock(target._source.system?.details?.notes ?? "", previous, block),
    [`flags.${MODULE_ID}.${RECORD_FLAG}`]: foundry.data.operators.ForcedReplacement.create({
      importedAt: Date.now(),
      fields: foundry.utils.expandObject(filledValues(values)),
      unmatched: unanswered,
      notes: block,
      // The domain the page went into, kept past an import that did not
      // write one so the next that does replaces its block.
      domain: landed ?? held.domain ?? null,
    }),
  });
  // What a character was handed is a record, in the place chargen and a class
  // apply put theirs.
  if (report.granted.length) {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: target }),
      content: `<p>${loc("pdf.grantedChat", { name: foundry.utils.escapeHTML(target.name) })}</p><p>${report.granted.map((g) => foundry.utils.escapeHTML(g)).join(", ")}</p>`,
    });
  }
  return report;
}

/** Write the sheet's value over the one in force, for a check the reader chose to keep. */
export async function keepSheetValue(actor, { path, value } = {}) {
  if (!actor?.isOwner || !path) return false;
  await actor.update({ [path]: value });
  return true;
}
