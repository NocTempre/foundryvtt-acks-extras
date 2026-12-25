/* global game */
/**
 * Paths: a class's groups of mutually exclusive options ("exactly one of
 * these"), any of which can change what the character is trained to fight with.
 * See docs/classes/DECISIONS.md, "a starting template is an inventory the
 * class's roll table links".
 *
 * The resolution is pure: it takes a class's `system` object and a selection
 * map and answers what was chosen and what it grants. Walking documents and
 * writing to actors belongs to the callers.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { trainingChanges } from "./training-logic.mjs";
import { foldName } from "../lib/name-match.mjs";

/** Folded for comparison — a printed annotation is prose, not a key. */
const fold = foldName;

/**
 * A group's options, resolved.
 * @returns {{key: string, label: string, note: string, training: object|null}[]}
 */
export const pathOptions = (group) =>
  (group?.options ?? []).map((o) => ({
    key: o.key || fold(o.label),
    label: o.label || o.key,
    note: o.note ?? "",
    training: o.training ?? null,
  }));

/** Every group a class states, with its options resolved. */
export function pathGroups(system) {
  return (system?.paths ?? []).map((g) => ({
    key: g.key || fold(g.label),
    label: g.label || g.key,
    note: g.note ?? "",
    options: pathOptions(g),
  }));
}

/**
 * The option a selection names inside one group, or null.
 *
 * Matched on the folded key, so a caller may pass what the page printed. An
 * unknown selection resolves to null, never to the first option.
 */
export function chosenOption(system, groupKey, selection) {
  const group = pathGroups(system).find((g) => g.key === groupKey);
  if (!group || !selection) return null;
  const want = fold(selection);
  return group.options.find((o) => fold(o.key) === want || fold(o.label) === want) ?? null;
}

/**
 * The training every chosen option grants, as effect changes.
 *
 * Same three keys a class-wide training writes, with `add`, so a path's training
 * is cumulative with the class's. A group whose option states no training
 * contributes nothing.
 */
export function pathTrainingChanges(system, selections = {}) {
  const changes = [];
  for (const group of pathGroups(system)) {
    const option = chosenOption(system, group.key, selections?.[group.key]);
    if (option?.training) changes.push(...trainingChanges(option.training));
  }
  return changes;
}

/**
 * What a class needs answered before it can be applied: every group with no
 *  valid selection yet. A class stating no paths asks nothing.
 */
export function unansweredGroups(system, selections = {}) {
  return pathGroups(system).filter((g) => g.options.length && !chosenOption(system, g.key, selections?.[g.key]));
}

/* ------------------------------------------------------------------ */
/*  Reading and writing a character's selections                       */
/* ------------------------------------------------------------------ */

/** The selections a character has made, keyed by group. */
export const actorPaths = (actor) => actor?.getFlag?.(MODULE_ID, FLAG_CLASSES)?.paths ?? {};

/**
 * Record one selection on the character, leaving the rest of the class ledger
 * alone. Returns the merged map so a caller can apply from it without re-reading.
 */
export async function setActorPath(actor, groupKey, optionKey) {
  if (!actor || !groupKey) return actorPaths(actor);
  const merged = { ...actorPaths(actor), [groupKey]: String(optionKey ?? "") };
  const ledger = actor.getFlag(MODULE_ID, FLAG_CLASSES) ?? {};
  await actor.setFlag(MODULE_ID, FLAG_CLASSES, { ...ledger, paths: merged });
  return merged;
}

/**
 * The selection a TEMPLATE makes for the character who takes it.
 *
 * The option a template belongs to is the key in whichever group the class
 * states it under, so applying a template answers that group without asking.
 * @returns {{group: string, option: string}|null}
 */
export function templateSelection(system, template) {
  const printed = template?.path;
  if (!printed) return null;
  for (const group of pathGroups(system)) {
    const option = group.options.find((o) => fold(o.key) === fold(printed) || fold(o.label) === fold(printed));
    if (option) return { group: group.key, option: option.key };
  }
  return null;
}

/** Localized label for a group with no label of its own. */
export const groupLabel = (group) =>
  group?.label || game?.i18n?.localize?.(`${LANG_PREFIX}.paths.group`) || "Path";
