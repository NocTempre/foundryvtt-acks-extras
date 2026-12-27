// @ts-check
/* global game */
/**
 * The Services, Joining and Interview tabs of an organisation: what they draw, their
 * presses, and the boards the rows are written in. A row carries its index in
 * the stored list, and a hidden one is drawn for a Judge alone. A player who
 * may see the sheet asks, throws and deals here for a character of their own.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { OUTCOMES, PART_KINDS, SERVICES, WAIT_UNITS, hasWayIn, isThrownFor, shareOf } from "../dealings-logic.mjs";
import { askToJoin, deal, faceThrow, isTurnedAway, joiningId, outcomeRows, storedDealings, takeIn, throwParts, worthOf, writeDealings } from "../dealings.mjs";
import { mayCurate } from "../standing.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { pickOne } from "../../lib/ask.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { bindSockets, isRollTable, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { physicalItems, stackCountOf } from "../../lib/item-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, askThrow, askThrowUnder, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";
import { ALIGNMENTS, ATTRIBUTES } from "../../lib/vocab.mjs";
import { daysUntil, secondsPerDay, spanSeconds } from "../../lib/world-time.mjs";

/** @typedef {import("../dealings.mjs").Dealer} Dealer */
/** @typedef {import("../dealings-logic.mjs").Dealings} Dealings */
/** @typedef {import("../dealings-logic.mjs").Applicant} Applicant */
/** @typedef {import("../../lib/roll-dialog.mjs").DialogField} DialogField */
/** @typedef {{actor: Dealer, isEditable: boolean, element: HTMLElement}} Sheet */
/** @typedef {(name: string) => string | null} ValueOf */
/** @typedef {"services" | "duties" | "parts"} ListKey */

const DEALINGS_PREFIX = `${LANG_PREFIX}.dealings`;
const loc = makeLoc(DEALINGS_PREFIX);

const GLYPHS = Object.freeze({ "": "fa-handshake", "buy": "fa-gem", "carry": "fa-box", "refuse": "fa-ban" });

const named = (/** @type {readonly string[]} */ keys, /** @type {string} */ at) => keys.map((key) => ({ value: key, label: loc(`${at}.${key || "none"}`) }));

/** The characters this seat may act for. */
const characters = () => /** @type {Actor.Stored[]} */ (/** @type {unknown} */ (actingActors())).filter((actor) => /** @type {string} */ (actor.type) === "character");

const actorOf = (/** @type {string} */ uuid) => /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (docOf(uuid)));

/**
 * What the passing of time changes on a faction's pages: the day it is, and the days each applicant still waits.
 * @param {Dealer} faction
 */
export const waitsClock = (faction) => [Math.floor(game.time.worldTime / secondsPerDay()), ...storedDealings(faction).applicants.map(({ readyAt }) => (readyAt === null ? "" : daysUntil(readyAt)))].join();

/* ------------------------- what is drawn ------------------------- */

/**
 * A wait as it is read: its dice and its unit, "" where there is none.
 * @param {{wait: string, waitUnit: string}} terms
 */
const waitText = ({ wait, waitUnit }) => (wait ? loc(`wait.${waitUnit}`, { n: wait }) : "");

/** @param {Dealings["joining"]} joining what gets one in, in words */
const throwText = ({ dice, target, tableUuid }) => {
  if (tableUuid) return loc("byTable", { dice }).trim();
  return target === null ? "" : `${dice} ${loc("orMore", { n: target })}`.trim();
};

/**
 * One applicant's card.
 * @param {Dealings} dealings
 * @param {Applicant} applicant
 */
