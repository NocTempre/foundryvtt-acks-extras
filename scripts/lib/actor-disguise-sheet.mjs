// @ts-check
/* global foundry, game, Hooks, canvas */
/**
 * The sheet surface of a person's disguise (`actor-disguise.mjs` is the
 * writer): one section atop a sheet's tab, a chip in its title band, and the
 * band's name while a mask is worn. The character sheet (Notes) and the Full
 * Monster sheet (Description) both call this file and hold no disguise logic
 * of their own.
 *
 * - `disguiseSection(sheet)` is the sheet's context entry (`disguise`), null
 *   for a seat that may not update the actor (a worn mask also carries the
 *   `status` tag read from the mask's `made`, and a Judge's seat the `judge` row
 *   of Test an observer); `templates/lib/disguise-section.hbs` draws it from
 *   `@root.disguise`.
 * - `disguiseChip(actor, tab)` is the band chip, `bandIdentity(actor, editable)`
 *   the band's name and whether its input is live.
 * - `DISGUISE_ACTIONS` are the section's and the chip's `data-action` handlers,
 *   bound with `this` as the sheet; `DISGUISE_VIEW_ACTIONS` is the one that
 *   only navigates, which stays live on a sheet that cannot be edited.
 * - `bindDisguiseSection(sheet)` wires what actions cannot: the name field,
 *   the Who choice and the two actor drops (the person to impersonate, and a
 *   Judge's observer).
 *
 * The section's fields carry no `name`, so the sheet's form never submits
 * them; their changes stop at the section. What the user has typed, and the
 * observer a Judge dropped, is a draft kept per sheet window and survives a
 * re-render. Who may act is Foundry's own
 * rule (`actor.isOwner`); the art picker follows core's `FILES_BROWSE`.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { makeLoc } from "./util.mjs";
import { DISGUISE_KIND, disguiseOf, takeOffDisguise, wearDisguise } from "./actor-disguise.mjs";
import { askSeeThrough, makeDisguise, testObserver } from "./disguise-checks.mjs";
import { rollAction } from "./throw-dialog.mjs";
import { FOLLOWER_CARD_HOOK } from "./follower-card.mjs";
import { openFullSheet } from "./apps/follower-card-sheet.mjs";
import { notifyFault, notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/**
 * An actor sheet window, as the disguise section reads one.
 * @typedef {object} DisguiseSheet
 * @property {Actor.Stored} actor
 * @property {HTMLElement | undefined} element
 * @property {() => unknown} render
 * @property {boolean} [folded]
 * @property {(tab: string, group: string) => unknown} changeTab
 */

/** @typedef {import("./actor-disguise.mjs").MaskedActor} MaskedActor */

/** @typedef {{kind: "persona" | "individual", name: string, img: string, of: string | null, ofName: string}} Draft  What the unworn section holds. */

/** @typedef {{uuid: string, name: string}} Observer */

/** @typedef {{interactive?: boolean, bandChips: object[]}} CardContext  The Follower Card's context, as the chip reads it. */

const loc = makeLoc(LANG_PREFIX);

/**
 * This seat's user, or null before one exists.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * What a section holds before anything is typed.
 * @returns {Draft}
 */
const blankDraft = () => ({ kind: DISGUISE_KIND.persona, name: "", img: "", of: null, ofName: "" });

/**
 * One draft per sheet window, so two open copies never share what was typed.
 * @type {WeakMap<DisguiseSheet, Draft>}
 */
const drafts = new WeakMap();

/**
 * The sheet's draft, made on first use.
 * @param {DisguiseSheet} sheet
 * @returns {Draft}
 */
function draftOf(sheet) {
  let draft = drafts.get(sheet);
  if (!draft) {
    draft = blankDraft();
    drafts.set(sheet, draft);
  }
  return draft;
}

/**
 * Whether this seat's file picker is allowed: the art tile opens it only then.
 * @returns {boolean}
 */
const canBrowse = () => seatUser()?.can("FILES_BROWSE") === true;

