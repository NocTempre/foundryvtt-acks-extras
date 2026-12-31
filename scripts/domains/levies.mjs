// @ts-check
/* global Hooks, Roll, foundry, game */
/**
 * Troops a ruler raises from a domain (RR 427-434): its own people called up and
 * sent home, mercenaries sought across the realm, and those a vassal sends or a
 * name attracts. Whoever is called comes in the parts the imported table names; each joins as a
 * company the ruler leads. What came and what it cost is told on a card.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { levyPeriod, realmCrop, veteransAmong, waves } from "./levies-logic.mjs";
import { FLAG_GARRISON, TRAINED, army, levyEffects, levyFigures, militiaAway, poolsOf, trainsMilitia } from "./levy-troops.mjs";
import { allDomains } from "./domains.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { moraleRung } from "./month-logic.mjs";
import { periodsLater, realmFamilies } from "./month.mjs";
import { automated } from "../lib/automations.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { GROUP_HOOKS } from "../lib/group.mjs";
import { worldGroups } from "../lib/group-logic.mjs";
import { HUMAN, peopleIn, peopleOfLand } from "../lib/peoples.mjs";
import { oneAtATime } from "../lib/item-model.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import * as services from "../lib/services.mjs";
import { executeAsGM, registerHandler, senderOwns } from "../lib/sockets.mjs";
import { optTable } from "../lib/tables.mjs";
import { isPrimaryGM, locOr, makeLoc, wholeDoc } from "../lib/util.mjs";
import { dateLabel, onWorldTimeAdvanced } from "../lib/world-time.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./month.mjs").Levy} Levy */
/** @typedef {import("./levies-logic.mjs").LevyKind} LevyKind */
/** @typedef {import("../henchmen/engine/army.mjs").Group} Group */
/** @typedef {import("../henchmen/engine/army.mjs").Source} Source */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{source: "vassal" | "follower" | "mercenary", type: string, people?: string, troops: number, veteran: boolean, fanatic: boolean, from: string}} Mustered */

export const LEVY_PREFIX = `${LANG_PREFIX}.levy`;
const loc = makeLoc(LEVY_PREFIX);

/** The tables a levy reads, loaded as a press begins. */
export const levySet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["levies"]);

/** The trade of a man nobody has trained. */
const UNTRAINED = "conscript";
/** What a clanhold's warriors come as, unless a hand says what its people carry. */
const WARRIOR = "lightInfantry";
/** What they come as where their people fields none of those. */
const ARMORED = "heavyInfantry";

const table = (/** @type {string} */ id, doc = "domain") => /** @type {import("./levies-logic.mjs").PrintedRows | null} */ (optTable(doc, id));
export const troopName = (/** @type {string} */ type, /** @type {string | undefined} */ people = HUMAN) => army()?.title(type, people || HUMAN) ?? /** @type {string} */ (locOr(`ACKS-HENCHMEN.troop.${type}`, type));

/** What a domain's own people come as before a hand says more (RR 341, 430-433): a vault's or a fastness's militia is trained. */
export function comesAs(/** @type {DomainActor} */ { system: { land } }, /** @type {LevyKind} */ kind) {
  const people = peopleOfLand(land);
  if (kind === "clanhold") return army()?.fights(WARRIOR, people) === false ? ARMORED : WARRIOR;
  return kind === "militia" && trainsMilitia(land) ? TRAINED : UNTRAINED;
}

const rulerOf = (/** @type {DomainActor} */ domain) => /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));

/**
 * What the domain's mood moves its people's morale and loyalty by, once and for good (RR 350, 432).
 * @param {DomainActor} domain
 * @returns {number}
 */
export function moodOf(domain) {
  const told = /** @type {{of: (domain: DomainActor) => {levyMorale?: number | null}} | null} */ (services.get("domain-morale"))?.of(domain).levyMorale;
  if (typeof told === "number") return told;
  const { rung } = moraleRung(domain.system.morale.current ?? 0, { moraleLevels: optTable("domain", "moraleLevels") });
  /** @type {number[]} */
  const found = [];
  const look = (/** @type {unknown} */ at) => {
    for (const [key, value] of Object.entries(/** @type {object} */ (at ?? {}))) {
      if (key === `levyMoraleRung${rung}` && typeof value === "number") found.push(value);
      else if (value !== null && typeof value === "object") look(value);
    }
  };
  look(optTable("domain", "moraleEffects"));
  return found[0] ?? 0;
}

/** The highest rung of domain morale whose people will not be levied, Turbulent (RR 350). */
const NO_LEVY = 3;

