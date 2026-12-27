// @ts-check
/* global game */
/**
 * The pages of a place a fire goes through: the fire, whom the town blames, the
 * rebuilding, and the Judge's page of what caused it, which in edit mode is
 * what sets it all up. The Judge's other pages are `secret-pages.mjs`'s. A place
 * shows them itself, and a faction those of the place it is seated at.
 */
import { WORKERS, dayOf, laborOf } from "../../domains/site-logic.mjs";
import { siteSet, siteTables, workerName } from "../../domains/site.mjs";
import { isStructure } from "../../domains/structures.mjs";
import { pickEmployer } from "../../henchmen/apps/recruit-dialog.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { askPicture } from "../../lib/ask.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { gpLabel, gpText } from "../../lib/figure-text.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { artOf, loadArt, ownPicture } from "../../lib/scene-art.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, escape as esc, numOrNull } from "../../lib/util.mjs";
import { dateLabel, secondsPerDay } from "../../lib/world-time.mjs";
import { blameAnew, burn, causeAnew, dueText, isShut, meetFire, reopen, spare, writeBlame, writeCause } from "../fire/acts.mjs";
import { STAGES, accused, accusedName, choose, chosen, sidesOf, stageOf } from "../fire/choices.mjs";
import { askDeed, pressOut, pressThrow } from "../fire/cards.mjs";
import { FIRE, HOW, VIEWS } from "../fire/fields.mjs";
import { mayCatch } from "../fire/logic.mjs";
import { buyTimber, daysToOpen, hire, hireFigures, hirePrice, isOwn, opensText, setDaysLeft, workNow, writeCost } from "../fire/rebuild.mjs";
import { lastFire, loc, storedFire, writeFire } from "../fire/store.mjs";
import { faceOf } from "../menus.mjs";
import { SECRET_BOARDS, SECRET_FIELDS, SECRET_PRESSES, SECRET_TABS, isPerson, listOf, openEnd, people, secretSockets, secretsView } from "./secret-pages.mjs";

/** @typedef {import("../fire/fields.mjs").FirePlace} FirePlace */
/** @typedef {import("../fire/fields.mjs").Fire} Fire */
/** @typedef {import("../../domains/site-logic.mjs").Worker} Worker */
/** @typedef {import("../../domains/site-logic.mjs").CrewRow} CrewRow */
/** @typedef {import("../../lib/document-socket.mjs").Linked} Linked */
/** @typedef {{actor: FirePlace, element: HTMLElement, editing: boolean, window?: object}} Sheet */
/** @typedef {(name: string) => string | null} ValueOf */

/** The tabs of a place's menus, which a fire shuts, and of the pages that stand in their stead. */
const HOUSE_TABS = Object.freeze(["carousing", "lodging", "fire", "blame", "rebuilding"]);
/** The tabs a place may show of its menus, its fire and the Judge's own pages. */
export const PLACE_TABS = Object.freeze([...HOUSE_TABS, ...SECRET_TABS]);

/** The controls of these pages and of the menus that a seat acts through without owning the sheet; each asks a Judge's seat, which checks whose it is. */
export const HOUSE_CONTROLS = '.acks-extras-menu input[type="radio"], [data-action="carouse"], [data-action="payOffer"], [data-action="fireChoose"], [data-action="fireHire"], [data-action="fireTimber"]';

/**
 * What each side may do now, and what it chose.
 * @param {Fire} fire
 */
function sidesView(fire) {
  const judge = game.user.isGM;
  const stage = stageOf(fire);
  if (!stage) return [];
  const row = lastFire(fire);
  const name = accused(row);
  return sidesOf(game.user).map((side) => {
    const made = chosen(fire, side.uuid, stage);
    return {
      ask: loc("ask", { party: side.name }),
      asking: loc("asking", { party: side.name }),
      acts: (STAGES[stage] ?? []).map((act) => ({
        act, stage, side: side.uuid,
        label: loc(`act.${act}`, { name }),
        on: made?.act === act,
        locked: made !== null,
        tip: made ? loc(judge ? "chosenJudgeTip" : "chosenTip") : (judge && loc("deedTip")) || "",
      })),
    };
  });
}