function applicantView(dealings, applicant) {
  const { uuid, name, gift, readyAt, passed } = applicant;
  const actor = actorOf(uuid);
  const judge = game.user.isGM;
  const whole = /** @type {Actor.Stored | null} */ (wholeDoc(uuid));
  const { parts } = whole ? throwParts(dealings, whole, applicant) : { parts: [] };
  const days = readyAt === null ? null : Math.max(0, daysUntil(readyAt));
  const state = passed || !isThrownFor(dealings.joining) ? "answer" : "interview";
  const early = !judge && Boolean(days);
  const thrown = isThrownFor(dealings.joining) && !passed && whole !== null;
  return {
    uuid, gift, days, passed,
    name: actor?.name ?? name, img: actor?.img ?? "",
    line: days ? loc(`${state}In`, { days }) : loc(`${state}Now`),
    parts: thrown ? parts.map((part) => ({ ...part, signed: signed(part.value) })) : [],
    takesGift: thrown && dealings.joining.parts.some(({ kind }) => kind === "gift"),
    mayFace: thrown && automationOn("automateJoining"), early,
  };
}

/**
 * What the tabs draw for this seat, for the sheet's context.
 * @param {Dealer} faction
 * @param {boolean} editable
 */
export async function dealingsView(faction, editable) {
  const judge = game.user.isGM;
  const dealings = storedDealings(faction);
  const { joining } = dealings;
  const mine = characters();
  const seen = (/** @type {{hidden: boolean}} */ { hidden }) => judge || !hidden;
  const services = dealings.services.map((service, index) => ({
    ...service, index, raised: index > 0,
    glyph: GLYPHS[/** @type {keyof typeof GLYPHS} */ (service.does)],
    act: service.does === "buy" || service.does === "carry" ? loc(`act.${service.does}`) : "",
    // A Judge acts for everybody, so the turned away are named on a player's seat only.
    away: service.does === "refuse" && !judge ? mine.filter((actor) => isTurnedAway(faction, actor)).map(({ name }) => name).join(", ") : "",
  })).filter(seen);
  const outcomes = editable && joining.tableUuid ? (await outcomeRows(joining.tableUuid)).map(({ text }, i) => {
    const { does = "", wait = "", waitUnit = "day" } = dealings.joining.outcomes.find(({ at }) => at === i + 1) ?? {};
    return { at: i + 1, text, wait, waits: does === "wait", options: chosen(named(OUTCOMES, "outcome"), does), units: chosen(named(WAIT_UNITS, "unit"), waitUnit) };
  }) : [];
  const open = seen(joining);
  return {
    services,
    duties: dealings.duties.map((duty, index) => ({ ...duty, index, raised: index > 0 })).filter(seen),
    joining: {
      ...joining, open, outcomes,
      set: hasWayIn(joining),
      feeText: joining.fee === null ? "" : loc("gp", { gp: gpText(joining.fee) }),
      waitText: waitText(joining),
      throwText: throwText(joining),
      targetText: joining.target === null || joining.tableUuid ? "" : loc("orMore", { n: joining.target }),
      call: joining.call || loc("face"),
      thrown: isThrownFor(joining),
      parts: joining.parts.map((part, index) => ({ ...part, index, raised: index > 0, worth: partText(part) })),
      socket: socketView({ key: "outcomes", legend: loc("table"), icon: "fa-table-list", uuid: joining.tableUuid, hint: loc("tableDrop"), editable }),
    },
    applicants: dealings.applicants.filter(({ uuid }) => judge || (open && mine.some((actor) => actor.uuid === uuid))).map((one) => applicantView(dealings, one)),
    mayAsk: open && (judge || (hasWayIn(joining) && mine.length > 0)),
    // A seat that may not write is shown a page only where something stands on it.
    showsServices: editable || services.length > 0,
    showsInterview: editable || (open && joining.parts.length > 0),
    showsJoining: editable || (open && hasWayIn(joining)) || dealings.duties.some(seen),
  };
}

const chosen = (/** @type {{value: string, label: string}[]} */ options, /** @type {string} */ value) => options.map((one) => ({ ...one, selected: one.value === value }));

/**
 * What one part of the throw is worth, in words.
 * @param {import("../dealings-logic.mjs").Part} part
 */
