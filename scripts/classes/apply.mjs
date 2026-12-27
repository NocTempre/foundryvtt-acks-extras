/* global game, foundry, ui, ChatMessage */
/**
 * Applying a class document to a character: one batched update carrying the
 * printed values for the character's level — saves and attack throw (via the
 * released-key write layer), title, XP-to-next, hit-dice formula, cleaves,
 * and the vancian slot grid; experience moved into the level's band when the
 * level moves; and, when the level is being SET rather than earned, the
 * abilities that level owes.
 *
 * Never silent: `applyClass` shows what it is about to change (old → new) and
 * marks fields whose current value differs from what the LAST apply wrote —
 * a hand edit — before anything lands. The written values are recorded on the
 * actor (`flags["acks-extras"].classes.applied`) so the next apply can make
 * that distinction again.
 */
import { noticeCard } from "../lib/roll-card.mjs";
import { savesUpdateData } from "../lib/actor-compat.mjs";
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES, FLAG_FROM_CLASS } from "./constants.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { pathGroups, pathTrainingChanges, unansweredGroups, actorPaths } from "./paths.mjs";
import { planTrainingSync } from "./training-logic.mjs";
import { saveBandAt, attackBandAt, resolveLevelValue, refName, refsReady, classDocuments } from "./registry.mjs";
import { HP_ROLLS_KEY, closeHpRolls, importedZeroLevelCarry, maximumAfter, normalizeHd, rebuildHitPoints, storedMaxHp, xpForLevel } from "./hitpoints.mjs";
import { clampLevel } from "./level-cap.mjs";
import { grantLanguages } from "./languages.mjs";
import { slotGridSource, slotRowAt } from "./casting.mjs";
import { adventuringDoc, awardsThrough, choiceLists, grantAbility, grantAdventuring, grantDependents, grantFixed, learnedBy, rungsTaken, ownsRef, refOf, roundPicks, rungProficiencyType } from "./grants.mjs";
import { grantRepertoire, owedRepertoire, repertoireHtml } from "./order-repertoire.mjs";
import { closesRung, comingWith, grantsFrom, readRungs, rungLabel, rungOptions, rungSelectHtml } from "./picks.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ATTRIBUTES } from "../lib/vocab.mjs";
import { requirementsLine, unmetRequirements } from "./attributes.mjs";
import { keyAttributeFloor } from "./xp-bonus.mjs";
import { classesSets, refuseUnloaded } from "./rules.mjs";
import { perfMark } from "../lib/util.mjs";

/** What the timing marks of a class or a package handed over begin with; a live walk reads them back (`perfMark`). */
export const PACKAGE_MARK = "acks-extras package: ";

export { normalizeHd };

/** Where a character's experience is stored. */
export const XP_PATH = "system.details.xp.value";

/**
 * The class's damage-bonus ladder, and who the bonus applies to. A class
 * states it as a progression column; the column's KEY says who it applies
 * to: `meleeDamageBonus`, `missileDamageBonus`, unrestricted `damageBonus`,
 * or `electedDamageBonus`, whose scope the character elects once, at 1st
 * level, rather than the class fixing it.
 * @returns {{ladder: object, scope: "melee"|"missile"|"both"|null}|null}
 *   `scope` is null only for an elected column, where the election is the
 *   character's.
 */
export function damageBonusLadder(classItem) {
  const ladder = (classItem?.system?.ladders ?? []).find((l) => /damagebonus$/i.test(String(l.key ?? "")));
  if (!ladder) return null;
  const key = String(ladder.key).toLowerCase();
  const scope = key.startsWith("melee") ? "melee" : key.startsWith("missile") ? "missile" : key.startsWith("elected") ? null : "both";
  return { ladder, scope };
}

/** A ladder's value at `level`: the highest rung at or below it. */
function ladderValueAt(ladder, level) {
  const rungs = (ladder?.values ?? []).filter((r) => Number(r.atLevel) <= level);
  if (!rungs.length) return null;
  const rung = rungs.reduce((best, r) => (Number(r.atLevel) > Number(best.atLevel) ? r : best));
  const value = Number(rung.value);
  return Number.isFinite(value) ? value : null;
}

/** The core damage-mod paths a bonus applying to `applies` writes. */
function damageBonusUpdate(value, applies) {
  const update = {};
  if (applies === "melee" || applies === "both") update["system.damage.mod.melee"] = value;
  if (applies === "missile" || applies === "both") update["system.damage.mod.missile"] = value;
  return update;
}