/** Whether the domain's mood lets its people be levied (RR 350). */
const mayLevy = (/** @type {DomainActor} */ domain) => /** @type {{of: (domain: DomainActor) => {mayLevy?: boolean}} | null} */ (services.get("domain-morale"))?.of(domain).mayLevy ?? moraleRung(domain.system.morale.current ?? 0, { moraleLevels: optTable("domain", "moraleLevels") }).rung > NO_LEVY;

const card = (/** @type {DomainActor} */ domain, /** @type {{title: string, rows: RollCardRow[], lines: string[], total: string}} */ { title, rows, lines, total }, /** @type {Roll[]} */ rolls = []) =>
  postToJudges({ ...(rolls.length > 0 ? { rolls: /** @type {never} */ (rolls) } : {}), content: renderRollCard({ title, subtitle: domain.name, sections: [{ rows }], labels: { total }, lines }) });

const plainLevies = (/** @type {DomainActor} */ domain) => /** @type {{levies: Levy[]}} */ (/** @type {unknown} */ (domain.system.toObject())).levies;

/** Run a write in the domain's turn, so two at once never lose one. */
const inTurn = (/** @type {DomainActor} */ domain, /** @type {() => Promise<unknown>} */ write) => oneAtATime(/** @type {never} */ (domain), write);

/** Add rows to the domain's levies, in the domain's turn; `also` changes what else the domain keeps. */
const addRows = (/** @type {DomainActor} */ domain, /** @type {Levy[]} */ rows, /** @type {() => object} */ also = () => ({})) => inTurn(domain, () => domain.update(/** @type {never} */ ({ "system.levies": [...plainLevies(domain), ...rows], ...also() })));

/** The rows a call makes, one to each part of it. */
function rowsOf(/** @type {{troops: number, kind: Levy["kind"], type: string, people: string, period: string, shift: number, qualify: number, groupUuid?: string, stackKey?: string}} */ { troops, period, groupUuid = "", stackKey = "", ...said }) {
  const now = game.time.worldTime;
  const parts = period ? waves(troops, optTable("domain", "musterShares")) : [{ troops, after: 0 }];
  return parts.map((part) => /** @type {Levy} */ ({ ...said, id: foundry.utils.randomID(), troops: part.troops, calledAt: now, dueAt: period ? periodsLater(now, period, part.after) : now, groupUuid, stackKey }));
}

const partRows = (/** @type {Levy[]} */ rows) => rows.map(({ troops, dueAt }) => ({ name: dueAt === null ? "" : dateLabel(dueAt), total: String(troops) }));

/**
 * Call up a domain's own people, or its militia back from home where a body is named.
 * @param {DomainActor} domain
 * @param {{kind: LevyKind, troops: number, type?: string, people?: string, shift?: number, groupUuid?: string, stackKey?: string}} said
 * @returns {Promise<void>}
 */
export async function callUp(domain, { kind, troops, type = comesAs(domain, kind), people = peopleOfLand(domain.system.land), shift = moodOf(domain), groupUuid = "", stackKey = "" }) {
  if (troops <= 0) {
    notifyGuidance("warn", loc("none"));
    return;
  }
  const pool = poolsOf(domain)[kind];
  if (!stackKey && pool.left === null) notifyGuidance("warn", loc("blank"));
  if (!stackKey && pool.left !== null && troops > pool.left) notifyGuidance("warn", loc("tooMany", { left: String(pool.left) }));
  if (!stackKey && kind !== "clanhold" && !mayLevy(domain)) notifyGuidance("warn", loc("unrest"));
  const period = levyPeriod(table("titles"), table("musterPeriods"));
  const rows = rowsOf({ kind, type, people, troops, period, shift, qualify: levyEffects(domain).qualify, groupUuid, stackKey });
  await addRows(domain, rows, () => ({ "system.month.recruiting": true }));
  await card(domain, {
    title: loc(`called.${kind}`),
    rows: partRows(rows),
    total: loc("troops"),
    lines: [
      ...(shift === 0 || stackKey ? [] : [loc(shift > 0 ? "moodUp" : "moodDown", { n: String(Math.abs(shift)) })]),
      ...(kind === "militia" ? [loc("awayLine", { n: String(militiaAway(domain)) })] : []),
      kind === "clanhold" ? "RR 433" : { conscript: "RR 430", militia: "RR 432" }[kind],
    ],
  });
}

/**
 * Seek mercenaries of one type across the realm (RR 427-428): the fee of each part of the search leaves the treasury now.
 * @param {DomainActor} domain
 * @param {{type: string, people?: string, troops: number, gp: number | null}} said `gp` is a hand's fee, null to roll it
 * @returns {Promise<void>}
 */