/**
 * One observer per sheet window: the actor a Judge dropped, kept after a test.
 * @type {WeakMap<DisguiseSheet, Observer>}
 */
const observers = new WeakMap();

/**
 * The status tag of a worn mask, read from its `made` result: convinces,
 * unconvincing, or not made. A Make whose card was the Judges' secret reads
 * "made" on a seat that is not a Judge's, which holds the result back.
 * @param {NonNullable<ReturnType<typeof disguiseOf>>} mask
 * @returns {{label: string, hint: string}}
 */
function statusOf(mask) {
  const state = statusKey(mask);
  return { label: loc(`disguise.status.${state}`), hint: loc(`disguise.status.${state}Hint`) };
}

/**
 * The state word of a mask's `made` result.
 * @param {NonNullable<ReturnType<typeof disguiseOf>>} mask
 * @returns {"made" | "convinces" | "unconvincing" | "notMade"}
 */
function statusKey(mask) {
  if (mask.madeSecret === true && mask.made !== null && !seatUser()?.isGM) return "made";
  if (mask.made === true) return "convinces";
  return mask.made === false ? "unconvincing" : "notMade";
}

/**
 * The section's context: the worn face card, or the draft being typed. Null for
 * a seat that may not update the actor, so the template draws nothing.
 * @param {DisguiseSheet} sheet the actor sheet asking
 * @returns {object|null}
 */
export function disguiseSection(sheet) {
  const actor = sheet.actor;
  if (!actor.isOwner) return null;
  const mask = disguiseOf(actor);
  if (mask) {
    return {
      worn: true,
      status: statusOf(mask),
      face: { img: actor.img, name: actor.name, impersonating: mask.kind === DISGUISE_KIND.individual },
      judge: seatUser()?.isGM ? { observerName: observers.get(sheet)?.name ?? "" } : null,
    };
  }
  const draft = draftOf(sheet);
  return {
    worn: false,
    name: draft.name,
    img: draft.img,
    ofName: draft.ofName,
    canBrowse: canBrowse(),
    kinds: Object.values(DISGUISE_KIND).map((value) => ({ value, label: loc(`disguise.who.${value}`), checked: draft.kind === value })),
  };
}

/**
 * The band's chip for an owner seat: unlit it opens the section, lit (a mask
 * is worn, tone `on`) it names the apparent identity. `aria-pressed` rides in
 * the chip's raw attributes.
 * @param {MaskedActor} actor
 * @param {string} tab the tab that holds the section
 * @returns {{action: string, attrs: string, icon: string, tone: string, label: string, title: string}|null} a band chip, or null for a seat that may not update the actor
 */
export function disguiseChip(actor, tab) {
  if (!actor.isOwner) return null;
  const mask = disguiseOf(actor);
  const apparentName = mask?.apparent?.["name"];
  const name = typeof apparentName === "string" && apparentName ? apparentName : actor.name;
  return {
    action: "disguiseGo",
    attrs: `data-tab="${foundry.utils.escapeHTML(tab)}" aria-pressed="${mask ? "true" : "false"}"`,
    icon: "fa-solid fa-mask",
    tone: mask ? "on" : "",
    label: mask ? loc("disguise.chip.on", { name }) : loc("disguise.chip.off"),
    title: loc(mask ? "disguise.chip.onTitle" : "disguise.chip.offTitle"),
  };
}

/**
 * The band's name and whether its input takes writes. While a mask is worn an
 * owner seat reads the TRUE name and the input is disabled (a disabled input is
 * never submitted), so the sheet's form can write neither the true name over
 * the mask nor the mask over the truth. Every other seat keeps core's reading.
 * @param {MaskedActor} actor
 * @param {boolean} editable whether the sheet is editable
 * @returns {{name: string, editable: boolean}}
 */
export function bandIdentity(actor, editable) {
  const mask = actor.isOwner ? disguiseOf(actor) : null;
  const trueName = mask?.true["name"];
  return mask ? { name: typeof trueName === "string" ? trueName : actor.name, editable: false } : { name: actor.name, editable };
}

