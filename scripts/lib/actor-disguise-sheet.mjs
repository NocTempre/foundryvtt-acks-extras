/* global foundry, game, ui, Hooks, canvas */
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
import { makeDisguise, testObserver } from "./disguise-checks.mjs";
import { FOLLOWER_CARD_HOOK } from "./follower-card.mjs";
import { openFullSheet } from "./apps/follower-card-sheet.mjs";
import { notifyFault, notifyGuidance } from "./notify.mjs";

const loc = makeLoc(LANG_PREFIX);

/** What a section holds before anything is typed. */
const blankDraft = () => ({ kind: DISGUISE_KIND.persona, name: "", img: "", of: null, ofName: "" });

/** One draft per sheet window, so two open copies never share what was typed. */
const drafts = new WeakMap();

/** The sheet's draft, made on first use. */
function draftOf(sheet) {
  if (!drafts.has(sheet)) drafts.set(sheet, blankDraft());
  return drafts.get(sheet);
}

/** Whether this seat's file picker is allowed: the art tile opens it only then. */
const canBrowse = () => !!game.user?.can?.("FILES_BROWSE");

/** One observer per sheet window: the actor a Judge dropped, kept after a test. */
const observers = new WeakMap();

/**
 * The status tag of a worn mask, read from its `made` result: convinces,
 * unconvincing, or not made. A Make whose card was the Judges' secret reads
 * "made" on a seat that is not a Judge's, which holds the result back.
 */
function statusOf(mask) {
  const held = mask.madeSecret === true && mask.made != null && !game.user?.isGM;
  const state = held ? "made" : mask.made === true ? "convinces" : mask.made === false ? "unconvincing" : "notMade";
  return { label: loc(`disguise.status.${state}`), hint: loc(`disguise.status.${state}Hint`) };
}

/**
 * The section's context: the worn face card, or the draft being typed. Null for
 * a seat that may not update the actor, so the template draws nothing.
 * @param {ApplicationV2} sheet the actor sheet asking
 * @returns {object|null}
 */
