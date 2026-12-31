/**
 * What the scene screen shows, on plain data: the view model one seat's window
 * renders, built from what `acksExtras.sceneSearch.read` already projected for
 * that seat. No Foundry, no documents, no dice. Words arrive through `t(key,
 * data)` (every key is under `ROOT`) so a suite supplies its own.
 *
 * A player's model is built from the entries, log and assignments the api
 * handed that seat and the pot's found cards, so a hidden entry, an unfound
 * yield or an unfound lot is absent from it by construction: nothing here
 * reaches for the Judge's list. A player's screen has nothing to show until the
 * Judge shows the scene (`session.shown`).
 *
 * Each entry reads as a card: its name and kind, the public "something more"
 * line, and one row per check. A row is lit for the member who is looking, or
 * greyed with the reason they may not. A body's card lists its parts too. An
 * entry with nothing left to do is one line of the looked-through list.
 */
import { LAYER_NAMES, THING_KINDS } from "../lib/place-things-logic.mjs";
import { countKey } from "../lib/util.mjs";
import { CHECK, CODE, HARVEST, LAYER } from "./constants.mjs";
import { lockedShut, shownByUse } from "./handling-logic.mjs";
import { partOption } from "./harvest-logic.mjs";
import { HAND_STATE } from "./session-logic.mjs";
import { isRoom, isVisible, layerState } from "./scene-logic.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneLayer} SceneLayer */
/** @typedef {import("./constants.mjs").LogRow} LogRow */
/** @typedef {import("./harvest-logic.mjs").Part} Part */
/** @typedef {(key: string, data?: Record<string, unknown>) => string} Words */
/** @typedef {{actorId: string, name: string, owned: boolean}} Seated  A member as this seat sees them. */
/** @typedef {{actorId: string, layer: string, entryKey: string, partId?: string, remaining?: number, resolved: boolean}} Assigned */
/** @typedef {{layer: string, refusal: string|null, data?: Record<string, unknown>}} OptionRow */
/** @typedef {Array<{key: string, layers: OptionRow[]}>} Options  One member's `sceneOptions`. */
/** @typedef {{n: number, who: string[]}} Haul */
/** @typedef {{total?: number, target?: number|null}} Throw */
/** @typedef {{actorId: string, name: string, removable: boolean, tip: string}} Chip */
/** @typedef {{session: {shown: boolean, potUuid: string|null}, place: {name: string}, entries: SceneEntry[], log: LogRow[]}} Read */

/** The lang prefix of every word the screen says. */
export const ROOT = "ACKS-LOCATION.sceneSearch.screen.";

/** The lang prefix of an entry kind's word, which the plan's option labels share. */
export const KIND_ROOT = "ACKS-LOCATION.sceneSearch.kind.";

/** The `type` of the drag a party member's tile starts. */
export const MEMBER_DRAG = "acks-extras.sceneMember";

/**
 * The drag payload (a JSON string) a member tile carries.
 * @param {string} actorId
 */
export const memberDragData = (actorId) => JSON.stringify({ type: MEMBER_DRAG, actorId });

/**
 * The actor id a drop's text names, or null where the text is no member drag.
 * @param {string} text
 * @returns {string|null}
 */
export function memberDropOf(text) {
  try {
    const data = /** @type {{type?: unknown, actorId?: unknown}|null} */ (JSON.parse(text));
    return data?.type === MEMBER_DRAG && typeof data.actorId === "string" && data.actorId ? data.actorId : null;
  } catch {
    return null;
  }
}

/**
 * The first check a member may attempt at an entry, for a drop on the card
 * rather than on one of its rows.
 * @param {{layers: Array<{layer: string, refusal: string|null}>}|null} options one entry's `sceneOptions` row
 * @returns {string|null} `hasty` or `methodical`, or null where both are refused
 */
export function firstOpenLayer(options) {
  return (options?.layers ?? []).find((row) => !row.refusal)?.layer ?? null;
}

/**
 * Where an entry stands for a seat: hidden (the Judge sees it before the table does), seen, checked hastily, checked methodically.
 * @param {SceneEntry} entry
 * @returns {string}
 */
export function entryStatus(entry) {
  if (!isVisible(entry)) return "hidden";
  if (layerState(entry, LAYER.METHODICAL).done) return "methodically";
  if (layerState(entry, LAYER.HASTY).done) return "hastily";
  return "seen";
}

