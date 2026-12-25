/* global game, foundry, fromUuid */
/**
 * Keying on the table: the Foundry half of `keying-logic.mjs`. It draws the one
 * keying rail (`templates/scene-search/keying-rail.hbs`) for both windows that
 * carry it, the scene screen's Judge seat and the place sheet's Things here
 * tab, and writes what a field says through lib's GM writers
 * (`reviseThingsOn`, `updateThingOn`, `removeThingFrom`). An obstacle thing's
 * Crossing fieldset reads and writes through the crossing's own readers
 * (`keying-crossing-logic.mjs`), with the hazard kind and the imported water-penalty
 * steps read here. A window hands the
 * rail its place through `keyingPlace()`, and draws again on its own after a
 * write, since the write changes the place the window already watches.
 *
 * A player never reaches this: the tab is not given to a seat that is not a
 * Judge, the screen draws no rail for one, and every writer refuses any other
 * seat besides.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { docOf } from "../lib/util.mjs";
import { definitionId } from "../lib/capabilities.mjs";
import { libraryRows } from "../lib/library.mjs";
import { spendPicks } from "../lib/picks.mjs";
import { writeOnChange } from "../lib/press-safe-change.mjs";
import { THING_KINDS } from "../lib/place-things-logic.mjs";
import { addThingTo, removeThingFrom, reviseThingsOn, thingsOf, updateThingOn } from "../lib/place-things.mjs";
import { dealRows } from "../treasure/printed-hoards.mjs";
import { hoardTypes } from "../treasure/hoard.mjs";
import { ACTOR_TYPE, ITEM_TYPE, capabilityForId } from "../lib/vocab.mjs";
import { capabilityLabel } from "../abilities/ability-sheet.mjs";
import { hazardKeyResolver } from "../formation/hazard-entry.mjs";
import { figureRefKey } from "../formation/hazard-keys.mjs";
import { PARAM_KEYS, PICK_KEYS, SQUEEZE_SHAPES, penaltyPicksOf, readParam, readPick, setupKeysOf } from "../formation/hazard-logic.mjs";
import { waterPenaltySteps } from "../formation/swimming.mjs";
import { getFormation, getFormations, getPartyToken, memberActorById, realMembers } from "../formation/formation-model.mjs";
import { formationSets } from "../formation/rules.mjs";
import { springThing, trapIsSet } from "../formation/trap-zone.mjs";
import { placesAround } from "../location/places-around.mjs";
import { pickOne } from "../lib/ask.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { keySourceOf, sameKey } from "../equipment/containers.mjs";
import { selectedDoor } from "../formation/doors.mjs";
import { dropOnPlace } from "../formation/region-place-row.mjs";
import { crossingEdits, crossingOf } from "./keying-crossing-logic.mjs";
import { KEYING_REFUSAL, ROOT, editsFor, railOf, railPageIds, tabOf, withoutReveals } from "./keying-logic.mjs";
import { effectsOf, sceneOfPlace, setChestLock, useSetOf, useThing } from "./handling.mjs";
import { lockOf, lockedShut, useOf, useSpent } from "./handling-logic.mjs";
import { HOLD } from "./holds-logic.mjs";
import { sceneEntries } from "./scene-logic.mjs";
import { derivedInputs, plateNamesOf } from "./session.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/**
 * The Things tab's body and the rail it holds. A window that draws either
 * lists them as its PART's `templates`, which core loads before the part renders.
 */
export const KEYING_TEMPLATES = Object.freeze([
  "templates/generic/tab-navigation.hbs",
  `modules/${MODULE_ID}/templates/scene-search/keying-tab.hbs`,
  `modules/${MODULE_ID}/templates/scene-search/keying-rail.hbs`,
]);

/** The tab's id on the place sheet. */
export const KEYING_TAB = "things";

/** @typedef {{element: HTMLElement, render: () => unknown, keyingPlace?: () => Actor|null, actor?: Actor}} RailApp  A window that draws the rail. */
/** @typedef {{field: string, layer?: string, value?: unknown}} Change */

/** The entry each place sheet has open in its tab, by sheet: held by the window, never written. */
const opened = new WeakMap();

/** @type {(key: string, data?: Record<string, unknown>) => string} A word, formatted where it carries data. */
const say = (key, data = {}) => game.i18n.format(key, data);