/**
 * The update a class document prescribes for a character at `level`.
 * Pure build, no writes. Paths whose printed cell is absent are skipped —
 * an apply never zeroes a field the book left blank — except the XP to the
 * next level, which is 0 where the class has no next level or prints no
 * figure for it (the bar reads 0 as no target).
 *
 * @param {object} [options]
 * @param {"melee"|"missile"|"both"|null} [options.election] the character's
 *   answer where the damage-bonus column is unqualified. Without one such a
 *   bonus is left out entirely rather than guessed at — `applyClass` asks.
 * @returns {{update: object, level: number, missing: string[]}}
 */
export function classUpdateData(actor, classItem, level, { election = null } = {}) {
  const sys = classItem.system;
  const missing = [];
  const clamped = clampLevel(sys, level);
  const update = {
    "system.details.class": classItem.name,
    "system.details.level": clamped,
  };

  const row = sys.levelRow(clamped);
  if (row) {
    if (row.title) update["system.details.title"] = row.title;
    const hd = normalizeHd(row.hd);
    if (hd) update["system.hp.hd"] = hd;
  } else missing.push("levels");

  update["system.details.xp.next"] = sys.nextXp(clamped) ?? 0;

  const saves = saveBandAt(classItem, clamped);
  if (saves) Object.assign(update, savesUpdateData(saves));
  else missing.push("saves");

  const attack = attackBandAt(classItem, clamped);
  if (attack?.throw != null) update["system.attack.throw"] = attack.throw;
  else missing.push("attack");

  const cleaves = resolveLevelValue(sys.cleaves, clamped);
  if (typeof cleaves === "number") update["system.fight.cleaves"] = Math.max(0, Math.floor(cleaves));

  // The class's damage bonus reaches the damage roll only through core's own
  // `system.damage.mod` fields — core pushes them onto the damage parts, and
  // nothing else in the family writes them, so a bonus left here never leaves
  // the class sheet. The loadout effect ADDS to these, so a base written here
  // composes with fighting-style specialization instead of fighting it.
  const dmg = damageBonusLadder(classItem);
  if (dmg) {
    const value = ladderValueAt(dmg.ladder, clamped);
    const applies = dmg.scope ?? election;
    if (value != null && applies) Object.assign(update, damageBonusUpdate(value, applies));
  }

  // Vancian slot grid: the one tradition `slotGridSource` picks writes the
  // system grid.
  const gridSource = slotGridSource(sys.casting);
  if (gridSource) {
    const slots = slotRowAt(gridSource, clamped);
    if (slots) {
      let any = false;
      for (let n = 1; n <= 6; n++) {
        const max = slots[`s${n}`];
        if (typeof max === "number") {
          update[`system.spells.${n}.max`] = max;
          if (max > 0) any = true;
        }
      }
      update["system.spells.enabled"] = any;
    }
  }

  return { update, level: clamped, missing };
}

/** The current actor value at an update path (dot-path read). */
const currentAt = (actor, path) => foundry.utils.getProperty(actor, path);

/** The elections an elected damage bonus offers, in display order. */
const DAMAGE_BONUS_OPTIONS = ["melee", "missile"];

/**
 * Ask which attacks this character's class damage bonus applies to. Asked
 * only where the column is elected, and only once — the answer is recorded
 * on the character and honoured by every later apply. Its own small prompt,
 * since every caller that matters suppresses the confirm dialog.
 * @returns {Promise<"melee"|"missile"|"both"|null>} null when dismissed.
 */
async function askDamageBonusElection(actor, classItem) {
  const content
    = `<p>${game.i18n.format(`${LANG_PREFIX}.damageBonus.prompt`, {
      actor: foundry.utils.escapeHTML(actor.name),
      class: foundry.utils.escapeHTML(classItem.name),
    })}</p>`
    + `<div class="form-group"><label>${game.i18n.localize(`${LANG_PREFIX}.damageBonus.label`)}</label>`
    + `<select name="applies">${DAMAGE_BONUS_OPTIONS.map(
      (k) => `<option value="${k}">${game.i18n.localize(`${LANG_PREFIX}.damageBonus.${k}`)}</option>`,
    ).join("")}</select></div>`
    + `<p class="hint">${game.i18n.localize(`${LANG_PREFIX}.damageBonus.hint`)}</p>`;
  return foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: game.i18n.localize(`${LANG_PREFIX}.damageBonus.title`), resizable: true },
    content,
    modal: true,
    ok: { callback: (_event, button) => button.form.elements.applies.value },
  });
}

