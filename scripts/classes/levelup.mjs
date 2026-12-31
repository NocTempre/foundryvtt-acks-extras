/* global game, foundry, ui, Hooks, Actor, ChatMessage, CONFIG */
/**
 * Level-up: watching XP cross the threshold, and the wizard that applies a
 * gained level — never automatically.
 *
 * Hit points: reroll the full Hit Dice for the new level (Constitution applying
 * per die, never to the flat bonus past the class's last die level) and hold
 * the maximum at the imported gain over the old one (`maximumAfter`). The roll
 * is made once per level climbed (`levelUpHitPoints`). See
 * docs/classes/DECISIONS.md, 2026-08-05, on the level-up reroll.
 *
 * Awards for the new level come off the class document's ladder: fixed
 * grants materialize as owned ability items (deduped by cookbook ref);
 * choice awards open their ChoiceSpec's options inside the wizard.
 *
 * Every write that moves a bound character's experience or level passes
 * `guardLevelWrite` first, whichever surface made it — either sheet's fields,
 * core's experience award, Deal XP, the API. It caps a gain at one level
 * (RR ch. 6, experience from adventuring) and makes a lowered level reopen
 * what the climbs above it closed.
 *
 * Experience is tracked for player characters and henchmen
 * (`earnsExperience`): the cap is theirs. The ready notice and the level-up
 * control come for any character that holds the experience.
 *
 * A 0th-level character has no class to climb, so its threshold is the
 * 0th-level gate's (`zero-level.mjs`), and its level-up control opens the class
 * picker at 1st for whoever owns the character.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { classDocuments, classesLoading, classForActor, classForActorAsync, lendersOf, refName, refsReady } from "./registry.mjs";
import { atLevelCap } from "./level-cap.mjs";
import { applyClass, classUpdateData, XP_PATH } from "./apply.mjs";
import {
  HP_ROLLS_KEY,
  hdAt,
  hitPointRolls,
  hitPointsFromFaces,
  hpRollStep,
  maximumAfter,
  parseHd,
  rollFullHitPoints,
  rollHitDice,
  storedMaxHp,
  withHpRoll,
  xpForLevel,
} from "./hitpoints.mjs";
import { awardKeyLevel, awardsAt, choiceLists, grantAbility, grantDependents, grantFixed, learnedBy, roundPicks, rungProficiencyType } from "./grants.mjs";
import { closesRung, grantsFrom, readRungs, rungLabel, rungOptions, rungSelectHtml } from "./picks.mjs";
import { grantRepertoire, owedRepertoire, repertoireHtml } from "./order-repertoire.mjs";
import { FLAG_ZERO_XP, holdsFirst, isZeroLevel, ownNext, settleZeroThreshold, zeroLevelXp } from "./zero-level.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { elementOf, unset } from "../lib/util.mjs";
import { holdOnce } from "../lib/hold-once.mjs";
import { earnsExperience } from "../lib/actor-read.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { classesSets, refuseUnloaded } from "./rules.mjs";

export { parseHd };

/** Operation-option key that exempts one write's experience from the cap. */
const UNCAPPED_XP = "uncappedXp";

/**
 * Operation-option key that names, by token, the write's held values kept in
 * `settling` from `preUpdateActor` to `updateActor` when the bound class was not
 * held at the first, so the guard's class-dependent half runs after the class
 * loads (`settleLevelWrite`). The values stay in this client: options travel
 * through the server, and only the writing client settles.
 */
const SETTLE = "levelSettle";

/** Operation-option key on the follow-up write `settleLevelWrite` makes: the write it settles tells the ready notice, never the follow-up. */
const SETTLED = "levelSettled";

/** The writes awaiting their class half, by token; an aborted write's entry is dropped once more than a few queue. */
const settling = new Map();
let settleSeq = 0;

/**
 * The update options for a write whose experience is not an award and so is
 * not capped — a successor's starting experience, which the wizard then
 * climbs as far as it reaches.
 */
export const uncappedXp = () => ({ [MODULE_ID]: { [UNCAPPED_XP]: true } });

/**
 * The most experience one award may leave a character standing at `level`
 * with: one short of the threshold two levels above it. Null where the class
 * prints no such threshold — the last level or two of the ladder, where no
 * second level is left to skip.
 * @param {{nextXp: (level: number) => number|null}} classSystem the class document's system
 */