/** @type {(uuid: string) => string} A document's name by uuid, or empty where it does not resolve. */
function nameOfRef(uuid) {
  return docOf(uuid)?.name ?? "";
}

/**
 * What a Proficiency check may name: each imported library ability that stands
 * for a capability, once. Read off the index, so a shelf not yet indexed adds
 * its choices when `redraw` (the window) re-renders after the index lands.
 */
export function proficiencyChoices(redraw = null) {
  const byToken = new Map();
  try {
    // One pass names every token; an alias shares its target's token and never names it (`capabilityLabel`).
    for (const row of libraryRows("Item", (r) => r.type === ITEM_TYPE.ability && Boolean(definitionId(r)), { redraw })) {
      const token = capabilityForId(definitionId(row));
      const named = !row.flags?.[MODULE_ID]?.extras?.aliasOf;
      const held = byToken.get(token);
      if (!held) byToken.set(token, { token, label: named ? row.name : "", named });
      else if (!held.named && named) Object.assign(held, { label: row.name, named });
    }
    for (const choice of byToken.values()) {
      choice.label ||= String(choice.token).replace(/^kw:/i, "");
      delete choice.named;
    }
  } catch {
    return [];
  }
  return [...byToken.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The crossing's own readers, which the Crossing fieldset reads and writes through. */
const CROSSING_READERS = Object.freeze({ PARAM_KEYS, PICK_KEYS, SQUEEZE_SHAPES, figureRefKey, penaltyPicksOf, readParam, readPick, setupKeysOf });

/**
 * What the Crossing fieldset needs of the world for one thing: the hazard key
 * its `ref` resolves to (read from the document, since a compendium index holds
 * no key) and the water-penalty steps the world imported.
 */
async function crossingInputs(entry) {
  const keyOf = await hazardKeyResolver([{ uuid: "keying", things: [entry] }]);
  return { kind: entry.kind === "obstacle" ? keyOf(entry.ref) : null, steps: waterPenaltySteps(), readers: CROSSING_READERS };
}

/**
 * The rail of one entry of a place, ready to draw, or null where there is no
 * entry of that key. An obstacle thing's rail carries its Crossing fieldset.
 *
 * @param {object[]} entries every entry of the scene, the Judge's view
 * @param {string|null} key the entry's key
 * @param {Function|object|null} [redraw] the window to re-render when an index read lands
 * @returns {Promise<object|null>}
 */
export async function railFor(entries, key, redraw = null) {
  const entry = key ? entries.find((e) => e.key === key) : null;
  if (!entry) return null;
  const names = plateNamesOf(entries);
  const rail = railOf(entry, entries, { names, effects: (use) => effectsOf(use, names), proficiencies: proficiencyChoices(redraw), letters: hoardTypes("classic"), nameOfRef, trapIsSet, t: say });
  if (!rail.keyable || entry.kind !== "obstacle") return rail;
  return { ...rail, crossing: crossingOf(entry, { ...(await crossingInputs(entry)), t: say }) };
}

/** The tab group of the column that keys one entry, kept by the window beside its own tabs. */
const RAIL_GROUP = "rail";

/**
 * The tab row of the column that keys one entry, as core's tab template reads it. The page open for one entry stays open for the next that has it.
 * @param {{tabGroups: Record<string, string|null>}} app the window
 * @param {string[]} ids the pages, in order
 */
export function railTabs(app, ids) {
  const held = app.tabGroups[RAIL_GROUP] ?? "";
  const open = ids.includes(held) ? held : (ids[0] ?? null);
  app.tabGroups[RAIL_GROUP] = open;
  return Object.fromEntries(ids.map((id) => [id, { id, group: RAIL_GROUP, active: id === open, cssClass: id === open ? "active" : "", label: say(`${ROOT}page.${id}`) }]));
}

/* -------------------------------------------- */
/*  The tab                                      */
/* -------------------------------------------- */

/**
 * Give the place sheet's context its Things tab: the place's things and
 * what the map says, and the rail of the one opened. A seat that is not a Judge
 * gets none.
 * @param {ActorSheet} sheet the place's sheet
 * @param {object} context the sheet's render context
 */
export async function prepareKeyingTab(sheet, context) {
  context.keying = null;
  if (!game.user.isGM) return;
  const place = sheet.actor;
  const entries = sceneEntries({ things: thingsOf(place), ...derivedInputs(place, sceneOfPlace(place)) });
  const names = plateNamesOf(entries);
  const tab = tabOf(entries, names, say, (token) => capabilityLabel(token, sheet));
  const key = tab.things.some((row) => row.key === opened.get(sheet)) ? opened.get(sheet) : null;
  const rail = await railFor(entries, key, sheet);
  context.keying = {
    ...tab,
    kinds: ADDED_KINDS.map((kind) => ({ kind, label: say(`${ROOT}tab.add.${kind}`) })),
    things: tab.things.map((row) => ({ ...row, open: row.key === key })),
    rail: rail && { ...rail, pages: railTabs(sheet, railPageIds(rail)) },
    count: tab.things.length,
  };
}

/** Wire the tab's rail after a render. A seat that is not a Judge has none. */
export function bindKeyingTab(sheet) {
  if (game.user.isGM) bindKeyingRail(sheet);
}

/**
 * Open a thing's rail in the tab, or close it where it is already open.
 * @this {ActorSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
function onOpenThing(_event, target) {
  const key = target.dataset.key;
  opened.set(this, opened.get(this) === key ? null : key);
  this.render();
}

/** The kinds of thing a hand may add with no item to drop: the room itself, something that holds goods, something to look at, and a way out. */
const ADDED_KINDS = Object.freeze([THING_KINDS.FLOOR, THING_KINDS.CONTAINER, THING_KINDS.FIXTURE, THING_KINDS.EXIT]);

/**
 * Add a thing of a kind to the place by hand, and open its rail.
 * @this {ActorSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onAddThing(_event, target) {
  const kind = ADDED_KINDS.find((held) => held === target.dataset.kind);
  const list = kind ? /** @type {Array<{id: string}>|null} */ (await addThingTo(this.actor, { kind })) : null;
  if (!list) return;
  opened.set(this, `thing:${list.at(-1)?.id}`);
  this.render();
}

/** The rail's own actions, which every window that draws it spreads into its `actions`. */
export const KEYING_RAIL_ACTIONS = {
  keyShow: onShow,
  keySpring: formationSets.party.command(onSpring),
  keyRemove: onRemove,
  keyToolRemove: onToolRemove,
  keyHoldRemove: onHoldRemove,
  keyHoldLair: onHoldLair,
  keyLockToggle: onLockToggle,
  keyLockKeyRemove: onLockKeyRemove,
  keyUse: rollAction(formationSets.party.command(onUse)),
  keyUseReady: onUseReady,
  keyUseRemove: onUseRemove,
  keyUseDoor: onUseDoor,
};

/** The Things tab's actions: the rail's and the row that opens it. */
export const KEYING_ACTIONS = { keyingOpen: onOpenThing, keyingAdd: onAddThing, ...KEYING_RAIL_ACTIONS };

/**
 * Take a drop on the Things tab: an Item some kind of thing accepts
 * becomes that thing at this place, through the same kind table the map's
 * drops use. Anything else is the sheet's own (goods go to the place's goods).
 * @param {ActorSheet} sheet the place's sheet
 * @param {DragEvent} event
 * @param {Item} item the dropped Item
 * @returns {Promise<boolean>} whether this took the drop
 */
export async function takeThingDrop(sheet, event, item) {
  if (!game.user?.isGM || !item?.uuid) return false;
  const tab = event?.target?.closest?.(".tab")?.dataset?.tab ?? sheet.tabGroups?.primary;
  if (tab !== KEYING_TAB) return false;
  const took = await dropOnPlace({ place: sheet.actor, data: { type: "Item", uuid: item.uuid } });
  if (took) sheet.render();
  return took;
}

/* -------------------------------------------- */
/*  The rail                                     */
/* -------------------------------------------- */

/** @type {(app: RailApp) => Actor|null} The window's place, from its own `keyingPlace()`. */
const placeOf = (app) => app.keyingPlace?.() ?? null;

/** @type {(control: HTMLElement) => string} The thing id the rail a control sits in is for. */
const idOf = (control) => /** @type {HTMLElement|null} */ (control.closest("[data-thing-id]"))?.dataset.thingId ?? "";

/** Tell the Judge why a change wrote nothing. */
function refused(refusal) {
  notifyGuidance("warn", say(`${ROOT}refusal.${refusal}`));
}

/** The rail fields that write into the thing's `params`, which the Crossing fieldset owns. */
const CROSSING_FIELDS = new Set([...PARAM_KEYS, ...PICK_KEYS]);

/**
 * Apply one change to the thing, from the list as the place holds it now; true where it wrote.
 * @param {RailApp} app
 * @param {string} id
 * @param {Change} what
 * @returns {Promise<boolean>}
 */
async function change(app, id, what) {
  const place = placeOf(app);
  if (!place || !id) return false;
  let refusal = null;
  const crossing = CROSSING_FIELDS.has(what.field) ? await crossingInputs(thingsOf(place).find((thing) => thing.id === id) ?? {}) : null;
  const written = await reviseThingsOn(place, (list) => {
    const out = crossing ? crossingEdits(list, id, what, crossing) : editsFor(list, id, what);
    refusal = out.refusal;
    return out.edits;
  });
  if (refusal) refused(refusal);
  return Boolean(written);
}

/**
 * The change a control's value stands for, or null for a control the rail does not own.
 * @param {HTMLInputElement} control
 * @returns {Change|null}
 */
function changeOf(control) {
  const field = control.dataset.keyField;
  if (!field) return null;
  const value = control.type === "checkbox" ? control.checked : control.value;
  if (field === "holdLetter") return value ? { field: "holdAdd", value: { kind: HOLD.HOARD, letter: value } } : null;
  if (field === "holdCount") return { field, value: { id: control.dataset.hold, count: value } };
  return { field, layer: control.dataset.layer, value };
}

/**
 * Wire the rail a window drew: a field writes on its change, and an item dropped
 * on the tools field joins the layer's tools. A write the place's own update
 * answers with a draw; a refusal draws too, so the field does not keep the
 * value that was turned down.
 * @param {RailApp} app the window, with `keyingPlace()` and `render()`
 */
export function bindKeyingRail(app) {
  const rail = app.element.querySelector(".acks-extras-keying");
  if (!rail) return;
  /** @param {HTMLInputElement} control */
  const writeField = async (control) => {
    const what = changeOf(control);
    if (!what) return;
    const id = idOf(control);
    if (what.field === "lockJammed") {
      const place = placeOf(app);
      if (place) await setChestLock(place, id, { jammed: what.value === true });
      return;
    }
    const wrote = await change(app, id, what);
    spendPicks(rail, [control.dataset.pick]);
    if (!wrote) app.render();
  };
  writeOnChange(rail, (control) => {
    void writeField(control);
  });
  for (const zone of rail.querySelectorAll("[data-key-drop]")) {
    zone.addEventListener("dragover", (event) => {
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "link";
    });
    /** @param {DragEvent} event */
    const takeDrop = async (event) => {
      const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
      if (await takeHandled(app, zone, /** @type {{type?: string, uuid?: string}|null} */ (data))) return;
      if (zone.dataset.keyDrop === "holds") {
        const rows = data?.uuid ? await holdsOfDrop(data) : [];
        if (rows.length) await change(app, idOf(zone), { field: "holdAdd", value: rows });
        else refused(KEYING_REFUSAL.HOLD);
      } else if (data?.type === "Item" && data.uuid) {
        await change(app, idOf(zone), { field: "toolAdd", layer: zone.dataset.layer, value: data.uuid });
      }
    };
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      void takeDrop(event);
    });
  }
}

