// @ts-check
/* global game, foundry */
/**
 * The Members and Record pages of a faction: its people as portraits, each
 * standing where the faction's own work and their own sheet put them, and what
 * each of them did. The two pages share the one person picked.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { byPerson, standingOf, tallyOf } from "../people-logic.mjs";
import { hijinksSet, kindName, plain, tablesNow } from "../hijinks.mjs";
import { daysLeft } from "../hijinks-logic.mjs";
import { getFormationForActor, isDead, partyName } from "../../formation/formation-model.mjs";
import { isBeing, makeActorLabel } from "../../lib/actor-socket.mjs";
import { inBed } from "../../lib/bed-rest.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { boardView, bindBoard, freeBoard, onPickTile, pickedOn, pictureOf } from "../../lib/portrait-board.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { MARKS, legendView, stripView } from "../../lib/record-strip.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { countKey, docOf, makeLoc, numOrNull } from "../../lib/util.mjs";
import { dateLabel, secondsPerDay } from "../../lib/world-time.mjs";
import { freshHijink, handOf, storeHijinks, worksHijinks } from "./hijinks-board.mjs";

/** @typedef {import("../hijinks.mjs").Syndicate} Syndicate */
/** @typedef {import("../people-logic.mjs").Deed} Deed */
/** @typedef {import("../../lib/portrait-board.mjs").Tile} Tile */
/** @typedef {{uuid: string, name: string, img: string, title?: string, post?: string, kind: string, kindLabel?: string, quantity: number, hidden?: boolean, missing?: boolean, derived?: boolean, typed?: boolean, counted?: boolean}} Person a member's row, as the sheet reads it for this seat */
/** @typedef {{actor: Syndicate, element: HTMLElement, isEditable: boolean, changeTab: (tab: string, group: string) => void, render: () => unknown}} Sheet */
/** @typedef {{zone: string, reason: string, careful: string, more?: string}} Place `reason` is the word under the portrait, `more` what only the panel has room for */

const PEOPLE_PREFIX = `${LANG_PREFIX}.people`;
const loc = makeLoc(PEOPLE_PREFIX);

/** The socket under the first zone that takes a newcomer. */
export const NEWCOMER = "member";

const SYNDICATE_ZONES = Object.freeze({ home: "fa-solid fa-house", job: "fa-solid fa-mask", low: "fa-solid fa-moon", held: "fa-solid fa-gavel" });
/** The deeds a row of the record shows by letter, which fits the window at its least width. */
const LETTERS_SHOWN = 9;

const ZONES = Object.freeze({ home: "fa-solid fa-house", away: "fa-solid fa-route", hurt: "fa-solid fa-bed" });

const daysOf = (/** @type {{since: number | null, days: number | null}} */ row) => Math.max(0, daysLeft(row, game.time.worldTime, secondsPerDay()));

/**
 * The actor of a row's uuid, or null.
 * @param {string} uuid
 */
export const personAt = (uuid) => /** @type {Actor.Stored | null} */ (docOf(uuid));

/** A count of days in words. */
const days = (/** @type {string} */ key, /** @type {number} */ n) => loc(countKey(key, n), { n: String(n) });

/**
 * The party somebody travels with, "" for none.
 * @param {Actor.Stored | null} actor
 */
function partyOf(actor) {
  const found = /** @type {unknown} */ (actor && getFormationForActor(actor.id));
  const formation = /** @type {Parameters<typeof partyName>[0]} */ (found);
  return formation ? partyName(formation) : "";
}

/**
 * What is wrong with somebody's body, in a word: "" for one who is whole, or whose sheet this seat may not read.
 * @param {Actor.Stored | null} actor
 * @param {boolean} [known] whether this seat knows how they are without their sheet
 */
export function hurtOf(actor, known = false) {
  if (!actor || !isBeing(actor)) return "";
  if (!known && !actor.testUserPermission(/** @type {User.Stored} */ (game.user), "OBSERVER")) return "";
  if (isDead(actor)) return loc("dead");
  if (inBed(actor)) return loc("inBed");
  const { hp } = /** @type {{hp?: {value?: number, max?: number}}} */ (/** @type {unknown} */ (actor.system));
  return hp && Number(hp.max) > 0 && Number(hp.value) < Number(hp.max) ? loc("hurt") : "";
}

/**
 * Where somebody of an organisation that works no hijinks stands.
 * @param {Actor.Stored | null} actor
 * @returns {Place}
 */
function placeOf(actor) {
  const [party, hurt] = [partyOf(actor), hurtOf(actor)];
  if (party) return { zone: "away", reason: party, careful: hurt };
  return { zone: hurt ? "hurt" : "home", reason: hurt, careful: "" };
}

