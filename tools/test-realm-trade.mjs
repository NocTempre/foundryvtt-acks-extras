// @ts-check
/**
 * A realm's trade: what a charter of monopoly gives its holder in the realm's
 * markets and what stands against granting one, and the loyalty a vassal starts
 * from by its lord's range of trade. The world and every figure in it are made
 * up; nothing here is a printed value.
 */
import { echoWords, partyFoundry } from "./foundry-mock.mjs";
import { same, holds, passed } from "./suite.mjs";

/** @typedef {import("../scripts/domains/month.mjs").DomainActor} DomainActor */
/** @typedef {import("../scripts/domains/charter-logic.mjs").Charter} Charter */
/** @typedef {import("../scripts/domains/fealty-logic.mjs").Typed} Typed */
/** @typedef {{id: string, uuid: string, name: string, type: string, system: object}} Being */

const nothing = () => undefined;
const foundry = partyFoundry();
const game = { i18n: echoWords, settings: { get: nothing, register: nothing }, user: { isGM: true }, time: { worldTime: 0 }, actors: /** @type {Being[]} */ ([]), scenes: /** @type {object[]} */ ([]), items: [], packs: [], modules: new Map() };
Object.assign(globalThis, { foundry, game, ChatMessage: nothing, CONFIG: { Actor: { dataModels: { character: { schema: { getField: () => ({ min: -4, max: 4 }) } } } } }, CONST: { GRID_TYPES: {}, DOCUMENT_OWNERSHIP_LEVELS: {} }, Hooks: { on: nothing, once: nothing, callAll: nothing } });
Object.assign(globalThis, { fromUuidSync: (/** @type {string} */ uuid) => game.actors.find((actor) => actor.uuid === uuid) ?? null });
const { charterTerms, clashesFor, grantCharter, revokeCharter, changeCharter, inRealm } = await import("../scripts/domains/charters.mjs");
const { clashesOf } = await import("../scripts/domains/charter-logic.mjs");
const { fealtyFrom } = await import("../scripts/domains/fealty-logic.mjs");
const { seatOf, standingOf } = await import("../scripts/domains/fealty.mjs");
const { tradeFavour } = await import("../scripts/markets/engine/trade-terms.mjs");
const { registerAutomations } = await import("../scripts/lib/automations.mjs");
const { registerTable } = await import("../scripts/lib/tables.mjs");
const services = await import("../scripts/lib/services.mjs");

const TABLES = {
  favorsDuties: { rows: [{ name: "Sole Trade", side: "favor", charter: true }, { name: "Feast", side: "favor" }] },
  monopolyCharter: { volume: 7, steps: 4 },
  strangerVassal: { near: 1, far: -5 },
};
const RANGES = { rangeOfTrade: { rows: [[2, 40, 90], [5, 15, 30]].map(([marketClass, road, water]) => ({ marketClass, road: String(road), water: String(water) })) } };
const giveTables = (/** @type {Record<string, unknown>} */ figures) => {
  for (const [id, tables] of Object.entries({ domain: figures, demand: RANGES, senate: { figures: { vassalLoyalty: -2 } } })) registerTable({ id, tables }, { source: "world" });
};

const NOTHING_TYPED = Object.freeze({ miles: null, water: false, range: "", loyalty: null });
/** @type {(id: string, type: string, system: object) => Being} */
const actor = (id, type, system) => ({ id, uuid: `Actor.${id}`, name: id, type, documentName: "Actor", img: "", items: [], system, flags: {}, getFlag: nothing });
/** @type {(id: string, o?: {ruler?: string, liege?: string, places?: string[], kind?: string, hidden?: boolean}) => DomainActor} */
function domain(id, { ruler = "", liege = "", places = [], kind = "", hidden = false } = {}) {
  const uuids = places.map((place) => `Actor.${place}`);
  const system = {
    rulerUuid: ruler && `Actor.${ruler}`, parentUuid: liege && `Actor.${liege}`, favors: [], land: { kind }, fealty: { ...NOTHING_TYPED }, territory: [],
    holdings: uuids.map((uuid) => ({ uuid, name: "", families: null, marketClass: null, hidden })), holdsPlace: (/** @type {string} */ uuid) => uuids.includes(uuid),
  };
  Object.assign(system, { toObject: () => structuredClone({ favors: system.favors }) });
  const made = actor(id, "acks-extras.domain", system);
  return /** @type {DomainActor} */ (/** @type {unknown} */ (Object.assign(made, {
    update: (/** @type {{ "system.favors": never[] }} */ changes) => {
      system.favors = changes["system.favors"];
      return Promise.resolve();
    },
  })));
}
/** @type {(id: string, marketClass: number, urbanFamilies: number) => Being} */
const town = (id, marketClass, urbanFamilies) => actor(id, "acks-extras.location", { marketClass, market: { urbanFamilies, goods: { tradeRoutes: [] } } });
const person = (/** @type {string} */ id, retainer = {}) => actor(id, "character", { retainer, details: {} });
const SIZE = 100;
/** @type {(spots: Record<string, number>) => object} a map in miles along one line */
const mapOf = (spots) => ({
  id: "map", uuid: "Scene.map", visible: true, tokenVision: false, walls: [], regions: [], background: { src: "" }, dimensions: { sceneX: 0, sceneY: 0, sceneWidth: 9000, sceneHeight: 900, size: SIZE },
  tokens: Object.entries(spots).map(([actorId, x]) => ({ actorId, x: x * SIZE - 50, y: 50, width: 1, height: 1, getCenterPoint: () => ({ x: x * SIZE, y: 100 }) })),
  grid: { size: SIZE, sizeX: SIZE, sizeY: SIZE, distance: 1, units: "mi", type: 1, isHexagonal: false, measurePath: (/** @type {{x: number, y: number}[]} */ [a, b]) => ({ distance: Math.abs((a?.x ?? 0) - (b?.x ?? 0)) / SIZE }) },
});

