// @ts-check
/* global game */
/**
 * What the window of a fight in the wilds draws, page by page: every figure
 * beside what it was worked from, gold where a hand put another over it.
 */
import { worldTableSocket } from "../lib/board-tables.mjs";
import { formulaBounds } from "../lib/dice-bounds.mjs";
import { heldView, socketListView, socketView } from "../lib/document-socket.mjs";
import { gpLabel } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { scaleOf } from "../lib/scale.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { battleSet } from "./battle.mjs";
import { SHOWS } from "./data/fight-data.mjs";
import { FIGHT_PREFIX, diceOf, employersOf, gainsOf, optionsNow, partyNamed, shakes, treasureOf } from "./fight.mjs";
import { PREPARED, hurtFor, oddsOf, spoilsOf } from "./fight-logic.mjs";
import { tablesNow } from "./foray.mjs";
import { LOST } from "./foray-logic.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight.mjs").FightSystem} FightSystem */
/** @typedef {import("./fight.mjs").Goer} Goer */
/** @typedef {ReturnType<typeof import("./fight.mjs").fightNow>} Now */

const loc = makeLoc(FIGHT_PREFIX);
const FULL = 100;
/** From how many on a seat that is no Judge's reads a round number of creatures, and to what. */
const ROUND_FROM = 20;
const ROUND_TO = 10;

/** The sockets of the window, by what each takes. */
export const SOCKETS = Object.freeze({ parties: "fight-parties", heroes: "fight-heroes", rear: "fight-rear", units: "fight-units", foes: "fight-foes", items: "fight-items", results: "fight-results", unit: "fight-unit-", foe: "fight-foe-" });

/** The page each line of the ledger is on. */
const PAGES = Object.freeze({ base: "base", challenge: "challenge", army: "army", weary: "weary", later: "later", split: "split", reason: "reason", roles: "roles", prepared: "roles", reasonAdd: "reason" });

/**
 * A figure in its field: what a hand typed, or the worked one, with the way back to it.
 * @param {string} path the field it writes, under the item's system
 * @param {{worked: number | null, value: number | null, typed: boolean}} figure
 * @param {(n: number) => string} [say]
 */
const fieldOf = (path, { worked, value, typed }, say = String) => ({ path, typed, shown: value === null ? "" : say(value), worked: worked === null ? loc("unread") : say(worked) });

/** One line of who goes, as the bucket draws it. */
const goerRow = (/** @type {Goer} */ { uuid, name, img, level, employer }) => ({ uuid, name, img, caption: loc(employer === null ? "level" : "hirelingLevel", { level: String(level) }) });

/**
 * The Forces page: who goes, what they met, and the lair's marks.
 * @param {FightItem} item
 * @param {Now} now
 * @param {{editable: boolean, judge: boolean}} seat
 */