/**
 * Carry the class's COMBAT TRAINING onto the character: its training
 * ActiveEffect (`weaponProf`, `armourProficiency`, `styleProficient`) is
 * copied onto the actor, stamped with the class it came from so a re-apply
 * or a class change replaces exactly what a previous apply put there — in
 * place (`planTrainingSync`), so a re-apply of the class held writes nothing
 * and no read finds the character untrained mid-swap. A class stating no
 * training leaves none. See docs/classes/DECISIONS.md, "2026-08-22 — a
 * class's training is copied to the character, because transfer cannot
 * reach one".
 * @returns {Promise<ActiveEffect[]>} the class training effects the actor holds after the sync
 */
export async function syncClassTraining(actor, classItem, selections = null) {
  if (!actor) return [];
  const mine = actor.effects.filter((e) => e.getFlag?.(MODULE_ID, FLAG_FROM_CLASS));
  const source = (classItem?.effects ?? []).filter((e) => (e.changes ?? []).length);
  // A class whose training is stated PER PATH (the Barbarian's regions) carries
  // none of its own, so the chosen option's is the only training there is —
  // which is why this runs whether or not the class itself states one.
  const chosen = pathTrainingChanges(classItem?.system, selections ?? actorPaths(actor));
  const data = source.map((e) => {
    const raw = e.toObject();
    delete raw._id;
    raw.transfer = false;
    raw.disabled = false;
    raw.flags = foundry.utils.mergeObject(raw.flags ?? {}, {
      [MODULE_ID]: { [FLAG_FROM_CLASS]: classItem.uuid },
    });
    return raw;
  });
  if (chosen.length) {
    data.push({
      name: game.i18n.format(`${LANG_PREFIX}.paths.trainingEffect`, { class: classItem?.name ?? "" }),
      img: "icons/svg/upgrade.svg",
      changes: chosen,
      transfer: false,
      disabled: false,
      flags: { [MODULE_ID]: { [FLAG_FROM_CLASS]: classItem?.uuid ?? "" } },
    });
  }
  // Updates, then creates, then removals: no held effect is gone before every
  // write that replaces it has landed.
  const plan = planTrainingSync(mine.map((e) => e.toObject()), data);
  if (plan.update.length) await actor.updateEmbeddedDocuments("ActiveEffect", plan.update.map(replacingOwnFlags));
  if (plan.create.length) await actor.createEmbeddedDocuments("ActiveEffect", plan.create);
  if (plan.remove.length) await actor.deleteEmbeddedDocuments("ActiveEffect", plan.remove, managedDelete());
  return actor.effects.filter((e) => e.getFlag?.(MODULE_ID, FLAG_FROM_CLASS));
}

/**
 * A training update that replaces this module's flags whole, so a stamp the
 * class's effect no longer carries comes off the copy with the rest; any
 * other scope merges as an update does.
 */
function replacingOwnFlags({ _id, data: { flags = {}, ...rest } }) {
  const update = { _id, ...rest };
  for (const [scope, value] of Object.entries(flags)) {
    update[`flags.${scope}`] = scope === MODULE_ID ? foundry.data.operators.ForcedReplacement.create(value) : value;
  }
  return update;
}

/**
 * Does binding `classItem` at `level` re-bind the class `actor` already holds,
 * at the level it holds? Such a bind sets nothing the character does not
 * already carry, so the class picker keeps its hit points rather than rolling
 * them again; a bind at another level still sets that level.
 */
export function rebindsHeldClass(actor, classItem, level) {
  const held = actor?.getFlag?.(MODULE_ID, FLAG_CLASSES);
  const key = classItem?.system?.key || String(classItem?.name ?? "").toLowerCase();
  return Boolean(key) && held?.key === key && Number(actor?.system?.details?.level) === Number(level);
}

/**
 * Everything an apply refuses on, settled before it writes anything: a class
 * that is no class, a stub, or an elected damage-bonus column left
 * unanswered. The election is asked here where one is owed and none is held
 * for this class (it stands once given; changing class asks again), so a
 * caller that clears the sheet first can ask before it does, and passes the
 * answer on as `applyClass`'s `election`. An `unattended` caller is never
 * asked: where the election is owed and none is held or passed in, the apply
 * proceeds with the election unmade (`election: null`, `owed: true`), and
 * nothing is chosen on the character's behalf.
 * @param {object} [options]
 * @param {string|null} [options.election] an answer the caller already holds
 * @param {boolean} [options.unattended] build no dialog; leave an owed election unmade
 * @returns {Promise<{ok: boolean, election?: string|null, classKey?: string, owed?: boolean}>}
 *   `ok` false on a refusal or a dismissed election; `owed` true only where
 *   an unattended apply left the election unmade
 */