/** What one row of workers is drawn as. */
const crewRow = (/** @type {CrewRow} */ row, /** @type {number} */ builds) => {
  const own = isOwn(row);
  const { until = null } = row;
  const chip = { text: loc("perDay", { gp: gpText(builds) }), tip: loc("perDayTip") };
  return {
    uuid: "", locked: true, kind: "crew",
    glyph: own ? "fa-people-group" : "fa-hammer",
    name: own ? loc("own") : loc("hiredRow", { n: gpText(row.count), worker: workerName(row.worker) }),
    caption: until === null ? "" : loc("hiredTip", { date: dateLabel(until * secondsPerDay()) }),
    // What the house's own people do in a day would tell a player what the whole costs.
    chips: own && !game.user.isGM ? [] : [chip],
  };
};

/**
 * The page of the rebuilding: who works on it, and for a Judge how long is left.
 * @param {FirePlace} place
 */
function rebuildingView(place) {
  const judge = game.user.isGM;
  const work = workNow(place);
  const tables = siteTables();
  const rows = (work?.crew ?? []).filter(({ count }) => count > 0).map((row) => crewRow(row, dayOf({ .../** @type {import("../../domains/site-logic.mjs").Work} */ (work), crew: [row] }, tables).hands));
  if (work?.bought) rows.push({ uuid: "", locked: true, kind: "timber", glyph: "fa-tree", name: loc("timber"), caption: "", chips: [{ text: loc("timberGp", { gp: gpLabel(work.bought) }), tip: loc("timberTip") }] });
  // Without a project the weeks alone count, and the house's own people are all there is.
  if (!work) rows.push({ uuid: "", locked: true, kind: "crew", glyph: "fa-people-group", name: loc("own"), caption: "", chips: [] });
  const labor = work && laborOf(work, tables);
  const date = opensText(place);
  const sides = sidesOf(game.user);
  return {
    ask: sides.length === 1 ? loc("ask", { party: sides[0]?.name }) : loc("askAll"),
    cite: loc("buildCite"),
    locked: !work,
    lockedTip: work ? "" : loc(judge ? "noCostJudge" : "noCost"),
    crew: { key: "fireCrew", legend: loc("atWork"), icon: "fa-trowel-bricks", rows, empty: !rows.length, emptyText: loc("nobodyWorks") },
    judge: judge && {
      days: daysToOpen(place) ?? "",
      opens: date ? loc("opensDay", { date }) : loc("opensUnknown"),
      built: work && labor !== null ? loc("built", { done: gpText(Math.round(work.done)), labor: gpText(Math.round(labor)) }) : "",
    },
  };
}

/**
 * The page of who is blamed.
 * @param {Fire} fire
 * @param {boolean} editing
 */
function blameView(fire, editing) {
  const row = lastFire(fire);
  const whoUuid = row?.whoUuid ?? "";
  const known = accusedName(row);
  const name = [known, row?.blame].find(Boolean) ?? "";
  const view = row?.view ?? "";
  return {
    name,
    face: known ? faceOf(whoUuid).img : "",
    says: name && view ? loc(`calls.${view}`, { name: accused(row) }) : "",
    views: name ? { label: loc("viewOf", { name: accused(row) }), rows: VIEWS.map((key) => ({ key, label: loc(`view.${key}`), on: key === view })) } : null,
    edit: editing && { blame: row?.blame ?? "", who: socketView({ key: "fire.who", icon: "fa-user", legend: loc("blameWho"), hint: loc("blameDrop"), listed: true, uuid: whoUuid }) },
  };
}