function partText({ kind, value, rank, key, alignment }) {
  const amount = value === null ? "" : signed(value);
  const classes = [/** @type {Record<string, {label: string} | undefined>} */ (ALIGNMENTS)[alignment]?.label, key].filter(Boolean).join(" ");
  return loc(`worth.${kind}`, { amount, gp: gpText(value ?? 0), rank, key: kind === "ability" ? ATTRIBUTES[/** @type {keyof typeof ATTRIBUTES} */ (key)]?.label ?? key : key, classes });
}

/* ------------------------- the boards ------------------------- */

const text = (/** @type {string} */ name, /** @type {string} */ value, hint = "") => fieldHtml({ name, kind: "text", label: loc(`field.${name}`), value, hint });
const figure = (/** @type {string} */ name, /** @type {number | null} */ value, hint = "") => fieldHtml({ name, label: loc(`field.${name}`), value: value ?? "", hint });
const pick = (/** @type {string} */ name, /** @type {string} */ value, /** @type {{value: string, label: string}[]} */ options, hint = "") => fieldHtml({ name, kind: "select", label: loc(`field.${name}`), value, options, hint });
/** The hidden mark, asked of a Judge alone. */
const hiddenBox = (/** @type {boolean} */ value) => (game.user.isGM ? fieldHtml({ name: "hidden", kind: "checkbox", label: loc("field.hidden"), value }) : "");

const said = (/** @type {ValueOf} */ valueOf, /** @type {string} */ name) => valueOf(name)?.trim() ?? "";
const amount = (/** @type {ValueOf} */ valueOf, /** @type {string} */ name) => {
  const typed = numOrNull(said(valueOf, name));
  return typed === null ? null : Math.max(0, typed);
};
const alignments = () => [{ value: "", label: loc("anyone") }, ...Object.entries(ALIGNMENTS).map(([value, { label }]) => ({ value, label }))];
const press = (/** @type {string} */ key, icon = "fa-check") => ({ icon: `fa-solid ${icon}`, label: loc(key), class: "" });

/** @typedef {{fresh: object, fields: (row: never) => string[], read: (valueOf: ValueOf) => object}} RowBoard */

/** @type {Record<ListKey, RowBoard>} How a row of each list is asked for. */
const BOARDS = {
  services: {
    fresh: { does: "", text: "", note: "", page: "", percent: null, friendPercent: null, alignment: "", classes: "", hidden: false },
    fields: (/** @type {import("../dealings-logic.mjs").Service} */ row) => [
      text("text", row.text), pick("does", row.does, named(SERVICES, "does")), text("note", row.note),
      figure("percent", row.percent, loc("hint.percent")), figure("friendPercent", row.friendPercent),
      pick("alignment", row.alignment, alignments(), loc("hint.refuse")),
      text("classes", row.classes, loc("hint.classes")), text("page", row.page), hiddenBox(row.hidden),
    ],
    read: (valueOf) => ({
      ...words(valueOf, ["text", "does", "note", "alignment", "classes", "page"]),
      percent: amount(valueOf, "percent"), friendPercent: amount(valueOf, "friendPercent"), hidden: said(valueOf, "hidden") === "1",
    }),
  },
  duties: {
    fresh: { text: "", figure: "", page: "", hidden: false },
    fields: (/** @type {import("../dealings-logic.mjs").Duty} */ row) => [text("text", row.text), text("figure", row.figure, loc("hint.figure")), text("page", row.page), hiddenBox(row.hidden)],
    read: (valueOf) => ({ ...words(valueOf, ["text", "figure", "page"]), hidden: said(valueOf, "hidden") === "1" }),
  },
  parts: {
    fresh: { kind: "always", label: "", key: "", alignment: "", rank: 1, each: false, value: null },
    fields: (/** @type {import("../dealings-logic.mjs").Part} */ row) => [
      text("label", row.label), pick("kind", row.kind, named(PART_KINDS, "kind"), loc("hint.kind")),
      pick("ability", row.key, Object.entries(ATTRIBUTES).map(([value, { label }]) => ({ value, label })), loc("hint.ability")),
      text("key", row.kind === "ability" ? "" : row.key, loc("hint.key")), pick("alignment", row.alignment, alignments(), loc("hint.partAlignment")), figure("rank", row.rank, loc("hint.rank")), fieldHtml({ name: "each", kind: "checkbox", label: loc("field.each"), value: row.each }),
      fieldHtml({ name: "value", label: loc("field.value"), value: row.value ?? "", hint: loc("hint.value") }),
    ],
    read: (valueOf) => {
      const kind = said(valueOf, "kind");
      return { kind, label: said(valueOf, "label"), key: said(valueOf, kind === "ability" ? "ability" : "key"), alignment: said(valueOf, "alignment"), rank: Math.max(1, amount(valueOf, "rank") ?? 1), each: said(valueOf, "each") === "1", value: numOrNull(said(valueOf, "value")) };
    },
  },
};

