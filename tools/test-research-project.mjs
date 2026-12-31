// @ts-check
/**
 * A magic research project worked through its days and its throw
 * (`scripts/magic/research-project.mjs`, RR 388-393). Every table, figure and
 * name below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { PRIORITY, registerTable } from "../scripts/lib/tables.mjs";
import { entryFromDrop } from "../scripts/lib/bucket.mjs";
import { chargeRefusal, componentPolicy, creditDue, facilityGate, facilityVerdicts, finishState, progressOf, projectOps, readRecord, throwPlan, throwResult } from "../scripts/magic/research-project.mjs";
import { researchAids } from "../scripts/magic/research-aids.mjs";
import { materialOwed, withWorkedCosts } from "../scripts/magic/research-costs.mjs";
import { partEffectsOf } from "../scripts/magic/research-outcome-live.mjs";
import { readResearchFigures } from "../scripts/magic/research-figures.mjs";
import { levelShort } from "../scripts/magic/research-needs.mjs";
import { barsOf, changedRooms, formulasIn, pickRoom, roomGate } from "../scripts/magic/research-rooms.mjs";
import { libraryView } from "../scripts/magic/library-view.mjs";
import { barredWork, duesOwed } from "../scripts/factions/terms.mjs";
import { ritualPlaces, treatisePast } from "../scripts/magic/research-study.mjs";
import { dressProject } from "../scripts/magic/research-view.mjs";
import { readResearchTables, RESEARCH_DOC_ID } from "../scripts/magic/research-tables.mjs";
import { passed, test as t, testAsync } from "./suite.mjs";

registerTable({
  id: RESEARCH_DOC_ID,
  source: { pages: "Invented 1" },
  tables: {
    researchLadder: { r0: { label: 3, rate: "40gp", throw: "17+", marked: false }, r1: { label: 6, rate: "100gp", throw: "9+", marked: false } },
    researchProse: { ancillaryFraction: "1/4 of it", autoFailBand: [1, 2], penalty: -2, penaltyMinimum: -1 },
    assistantProse: { managerLevel: 5, managerBase: 1, aidLevel: 3 },
    workshopProse: { minimum: 1000, step: 500, bonusStep: 2000, bonusSize: 1, bonusCap: 3 },
  },
}, { priority: PRIORITY.WORLD, source: "test" });

/** @typedef {{id: string, researcher: string, assistants: string[], posted: {day: number, pace: string}[], credited: {day: number, amount: number, by: string}[]}} Work */

const tables = readResearchTables();
const LEVELS = new Map([["Actor.mage", 6], ["Actor.pupil", 3], ["Actor.friend", 3], ["Actor.child", 1]]);
const levelOf = (/** @type {string} */ uuid) => LEVELS.get(uuid) ?? null;
const at = (/** @type {number} */ today, int = 0) => ({ today, tables, levelOf, intBonusOf: () => int });
const project = (/** @type {Record<string, unknown>} */ over = {}) => {
  const record = /** @type {{projects: Work[]}} */ (readRecord({ projects: [{ id: "p1", kind: "item", researcher: "Actor.mage", subject: { name: "Humming spoon" }, level: 2, costs: { material: 500, component: 500, research: 500 }, ...over }] }));
  const [read] = record.projects;
  assert.ok(read);
  return read;
};
const credit = (/** @type {Work} */ held, /** @type {number} */ today) => /** @type {{project: Work, credited: number}} */ (creditDue(/** @type {never} */ (held), at(today)));
const days = (/** @type {string} */ pace, /** @type {number[]} */ ...list) => list.map((day) => ({ day, pace }));
const part = (/** @type {string} */ fit, /** @type {number} */ gp) => /** @type {never} */ ({ uuid: `Item.${fit}`, qty: 1, fit, value: { gp } });
const planOf = (/** @type {Record<string, unknown>} */ over = {}, /** @type {Record<string, unknown>} */ ctx = {}) => throwPlan(/** @type {never} */ (project(over)), /** @type {never} */ ({ ...at(0, 2), ...ctx }));