export async function seekMercenaries(domain, { type, people = peopleOfLand(domain.system.land), troops, gp }) {
  const crop = cropOf(domain, type, people);
  if (troops <= 0) {
    notifyGuidance("warn", loc("none"));
    return;
  }
  const rows = rowsOf({ kind: "mercenary", type, people, troops, period: crop?.period ?? "", shift: 0, qualify: 1 });
  const roll = gp === null && crop?.dice ? await new Roll(rows.map(() => `(${crop.dice})`).join(" + ")).evaluate() : null;
  const fee = gp ?? roll?.total ?? 0;
  await addRows(domain, rows, () => ({ "system.month.recruiting": true, "system.treasuryGp": (domain.system.treasuryGp ?? 0) - fee }));
  await card(domain, { title: loc("called.mercenary", { type: troopName(type, people) }), rows: partRows(rows), total: loc("troops"), lines: [loc("fee", { gp: gpText(fee) }), loc("offerLine"), "RR 427-428"] }, roll ? [roll] : []);
}

/** The mercenaries of a type and a people the domain's whole realm still holds, those already sought taken off; none where the people has no such troops (RR 429). */
export function cropOf(/** @type {DomainActor} */ domain, /** @type {string} */ type, people = peopleOfLand(domain.system.land)) {
  const crop = realmCrop(type, realmFamilies(domain), table("realmMercenaries", "armyTables"), table("realmHiringCost", "armyTables"));
  const sought = domain.system.levies.filter((row) => row.kind === "mercenary" && row.type === type && peopleIn(row.people) === people).reduce((n, { troops }) => n + troops, 0);
  return crop && { ...crop, troops: army()?.fights(type, people) === false ? 0 : Math.max(0, crop.troops - sought) };
}

/* ------------------------- those who arrive ------------------------- */

/** The company of the same call, or a new one the ruler leads, keeping the domain's garrison until a hand sends it elsewhere. */
async function companyFor(/** @type {DomainActor} */ domain, /** @type {Levy} */ { kind, shift, calledAt }) {
  const service = army();
  const ruler = rulerOf(domain);
  const same = /** @type {Group[]} */ (worldGroups()).find(({ system }) => system.stacks.some(({ service: own }) => own.source === kind && own.domain === domain.uuid && own.raisedAt === (calledAt ?? 0)));
  if (same || !service) return same ?? null;
  const { conscriptLoyalty } = levyFigures() ?? {};
  const loyalty = conscriptLoyalty?.loyalty;
  const group = await service.newCompany(ruler, {
    name: loc(`named.${kind}`, { name: domain.name }),
    ownership: domain.ownership,
    // A clanhold's mood moves its warriors' morale alone (RR 433).
    ...(loyalty === undefined ? {} : { loyalty: loyalty + (kind === "clanhold" ? 0 : shift) }),
  });
  await group?.setFlag(MODULE_ID, FLAG_GARRISON, domain.uuid);
  return group;
}

/** Those called back from home leave the body that stayed there. */
async function comeBack(/** @type {Levy} */ { groupUuid, stackKey, troops }) {
  const service = army();
  const group = /** @type {Group | null} */ (wholeDoc(groupUuid));
  const here = group?.system.stackOf(stackKey)?.size.current ?? 0;
  if (!service || !group || here === 0) return;
  const key = troops >= here ? stackKey : await service.split(group, stackKey, troops);
  if (!key) return;
  await service.setService(group, key, { home: false });
  await service.fold(group);
}

/** The parts of one domain join one after another, so the first has made the company the next looks for. */
const arrivals = keyedLanes();

/** New troops stand in their company, a clanhold's veterans apart. */
async function stand(/** @type {DomainActor} */ domain, /** @type {Levy} */ levy) {
  const service = army();
  const group = await companyFor(domain, levy);
  if (!service || !group) return;
  const { kind, type, troops, shift, qualify, calledAt } = levy;
  const people = peopleIn(levy.people);
  // Only humans have veterans apart: a dwarf or an elf is one already, and no page prints a beastman one (RR 429-430).
  const mixed = kind === "clanhold" && people === HUMAN;
  const figures = levyFigures();
  // A share of the whole call, so parts rounded apart lose no veteran.
  const before = mixed ? group.system.stacks.filter(({ service: own }) => own.raisedAt === (calledAt ?? 0)) : [];
  const came = (/** @type {typeof before} */ bodies) => bodies.reduce((n, { size }) => n + size.current, 0);
  const veterans = mixed ? Math.min(troops, Math.max(0, veteransAmong(came(before) + troops, figures) - came(before.filter(({ service: own }) => own.veteran === true)))) : 0;
  const untrained = type === UNTRAINED;
  for (const [count, veteran] of /** @type {const} */ ([[troops - veterans, false], [veterans, true]])) {
    if (count === 0) continue;
    await service.addTroops(group, {
      type, veteran, people, count, source: /** @type {Source} */ (kind), unpaid: kind === "clanhold",
      ...(untrained ? { morale: figures?.conscript?.morale ?? null, hitDie: figures?.conscript?.hitDie ?? "" } : {}),
      service: { domain: domain.uuid, raisedAt: calledAt ?? 0, shift, ...(qualify === 1 ? {} : { qualify }) },
    });
  }
  await service.fold(group);
}