export function disguiseSection(sheet) {
  const actor = sheet?.actor;
  if (!actor?.isOwner) return null;
  const mask = disguiseOf(actor);
  if (mask) {
    return {
      worn: true,
      status: statusOf(mask),
      face: { img: actor.img, name: actor.name, impersonating: mask.kind === DISGUISE_KIND.individual },
      judge: game.user?.isGM ? { observerName: observers.get(sheet)?.name ?? "" } : null,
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
 * @param {Actor} actor
 * @param {string} tab the tab that holds the section
 * @returns {object|null} a band chip, or null for a seat that may not update the actor
 */
export function disguiseChip(actor, tab) {
  if (!actor?.isOwner) return null;
  const mask = disguiseOf(actor);
  const name = mask ? mask.apparent?.name || actor.name : "";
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
 * @param {Actor} actor
 * @param {boolean} editable whether the sheet is editable
 * @returns {{name: string, editable: boolean}}
 */
export function bandIdentity(actor, editable) {
  const mask = actor?.isOwner ? disguiseOf(actor) : null;
  return mask ? { name: mask.true?.name ?? actor.name, editable: false } : { name: actor.name, editable };
}

/**
 * Put the mask on from the draft. A blank name with no art writes nothing, and
 * raises no error. The draft is cleared before the write so the render it
 * causes shows no stale text, and restored if the write fails.
 */
async function putOn() {
  const actor = this.actor;
  if (!actor?.isOwner) return;
  const draft = draftOf(this);
  const name = draft.name.trim();
  if (!name && !draft.img) return;
  drafts.delete(this);
  try {
    await wearDisguise(actor, { kind: draft.kind, name, img: draft.img, of: draft.of });
  } catch (err) {
    drafts.set(this, draft);
    console.error(`${MODULE_ID} | disguise put on failed`, err);
    notifyFault("error", loc("disguise.failed"));
  }
}

/** Lift the mask. */
async function takeOff() {
  if (!this.actor?.isOwner) return;
  try {
    await takeOffDisguise(this.actor);
  } catch (err) {
    console.error(`${MODULE_ID} | disguise take off failed`, err);
    notifyFault("error", loc("disguise.failed"));
  }
}

/** Make the disguise: roll the Disguise throw and keep what it came to on the mask. */
async function make(event) {
  if (!this.actor?.isOwner) return;
  try {
    await makeDisguise(this.actor, { event });
  } catch (err) {
    console.error(`${MODULE_ID} | disguise make failed`, err);
    notifyFault("error", loc("disguise.failed"));
  }
}

/**
 * The observer a Test presses on: the actor dropped on the Judge row, else the
 * one controlled token whose actor is not the wearer. Null for none, for
 * several, and for a lone controlled token that is the wearer.
 */
async function observerOf(sheet) {
  const wearer = sheet.actor;
  const kept = observers.get(sheet);
  const dropped = kept ? await foundry.utils.fromUuid(kept.uuid).catch(() => null) : null;
  if (dropped && dropped.uuid !== wearer.uuid) return dropped;
  const others = (canvas?.tokens?.controlled ?? []).map((token) => token.actor).filter((actor) => actor && actor.uuid !== wearer.uuid);
  return others.length === 1 ? others[0] : null;
}

/** Test an observer: a Judge's throw to see through the mask, rolled out of the players' sight. */
async function test() {
  if (!game.user?.isGM || !this.actor) return;
  const observer = await observerOf(this);
  if (!observer) {
    notifyGuidance("warn", loc("disguise.observer.pick"));
    return;
  }
  try {
    await testObserver(this.actor, observer);
  } catch (err) {
    console.error(`${MODULE_ID} | disguise test failed`, err);
    notifyFault("error", loc("disguise.failed"));
  }
}

/** The art tile: core's file picker for an image, for a seat that may browse files. */
function pickArt() {
  if (!this.actor?.isOwner || !canBrowse()) return;
  const draft = draftOf(this);
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  new FilePicker({
    type: "image",
    current: draft.img,
    callback: (path) => {
      draft.img = path || "";
      this.render();
    },
  }).browse();
}

/**
 * Take a rendered sheet to the tab that holds the section and bring the section
 * into view. A sheet that is folded, or draws no section (a full sheet that is
 * not ours), is left as it is.
 */
function showSection(sheet, tab) {
  const section = sheet?.element?.querySelector("[data-disguise]");
  if (!section || sheet.folded || !tab) return;
  sheet.changeTab(tab, "primary");
  section.scrollIntoView({ block: "nearest" });
}

/** The chip: change to the tab that holds the section, then bring the section into view. */
function goToSection(event, target) {
  showSection(this, target.dataset.tab);
}

/** The tab that holds the section on the full sheet of each actor type that carries one. */
const SECTION_TAB = Object.freeze({ character: "notes", monster: "description" });

/**
 * The Disguise chip on the Follower Card's title band, registered through
 * `FOLLOWER_CARD_HOOK`. It is the sheet's chip (`disguiseChip`: same label,
 * title, lit tone and `aria-pressed`) for an owner seat on the card's own
 * render. Pressing it opens, or raises, the actor's full sheet and takes that
 * sheet to the Disguise section, as the sheet's own chip does.
 */
export function installFollowerCardDisguiseChip() {
  Hooks.on(FOLLOWER_CARD_HOOK, (actor, ctx) => {
    const tab = SECTION_TAB[actor?.type];
    const chip = ctx.interactive && tab ? disguiseChip(actor, tab) : null;
    if (!chip) return;
    ctx.bandChips.push({
      ...chip,
      id: "disguise",
      onPress: async () => {
        try {
          showSection(await openFullSheet(actor), tab);
        } catch (err) {
          console.error(`${MODULE_ID} | disguise chip could not open the full sheet`, err);
        }
      },
    });
  });
}

/** The handlers the section's and the chip's `data-action`s name, bound with `this` as the sheet. */
export const DISGUISE_ACTIONS = Object.freeze({ disguiseGo: goToSection, disguisePut: putOn, disguiseTakeOff: takeOff, disguiseMake: make, disguiseTest: test, disguiseArt: pickArt });

/** The action that only navigates, for a sheet's `VIEW_ACTIONS`. */
export const DISGUISE_VIEW_ACTIONS = Object.freeze(["disguiseGo"]);

/** The actor a drop carries, or null for anything else or for the sheet's own actor. */
async function droppedActor(sheet, event) {
  let data = null;
  try {
    data = JSON.parse(event.dataTransfer.getData("text/plain"));
  } catch {
    return null;
  }
  if (data?.type !== "Actor") return null;
  const dropped = await foundry.utils.getDocumentClass("Actor").fromDropData(data);
  return dropped && dropped.uuid !== sheet.actor.uuid ? dropped : null;
}

/**
 * A dropped actor sets the draft to that real person: kind individual, its
 * name and portrait, its uuid remembered as `of`. Anything else dropped on the
 * zone is ignored; the drop never reaches the sheet's own (which would hire it).
 */
async function takeDrop(sheet, event) {
  const dropped = await droppedActor(sheet, event);
  if (!dropped) return;
  Object.assign(draftOf(sheet), { kind: DISGUISE_KIND.individual, name: dropped.name, img: dropped.img ?? "", of: dropped.uuid, ofName: dropped.name });
  sheet.render();
}

/** A dropped actor becomes the Judge row's observer, the wearer refused. */
async function takeObserver(sheet, event) {
  const dropped = await droppedActor(sheet, event);
  if (!dropped || !game.user?.isGM) return;
  observers.set(sheet, { uuid: dropped.uuid, name: dropped.name });
  sheet.render();
}

/** Make a zone take an actor drop: the drop is stopped before the sheet's own handler, and `take` runs on it. */
function bindDrop(zone, sheet, take) {
  const over = (on) => zone.classList.toggle("is-over", on);
  zone.addEventListener("dragenter", (event) => {
    event.preventDefault();
    over(true);
  });
  zone.addEventListener("dragover", (event) => event.preventDefault());
  zone.addEventListener("dragleave", () => over(false));
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    event.stopPropagation();
    over(false);
    take(sheet, event).catch((err) => console.error(`${MODULE_ID} | disguise drop failed`, err));
  });
}

/**
 * Wire the section after a render: its changes stop here, the name and the Who
 * choice write the draft, and each drop zone (the unworn form's, the Judge
 * row's) takes an actor. A re-render
 * replaces the elements, so each is wired once.
 * @param {ApplicationV2} sheet
 */
export function bindDisguiseSection(sheet) {
  const section = sheet.element?.querySelector("[data-disguise]");
  if (!section || section.dataset.wired) return;
  section.dataset.wired = "1";
  const draft = () => draftOf(sheet);
  section.addEventListener("change", (event) => event.stopPropagation());
  section.querySelector("[data-disguise-name]")?.addEventListener("input", (event) => {
    draft().name = event.target.value;
  });
  for (const radio of section.querySelectorAll("[data-disguise-kind]")) {
    radio.addEventListener("change", () => {
      if (radio.checked) draft().kind = radio.value;
    });
  }
  const zone = section.querySelector("[data-disguise-drop]");
  if (zone) bindDrop(zone, sheet, takeDrop);
  const observer = section.querySelector("[data-disguise-observer]");
  if (observer) bindDrop(observer, sheet, takeObserver);
}