export function forcesView({ system }, now, { editable, judge }) {
  const options = optionsNow();
  const front = now.heroes.filter(({ rear }) => !options.rear || !rear);
  const rear = options.rear ? now.heroes.filter((one) => one.rear) : [];
  const list = (/** @type {string} */ key, /** @type {string} */ name, /** @type {string} */ icon, /** @type {object[]} */ rows) => socketListView({ key, legend: loc(name), icon, hint: loc(`${name}Drop`), editable, listed: true, rows: /** @type {never} */ (rows) });
  const led = new Set(now.units.map(({ id }) => id));
  return {
    count: loc("takePart", { n: String(now.participants) }),
    parties: list(SOCKETS.parties, "parties", "fa-people-group", system.parties.map((id) => {
      const party = /** @type {{name: string, actorId?: string} | null} */ (partyNamed(id));
      return { uuid: party?.actorId ? `Actor.${party.actorId}` : "", name: party?.name ?? "", img: game.actors.get(party?.actorId ?? "")?.img ?? "" };
    })),
    heroes: list(SOCKETS.heroes, "heroes", "fa-user", front.map(goerRow)),
    rear: options.rear ? list(SOCKETS.rear, "rear", "fa-person-walking-arrow-loop-left", rear.map(goerRow)) : null,
    out: now.goers.filter(({ going }) => !going).map(({ uuid, name }) => ({ uuid, name })),
    units: system.units.map((unit) => ({
      ...unit,
      held: heldView({ key: `${SOCKETS.unit}${unit.id}`, legend: loc("platoon"), uuid: unit.uuid, name: unit.name || loc("platoon") }),
      idle: judge && !led.has(unit.id),
    })),
    unitDrop: socketView({ key: SOCKETS.units, legend: loc("platoons"), hint: loc("platoonsDrop"), editable, listed: true }),
    troops: editable || system.units.length > 0,
    foes: system.foes.filter(({ shown }) => judge || shown).map((foe) => ({
      ...foe,
      about: loc("about", { n: String(foe.count < ROUND_FROM ? foe.count : Math.round(foe.count / ROUND_TO) * ROUND_TO) }),
      held: heldView({ key: `${SOCKETS.foe}${foe.id}`, legend: loc("creature"), uuid: judge ? foe.uuid : "", name: foe.name || loc("creature") }),
    })),
    foeDrop: socketView({ key: SOCKETS.foes, legend: loc("met"), hint: loc("metDrop"), editable, listed: true }),
    worth: fieldOf("hand.xpTotal", { worked: worthNow(system), value: now.worth, typed: system.hand.xpTotal !== null }),
    lair: system.lair,
  };
}

/** What the creatures are worth by their rows, whatever a hand put over it. */
const worthNow = (/** @type {FightSystem} */ { foes }) => (foes.length === 0 || foes.some(({ xp }) => xp === null) ? null : foes.reduce((sum, { count, xp }) => sum + count * (xp ?? 0), 0));

/** What the platoons are rated together, and whether that counts no further. */
const ratingSays = (/** @type {Now} */ now) => (now.units.length > 0 ? loc(now.moved.some(({ held }) => held) ? "from.ratingHeld" : "from.rating", { n: String(now.units.reduce((sum, { worth }) => sum + worth, 0)) }) : loc("from.noPlatoons"));

/**
 * The lines of the difficulty and of the dice, each with what it was read from.
 * @param {FightSystem} system
 * @param {Now} now
 */