/** @type {Record<string, {field: "causeUuid" | "blameUuid" | "buildingUuid", icon: string, legend: string, hint: string, takes: (doc: Linked) => boolean, choices: () => import("../../lib/document-socket.mjs").Choice[]}>} What the Cause page links. */
const SOCKETS = {
  "fire.cause": { field: "causeUuid", icon: "fa-table-list", legend: "causeTable", hint: "dropTable", takes: isRollTable, choices: () => listOf(game.tables) },
  "fire.blame": { field: "blameUuid", icon: "fa-table-list", legend: "blameTable", hint: "dropTable", takes: isRollTable, choices: () => listOf(game.tables) },
  "fire.building": { field: "buildingUuid", icon: "fa-house", legend: "building", hint: "dropBuilding", takes: (doc) => isStructure(/** @type {{type?: string}} */ (doc)), choices: () => listOf(game.items.filter(isStructure)) },
};

/** @type {Record<string, string>} What a fire's state is called. */
const STATE_WORDS = { [FIRE.burning]: "burns", [FIRE.rebuilding]: "rebuilding" };

/** The document that shows what caused a fire, or null. */
const shown = (/** @type {import("../fire/fields.mjs").FireRow | null} */ row) => /** @type {{name: string, img?: string | null} | null} */ (docOf(row?.whatUuid ?? ""));

/**
 * The Judge's page of what caused the last fire and those before it, and of what sets them up.
 * @param {FirePlace} place
 * @param {Fire} fire
 * @param {boolean} editing whether what sets it up is shown
 */
const causeView = (place, fire, editing) => {
  const [cause, blame, building] = Object.entries(SOCKETS).map(([key, { field, icon, legend, hint }]) => socketView({ key, icon, legend: loc(legend), hint: loc(hint), listed: true, uuid: fire[field] ?? "" }));
  return {
    editing, tables: [cause, blame], building,
    pictured: shown(lastFire(fire))?.img ?? "",
    mayRoll: fire.fires.length > 0 && Boolean(fire.causeUuid),
    fires: fire.fires.map((row) => ({ day: row.at === null ? "" : dateLabel(row.at), cause: row.cause, blame: accusedName(row) || row.blame })).reverse(),
    last: fire.fires.length ? { cause: lastFire(fire)?.cause ?? "", what: socketView({ key: "fire.what", icon: "fa-image", legend: loc("what"), hint: loc("dropWhat"), uuid: lastFire(fire)?.whatUuid ?? "" }) } : null,
    now: loc(STATE_WORDS[fire.state] ?? "spared"), burning: fire.state === FIRE.burning,
    roll: fire.roll, on: fire.on, weeks: fire.weeks, cost: fire.cost, img: fire.img,
    due: fire.due ? dueText(place) : "",
    standing: fire.state === FIRE.standing,
    mayThrow: mayCatch(fire),
  };
};

/** Whether a place has anything of a fire for a Judge to act on. */
const mayBurn = (/** @type {Fire} */ { state, due, roll, causeUuid, blameUuid, fires }) => Boolean(state || due || roll || causeUuid || blameUuid || fires.length);

/**
 * The tab to stand on, where a fire has shut the open one or has opened the menus again.
 * @param {string} open
 * @param {{has: (id: string) => boolean} | undefined} present
 */
export const houseTab = (open, present) => (HOUSE_TABS.includes(open) && !present?.has(open) ? HOUSE_TABS.find((id) => present?.has(id)) ?? open : open);

/** The tabs of a place's menus and fire that this seat gets now, none where there is no place. */
export const houseTabs = (/** @type {{fire: ReturnType<typeof fireView>, carousing: unknown, lodging: unknown} | null} */ house) => new Set([...house?.fire.tabs ?? []].filter((id) => (id === "carousing" || id === "lodging" ? Boolean(house?.[id]) : true)));

/** Load what `fireView` reads. */
export const loadFire = () => Promise.all([siteSet.load(), loadArt()]);

/**
 * What a place's fire pages draw for this seat, and which tabs the state of the place calls for.
 * @param {Sheet} sheet
 */
