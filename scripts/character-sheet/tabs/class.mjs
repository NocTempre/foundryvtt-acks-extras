/* global game, foundry */
/**
 * The Class tab's data: the class document with its level and title, the
 * XP pair, and — while the XP bar is full — what the next level brings,
 * previewed from the same `classUpdateData` the level-up writes with, so the
 * preview and the write cannot disagree. Nothing here writes; the Level up
 * button opens the wizard, or for a 0th-level character the class picker.
 * The level-up band shows only for a character whose experience is tracked.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { makeLoc, toNum as num } from "../../lib/util.mjs";
import { sourcePageOf } from "../../lib/source-stamp.mjs";
import { classForActor, classIsApplied, refName } from "../../classes/registry.mjs";
import { classUpdateData, damageBonusLadder } from "../../classes/apply.mjs";
import { atLevelCap, levelCap } from "../../classes/level-cap.mjs";
import { awardsAt } from "../../classes/grants.mjs";
import { pathGroups, chosenOption, actorPaths, groupLabel } from "../../classes/paths.mjs";
import { FLAG_CLASSES } from "../../classes/constants.mjs";
import { xpBar, storedSystem } from "../view-model.mjs";
import { xpBonusFor } from "../../classes/xp-bonus.mjs";
import { isZeroLevel, readyForFirst, storedZeroThreshold } from "../../classes/zero-level.mjs";
import { levelUpReady } from "../../classes/levelup.mjs";
import { earnsExperience, raceOfCharacter } from "../../lib/actor-read.mjs";
import { raceLookOf } from "../../lib/looks.mjs";
import { raceForClass } from "../../classes/builder.mjs";
import { raceLabel } from "../age-form.mjs";
import { playerOf, ledgerOf } from "../../classes/legacy.mjs";
import { legacyTotals } from "../../classes/legacy-logic.mjs";

const loc = makeLoc(LANG);

/** A readable label for a path the class row writes, or null to skip it. */
function fieldLabel(key) {
  const m = /^system\.saves\.([a-z]+)\.value$/.exec(key);
  if (m) return game.i18n.localize(`ACKS.saves.${m[1]}.long`);
  const s = /^system\.spells\.(\d+)\.max$/.exec(key);
  if (s) return loc("class.spellsAt", { n: s[1] });
  const labels = {
    "system.attack.throw": game.i18n.localize("ACKS.ABShort"),
    "system.hp.hd": game.i18n.localize("ACKS.HitDice"),
    "system.fight.cleaves": game.i18n.localize("ACKS.Cleaves"),
    "system.details.title": game.i18n.localize("ACKS.details.title"),
    "system.details.xp.next": game.i18n.localize("ACKS.details.experience.next"),
    "system.damage.mod.melee": loc("class.meleeDamage"),
    "system.damage.mod.missile": loc("class.missileDamage"),
  };
  return labels[key] ?? null;
}

/** What the class row for `level` would change, against the sheet as it is. */
function previewRow(actor, classItem, level) {
  let update = {};
  try {
    ({ update } = classUpdateData(actor, classItem, level));
  } catch {
    update = {};
  }
  const deltas = [];
  for (const [key, to] of Object.entries(update ?? {})) {
    const label = fieldLabel(key);
    if (!label) continue;
    const from = foundry.utils.getProperty(actor, key);
    if (String(from ?? "") === String(to ?? "")) continue;
    deltas.push({ label, from: from ?? "—", to });
  }
  return deltas;
}

/**
 * The experience adjustment as the XP label's note: "+5% · CON" read from the
 * key attribute, "+5% · Adjustments" stored on the sheet, or null when the class
 * names key attributes and no table has been read (the Key Attribute table,
 * RR ch. 1), so the label carries no note.
 */
function bonusNote(actor) {
  const b = xpBonusFor(actor);
  if (b.source) {
    const from = b.source === "tweaks" ? loc("class.xpBonusTweaks") : b.attrLabel;
    return { text: `${b.bonus > 0 ? "+" : ""}${b.bonus}% · ${from}`, hint: loc(b.source === "tweaks" ? "class.xpBonusTweaksHint" : "class.xpBonusHint") };
  }
  return null;
}

/** The character's player's reserve fund in XP, or null where there is no player or nothing recorded. */
function legacyFund(actor) {
  const user = playerOf(actor);
  if (!user) return null;
  const { fund, funerals } = legacyTotals(ledgerOf(user));
  return fund || funerals ? fund + funerals : null;
}

/**
 * The damage-bonus election row, or null where the bound class's bonus is not
 * elected. `held` is true once the character holds an election for this class
 * (it stands once given); `cite` is the class's own citation, or null.
 */