t("a day's work adds the rate, a spare hour its share, and the project is done at its research cost", () => {
  const worked = credit(project({ posted: [...days("dedicated", 1, 2, 3, 4), ...days("ancillary", 5), ...days("both", 6)] }), 10);
  assert.deepEqual([worked.credited, worked.project.credited.map((row) => row.amount)], [6, [100, 100, 100, 100, 25, 125]]);
  assert.deepEqual([progressOf(/** @type {never} */ (worked.project), at(10)).creditedGp, progressOf(/** @type {never} */ (worked.project), at(10)).complete], [550, true]);
});

t("only a day that has passed counts, and none counts twice", () => {
  const first = credit(project({ posted: days("dedicated", 3, 4) }), 4);
  assert.deepEqual([first.credited, first.project.posted.length], [1, 1]);
  assert.equal(credit(first.project, 4).credited, 0);
  assert.equal(progressOf(/** @type {never} */ (first.project), at(4)).dueDays, 5);
});

t("days posted past the cost are not counted as due", () => {
  const over = progressOf(/** @type {never} */ (project({ posted: days("dedicated", 3, 4, 5, 6, 7, 8, 9) })), at(1));
  assert.deepEqual([over.dueDays, over.dueDay, over.posted], [5, 7, 7]);
});

t("assistants add their own rate, as many as the researcher can lead", () => {
  const crew = { assistants: ["Actor.child", "Actor.pupil", "Actor.friend"] };
  const seen = (/** @type {number} */ int) => {
    const now = progressOf(/** @type {never} */ (project(crew)), at(1, int));
    return [now.daily, now.people.map((/** @type {{why: string}} */ one) => one.why)];
  };
  assert.deepEqual(seen(0), [140, ["", "below", "", "over"]]);
  assert.deepEqual(seen(1), [180, ["", "below", "", ""]]);
});

t("the throw is the ladder's, harder by the effect's level, with Intellect and the workshop to help", () => {
  const plan = planOf({}, { verdicts: [{ bonus: 1 }] });
  assert.deepEqual([plan.target, plan.levelRaise, plan.modifier], [11, 2, 3]);
  assert.equal(planOf({ throw: { target: 5 } }).target, 5, "a typed target stands");
});

t("the wrong components cost the throw by their share and lose the formula", () => {
  const right = planOf({}, { known: true, entries: [part("matched", 500)] });
  const half = planOf({}, { known: true, entries: [part("matched", 250), part("miscellaneous", 250)] });
  const wrong = planOf({}, { known: true, entries: [part("substitute", 500)] });
  assert.deepEqual([right, half, wrong].map((plan) => [plan.penalty, plan.formula.used]), [[0, true], [-2, false], [-4, false]]);
  assert.deepEqual([right.components.hold, planOf({}, { entries: [part("matched", 400)] }).components.short], [false, true]);
});

t("the lowest dice fail whatever is added, and the total decides the rest", () => {
  const plan = /** @type {never} */ ({ target: 11, modifier: 20 });
  assert.deepEqual([1, 2, 3].map((die) => throwResult(plan, tables.prose, die).success), [false, false, true]);
  assert.equal(throwResult(/** @type {never} */ ({ target: 11, modifier: 1 }), tables.prose, 9).success, false);
});

