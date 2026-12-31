/* global game, foundry, ChatMessage */
/**
 * The 0th-level gate (RR ch. 6, 0th Level Characters and Experience from
 * Adventuring; JJ ch. 9, Advancement to 1st Level): the threshold a
 * 0th-level character's experience is held against, and what advancing does
 * to the proficiencies they already held.
 *
 * The advance itself is the class picker binding a class at 1st, opened by
 * whoever owns the character: `applyClass` keeps the hit points such a character
 * already had, grants Adventuring and the class's 1st-level awards, and leaves
 * the experience where it stands. `settleAdvance` runs once that bind lands.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { EXPERIENCE_DOC } from "./xp-bonus.mjs";
import { abilityBucket } from "./sheet-tabs.mjs";
import { refName, refsReady } from "./registry.mjs";
import { ADVENTURING_REF, ownsRef } from "./grants.mjs";
import { PROFICIENCY_BUCKETS, SETTLE, foldName, generalLimit, settleProficiencies, zeroLevelThreshold } from "./zero-level-logic.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { getDoc, hasDoc, inHand, peeking } from "../lib/tables.mjs";
import { cookbookId } from "../lib/library.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { storedSystem } from "../lib/stored-system.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { classesSets, refuseFalse } from "./rules.mjs";

/** The item flag a proficiency marked to erode carries: `{since}`, the world time it was marked. */
export const FLAG_ERODES = "erodes";
const ZERO_PREFIX = `${LANG_PREFIX}.zero`;

/**
 * Is this a character standing at 0th level? Only a level written as 0
 * counts: core starts every character at 1st, so an unset level is not 0th.
 */
export function isZeroLevel(actor) {
  const level = actor?.system?.details?.level;
  return actor?.type === ACTOR_TYPE.character && level !== null && level !== "" && Number(level) === 0;
}

/** The table the threshold is read from. */
const ZERO_TABLE = "zeroLevelXp";

/**
 * Whether the threshold can be computed from now (the writer rule, `tables.mjs`
 * `inHand`): the table is decoded, or the compendium holds none and the read
 * answers as the blank it is. A table the compendium holds and the registry has
 * not loaded, a failed load included, is not in hand.
 */
export const zeroLevelInHand = () => inHand(EXPERIENCE_DOC, [ZERO_TABLE]);

/** The imported tables of the experience document, empty where no book has been read; read where the document is in hand. */
const experienceTables = () => (hasDoc(EXPERIENCE_DOC) ? (getDoc(EXPERIENCE_DOC)?.tables ?? {}) : {});

/** The ref an owned ability answers to: where it was granted from, else the importer's stamp. */
const heldRef = (item) => item.flags?.[MODULE_ID]?.grantedFrom ?? cookbookId(item) ?? "";

/** The proficiencies an actor holds, as plain rows `{id, name, ref, bucket}`. */
export function heldProficiencies(actor) {
  const none = new Set();
  return (actor?.items ?? [])
    .filter((item) => item.type === ITEM_TYPE.ability)
    .map((item) => ({ id: item.id, name: item.name, ref: heldRef(item), bucket: abilityBucket(item, none) }))
    .filter((p) => PROFICIENCY_BUCKETS.includes(p.bucket));
}

/**
 * The experience a 0th-level character needs for 1st level, computed from the
 * table: null where nothing was imported or the table is not in hand. The read
 * is scoped to this one table, which is decoded by then, so a document whose
 * other tables are still to load does not refuse it. A reader at rest reads
 * `storedZeroThreshold` and never this.
 */
export const zeroLevelXp = (actor) =>
  zeroLevelInHand() ? zeroLevelThreshold(peeking(() => experienceTables().zeroLevelXp ?? null), heldProficiencies(actor).length) : null;

/** The actor flag that marks a stored threshold: the figure written beside `xp.next`, absent until written. */
export const FLAG_ZERO_XP = "zeroLevelXp";
const NEXT_PATH = "system.details.xp.next";
const MARK_PATH = `flags.${MODULE_ID}.${FLAG_ZERO_XP}`;

/** The mark beside the threshold this module stored, or undefined where it stored none. */
const markOf = (actor) => actor?.flags?.[MODULE_ID]?.[FLAG_ZERO_XP];

/** The next experience the character stores, before any effect. */
const nextOf = (actor) => storedSystem(actor).details?.xp?.next;

/**
 * Whether a next experience is a person's own, which is never written over: not
 * blank, not the threshold stored here, not a class row's (the applied ledger),
 * and not the field's default, which only a threshold stored before tells from a
 * typed one. A document that states no default cannot tell, and is left alone.
 * `next` is the figure a write in progress leaves, else the stored one.
 */
