// @ts-check
/* global game, CONST */
/**
 * What the pages of a gladiator school ask before a press: who is taken in,
 * how a training or a contest went and what it paid, a fighter's own figures,
 * somebody of the staff and a month's costs. The figures are a Judge's to
 * change; the keeper's player reads them.
 */
import { LANG_PREFIX, LOCATION_TYPE } from "../constants.mjs";
import { fighterAt, recordOf } from "../games/record.mjs";
import { askingPrice, contestTerms, owing } from "../school/acts.mjs";
import { ROLES } from "../school/fields.mjs";
import { WAGES, fightsOf, kept, throwsFate } from "../school/logic.mjs";
import { act, awaits, living, movesCoin, nowTime, withFighter, writeSchool } from "../school/store.mjs";
import { isBeing } from "../../lib/actor-socket.mjs";
import { drawSocket, socketView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";
import { daysUntil, monthsBetween, monthsPerYear, secondsPerDay } from "../../lib/world-time.mjs";
import { whatText } from "../../factions/money.mjs";
import { reputeOptions } from "./crowd-boards.mjs";

/** @typedef {import("../school/fields.mjs").School} School */
/** @typedef {import("../school/fields.mjs").SchoolHouse} SchoolHouse */
/** @typedef {import("../school/fields.mjs").Fighter} Fighter */
/** @typedef {import("../school/fields.mjs").Staff} Staff */
/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {(name: string) => string | null} ValueOf */
/** @typedef {{title: string, hidden: boolean}} MemberSaid */

const SCHOOL_PREFIX = `${LANG_PREFIX}.school`;
const loc = makeLoc(SCHOOL_PREFIX);
const SHEET_PREFIX = "ACKS-FACTIONS.sheet";
const factionLoc = makeLoc(SHEET_PREFIX);
const YEAR = 12;
const once = (/** @type {string} */ key, icon = "fa-check") => ({ icon: `fa-solid ${icon}`, label: loc(key) });

/** @param {number | null} gp */
export const orDash = (gp) => (gp === null ? "–" : gpText(gp));

/**
 * A sum typed on a board, never below zero; null where it is blank.
 * @param {ValueOf} valueOf
 * @param {string} name
 */
function sum(valueOf, name) {
  const typed = numOrNull(valueOf(name));
  return typed === null ? null : Math.max(0, typed);
}

/**
 * What a fighter is let go for.
 * @param {string} name
 * @returns {Promise<number | null>}
 */
export const askSale = (name) => askBoard({ title: loc("letGoTitle", { name }), content: fieldHtml({ name: "gp", label: loc("soldFor"), value: "", hint: loc("soldHint") }), read: (valueOf) => sum(valueOf, "gp") ?? 0, once: once("letGo", "fa-person-walking-arrow-right"), cancel: true });

/**
 * @param {HTMLElement} root
 * @param {string} name
 */
const inputOf = (root, name) => /** @type {HTMLInputElement | null} */ (root.querySelector(`[name="${name}"]`));

/**
 * Fill figures again whenever one of the choices they follow changes.
 * @param {HTMLElement} root
 * @param {string[]} choices
 * @param {() => Record<string, number | null>} figures
 */
function follow(root, choices, figures) {
  for (const name of choices) {
    inputOf(root, name)?.addEventListener("change", () => {
      for (const [key, value] of Object.entries(figures())) {
        const input = inputOf(root, key);
        if (input) input.value = String(value ?? "");
      }
    });
  }
}

/** @param {Actor.Stored} actor */
const listed = (actor) => ({ uuid: actor.uuid, name: actor.name, img: actor.img });

/**
 * A socket on a board that takes one actor.
 * @param {HTMLElement} root
 * @param {{legend: string, held: {uuid: string}, choices: () => Actor.Stored[], took?: (actor: Actor.Stored | null) => void}} how
 * @returns {Promise<void>}
 */
async function actorSocket(root, how) {
  const box = /** @type {HTMLElement | null} */ (root.querySelector("[data-actor]"));
  if (!box) return;
  const { legend, held, choices, took } = how;
  await drawSocket(box, socketView({ key: "school-actor", legend, icon: "fa-user", hint: loc("dropActor"), uuid: held.uuid, listed: true }), {
    takes: isBeing,
    refusal: loc("dropActor"),
    choices: () => choices().map(listed),
    write: async (uuid) => {
      held.uuid = uuid;
      took?.(fighterAt(uuid));
      await actorSocket(root, how);
    },
  });
}

/** The world's actors who may fight, that this seat holds. */
const people = () => game.actors.filter((actor) => ["character", "monster"].includes(actor.type) && actor.isOwner);

/**
 * Who is taken in, and for how much.
 * @param {School} school
 * @param {Actor.Stored | null} given who was dropped on the yard
 * @returns {Promise<import("../school/acts.mjs").Taking | null>}
 */
export function askTake(school, given) {
  const judge = game.user.isGM;
  const held = { uuid: given?.uuid ?? "" };
  const price = (/** @type {boolean} */ trained) => askingPrice(school, trained);
  return askBoard({
    title: loc("takeTitle"),
    content: [
      fieldHtml({ name: "name", kind: "text", label: loc("name"), value: given?.name ?? "", hint: loc("nameHint") }),
      "<div data-actor></div>",
      fieldHtml({ name: "style", kind: "text", label: loc("style"), value: "", hint: loc("styleHint") }),
      fieldHtml({ name: "trained", kind: "checkbox", label: loc("trained"), value: false }),
      ...(judge ? [
        fieldHtml({ name: "unfit", kind: "checkbox", label: loc("unfit"), value: false, hint: loc("unfitHint") }),
        fieldHtml({ name: "months", label: loc("months"), value: school.terms.months ?? "" }),
        fieldHtml({ name: "gp", label: loc("price"), value: price(false) ?? "" }),
      ] : [`<p>${loc("priceIs", { untrained: orDash(price(false)), trained: orDash(price(true)) })}</p>`]),
    ].join(""),
    read: (valueOf) => ({ actorUuid: held.uuid, name: valueOf("name") ?? "", style: valueOf("style") ?? "", trained: Boolean(valueOf("trained")), unfit: Boolean(valueOf("unfit")), months: sum(valueOf, "months"), ...(judge ? { gp: sum(valueOf, "gp") ?? 0 } : {}) }),
    once: once("takeIn", "fa-plus"),
    cancel: true,
    render: (_event, { element }) => {
      follow(element, ["trained"], () => ({ gp: price(Boolean(inputOf(element, "trained")?.checked)) }));
      void actorSocket(element, { legend: loc("actor"), held, choices: people, took: (actor) => {
        const input = inputOf(element, "name");
        if (input && actor) input.value = actor.name;
      } });
    },
  });
}

/**
 * How a training ended.
 * @param {Fighter} fighter
 * @param {boolean} throws whether the dice may say
 * @returns {Promise<{passed?: boolean} | null>}
 */
export function askPassed(fighter, throws) {
  const name = fighterAt(fighter.uuid)?.name ?? "";
  const options = [...(throws ? [{ value: "", label: loc("byDice") }] : []), { value: "yes", label: loc("passed") }, { value: "no", label: loc("failed") }];
  return askBoard({
    title: loc("finishTitle", { name }),
    content: fieldHtml({ name: "passed", kind: "select", label: loc("result"), value: options[0]?.value ?? "", options }),
    read: (valueOf) => (valueOf("passed") ? { passed: valueOf("passed") === "yes" } : {}),
    ...(throws ? {} : { once: once("keep") }),
  });
}

/**
 * The fields of a contest's coin, for a Judge; a line that says it, for another seat.
 * @param {{rent: number | null, prize: number | null}} terms
 */
const coinFields = ({ rent, prize }) => (game.user.isGM
  ? [fieldHtml({ name: "rent", label: loc("rent"), value: rent ?? "" }), fieldHtml({ name: "prize", label: loc("prize"), value: prize ?? "", hint: loc("prizeHint") })]
  : [`<p>${loc("coinIs", { rent: orDash(rent), prize: orDash(prize) })}</p>`]);

/**
 * What one contest is rented at, and how it went where a Judge says so.
 * @param {SchoolHouse} house
 * @param {School} school
 * @param {Fighter} fighter
 * @returns {Promise<Omit<import("../school/acts.mjs").Renting, "id"> | null>}
 */
export function askRent(house, school, fighter) {
  const judge = game.user.isGM;
  const throws = (/** @type {boolean} */ death) => movesCoin() && throwsFate(school.terms, death);
  const fates = [...(throws(false) || throws(true) ? [{ value: "", label: loc("byDice") }] : []), ...["won", "lost", "slain"].map((fate) => ({ value: fate, label: loc(`fateWord.${fate}`) }))];
  return askBoard({
    title: loc("rentTitle", { name: fighterAt(fighter.uuid)?.name ?? "" }),
    content: [
      fieldHtml({ name: "death", kind: "checkbox", label: loc("toTheDeath"), value: false }),
      ...coinFields(contestTerms(school, fighter, false)),
      ...(judge ? [fieldHtml({ name: "fate", kind: "select", label: loc("result"), value: fates[0]?.value ?? "", options: fates })] : []),
    ].join(""),
    read: (valueOf) => ({ death: Boolean(valueOf("death")), ...(judge ? { rent: sum(valueOf, "rent"), prize: sum(valueOf, "prize"), fate: valueOf("fate") ?? "" } : {}) }),
    render: (_event, { element }) => {
      follow(element, ["death"], () => contestTerms(school, fighter, Boolean(inputOf(element, "death")?.checked)));
    },
    // What is kept is the fighter's own price for a contest that is not to the death.
    save: judge ? async ({ death, rent, prize }) => {
      if (death) notifyGuidance("info", loc("saveNotDeath"));
      else await act(house, (now) => writeSchool(house, { fighters: withFighter(now, fighter.id, { rent: rent ?? null, prize: prize ?? null }) }));
    } : null,
  });
}

/** The places whose games this seat may see, one choice for each way a contest there ends. */
const rings = () => game.actors.filter((actor) => String(actor.type) === LOCATION_TYPE && actor.testUserPermission(/** @type {never} */ (game.user), CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER)).flatMap((actor) => {
  const place = /** @type {GamesPlace} */ (/** @type {unknown} */ (actor));
  const { heading, lists, card } = place.system.games;
  if (!heading && lists.length === 0 && card.length === 0) return [];
  return lists.length > 0 ? lists.map((list) => ({ at: place.uuid, listId: list.id, label: loc("ring", { place: place.name, list: list.name }) })) : [{ at: place.uuid, listId: "", label: place.name }];
});

/**
 * Who is sent to whose games.
 * @param {School} school
 * @param {string} [chosen] the fighter it opens on
 * @returns {Promise<import("../school/acts.mjs").Sending | null>}
 */
export async function askSend(school, chosen = "") {
  const ready = school.fighters.filter((one) => one.state === "ready" && !awaits(one));
  const first = ready.find(({ id }) => id === chosen) ?? ready[0];
  const open = rings();
  if (!first) return null;
  if (open.length === 0) {
    notifyGuidance("warn", loc("noGames"));
    return null;
  }
  const terms = (/** @type {string | null | undefined} */ id, /** @type {boolean} */ death) => contestTerms(school, ready.find((one) => one.id === id) ?? first, death);
  return askBoard({
    title: loc("sendTitle"),
    content: [
      fieldHtml({ name: "id", kind: "select", label: loc("fighter"), value: first.id, options: ready.map((one) => ({ value: one.id, uuid: one.uuid, label: fighterAt(one.uuid)?.name ?? "" })) }),
      fieldHtml({ name: "ring", kind: "select", label: loc("games"), value: "0", options: open.map(({ label }, i) => ({ value: String(i), label })) }),
      fieldHtml({ name: "foe", kind: "text", label: loc("foe"), value: "", hint: loc("foeHint") }),
      fieldHtml({ name: "death", kind: "checkbox", label: loc("toTheDeath"), value: false, hint: loc("deathHint") }),
      ...coinFields(terms(first.id, false)),
    ].join(""),
    read: (valueOf) => {
      const { at = "", listId = "" } = open[Number(valueOf("ring"))] ?? {};
      return { id: valueOf("id") ?? "", at, listId, foe: valueOf("foe") ?? "", death: Boolean(valueOf("death")), ...(game.user.isGM ? { rent: sum(valueOf, "rent"), prize: sum(valueOf, "prize") } : {}) };
    },
    once: once("send", "fa-hand-fist"),
    cancel: true,
    render: (_event, { element }) => {
      follow(element, ["id", "death"], () => terms(inputOf(element, "id")?.value, Boolean(inputOf(element, "death")?.checked)));
    },
  });
}

/**
 * The world time so many days from now, or null for none said.
 * @param {number | null} days
 */
const endIn = (days) => (days === null ? null : nowTime() + days * secondsPerDay());

/** @param {Fighter} fighter the contests fought in the last year */
export const inYear = ({ fights }) => {
  const now = nowTime();
  return fights.filter((time) => monthsBetween(time, now) < (monthsPerYear() ?? YEAR));
};

/**
 * The fields of a person's own row on the roster, which no other page draws for the yard's and the staff's; none for somebody without a row.
 * @param {SchoolHouse} house
 * @param {string} uuid
 * @returns {{html: string[], read: (valueOf: ValueOf) => MemberSaid | null}}
 */
function memberFields(house, uuid) {
  const { members } = /** @type {{members: (MemberSaid & {uuid: string})[]}} */ (/** @type {unknown} */ (house.system));
  const row = game.user.isGM && uuid ? members.find((one) => one.uuid === uuid) : null;
  if (!row) return { html: [], read: () => null };
  return {
    html: [fieldHtml({ name: "title", kind: "text", label: factionLoc("memberTitle"), value: row.title }), fieldHtml({ name: "hidden", kind: "checkbox", label: factionLoc("hideHint"), value: row.hidden })],
    read: (valueOf) => ({ title: (valueOf("title") ?? "").trim(), hidden: Boolean(valueOf("hidden")) }),
  };
}

/**
 * A fighter's row and record, by hand.
 * @param {SchoolHouse} house
 * @param {Fighter} fighter
 * @returns {Promise<{record: import("../games/record.mjs").RingRecord, row: Partial<Fighter>, member: MemberSaid | null} | null>}
 */
export function askFighter(house, fighter) {
  const roster = memberFields(house, fighter.uuid);
  const year = inYear(fighter);
  const actor = fighterAt(fighter.uuid);
  const record = recordOf(actor);
  const days = fighter.ready === null ? null : Math.max(0, daysUntil(fighter.ready));
  const count = (/** @type {ValueOf} */ valueOf, /** @type {string} */ name) => Math.round(sum(valueOf, name) ?? 0);
  return askBoard({
    title: actor?.name ?? loc("gone"),
    content: [
      fieldHtml({ name: "nickname", kind: "text", label: loc("nickname"), value: record.nickname }),
      fieldHtml({ name: "repute", kind: "select", label: game.i18n.localize(`${LANG_PREFIX}.games.repute`), value: record.repute, options: reputeOptions() }),
      fieldHtml({ name: "won", label: loc("won"), value: record.won }),
      fieldHtml({ name: "lost", label: loc("lost"), value: record.lost }),
      fieldHtml({ name: "year", label: loc("figure.year"), value: year.length }),
      ...roster.html,
      fieldHtml({ name: "style", kind: "text", label: loc("style"), value: fighter.style }),
      fieldHtml({ name: "state", kind: "select", label: loc("col.state"), value: fighter.state, options: ["training", "ready", "out", "dead"].map((state) => ({ value: state, label: loc(`state.${state}`) })) }),
      fieldHtml({ name: "days", label: loc("daysLeft"), value: days ?? "", hint: loc("daysLeftHint") }),
      fieldHtml({ name: "unfit", kind: "checkbox", label: loc("unfit"), value: fighter.unfit, hint: loc("unfitHint") }),
      fieldHtml({ name: "worth", label: loc("worth"), value: fighter.worth ?? "", hint: loc("ownHint") }),
      fieldHtml({ name: "rent", label: loc("rent"), value: fighter.rent ?? "", hint: loc("ownHint") }),
      fieldHtml({ name: "prize", label: loc("prize"), value: fighter.prize ?? "", hint: loc("ownHint") }),
    ].join(""),
    read: (valueOf) => {
      const left = sum(valueOf, "days");
      return {
        record: { nickname: (valueOf("nickname") ?? "").trim(), repute: valueOf("repute") ?? "", won: count(valueOf, "won"), lost: count(valueOf, "lost") },
        row: /** @type {Partial<Fighter>} */ ({
          style: (valueOf("style") ?? "").trim(), state: valueOf("state") ?? fighter.state, unfit: Boolean(valueOf("unfit")),
          // Days nobody changed keep the hour the training ends at.
          ready: left === days ? fighter.ready : endIn(left),
          fights: fightsOf([...fighter.fights], year, count(valueOf, "year"), nowTime()),
          worth: sum(valueOf, "worth"), rent: sum(valueOf, "rent"), prize: sum(valueOf, "prize"),
        }),
        member: roster.read(valueOf),
      };
    },
    once: once("keep"),
    cancel: true,
  });
}

/**
 * Somebody of the staff.
 * @param {SchoolHouse} house
 * @param {School} school
 * @param {Staff} member
 * @returns {Promise<{staff: Staff, member: MemberSaid | null} | null>}
 */
export function askStaff(house, school, member) {
  const roster = memberFields(house, member.uuid);
  const judge = game.user.isGM;
  const held = { uuid: member.uuid };
  const wageOf = (/** @type {string | null | undefined} */ role) => school.terms[/** @type {"wageTrainer"} */ (WAGES[/** @type {"trainer"} */ (role)])] ?? null;
  return askBoard({
    title: loc("staffTitle"),
    content: [
      fieldHtml({ name: "role", kind: "select", label: loc("roleLabel"), value: member.role, options: ROLES.map((role) => ({ value: role, label: loc(`role.${role}`) })) }),
      fieldHtml({ name: "name", kind: "text", label: loc("name"), value: member.name }),
      "<div data-actor></div>",
      `<p class="hint">${loc("hirelingHint")}</p>`,
      fieldHtml({ name: "count", label: loc("count"), value: member.count }),
      ...(judge ? [fieldHtml({ name: "wage", label: loc("wage"), value: member.wage ?? "", hint: loc("wageHint") })] : []),
      fieldHtml({ name: "note", kind: "text", label: loc("note"), value: member.note }),
      ...roster.html,
    ].join(""),
    read: (valueOf) => ({ member: roster.read(valueOf), staff: { id: member.id, role: valueOf("role") ?? "trainer", uuid: held.uuid, name: (valueOf("name") ?? "").trim(), count: Math.max(1, Math.round(sum(valueOf, "count") ?? 1)), wage: sum(valueOf, "wage"), note: (valueOf("note") ?? "").trim() } }),
    once: once("keep"),
    cancel: true,
    render: (_event, { element }) => {
      follow(element, ["role"], () => ({ wage: wageOf(inputOf(element, "role")?.value) }));
      void actorSocket(element, { legend: loc("hireling"), held, choices: people });
    },
  });
}

/**
 * What the months owed cost, part by part.
 * @param {SchoolHouse} house
 * @param {School} school
 * @returns {Promise<import("../school/acts.mjs").Month | null>}
 */
export function askMonth(house, school) {
  const due = owing(house, school);
  const parts = /** @type {const} */ (["upkeep", "wages", "healer"]);
  return askBoard({
    title: loc("payTitle", { n: due.months }),
    content: `<p>${loc("payFrom", { fighters: kept(living(school.fighters)).length, gp: gpText(due.monthly) })}</p>${parts.map((key) => fieldHtml({ name: key, label: whatText(key), value: due[key] })).join("")}`,
    read: (valueOf) => Object.fromEntries(parts.map((key) => [key, sum(valueOf, key) ?? 0])),
    once: once("pay", "fa-coins"),
    cancel: true,
  });
}