/** @type {(entry: SceneEntry) => boolean} Has any check been made at this entry? */
const touched = (entry) => LAYER_NAMES.some((name) => layerState(entry, name).done);

/** @type {(entry: SceneEntry) => boolean} Whether something waits at an entry, as the seat may know it: a hidden one, which the Judge alone reads, waits to be found itself. */
const waits = (entry) => entry.moreRemains || (!isVisible(entry) && Boolean(entry.more?.length));

/**
 * What an entry has given up, in short lines: the items and who found them, each
 * clue, "Found nothing" where every check made was in vain, and "Nothing more
 * here." once nothing remains.
 * @param {SceneEntry} entry
 * @param {Haul|undefined} haul the items found there and by whom
 * @param {Words} t
 * @returns {string[]}
 */
export function findsOf(entry, haul, t) {
  /** @type {string[]} */
  const lines = [];
  if (haul?.n) lines.push(t(countKey(`${ROOT}finds.${haul.who.length ? "itemsBy" : "items"}`, haul.n), { n: haul.n, who: haul.who.join(", ") }));
  for (const name of LAYER_NAMES) {
    const { clue } = entry.layers[name].yields;
    if (clue && layerState(entry, name).found) lines.push(t(`${ROOT}finds.clue`, { clue }));
  }
  if (!lines.length && touched(entry)) lines.push(t(`${ROOT}finds.nothing`));
  if (touched(entry) && !waits(entry)) lines.push(t(`${ROOT}finds.complete`));
  return lines;
}

/**
 * The public "something more" line: shown once a check was made at a visible
 * entry that still holds something unfound, as the Judge's own line where one
 * was written, else the generic words, else the vague words where the latest
 * answer here was the vague one.
 * @param {SceneEntry} entry
 * @param {LogRow[]} log
 * @param {Words} t
 * @returns {string}
 */
export function tellOf(entry, log, t) {
  if (!entry.moreRemains || !touched(entry)) return "";
  if (entry.hint) return entry.hint;
  const last = [...log].reverse().find((row) => row.key === entry.key);
  return t(`${ROOT}tell.${last?.code === CODE.VAGUE ? "vague" : "generic"}`);
}

/**
 * The cost of a check as the rail prints it: a hasty check is a round, a methodical one its turns.
 * @param {string} name
 * @param {SceneLayer} layer
 * @param {Words} t
 * @returns {string}
 */
function costOf(name, layer, t) {
  if (name === LAYER.HASTY) return t(`${ROOT}row.cost.round`);
  const turns = layer.turns ?? 1;
  return t(countKey(`${ROOT}row.cost.turn`, turns), { n: turns });
}

/**
 * The Judge's notes on a card: the lots waiting under each check, and what a hidden entry hides behind.
 * @param {SceneEntry} entry
 * @param {SceneEntry[]} entries
 * @param {Map<string, string>} names
 * @param {Words} t
 * @returns {string[]}
 */
export function judgeNotes(entry, entries, names, t) {
  /** @type {string[]} */
  const notes = [];
  for (const name of LAYER_NAMES) {
    const state = layerState(entry, name);
    const waiting = state.found ? 0 : entry.layers[name].yields.lots.length;
    if (waiting) notes.push(t(`${ROOT}judge.lots`, { n: waiting, how: t(`${ROOT}how.${name}`) }));
  }
  if (lockedShut(entry)) notes.push(t(`${ROOT}judge.locked`));
  if (!isVisible(entry)) {
    const showing = (/** @type {SceneEntry} */ other) => LAYER_NAMES.find((name) => other.layers[name].yields.reveal.includes(entry.key)) ?? (shownByUse(other).includes(entry.key) ? "use" : null);
    const front = entries.find((other) => other.key !== entry.key && showing(other));
    const via = front ? showing(front) : null;
    notes.push(front ? t(`${ROOT}judge.behind`, { name: names.get(front.key) ?? "", how: t(`${ROOT}how.${via}`) }) : t(`${ROOT}judge.showsItself`));
  }
  return notes;
}

/**
 * The two presses' counts: the hasty checks a Round resolves, and the methodical ones and harvests a Turn spends on, from the unresolved assignments.
 * @param {Assigned[]} assignments
 * @returns {{round: number, turn: number}}
 */
export function pressOf(assignments) {
  const open = assignments.filter((a) => !a.resolved);
  return { round: open.filter((a) => a.layer === LAYER.HASTY).length, turn: open.filter((a) => a.layer !== LAYER.HASTY).length };
}