export function ownNext(actor, next = nextOf(actor)) {
  if (next === null || next === undefined || next === "") return false;
  const figure = Number(next);
  const mark = markOf(actor);
  if (figure === mark || figure === actor.getFlag(MODULE_ID, FLAG_CLASSES)?.applied?.system?.details?.xp?.next) return false;
  return Number.isFinite(mark) || figure !== actor.system?.schema?.getField?.("details.xp.next")?.initial;
}

/**
 * The threshold a 0th-level character stores, or null where it stores none: the
 * one written with its mark (`flags["acks-extras"].zeroLevelXp`), or a person's
 * own above 0 (`ownNext`). Core's default for the field reads as none.
 */
export function storedZeroThreshold(actor) {
  const next = Number(nextOf(actor));
  return next === markOf(actor) || (next > 0 && ownNext(actor)) ? next : null;
}

/** Raised where the code stores the figure on more characters than it did, so an updated world's first `ready` stores it on those it holds. */
const THRESHOLD_VERSION = 3;

/**
 * A 0th-level character's threshold, stored as its next experience
 * (`system.details.xp.next`, core's own field for it) with the mark
 * `storedZeroThreshold` reads beside it. A write of the `zeroLevelXp` table
 * recomputes it on every 0th-level character, tracked or not (the figure
 * keeper), but for one whose next experience is a person's own; with the table
 * gone the stored figures stand.
 */
class ZeroThresholdFigure extends StoredFigure {
  id = "zeroLevelThreshold";

  version = THRESHOLD_VERSION;

  tables = { [EXPERIENCE_DOC]: [ZERO_TABLE] };

  absent = ABSENT.KEEP;

  /** The `experience` set: the document `compute` reads. */
  get set() {
    return classesSets.experience;
  }

  targets() {
    return game.actors ?? [];
  }

  /** The threshold, or undefined where the character is not a 0th-level one, has a figure of its own or nothing was imported. */
  compute(actor) {
    return isZeroLevel(actor) && !ownNext(actor) ? (zeroLevelXp(actor) ?? undefined) : undefined;
  }

  read(actor) {
    return storedZeroThreshold(actor) ?? undefined;
  }

  update(actor, value) {
    return value === undefined || this.read(actor) === value ? null : { [NEXT_PATH]: value, [MARK_PATH]: value };
  }
}

/** The 0th-level threshold's figure, registered with the keeper. */
const thresholdFigure = figureKeeper.register(new ZeroThresholdFigure());

/**
 * Store a 0th-level character's threshold as its next experience where the
 * stored figure differs; resolves to whether it wrote. An entry of the
 * `experience` set, which is the writer rule: the table loads first, and where
 * it did not nothing is written and nothing is said. The figure is as old as
 * the last write of the character's experience or of the table.
 */
export const settleZeroThreshold = classesSets.experience.command(async (actor) => {
  const data = thresholdFigure.update(actor, thresholdFigure.compute(actor));
  if (!data) return false;
  await actor.update(data);
  return true;
}, { refuse: refuseFalse });

/** Does a 0th-level character hold 1st level's stored threshold? */
export function holdsFirst(actor) {
  const need = storedZeroThreshold(actor);
  return need != null && (Number(actor.system?.details?.xp?.value) || 0) >= need;
}

/** A ref with the name of the document it resolves to. */
const named = (ref) => ({ ref, name: refName(ref) ?? "" });

/**
 * Settle the proficiencies a character held at 0th level, once the class
 * picker has bound their class at 1st (RR ch. 6; JJ ch. 9). Each one the
 * character held is answered in a dialog, first answers from
 * `settleProficiencies`: kept; replaced by a class power, and deleted unless
 * the held one is that power; lost; or marked to erode, which the Judge
 * resolves a month at a time. The general limit and how far past it the
 * character stands head the dialog. Nothing is written if it is dismissed.
 * Nothing loads where the character held none; otherwise the dialog is an
 * entry of the `experience` set, and where the set did not load the bind stands
 * with one guidance line and no dialog.
 * @param {Actor} actor
 * @param {import("./registry.mjs").ClassItem} classItem the class just bound
 * @param {Array<{id: string, name: string, ref: string, bucket: string}>} before
 *   `heldProficiencies(actor)` read before the bind
 */
export async function settleAdvance(actor, classItem, before) {
  const ids = new Set(actor.items.map((i) => i.id));
  const held = before.filter((p) => ids.has(p.id));
  if (!held.length) return;
  await settleHeld(actor, classItem, held);
}