const words = (/** @type {ValueOf} */ valueOf, /** @type {string[]} */ names) => Object.fromEntries(names.map((name) => [name, said(valueOf, name)]));

/**
 * The rows of one list as stored, and the patch that writes them.
 * @param {Dealer} faction
 * @param {ListKey} key
 */
function listOf(faction, key) {
  const dealings = storedDealings(faction);
  const rows = /** @type {{hidden?: boolean, text?: string, label?: string}[]} */ (key === "parts" ? dealings.joining.parts : dealings[key]);
  // What a Judge counted for an applicant names parts by their place, so it goes when their order does.
  const write = (/** @type {object[]} */ next, moved = true) => writeDealings(faction, key === "parts" ? { joining: { parts: next }, ...(moved ? { applicants: dealings.applicants.map((one) => ({ ...one, counted: [] })) } : {}) } : { [key]: next });
  return { rows, write };
}

/**
 * Ask for one row and write it, in place of the one at `index` or after the last.
 * @param {Dealer} faction
 * @param {ListKey} key
 * @param {number | null} index
 */
async function writeRow(faction, key, index) {
  const { rows } = listOf(faction, key);
  const held = index === null ? null : rows[index];
  if (index !== null && !held) return;
  const { fresh, fields, read } = BOARDS[key];
  const row = await /** @type {Promise<{text?: string, label?: string} | null>} */ (askBoard({
    title: loc(held ? `edit.${key}` : `add.${key}`),
    content: fields(/** @type {never} */ (held ?? fresh)).join(""),
    read, once: press("keep", "fa-floppy-disk"), cancel: true,
  }));
  if (!row?.text && !row?.label) return;
  const { rows: now, write } = listOf(faction, key);
  await write(index === null ? [...now, row] : now.with(index, row), false);
}

/**
 * The board a way in is written on.
 * @param {Dealer} faction
 */
async function writeJoining(faction) {
  const { joining } = storedDealings(faction);
  const patch = await /** @type {Promise<object | null>} */ (askBoard({
    title: loc("joinTitle", { name: faction.name }),
    content: [
      text("who", joining.who), figure("fee", joining.fee), text("wait", joining.wait, loc("hint.wait")), pick("waitUnit", joining.waitUnit, named(WAIT_UNITS, "unit")),
      text("dice", joining.dice, loc("hint.dice")), figure("target", joining.target, loc("hint.target")), text("call", joining.call, loc("hint.call")),
      text("title", joining.title, loc("hint.title")), text("page", joining.page), hiddenBox(joining.hidden),
    ].join(""),
    read: (valueOf) => ({ ...words(valueOf, ["who", "wait", "waitUnit", "dice", "call", "title", "page"]), fee: amount(valueOf, "fee"), target: numOrNull(said(valueOf, "target")), hidden: said(valueOf, "hidden") === "1" }),
    once: press("keep", "fa-floppy-disk"), cancel: true,
  }));
  if (patch) await writeDealings(faction, { joining: patch });
}

/* ------------------------- the presses ------------------------- */

/**
 * Which character acts: the only one there is, or the one picked.
 * @param {string} title
 * @returns {Promise<Actor.Stored | null>}
 */