/**
 * One log row as the screen prints it: `{cls, head, text, throw}`. The throw reads from the Judges' card and is only ever given to a Judge.
 * @param {LogRow} row
 * @param {{names: Map<string, string>, memberName: (id: string|null) => string, throwOf?: (cardId: string) => Throw|null, isGM: boolean, t: Words}} seat
 */
export function logLineOf(row, { names, memberName, throwOf, isGM, t }) {
  const who = memberName(row.actorId) || t(`${ROOT}log.someone`);
  const entry = names.get(row.key) ?? "";
  const lead = t(`${ROOT}log.lead.${row.layer === LAYER.METHODICAL ? "methodical" : "hasty"}`);
  const head = t(`${ROOT}log.checked`, { lead, who, entry, how: t(`${ROOT}how.${row.layer === LAYER.METHODICAL ? "methodical" : "hasty"}`) });
  const more = row.more.length ? t(`${ROOT}log.more`) : "";
  let text = "";
  let cls = "is-miss";
  if (row.code === CODE.FOUND) {
    cls = "is-hit";
    text = [row.clue ? t(`${ROOT}finds.clue`, { clue: row.clue }) : t(`${ROOT}log.foundSomething`), more].filter(Boolean).join(" ");
  } else if (row.code === CODE.VAGUE) {
    text = t(`${ROOT}tell.vague`);
  } else if (isGM && row.code === CODE.FOUND_NOTHING) {
    text = [t(`${ROOT}finds.nothing`), more].filter(Boolean).join(" ");
  }
  const figures = isGM && row.card ? throwOf?.(row.card) : null;
  const shown = Number.isFinite(figures?.total) ? t(`${ROOT}log.throw`, { total: figures?.total, target: figures?.target ?? "?" }) : "";
  return { cls, head, text, throw: shown };
}

/**
 * The open-sheet control of one card: a body's, never a container's or any
 * other kind's. `resolves` is whether the seat may open that body's actor
 * (Foundry's own view permission, which a Judge always holds). A body the
 * Judge cannot reach is drawn disabled (`gone`); any other seat is drawn no
 * control for a body it cannot open.
 * @param {SceneEntry} entry
 * @param {{isGM: boolean, name: string, resolves: boolean, t: Words}} seat
 * @returns {{label: string, button: string, tip: string, gone: boolean}|null}
 */
export function sheetControl(entry, { isGM, name, resolves, t }) {
  if (entry.kind !== THING_KINDS.BODY || (!isGM && !resolves)) return null;
  return {
    label: t(`${ROOT}sheet.label`, { name }),
    button: t(`${ROOT}sheet.button`),
    tip: t(`${ROOT}sheet.${resolves ? "tip" : "goneTip"}`),
    gone: !resolves,
  };
}

/** @type {(entry: SceneEntry, parts: Part[]) => boolean} Whether nothing is left to do at an entry, as the seat may know it: a check was made, nothing more is said to be here, and no part it knows of waits. */
const lookedThrough = (entry, parts) => touched(entry) && !waits(entry) && parts.every((part) => part.done || part.ruined);

/**
 * What a check is called at an entry. A player is not told which proficiency an unfamiliar thing takes.
 * @param {SceneEntry} entry
 * @param {string} name
 * @param {{isGM: boolean, skillWord: (token: string) => string, t: Words}} seat
 * @returns {string}
 */
function checkWord(entry, name, { isGM, skillWord, t }) {
  const layer = entry.layers[name];
  if (entry.kind === THING_KINDS.BODY && name === LAYER.HASTY && layer.check !== CHECK.SKILL) return t(`${ROOT}check.pockets`);
  if (layer.check === CHECK.SKILL) {
    const skill = isGM && layer.capability ? skillWord(layer.capability) : "";
    return skill === "" ? t(`${ROOT}check.closer`) : skill;
  }
  return t(`${ROOT}check.${layer.check}.${name}`);
}

/**
 * Who made a check and what came of it, or null where nobody has.
 * @param {SceneEntry} entry
 * @param {string} name
 * @param {{memberName: (id: string|null) => string, t: Words}} seat
 * @returns {string|null}
 */