export function fireView(sheet) {
  const place = sheet.actor;
  const fire = storedFire(place);
  const judge = game.user.isGM;
  const editing = judge && sheet.editing;
  const down = fire.state !== FIRE.standing;
  const sides = sidesView(fire);
  const secrets = secretsView(/** @type {never} */ (sheet));
  const tabs = new Set([
    ...(isShut(place) ? [] : ["carousing", "lodging"]),
    ...(fire.state === FIRE.burning ? ["fire"] : []),
    ...(fire.state === FIRE.rebuilding ? ["blame", "rebuilding"] : []),
    ...(judge && (editing || mayBurn(fire)) ? ["cause"] : []),
    ...secrets.tabs,
  ]);
  const own = ownPicture(/** @type {never} */ (place));
  return {
    tabs, judge, sides, down, secrets,
    noSides: loc(judge ? "noSide" : "noSideOwn"),
    img: [fire.img, artOf("scene-fire"), own].find(Boolean) ?? "",
    cause: judge ? lastFire(fire)?.cause ?? "" : "",
    blame: fire.state === FIRE.rebuilding ? blameView(fire, editing) : null,
    rebuilding: fire.state === FIRE.rebuilding ? rebuildingView(place) : null,
    setup: judge ? causeView(place, fire, editing) : null,
  };
}

/* ------------------------- the presses ------------------------- */

/** @param {{ok: boolean, reason?: string}} answer */
function say({ ok, reason = "gone" }) {
  if (!ok && reason !== "relay") notifyGuidance("warn", loc(`refused.${reason}`));
}

const isLocked = (/** @type {HTMLElement} */ target) => target.getAttribute("aria-disabled") === "true";

/**
 * Choose for a side; a Judge's right click opens the deed it is worth, and chooses anew.
 * @this {Sheet}
 * @param {Event} event
 * @param {HTMLElement} target
 */
async function pressChoose(event, target) {
  const { side = "", stage = "", act = "" } = target.dataset;
  const board = asksBoard(event) && game.user.isGM;
  if (isLocked(target) && !board) {
    notifyGuidance("warn", loc("refused.chosen"));
    return;
  }
  const ask = { placeUuid: this.actor.uuid, subject: side, stage, act };
  if (board) await askDeed(this.actor, ask);
  else say(await choose(ask));
}

const numberField = (/** @type {string} */ name, /** @type {string} */ label, /** @type {string | number} */ value = "") => `<div class="form-group"><label>${esc(label)}</label><div class="form-fields"><input type="number" name="${name}" min="0" step="any" value="${esc(value)}"></div></div>`;

/**
 * Who pays, a character of this seat.
 * @returns {Promise<Actor.Stored | null>}
 */
async function payer() {
  if (!actingActors().length) notifyGuidance("warn", loc("noSideOwn"));
  /** @type {unknown} */
  const picked = await pickEmployer(null, { title: loc("hireWho"), label: loc("hireWho") });
  return /** @type {Actor.Stored | null} */ (picked);
}

/** @type {(target: HTMLElement) => boolean} Say why a press on the rebuilding is locked. */
function stopped(target) {
  if (!isLocked(target)) return false;
  notifyGuidance("warn", loc(game.user.isGM ? "noCostJudge" : "noCost"));
  return true;
}

/** @param {ValueOf} valueOf */
const readHire = (valueOf) => ({
  worker: /** @type {Worker} */ (valueOf("worker") ?? ""),
  count: Math.trunc(numOrNull(valueOf("count")) ?? 0),
  days: Math.trunc(numOrNull(valueOf("days")) ?? 0),
  ...(game.user.isGM ? { rate: numOrNull(valueOf("rate")), wage: numOrNull(valueOf("wage")) } : {}),
});