/** Mercenaries found wait on the market of the realm's largest town for an offer; answers what became of them. */
async function market(/** @type {DomainActor} */ domain, /** @type {Levy} */ { type, people, troops }) {
  const places = /** @type {{uuid: string}[]} */ (/** @type {unknown} */ (domain.system.holdings)).flatMap(({ uuid }) => {
    const place = /** @type {(Actor.Stored & {system: {market?: {urbanFamilies?: number | null} | null}}) | null} */ (uuid ? wholeDoc(uuid) : null);
    return place?.system.market ? [place] : [];
  });
  const [town] = places.toSorted((a, b) => (b.system.market?.urbanFamilies ?? 0) - (a.system.market?.urbanFamilies ?? 0));
  if (!town) return { placed: false, outcome: loc("noTown") };
  const answer = await army()?.offer(town, { type, people: peopleIn(people), troops, leader: domain.system.rulerUuid });
  return answer?.error ? { placed: false, outcome: loc("notPlaced", { name: town.name }) } : { placed: true, outcome: loc("waits", { name: town.name }) };
}

/**
 * Bring in those who are due, or every one named, and say who came.
 * @param {DomainActor} domain
 * @param {{ids?: string[]}} [named] rows a hand brings in early
 * @returns {Promise<void>}
 */
async function bringInHere(domain, { ids } = {}) {
  const isDue = (/** @type {Levy} */ { id, dueAt }) => ids?.includes(id) ?? (dueAt !== null && dueAt <= game.time.worldTime);
  if (!plainLevies(domain).some(isDue)) return;
  await army()?.ready();
  /** @type {Levy[]} */
  let due = [];
  // The rows leave the list first, so a second press brings nobody in twice.
  await inTurn(domain, async () => {
    const rows = plainLevies(domain);
    due = rows.filter(isDue);
    await domain.update(/** @type {never} */ ({ "system.levies": rows.filter((row) => !isDue(row)) }));
  });
  /** @type {RollCardRow[]} */
  const rows = [];
  for (const levy of due) {
    let outcome = loc("joined");
    if (levy.kind === "mercenary") {
      const found = await market(domain, levy);
      ({ outcome } = found);
      if (!found.placed) await addRows(domain, [{ ...levy, dueAt: null }]);
    } else await (levy.stackKey ? comeBack(levy) : stand(domain, levy));
    rows.push({ name: loc(`kind.${levy.kind}`), detail: troopName(levy.type, levy.people), total: String(levy.troops), outcome });
  }
  await card(domain, { title: loc("arrived"), rows, total: loc("troops"), lines: ["RR 427-434"] });
}

/** A company is an actor, so a seat that may not create one has the Judge's client stand the troops up; with none connected nothing is written. */
const onJudgesSeat = async (/** @type {DomainActor} */ domain, /** @type {{ids?: string[], muster?: Mustered}} */ ask) => {
  await executeAsGM("domainTroops", { domainUuid: domain.uuid, ...ask });
};

/** @type {typeof bringInHere} `bringInHere` in the domain's turn, on a seat that can make the company. */
const bringIn = (domain, named = {}) => (game.user.can("ACTOR_CREATE") ? arrivals(domain.uuid, () => bringInHere(domain, named)) : onJudgesSeat(domain, named));

export const joinLevies = /** @type {typeof bringIn} */ (/** @type {unknown} */ (levySet.command(bringIn)));

/* ------------------------- those who stand already ------------------------- */

/**
 * Stand troops nobody levied or hired in a company of their own: a vassal's, or those a name attracted (RR 433).
 * @param {DomainActor} domain
 * @param {Mustered} said
 * @returns {Promise<void>}
 */