function ledgerOf(system, now) {
  const { figures, steps } = tablesNow();
  const { hand } = system;
  /** @type {(key: string, own: object) => object} */
  const line = (key, own) => ({ key, label: loc(`line.${key}`), tip: loc(`tip.${key}`), page: loc(`page.${/** @type {Record<string, string>} */ (PAGES)[key] ?? key}`), ...own });
  /** @type {Record<string, object>} */
  const from = {
    challenge: { say: loc("from.xp"), figure: fieldOf("hand.xpTotal", { worked: worthNow(system), value: now.worth, typed: hand.xpTotal !== null }) },
    army: { said: ratingSays(now) },
    weary: { plain: { path: "weary", shown: system.weary }, unit: loc("from.days") },
    later: { figure: fieldOf("earlier", { worked: now.counted, value: system.earlier ?? now.counted, typed: system.earlier !== null }), unit: loc("from.fights") },
    split: { splits: now.most > 1 && !system.splitThrown, plain: now.most > 1 ? { path: "parts", shown: system.parts } : null, unit: now.most > 1 ? loc("from.parts") : "", said: now.most > 1 ? "" : loc("from.whole") },
    roles: { blank: { path: "missing", shown: system.missing ?? "" }, unit: loc("from.missing") },
    prepared: { choices: ["", ...Object.keys(PREPARED)].map((id) => ({ value: id, label: loc(`prepared.${id || "none"}`), selected: id === system.prepared })) },
  };
  const box = (/** @type {import("./fight-logic.mjs").Line} */ { key, held: _held, ...figure }) => (key === "reason" || key === "reasonAdd"
    ? { path: key === "reason" ? "reasonSteps" : "reasonAdd", shown: signed(figure.value), typed: false, worked: "" }
    : fieldOf(`hand.${key}`, figure, signed));
  const reason = now.moved.find(({ key }) => key === "reason");
  const reasonAdd = now.adds.find(({ key }) => key === "reasonAdd");
  const typed = (/** @type {"strength" | "level"} */ key, /** @type {number | null} */ worked, /** @type {number | null} */ value) => fieldOf(`hand.${key}`, { worked, value, typed: hand[key] !== null });
  return {
    base: line("base", {
      strength: typed("strength", now.strength.worked, now.strength.value), level: typed("level", now.workedLevel, now.level),
      steps: steps.map(({ name }, at) => ({ value: at, label: name, selected: Math.min(Math.max(now.column ?? -1, 0), steps.length - 1) === at && now.column !== null })),
      typed: hand.base !== null, worked: now.found === null ? loc("unread") : steps[Math.min(Math.max(now.found, 0), steps.length - 1)]?.name ?? "",
    }),
    rows: [
      ...now.moved.filter((one) => one !== reason).map((one) => line(one.key, { ...from[one.key], steps: box(one) })),
      ...now.adds.filter((one) => one !== reasonAdd).map((one) => line(one.key, { ...from[one.key], adds: box(one) })),
      ...(reason ? [line("reason", { reason: true, words: system.reason, steps: box(reason), adds: reasonAdd ? box(reasonAdd) : null })] : []),
    ],
    hard: now.difficulty?.name ?? "",
    shift: signed(now.moved.reduce((sum, { value }) => sum + value, 0)),
    off: now.difficulty && now.difficulty.off > 0 ? loc("beyond", { n: String(now.difficulty.off), each: signed(0 - Number(figures["offTable"] ?? 0)) }) : "",
    difficulty: signed(now.difficulty?.modifier ?? 0),
    total: fieldOf("hand.modifier", { worked: now.worked, value: now.modifier, typed: hand.modifier !== null }, signed),
  };
}

/**
 * The results the roll can come to: in how many ways, whom it wounds and what it wins.
 * @param {FightItem} item
 * @param {Now} now
 */
function resultsOf(item, now) {
  const tables = tablesNow();
  const { ways, counts } = oddsOf(tables.outcomes, diceOf(item), now.modifier);
  const most = Math.max(1, ...counts.values());
  const rows = tables.outcomes.map((outcome) => {
    const lost = outcome.id === LOST;
    const { min = 0, max = 0 } = formulaBounds(outcome.wounds) ?? {};
    const [least, worst] = [min, max].map((n) => hurtFor(n, now.participants, tables.figures));
    const { gp } = spoilsOf(tables, { outcome, worth: now.worth ?? 0, level: now.level, lair: item.system.lair });
    const count = counts.get(outcome.id) ?? 0;
    let wounds = least === worst ? String(worst) : loc("range", { least: String(least), most: String(worst) });
    if (lost) wounds = loc("allDead");
    return { name: outcome.name, count: ways > 0 ? count || loc("never") : "—", bar: Math.round((FULL * count) / most), never: ways > 0 && count === 0, wounds, gp: gp > 0 ? gpLabel(gp) : loc("none") };
  });
  return { rows, ways: ways > 0 ? loc("waysOf", { n: String(ways) }) : loc("ways") };
}

/**
 * The One roll page.
 * @param {FightItem} item
 * @param {Now} now
 * @param {{editable: boolean, redraw: () => void}} seat
 */