t("a workshop needs its minimum for the level, helps by what it is worth above it, and is shared", () => {
  const seen = (/** @type {number} */ workshop, /** @type {unknown[]} */ others = []) => {
    const mine = project();
    const [verdict] = facilityVerdicts(/** @type {never} */ (mine), /** @type {never} */ ({ facilities: { workshop }, projects: [mine, ...others], tables }));
    return [verdict?.minimum, verdict?.verdict, verdict?.bonus];
  };
  assert.deepEqual([seen(1400), seen(1500), seen(6000), seen(90_000)], [[1500, "below", 0], [1500, "ok", 0], [1500, "ok", 2], [1500, "ok", 3]]);
  assert.deepEqual([seen(12_000, [project({ id: "p2" })])[2], seen(12_000, [project({ id: "p2", researcher: "Actor.friend" })])[2]], [3, 2], "shared between researchers, not between one researcher's projects");
  const below = /** @type {never} */ ([{ verdict: "below" }]);
  assert.deepEqual([facilityGate(below, { judge: false }).ok, facilityGate(below, { judge: true }).ok], [false, true], "the Judge is warned and not stopped");
});

t("a charge goes only into an item that holds charges, never a potion or a scroll", () => {
  const item = (/** @type {Record<string, unknown>} */ over) => /** @type {never} */ ({ documentName: "Item", hasCharges: true, parentUuid: "Actor.mage", kind: "misc", ...over });
  const refusal = (/** @type {Record<string, unknown>} */ over) => chargeRefusal(item(over), { ownsItem: true });
  assert.deepEqual([refusal({}), refusal({ kind: "potion" }), refusal({ hasCharges: false }), refusal({ parentUuid: null })], ["", "chargeKind", "chargeKind", "chargeHeld"]);
});

const FIGURES = {
  study: { pagesPerLevel: 3, pagesPerDay: 2, pagesPerRank: 1, practiceDays: 5, treatiseDays: 9, treatiseAhead: 2 },
  needs: { spell: 4, learn: 6, ritual: 7, smallItem: 2, item: 5 },
  aids: { alchemyThrow1: 2, alchemyRate1: 50 },
};
const loc = (/** @type {string} */ key) => key;
Object.assign(globalThis, { game: { i18n: { format: loc } } });

t("a copyist writes pages by the day, quicker with a scribe's art, and practice and reading take their days", () => {
  const due = (/** @type {string} */ kind) => /** @type {{costs: Record<string, number | null>}} */ (withWorkedCosts(null, project({ kind, level: 4, costs: {} }), FIGURES)).costs["research"];
  assert.deepEqual(["copy", "practice", "read"].map(due), [12, 5, 9]);
  const daily = (/** @type {string} */ kind, ranks = 0) => progressOf(/** @type {never} */ (project({ kind, costs: { research: 12 } })), /** @type {never} */ ({ ...at(1), tables: FIGURES, scribeRanksOf: () => ranks })).daily;
  assert.deepEqual([daily("copy"), daily("copy", 2), daily("practice", 2), daily("read")], [2, 4, 1, 1]);
  assert.deepEqual(project({ kind: "copy", assistants: ["Actor.pupil"] }).assistants, [], "a copyist works alone");
});

await testAsync("a finished study rolls no die, is written once and posts its card", async () => {
  /** @type {string[]} */
  const did = [];
  let stored = { projects: [project({ kind: "copy", costs: { research: 4 }, subject: { uuid: "Item.charm", name: "Charm" }, credited: [{ day: 1, amount: 4, by: "Actor.mage" }] })] };
  const answers = (/** @type {unknown} */ value) => () => Promise.resolve(value);
  const said = (/** @type {string} */ what) => () => Promise.resolve(did.push(what));
  const ops = projectOps(/** @type {never} */ ({
    read: () => stored, write: (/** @type {unknown} */ _at, /** @type {typeof stored} */ patch) => {
      stored = { ...stored, ...patch };
      return Promise.resolve();
    },
    isJudge: () => true, canWrite: () => true, today: () => 8, tables: () => FIGURES, levelOf, owns: () => true,
    outcome: { subject: answers({ type: "spell", cookbookId: "" }), entries: answers([]), formulas: answers([]), roll: said("roll"), study: said("study"), recordFormula: said("formula"), settle: answers(null), card: said("card") },
  }));
  const post = /** @type {(...args: unknown[]) => Promise<{ok: boolean, reason?: string}>} */ (ops.post);
  assert.deepEqual(await post({}, "p1", { days: [2], pace: "ancillary" }).then(({ ok, reason }) => [ok, reason]), [false, "studyPace"]);
  const finish = /** @type {(...args: unknown[]) => Promise<{ok: boolean}>} */ (ops.finish);
  assert.equal((await finish({}, "p1")).ok, true);
  assert.deepEqual(did, ["study", "formula", "card"]);
  assert.equal((await finish({}, "p1")).ok, false);
});