function resultOf(entry, name, { memberName, t }) {
  const state = layerState(entry, name);
  if (!state.done) return null;
  const who = state.by.map((id) => memberName(id)).filter(Boolean).join(", ");
  if (state.found) return t(`${ROOT}result.${who ? "foundBy" : "found"}`, { who });
  return t(`${ROOT}result.${who ? "nothingBy" : "nothing"}`, { who });
}

/** @type {(state: import("./constants.mjs").LayerState) => string} The state a check stands in, as a hand would set it. */
function standsAt(state) {
  if (state.found) return HAND_STATE.FOUND;
  return state.done ? HAND_STATE.NOTHING : HAND_STATE.UNCHECKED;
}

/**
 * The three states the Judge sets a check to, with the one that stands.
 * @param {SceneEntry} entry
 * @param {string} name
 * @param {string} label
 * @param {Words} t
 */
function handStates(entry, name, label, t) {
  const now = standsAt(layerState(entry, name));
  const icons = { [HAND_STATE.UNCHECKED]: "fa-regular fa-circle", [HAND_STATE.NOTHING]: "fa-solid fa-minus", [HAND_STATE.FOUND]: "fa-solid fa-check" };
  return Object.values(HAND_STATE).map((to) => ({ to, icon: icons[to], on: to === now, label: t(`${ROOT}hand.${to}`, { check: label }) }));
}

/** @type {(part: Part) => string} What ended a part's use, "" while it waits. */
function overOf(part) {
  if (part.done) return "taken";
  return part.ruined && !part.body?.damagedGp ? "ruined" : "";
}

/**
 * One part of a body as the card prints it.
 * @param {SceneEntry} entry
 * @param {Part} part
 * @param {{isGM: boolean, looker: Seated|null, refusal: string, chips: Chip[], t: Words}} seat
 */
function partRow(entry, part, { isGM, looker, refusal, chips, t }) {
  const over = overOf(part);
  const turns = part.turns === null ? "" : t(countKey(`${ROOT}row.cost.turn`, part.turns), { n: part.turns });
  const worth = isGM && part.value !== null ? t(`${ROOT}part.worth`, { gp: part.value }) : "";
  return {
    id: part.id,
    key: entry.key,
    option: partOption(entry.key, part.id),
    name: part.name,
    over: over ? t(`${ROOT}part.${over}`) : "",
    sub: [turns, worth, over ? "" : refusal].filter(Boolean).join(". "),
    tip: turns ? t(`${ROOT}part.tip`) : t(`${ROOT}part.blankTip`),
    chips,
    barred: Boolean(refusal),
    assign: looker && !over && !refusal && chips.length === 0 ? t(`${ROOT}part.assign`, { name: looker.name }) : "",
    byHand: isGM && !over ? t(`${ROOT}part.byHand`, { part: part.name }) : "",
  };
}

/**
 * The entries still holding something that nobody of the party may look for:
 * the Judge's list of what needs a word from them. Empty for any other seat.
 * @param {SceneEntry[]} entries
 * @param {Map<string|null, Options>} options each member's options, by actor id
 * @returns {SceneEntry[]}
 */
export function beyondParty(entries, options) {
  const rows = [...options.values()];
  if (!rows.length) return [];
  /** @type {(key: string, name: string) => boolean} */
  const barred = (key, name) => rows.every((list) => list.find((row) => row.key === key)?.layers.find((l) => l.layer === name)?.refusal != null);
  return entries.filter((entry) => {
    if (!isVisible(entry) || !entry.moreRemains) return false;
    const waiting = LAYER_NAMES.filter((name) => {
      const { lots, clue, reveal } = entry.layers[name].yields;
      return !layerState(entry, name).found && (lots.length > 0 || clue !== null || reveal.length > 0);
    });
    return waiting.every((name) => barred(entry.key, name));
  });
}

/** What `buildScreen` takes for an input nobody gave. */
const UNSAID = Object.freeze({
  turn: null, lookerId: null, options: new Map(), reason: () => "", parts: new Map(), partReason: () => "", reopened: [], selected: null,
  finds: [], haul: new Map(), unfound: 0, refOf: () => ({ img: null }), throwOf: () => null, sheetOf: () => false, skillWord: () => "",
});

/**
 * The bar of a check several turns long that somebody is making, or no bar.
 * @param {Assigned|undefined} live who is making it
 * @param {number} turns
 * @param {Words} t
 * @returns {{bar: number|null, barTip: string}}
 */