export function xpCeiling(classSystem, level) {
  const threshold = classSystem?.nextXp?.(level + 1);
  return Number.isFinite(threshold) ? threshold - 1 : null;
}

/**
 * Where a write's experience lands under `ceiling`. Only a gain is capped:
 * a write that lowers experience is left alone, and experience already past
 * the ceiling is never taken away.
 * @returns {{value: number, lost: number}} the experience to store, and what the cap kept off it
 */
export function capXpGain(before, after, ceiling) {
  if (ceiling == null || !(after > before) || after <= ceiling) return { value: after, lost: 0 };
  const value = Math.max(before, ceiling);
  return { value, lost: after - value };
}

/** The level an actor stands at, 1 for one with none set. */
const levelOf = (actor) => Math.max(1, Number(actor.system?.details?.level) || 1);

/** Characters whose wizard is open on this client — one at a time each. */
const climbing = new Set();

/** The key, under the classes flag, of the hit-point roll kept for the climb in progress. */
const ROLL_KEY = "levelUpRoll";

/**
 * The hit points a climb to `next` offers, and the dice behind them.
 *
 * The dice are rolled once per (character, target level) and the roll is kept
 * on the character, so reopening the wizard cannot fish for a better one. A
 * kept roll counts only for the level and hit dice it was rolled under and a
 * `mode` of "full"; any other record is replaced by a fresh roll. Every level
 * rolls its whole pool and keeps the better of that total and the old maximum
 * plus the imported gain. The record keeps the faces and Constitution is applied at every read
 * (`hitPointsFromFaces`), so a moved modifier changes the Constitution part and
 * never the dice; a record without faces counts only for the modifier it was
 * rolled under. It is cleared when the level is applied or moves (`runLevelUp`,
 * `guardLevelWrite`). The old maximum is the stored one, never the prepared
 * figure (`storedMaxHp`). See docs/classes/DECISIONS.md, "the level-up roll is
 * kept per level, and the last die level is derived".
 *
 * @returns {Promise<{oldMax: number, newMax: number, conMod: number,
 *   roll: {formula: string, total: number}|null, missingHd: boolean, step: object}>}
 *   `roll` is null where nothing was rolled; `missingHd` is set where the class
 *   prints no hit dice, so none were; `step` is the level's entry for the hit
 *   point record (`hpRollStep`), made from the same figures as `newMax`
 */