async function whoActs(title) {
  const able = characters();
  if (able.length < 2) {
    if (!able.length) notifyGuidance("warn", loc("nobody"));
    return able[0] ?? null;
  }
  const uuid = await pickOne({ title, label: loc("who"), options: able.map((actor) => ({ value: actor.uuid, label: actor.name })), okLabel: loc("choose") });
  return able.find((actor) => actor.uuid === uuid) ?? null;
}

/**
 * Ask to join for one character; a right click opens the fee and the wait first.
 * @param {Dealer} faction
 * @param {Actor.Stored} actor
 * @param {Event | null} event
 */
export async function pressAsk(faction, actor, event = null) {
  const ask = { factionUuid: faction.uuid, actorUuid: actor.uuid };
  if (!asksBoard(event) || !game.user.isGM) return askToJoin(ask);
  const { joining } = storedDealings(faction);
  const terms = await /** @type {Promise<{fee: number | null, days: number | null} | null>} */ (askBoard({
    title: loc("askTitle", { name: actor.name }),
    content: [figure("fee", joining.fee), figure("days", null, waitText(joining) ? loc("hint.days", { wait: waitText(joining) }) : "")].join(""),
    read: (valueOf) => ({ fee: amount(valueOf, "fee"), days: amount(valueOf, "days") }),
    save: async ({ fee }) => {
      await writeDealings(faction, { joining: { fee } });
    },
    once: press("ask", "fa-hand"), cancel: true,
  }));
  // A fee emptied on the board is none, not the organisation's own.
  return terms ? askToJoin({ ...ask, ...terms, fee: terms.fee ?? 0 }) : false;
}

/**
 * Face the throw for one applicant; a right click opens its modifier and target first. Before the day has come any press of a Judge's does, with the warning over them, and a player's is refused.
 * @param {Dealer} faction
 * @param {string} uuid
 * @param {Event} event
 */
async function pressFace(faction, uuid, event) {
  const dealings = storedDealings(faction);
  const applicant = dealings.applicants.find((one) => one.uuid === uuid);
  const actor = /** @type {Actor.Stored | null} */ (wholeDoc(uuid));
  if (!applicant || !actor) return false;
  const ask = { factionUuid: faction.uuid, actorUuid: uuid };
  const early = (applicant.readyAt ?? 0) > game.time.worldTime;
  if (early ? !game.user.isGM : !asksBoard(event)) return faceThrow(ask);
  const { modifier, source } = throwParts(dealings, actor, applicant);
  const { joining } = dealings;
  const title = joining.call || loc("face");
  const row = { name: actor.name, source, modifier, target: joining.tableUuid ? null : joining.target, holder: actor, id: joiningId(faction) };
  // `askThrow` opens for a right click alone, and an early press is warned on either button.
  const edit = early ? (await askThrowUnder({ title, row, boxes: [], hint: loc("early") }))?.edit : await askThrow({ ...row, title, event });
  return edit ? faceThrow({ ...ask, edit }) : false;
}

/**
 * Sell goods or send them: whose, which, how many, and for a Judge the worth and the share.
 * @param {Dealer} faction
 * @param {number} index
 */