t("each study takes its own subject", () => {
  const fits = (/** @type {string} */ kind, /** @type {string | null} */ subjectType) => finishState(/** @type {never} */ (project({ kind })), /** @type {never} */ ({ complete: true }), /** @type {never} */ ({ noThrow: "study" }), /** @type {never} */ ({ subjectType })).ok;
  assert.deepEqual([fits("copy", "spell"), fits("practice", "item"), fits("read", "treatise"), fits("read", "item"), fits("copy", null)], [true, false, true, false, false]);
});

t("a formula held teaches a ritual with no throw, and an alchemist helps with a potion", () => {
  const learn = { kind: "learn", level: 7, costs: { material: 10, research: 10 } };
  assert.deepEqual([planOf(learn).noThrow, planOf(learn, { known: true }).noThrow], [null, "formula"]);
  const aids = researchAids("item", { types: [], potion: true }, (id) => (id === "alchemy" ? 1 : 0), FIGURES, 9);
  assert.equal(planOf({}, { aidsOf: () => aids }).modifier, 4);
  assert.equal(progressOf(/** @type {never} */ (project()), /** @type {never} */ ({ ...at(1), aidsOf: () => aids })).daily, 150);
});

t("a treatise is past its reader, and alchemy stops, only where the imported figures say so", () => {
  const book = (/** @type {number} */ rank) => ({ subject: "Healing", rank, own: 1 });
  assert.deepEqual([treatisePast(book(3), FIGURES), treatisePast(book(4), FIGURES), treatisePast(book(4), null)], [false, true, false]);
  const brewing = (/** @type {Record<string, number>} */ aids) => researchAids("item", { types: [], potion: true }, (id) => (id === "alchemy" ? 4 : 0), { aids }, 9);
  assert.equal(brewing({ alchemyLevel1: 1, alchemyThrow1: 2, alchemyLevel2: 2, alchemyThrow2: 5 })[0]?.throw, 5);
  assert.equal(brewing({})[0]?.throw, null);
});

t("a level too low for the work is named, and a repertoire of rituals grows with the caster", () => {
  const short = (/** @type {string} */ kind, /** @type {number | null} */ level, itemKind = "misc") => levelShort(project({ kind }), { level, itemKind, tables: FIGURES });
  assert.deepEqual([short("spell", 3), short("spell", 4), short("item", 4), short("item", 4, "potion"), short("learn", null)], [4, null, 5, null, null]);
  const rows = [{ label: 11, places: 1 }, { label: 13, places: 2 }];
  registerTable({ id: "researchTables", source: { pages: "Invented 2" }, tables: { ritualRepertoire: { r0: { label: "11th", repertoire: "1 + bonus" }, r1: { label: "13th", repertoire: "2 + bonus" } } } }, { priority: PRIORITY.WORLD, source: "test" });
  assert.deepEqual(readResearchFigures().ritualPlaces, rows);
  assert.deepEqual([[10, 2], [11, 0], [12, 2], [14, -1]].map(([level = 0, bonus = 0]) => ritualPlaces(rows, level, bonus)), [null, 1, 3, 2]);
});