/**
 * Where one of a syndicate's people stands. The days a job still takes are the Judge's alone.
 * @param {Syndicate} syndicate
 * @param {string} uuid
 * @param {Actor.Stored | null} actor
 * @returns {Place}
 */
function placeInSyndicate({ system }, uuid, actor) {
  const at = standingOf(system, uuid);
  const hurt = hurtOf(actor);
  if (at.zone === "held") return { zone: at.zone, reason: days("trialIn", daysOf(at.arrest)), careful: loc("awaitsTrial") };
  if (at.zone === "home") return { zone: at.zone, reason: [partyOf(actor), hurt].find(Boolean) ?? "", careful: hurt };
  const span = at.zone === "low" ? { since: at.job.since, days: at.hand.lowDays ?? null } : at.job;
  const left = game.user.isGM ? days("daysLeft", daysOf(span)) : "";
  return at.zone === "job" ? { zone: at.zone, reason: kindName(at.job.kind), more: left, careful: hurt } : { zone: at.zone, reason: left, careful: hurt };
}

/**
 * Whoever a syndicate's work names that no member's row does: a hand nobody wrote down, or one no longer with it.
 * @param {Syndicate} syndicate
 * @param {Set<string>} known every member's uuid, those hidden from this seat included
 * @returns {Tile[]}
 */
function strangers({ system }, known) {
  const secret = new Set(system.affiliation.filter(({ hidden }) => hidden && !game.user.isGM).map(({ uuid }) => uuid));
  // A hand on a job with somebody this seat was not told of would tell of that job.
  const jobs = system.hijinks.filter(({ crew }) => crew.every(({ uuid }) => !secret.has(uuid)));
  const rows = [
    ...jobs.flatMap((job) => (["planning", "performing"].includes(job.phase) ? job.crew.map((hand) => ({ hand, zone: "job", reason: kindName(job.kind) })) : [])),
    ...jobs.flatMap((job) => (job.phase === "lyingLow" ? job.crew.filter(({ lowDays }) => typeof lowDays === "number").map((hand) => ({ hand, zone: "low", reason: "" })) : [])),
    ...system.arrests.flatMap((arrest) => (arrest.sentence ? [] : [{ hand: arrest, zone: "held", reason: days("trialIn", daysOf(arrest)) }])),
  ];
  return rows.filter(({ hand }) => !known.has(hand.uuid)).map(({ hand, zone, reason }, i) => ({ key: `stranger-${i}`, zone, name: hand.name || loc("unnamed"), img: personAt(hand.uuid)?.img ?? "", reason, careful: zone === "held" ? loc("awaitsTrial") : "" }));
}

/**
 * A deed as its strip and its list say it.
 * @param {Deed} deed
 */
const deedView = (deed) => ({ ...deed, tip: [loc(`mark.${deed.mark}`), deed.what, dateLabel(deed.at)].filter(Boolean).join(", "), day: dateLabel(deed.at), word: loc(`mark.${deed.mark}`), coin: deed.gp ? loc("gp", { gp: gpText(deed.gp) }) : "" });

/**
 * The figures of somebody's record.
 * @param {Deed[]} deeds
 */
function figuresOf(deeds) {
  const { deeds: all, won, caught, gp } = tallyOf(deeds);
  return [["deeds", String(all)], ["won", String(won)], ["caught", String(caught)], ["gp", loc("gp", { gp: gpText(gp) })]].map(([key = "", value = ""]) => ({ label: loc(`figure.${key}`), value }));
}

/**
 * The record page: each person with their strip, by whether they are with the faction, gone or dead.
 * @param {Deed[]} record
 * @param {Person[]} people
 * @param {string} picked
 */
function recordView(record, people, picked) {
  const rows = byPerson(record, people).filter(({ deeds }) => deeds.length > 0).map(({ uuid, name, here, deeds }) => {
    const { won, gp } = tallyOf(deeds);
    const actor = personAt(uuid);
    const seen = actor && isBeing(actor) && actor.testUserPermission(/** @type {User.Stored} */ (game.user), "OBSERVER");
    const fallen = deeds.some(({ mark }) => mark === "died") || Boolean(seen && isDead(actor));
    const group = here ? "here" : "gone";
    return { key: uuid || name, uuid, name: actor?.name ?? name, img: pictureOf(actor?.img), group: fallen ? "fallen" : group, on: picked !== "" && picked === uuid, strip: stripView(deeds.map(deedView), LETTERS_SHOWN), won, gp: gp ? gpText(gp) : "" };
  });
  return {
    any: record.length > 0,
    groups: ["here", "gone", "fallen"].map((id) => ({ id, title: loc(`group.${id}`), rows: rows.filter(({ group }) => group === id) })).filter((group) => group.rows.length > 0),
    legend: legendView(MARKS, (mark) => loc(`mark.${mark}`)),
  };
}