/** @type {(item: Item) => string|null} */
const sourceOf = keySourceOf;

/** @type {(id: string) => Parameters<typeof useThing>[0]["formation"]} */
const partyOf = getFormation;

/**
 * Take a drop on a lock's keys or on what a use sets off; false for a drop zone of neither.
 * @param {RailApp} app
 * @param {HTMLElement} zone
 * @param {{type?: string, uuid?: string}|null} data
 * @returns {Promise<boolean>}
 */
async function takeHandled(app, zone, data) {
  const { keyDrop } = zone.dataset;
  if (keyDrop !== "uses" && keyDrop !== "keys") return false;
  const doc = data?.uuid ? /** @type {unknown} */ (await fromUuid(/** @type {Parameters<typeof fromUuid>[0]} */ (data.uuid))) : null;
  if (keyDrop === "keys") {
    if (data?.type === "Item") await addKey(app, idOf(zone), /** @type {Item|null} */ (doc));
    return true;
  }
  const row = useSetOf(doc);
  if (row) await change(app, idOf(zone), { field: "useSetAdd", value: row });
  else refused(KEYING_REFUSAL.SETS);
  return true;
}

/**
 * List a dropped item as a key of a chest's lock, once.
 * @param {RailApp} app
 * @param {string} id
 * @param {Item|null} item
 */