export async function musterTroops(domain, said) {
  const { source, type, troops, veteran, fanatic, from } = said;
  const people = peopleIn(said.people);
  const service = army();
  if (!service || troops <= 0) {
    notifyGuidance("warn", loc("none"));
    return;
  }
  if (!game.user.can("ACTOR_CREATE")) {
    await onJudgesSeat(domain, { muster: said });
    return;
  }
  await service.ready();
  const figures = source === "follower" ? levyFigures()?.follower : undefined;
  const loyalty = fanatic ? figures?.fanaticLoyalty : figures?.loyalty;
  const shift = (fanatic ? figures?.fanaticMorale : figures?.morale) ?? 0;
  const group = await service.newCompany(rulerOf(domain), { name: from || loc(`named.${source}`, { name: domain.name }), ownership: domain.ownership, ...(loyalty === undefined ? {} : { loyalty }) });
  if (!group) return;
  // A vassal's troops are paid by the vassal who sent them.
  await service.addTroops(group, { type, veteran: veteran && people === HUMAN, people, count: troops, source, unpaid: source === "vassal", ...(shift === 0 ? {} : { service: { shift } }) });
  await card(domain, { title: loc("mustered"), rows: [{ name: group.name, detail: troopName(type, people), total: String(troops), outcome: loc("joined") }], total: loc("troops"), lines: ["RR 433"] });
}

/** Those who may send troops by hand, as a relayed press is held to. */
const SENDERS = /** @type {const} */ (["vassal", "follower", "mercenary"]);

/** The longest name of a sender a relayed press may leave on a company. */
const SENDER_LENGTH = 80;

/** @type {(said: unknown) => string} A relayed word, empty where it is no text. */
const textIn = (said) => (typeof said === "string" ? said : "");

/** A relayed muster as plain values, null where it names no sender or no known troop type. */
function plainMuster(/** @type {{[key in keyof Mustered]?: unknown} | undefined} */ said) {
  const source = SENDERS.find((each) => each === said?.source);
  const type = textIn(said?.type);
  const people = peopleIn(said?.people);
  if (!source || !army()?.types(people).includes(type)) return null;
  return { source, type, people, troops: Math.trunc(Number(said?.troops) || 0), veteran: said?.veteran === true, fanatic: said?.fanatic === true, from: textIn(said?.from).slice(0, SENDER_LENGTH) };
}

// The Judge's side of a player's press: the sender must own the domain, whose owners own the company.
registerHandler("domainTroops", async (/** @type {{domainUuid?: string, ids?: unknown, muster?: {[key in keyof Mustered]?: unknown}, requestUserId?: string | null}} */ { domainUuid = "", ids, muster, requestUserId = null }) => {
  const domain = /** @type {DomainActor | null} */ (wholeDoc(domainUuid));
  if (!domain || allDomains().every(({ uuid }) => uuid !== domainUuid) || !senderOwns(requestUserId, /** @type {never} */ (domain))) return;
  if (Array.isArray(ids)) await joinLevies(domain, { ids: ids.map(String) });
  await army()?.ready();
  const said = plainMuster(muster);
  if (said) await musterTroops(domain, said);
});

/** Send the domain's militia home: they keep what they learned and what they carry, and are paid nothing there (RR 432). */
export const sendHome = (/** @type {Group} */ group, /** @type {string} */ stackKey) => army()?.setService(group, stackKey, { home: true });

/** Let troops go for good: a domain's own people may be called again. */
export const release = async (/** @type {Group} */ group, /** @type {string} */ stackKey) => army()?.dropTroops(group, stackKey, group.system.stackOf(stackKey)?.size.current ?? 0);

/**
 * Count those a levy lost against the domain that gave them: only new families replace them (RR 430).
 * @param {{domain?: string, source?: string}} service what the lost body's service said
 * @param {number} fallen
 */
export async function countLost({ domain: uuid = "", source = "" }, fallen) {
  const domain = /** @type {DomainActor | null} */ (wholeDoc(uuid));
  if (!domain || (source !== "conscript" && source !== "militia" && source !== "clanhold")) return;
  await inTurn(domain, () => domain.update(/** @type {never} */ ({ [`system.levyDead.${source}`]: domain.system.levyDead[source] + fallen })));
}

/** Watch the clock for levies that arrive and the groups for levies that fall. Called once. */
export function installLevies() {
  onWorldTimeAdvanced(automated("automateLevyArrivals", () => {
    for (const domain of /** @type {DomainActor[]} */ (/** @type {unknown} */ (allDomains()))) joinLevies(domain).catch(console.error);
  }));
  Hooks.on(/** @type {never} */ (GROUP_HOOKS.CASUALTY), /** @type {never} */ (automated("automateLevyFallen", (/** @type {Group} */ group, /** @type {number} */ fallen, /** @type {string} */ stackKey) => {
    if (isPrimaryGM()) countLost(group.system.stackOf(stackKey)?.service ?? {}, fallen).catch(console.error);
  })));
}