/**
 * Hire workers for the rebuilding, their price shown as it is typed.
 * @this {Sheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function pressHire(_event, target) {
  if (stopped(target)) return;
  const judge = game.user.isGM;
  const known = WORKERS.filter((worker) => worker !== WORKERS[0] && hireFigures({ worker }).rate !== null && hireFigures({ worker }).wage !== null);
  if (!known.length && !judge) {
    notifyGuidance("warn", loc("hireNoWages"));
    return;
  }
  const actor = await payer();
  if (!actor) return;
  const workers = known.length ? known : WORKERS.slice(1);
  const said = /** @type {ReturnType<typeof readHire> | null} */ (await askBoard({
    title: loc("hireTitle"),
    content: [
      known.length ? "" : `<p>${esc(loc("hireNoWages"))}</p>`,
      fieldHtml({ name: "worker", label: loc("worker"), kind: "select", options: workers.map((value) => ({ value, label: workerName(value) })) }),
      fieldHtml({ name: "count", label: loc("count") }),
      fieldHtml({ name: "days", label: loc("days") }),
      ...(judge ? [numberField("rate", loc("rate")), numberField("wage", loc("wage"))] : []),
      '<p data-hire-price aria-live="polite"></p>',
    ].join(""),
    read: readHire,
    render: (_shown, { element }) => {
      const form = element.querySelector("form");
      const line = element.querySelector("[data-hire-price]");
      if (!form || !line) return;
      const draw = () => {
        const typed = new FormData(form);
        const row = readHire((name) => /** @type {string | null} */ (typed.get(name)));
        const page = hireFigures({ worker: row.worker });
        for (const name of /** @type {const} */ (["rate", "wage"])) form.querySelector(`[name="${name}"]`)?.setAttribute("placeholder", page[name] === null ? "" : gpText(page[name]));
        const price = hirePrice(hireFigures(row).wage, row.count, row.days);
        line.textContent = price !== null && row.count && row.days ? loc("hirePrice", { gp: gpLabel(price) }) : loc("hireBlank");
      };
      form.addEventListener("input", draw);
      draw();
    },
    once: { icon: "fa-solid fa-coins", label: loc("hirePay") },
    cancel: true,
  }));
  if (said) say(await hire({ placeUuid: this.actor.uuid, actorUuid: actor.uuid, ...said }));
}

/**
 * Buy timber for the rebuilding.
 * @this {Sheet}
 * @param {Event} _event
 * @param {HTMLElement} target
 */
async function pressTimber(_event, target) {
  if (stopped(target)) return;
  const actor = await payer();
  if (!actor) return;
  const gp = await askBoard({
    title: loc("buyTitle"),
    content: numberField("gp", loc("buyGp")),
    read: (/** @type {ValueOf} */ valueOf) => numOrNull(valueOf("gp")) ?? 0,
    once: { icon: "fa-solid fa-coins", label: loc("buyPay") },
    cancel: true,
  });
  if (gp !== null) say(await buyTimber({ placeUuid: this.actor.uuid, actorUuid: actor.uuid, gp }));
}

/**
 * A press for a Judge's seat.
 * @param {(place: FirePlace, event: Event, target: HTMLElement) => unknown} act
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const judges = (act) => async function judged(event, target) {
  if (game.user.isGM) await act(this.actor, event, target);
};

/** @type {(handler: (this: Sheet, event: Event, target: HTMLElement) => unknown) => {handler: (this: Sheet, event: Event, target: HTMLElement) => unknown, buttons: number[]}} */
const either = (handler) => rollAction(handler);

/**
 * Roll again what caused the last fire; a right click opens it to be typed.
 * @param {FirePlace} place
 * @param {Event} event
 */
async function pressCause(place, event) {
  if (!asksBoard(event)) {
    await causeAnew(place);
    return;
  }
  const cause = await askBoard({
    title: loc("cause"),
    content: fieldHtml({ name: "cause", label: loc("cause"), kind: "text", value: lastFire(storedFire(place))?.cause ?? "" }),
    read: (/** @type {ValueOf} */ valueOf) => (valueOf("cause") ?? "").trim(),
    once: { icon: "fa-solid fa-check", label: loc("write") },
    cancel: true,
  });
  if (cause !== null) await writeCause(place, { cause });
}