t("the panel offers the spell to replace only while the places are full, Pay only while gold is owed", () => {
  const drawn = { can: true, verdicts: [], formula: { tip: "" }, researcher: { name: "Mage", rate: { text: "", tone: "", tip: "" } }, costs: [{ key: "material" }, { key: "research" }], paid: {}, progress: {}, day: { credited: 0, due: null, tip: "" }, postedList: {}, throw: { text: "", tip: "" }, pace: { options: [{ value: "dedicated" }, { value: "ancillary" }] }, finish: { tip: "", live: true } };
  const dress = (/** @type {Record<string, unknown>} */ over, used = 0) => /** @type {{replaces: object | null, tiles: object[], costs: {key: string, paid?: {pay: object | null}}[], pace: {only?: {value: string}}, verdicts: {text: string}[]}} */ (/** @type {unknown} */ (dressProject(drawn, project(over), { tables: FIGURES, loc, rate: 2, reads: { levelOf, placesOf: () => ({ used, max: 2 }), castsTo: () => 1 } })));
  assert.deepEqual([dress({ kind: "practice" }).replaces !== null, dress({ kind: "practice" }, 2).replaces !== null, dress({}, 2).replaces !== null], [false, true, false]);
  assert.deepEqual(dress({ kind: "practice" }, 2).verdicts.map(({ text }) => text), ["spellLevelHigh", "repertoireFull"]);
  const warned = (/** @type {Record<string, unknown>} */ over, prays = false, alignment = "", born = false) => /** @type {{verdicts: {text: string}[]}} */ (/** @type {unknown} */ (dressProject(drawn, project(over), { tables: FIGURES, loc, rate: 2, reads: { levelOf, prays: () => prays, born: () => born, alignmentOf: () => alignment } }))).verdicts.map(({ text }) => text);
  const begun = { credited: [{ day: 1, amount: 4, by: "Actor.mage" }] };
  assert.deepEqual([warned({ kind: "copy", costs: {} }, true), warned({ kind: "identify" }, true), warned({ kind: "spell" }, false, "", true), warned({ kind: "necromancy" }, false, "lawful"), warned({ kind: "necromancy" }, false, "chaotic"), warned(begun), warned({ ...begun, paid: { material: 500 } })], [["prayerful"], [], ["born"], ["notChaotic"], [], ["materialUnpaid"], []]);
  const paying = (/** @type {Record<string, unknown>} */ over) => dress(over).costs.find(({ key }) => key === "material")?.paid?.pay;
  assert.deepEqual([paying({}) !== null, paying({ paid: { material: 500 } }), paying({ kind: "copy" })], [true, null, undefined]);
  assert.deepEqual([dress({ kind: "copy" }).costs.length, dress({ kind: "copy" }).pace.only?.value], [1, "dedicated"]);
  assert.deepEqual([dress({}).tiles.length, dress({ kind: "copy" }).tiles.length], [3, 1]);
  assert.deepEqual([materialOwed({ costs: { material: 500 }, paid: { material: 200 } }), materialOwed({ costs: { material: null }, paid: { material: 5 } })], [300, 0]);
});

/** Three libraries: one for members, one for members of a level or a person named, one of a stock. */
const ROOMS = [
  { id: "low", key: "library", name: "Low shelves", gp: 3000, members: true, stock: { from: 1, to: 2, types: ["blast"] } },
  { id: "high", key: "library", gp: 5000, members: true, level: 5, named: ["Actor.child"], spells: [{ name: "Slow Fog" }] },
  { id: "bench", key: "workshop", gp: 4000 },
];
const MEMBERS = new Set(["Actor.mage", "Actor.pupil", "Actor.child"]);
const readerOf = (/** @type {string} */ uuid) => ({ member: MEMBERS.has(uuid), level: levelOf(uuid) });
const { rooms } = /** @type {{rooms: import("../scripts/magic/research-rooms.mjs").Room[]}} */ (readRecord({ rooms: [...ROOMS, { id: "", key: "library" }, { id: "odd", key: "stable" }] }));
const place = { facilities: { library: 1000, workshop: null }, rooms, readerOf };
const reads = (/** @type {string} */ researcher, room = "") => pickRoom({ researcher, kind: "spell", room }, "library", place);