async function pressDeal(faction, index) {
  const service = storedDealings(faction).services[index];
  if (!service) return false;
  const actor = await whoActs(service.text);
  if (!actor) return false;
  const judge = game.user.isGM;
  /** @type {unknown} */
  const held = physicalItems(/** @type {never} */ (actor));
  const goods = /** @type {Item.Stored[]} */ (held);
  const away = isTurnedAway(faction, actor);
  if (!goods.length || (away && !judge)) {
    notifyGuidance("warn", loc(goods.length ? "refused.turnedAway" : "noGoods", { name: actor.name }));
    return false;
  }
  const label = (/** @type {Item.Stored} */ item) => loc("goods", { item: item.name, n: stackCountOf(/** @type {never} */ (item)) ?? 1, gp: gpText(worthOf(item) ?? 0) });
  const friends = judge && service.friendPercent !== null;
  const answer = await /** @type {Promise<{itemUuid: string, count: number, worth: number | null, percent: number | null} | null>} */ (askBoard({
    title: `${service.text}: ${actor.name}`,
    content: [
      away ? `<p class="hint">${esc(loc("awayHint", { name: actor.name }))}</p>` : "",
      pick("item", goods[0]?.uuid ?? "", goods.map((item) => ({ value: item.uuid, label: label(item) }))), figure("count", 1),
      ...(judge ? [text("worth", "", loc("hint.worth")), figure("percent", service.percent)] : []),
      ...(friends ? [fieldHtml({ name: "friend", kind: "checkbox", label: loc("field.friend", { percent: service.friendPercent }), value: false })] : []),
      `<p data-comes aria-live="polite"></p>`,
    ].join(""),
    read: (valueOf) => ({ itemUuid: said(valueOf, "item"), count: amount(valueOf, "count") ?? 1, worth: amount(valueOf, "worth"), percent: valueOf("friend") === "1" ? service.friendPercent : amount(valueOf, "percent") ?? service.percent }),
    once: press(`act.${service.does}`, "fa-check"), cancel: true,
    render: (_event, { element }) => {
      const valueOf = (/** @type {string} */ name) => {
        const field = /** @type {HTMLInputElement | null} */ (element.querySelector(`[name="${name}"]`));
        if (field?.type === "checkbox") return field.checked ? "1" : "";
        return field?.value ?? "";
      };
      const show = () => {
        const item = goods.find(({ uuid }) => uuid === valueOf("item"));
        const worth = (amount(valueOf, "worth") ?? (item ? worthOf(item) : 0) ?? 0) * (amount(valueOf, "count") ?? 1);
        const share = valueOf("friend") === "1" ? service.friendPercent : amount(valueOf, "percent") ?? service.percent;
        const line = element.querySelector("[data-comes]");
        if (line) line.textContent = loc(`comes.${service.does}`, { gp: gpText(shareOf(worth, share)) });
      };
      element.addEventListener("input", show);
      element.addEventListener("change", show);
      show();
    },
  }));
  return answer ? deal({ factionUuid: faction.uuid, actorUuid: actor.uuid, index, ...answer }) : false;
}

const indexIn = (/** @type {HTMLElement} */ target) => Number(/** @type {HTMLElement | null} */ (target.closest("[data-index]"))?.dataset["index"]);
const uuidIn = (/** @type {HTMLElement} */ target) => /** @type {HTMLElement | null} */ (target.closest("[data-uuid]"))?.dataset["uuid"] ?? "";
const listIn = (/** @type {HTMLElement} */ target) => /** @type {ListKey | undefined} */ (/** @type {HTMLElement | null} */ (target.closest("[data-dealing-list]"))?.dataset["dealingList"]);

/**
 * A press on a row of a list, kept from a seat that may not write and, on a hidden row, from any but a Judge.
 * @param {(faction: Dealer, key: ListKey, index: number) => unknown} work
 */
const onRow = (work) => /** @this {Sheet} */ async function pressed(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
  const { actor, isEditable } = this;
  const [key, index] = [listIn(target), indexIn(target)];
  const row = key && listOf(actor, key).rows[index];
  if (isEditable && mayCurate(actor) && row && (game.user.isGM || !row.hidden)) await work(actor, key, index);
};