/** A king over a duke over a baron, a rival beside the duke and an earl beside the baron. */
function realm() {
  const held = {
    crown: domain("crown", { ruler: "king", places: ["capital", "hamlet"] }), duchy: domain("duchy", { ruler: "duke", liege: "crown", places: ["harbour"] }), rival: domain("rival", { ruler: "rook", liege: "crown", places: ["outpost"] }),
    barony: domain("barony", { ruler: "baron", liege: "duchy", places: ["mill"] }), earldom: domain("earldom", { ruler: "earl", liege: "duchy" }),
    capital: town("capital", 2, 900), hamlet: town("hamlet", 5, 60), harbour: town("harbour", 5, 300), outpost: town("outpost", 5, 200), mill: town("mill", 5, 90),
    king: person("king"), duke: person("duke"), rook: person("rook"), baron: person("baron"), earl: person("earl"),
  };
  Object.assign(game, { actors: Object.assign(Object.values(held), { get: (/** @type {string} */ id) => game.actors.find((one) => one.id === id) }), scenes: [], user: { isGM: true } });
  return held;
}
/** @type {Record<string, unknown>} */
let switches = {};
game.settings.get = /** @type {never} */ ((/** @type {string} */ _scope, /** @type {string} */ key) => switches[key]);
registerAutomations();
giveTables(TABLES);
services.register("trade-charters", { of: charterTerms });

/** Grant a domain a charter over some goods. */
async function grant(/** @type {DomainActor} */ to, /** @type {string[]} */ goods, /** @type {Partial<Charter>} */ more = {}) {
  await grantCharter(to, "Charter");
  const { id } = /** @type {{id: string}} */ (to.system.favors.at(-1));
  await changeCharter(to, id, () => ({ goods, ...more }));
  return id;
}

// --- a charter in the realm's markets
{
  const { duchy, duke, baron, capital, harbour, mill, outpost } = realm();
  const id = await grant(duchy, ["salt"]);
  same("the ruler gets the page's figures at home", charterTerms(harbour, duke, "salt"), { volume: 7, steps: 4, name: "duchy" });
  same("and in a vassal's market below", charterTerms(mill, duke, "salt")?.volume, 7);
  same("but not in the lord's, a neighbour's, for another good or another trader", [charterTerms(capital, duke, "salt"), charterTerms(outpost, duke, "salt"), charterTerms(harbour, duke, "wool"), charterTerms(harbour, baron, "salt")], [null, null, null, null]);
  same("the realm is told the same way", [harbour, mill, capital, outpost].map((place) => inRealm(duchy, place)), [true, true, false, false]);
  const { favour, charter } = tradeFavour(harbour, /** @type {never} */ (duke), { key: "salt" });
  same("a trade's price moves by it", [favour, charter], [4, "duchy"]);
  same("it carries the table's name", duchy.system.favors[0]?.label, "Sole Trade");
  await changeCharter(duchy, id, () => ({ volume: 3, holderUuid: baron.uuid }));
  same("a typed figure wins, and the one named trades in the ruler's place", [charterTerms(harbour, baron, "salt"), charterTerms(harbour, duke, "salt")], [{ volume: 3, steps: 4, name: "duchy" }, null]);
  switches = { marketsMonopolies: false };
  same("the switch stops it", charterTerms(harbour, baron, "salt"), null);
  switches = {};
  giveTables({ favorsDuties: TABLES.favorsDuties });
  same("with nothing imported only what was typed counts", charterTerms(harbour, baron, "salt"), { volume: 3, steps: 0, name: "duchy" });
  giveTables(TABLES);
  await revokeCharter(duchy, id);
  same("revoked, it does nothing", [charterTerms(harbour, baron, "salt"), duchy.system.favors.length], [null, 0]);
}
{
  const { duchy, barony, duke, mill } = realm();
  await grant(duchy, ["salt"]);
  await grant(barony, ["salt"], { holderUuid: duke.uuid, volume: 9, steps: 1 });
  same("two charters over one market are one monopoly at the best of each", charterTerms(mill, duke, "salt"), { volume: 9, steps: 4, name: "barony, duchy" });
}

