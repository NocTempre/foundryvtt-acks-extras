/* global game */
import { makeLoc } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { askThrows, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { defaultKeyOf, evaluateThrow, keyOf, labelOf, measures, rollsOf, throwOutcome, warmBorrowedClasses } from "../abilities/ability-rolls.mjs";
import { abilityKey } from "./ability-bridge.mjs";
import { isDown } from "./formation-model.mjs";
import { bodiesOf } from "./party-record.mjs";
import { autoCardRow, boundChecks, checkThrowRow, rollCheckFor } from "./party-rolls.mjs";

/**
 * The skill audit's whole-party roll: one ability, every member who holds it,
 * one card.
 *
 * An ability a party check takes (`boundChecks`) rolls that check's resolved
 * throw for each holder, through `rollCheckFor`; any other ability rolls the
 * default throw of the holder's own copy through `evaluateThrow`. Neither
 * posts: the results land on one grouped card (`renderRollCard`) whispered to
 * the Judges. A member who is not rolling is named in the footnote with the
 * reason; an automatic or not-yet-open rung is a row of its own. A party in
 * which nobody rolls still posts. Nothing is advanced: an audit roll is not a
 * turn spent.
 */

const loc = makeLoc("ACKS-FORMATION");

/** The id a saved change to an ability's own throw is kept under on the ability. */
export const OWN_THROW = "throw";

/** What follows a target on a throw of each kind. */
const SUFFIX = Object.freeze({ above: "+", below: "-", result: "" });

/** @typedef {{type: string, target: number|null, figured?: number|null, base: number|null, modifiers: {kind: string, label: string, value: number}[]}} ThrowFigures */

/**
 * Where a rolled target came from: the throw it is the ability's, the base the
 * member's own figures give it, and each standing bonus by name.
 * @param {ThrowFigures} ev
 * @param {string} label
 */
function targetTip(ev, label) {
  const suffix = SUFFIX[ev.type] ?? "+";
  const parts = ev.modifiers
    .map((part) => `${part.kind === "score" ? part.label : loc(`audit.part.${part.kind}`)} ${signed(part.value)}`)
    .join(", ");
  const data = { target: `${ev.figured ?? ev.target}${suffix}`, base: `${ev.base}${suffix}`, throw: label, parts };
  return loc(parts ? "audit.targetTip" : "audit.targetTipBare", data);
}

/**
 * One member's row for a party check's throw: the row the party card prints
 * (`rollCheckFor`), with the target's tooltip naming its source and each part
 * the member's own figures give it.
 * @param {{row: import("./party-rolls.mjs").CheckRow}} rolled
 */
function checkRowFor({ row }) {
  if (row.auto) return autoCardRow(row);
  return {
    name: row.name,
    detail: row.source,
    total: row.total,
    trace: row.trace,
    target: row.target,
    targetTooltip: loc("audit.checkTip", { target: `${row.figured}+`, source: row.sourceTip }),
    decided: row.decided,
    changed: row.changed,
    outcome: game.i18n.localize(`ACKS-FORMATION.rolls.${row.success ? "success" : "failure"}`),
    emphasis: row.success ? "success" : "failure",
  };
}

/**
 * One member's row on the card, for an ability's own throw as `evaluateThrow`
 * answers it; the turn plan's ability throws print the same row.
 */
export function rowFor(actor, item, ev) {
  const label = [item.name, ev.roll.label].filter(Boolean).join(" — ");
  const row = { name: actor.name };

  if (ev.outcome === "auto") {
    return {
      ...row,
      detail: game.i18n.format("ACKS-ABILITIES.roll.autoDetail", { cell: ev.verdict.text || "—" }),
      total: "—",
      outcome: game.i18n.localize("ACKS-FORMATION.rolls.success"),
      emphasis: "success",
    };
  }
  if (ev.outcome === "none") {
    return {
      ...row,
      detail: game.i18n.format("ACKS-ABILITIES.roll.noneDetail", { cell: ev.verdict.text || "—" }),
      total: "—",
    };
  }

  const out = {
    ...row,
    detail: label || labelOf(ev.roll),
    total: ev.total,
    trace: traceLine(ev.evaluated),
    changed: ev.changed,
  };
  if (ev.target == null) {
    // Said on the row, in place of a number: a target that did not resolve is not a failure.
    if (!measures(ev.roll)) {
      out.detail = `${out.detail} — ${game.i18n.localize(ev.actor ? "ACKS-ABILITIES.roll.noRung" : "ACKS-ABILITIES.roll.noTarget")}`;
    }
    return out;
  }
  return {
    ...out,
    target: ev.target,
    targetSuffix: SUFFIX[ev.type] ?? "+",
    targetTooltip: targetTip(ev, label),
    outcome: game.i18n.localize(`ACKS-FORMATION.rolls.${ev.success ? "success" : "failure"}`),
    emphasis: ev.success ? "success" : "failure",
  };
}

/**
 * A member's own copy of an ability by its identity.
 * @param {import("./party-record.mjs").MemberActor} actor
 * @param {string} key
 */
export const copyOf = (actor, key) => actor.items.find((i) => i.type === ITEM_TYPE.ability && abilityKey(i) === key);

/**
 * What `evaluateThrow` would roll an ability's default throw against, and its
 * label, for the override board; null where nothing is rolled.
 * @param {unknown} item
 * @param {unknown} actor its holder
 * @returns {Promise<{label: string, target: number|null, suffix: string, roll: object}|null>}
 */
export async function throwFiguresOf(item, actor) {
  await warmBorrowedClasses(item);
  const rolls = rollsOf(item);
  const wanted = defaultKeyOf(item);
  const roll = rolls.find((r, i) => keyOf(r, i) === wanted) ?? rolls[0];
  if (!roll) return null;
  /** @type {{outcome: string, target: number|null}} */
  const verdict = throwOutcome(roll, actor, item);
  return verdict.outcome === "throw" ? { label: labelOf(roll), target: measures(roll) ? null : verdict.target, suffix: SUFFIX[String(roll.rollType)] ?? "+", roll } : null;
}

/**
 * The override board of `rollAbilityForParty`, a row for each holder. A check's
 * change is kept on the member, any other throw's on the ability itself.
 * @param {unknown} formation
 * @param {{key: string, name: string}} ability
 * @param {unknown} [event]
 * @param {string[]|null} [only] the members it is made for; null for every holder
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdits|null>} the edits by member; null when the board was closed or saved
 */
export async function askAbilityForParty(formation, { key, name }, event = null, only = null) {
  /** @type {(import("../lib/throw-dialog.mjs").ThrowRow|null)[]} */
  const rows = [];
  for (const { member, actor } of bodiesOf(formation)) {
    const item = isDown(actor, member) ? null : copyOf(actor, key);
    if (!item || (only && !only.includes(member.actorId))) continue;
    const bound = boundChecks(item)[0];
    if (bound) {
      rows.push(checkThrowRow(member.actorId, actor, bound.cfg));
      continue;
    }
    const figures = await throwFiguresOf(item, actor);
    if (figures) rows.push({ key: member.actorId, name: actor.name, source: figures.label, modifier: 0, target: figures.target, holder: item, id: OWN_THROW });
  }
  return askThrows({ title: name, rows: rows.filter((row) => row !== null), event });
}

/**
 * An ability's own throw with its saved change and a hand's change to it: `changed` the card's line, `figured` the target before the change.
 * @param {unknown} item
 * @param {unknown} actor its holder
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} edit
 */
export async function editedAbility(item, actor, edit) {
  const saved = savedChange(item, OWN_THROW);
  if (!edit && !saved) return evaluateThrow(item);
  const target = (await throwFiguresOf(item, actor))?.target ?? null;
  const { by, target: against, changed } = editedThrow({ target }, edit, saved);
  const ev = await evaluateThrow(item, undefined, { bonus: by, against: against === target ? null : against });
  return ev && { ...ev, figured: target, changed };
}

/**
 * Roll an ability for every member of the party who holds it, and whisper one
 * grouped card to the Judges.
 *
 * @param {unknown} formation the party
 * @param {object} ability
 * @param {string} ability.key   the ability's identity (`abilityKey`): every member's copy answers to it
 * @param {string} ability.name  the name the card is titled with
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits} [ability.edits] the figures changed before the roll, by member (`askAbilityForParty`)
 * @returns {Promise<{rolled: number, lacking: string[], noThrow: string[], cannot: string[], unthrown: string[], down: string[], failed: string[]}>}
 *   how many members rolled, and the names of those who did not, by reason
 */
export async function rollAbilityForParty(formation, { key, name, edits = {} }) {
  const rows = [];
  const dice = [];
  const skipped = { lacking: [], noThrow: [], cannot: [], unthrown: [], down: [], failed: [] };
  const checks = new Set();

  for (const { member, actor } of bodiesOf(formation)) {
    const item = copyOf(actor, key);
    const edit = edits[member.actorId] ?? null;
    if (!item) {
      skipped.lacking.push(actor.name);
      continue;
    }
    if (isDown(actor, member)) {
      skipped.down.push(actor.name);
      continue;
    }
    try {
      // An ability a party check takes rolls that check's resolved throw, the
      // one the Resolution table shows for this member; any other rolls its own.
      const bound = boundChecks(item)[0];
      if (bound) {
        const rolled = await rollCheckFor(actor, bound.cfg, { edit });
        if (!rolled) {
          skipped.cannot.push(actor.name);
          continue;
        }
        // A figure the check needs is not imported: the member is no one who cannot attempt it.
        if (rolled.missing) {
          skipped.unthrown.push(actor.name);
          continue;
        }
        checks.add(game.i18n.localize(bound.cfg.label));
        if (rolled.roll) dice.push(rolled.roll);
        rows.push(checkRowFor(rolled));
        continue;
      }
      const ev = await editedAbility(item, actor, edit);
      if (!ev) {
        skipped.noThrow.push(actor.name);
        continue;
      }
      if (ev.evaluated) dice.push(ev.evaluated);
      rows.push(rowFor(actor, item, ev));
    } catch (error) {
      console.error("acks-extras | a skill audit roll could not be made", error);
      skipped.failed.push(actor.name);
    }
  }

  const footnote = Object.entries({
    lacking: "audit.rollLacking",
    noThrow: "audit.rollNoThrow",
    cannot: "audit.rollCannot",
    unthrown: "rolls.notThrown",
    down: "audit.rollDown",
    failed: "audit.rollFailed",
  })
    .filter(([reason]) => skipped[reason].length)
    .map(([reason, langKey]) => loc(langKey, { names: skipped[reason].join(", ") }))
    .join(" ");

  const html = renderRollCard({
    title: name,
    subtitle: formation.name,
    note: [loc("audit.rollNote"), checks.size ? loc("audit.rollVia", { checks: [...checks].join(", ") }) : ""].filter(Boolean).join(" "),
    sections: [{ rows }],
    footnote: footnote || undefined,
    empty: loc("audit.rollNobody", { name }),
  });
  await postToJudges({ content: html, rolls: dice, speaker: { alias: formation.name } });
  return { rolled: rows.length, ...skipped };
}