function barOf(live, turns, t) {
  if (turns <= 1 || live?.remaining === undefined || !Number.isFinite(live.remaining)) return { bar: null, barTip: "" };
  const done = turns - live.remaining;
  return { bar: Math.max(0, Math.min(100, Math.round((done / turns) * 100))), barTip: t(`${ROOT}row.barTip`, { done, total: turns }) };
}

/**
 * The whole screen as one model.
 *
 * @param {object} input
 * @param {boolean} input.isGM
 * @param {Read} input.read `acksExtras.sceneSearch.read`'s answer for this seat: `{session, place, entries, log}`
 * @param {Assigned[]} input.assignments this seat's `assignments`
 * @param {Seated[]} input.members the party, as this seat sees it
 * @param {Map<string, string>} input.names the plate name of each entry this seat sees, by key
 * @param {number|null} [input.turn] the party clock's turns spent
 * @param {string|null} [input.lookerId] the member the checks are lit for
 * @param {Map<string|null, Options>} [input.options] each member's `sceneOptions`, by actor id
 * @param {(refusal: string, name: string, data?: Record<string, unknown>) => string} [input.reason] a refusal in words
 * @param {Map<string, Part[]>} [input.parts] the parts this seat knows of, by body key
 * @param {(entryKey: string, partId: string) => string} [input.partReason] why the looker may not take a part, or ""
 * @param {string[]} [input.reopened] looked-through entries this seat opened again
 * @param {string|null} [input.selected] the entry open in the Judge's aside
 * @param {Array<{title: string, rows: object[]}>} [input.finds] what was found, by who found it
 * @param {Map<string, Haul>} [input.haul] how many items each entry gave up and to whom, by key
 * @param {number} [input.unfound] the lots nobody has found, which only a Judge is told
 * @param {(entryKey: string) => {img: string|null}} [input.refOf] the document an entry points at
 * @param {(cardId: string) => Throw|null} [input.throwOf] the figures on a Judges' card
 * @param {(entryKey: string) => boolean} [input.sheetOf] whether a body entry still stands for an actor whose sheet can open; false where none is given
 * @param {(token: string) => string} [input.skillWord] a proficiency's name
 * @param {Words} input.t the words
 * @returns {object}
 */