/** The pages' presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const FIRE_ACTIONS = {
  fireChoose: either(pressChoose),
  fireHire: pressHire,
  fireTimber: pressTimber,
  fireOut: either(judges(pressOut)),
  fireThrow: either(judges((place, event) => pressThrow(place, event))),
  fireBlame: judges(blameAnew),
  fireCause: either(judges(pressCause)),
  ...Object.fromEntries(Object.entries(SECRET_PRESSES).map(([name, press]) => [name, judges(/** @type {never} */ (press))])),
  ...Object.fromEntries(Object.entries(SECRET_BOARDS).map(([name, press]) => [name, either(judges(/** @type {never} */ (press)))])),
  wayOpen: openEnd,
  fireView: judges((place, _event, { dataset: { view = "" } }) => writeBlame(place, { view: lastFire(storedFire(place))?.view === view ? "" : view })),
  fireOpen: judges(reopen),
  fireAgain: judges(async (place) => {
    if (await confirmDelete({ text: loc("againAsk"), yes: loc("again"), always: true })) await burn(place, HOW.hand);
  }),
  fireSet: judges((place) => burn(place, HOW.hand)),
  fireMeet: judges(meetFire),
  fireSpare: judges(spare),
  firePicture: judges(async (place) => {
    const img = await askPicture({ title: loc("picture"), label: loc("picture"), value: storedFire(place).img ?? "", hint: loc("pictureTip") });
    if (img !== null) await writeFire(place, { img });
  }),
};

/** @type {Record<string, (place: FirePlace, box: HTMLInputElement) => unknown>} What each typed field writes. */
const FIELDS = {
  roll: (place, { value }) => writeFire(place, { roll: value.trim() }),
  on: (place, { value }) => writeFire(place, { on: numOrNull(value) }),
  weeks: (place, { value }) => writeFire(place, { weeks: numOrNull(value) }),
  cost: (place, { value }) => writeCost(place, numOrNull(value)),
  days: (place, { value }) => (numOrNull(value) === null ? undefined : setDaysLeft(place, Math.max(0, Math.round(Number(value))))),
  cause: (place, { value }) => writeCause(place, { cause: value.trim(), causeRow: null }),
  blame: (place, { value }) => writeBlame(place, { blame: value.trim(), row: null }),
  .../** @type {Record<string, never>} */ (SECRET_FIELDS),
};

/**
 * Take a structure as the building, and its cost where it states one.
 * @param {FirePlace} place
 * @param {string} buildingUuid
 */
async function takeBuilding(place, buildingUuid) {
  await writeFire(place, { buildingUuid });
  const { costGp = null } = /** @type {{system?: {costGp?: number | null}} | null} */ (/** @type {unknown} */ (docOf(buildingUuid)))?.system ?? {};
  if (costGp) await writeCost(place, costGp);
}

/**
 * Wire the pages' fields and sockets, which write by their own listeners.
 * @param {Sheet} sheet
 */
export function bindFire({ actor: place, element, editing }) {
  if (!game.user.isGM) return;
  for (const box of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-fire-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      Promise.resolve(FIELDS[box.dataset["fireField"] ?? ""]?.(place, box)).catch(console.error);
    });
  }
  if (!editing) return;
  bindSockets(element, {
    ...Object.fromEntries(Object.entries(SOCKETS).map(([key, { field, hint, takes, choices }]) => [key, { takes, choices, refusal: loc(hint), write: (/** @type {string} */ uuid) => (field === "buildingUuid" ? takeBuilding(place, uuid) : writeFire(place, { [field]: uuid })) }])),
    "fire.who": { takes: isPerson, choices: people, refusal: loc("blameDrop"), write: (whoUuid) => writeBlame(place, { whoUuid }) },
    "fire.what": { takes: (doc) => Boolean(doc.img), refusal: loc("dropWhat"), write: (whatUuid) => writeCause(place, { whatUuid }) },
    ...secretSockets(/** @type {never} */ (place)),
  });
}

/** What the pages show of the clock: a rebuilding's day. */
export const fireClock = (/** @type {FirePlace | null} */ place) => (place?.system.fire.state === FIRE.rebuilding ? String(daysToOpen(place)) : "");