/**
 * Put the mask on from the draft. A blank name with no art writes nothing, and
 * raises no error. The draft is cleared before the write so the render it
 * causes shows no stale text, and restored if the write fails.
 * @this {DisguiseSheet}
 * @returns {Promise<void>}
 */
async function putOn() {
  const actor = this.actor;
  if (!actor.isOwner) return;
  const draft = draftOf(this);
  const name = draft.name.trim();
  if (!name && !draft.img) return;
  drafts.delete(this);
  try {
    await wearDisguise(actor, { kind: draft.kind, name, img: draft.img, of: draft.of });
  } catch (error) {
    drafts.set(this, draft);
    console.error(`${MODULE_ID} | disguise put on failed`, error);
    notifyFault("error", loc("disguise.failed"));
  }
}

/**
 * Lift the mask.
 * @this {DisguiseSheet}
 * @returns {Promise<void>}
 */
async function takeOff() {
  if (!this.actor.isOwner) return;
  try {
    await takeOffDisguise(this.actor);
  } catch (error) {
    console.error(`${MODULE_ID} | disguise take off failed`, error);
    notifyFault("error", loc("disguise.failed"));
  }
}

/**
 * Make the disguise: roll the Disguise throw and keep what it came to on the mask.
 * @this {DisguiseSheet}
 * @param {Event} event
 * @returns {Promise<void>}
 */
async function make(event) {
  if (!this.actor.isOwner) return;
  try {
    await makeDisguise(this.actor, { event });
  } catch (error) {
    console.error(`${MODULE_ID} | disguise make failed`, error);
    notifyFault("error", loc("disguise.failed"));
  }
}

/**
 * The observer a Test presses on: the actor dropped on the Judge row, else the
 * one controlled token whose actor is not the wearer. Null for none, for
 * several, and for a lone controlled token that is the wearer.
 * @param {DisguiseSheet} sheet
 * @returns {Promise<Actor.Stored | null>}
 */
async function observerOf(sheet) {
  const wearer = sheet.actor;
  const kept = observers.get(sheet);
  const dropped = kept ? await actorByUuid(kept.uuid) : null;
  if (dropped && dropped.uuid !== wearer.uuid) return dropped;
  const others = controlledActors().filter((actor) => actor.uuid !== wearer.uuid);
  return others.length === 1 ? (others[0] ?? null) : null;
}

/**
 * The saved actor a uuid names, or null where it names none or cannot be read.
 * @param {string} uuid
 * @returns {Promise<Actor.Stored | null>}
 */
async function actorByUuid(uuid) {
  const doc = await foundry.utils.fromUuid(uuid).catch(() => null);
  return doc instanceof foundry.documents.Actor ? /** @type {Actor.Stored} */ (doc) : null;
}

/**
 * The canvas's token layer, or null before the canvas is drawn.
 * @returns {typeof canvas.tokens | null | undefined}
 */
function tokenLayer() {
  return typeof canvas === "undefined" ? undefined : canvas.tokens;
}

/**
 * The actors of the tokens controlled on the canvas, none before it is drawn.
 * @returns {Actor.Stored[]}
 */
function controlledActors() {
  return (tokenLayer()?.controlled ?? []).flatMap((token) => (token.actor ? [/** @type {Actor.Stored} */ (token.actor)] : []));
}

/**
 * Test an observer: a Judge's throw to see through the mask, rolled out of the players' sight.
 * @this {DisguiseSheet}
 * @param {Event} event the press
 * @returns {Promise<void>}
 */
async function test(event) {
  if (!seatUser()?.isGM) return;
  const observer = await observerOf(this);
  if (!observer) {
    notifyGuidance("warn", loc("disguise.observer.pick"));
    return;
  }
  try {
    const edit = await askSeeThrough(this.actor, observer, event);
    if (edit) await testObserver(this.actor, observer, edit);
  } catch (error) {
    console.error(`${MODULE_ID} | disguise test failed`, error);
    notifyFault("error", loc("disguise.failed"));
  }
}