t("a researcher reads the best room they may use, and a closed one only when they name it or nothing else is there", () => {
  assert.deepEqual(rooms.map(({ id }) => id), ["low", "high", "bench"]);
  assert.deepEqual(["Actor.mage", "Actor.pupil", "Actor.child", "Actor.friend"].map((who) => reads(who).id), ["high", "low", "high", ""]);
  assert.deepEqual([reads("Actor.pupil", "high").barred, reads("Actor.friend", "high").barred, reads("Actor.child", "high").barred], ["level", "member", ""]);
  assert.deepEqual(pickRoom({ researcher: "Actor.friend", kind: "spell" }, "library", { ...place, facilities: {} }), { id: "high", gp: 5000, barred: "member" });
  assert.equal(pickRoom({ researcher: "Actor.friend", kind: "spell" }, "library", { ...place, readerOf: () => null }).id, "high");
  assert.deepEqual([roomGate(["", "member"], { judge: false }), roomGate(["member"], { judge: true }), roomGate([""], { judge: false })], [{ ok: false, reason: "room" }, { ok: true, warn: "room" }, { ok: true }]);
  assert.deepEqual(barsOf({ researcher: "Actor.friend", kind: "copy", room: "low" }, [], place), ["member"]);
});

t("a value is shared only by the researchers who read the same room", () => {
  const work = (/** @type {string} */ id, /** @type {string} */ researcher) => ({ id, kind: "item", researcher, level: 2, status: "open" });
  const projects = [project(work("a", "Actor.mage")), project(work("b", "Actor.pupil")), project(work("c", "Actor.friend"))];
  const benches = [...rooms, { ...rooms[2], id: "own", gp: 9000, named: ["Actor.friend"], members: true }];
  const seen = projects.map((one) => /** @type {{room: string, sharers: number, share: number}[]} */ (facilityVerdicts(/** @type {never} */ (one), /** @type {never} */ ({ facilities: {}, rooms: benches, readerOf, projects, tables })))[0]);
  assert.deepEqual(seen.map((row) => [row?.room, row?.sharers]), [["own", 3], ["own", 3], ["own", 3]]);
  const shut = projects.map((one) => /** @type {{room: string, sharers: number}[]} */ (facilityVerdicts(/** @type {never} */ (one), /** @type {never} */ ({ facilities: {}, rooms: benches, readerOf: (/** @type {string} */ uuid) => ({ ...readerOf(uuid), member: false }), projects, tables })))[0]);
  assert.deepEqual(shut.map((row) => [row?.room, row?.sharers]), [["bench", 2], ["bench", 2], ["own", 1]]);
});

t("the shelves hold the stock of their levels and types and what was added by hand, each once", () => {
  const spell = (/** @type {string} */ name, /** @type {number} */ level, /** @type {string} */ type) => ({ uuid: `Item.${name}`, name, level, type });
  const world = [spell("Bright Dart", 2, "blast"), spell("Ash Rain", 1, "blast"), spell("Far Step", 1, "movement"), spell("Big Dart", 3, "blast"), spell("Slow fog", 4, "blast")];
  const names = (/** @type {number} */ row) => formulasIn(/** @type {never} */ (rooms[row]), world).map(({ name }) => name);
  assert.deepEqual([names(0), names(1)], [["Ash Rain", "Bright Dart"], ["Slow fog"]]);
  const added = changedRooms(rooms, { id: "low", patch: { spells: [{ uuid: "Item.Ash Rain", name: "Ash Rain", level: 1 }], stock: { types: [] } } }, { keys: ["library"], newId: () => "new" });
  assert.deepEqual(formulasIn(/** @type {never} */ (added?.rooms[0]), world).map(({ name }) => name), ["Ash Rain", "Far Step", "Bright Dart"]);
  assert.deepEqual([changedRooms(rooms, { id: "gone", patch: {} }, { keys: ["library"], newId: () => "new" }), changedRooms([], { id: "", patch: { key: "library" } }, { keys: ["library"], newId: () => "new" })?.id, changedRooms(rooms, { id: "low", patch: null }, { keys: [], newId: () => "" })?.rooms.length], [null, "new", 2]);
});