/**
 * What the two pages draw for this seat.
 * @param {Sheet} sheet
 * @param {{members: Person[], leader: {uuid: string, name: string} | null, elsewhere?: Set<string>}} drawn what the sheet already reads for this seat; `elsewhere` stand on a page of their own and are only in the record
 */
export function peopleView(sheet, { members, leader, elsewhere = new Set() }) {
  const { actor: faction, isEditable: editable } = sheet;
  const { system } = faction;
  const works = worksHijinks(faction);
  const all = [...members];
  if (leader?.uuid && all.every(({ uuid }) => uuid !== leader.uuid)) all.unshift({ uuid: leader.uuid, name: leader.name, img: "", title: loc("leader"), kind: "actor", quantity: 1, derived: true });
  const posts = new Map(/** @type {{posts: {id: string, name: string}[]}} */ (/** @type {unknown} */ (system)).posts.map(({ id, name }) => [id, name]));
  const people = all.map((row) => {
    const actor = personAt(row.uuid);
    const what = [row.title, posts.get(row.post ?? ""), row.uuid === leader?.uuid ? loc("leader") : ""].find(Boolean) ?? "";
    return { ...row, name: actor?.name ?? row.name, img: pictureOf(actor?.img ?? row.img), what, heads: row.quantity, ...(works ? placeInSyndicate(faction, row.uuid, actor) : placeOf(actor)) };
  });
  const known = new Set(["", ...system.affiliation.map(({ uuid }) => uuid), system.leaderUuid]);
  known.delete("");
  const crew = works ? strangers(faction, known) : [];
  const readable = plain(system.record).filter(({ hidden }) => game.user.isGM || !hidden).filter(({ uuid }) => people.some((row) => row.uuid === uuid) || !known.has(uuid));
  const recorded = byPerson(readable, people);
  const picked = pickedOn(sheet, [...people.map(({ uuid }) => uuid), ...recorded.map(({ uuid }) => uuid).filter(Boolean)]);
  const deeds = recorded.find(({ uuid }) => uuid === picked)?.deeds ?? [];
  const zones = Object.entries(works ? SYNDICATE_ZONES : ZONES).map(([id, icon]) => ({ id, icon, title: loc(`zone.${id}`), add: id === "home" && editable ? socketView({ key: NEWCOMER, legend: loc("addOne"), hint: loc("drop"), listed: true, makeLabel: makeActorLabel(loc("one")) }) : null }));
  const one = people.find(({ uuid }) => uuid === picked);
  const gone = recorded.find(({ uuid }) => uuid === picked);
  const who = one ?? (gone ? { uuid: gone.uuid, name: gone.name, img: pictureOf(personAt(gone.uuid)?.img), gone: true } : null);
  return {
    board: boardView({ zones, tiles: [...people.filter(({ uuid }) => !elsewhere.has(uuid)).map((row) => ({ ...row, key: row.uuid })), ...crew], picked }),
    who: who && { ...who, where: one ? [loc(`zone.${one.zone}`), [one.reason, one.more].filter(Boolean).join(", ")].filter(Boolean).join(": ") : loc("group.gone"), figures: deeds.length > 0 ? figuresOf(deeds) : [], deeds: deeds.toReversed().map(deedView), maySend: works && editable && one !== undefined },
    record: recordView(readable, people, picked),
  };
}

/* ------------------------- the presses ------------------------- */

const keyOf = (/** @type {HTMLElement} */ target) => /** @type {HTMLElement | null} */ (target.closest("[data-uuid]"))?.dataset["uuid"] ?? "";
const deedAt = (/** @type {HTMLElement} */ target) => /** @type {HTMLElement | null} */ (target.closest("[data-deed]"))?.dataset["deed"] ?? "";

/** Write the record anew in its turn, so each write changes what the one before it left. */
const storeRecord = (/** @type {Syndicate} */ faction, /** @type {(rows: Deed[]) => Deed[]} */ change) => inTurn(faction, async () => faction.update(/** @type {never} */ ({ "system.record": change(plain(faction.system.record)) })));

/**
 * Ask what a deed was, how it ended, what it brought in and how long ago it was.
 * @param {string} title
 * @param {Partial<Deed>} given
 * @returns {Promise<Pick<Deed, "what" | "mark" | "gp" | "at" | "hidden"> | null>}
 */