/** The dialog and its writes for the proficiencies still held: an entry of the `experience` set. */
const settleHeld = classesSets.experience.command(async (actor, classItem, held) => {
  // The names the settle matches on and the dialog shows come off the whole index.
  await refsReady();
  const sys = classItem.system;
  /** @type {import("./grants.mjs").AwardRow[]} */
  const awards = (sys.awards ?? []).filter((/** @type {import("./grants.mjs").AwardRow} */ a) => (a.atLevel ?? 1) === 1 && (!a.needs || ownsRef(actor, a.needs)));
  const powers = [ADVENTURING_REF, ...awards.filter((a) => a.kind === "fixed").map((a) => a.ref)].filter(Boolean).map(named);
  const classList = (sys.inventory?.classProfs ?? []).filter(Boolean).map(named);
  const levelPicks = awards
    .filter((a) => a.kind === "choice" && a.choice?.from === "generalList")
    .reduce((n, a) => n + (Number(a.choice?.count) || 1), 0);
  const intBonus = Number(actor.system?.scores?.int?.mod) || 0;
  const implicitSlots = experienceTables().implicitSlots ?? null;
  const limit = generalLimit({ levelPicks, intBonus, implicitSlots });
  const { rows, general, over } = settleProficiencies({ held, powers, classList, limit });

  const loc = makeLoc(ZERO_PREFIX);
  const bucketLabel = (bucket) => game.i18n.localize(`${LANG_PREFIX}.cattabs.${bucket}`);
  const options = (answer) =>
    Object.values(SETTLE)
      .map((s) => `<option value="${s}"${s === answer ? " selected" : ""}>${esc(loc(`answer.${s}`))}</option>`)
      .join("");
  const count
    = limit == null
      ? loc("held", { general })
      : loc("limit", { general, limit, levelPicks, intBonus: Math.max(0, intBonus), implicitSlots, over });
  const content = `
    <div class="acks-extras-classes-levelup-body">
    <p>${esc(loc("prompt", { name: actor.name, class: classItem.name }))}</p>
    <p class="hint">${esc(count)}</p>
    ${rows
      .map(
        (r, index) => `<div class="form-group">
        <label>${esc(r.name)} <span class="acks-extras-classes-refname">${esc(bucketLabel(r.bucket))}</span></label>
        <select name="settle-${index}" aria-label="${esc(r.name)}">${options(r.answer)}</select>
      </div>`,
      )
      .join("")}
    </div>`;
  // One row per proficiency held, so the body grows with the character; the
  // scroll contract keeps the footer reachable (styles/lib.css).
  const answers = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("title"), resizable: true },
    content,
    ok: {
      label: loc("apply"),
      callback: (_event, button) => rows.map((_, index) => button.form.elements[`settle-${index}`]?.value ?? SETTLE.keep),
    },
  });
  if (!Array.isArray(answers)) return;

  const settled = rows.map((r, index) => ({ ...r, first: r.answer, answer: answers[index] }));
  // A replaced proficiency that is itself the power stays; every other replaced
  // one goes.
  const doomed = settled.filter(
    (r) => r.answer === SETTLE.lost || (r.answer === SETTLE.replaced && (r.first !== SETTLE.replaced || standsBeside(actor, r, held))),
  );
  const eroding = settled.filter((r) => r.answer === SETTLE.erodes);
  if (doomed.length) await actor.deleteEmbeddedDocuments("Item", doomed.map((r) => r.id));
  if (eroding.length) {
    const since = game.time?.worldTime ?? 0;
    await actor.updateEmbeddedDocuments(
      "Item",
      eroding.map((r) => ({ _id: r.id, [`flags.${MODULE_ID}.${FLAG_ERODES}`]: { since } })),
    );
  }

  const list = (rs) => rs.map((r) => esc(r.name)).join(", ");
  const lines = [
    [loc("chat.replaced"), settled.filter((r) => r.answer === SETTLE.replaced)],
    [loc("chat.lost"), settled.filter((r) => r.answer === SETTLE.lost)],
    [loc("chat.erodes"), eroding],
  ].filter(([, rs]) => rs.length);
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: noticeCard("zero", `<p>${esc(loc("chat.title", { name: actor.name, class: classItem.name }))}</p>${lines
      .map(([label, rs]) => `<p><strong>${esc(label)}:</strong> ${list(rs)}</p>`)
      .join("")}`),
  });
});

/** Does an item other than this held one, and not one held before the bind, answer to its name or ref? */
function standsBeside(actor, row, held) {
  const before = new Set(held.map((p) => p.id));
  const name = foldName(row.name);
  const ref = held.find((p) => p.id === row.id)?.ref;
  return actor.items.some(
    (i) => i.id !== row.id && !before.has(i.id) && i.type === ITEM_TYPE.ability && (foldName(i.name) === name || (Boolean(ref) && heldRef(i) === ref)),
  );
}
