// @ts-check
/**
 * The party sheet's Standing tab: what organisations, people, animals and
 * companies hold about the party and each member, one column a member. The
 * rows are `influence/regard.mjs`'s, the same the character sheet draws; this
 * file only sets them side by side.
 */
import { ANIMAL_TYPE } from "../lib/constants.mjs";
import { FACTION_TYPE } from "../factions/constants.mjs";
import { GROUP_ACTOR_TYPE } from "../lib/group-logic.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { recordAbout } from "../factions/apps/standing-tab.mjs";
import { districtUnder } from "../factions/influence-listener.mjs";
import { subjectsOf } from "../factions/standing-logic.mjs";
import { factionsAt, factionsControlling, factionsOfMember, isJudge, mayCurate } from "../factions/standing.mjs";
import { animalRows, companiesOf, companyRow, knownMember, peopleRows, seenFactions, standingOf } from "../influence/regard.mjs";
import { getPartyActor } from "./formation-model.mjs";
import { bodiesOf } from "./party-record.mjs";

const LANG_PREFIX = "ACKS-FORMATION.standingTab";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("./party-record.mjs").MemberActor & {uuid: string, testUserPermission: (user: unknown, level: string) => boolean}} Actor */
/** @typedef {{uuid: string, name: string, img: string}} Named */
/** @typedef {{key: string, uuid: string, name: string, img: string}} Row */

/**
 * Whether a change to an actor that is no member can move the tab.
 * @param {{type: string}} actor
 */
export const stirsStanding = ({ type }) => [FACTION_TYPE, GROUP_ACTOR_TYPE, ANIMAL_TYPE, ACTOR_TYPE.monster].includes(type);

/* -------------------------------------------- */
/*  Organisations                                */
/* -------------------------------------------- */

/**
 * The organisations that hold the place the party stands in: its quarter, or the place its scene is.
 * @param {unknown} formation
 * @param {Actor[]} members
 * @returns {Set<string>}
 */
function holdersHere(formation, members) {
  /** @typedef {{locationOfRegion?: (region: unknown) => unknown, locationOfScene?: (scene: unknown) => unknown}} Scenes */
  const scenes = /** @type {{acksExtras?: {location?: {scenes?: Scenes}}}} */ (/** @type {unknown} */ (globalThis)).acksExtras?.location?.scenes;
  const region = /** @type {{uuid: string}|null} */ (members[0] ? districtUnder(members[0]) : null);
  const { sceneId = "" } = /** @type {{sceneId?: string}} */ (formation);
  const place = (region && scenes?.locationOfRegion?.(region)) ?? scenes?.locationOfScene?.(game.scenes.get(sceneId)) ?? null;
  const held = /** @type {Named[]} */ ([...factionsControlling(region?.uuid), ...factionsAt(place)]);
  return new Set(held.map(({ uuid }) => uuid));
}

/**
 * One organisation: a cell for the party, one for each member with what is written of them alone, and every reason under the row.
 * @param {Named} faction
 * @param {Named|null} party
 * @param {Actor[]} members
 */
function factionRow(faction, party, members) {
  const whole = standingOf(faction, subjectsOf({ partyUuid: party?.uuid ?? "" }));
  const each = members.map((actor) => {
    const factionUuids = /** @type {Named[]} */ (factionsOfMember(actor.uuid)).map(({ uuid }) => uuid);
    return { ...standingOf(faction, subjectsOf({ memberUuids: [actor.uuid], factionUuids }), { apart: true }), member: knownMember(faction, actor.uuid) };
  });
  const cells = [{ ...whole, member: party !== null && knownMember(faction, party.uuid) }, ...each];
  return {
    key: faction.uuid,
    uuid: faction.uuid,
    name: faction.name,
    img: faction.img,
    cells: cells.map(({ any, value, hidden, wanted, member, reasons }) => ({ value: any && reasons.some((row) => !row.hidden) ? value : "", hidden, wanted, member, blank: !any && !member })),
    any: cells.some(({ any, member }) => any || member),
    reasons: cells.flatMap(({ reasons }) => reasons),
    add: mayCurate(faction),
  };
}