function askDeed(title, given) {
  const now = Math.floor(game.time.worldTime);
  const day = secondsPerDay();
  const content = [
    fieldHtml({ name: "what", label: loc("deed.what"), kind: "text", value: given.what ?? "" }),
    fieldHtml({ name: "mark", label: loc("deed.mark"), kind: "select", value: given.mark ?? "won", options: MARKS.map((mark) => ({ value: mark, label: loc(`mark.${mark}`) })) }),
    fieldHtml({ name: "gp", label: loc("deed.gp"), kind: "number", value: given.gp ?? "" }),
    fieldHtml({ name: "ago", label: loc("deed.ago"), kind: "number", value: Math.max(0, Math.floor((now - (given.at ?? now)) / day)) }),
    game.user.isGM ? fieldHtml({ name: "hidden", label: loc("deed.hidden"), kind: "checkbox", value: given.hidden === true }) : "",
  ].join("");
  return askBoard({
    title, content, once: { icon: "fa-solid fa-check", label: loc("deed.keep") },
    read: (valueOf) => ({ what: (valueOf("what") ?? "").trim(), mark: valueOf("mark") ?? "won", gp: numOrNull(valueOf("gp")), at: now - Math.max(0, numOrNull(valueOf("ago")) ?? 0) * day, hidden: valueOf("hidden") === "1" }),
  });
}

/**
 * Send somebody on a hijink: one ordered and not begun, or a new one of a kind.
 * @param {Sheet} sheet
 * @param {Actor.Stored} actor
 */
async function sendOnJob(sheet, actor) {
  const { actor: syndicate } = sheet;
  const waiting = plain(syndicate.system.hijinks).filter((job) => job.phase === "ordered" && job.crew.every(({ uuid }) => uuid !== actor.uuid));
  const options = [
    ...waiting.map((job) => ({ value: job.id, label: loc("send.join", { job: kindName(job.kind), n: String(job.crew.length) }) })),
    ...tablesNow().kinds.map(({ id, name }) => ({ value: `new:${id}`, label: name })),
  ];
  const { zone, reason } = placeInSyndicate(syndicate, actor.uuid, actor);
  const busy = zone === "home" ? "" : [loc(`zone.${zone}`), reason].filter(Boolean).join(": ");
  /** @type {string | null} */
  const said = await askBoard({
    title: loc("send.title", { name: actor.name }), once: { icon: "fa-solid fa-mask", label: loc("send.go") },
    content: fieldHtml({ name: "job", label: loc("send.job"), kind: "select", value: options[0]?.value ?? "", options, hint: busy }), read: (valueOf) => valueOf("job") ?? "",
  });
  if (!said) return;
  const hand = handOf(actor);
  await storeHijinks(syndicate, (rows) => (said.startsWith("new:") ? [...rows, freshHijink(said.slice("new:".length), [hand])] : rows.map((row) => (row.id === said ? { ...row, crew: [...plain(row.crew), hand] } : row))));
  sheet.changeTab("hijinks", "primary");
}
const pressSend = hijinksSet.command(sendOnJob);

/** Whether a stored row is this seat's to change. */
const mine = (/** @type {{hidden?: boolean} | undefined} */ row) => Boolean(row && (game.user.isGM || !row.hidden));

/** @type {<T extends (sheet: Sheet, target: HTMLElement) => unknown>(press: T) => (this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */
const owned = (press) => async function pressed(_event, target) {
  if (this.isEditable) await press(this, target);
};

/** The pages' presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const PEOPLE_ACTIONS = {
  pickTile: onPickTile,
  sendOnJob: owned((sheet, target) => {
    const actor = personAt(keyOf(target));
    return actor && pressSend(sheet, actor);
  }),
  addDeed: owned(async ({ actor: faction }, target) => {
    const uuid = keyOf(target);
    const row = faction.system.affiliation.find((member) => member.uuid === uuid);
    const name = personAt(uuid)?.name ?? row?.name ?? faction.system.record.find((deed) => deed.uuid === uuid)?.name ?? "";
    const said = await askDeed(loc("deed.addTitle", { name }), {});
    if (said && uuid) await storeRecord(faction, (rows) => [...rows, { id: foundry.utils.randomID(), uuid, name, ...said }]);
  }),
  editDeed: owned(async ({ actor: faction }, target) => {
    const id = deedAt(target);
    const given = plain(faction.system.record).find((deed) => deed.id === id);
    if (!given || !mine(given)) return;
    const said = await askDeed(loc("deed.editTitle", { name: given.name }), given);
    if (said) await storeRecord(faction, (rows) => rows.map((deed) => (deed.id === id ? { ...deed, ...said } : deed)));
  }),
  dropDeed: owned(async ({ actor: faction }, target) => {
    const id = deedAt(target);
    const given = plain(faction.system.record).find((deed) => deed.id === id);
    if (given && mine(given) && (await confirmDelete({ name: given.what || loc(`mark.${given.mark}`) }))) await storeRecord(faction, (rows) => rows.filter((deed) => deed.id !== id));
  }),
};

/**
 * Wire the board.
 * @param {Sheet} sheet
 */
export function bindPeople(sheet) {
  const { element } = sheet;
  const page = /** @type {HTMLElement | null} */ (element.querySelector('.tab[data-tab="members"]'));
  if (page) bindBoard(sheet, page);
  freeBoard(element);
}