export function rollView(item, now, { editable, redraw }) {
  const { steps } = tablesNow();
  const at = (/** @type {number | null} */ column) => (column === null || steps.length === 0 ? null : Math.min(Math.max(column, 0), steps.length - 1));
  const began = at(now.column);
  const stands = now.column === null ? null : at(now.column + now.moved.reduce((sum, { value }) => sum + value, 0));
  const table = worldTableSocket("forays.outcomes", { name: SOCKETS.results, legend: loc("resultsFrom"), written: redraw });
  const last = optionsNow().rear && now.units.length > 0 ? now.heroes.filter(({ rear }) => rear) : [];
  const chip = (/** @type {{name: string}} */ { name }) => name || loc("platoon");
  return {
    editable,
    scale: steps.length === 0 ? null : scaleOf({ label: loc("difficulty"), steps: steps.map(({ name, modifier }, value) => ({ value, label: name, mark: signed(modifier), why: [value === began && loc("began"), value === stands && loc("stands")].filter(Boolean).join(", ") })), on: stands }),
    ledger: ledgerOf(item.system, now),
    dice: { path: "dice", shown: diceOf(item), typed: item.system.dice !== "", worked: String(tablesNow().figures["dice"] ?? "") || loc("unread") },
    results: resultsOf(item, now),
    table: table?.view ?? null, socket: table?.socket ?? null,
    first: [...now.heroes.filter((hero) => !last.includes(hero)), ...now.units].map(chip).join(", "),
    last: last.map(chip).join(", "),
    blank: steps.length === 0 ? loc("blank") : "",
  };
}

/** The name and the picture of a document that may be gone. */
const pictured = (/** @type {string} */ uuid, name = "") => {
  const doc = /** @type {{name?: string, img?: string | null} | null} */ (docOf(uuid));
  return { name: doc?.name ?? name, img: doc?.img ?? "" };
};

/**
 * The wounds and loyalties somebody still throws for.
 * @param {FightSystem} system
 */
function owedOf({ units, state, result }) {
  const done = new Set(result.done);
  const wounds = result.lost ? [] : result.hurt.map((uuid) => ({ key: uuid, uuid, ...pictured(uuid), why: loc("still.wound"), act: "fightWound", label: loc("mortalWounds"), done: done.has(uuid), waits: false, tip: loc("still.woundTip") }));
  const groups = new Map(result.units.flatMap((toll) => {
    const unit = units.find(({ id }) => id === toll.id);
    return unit && !result.lost && shakes(unit, toll) ? [[unit.groupUuid, unit]] : [];
  }));
  const loyal = [...groups].map(([uuid, unit]) => ({ key: uuid, uuid, ...pictured(uuid, unit.name), why: loc("still.loyalty"), act: "fightLoyalty", label: loc("loyalty"), done: done.has(uuid), waits: state !== "applied", tip: loc(state === "applied" ? "still.loyaltyTip" : "still.loyaltyWaits") }));
  return [...wounds, ...loyal];
}

/**
 * The experience, one row for those who take the same.
 * @param {FightItem} item
 */
async function gainsView(item) {
  const { rows, excluded } = await gainsOf(item);
  /** @type {Map<string, {names: string[], uuids: string[], share: number, xp: number, worked: number, typed: boolean}>} */
  const groups = new Map();
  for (const row of rows) {
    const { uuid = "" } = /** @type {{uuid?: string}} */ (/** @type {unknown} */ (row.actor));
    const key = [row.share, row.xp, row.worked, row.typed].join("|");
    const group = groups.get(key) ?? { names: [], uuids: [], share: row.share, xp: row.xp, worked: row.worked, typed: row.typed };
    group.names.push(row.name);
    group.uuids.push(uuid);
    groups.set(key, group);
  }
  return {
    rows: [...groups.values()].map(({ names, uuids, share, xp, worked, typed }) => ({ names: names.join(", "), share: loc("shareEach", { n: share.toLocaleString(game.i18n.lang) }), figure: { path: "gains", uuids: uuids.join(" "), shown: String(xp), worked: String(worked), typed } })),
    none: /** @type {{name: string}[]} */ (excluded).map(({ name }) => name).join(", "),
  };
}

/**
 * The treasure's rows: coin, magic, what was dropped in, and what is taken in parts.
 * @param {FightSystem} system
 * @param {boolean} editable
 */