t("an order asks its dues by the month and bars the work it names", () => {
  const terms = { dues: 7, share: 30, copies: true, barred: ["death", "necromancy"] };
  const owed = (/** @type {number} */ now) => duesOwed({ terms, duesPaid: [{ uuid: "Actor.mage", at: 10 }] }, "Actor.mage", now, (from, to) => to - from).gp;
  assert.deepEqual([owed(10), owed(12), duesOwed({ terms, duesPaid: [] }, "Actor.pupil", 12, () => 9).gp], [0, 14, 7]);
  const bars = (kind = "spell", type = "", schools = [""]) => barredWork(terms, { kind, type, schools });
  assert.deepEqual([bars("spell", "death"), bars("spell", "blast"), bars("spell", "blast", ["Necromantic"]), bars("necromancy"), bars("item")], ["death", "", "necromancy", "necromancy", ""]);
});

t("the tab says who may use the room, what they owe, and offers a copy only to a seat that acts for them", () => {
  const person = (/** @type {string} */ uuid, acts = true) => ({ uuid, name: uuid, img: "", acts, owed: 7, ...readerOf(uuid) });
  const view = (/** @type {Record<string, unknown>} */ over = {}) => libraryView(/** @type {never} */ ({ rooms, projects: [], order: { name: "Order", editable: false, terms: { dues: 7, share: null, copies: false, barred: [] } }, people: [person("Actor.pupil"), person("Actor.friend")], library: [{ uuid: "Item.a", name: "Ash Rain", level: 1, type: "blast" }], checks: true, editable: false, room: "low", reader: "", ...over }), { loc, spellType: loc, facility: loc, nameOf: loc }, ["library"]);
  assert.deepEqual([view().room?.reader?.tone, view({ reader: "Actor.friend" }).room?.reader?.tone, view({ reader: "Actor.friend", checks: false }).room?.reader?.tone], ["ok", "warn", "ok"]);
  assert.deepEqual(view({ room: "members" }).people.map(({ pay }) => pay !== null), [true, false]);
  assert.deepEqual([view().room?.copy !== null, view({ people: [person("Actor.pupil", false)] }).room?.copy, view({ rooms: [] }).room, view({ order: null }).order], [true, null, null, null]);
  assert.deepEqual([view().membersShown, view({ room: "members" }).membersShown, view({ rooms: [] }).membersShown], [false, true, true]);
  assert.deepEqual(view().room?.access.map(({ line }) => line.tone), ["ok", "warn"]);
});

await testAsync("a monster's part opens matched on the thing made or an effect of its design, and is worth its own price in every kind", async () => {
  const doc = { documentName: "Item", uuid: "Item.gland", name: "Gland", system: { cost: 40 }, flags: { "acks-extras": { component: true, researchEffects: ["Slow Fog"] } } };
  const opened = async (/** @type {Record<string, unknown>} */ over) => {
    const policy = componentPolicy(/** @type {never} */ (project(over)), { effectsOf: /** @type {never} */ (partEffectsOf) });
    const { entry } = /** @type {{entry: {fit: string, value: {gp: number}}}} */ (await entryFromDrop({ type: "Item", uuid: doc.uuid }, () => doc, { policy }));
    return [entry.fit, entry.value.gp];
  };
  const design = { form: "", effects: [{ id: "a", name: "Slow fog", type: "" }] };
  assert.deepEqual(await Promise.all([{ kind: "spell", subject: { name: "Slow fog" } }, { itemDesign: design }, { kind: "ritual" }, { kind: "necromancy", subject: { name: "Fog" } }].map(opened)),
    [["matched", 40], ["matched", 40], ["substitute", 40], ["substitute", 40]]);
});

console.log(`research project: ${passed} assertions passed`);