export function buildScreen(input) {
  const { isGM, read, assignments, members, names, turn, lookerId, options, reason, parts, partReason, reopened, selected, finds, haul, unfound, refOf, throwOf, sheetOf, skillWord, t } = { ...UNSAID, ...input };
  const { session, place, entries } = read;
  const header = { place: place.name, shown: session.shown, showState: t(`${ROOT}shown.${session.shown ? "yes" : "no"}`) };
  if (!isGM && !session.shown) return { isGM, waiting: true, header };

  const byActor = new Map(members.map((m) => [/** @type {string|null} */ (m.actorId), m]));
  /** @type {(id: string|null) => string} */
  const memberName = (id) => byActor.get(id)?.name ?? "";
  const mine = assignments.filter((a) => entries.some((e) => e.key === a.entryKey));
  const looker = byActor.get(lookerId) ?? null;
  const lookerRows = options.get(lookerId) ?? [];

  /** @type {(entryKey: string, layer: string, label: string, partId?: string) => Chip[]} The members assigned to one check or part, each a chip that takes them off it. */
  const chipsAt = (entryKey, layer, label, partId) =>
    mine
      .filter((a) => a.entryKey === entryKey && a.layer === layer && !a.resolved && a.partId === partId)
      .map((a) => {
        const name = memberName(a.actorId);
        const removable = isGM || Boolean(byActor.get(a.actorId)?.owned);
        return { actorId: a.actorId, name, removable, tip: removable ? t(`${ROOT}chip.unassign`, { name, entry: names.get(entryKey) ?? "", check: label }) : "" };
      });

  /** @type {(entry: SceneEntry, name: string) => object} One check of an entry as its row. */
  const rowOf = (entry, name) => {
    const state = layerState(entry, name);
    const layer = entry.layers[name];
    const label = checkWord(entry, name, { isGM, skillWord, t });
    const option = lookerRows.find((row) => row.key === entry.key)?.layers.find((l) => l.layer === name);
    const chips = chipsAt(entry.key, name, label);
    // A room is searched again for what lay out of reach the last time.
    const over = state.found && !isRoom(entry);
    const refusal = looker && !over && option?.refusal ? reason(option.refusal, looker.name, option.data) : "";
    const barred = !looker || over || Boolean(option?.refusal);
    const result = resultOf(entry, name, { memberName, t });
    const turns = layer.turns ?? 1;
    return {
      layer: name,
      label,
      sub: [result ?? costOf(name, layer, t), refusal].filter(Boolean).join(". "),
      tip: name === LAYER.HASTY ? t(`${ROOT}row.tip.round`) : t(`${ROOT}row.tip.turn`, { n: turns }),
      chips,
      barred: barred && !chips.length,
      assign: !barred && chips.every((c) => c.actorId !== lookerId) ? t(`${ROOT}assign.button`, { name: looker?.name }) : "",
      states: isGM ? handStates(entry, name, label, t) : [],
      ...barOf(mine.find((a) => a.entryKey === entry.key && a.layer === name && !a.resolved), turns, t),
    };
  };

  const cards = entries.map((entry) => {
    const name = names.get(entry.key) ?? "";
    const status = entryStatus(entry);
    const known = parts.get(entry.key) ?? [];
    const tell = tellOf(entry, read.log, t);
    return {
      key: entry.key,
      kind: entry.kind,
      kindWord: t(`${KIND_ROOT}${entry.kind}`),
      name,
      hidden: status === "hidden",
      statusWord: t(`${ROOT}state.${status}`),
      done: lookedThrough(entry, known) && !reopened.includes(entry.key),
      selected: isGM && entry.key === selected,
      img: refOf(entry.key).img,
      tell,
      finds: findsOf(entry, haul.get(entry.key), t),
      clues: LAYER_NAMES.filter((layerName) => layerState(entry, layerName).found && entry.layers[layerName].yields.clue).map((layerName) => t(`${ROOT}finds.clue`, { clue: entry.layers[layerName].yields.clue })),
      notes: isGM ? judgeNotes(entry, entries, names, t) : [],
      sheet: sheetControl(entry, { isGM, name, resolves: sheetOf(entry.key), t }),
      rows: LAYER_NAMES.map((layerName) => rowOf(entry, layerName)),
      parts: known.map((part) => partRow(entry, part, { isGM, looker, refusal: looker ? partReason(entry.key, part.id) : "", chips: chipsAt(entry.key, HARVEST.LAYER, part.name, part.id), t })),
      aria: [name, t(`${KIND_ROOT}${entry.kind}`), t(`${ROOT}state.${status}`), tell].filter(Boolean).join(", "),
    };
  });

  const party = members.map((m) => {
    const own = mine.find((a) => a.actorId === m.actorId && !a.resolved);
    const at = own ? t(`${ROOT}member.at`, { entry: names.get(own.entryKey) ?? "", how: t(`${ROOT}how.${own.layer}`) }) : t(`${ROOT}member.${m.actorId === lookerId ? "looking" : "free"}`);
    return { actorId: m.actorId, name: m.name, mayLook: isGM || m.owned, on: m.actorId === lookerId, at };
  });

  const open = cards.filter((card) => !card.done);
  const seen = open.filter((card) => !card.hidden).length;
  const press = pressOf(mine);
  return {
    isGM,
    waiting: false,
    header,
    openText: t(countKey(`${ROOT}count.open`, seen), { n: seen }),
    round: t(countKey(`${ROOT}button.${isGM ? "round" : "askRound"}`, press.round), { n: press.round }),
    spend: t(countKey(`${ROOT}button.${isGM ? "spend" : "askSpend"}`, press.turn), { n: press.turn }),
    turnText: turn === null ? "" : t(`${ROOT}turn.label`, { n: turn }),
    needs: isGM ? beyondParty(entries, options).map((entry) => ({ key: entry.key, text: t(`${ROOT}needs.line`, { entry: names.get(entry.key) ?? "" }) })) : [],
    cards: open,
    done: cards.filter((card) => card.done).map((card) => ({ key: card.key, name: card.name, finds: card.finds.join(" "), parts: isGM && card.parts.length ? t(countKey(`${ROOT}part.left`, card.parts.length), { n: card.parts.length }) : "", again: t(`${ROOT}again`, { name: card.name }) })),
    members: party,
    finds,
    unfoundText: isGM && unfound ? t(countKey(`${ROOT}count.unfound`, unfound), { n: unfound }) : "",
    log: [...read.log].reverse().map((row) => logLineOf(row, { names, memberName, throwOf, isGM, t })),
    potOpen: Boolean(session.potUuid),
  };
}