export async function levelUpHitPoints(actor, classItem, next) {
  const hd = hdAt(classItem, next);
  const conMod = Number(actor.system?.scores?.con?.mod) || 0;
  const oldMax = storedMaxHp(actor);
  if (!hd) {
    const step = hpRollStep({ level: next, kind: "none", con: conMod, total: 0, max: maximumAfter(0, oldMax), prior: oldMax });
    return { oldMax, newMax: maximumAfter(0, oldMax), conMod, roll: null, missingHd: true, step };
  }

  const stamp = { level: next, mode: "full", hd: `${hd.dice}d${hd.sides}` };
  const held = actor.getFlag(MODULE_ID, FLAG_CLASSES)?.[ROLL_KEY];
  const answers = held && Object.entries(stamp).every(([key, value]) => held[key] === value);
  let kept = answers && (Array.isArray(held.faces) || held.con === conMod) ? held : null;
  if (!kept) {
    // Constitution applies per die, none below one (hitpoints.mjs), as in the
    // picker's rebuild.
    const rolled = await rollHitDice(hd, conMod);
    kept = { ...stamp, con: conMod, formula: rolled.roll.formula, dice: rolled.roll.total, faces: rolled.faces, total: rolled.total };
    await actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.${ROLL_KEY}`]: kept });
  }
  // The total is the faces under the modifier held now; a record without faces
  // reads under the modifier it was rolled with.
  const total = Array.isArray(kept.faces) ? hitPointsFromFaces(kept.faces, conMod, { flat: hd.flat ?? 0 }) : kept.total;
  const newMax = maximumAfter(total, oldMax);
  const step = hpRollStep({
    level: next,
    formula: kept.formula,
    faces: Array.isArray(kept.faces) ? kept.faces : null,
    con: Array.isArray(kept.faces) ? conMod : kept.con,
    flat: hd.flat,
    total,
    max: newMax,
    prior: newMax > total ? oldMax : undefined,
  });
  return { oldMax, newMax, conMod, roll: { formula: kept.formula, total: kept.dice }, missingHd: false, step };
}

/**
 * Run the level-up wizard for one character. Hit points are rolled up front so
 * the dialog shows what it will apply; nothing writes until the wizard
 * confirms. A second open while one is up does nothing, and a wizard whose
 * character's level moved while it was open writes nothing.
 */
export async function openLevelUp(actor) {
  if (isZeroLevel(actor)) {
    // Loaded on demand: surfaces that read this file never open the picker.
    const { openClassPicker } = await import("./assign-app.mjs");
    await openClassPicker(actor);
    return;
  }
  await holdOnce(climbing, actor.uuid, undefined, () => runLevelUp(actor));
}

async function runLevelUpNow(actor) {
  const classItem = await classForActorAsync(actor);
  if (!classItem) {
    notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.levelup.noClass`, { name: actor.name }));
    return;
  }
  const sys = classItem.system;
  const level = levelOf(actor);
  const next = level + 1;
  if (atLevelCap(sys, level)) {
    ui.notifications?.info(game.i18n.format(`${LANG_PREFIX}.levelup.atCap`, { name: actor.name, max: sys.maximumLevel }));
    return;
  }
  const { oldMax, newMax, conMod, roll: hpRoll, missingHd, step: hpStep } = await levelUpHitPoints(actor, classItem, next);

  // The rung's keys are the ones the picker remembers, so an answer here is
  // not asked again there.
  const takenAlready = actor.getFlag(MODULE_ID, FLAG_CLASSES)?.awardsTaken ?? [];
  // The dialog below never redraws, so the names and held counts it reads come off the whole index.
  await refsReady();
  const { fixed, choices } = awardsAt(actor, classItem, next, takenAlready);
  const repertoire = await owedRepertoire(actor, classItem, next, { above: level });
  const lists = choices.length
    ? await choiceLists({ spells: choices.some((a) => a.choice?.from === "spellList") })
    : null;
  const choiceBlocks = choices
    .map((a, index) =>
      rungSelectHtml({
        name: `choice-${index}`,
        label: rungLabel(a, "levelup.pick"),
        options: rungOptions(a.choice, classItem, actor, null, { level: next, lists }),
      }),
    )
    .join("");
  const fixedList = fixed
    .map((a) => `<li>${foundry.utils.escapeHTML(refName(a.ref) ?? a.name ?? a.ref)}</li>`)
    .join("");

  // Boxed: the hint rule in styles/classes.css reaches a `.hint` only inside a
  // named box.
  const content = `
    <div class="acks-extras-classes-levelup-body">
    <p>${game.i18n.format(`${LANG_PREFIX}.levelup.prompt`, { name: actor.name, class: classItem.name, level: next })}</p>
    <p><strong>${game.i18n.localize(`${LANG_PREFIX}.levelup.hp`)}:</strong> ${oldMax} → ${newMax}${
      hpRoll ? ` <span class="acks-extras-classes-refname">(${hpRoll.formula}: ${hpRoll.total}${conMod ? `, CON ${conMod > 0 ? "+" : ""}${conMod}/die` : ""})</span>` : ""
    }</p>
    ${missingHd ? `<p class="hint">${game.i18n.localize(`${LANG_PREFIX}.levelup.noHd`)}</p>` : ""}
    ${fixedList ? `<p><strong>${game.i18n.localize(`${LANG_PREFIX}.levelup.granted`)}:</strong></p><ul>${fixedList}</ul>` : ""}
    ${repertoireHtml(repertoire)}
    ${choiceBlocks}
    ${choiceBlocks ? `<p class="hint">${game.i18n.localize(`${LANG_PREFIX}.levelup.openHint`)}</p>` : ""}
    </div>`;

  // The body grows with the class; `acks-extras-scroll` (styles/lib.css) keeps
  // it from being clipped under core's `overflow: hidden`.
  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: game.i18n.localize(`${LANG_PREFIX}.levelup.title`), resizable: true },
    content,
    ok: {
      // Position-preserving, empties included: position names the rung.
      label: game.i18n.localize(`${LANG_PREFIX}.levelup.apply`),
      callback: (_event, button) => readRungs(button.form, "choice-", choices.length),
    },
  });
  if (!picked) return;
  // Another seat or the picker may have moved the level while the wizard was open.
  if (levelOf(actor) !== level) {
    notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.levelup.moved`, { name: actor.name, level: levelOf(actor) }));
    return;
  }

  // Each write names its step, so a climb cut short says where it stopped
  // (`levelup.failed.<step>`).
  let step = "level";
  try {
    // The level lands first; a refused apply leaves no grant or hit points behind.
    const applied = await applyClass(actor, classItem, { level: next, confirm: false });
    if (!applied?.applied) return;

    // A rung closes once what answers it is on the sheet, granted as the
    // proficiency type of its list or already held; an unresolved pick leaves it open.
    step = "grants";
    const grants = [];
    const round = roundPicks(fixed, Object.values(picked));
    await grantFixed(actor, round.before, grants);
    await grantRepertoire(actor, repertoire);
    const closed = [];
    for (const [index, choice] of choices.entries()) {
      const answer = picked[index];
      if (!closesRung(answer)) continue;
      if (grantsFrom(answer)) {
        const before = grants.length;
        /** @type {unknown} */
        const asked = choice.choice;
        const rung = /** @type {{from?: string, list?: string, repeats?: boolean}} */ (asked);
        await grantAbility(actor, answer, grants, { proficiencyType: rungProficiencyType(rung), again: rung.repeats === true, learned: learnedBy(classItem, rung) });
        if (grants.slice(before).some((g) => g.missing)) continue;
      }
      closed.push(choice.key);
    }
    await grantFixed(actor, round.after, grants);
    await grantDependents(actor, classItem, next, grants);

    // The maximum on each side of the climb is recorded so lowering the level
    // (`guardLevelWrite`) can restore it; the closed rungs and the level's step
    // ride the same write.
    step = "hitPoints";
    const flag = actor.getFlag(MODULE_ID, FLAG_CLASSES) ?? {};
    const oldValue = Number(actor.system?.hp?.value) || 0;
    const hpAt = (Array.isArray(flag.hpAt) ? flag.hpAt : []).filter((r) => r.level < level);
    const taken = Array.isArray(flag.awardsTaken) ? flag.awardsTaken : [];
    await actor.update({
      "system.hp.max": newMax,
      "system.hp.value": oldValue + Math.max(0, newMax - oldMax),
      [`flags.${MODULE_ID}.${FLAG_CLASSES}.hpAt`]: [...hpAt, { level, max: oldMax }, { level: next, max: newMax }],
      [`flags.${MODULE_ID}.${FLAG_CLASSES}.${HP_ROLLS_KEY}`]: withHpRoll(hitPointRolls(actor), { ...hpStep, at: Date.now() }),
      [`flags.${MODULE_ID}.${FLAG_CLASSES}.${ROLL_KEY}`]: unset(),
      ...(closed.length ? { [`flags.${MODULE_ID}.${FLAG_CLASSES}.awardsTaken`]: [...new Set([...taken, ...closed])] } : {}),
    });

    step = "chat";
    const grantNames = grants.map((g) => (g.missing ? `${g.name} (?)` : g.name));
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content: noticeCard("level", `<p>${game.i18n.format(`${LANG_PREFIX}.levelup.chat`, {
        name: actor.name,
        class: classItem.name,
        level: next,
        hp: `${oldMax} → ${newMax}`,
      })}</p>${grantNames.length ? `<p>${grantNames.map((n) => foundry.utils.escapeHTML(n)).join(", ")}</p>` : ""}${repertoireHtml(repertoire)}`),
    });
  } catch (error) {
    console.error(`${MODULE_ID} | level-up of ${actor.name} stopped at ${step}`, error);
    notifyFault("error", game.i18n.format(`${LANG_PREFIX}.levelup.failed.${step}`, { name: actor.name, error: error?.message ?? String(error) }));
  }
}

/**
 * One climb as an entry of the `hitPoints` set: the imported gain loads before
 * the roll is kept against it, and where it did not load the level stays.
 */
const runLevelUp = classesSets.hitPoints.command(runLevelUpNow, { refuse: refuseUnloaded(undefined) });

/**
 * Roll a character's hit points afresh and write them as the full total,
 * current points with it: the sheet's hit-dice roll. `rollFullHitPoints` holds
 * the arithmetic. A character with a class has the climbs' record (`hpAt`)
 * replaced by the new figure, as `guardLevelWrite` does for a rebuilt maximum;
 * the hit point record is replaced by the roll's steps either way.
 * @returns {Promise<{max: number, steps: object[]}|null>} `steps` are the
 *   record's (`hpRollStep`); null where the hit dice cannot be read and
 *   nothing was written (`rerollRefusal` says why)
 */
async function rerollHitPointsNow(actor) {
  const classItem = await classForActorAsync(actor);
  const built = await rollFullHitPoints(actor, classItem);
  if (!built) return null;
  const level = Number(actor.system?.details?.level) || 0;
  await actor.update({
    "system.hp.max": built.max,
    "system.hp.value": built.max,
    [`flags.${MODULE_ID}.${FLAG_CLASSES}.${HP_ROLLS_KEY}`]: built.steps,
    ...(classItem && level >= 1 ? { [`flags.${MODULE_ID}.${FLAG_CLASSES}.hpAt`]: [{ level, max: built.max }] } : {}),
  });
  return built;
}

/** `rerollHitPointsNow` behind the `hitPoints` set's load; unloaded, it answers null. */
export const rerollHitPoints = classesSets.hitPoints.command(rerollHitPointsNow, { refuse: refuseUnloaded(null) });

/**
 * Why `rerollHitPoints` wrote nothing, for the caller to show in place of a
 * roll: the bound class sets no hit dice for the levels held, or the
 * character's own formula is not one cell of dice.
 * @returns {Promise<string>} the localized reason
 */
export async function rerollRefusal(actor) {
  const classItem = await classForActorAsync(actor);
  const name = actor?.name ?? "";
  if (classItem && (Number(actor?.system?.details?.level) || 0) >= 1) {
    return game.i18n.format(`${LANG_PREFIX}.levelup.rerollNoHd`, { name, class: classItem.name });
  }
  return game.i18n.format(`${LANG_PREFIX}.levelup.rerollUnreadable`, { name, hd: String(actor?.system?.hp?.hd ?? "") });
}

/**
 * The guard on a write to a bound character's experience or level, run on
 * the writing client before the write leaves it (`preUpdateActor`), folding
 * its corrections into the same write.
 *
 * - **A gain stops at one level.** Experience raised by a write that leaves
 *   the level where it is stops at `xpCeiling` of the level held, and the
 *   writer is told what was kept off — for a character whose experience is
 *   tracked. A write that also sets the level (the picker, chargen, a sheet
 *   import) sets the experience that goes with it, and `uncappedXp()` exempts
 *   a write whose experience is not an award.
 * - **A level set by hand carries its class row** (`followLevel`), raised or
 *   lowered, and the experience moves into the new level's band. An apply's
 *   own write (it records `appliedLevel`) already does both.
 * - **A 0th-level character** gets the gate's threshold as its next one,
 *   unless a person typed one there (`ownNext`), and
 *   the mark that says it was stored, on every experience write, and nothing
 *   else here. The threshold is stored only from a table in hand: with the
 *   table still unloaded the write goes without it, and the writing client
 *   stores it after the load (`settleZeroThreshold`, from `onActorUpdate`); a
 *   write of the table stores it on every 0th-level character (the figure
 *   keeper, `zero-level.mjs`).
 * - **A lowered level reopens what the climbs above it closed.** Rung keys
 *   above the new level leave `awardsTaken`, so the next climb asks them again
 *   (an option still held is offered first, and answering with it grants
 *   nothing); the ready notice may fire again; and where a climb recorded the
 *   maximum the character held at the new level, it is put back, current hit
 *   points capped beneath it — unless the write sets the maximum itself.
 *   The hit point record loses its steps above the new level. Abilities the
 *   higher rungs granted stay on the sheet.
 * - **A raised level says what it leaves undone:** abilities and hit points,
 *   unless the write sets the maximum itself.
 * - **A rebuilt maximum ends the record.** A write that sets the level and the
 *   maximum together has rolled a fresh total, and the climbs' record is
 *   replaced by that one figure.
 * - **A bound class its shelf has let go cannot be awaited here, nor a class
 *   it borrows its bands or cleaves from.** The cap and the class row are then
 *   folded in by a follow-up write once they load (`settleLevelWrite`); the
 *   rest of the guard needs no class.
 */
export function guardLevelWrite(actor, changes, options) {
  if (actor?.type !== ACTOR_TYPE.character) return;
  const { getProperty, setProperty, flattenObject } = foundry.utils;
  const writtenLevel = getProperty(changes, "system.details.level");
  const writtenXp = getProperty(changes, "system.details.xp.value");
  if (writtenLevel === undefined && writtenXp === undefined) return;
  // A 0th-level character's next threshold is the gate's; a write that moves
  // the level off 0th is the class picker's and goes on below.
  if (isZeroLevel(actor) && (writtenLevel === undefined || sameValue(writtenLevel, 0))) {
    const need = writtenXp === undefined || ownNext(actor, changes.system?.details?.xp?.next) ? null : zeroLevelXp(actor);
    // The threshold and the mark that makes it a stored one go in the same write.
    if (need != null) {
      setProperty(changes, "system.details.xp.next", need);
      setProperty(changes, `flags.${MODULE_ID}.${FLAG_ZERO_XP}`, need);
    }
    return;
  }
  const classItem = classForActor(actor);
  const flag = actor.getFlag(MODULE_ID, FLAG_CLASSES) ?? {};
  // A class bound by an apply that its shelf has let go is not absent, and a class
  // whose bands are another's reads short while that one loads: the class half of
  // this guard runs once they load (`settleLevelWrite`).
  const lending = Boolean(classItem) && lendersOf(classItem).length > 0 && classesLoading();
  const deferred = (!classItem && Boolean(flag.uuid || flag.key)) || lending;
  if (!classItem && !deferred) return;
  const held = levelOf(actor);
  // A form submits every field, so a level equal to the held one sets nothing.
  const level = writtenLevel === undefined ? held : Math.max(1, Number(writtenLevel) || 1);
  const flagPath = `flags.${MODULE_ID}.${FLAG_CLASSES}`;
  const settle = deferred && options ? { capped: !classItem && !options[MODULE_ID]?.[UNCAPPED_XP], level, held, xp: Number(actor.system?.details?.xp?.value) || 0, writtenXp, written: flattenObject(changes), before: {} } : null;
  if (settle) {
    for (const path of Object.keys(settle.written)) settle.before[path] = getProperty(actor, path);
    const token = `${actor.id}:${++settleSeq}`;
    settling.set(token, settle);
    for (const old of settling.keys()) if (settling.size > 16) settling.delete(old);
    options[MODULE_ID] = { ...options[MODULE_ID], [SETTLE]: token };
  }

  if (classItem && writtenXp !== undefined && level === held && earnsExperience(actor) && !options?.[MODULE_ID]?.[UNCAPPED_XP]) {
    const before = Number(actor.system?.details?.xp?.value) || 0;
    const { value, lost } = capXpGain(before, Number(writtenXp) || 0, xpCeiling(classItem.system, held));
    if (lost) {
      setProperty(changes, "system.details.xp.value", value);
      ui.notifications?.info(game.i18n.format(`${LANG_PREFIX}.levelup.capped`, { name: actor.name, xp: value, lost }));
    }
  }

  if (level === held) return;
  // A roll kept for the climb from the held level is that level's, not the new one's.
  if (flag[ROLL_KEY] != null) setProperty(changes, `${flagPath}.${ROLL_KEY}`, unset());
  const byHand = getProperty(changes, `${flagPath}.appliedLevel`) === undefined;
  if (byHand) {
    if (classItem && !lending) followLevel(actor, classItem, changes, level);
    else if (settle) settle.follow = true;
  }
  // Likewise a maximum equal to the one held was submitted, not rebuilt.
  const writtenMax = getProperty(changes, "system.hp.max");
  const setsMax = writtenMax !== undefined && Number(writtenMax) !== Number(actor.system?.hp?.max);
  if (setsMax) setProperty(changes, `${flagPath}.hpAt`, [{ level, max: Number(writtenMax) || 0 }]);
  if (level > held) {
    if (byHand && !setsMax) notifyGuidance("info", game.i18n.format(`${LANG_PREFIX}.levelup.typed`, { name: actor.name, level }));
    return;
  }

  const taken = getProperty(changes, `${flagPath}.awardsTaken`) ?? flag.awardsTaken ?? [];
  const kept = taken.filter((key) => (awardKeyLevel(key) ?? 0) <= level);
  if (kept.length !== taken.length) setProperty(changes, `${flagPath}.awardsTaken`, kept);
  if (Number(flag.notifiedLevel) >= level) setProperty(changes, `${flagPath}.notifiedLevel`, null);
  // Steps above the new level are dropped unless the write carries its own record.
  const rolls = flag[HP_ROLLS_KEY];
  if (Array.isArray(rolls) && getProperty(changes, `${flagPath}.${HP_ROLLS_KEY}`) === undefined) {
    const below = rolls.filter((s) => Number(s?.level) <= level);
    if (below.length !== rolls.length) setProperty(changes, `${flagPath}.${HP_ROLLS_KEY}`, below);
  }
  if (setsMax) return;
  const record = flag.hpAt ?? [];
  const restored = Number(record.find((r) => r.level === level)?.max);
  if (Number.isFinite(restored) && restored > 0) {
    const value = Number(getProperty(changes, "system.hp.value") ?? actor.system?.hp?.value) || 0;
    setProperty(changes, "system.hp.max", restored);
    setProperty(changes, "system.hp.value", Math.min(value, restored));
  }
  setProperty(changes, `${flagPath}.hpAt`, record.filter((r) => r.level <= level));
}

/** Does a written value equal the held one, a blank matching an unset field? */
const sameValue = (written, held) => String(written ?? "") === String(held ?? "");

/**
 * Fold the bound class's row for `level` into a write that sets the level by
 * hand: saves, attack throw, title, XP to next, hit dice, cleaves, the damage
 * bonus under the character's standing election, and the slot grid; and the
 * experience, moved into the new level's band (`xpForLevel`). The typed level
 * and the class name stay as written. A path the write sets to a value other
 * than the held one keeps it, while a value a form merely submitted gives
 * way. What is folded in joins the applied ledger, experience excepted, so
 * the next apply does not mark it as a hand edit. Hit points and abilities
 * are not touched: the wizard and the picker roll and grant them.
 */
function followLevel(actor, classItem, changes, level, past = null) {
  const { getProperty, setProperty } = foundry.utils;
  const flagPath = `flags.${MODULE_ID}.${FLAG_CLASSES}`;
  const classKey = classItem.system.key || classItem.name.toLowerCase();
  const standing = actor.getFlag(MODULE_ID, FLAG_CLASSES)?.damageBonus;
  const election = standing?.class === classKey ? standing.applies : null;
  const { update, level: rowLevel } = classUpdateData(actor, classItem, level, { election });
  // `past` is the write as it stood before it landed, for a fold made after it did.
  const own
    = past?.own
      ?? ((path) => {
        const written = getProperty(changes, path);
        return written !== undefined && !sameValue(written, getProperty(actor, path));
      });
  for (const [path, value] of Object.entries(update)) {
    if (path === "system.details.level" || path === "system.details.class" || own(path)) continue;
    setProperty(changes, path, value);
    setProperty(changes, `${flagPath}.applied.${path}`, value);
  }
  setProperty(changes, `${flagPath}.appliedLevel`, rowLevel);
  if (own(XP_PATH)) return;
  const xp = xpForLevel(classItem, rowLevel, past?.held ?? levelOf(actor), past?.xp ?? actor.system?.details?.xp?.value);
  if (xp != null) setProperty(changes, XP_PATH, xp);
}

/**
 * The class-dependent half of `guardLevelWrite`, run after a write whose bound
 * class was not held when it left: the gain's cap, and the class row a level set
 * by hand carries, folded in by one follow-up write on the writing client. A
 * write that has since moved the level or the experience again is left alone, and
 * the follow-up is exempt from the cap and sets no level, so the guard cannot
 * turn it into another.
 */
async function settleLevelWrite(actor, s) {
  const classItem = await classForActorAsync(actor);
  if (!classItem || levelOf(actor) !== s.level) return;
  const { setProperty, flattenObject } = foundry.utils;
  const out = {};
  if (s.capped && s.level === s.held && s.writtenXp !== undefined && earnsExperience(actor) && Number(actor.system?.details?.xp?.value) === Number(s.writtenXp)) {
    const { value, lost } = capXpGain(s.xp, Number(s.writtenXp) || 0, xpCeiling(classItem.system, s.held));
    if (lost) {
      setProperty(out, XP_PATH, value);
      ui.notifications?.info(game.i18n.format(`${LANG_PREFIX}.levelup.capped`, { name: actor.name, xp: value, lost }));
    }
  }
  if (s.follow) {
    await classDocuments();
    const own = (path) => path in s.written && !sameValue(s.written[path], s.before[path]);
    followLevel(actor, classItem, out, s.level, { own, held: s.held, xp: s.xp });
  }
  // The follow-up carries the settled mark: the write that left it tells the ready notice once, after this.
  if (Object.keys(flattenObject(out)).length) await actor.update(out, { [MODULE_ID]: { [UNCAPPED_XP]: true, [SETTLED]: true } });
}

/** Tell this seat a character has the experience to leave `level` (0 leaves for a class of its owner's choosing). */
const notifyReady = (actor, level) =>
  ui.notifications?.info(game.i18n.format(`${LANG_PREFIX}.${level === 0 ? "zero" : "levelup"}.ready`, { name: actor.name, level: level + 1 }));

/**
 * Notify (once per level) when a character's XP reaches its threshold.
 * The seat that wrote the experience tells itself; the character's other owners
 * are told when the record of that notice arrives, so an owner whose Judge
 * awarded the experience hears it too.
 */
async function onActorUpdate(actor, changes, options, userId) {
  if (userId !== game.userId) {
    const told = foundry.utils.getProperty(changes, `flags.${MODULE_ID}.${FLAG_CLASSES}.notifiedLevel`);
    if (Number.isInteger(told) && actor instanceof Actor && actor.isOwner) notifyReady(actor, told);
    return;
  }
  if (options?.[MODULE_ID]?.[SETTLED]) return;
  const token = options?.[MODULE_ID]?.[SETTLE];
  const settle = settling.get(token);
  settling.delete(token);
  if (settle) await settleLevelWrite(actor, settle).catch((error) => console.error(`${MODULE_ID} | the level write's class half failed`, error));
  if (!(actor instanceof Actor) || foundry.utils.getProperty(changes, XP_PATH) === undefined) return;
  if (isZeroLevel(actor)) {
    // The threshold is stored from the loaded table (an entry of the `experience` set), and the ready notice decided from the stored one.
    await settleZeroThreshold(actor);
    const flag = actor.getFlag(MODULE_ID, FLAG_CLASSES) ?? {};
    if (holdsFirst(actor) && flag.notifiedLevel !== 0) {
      notifyReady(actor, 0);
      actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.notifiedLevel`]: 0 });
    }
    return;
  }
  const classItem = await classForActorAsync(actor);
  if (!classItem) return;
  const level = Math.max(1, Number(actor.system?.details?.level) || 1);
  const threshold = classItem.system.nextXp(level);
  if (threshold == null) return;
  const xp = Number(actor.system?.details?.xp?.value) || 0;
  const flag = actor.getFlag(MODULE_ID, FLAG_CLASSES) ?? {};
  if (xp >= threshold && flag.notifiedLevel !== level) {
    notifyReady(actor, level);
    actor.update({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.notifiedLevel`]: level });
  }
}