async function addKey(app, id, item) {
  const lock = lockOf(thingsOf(placeOf(app)).find((thing) => thing.id === id));
  if (!item || !lock || lock.keys.some((key) => sameKey(key, item))) return;
  await change(app, id, { field: "lockKeyAdd", value: { uuid: item.uuid, name: item.name, source: sourceOf(item) } });
}

/**
 * What a drop puts on a thing's list: an item, a table to roll, or a monster's own treasure types.
 * @param {{type: string, uuid: string}} drop
 * @returns {Promise<object[]>}
 */
async function holdsOfDrop({ type, uuid }) {
  const doc = await fromUuid(uuid);
  if (!doc) return [];
  if (type === "Item") return [{ kind: HOLD.ITEM, uuid, name: doc.name }];
  if (type === "RollTable") return [{ kind: HOLD.TABLE, uuid, name: doc.name }];
  if (type !== "Actor" || doc.type !== ACTOR_TYPE.monster) return [];
  return dealRows(doc).flatMap((row) => (row.letter ? new Array(row.hoards).fill({ kind: HOLD.HOARD, letter: row.letter }) : []));
}

/**
 * Take one row off what a thing holds.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onHoldRemove(_event, target) {
  await change(this, idOf(target), { field: "holdRemove", value: target.dataset.hold });
}

/**
 * Say this thing holds the lair's hoard.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onHoldLair(_event, target) {
  await change(this, idOf(target), { field: "holdAdd", value: { kind: HOLD.LAIR } });
}

/**
 * Show the entry to the table now: its `state.shown`, which a Reset of the place clears.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onShow(_event, target) {
  const place = placeOf(this);
  const id = idOf(target);
  if (place && id) await updateThingOn(place, id, { state: { shown: true } });
}

/**
 * The members who may have handled a thing of this place, as choices: those of the parties standing in it, or of every
 * party where none does.
 * @param {Actor} place
 * @returns {Array<{value: string, label: string}>} `value` is the party's id and the member's, joined by a colon
 */