function treasureView(system, editable) {
  const { result } = system;
  const { coin, left, away, parts, sent, each } = treasureOf(system);
  return {
    coin: String(coin), share: result.hoard ? loc("hoardThrown") : loc("shareOf", { n: String(result.share ?? 0) }), mayHoard: editable && system.lair && !result.hoard && !result.thrown && !result.lost,
    magic: result.magic ?? 0, magicSays: loc(result.thrown ? "magicThrown" : "magicOn", { letter: result.letter || "—" }), mayMagic: editable && !result.thrown && Boolean(result.magic && result.letter),
    items: socketListView({ key: SOCKETS.items, legend: loc("items"), icon: "fa-gem", hint: loc("itemsDrop"), editable, rows: /** @type {never} */ (result.items.map((uuid) => ({ uuid }))) }),
    partsOn: optionsNow().parts && coin > 0, parts: result.parts, partsGp: parts, left: gpLabel(left),
    full: sent && left > 0 ? loc("fullShares", { shares: String(sent.shares), each: gpLabel(each), here: String(sent.shares - sent.employers.length), names: employersOf(sent.employers), away: gpLabel(away) }) : "",
  };
}

/** How many of a platoon stand now, before anyone recovers. */
const leftOf = (/** @type {number} */ still, /** @type {number} */ before) => loc("leftOf", { still: String(still), before: String(before) });

/**
 * The Aftermath page; `rolled` is false until there is a result to look over.
 * @param {FightItem} item
 * @param {boolean} editable
 */
export async function afterView(item, editable) {
  await battleSet.load();
  const { system } = item;
  const { result, state } = system;
  if (state !== "rolled" && state !== "applied") return { rolled: false, evaded: state === "evaded", editable };
  const units = result.units.flatMap((toll) => {
    const unit = system.units.find(({ id }) => id === toll.id);
    if (!unit) return [];
    const before = unit.men;
    return [{ ...toll, name: unit.name || loc("platoon"), before, still: before === null ? null : before - (toll.fell ?? 0), left: before === null ? "—" : leftOf(before - (toll.fell ?? 0), before), happened: loc(`happened.${toll.happened}`), bad: toll.happened === "wounded" || toll.happened === "slain", owed: toll.happened === "owed" }];
  });
  const sum = (/** @type {"before" | "fell" | "back" | "still"} */ key) => units.reduce((n, row) => n + (Number(row[key]) || 0), 0);
  return {
    rolled: true, editable, applied: state === "applied",
    name: result.name, lost: result.lost, trace: result.total === null ? loc("byHand") : loc("rolledTotal", { trace: result.trace, total: String(result.total) }),
    units, sums: units.length > 1 ? { fell: sum("fell"), left: leftOf(sum("still"), sum("before")), back: sum("back") } : null,
    still: owedOf(system),
    gains: await gainsView(item),
    trooper: units.length > 0 && !result.lost ? String(result.trooper ?? "") : null,
    treasure: result.lost ? null : treasureView(system, editable),
  };
}

/** What the foot offers on each page. */
export function footView(/** @type {FightItem} */ item, /** @type {Now} */ now, /** @type {{editable: boolean, page: string}} */ { editable, page }) {
  const { state, shows, parties } = item.system;
  const open = editable && state !== "applied";
  let why = "";
  if (now.heroes.length === 0) why = loc("need.heroes");
  else if (tablesNow().outcomes.length === 0) why = loc("need.results");
  else if (now.modifier === null) why = loc("need.met");
  return {
    shows: page === "roll" && editable ? SHOWS.map((id) => ({ id, label: loc(`shows.${id}`), on: shows === id })) : null,
    evade: open && page !== "after" && state !== "rolled" && parties.length > 0,
    roll: open && page === "roll", why, again: state === "rolled",
    next: open && page === "forces",
    apply: open && page === "after" && state === "rolled",
    says: editable ? "" : loc("judgeChooses"),
  };
}