/**
 * The art tile: core's file picker for an image, for a seat that may browse files.
 * @this {DisguiseSheet}
 * @returns {void}
 */
function pickArt() {
  if (!this.actor.isOwner || !canBrowse()) return;
  const draft = draftOf(this);
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  void new FilePicker({
    type: "image",
    current: draft.img,
    callback: (path) => {
      draft.img = path || "";
      void this.render();
    },
  }).browse();
}

/**
 * Take a rendered sheet to the tab that holds the section and bring the section
 * into view. A sheet that is folded, or draws no section (a full sheet that is
 * not ours), is left as it is.
 * @param {DisguiseSheet | null | undefined} sheet  null where the actor's type has no full sheet
 * @param {string | undefined} tab
 * @returns {void}
 */
function showSection(sheet, tab) {
  const section = sheet?.element?.querySelector("[data-disguise]");
  if (!sheet || !section || sheet.folded || !tab) return;
  sheet.changeTab(tab, "primary");
  section.scrollIntoView({ block: "nearest" });
}

/**
 * The chip: change to the tab that holds the section, then bring the section into view.
 * @this {DisguiseSheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 * @returns {void}
 */
function goToSection(_event, target) {
  showSection(this, target.dataset["tab"]);
}

/** The tab that holds the section on the full sheet of each actor type that carries one. */
const SECTION_TAB = Object.freeze({ character: "notes", monster: "description" });

/**
 * The Disguise chip on the Follower Card's title band, registered through
 * `FOLLOWER_CARD_HOOK`. It is the sheet's chip (`disguiseChip`: same label,
 * title, lit tone and `aria-pressed`) for an owner seat on the card's own
 * render. Pressing it opens, or raises, the actor's full sheet and takes that
 * sheet to the Disguise section, as the sheet's own chip does.
 * @returns {void}
 */
export function installFollowerCardDisguiseChip() {
  Hooks.on(FOLLOWER_CARD_HOOK, (/** @type {Actor.Implementation} */ actor, /** @type {CardContext} */ ctx) => {
    const tab = sectionTabOf(actor.type);
    const chip = ctx.interactive && tab ? disguiseChip(actor, tab) : null;
    if (!chip) return;
    ctx.bandChips.push({
      ...chip,
      id: "disguise",
      onPress: async () => {
        try {
          /** @type {unknown} */
          const full = await openFullSheet(actor);
          showSection(/** @type {DisguiseSheet | null} */ (full), tab);
        } catch (error) {
          console.error(`${MODULE_ID} | disguise chip could not open the full sheet`, error);
        }
      },
    });
  });
}

/**
 * The tab that holds the section on a type of full sheet, or undefined for a type with none.
 * @param {string} type an actor type
 * @returns {string | undefined}
 */
function sectionTabOf(type) {
  return type === "character" || type === "monster" ? SECTION_TAB[type] : undefined;
}

/** The handlers the section's and the chip's `data-action`s name, bound with `this` as the sheet. */
export const DISGUISE_ACTIONS = Object.freeze({ disguiseGo: goToSection, disguisePut: putOn, disguiseTakeOff: takeOff, disguiseMake: rollAction(make), disguiseTest: rollAction(test), disguiseArt: pickArt });

/** The action that only navigates, for a sheet's `VIEW_ACTIONS`. */
export const DISGUISE_VIEW_ACTIONS = Object.freeze(["disguiseGo"]);

/**
 * The actor a drop carries, or null for anything else or for the sheet's own actor.
 * @param {DisguiseSheet} sheet
 * @param {DragEvent} event
 * @returns {Promise<Actor.Implementation | null>}
 */
async function droppedActor(sheet, event) {
  /** @type {unknown} */
  let data;
  try {
    data = JSON.parse(event.dataTransfer?.getData("text/plain") ?? "");
  } catch {
    return null;
  }
  if (!isRecord(data) || data["type"] !== "Actor") return null;
  const dropped = await foundry.utils.getDocumentClass("Actor").fromDropData(/** @type {Actor.DropData} */ (data));
  return dropped && dropped.uuid !== sheet.actor.uuid ? dropped : null;
}