function handlersAt(place) {
  const parties = Object.values(getFormations());
  const here = parties.filter((party) => {
    const token = getPartyToken(party);
    return Boolean(token) && placesAround(token, token.parent).some((held) => held.place.uuid === place.uuid);
  });
  return (here.length ? here : parties).flatMap((/** @type {{id: string}} */ party) =>
    realMembers(party).flatMap(({ actorId }) => {
      const actor = memberActorById(party, actorId);
      return actor ? [{ value: `${party.id}:${actorId}`, label: actor.name }] : [];
    }),
  );
}

/**
 * Set the trap off on a member the Judge names.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onSpring(_event, target) {
  const place = placeOf(this);
  const id = idOf(target);
  if (!place || !id || !game.user.isGM) return;
  const options = handlersAt(place);
  if (!options.length) {
    refused("noParty");
    return;
  }
  const picked = await pickOne({ title: say(`${ROOT}spring.title`), options, label: say(`${ROOT}spring.who`), okLabel: say(`${ROOT}spring.label`) });
  if (!picked) return;
  const [partyId, actorId] = picked.split(":", 2);
  const fired = await springThing(getFormation(partyId), place, id, actorId);
  if (!fired) refused("spring");
  this.render();
}

/**
 * Open a chest's lock by hand, or lock it again.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onLockToggle(_event, target) {
  const place = placeOf(this);
  const id = idOf(target);
  if (place) await setChestLock(place, id, { open: lockedShut(thingsOf(place).find((thing) => thing.id === id)) });
}

/**
 * Take one key off a chest's lock.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onLockKeyRemove(_event, target) {
  await change(this, idOf(target), { field: "lockKeyRemove", value: target.dataset.uuid });
}

/**
 * Use a fixture on behalf of a member the Judge names. A right click opens the
 * board: what the table is told and each thing that follows, for this use or saved.
 * @this {RailApp}
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function onUse(event, target) {
  const place = placeOf(this);
  const id = idOf(target);
  const entries = place ? sceneEntries({ things: thingsOf(place) }) : [];
  const entry = entries.find((held) => held.id === id);
  const use = useOf(entry);
  if (!place || !use || !game.user.isGM) return;
  const options = handlersAt(place);
  if (!options.length) {
    refused("noParty");
    return;
  }
  const board = asksBoard(event);
  if (!board && useSpent(entry)) {
    refused("spent");
    return;
  }
  const title = say(`${ROOT}use.title`);
  /** @typedef {{who: string|null, said: Parameters<typeof useThing>[0]["said"]}} Asked */
  /** @type {Asked|null} */
  const asked = board
    ? await askUse({ title, options, use, names: plateNamesOf(entries), save: (said) => change(this, id, { field: "useSaved", value: said }) })
    : { who: await pickOne({ title, options, label: say(`${ROOT}use.who`), okLabel: say(`${ROOT}use.label`) }), said: null };
  if (!asked?.who) return;
  const [partyId, actorId] = asked.who.split(":", 2);
  await useThing({ formation: partyOf(partyId), place, id, actorId, said: asked.said });
  this.render();
}