/** The tabs' presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const DEALING_ACTIONS = {
  async dealingAdd(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { actor, isEditable } = /** @type {Sheet} */ (/** @type {unknown} */ (this));
    const key = listIn(target);
    if (isEditable && key) await writeRow(actor, key, null);
  },
  dealingEdit: onRow(writeRow),
  dealingRaise: onRow((faction, key, index) => {
    const { rows, write } = listOf(faction, key);
    const [row] = rows.slice(index, index + 1);
    return index > 0 && row ? write(rows.toSpliced(index, 1).toSpliced(index - 1, 0, row)) : null;
  }),
  dealingRemove: onRow(async (faction, key, index) => {
    const { rows, write } = listOf(faction, key);
    if (await confirmDelete({ text: loc("remove", { name: rows[index]?.text ?? rows[index]?.label ?? "" }) })) await write(rows.toSpliced(index, 1));
  }),
  async joiningEdit() {
    const { actor, isEditable } = /** @type {Sheet} */ (/** @type {unknown} */ (this));
    if (isEditable) await writeJoining(actor);
  },
  joiningAsk: rollAction(/** @this {Sheet} */ async function pressed(event) {
    const who = await whoActs(loc("ask"));
    if (who) await pressAsk(this.actor, who, event);
  }),
  joiningFace: rollAction(/** @this {Sheet} */ async function pressed(event, target) {
    await pressFace(this.actor, uuidIn(target), event);
  }),
  async joiningTakeIn(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { actor, isEditable } = /** @type {Sheet} */ (/** @type {unknown} */ (this));
    if (!isEditable) return;
    const who = actorOf(uuidIn(target)) ?? await whoActs(loc("takeIn"));
    if (who) await takeIn(actor, who);
  },
  async joiningTurnDown(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    const { actor, isEditable } = /** @type {Sheet} */ (/** @type {unknown} */ (this));
    if (isEditable) await writeDealings(actor, { applicants: storedDealings(actor).applicants.filter(({ uuid }) => uuid !== uuidIn(target)) });
  },
  async serviceUse(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await pressDeal(/** @type {Sheet} */ (/** @type {unknown} */ (this)).actor, indexIn(target));
  },
};

/** The presses a player who may only read the sheet still has. */
const OUTSIDER = new Set(["joiningAsk", "joiningFace", "serviceUse"]);

/**
 * Write one field an applicant's card carries: the gift, the days left, or a part counted.
 * @param {Dealer} faction
 * @param {HTMLInputElement} input
 */
function keepApplicant(faction, input) {
  const uuid = uuidIn(input);
  const key = input.dataset["applicant"];
  const typed = numOrNull(input.value);
  const change = (/** @type {Applicant} */ one) => {
    if (key === "gift") return { ...one, gift: typed === null ? null : Math.max(0, typed) };
    if (key === "days") return { ...one, readyAt: typed === null ? null : game.time.worldTime + (spanSeconds(Math.max(0, typed), "day") ?? 0) };
    const part = indexIn(input);
    return { ...one, counted: input.checked ? [...new Set([...one.counted, part])] : one.counted.filter((at) => at !== part) };
  };
  return writeDealings(faction, { applicants: storedDealings(faction).applicants.map((one) => (one.uuid === uuid ? change(one) : one)) });
}

/**
 * Write what one row of the table of outcomes leads to.
 * @param {Dealer} faction
 * @param {HTMLInputElement} input
 */
function keepOutcome(faction, input) {
  const at = indexIn(input);
  const { outcomes } = storedDealings(faction).joining;
  const held = outcomes.find((one) => one.at === at) ?? { at, does: "", wait: "", waitUnit: "day" };
  return writeDealings(faction, { joining: { outcomes: [...outcomes.filter((one) => one.at !== at), { ...held, [input.dataset["outcome"] ?? "does"]: input.value }] } });
}

/**
 * Bind the tabs' own fields and the table's socket, and give a reading player their presses back.
 * @param {Sheet} sheet
 */
export function bindDealings({ actor, element }) {
  for (const input of /** @type {NodeListOf<HTMLInputElement>} */ (element.querySelectorAll("[data-applicant], [data-outcome]"))) {
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      void (input.dataset["outcome"] ? keepOutcome(actor, input) : keepApplicant(actor, input));
    });
  }
  for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (element.querySelectorAll("button[data-action]"))) {
    if (OUTSIDER.has(button.dataset["action"] ?? "") && !button.hasAttribute("data-shut")) button.disabled = false;
  }
  bindSockets(element, { outcomes: { takes: isRollTable, refusal: loc("dropTable"), write: (uuid) => writeDealings(actor, { joining: { tableUuid: uuid, outcomes: [] } }) } });
}