/**
 * A dropped actor sets the draft to that real person: kind individual, its
 * name and portrait, its uuid remembered as `of`. Anything else dropped on the
 * zone is ignored; the drop never reaches the sheet's own (which would hire it).
 * @param {DisguiseSheet} sheet
 * @param {DragEvent} event
 * @returns {Promise<void>}
 */
async function takeDrop(sheet, event) {
  const dropped = await droppedActor(sheet, event);
  if (!dropped) return;
  Object.assign(draftOf(sheet), { kind: DISGUISE_KIND.individual, name: dropped.name, img: dropped.img ?? "", of: dropped.uuid, ofName: dropped.name });
  void sheet.render();
}

/**
 * A dropped actor becomes the Judge row's observer, the wearer refused.
 * @param {DisguiseSheet} sheet
 * @param {DragEvent} event
 * @returns {Promise<void>}
 */
async function takeObserver(sheet, event) {
  const dropped = await droppedActor(sheet, event);
  if (!dropped?.uuid || !seatUser()?.isGM) return;
  observers.set(sheet, { uuid: dropped.uuid, name: dropped.name });
  void sheet.render();
}

/**
 * Make a zone take an actor drop: the drop is stopped before the sheet's own handler, and `take` runs on it.
 * @param {Element} zone
 * @param {DisguiseSheet} sheet
 * @param {(sheet: DisguiseSheet, event: DragEvent) => Promise<void>} take
 * @returns {void}
 */
function bindDrop(zone, sheet, take) {
  /** @param {boolean} on */
  const over = (on) => zone.classList.toggle("is-over", on);
  zone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    over(true);
  });
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
  });
  zone.addEventListener("dragleave", () => {
    over(false);
  });
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    over(false);
    take(sheet, /** @type {DragEvent} */ (event)).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | disguise drop failed`, error);
    });
  });
}

/**
 * Is this node an element? Tells one across windows, where `instanceof` fails.
 * @param {Node | null | undefined} node
 * @returns {node is HTMLElement}
 */
const isElement = (node) => node?.nodeType === 1;

/**
 * Is this element an input?
 * @param {Element} el
 * @returns {el is HTMLInputElement}
 */
const isInput = (el) => el.matches("input");

/**
 * The kind a Who radio's value names; a value that names neither is a persona.
 * @param {string} value
 * @returns {"persona" | "individual"}
 */
const kindOf = (value) => (value === DISGUISE_KIND.individual ? DISGUISE_KIND.individual : DISGUISE_KIND.persona);

/**
 * Wire the section after a render: its changes stop here, the name and the Who
 * choice write the draft, and each drop zone (the unworn form's, the Judge
 * row's) takes an actor. A re-render
 * replaces the elements, so each is wired once.
 * @param {DisguiseSheet} sheet
 * @returns {void}
 */
export function bindDisguiseSection(sheet) {
  const section = sheet.element?.querySelector("[data-disguise]");
  if (!isElement(section) || section.dataset["wired"]) return;
  section.dataset["wired"] = "1";
  const draft = () => draftOf(sheet);
  section.addEventListener("change", (event) => {
    event.stopPropagation();
  });
  section.querySelector("[data-disguise-name]")?.addEventListener("input", (event) => {
    draft().name = /** @type {HTMLInputElement} */ (event.target).value;
  });
  for (const radio of section.querySelectorAll("[data-disguise-kind]")) {
    radio.addEventListener("change", () => {
      if (isInput(radio) && radio.checked) draft().kind = kindOf(radio.value);
    });
  }
  const zone = section.querySelector("[data-disguise-drop]");
  if (zone) bindDrop(zone, sheet, takeDrop);
  const observer = section.querySelector("[data-disguise-observer]");
  if (observer) bindDrop(observer, sheet, takeObserver);
}