/**
 * The board of one use: who, the line the table is told, and a box for each thing that follows.
 * @param {{title: string, options: Array<{value: string, label: string}>, use: import("./handling-logic.mjs").Use, names: Map<string, string>, save: (said: object) => Promise<unknown>}} asked
 * @returns {Promise<{who: string|null, said: Parameters<typeof useThing>[0]["said"]}|null>}
 */
function askUse({ title, options, use, names, save }) {
  const effects = effectsOf(use, names);
  const fields = [
    { name: "who", label: say(`${ROOT}use.who`), kind: "select", options },
    { name: "text", label: say(`${ROOT}use.text`), kind: "text", value: use.text },
    ...effects.map((row, i) => ({ name: `effect.${i}`, label: row.label, kind: "checkbox", value: true })),
  ];
  return askBoard({
    title,
    content: `<p class="hint">${say(`${ROOT}use.boardHint`)}</p>${fields.map(fieldHtml).join("")}`,
    read: (valueOf) => {
      const kept = new Set(effects.filter((_row, i) => valueOf(`effect.${i}`) === "1").map(({ what, id }) => `${what} ${id}`));
      return {
        who: valueOf("who"),
        said: {
          text: (valueOf("text") ?? "").trim(),
          sets: use.sets.filter(({ id }) => kept.has(`sets ${id}`)),
          reveal: use.reveal.filter((key) => kept.has(`reveal ${key}`)),
          doors: use.doors.filter((id) => kept.has(`doors ${id}`)),
        },
      };
    },
    save: async ({ said }) => {
      if (said) await save(said);
    },
    once: { icon: "fa-solid fa-hand", label: say(`${ROOT}use.once`), class: "acks-btn--roll" },
  });
}

/**
 * Ready a fixture that works once to work again.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onUseReady(_event, target) {
  const place = placeOf(this);
  if (place) await updateThingOn(place, idOf(target), { state: { used: null } });
}

/**
 * Take a trap, a table, a door or a hidden thing off what using a fixture does.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onUseRemove(_event, target) {
  const { what, effect = "" } = target.dataset;
  // What a use shows is held by the thing it shows, which is then behind nothing.
  if (what === "reveal") await change(this, effect.replace("thing:", ""), { field: "behind", value: "" });
  else await change(this, idOf(target), { field: what === "doors" ? "useDoorRemove" : "useSetRemove", value: effect });
}

/**
 * Add the door selected on the Walls layer to what using a fixture opens.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onUseDoor(_event, target) {
  const wall = selectedDoor();
  if (wall) await change(this, idOf(target), { field: "useDoorAdd", value: wall.id });
}

/**
 * Take the thing off the place, and every reveal that named it.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onRemove(_event, target) {
  const place = placeOf(this);
  const id = idOf(target);
  if (!place || !id) return;
  if (!(await removeThingFrom(place, id))) return;
  await reviseThingsOn(place, (list) => withoutReveals(list, `thing:${id}`));
  this.render();
}

/**
 * Take one tool off a layer.
 * @this {RailApp}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function onToolRemove(_event, target) {
  await change(this, idOf(target), { field: "toolRemove", layer: target.dataset.layer, value: target.dataset.uuid });
}