/** Does a character this user owns hold the experience for the next level? */
export function levelUpDue(actor) {
  if (!actor.isOwner) return false;
  if (isZeroLevel(actor)) return holdsFirst(actor);
  const classItem = classForActor(actor);
  if (!classItem) return false;
  const threshold = classItem.system.nextXp(levelOf(actor));
  return threshold != null && (Number(actor.system?.details?.xp?.value) || 0) >= threshold;
}

/** Inject the level-up control beside the class picker when XP qualifies. */
function onRenderCharacterSheet(app, element) {
  const root = elementOf(element);
  if (!root) return;
  const doc = app.document;
  if (!(doc instanceof Actor) || doc.type !== ACTOR_TYPE.character) return;
  const pick = root.querySelector(".acks-extras-classes-pick");
  if (!pick || pick.parentElement.querySelector(".acks-extras-classes-levelup")) return;
  if (!levelUpDue(doc)) return;
  const btn = document.createElement("a");
  btn.className = "acks-extras-classes-levelup";
  const says = game.i18n.localize(isZeroLevel(doc) ? `${LANG_PREFIX}.zero.tooltip` : `${LANG_PREFIX}.levelup.tooltip`);
  btn.setAttribute("role", "button");
  btn.setAttribute("aria-label", says);
  btn.dataset["tooltipText"] = says;
  btn.innerHTML = '<i class="fa-solid fa-arrow-up-right-dots"></i>';
  btn.addEventListener("click", (event) => {
    event.preventDefault();
    void openLevelUp(doc);
  });
  pick.insertAdjacentElement("afterend", btn);
}

/** Register the write guard, the XP watch and the sheet control (called once from classes/module.mjs). */
export function registerLevelUp() {
  Hooks.on("preUpdateActor", guardLevelWrite);
  Hooks.on("updateActor", onActorUpdate);
  Hooks.on("renderApplicationV2", onRenderCharacterSheet);
}