/**
 * The organisations, those here first for a Judge. A player's list is one: that an organisation holds this place may be a secret.
 * @param {unknown} formation
 * @param {Named|null} party
 * @param {Actor[]} members
 */
function factionGroups(formation, party, members) {
  const rows = /** @type {Named[]} */ (seenFactions()).map((faction) => factionRow(faction, party, members));
  if (!isJudge()) return [{ title: loc("all"), note: loc("allNote"), rows: rows.filter(({ any }) => any) }];
  const here = holdersHere(formation, members);
  return [
    { title: loc("here"), note: loc("hereNote"), rows: rows.filter(({ uuid }) => here.has(uuid)) },
    { title: loc("elsewhere"), note: loc("elsewhereNote"), rows: rows.filter(({ uuid, any }) => any && !here.has(uuid)) },
  ];
}

/* -------------------------------------------- */
/*  People, animals and companies                */
/* -------------------------------------------- */

/**
 * Members' own rows set side by side: one row for each one they know, a cell for each member.
 * @template {Row} T
 * @param {Actor[]} members
 * @param {(actor: Actor) => T[]} rowsOf
 */
function sideBySide(members, rowsOf) {
  const lists = members.map((actor) => (actor.testUserPermission(/** @type {unknown} */ (game.user), "OBSERVER") ? rowsOf(actor) : []));
  const same = (/** @type {Row} */ { uuid, name }) => (uuid === "" ? name : uuid);
  /** @type {Map<string, T>} */
  const known = new Map(lists.flat().map((row) => [same(row), row]));
  return [...known].map(([key, row]) => ({ ...row, cells: lists.map((list, at) => ({ member: members[at]?.name ?? "", held: list.find((one) => same(one) === key) ?? null })) }));
}

/**
 * The companies members pay, lead or train: morale in the first column, loyalty under the employer.
 * @param {Actor[]} members
 */
function companyRows(members) {
  const companies = new Map(members.flatMap((actor) => companiesOf(actor)).map((company) => [company.uuid, companyRow(company, { small: true })]));
  return [...companies.values()].map((row) => ({
    ...row,
    cells: members.map(({ uuid }) => ({
      loyalty: row.employerUuid === uuid ? row.loyalty : null,
      ties: [row.employerUuid === uuid ? loc("employer") : "", row.officerUuid === uuid ? loc("officer") : "", row.trainers.includes(uuid) ? loc("trainer") : ""].filter(Boolean),
    })),
  }));
}

/**
 * What the Standing tab draws.
 * @param {unknown} formation
 * @param {Set<string>} open the keys of the rows that stand open
 */
export function standingTabView(formation, open) {
  const members = /** @type {Actor[]} */ (bodiesOf(formation).map(({ actor }) => actor));
  const party = /** @type {Named|null} */ (getPartyActor(formation) ?? null);
  const groups = factionGroups(formation, party, members)
    .filter(({ rows }) => rows.length > 0)
    .map((group) => ({ ...group, rows: group.rows.map((row) => ({ ...row, open: open.has(row.key) })) }));
  const small = { small: true };
  const known = [
    { title: loc("people"), note: loc("peopleNote"), rows: sideBySide(members, (actor) => peopleRows(actor, small)) },
    { title: loc("animals"), note: loc("animalsNote"), rows: sideBySide(members, (actor) => animalRows(actor, small)) },
  ].filter(({ rows }) => rows.length > 0);
  const companies = companyRows(members);
  return {
    members: members.map(({ name, img }) => ({ name, img })),
    party: { name: party?.name ?? "", img: party?.img ?? "" },
    span: members.length + 2,
    groups,
    known,
    companies,
    empty: groups.length + known.length + companies.length === 0,
  };
}

/**
 * The tab's presses; each is called with the sheet as `this`.
 * @type {Record<string, (this: {actor: Named}, event: Event, target: HTMLElement) => unknown>}
 */
export const STANDING_TAB_ACTIONS = {
  standingWrite(_event, target) {
    const faction = docOf(target.dataset["uuid"]);
    if (!mayCurate(faction)) return null;
    return recordAbout(/** @type {Parameters<typeof recordAbout>[0]} */ (/** @type {unknown} */ (faction)), { uuid: this.actor.uuid, name: this.actor.name, type: "" });
  },
};