function damageBonusRow(actor, classItem) {
  if (damageBonusLadder(classItem)?.scope !== null) return null;
  const key = classItem.system?.key || String(classItem.name ?? "").toLowerCase();
  const record = actor.getFlag(MODULE_ID, FLAG_CLASSES);
  if (record?.key !== key) return null;
  const held = record.damageBonus?.class === key ? record.damageBonus.applies ?? null : null;
  return {
    held: Boolean(held),
    cite: sourcePageOf(classItem) || null,
    options: ["melee", "missile"].map((k) => ({ key: k, on: held === k })),
  };
}

/**
 * The badge of a character's race with its name, or null for one of no known race.
 * @param {Actor} actor
 * @returns {{look: string, icon: string, name: string} | null}
 */
function raceBadge(actor) {
  const key = raceOfCharacter(actor);
  if (!key) return null;
  const race = raceForClass({ system: { race: key } });
  const look = raceLookOf(/** @type {{key?: string, look?: string} | undefined} */ (race?.system) ?? { key });
  return look && { ...look, name: race?.name ?? raceLabel(key) };
}

/** Build the tab's data. */
export function buildClassTab(actor) {
  const sys = actor.system ?? {};
  // The inputs render `stored`; the level the tab reasons about is `sys`'s.
  const stored = storedSystem(actor);
  const owned = Boolean(actor.isOwner);
  const storedName = String(stored.details?.class ?? "");
  const classItem = classForActor(actor);
  // A 0th-level character's threshold is the gate's, as stored on the character.
  const zero = isZeroLevel(actor);
  const level = zero ? 0 : Math.max(1, num(sys.details?.level, 1));
  const threshold = zero ? storedZeroThreshold(actor) : classItem ? classItem.system.nextXp?.(level) : null;
  const xp = xpBar({ value: sys.details?.xp?.value, next: threshold ?? sys.details?.xp?.next });
  // Only a player character's or a henchman's experience is tracked.
  const tracked = earnsExperience(actor);
  const out = {
    // Bound means applied: a class found only by the typed name has had no training written.
    bound: classIsApplied(actor, classItem),
    // The name the character carries (`system.details.class`) is what the head and the Class field show; the bound class's own name rides in `boundName`.
    // A bound character whose name was cleared reads under the class's own.
    className: storedName || (classItem?.name ?? ""),
    classField: storedName,
    boundName: classItem && classIsApplied(actor, classItem) ? classItem.name : "",
    raceLook: raceBadge(actor),
    img: classItem?.img ?? null,
    uuid: classItem?.uuid ?? null,
    level,
    levelField: num(stored.details?.level, 1),
    title: String(sys.details?.title ?? ""),
    maxLevel: levelCap(classItem?.system),
    xp: { ...xp, bonus: bonusNote(actor), share: num(sys.details?.xp?.share, 100), valueField: num(stored.details?.xp?.value), nextField: num(stored.details?.xp?.next) },
    full: tracked && (zero ? readyForFirst(actor) : xp.full && Boolean(classItem)),
    untracked: owned && !tracked && xp.full && Boolean(classItem),
    canLevelUp: levelUpReady(actor),
    zero,
    atCap: Boolean(classItem) && atLevelCap(classItem.system, level),
    nextLevel: level + 1,
    preview: null,
    paths: [],
    damageBonus: null,
    editable: owned,
    isNew: Boolean(sys.isNew),
    unmade: owned && !storedName && !classItem,
    reserveFund: legacyFund(actor),
  };
  if (classItem) {
    const taken = actor.getFlag(MODULE_ID, FLAG_CLASSES)?.awardsTaken ?? [];
    let fixed = [];
    let choices = [];
    try {
      ({ fixed, choices } = awardsAt(actor, classItem, level + 1, taken));
    } catch {
      fixed = [];
      choices = [];
    }
    out.preview = {
      deltas: out.atCap ? [] : previewRow(actor, classItem, level + 1),
      granted: fixed.map((a) => refName(a.ref, actor) ?? a.name ?? a.ref),
      choices: choices.map((a) => a.choice?.label || a.name || loc("class.aChoice")),
    };
    out.damageBonus = damageBonusRow(actor, classItem);
    const selections = actorPaths(actor);
    out.paths = pathGroups(classItem.system).filter((g) => g.options.length).map((g) => {
      const chosen = chosenOption(classItem.system, g.key, selections[g.key]);
      return { key: g.key, label: groupLabel(g), chosen: chosen?.label ?? chosen?.name ?? null, options: g.options.map((o) => ({ key: o.key, label: o.label ?? o.name ?? o.key, on: chosen?.key === o.key })) };
    });
  }
  return out;
}