// --- what stands against a grant
{
  const { duchy, barony, earldom, rival } = realm();
  await grant(earldom, ["salt"]);
  await grant(duchy, ["wool"]);
  await grant(rival, ["silk"]);
  same("granted to a neighbour, held by the lord, granted by the lord's lord", ["salt", "wool", "silk", "wine"].map((good) => clashesFor(barony, good)), [["given"], ["held"], ["above"], []]);
  same("a domain's own charter does not stand against it", clashesFor(earldom, "salt"), []);
  same("a clanhold vassal can be granted none", clashesOf("wine", { given: [], above: [], held: [], clanhold: true }), ["clanhold"]);
}

// --- where a vassal starts from
{
  const reachBy = (/** @type {boolean} */ water) => (water ? 90 : 40);
  const ask = (/** @type {{miles: number, water: boolean}[]} */ ways, /** @type {Partial<Typed>} */ typed = {}, senate = /** @type {number | null} */ (null)) => {
    const { range, loyalty, byHand } = fealtyFrom({ ways: ways.map((way) => ({ ...way, source: "way" })), reachBy, typed: { ...NOTHING_TYPED, ...typed }, printed: { near: 1, far: -5 }, senate });
    return [range, loyalty, byHand.range, byHand.loyalty];
  };
  same("on the edge is within range, a mile more is not", [ask([{ miles: 40, water: false }]), ask([{ miles: 41, water: false }])], [["near", 1, false, false], ["far", -5, false, false]]);
  same("a longer way by water can be the one in range", ask([{ miles: 60, water: false }, { miles: 80, water: true }]), ["near", 1, false, false]);
  same("no way known gives no figure", ask([]), ["", null, false, false]);
  same("typed miles, a typed range and a typed loyalty each win", [ask([{ miles: 5, water: false }], { miles: 95, water: true }), ask([], { range: "near" }), ask([{ miles: 5, water: false }], { loyalty: 6 })], [["far", -5, true, false], ["near", 1, true, false], ["near", 6, false, true]]);
  same("a senate's figure stands for both", [ask([{ miles: 5, water: false }], {}, -2), ask([], {}, -2)], [["near", -2, false, false], ["", -2, false, false]]);
}
{
  const { crown, duchy, rival, barony, duke } = realm();
  services.register("hireling-loyalty", { of: () => 11, lordMods: () => 2 });
  game.scenes = [mapOf({ capital: 10, harbour: 45, outpost: 60, rival: 80 })];
  same("the largest settlement is the one measured from", seatOf(crown)?.name, "capital");
  const near = standingOf(duchy, crown);
  same("a vassal's nearest place in range, with what the lord adds", [near?.way, near?.reach, near?.range, near?.score], [{ miles: 35, water: false, source: "map" }, 40, "near", 3]);
  same("and one out of range", [standingOf(rival, crown)?.range, standingOf(rival, crown)?.score], ["far", -3]);
  same("a domain on no map has no range", [standingOf(barony, duchy)?.range, standingOf(barony, duchy)?.score], ["", null]);
  switches = { automateVassalRange: false };
  same("the switch leaves the range to be typed", [standingOf(duchy, crown)?.range, standingOf(duchy, crown, { ...NOTHING_TYPED, miles: 12 })?.range], ["", "near"]);
  switches = {};
  Object.assign(duchy.system.fealty, { loyalty: 9 });
  same("a score stays inside the range the system holds it to", standingOf(duchy, crown)?.score, 4);
  Object.assign(duchy.system.fealty, { loyalty: null });
  Object.assign(duke.system, { retainer: { enabled: true, managerid: "king" } });
  same("a henchman's own loyalty stands, whatever the distance", [standingOf(duchy, crown)?.henchman, standingOf(duchy, crown)?.score], [true, 11]);
  same("a domain with no lord has no standing", standingOf(crown, null), null);
}
{
  const { crown } = realm();
  const rows = /** @type {{holdings: {uuid: string, hidden: boolean}[]}} */ (/** @type {unknown} */ (crown.system)).holdings;
  for (const row of rows) row.hidden = row.uuid.endsWith("capital");
  Object.assign(game.user, { isGM: false });
  holds("a player's window does not measure from a holding hidden from them", seatOf(crown)?.name === "hamlet");
}

console.log(`test-realm-trade: OK (${passed} checks)`);