export async function readyToApply(actor, classItem, { election: answer = null, unattended = false } = {}) {
  if (!actor || classItem?.type !== `${MODULE_ID}.class`) return { ok: false };
  if (classItem.system.isStub) {
    notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.apply.stub`, { name: classItem.name }));
    return { ok: false };
  }
  // Asked here rather than in applyClass's confirm dialog, which every apply
  // surface suppresses.
  const classKey = classItem.system.key || classItem.name.toLowerCase();
  const dmgLadder = damageBonusLadder(classItem);
  const remembered = actor.getFlag(MODULE_ID, FLAG_CLASSES)?.damageBonus ?? null;
  const held = remembered?.class === classKey ? remembered.applies : null;
  if (!dmgLadder || dmgLadder.scope) return { ok: true, election: null, classKey };
  if (!held && !answer && unattended) return { ok: true, election: null, classKey, owed: true };
  const election = held ?? answer ?? (await askDamageBonusElection(actor, classItem));
  // Cancelling a permanent choice cancels the apply rather than picking one.
  return election ? { ok: true, election, classKey } : { ok: false };
}

/**
 * Apply `classItem` to `actor` at `level` (default: the actor's current
 * level, floored to 1). Shows a confirm dialog listing every change and
 * flagging hand-edited fields; `{confirm: false}` skips it. Records the
 * applied ledger on the actor.
 *
 * `{grantAwards: true}` also hands over the abilities owed at and below that
 * level (Adventuring, fixed awards, one pick per choice award), asked in the
 * same dialog — only the paths that SET a level pass it; chargen and the
 * level-up wizard grant their own rung and do not want the whole ladder
 * handed over underneath it.
 *
 * @param {object} [options]
 * @param {string[]} [options.answered] award keys (`grants.awardKey`) a
 *   caller has already put to the player, not to be asked again
 * @param {Record<string, string>} [options.answers] award key → the ref
 *   chosen for it, or `picks.ANSWERED`, for a caller (the class picker) that
 *   collected rung answers itself instead of through this function's dialog
 * @param {boolean} [options.unattended] an apply that opens no election
 *   prompt: where the class's damage bonus is elected and the character holds
 *   no election for it, the class applies without that bonus, nothing is
 *   recorded for it, and the election stays open to the sheet's Class tab
 *   (`electDamageBonus`); the abilities it grants are created as unattended
 *   too (`lib/constants.mjs`), so none opens a companion picker
 * @param {boolean} [options.announce] false posts no card of what was granted
 * @returns {Promise<{applied: boolean, update?: object, missing?: string[], grants?: object[]}>}
 */
async function applyClassNow(
  actor,
  classItem,
  {
    level,
    confirm = true,
    rebuildVitals = false,
    grantAwards = false,
    answered = [],
    answers = {},
    paths = null,
    election: electionAnswer = null,
    unattended = false,
    announce = true,
  } = {},
) {
  const ready = await readyToApply(actor, classItem, { election: electionAnswer, unattended });
  if (!ready.ok) return { applied: false };
  // The awards read below name and count by index row, and the dialog that lists them never redraws.
  if (grantAwards) await refsReady();
  // The bands a class borrows and the ladders a progression names are read off other classes' Items, which the library may have let go.
  await classDocuments();
  const { election, classKey } = ready;
  const targetLevel = level ?? Math.max(1, Number(actor.system?.details?.level) || 1);
  const { update, level: clamped, missing } = classUpdateData(actor, classItem, targetLevel, { election });

  // A 0th-level character stands at 0, which the class rows read as 1st.
  const heldLevel = Number(actor.system?.details?.level);
  const fromZero = heldLevel === 0;
  const previousLevel = Math.max(1, heldLevel || 1);

  // Experience follows a level that moves, whichever surface moves it, so the
  // two never disagree: the picker, chargen, a sheet import binding a printed
  // level. The wizard's climb already holds the threshold, and moves nothing.
  const xp = xpForLevel(classItem, clamped, previousLevel, actor.system?.details?.xp?.value);
  if (xp != null) update[XP_PATH] = xp;

  // Setting a level by hand leaves hit points describing a character no
  // longer held; the picker and chargen ask for a rebuild, since neither rolls
  // hit dice of its own. The level-up wizard never does — it has already
  // rolled the one die it means to add.
  let hpSteps = null;
  // The hit point record the rebuild replaces, closed on the maximum written;
  // null leaves the record as it stands.
  let hpRolls = null;
  const built = rebuildVitals ? await rebuildHitPoints(actor, classItem, clamped, fromZero ? { rule: "standard" } : {}) : null;
  if (rebuildVitals && !built) {
    // A class printing no hit dice has nothing to roll: the hit points stand.
    notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.apply.noHd`, { name: classItem.name }));
  }
  if (built) {
    hpSteps = built.steps;
    if (fromZero) {
      // Leaving 0th level keeps the higher of the new total and the old maximum
      // plus the imported carry (RR 16; JJ ch. 9), and wounds carried stay
      // carried. With no carry imported the old maximum alone is held. The old
      // maximum is the stored one: the prepared figure carries effects and
      // modifiers that must not be written back as the base.
      const oldMax = storedMaxHp(actor);
      const max = maximumAfter(built.max, oldMax, importedZeroLevelCarry());
      update["system.hp.max"] = max;
      update["system.hp.value"] = Math.min(max, (Number(actor.system?.hp?.value) || 0) + max - oldMax);
      hpRolls = closeHpRolls(built.steps, max, oldMax);
    } else {
      update["system.hp.max"] = built.max;
      // A rebuilt maximum with the old current value beside it reads as a
      // wound nobody took, so a fresh build arrives whole.
      update["system.hp.value"] = built.max;
      hpRolls = built.steps;
    }
  }

  // The stored ledger's dotted paths expanded into nested objects on write,
  // so lookups navigate with getProperty rather than key membership.
  const previous = actor.getFlag(MODULE_ID, FLAG_CLASSES)?.applied ?? null;
  const rows = [];
  for (const [path, next] of Object.entries(update)) {
    const now = currentAt(actor, path);
    if (now === next) continue;
    const prevVal = previous == null ? undefined : foundry.utils.getProperty(previous, path);
    const handEdited = prevVal !== undefined && prevVal !== now;
    rows.push({ path, from: now ?? "—", to: next, handEdited });
  }

  // Requirements gate: a demi-human class's minimums are checked, named, and
  // overridable — the Judge decides, the dialog informs.
  const scores = Object.fromEntries(Object.keys(ATTRIBUTES).map((key) => [key, Number(actor.system?.scores?.[key]?.value) || 0]));
  /** @type {Parameters<typeof unmetRequirements>[0]} */
  const wanted = classItem;
  await classesSets.experience.load();
  const unmet = unmetRequirements(wanted, scores, keyAttributeFloor());
  const unmetNote = unmet.length
    ? `<p class="notification warning">${game.i18n.format(`${LANG_PREFIX}.apply.unmet`, {
      parts: requirementsLine(unmet),
    })}</p>`
    : "";

  // What the class owes a character who HOLDS this level, not merely one who
  // just reached it: every rung of the award ladder at or below it. A fixed
  // award the character already carries is dropped, so the dialog offers only
  // what would actually land.
  // Rungs answered under another class do not carry: an award key is an index
  // and a level, so it would close the new class's rung at the same position.
  const heldFlag = actor.getFlag(MODULE_ID, FLAG_CLASSES);
  const sameClass = heldFlag?.key === (classItem.system.key || classItem.name.toLowerCase());
  const takenAlready = sameClass ? (heldFlag?.awardsTaken ?? []) : [];
  const owed = grantAwards
    ? awardsThrough(actor, classItem, clamped, takenAlready)
    : { fixed: [], choices: [] };
  // Adventuring is free with every class (RR Ch. 3 §III.4) and is matched by
  // the importer's stamp OR by name, so whether it is owed is asked of the
  // document rather than of a constant.
  const adventuring = grantAwards ? adventuringDoc() : null;
  const owedAdventuring = Boolean(adventuring) && !ownsRef(actor, refOf(adventuring));
  const repertoire = grantAwards ? await owedRepertoire(actor, classItem, clamped) : null;
  const owesAny = owed.fixed.length > 0 || owed.choices.length > 0 || owedAdventuring || Boolean(repertoire?.spells.length);

  /**
   * Every rung answer this call knows about, keyed by award key: what a caller
   *  brought with it, plus whatever the dialog below collects.
   */
  const given = { ...answers };
  /**
   * Path answers, keyed by group: what the character already chose (a template
   *  may have set it), overlaid by whatever the dialog collects. A caller may
   *  pass `paths` to answer without a dialog. Chargen passes none: it clears
   *  the stored answers first and the template sets the variant.
   */
  const pathPicks = { ...actorPaths(actor), ...paths };

  // A level whose numbers already agree can still owe abilities; re-applying
  // the same class at the same level is how a character collects them.
  if (!rows.length && !owesAny) {
    ui.notifications?.info(game.i18n.format(`${LANG_PREFIX}.apply.noChanges`, { name: actor.name }));
  } else if (confirm) {
    const edited = game.i18n.localize(`${LANG_PREFIX}.apply.handEdited`);
    const list = rows
      .map(
        (r) =>
          `<tr${r.handEdited ? ' class="acks-extras-classes-hand-edited"' : ""}><td><code>${r.path}</code>${
            r.handEdited ? ` <em>(${edited})</em>` : ""
          }</td><td>${r.from}</td><td>${r.to}</td></tr>`,
      )
      .join("");
    // The abilities half of the dialog: what will be handed over, and one
    // picker per choice the ladder leaves open. A choice is asked here because
    // the level-up wizard only ever offers the rung it is climbing — a pick
    // owed at 2nd is unreachable forever once a character stands at 5th.
    const grantedNames = [
      ...(owedAdventuring ? [adventuring.name] : []),
      ...owed.fixed.map((a) => refName(a.ref) ?? a.name ?? a.ref),
    ];
    // Every option this rung lists, the held ones marked rather than dropped —
    // a character bound at a level they have already played to answers most of
    // these rungs with a proficiency they are already carrying, and a list that
    // hides those leaves the rung answerable only by a pick to delete later.
    // The dialog never redraws, so the lists its options read are loaded first.
    const lists = owed.choices.length
      ? await choiceLists({ spells: owed.choices.some((a) => a.choice?.from === "spellList") })
      : null;
    const choiceBlocks = owed.choices
      .map((a, index) =>
        rungSelectHtml({
          name: `award-${index}`,
          label: rungLabel(a),
          atLevel: a.atLevel ?? 1,
          options: rungOptions(a.choice, classItem, actor, null, { lists }),
        }),
      )
      .join("");
    const awardsBlock = owesAny
      ? `<p><strong>${game.i18n.localize(`${LANG_PREFIX}.apply.awards`)}</strong></p>${
        grantedNames.length
          ? `<ul>${grantedNames.map((n) => `<li>${foundry.utils.escapeHTML(n)}</li>`).join("")}</ul>`
          : ""
      }${repertoire ? repertoireHtml(repertoire) : ""}${choiceBlocks}`
      : "";
    // A PATH IS ASKED, NOT ASSUMED. Every group the class states that has no
    // valid answer yet gets a select; a group the character already answered —
    // a template set it, or a previous apply did — arrives selected, so
    // re-applying never silently re-rolls somebody's region.
    const already = actorPaths(actor);
    const askGroups = pathGroups(classItem.system).filter((g) => g.options.length);
    const pathBlocks = askGroups
      .map(
        (g, index) =>
          `<div class="form-group"><label>${foundry.utils.escapeHTML(g.label)}</label>`
          + `<select name="path-${index}">${g.options
            .map(
              (o) =>
                `<option value="${foundry.utils.escapeHTML(o.key)}"${
                  String(already[g.key] ?? "") === o.key ? " selected" : ""
                }>${foundry.utils.escapeHTML(o.label)}</option>`,
            )
            .join("")}</select>${g.note ? `<p class="hint">${foundry.utils.escapeHTML(g.note)}</p>` : ""}</div>`,
      )
      .join("");
    const pathsBlock = askGroups.length
      ? `<p><strong>${game.i18n.localize(`${LANG_PREFIX}.paths.section`)}</strong></p>${pathBlocks}`
      : "";
    const content = `${unmetNote}<p>${game.i18n.format(`${LANG_PREFIX}.apply.prompt`, {
      actor: actor.name,
      class: classItem.name,
      level: clamped,
    })}</p>${
      rows.length
        ? `<p>${game.i18n.localize(`${LANG_PREFIX}.apply.fields`)}</p><table class="acks-table acks-table--compact acks-extras-classes-diff"><thead><tr><th></th><th>${game.i18n.localize(
          `${LANG_PREFIX}.apply.from`,
        )}</th><th>${game.i18n.localize(`${LANG_PREFIX}.apply.to`)}</th></tr></thead><tbody>${list}</tbody></table>`
        : ""
    }${
      // The dice are shown, not just their conclusion — a rebuilt total is a
      // handful of rolls the player did not watch happen.
      hpSteps?.length
        ? `<p class="hint">${game.i18n.localize(`${LANG_PREFIX}.apply.hpRolls`)} ${hpSteps
          .map((s) => `${s.level}: ${s.formula} → ${s.total}`)
          .join(", ")}</p>`
        : ""
    }${pathsBlock}${awardsBlock}`;
    // This body is the longest in the subsystem — a change row per field, the
    // level-by-level hit dice, the owed abilities and a picker per open choice
    // — so it carries the module's scroll contract (`acks-extras-scroll`,
    // styles/lib.css). Without it core's `.window-content { overflow: hidden }`
    // cuts the content off at the window edge, taking the Yes button with it.
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: game.i18n.localize(`${LANG_PREFIX}.apply.title`), resizable: true },
      content,
      modal: true,
      // The yes button submits, so its callback is where the pickers can still
      // be read; returning the picks rather than `true` carries them out of the
      // dialog without a second surface to collect them.
      yes: {
        // One entry per offered rung, EMPTY included — the position is what
        // says which rung an answer belongs to.
        callback: (_event, button) => ({
          awards: readRungs(button.form, "award-", owed.choices.length),
          paths: readRungs(button.form, "path-", askGroups.length),
        }),
      },
    });
    if (!ok) return { applied: false };
    // The callback returns one entry per offered rung, in order, so position is
    // what says which rung an answer belongs to — resolved to its key here and
    // never carried as a position again.
    const picks = Array.isArray(ok?.awards) ? ok.awards : Array.isArray(ok) ? ok : [];
    owed.choices.forEach((choice, index) => {
      if (picks[index] !== undefined) given[choice.key] = picks[index];
    });
    // The path answers ride the same positional contract as the award rungs.
    (Array.isArray(ok?.paths) ? ok.paths : []).forEach((value, index) => {
      const g = askGroups[index];
      if (g && value) pathPicks[g.key] = value;
    });
  }

  // A choice rung that was answered is remembered as answered, so re-applying
  // — the way a character collects what they were owed — adds what is missing
  // rather than asking every question a second time. "Already on the sheet"
  // closes a rung exactly as a pick does: the question has been answered, and
  // what closes it is not the same as what grants from it.
  const closed = [
    ...Object.entries(given)
      .filter(([, answer]) => closesRung(answer))
      .map(([key]) => key),
    ...answered,
  ];
  // Experience is not the class's: every award moves it, so a ledger entry
  // would mark it hand-edited on the next apply.
  perfMark(`${PACKAGE_MARK}class read`);
  const applied = {};
  for (const [path, value] of Object.entries(update)) if (path !== XP_PATH) applied[path] = value;
  await actor.update({
    ...update,
    [`flags.${MODULE_ID}.${FLAG_CLASSES}`]: {
      uuid: classItem.uuid,
      key: classItem.system.key || classItem.name.toLowerCase(),
      appliedLevel: clamped,
      applied,
      // Recorded against the class it was made for: the choice is permanent
      // for this character in this class, and re-applying must not re-ask it.
      ...(election ? { damageBonus: { class: classKey, applies: election } } : {}),
      ...(Object.keys(pathPicks).length ? { paths: pathPicks } : {}),
      ...(hpRolls ? { [HP_ROLLS_KEY]: hpRolls } : {}),
      ...(closed.length || grantAwards || !sameClass ? { awardsTaken: [...new Set([...takenAlready, ...closed])] } : {}),
    },
  });
  perfMark(`${PACKAGE_MARK}level written`);
  await syncClassTraining(actor, classItem, pathPicks);
  perfMark(`${PACKAGE_MARK}training written`);
  if (missing.length) {
    notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.apply.missing`, { parts: missing.join(", ") }));
  }

  // The abilities land AFTER the level does, so a granted ability reading the
  // character's level reads the one they now hold. Every grant dedupes by ref,
  // so nothing the character already carried is doubled.
  const grants = [];
  if (grantAwards) {
    await grantAdventuring(actor, grants, { unattended });
    const { before, after } = roundPicks(owed.fixed, Object.values(given));
    await grantFixed(actor, before, grants, { unattended });
    perfMark(`${PACKAGE_MARK}fixed awards written`);
    // "Already on the sheet" closes its rung without materializing anything,
    // and a ref the character already holds materializes nothing either —
    // `grantAbility` declines it — so a rung answered truthfully costs no item.
    // A pick is granted as the proficiency type of the list its rung draws from.
    const rungOf = new Map(awardsThrough(actor, classItem, clamped, [], comingWith(Object.values(given))).choices.map((c) => [c.key, c.choice]));
    for (const [key, ref] of Object.entries(given)) {
      if (grantsFrom(ref)) await grantAbility(actor, ref, grants, { proficiencyType: rungProficiencyType(rungOf.get(key)), again: rungOf.get(key)?.repeats === true, learned: learnedBy(classItem, rungOf.get(key)), unattended });
    }
    perfMark(`${PACKAGE_MARK}picks written`);
    await grantFixed(actor, after, grants, { unattended });
    await grantDependents(actor, classItem, clamped, grants, { unattended });
    perfMark(`${PACKAGE_MARK}later awards written`);
    // Tongues ride the same path: the class's list and the bound race's ADD,
    // Intellect buys the open slots, and re-applying refreshes the carriers
    // rather than making a second pair (a character whose Intellect rose owes
    // more slots; one who already filled some keeps every entry).
    await grantLanguages(actor, classItem, grants);
    perfMark(`${PACKAGE_MARK}languages written`);
    if (repertoire) await grantRepertoire(actor, repertoire, { unattended });
    perfMark(`${PACKAGE_MARK}repertoire written`);
    const repertoireLines = repertoire ? repertoireHtml(repertoire) : "";
    if (announce && (grants.length || repertoireLines)) {
      // What a character was handed is a record, not a toast — the same place
      // level-up and chargen put theirs. A ref the world cannot resolve is
      // named with a question mark rather than dropped in silence.
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }),
        content: noticeCard("gains", `<p>${game.i18n.format(`${LANG_PREFIX}.apply.grantedChat`, {
          name: actor.name,
          class: classItem.name,
          level: clamped,
        })}</p><p>${grants
          .map((g) => foundry.utils.escapeHTML(g.missing ? `${g.name} (?)` : String(g.name)))
          .join(", ")}</p>${repertoireLines}`),
      });
    }
  }
  return { applied: true, update, missing, grants };
}

/** `applyClassNow` behind the `hitPoints` set's load; unloaded, nothing is applied. */
export const applyClass = classesSets.hitPoints.command(applyClassNow, { refuse: refuseUnloaded({ applied: false }) });

/**
 * Make the damage-bonus election an unattended apply left open: record
 * `applies` against the class the character is bound to and write the side's
 * damage mod at the level held, in one update, with the same ledger entries
 * an apply keeps for the paths it writes. An election stands once given, so
 * nothing is written, and false is returned, where one is already held for
 * the class, where the character is not bound to the class, where the class's
 * damage bonus is not elected, or where `applies` is neither side.
 * @param {Actor} actor
 * @param {import("./registry.mjs").ClassItem|null|undefined} classItem the class item the character is bound to
 * @param {"melee"|"missile"} applies which attacks the bonus applies to
 * @returns {Promise<boolean>} true when the election was written
 */
export async function electDamageBonus(actor, classItem, applies) {
  if (!actor || classItem?.type !== `${MODULE_ID}.class`) return false;
  if (!DAMAGE_BONUS_OPTIONS.includes(applies)) return false;
  if (damageBonusLadder(classItem)?.scope !== null) return false;
  const classKey = classItem.system.key || classItem.name.toLowerCase();
  const held = actor.getFlag(MODULE_ID, FLAG_CLASSES);
  if (held?.key !== classKey) return false;
  if (held?.damageBonus?.class === classKey && held.damageBonus.applies) return false;
  await classDocuments();
  const level = Math.max(1, Number(actor.system?.details?.level) || 1);
  const { update } = classUpdateData(actor, classItem, level, { election: applies });
  const mods = Object.entries(update).filter(([path]) => path.startsWith("system.damage.mod."));
  const flag = `flags.${MODULE_ID}.${FLAG_CLASSES}`;
  await actor.update({
    ...Object.fromEntries(mods),
    [`${flag}.damageBonus`]: { class: classKey, applies },
    ...Object.fromEntries(mods.map(([path, value]) => [`${flag}.applied.${path}`, value])),
  });
  return true;
}

/**
 * Hand a character the fixed awards its class owes at `level`: Adventuring,
 * then every fixed rung from level 1 up to `level`, each ability up to the
 * copies its rungs owe. Choice rungs stay open, nothing is written to the
 * actor but the granted items and the rungs that add a rank, and no dialog or chat card is made. A ref the
 * ability is already held under (`heldCount`, picks included) grants nothing,
 * so running it again, or after a stat line's own grants, doubles nothing.
 * @param {Actor} actor
 * @param {Item} cls the class item
 * @param {number} level the level the character holds
 * @param {Array<{ref: string, name: string, missing?: boolean}>} [grants] filled with each grant, a ref the world lacks marked `missing`
 * @param {{unattended?: boolean}} [options] `unattended` marks every create as made with no seat watching, so no create hook opens a dialog
 * @returns {Promise<Array<{ref: string, name: string, missing?: boolean}>>} `grants`
 */
export async function grantFixedAwards(actor, cls, level, grants = [], { unattended = false } = {}) {
  await grantAdventuring(actor, grants, { unattended });
  const { fixed } = awardsThrough(actor, cls, level, rungsTaken(actor));
  await grantFixed(actor, fixed.filter((a) => (a.atLevel ?? 1) >= 1), grants, { unattended });
  await grantDependents(actor, cls, level, grants, { unattended });
  return grants;
}
