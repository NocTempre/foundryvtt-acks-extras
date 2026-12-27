// @ts-check
/* global foundry */
/**
 * What each vagary of peace does (VOP 2-9). The throws a result asks for are
 * made at once; what lasts is put in force and a figure of the month written,
 * since a hand can undo both; anything that adds, takes away or kills, or that
 * waits on the ruler's answer, is a button of the card (`vagary-press.mjs`). A
 * figure that is not imported stays blank for the Judge.
 */
import { hexCountOf } from "./domain-logic.mjs";
import { ledgerFamilies, pickCourtier, pickTwo, vassalsUnder } from "./peace-court.mjs";
import { choiceAt, choicesIn, diceOf, leadsOn, shareOf } from "./peace-logic.mjs";
import { button, deathSave, effectText, endOf, firstToFail, realmsOffered, scoresOf, troopType } from "./vagary-acts.mjs";
import { VAGARY_PREFIX, drawVagary, entriesOf, recordOf, signedText } from "./vagary-throw.mjs";
import { unitSize } from "./vagary-logic.mjs";
import { abilityMod, classLevel } from "../lib/actor-read.mjs";
import { gpText } from "../lib/figure-text.mjs";
import * as services from "../lib/services.mjs";
import { bracketRow, optTable } from "../lib/tables.mjs";
import { makeLoc, wholeDoc } from "../lib/util.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { troopRow } from "../henchmen/rules/troops.mjs";

/** @typedef {import("./vagary-logic.mjs").Vagary} Vagary */
/** @typedef {import("./vagary-logic.mjs").Force} Force */
/** @typedef {import("./vagary-logic.mjs").Effects} Effects */
/** @typedef {import("./vagary-logic.mjs").SpanUnit} SpanUnit */
/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardAction} RollCardAction */
/**
 * @typedef {import("./vagary-acts.mjs").Ctx & {domain: DomainActor, realmKind: string, level: number | null, families: number, realm: number, court: import("./peace-court.mjs").Court}} PeaceCtx
 * `level` is the domain's, `families` its peasants and `realm` those of the whole realm.
 */
/** @typedef {{landValue?: number, nextMorale?: number}} MonthChange What is written to the open month. */
/** @typedef {{classSteps: number, classMonths: string}} Shift What a settlement's market does, and for how many months. */
/** @typedef {{rows?: RollCardRow[], lines?: string[], buttons?: RollCardAction[], forces?: Force[], month?: MonthChange, shift?: Shift, passes?: boolean}} Outcome `passes` where the page has the roll made again, so nothing befell. */
/** @typedef {(ctx: PeaceCtx, entry: Vagary) => Outcome | Promise<Outcome>} Act */

const loc = makeLoc(VAGARY_PREFIX);

/** The faces of the die a chance is thrown on. */
const CHANCE = "1d100";

/* ------------------------- figures ------------------------- */

/** @type {(ctx: PeaceCtx, key: string) => number | null} */
const num = ({ figures }, key) => (typeof figures[key] === "number" ? figures[key] : null);

/** @type {(value: number | null) => number | null} A figure taken away. */
const minus = (value) => (value === null ? null : 0 - value);

/** @type {(ctx: PeaceCtx, key: string) => Promise<number | null>} A figure's dice thrown, or the figure itself. */
async function dice({ figures, throwOne }, key) {
  const held = figures[key];
  return typeof held === "string" ? throwOne(diceOf(held)) : held ?? null;
}

/** @type {(ctx: PeaceCtx, key: string) => Promise<{hit: boolean, thrown: number, chance: number}>} */
async function chance(ctx, key) {
  const at = num(ctx, key) ?? 0;
  const thrown = await ctx.throwOne(CHANCE);
  return { hit: thrown <= at, thrown, chance: at };
}

/** @type {(count: number | null, times: number | null) => number | null} */
const product = (count, times) => (count === null || times === null ? null : count * times);

/** @type {(value: number | null) => string | number} */
const shown = (value) => value ?? "—";

/** @type {(value: number | null) => string} */
const coin = (value) => (value === null ? "—" : gpText(value));

/** @type {(key: string, total: string | number, detail?: string) => RollCardRow} */
const row = (key, total, detail = "") => ({ name: loc(`peace.${key}`), detail, total });

/** @type {(ctx: PeaceCtx, by: number | null, least?: number) => number | null} A level so far from the domain's. */
const levelBy = ({ level }, by, least = 0) => (level === null || by === null ? null : Math.max(least, level + by));

/* ------------------------- what is written and offered ------------------------- */

/**
 * A vagary put in force on the domain.
 * @param {PeaceCtx} ctx
 * @param {Vagary} entry
 * @param {Effects} effects
 * @param {[number | null, SpanUnit] | null} [span] null until the Judge ends it
 * @returns {Force}
 */
function force(ctx, { name, does = "", text }, effects, span = null) {
  const until = span && span[0] !== null ? endOf(ctx, span[0], span[1]) : null;
  return { id: foundry.utils.randomID(), kind: ctx.kind, does, name, from: ctx.now, until, note: text, effects, then: null };
}

/**
 * A button that changes the domain, by the figures it carries (`vagary-press.mjs`, "change"); one not read is blank, for the board to ask.
 * @param {PeaceCtx} ctx
 * @param {Vagary} entry
 * @param {string} says its label's key
 * @param {string} icon
 * @param {Record<string, string | number | null>} moves
 * @returns {RollCardAction}
 */
function change({ domain }, { id, name, does = "" }, says, icon, moves) {
  const data = Object.fromEntries(Object.entries(moves).map(([key, value]) => [key, value ?? ""]));
  return { ...button("change", icon, { domain: domain.uuid, entry: id, name, does, ...data }), label: loc(`change.${says}`, { ...data, families: moves["families"] ?? "—", damage: moves["damage"] ?? "—" }) };
}

/**
 * Somebody who comes: a row with their level and the button that makes them.
 * @param {string} who the key of the row's name
 * @param {number | null} level
 * @param {{classKey?: string}} [how] with no class one is drawn
 */
async function comes(who, level, { classKey = "" } = {}) {
  const maker = /** @type {{rollClass: () => Promise<string | null>} | null} */ (/** @type {unknown} */ (services.get("npc-maker")));
  const drawn = classKey || ((await maker?.rollClass()) ?? "special");
  return {
    rows: [row(who, shown(level), loc("peace.level"))],
    buttons: level === null ? [] : [button("make", "fa-user-plus", { level, classKey: drawn, loyalty: 0, employer: "" }, { level: String(level) })],
  };
}

/** @type {(ctx: PeaceCtx, entry: Vagary, kinds: string[]) => RollCardAction[]} A button to end each vagary in force of these kinds. */
const endings = (ctx, entry, kinds) => recordOf(ctx.domain).rows.filter(({ does }) => kinds.includes(does)).map(({ does, name }) => ({ ...change(ctx, entry, "stopped", "fa-handshake", { ends: does }), label: loc("change.accord", { name }) }));

/** @type {(ctx: PeaceCtx) => RollCardAction} */
const again = ({ domain, kind }) => button("again", "fa-dice-d20", { domain: domain.uuid, kind });

/** @type {(actor: Actor.Stored | null, by: number | null) => RollCardAction[]} */
const loyaltyButton = (actor, by) => (actor && by !== null ? [button("loyalty", by < 0 ? "fa-heart-crack" : "fa-heart", { actor: actor.uuid, by }, { name: actor.name, n: signedText(by) })] : []);

/* ------------------------- the land and its people ------------------------- */

/**
 * One settled hex of the domain at random, by the tract it lies in.
 * @param {PeaceCtx} ctx
 * @param {number} [least] the fewest families a hex must hold
 * @returns {Promise<{tract: {id: string, label: string}, families: number} | null>}
 */
async function randomHex({ domain, throwOne }, least = 0) {
  const tracts = domain.system.territory.flatMap((tract) => {
    const hexes = Math.max(1, hexCountOf([tract]).total);
    const families = Math.round(tract.families / hexes);
    return families >= least ? [{ tract: /** @type {{id: string, label: string}} */ (/** @type {unknown} */ (tract)), hexes, families }] : [];
  });
  const count = tracts.reduce((n, { hexes }) => n + hexes, 0);
  if (count === 0) return null;
  let at = await throwOne(`1d${count}`);
  return tracts.find(({ hexes }) => (at -= hexes) <= 0) ?? null;
}

/** @type {(hex: {tract: {label: string}, families: number}) => RollCardRow} */
const hexRow = ({ tract, families }) => row("hex", families, [tract.label, loc("peace.familiesIn")].filter(Boolean).join(", "));

/** @type {(ctx: PeaceCtx, key: string, of?: number) => Promise<number | null>} So many families of each so many. */
const familiesBy = async (ctx, key, of = ctx.families) => shareOf(of, await dice(ctx, `${key}Dice`), num(ctx, `${key}Per`));

/**
 * What a hex's save makes of it: the worst on a natural 1 or a miss by as much as the disease kills by (VOP 7).
 * @param {Awaited<ReturnType<typeof deathSave>>} save
 * @param {number | undefined} diesBy
 */
function plagueFate(save, diesBy) {
  if (!save) return "unread";
  if (save.success) return "slight";
  return save.natural === 1 || (diesBy !== undefined && save.target - save.total >= diesBy) ? "emptied" : "sick";
}

/** @type {Act} One hex falls sick (VOP 7); where it goes from there is the Judge's. */
async function plague(ctx, entry) {
  const kinds = /** @type {{rows?: {name: string, min: number, max: number, bonus: number, diesBy?: number}[]} | null} */ (optTable("vagaries", "diseases"))?.rows ?? [];
  const hex = await randomHex(ctx, num(ctx, "plagueFew") ?? 0);
  if (!hex) return { lines: [loc("peace.noHex")] };
  const takesHold = change(ctx, entry, "takesHold", "fa-virus", { baseMorale: minus(num(ctx, "plagueBase")) });
  if (kinds.length === 0) return { rows: [hexRow(hex)], lines: [loc("result.noDiseases")], buttons: [takesHold] };
  const thrown = await ctx.throwOne(CHANCE);
  const kindAt = (/** @type {number} */ total) => /** @type {(typeof kinds)[number]} */ (kinds.findLast(({ min }) => min <= total) ?? kinds[0]);
  const kind = kindAt(thrown);
  const save = await deathSave(ctx, { level: 0, bonus: kind.bonus });
  const fate = plagueFate(save, kind.diesBy);
  const well = fate === "slight";
  /** @type {Record<string, RollCardAction[]>} */
  const byFate = { emptied: [change(ctx, entry, "families", "fa-people-arrows", { families: 0 - hex.families, tract: hex.tract.id })], unread: [takesHold] };
  return {
    rows: [hexRow(hex), { name: kind.name, detail: loc("result.disease", { bonus: signedText(kind.bonus) }), total: thrown }, { ...row("hexSave", save?.total ?? "—"), ...(save && { trace: String(save.natural), target: save.target }), outcome: loc(`peace.fate.${fate}`), emphasis: well ? "success" : "failure" }],
    lines: [loc("peace.nearSwamp", { name: kindAt(thrown - (num(ctx, "plagueNear") ?? 0)).name, open: kindAt(thrown + (num(ctx, "plagueOpen") ?? 0)).name })],
    buttons: byFate[fate] ?? [],
    forces: well || fate === "unread" ? [] : [force(ctx, entry, { baseMorale: minus(num(ctx, "plagueBase")) })],
  };
}

/** @type {Act} */
async function emigration(ctx, entry) {
  const families = await familiesBy(ctx, "emigration");
  return {
    rows: [row("families", shown(families))],
    buttons: [change(ctx, entry, "letGo", "fa-door-open", { families: minus(families) }), change(ctx, entry, "forbid", "fa-ban", { baseMorale: minus(num(ctx, "emigrationBase")) }), ...endings(ctx, entry, ["feud", "cult", "malcontents"])],
  };
}

/** @type {Act} */
async function catastrophe(ctx, entry) {
  const hex = await randomHex(ctx);
  const lost = hex ? await familiesBy(ctx, "catastrophe", hex.families) : null;
  const damage = product(await dice(ctx, "catastropheLossDice"), num(ctx, "catastropheLossGp"));
  return {
    rows: [...(hex ? [hexRow(hex)] : []), row("families", shown(lost)), row("damage", coin(damage))],
    buttons: [...(hex && lost ? [change(ctx, entry, "families", "fa-people-arrows", { families: 0 - lost, tract: hex.tract.id })] : []), ...(damage ? [change(ctx, entry, "damage", "fa-house-crack", { damage })] : [])],
    forces: [force(ctx, entry, {}, [await dice(ctx, "catastropheMonths"), "month"])],
  };
}

/** @type {Act} The bad year is kept for a year: a second in it, or a store already taken, is a famine (VOP 4). */
async function cropFailure(ctx, entry) {
  const families = await familiesBy(ctx, "cropFailure");
  const second = recordOf(ctx.domain).rows.some(({ does, until }) => does === entry.does && (until === null || until > ctx.now));
  return {
    rows: [row("famine", shown(families))],
    lines: [loc(second ? "peace.secondFailure" : "peace.firstFailure")],
    buttons: [change(ctx, entry, "famine", "fa-wheat-awn-circle-exclamation", { families: minus(families), nextMorale: minus(num(ctx, "cropFailureNext")) })],
    forces: [force(ctx, entry, {}, [SEASONS, "season"])],
    month: { landValue: minus(num(ctx, "cropFailureLand")) ?? 0 },
  };
}

/** The seasons of a year. */
const SEASONS = 4;

/** @type {Act} */
const harvest = (ctx) => ({ month: { landValue: num(ctx, "harvestLand") ?? 0, nextMorale: num(ctx, "harvestNext") ?? 0 } });

/** @type {Act} */
const ruin = (ctx, entry) => ({ rows: [row("upTo", coin(num(ctx, "ruinGp")))], buttons: [change(ctx, entry, "damage", "fa-house-crack", { damage: num(ctx, "ruinGp") })] });

/** @type {Act} A fire burns wood, and scorches stone where there is none (VOP 5). */
async function stronghold(ctx) {
  const wood = product(await dice(ctx, "strongholdDice"), num(ctx, "strongholdTimes"));
  const stone = product(await dice(ctx, "strongholdStoneDice"), num(ctx, "strongholdStoneTimes"));
  return { rows: [row("wood", shown(wood), loc("peace.shp")), row("stonework", shown(stone), loc("peace.shp"))], lines: [loc("peace.byHand.fire")] };
}

/** @type {Act} The count is thrown now and kept on the button, for when it is taken. */
async function census(ctx, entry) {
  const steps = await dice(ctx, "censusDice");
  const less = num(ctx, "censusLess");
  const percent = steps === null || less === null ? null : product(steps - less, num(ctx, "censusStep"));
  const families = percent === null ? null : Math.round((ctx.families * percent) / 100);
  /** @type {number | null} */
  let next = 0;
  if ((families ?? 0) !== 0) next = Number(families) > 0 ? num(ctx, "censusUp") : minus(num(ctx, "censusDown"));
  return {
    rows: [row("counted", families === null ? "—" : signedText(families), percent === null ? "" : `${signedText(percent)}%`)],
    lines: [loc("peace.censusCost")],
    buttons: [change(ctx, entry, "census", "fa-clipboard-list", { families, nextMorale: next, ends: entry.does ?? "" })],
    forces: [force(ctx, entry, { baseMorale: minus(num(ctx, "censusBase")) })],
  };
}

/**
 * Newcomers asking for land; those let in bring another vagary months later.
 * @param {PeaceCtx} ctx
 * @param {Vagary} entry
 * @param {{key: string, baseMorale?: number | null}} how
 */
async function newcomers(ctx, entry, { key, baseMorale = null }) {
  const families = await familiesBy(ctx, key);
  return { rows: [row("families", shown(families))], lines: [loc("peace.room")], buttons: [change(ctx, entry, "settle", "fa-people-roof", { families, baseMorale, months: await dice(ctx, `${key}Months`) }), again(ctx)] };
}

/** @type {Act} */
const settlers = (ctx, entry) => newcomers(ctx, entry, { key: "settlers" });
/** @type {Act} */
const foreignSettlers = (ctx, entry) => newcomers(ctx, entry, { key: "foreignSettlers", baseMorale: minus(num(ctx, "foreignSettlersBase")) });

/** @type {Act} A unit of old soldiers with their people. */
async function colony(ctx, entry) {
  const type = await troopType(ctx);
  const troops = unitSize(ctx.figures, ctx.tier, troopRow({ type, veteran: true })?.mounted ?? false);
  return { rows: [{ name: type || loc("result.anyType"), detail: loc("peace.veterans"), total: shown(troops) }], buttons: [change(ctx, entry, "settle", "fa-people-roof", { families: product(troops, num(ctx, "colonyPer")) })] };
}

/** @type {Act} */
const charter = async (ctx) => ({ rows: [row("hexes", shown(await dice(ctx, "charterHexes")))] });

/** @type {Act} */
async function hoard(ctx, entry) {
  const hex = await randomHex(ctx);
  return { rows: hex ? [hexRow(hex)] : [], buttons: [change(ctx, entry, "takeMore", "fa-hand-holding-dollar", { nextMorale: minus(num(ctx, "hoardNext")) })] };
}

/** @type {Act} */
const blessed = (ctx, entry) => ({
  buttons: [change(ctx, entry, "blessingLost", "fa-heart-crack", { baseMorale: minus(num(ctx, "blessedLost")), nextMorale: minus(num(ctx, "blessedNext")) })],
  forces: [force(ctx, entry, { baseMorale: num(ctx, "blessedBase") })],
});

/* ------------------------- unrest ------------------------- */

/** @type {Act} Whether the fear is of anything real is thrown, and each answer does what the page's own list says (VOP 6). */
async function hysteria(ctx, entry) {
  const { hit: real, ...odds } = await chance(ctx, "hysteriaChance");
  const per = num(ctx, "hysteriaPer");
  const heads = (/** @type {string} */ key) => (per ? product(num(ctx, key), Math.max(1, Math.round(ctx.families / per))) : null);
  const { does: ends = "" } = entry;
  return {
    rows: [
      { ...row("threat", "", loc("result.chance", { chance: String(odds.chance), thrown: String(odds.thrown) })), total: odds.thrown, outcome: loc(real ? "peace.real" : "peace.unfounded"), emphasis: real ? "failure" : "muted" },
      ...(real ? [row("hd", shown(heads("hysteriaHd")))] : []), row("scapegoats", shown(heads("hysteriaScapegoats"))),
    ],
    buttons: [
      change(ctx, entry, "unfounded", "fa-bullhorn", { ends, ...(real ? { pause: num(ctx, "hysteriaSoon"), worse: num(ctx, "hysteriaWorse") } : {}) }),
      change(ctx, entry, "convict", "fa-gavel", { ends, ...(real ? { pause: await dice(ctx, "hysteriaReturns") } : {}) }),
      ...(real ? [change(ctx, entry, "dealtWith", "fa-check", { ends })] : []),
    ],
    forces: [force(ctx, entry, { moraleRoll: minus(num(ctx, "hysteriaRoll")) })],
  };
}

/** @type {Act} Two houses call out as many militia as the domain has, a unit each at most (VOP 3). */
async function feud(ctx, entry) {
  const militia = shareOf(ctx.families, num(ctx, "feudMen"), num(ctx, "feudPer"));
  const size = unitSize(ctx.figures, ctx.tier, false);
  const each = militia === null ? null : Math.min(Math.floor(militia / 2), size ?? Infinity);
  const elders = [];
  for (const side of ["a", "b"]) {
    const will = await dice(ctx, "feudWillDice");
    const plus = num(ctx, "feudWillPlus");
    elders.push(row(`elder.${side}`, will === null || plus === null ? "—" : will + plus, loc("peace.elderScores", { int: String(shown(await dice(ctx, "feudOtherDice"))), cha: String(shown(await dice(ctx, "feudOtherDice"))) })));
  }
  return { rows: [row("militia", shown(each)), ...elders], forces: [force(ctx, entry, {})] };
}

/** @type {Act} The vassals and the court are dealt to two sides, one after the other (VOP 5). */
async function factions(ctx, entry) {
  const left = [...vassalsUnder(ctx.domain).map(({ name }) => name), ...ctx.court.others.map(({ name }) => name)];
  /** @type {string[][]} */
  const sides = [[], []];
  for (const [i] of [...left].entries()) sides[i % 2]?.push(...left.splice((await ctx.throwOne(`1d${left.length}`)) - 1, 1));
  return { rows: sides.map((names, i) => row(`side.${i === 0 ? "a" : "b"}`, names.length, names.join(", "))), forces: [force(ctx, entry, { hijinks: num(ctx, "factionsHijinks") })] };
}

/** @type {Act} */
async function malcontents(ctx, entry) {
  return {
    rows: [row("crowd", shown(await dice(ctx, "malcontentsDice"))), row("spokesman", shown(num(ctx, "malcontentsLevel")), loc("peace.level"))],
    buttons: [change(ctx, entry, "giveIn", "fa-handshake", { nextMorale: minus(num(ctx, "malcontentsNext")), ends: entry.does ?? "" }), change(ctx, entry, "casualties", "fa-skull", { families: -1 }), change(ctx, entry, "subdued", "fa-check", { ends: entry.does ?? "" })],
    forces: [force(ctx, entry, {})],
  };
}

/** @type {Act} */
async function syndicate(ctx) {
  const { hit, thrown, chance: at } = await chance(ctx, "syndicateChance");
  return { rows: [{ ...row("guild", thrown, loc("result.chance", { chance: String(at), thrown: String(thrown) })), outcome: loc(hit ? "peace.ofGuild" : "peace.local") }] };
}

/** @type {(key: string, way: number) => Act} Trade that slows or booms for months; the settlement's button comes from the class steps. */
const trade = (key, way) => async (ctx, entry) => {
  const months = await dice(ctx, `${key}Months`);
  const steps = num(ctx, `${key}Steps`);
  return { rows: [row("months", shown(months))], lines: [loc("peace.supersedes")], ...(steps === null || months === null ? {} : { shift: { classSteps: steps * way, classMonths: String(months) } }), forces: ledgerFamilies(ctx.domain).urban > 0 ? [] : [force(ctx, entry, {}, [months, "month"])] };
};

/* ------------------------- armies and realms ------------------------- */

/** @type {Act} */
function raiders({ domain, figures, tier }, entry) {
  const [foot, horse] = [unitSize(figures, tier, false), unitSize(figures, tier, true)];
  return { rows: [{ name: loc("result.bowmen"), detail: loc("peace.veterans"), total: shown(foot) }, { name: loc("result.mediumHorse"), detail: loc("peace.veterans"), total: shown(horse) }], buttons: [button("encounter", "fa-flag", { domain: domain.uuid, name: entry.name, count: (foot ?? 0) + (horse ?? 0) })] };
}

/** @type {Act} */
const armyPasses = (ctx) => {
  const rating = product(num(ctx, "armyPassesBr"), ctx.realm);
  return { rows: [row("armyWages", coin(product(num(ctx, "armyPassesGp"), ctx.realm)), loc("result.families", { n: String(ctx.realm) })), row("rating", rating === null ? "—" : rating.toFixed(1))] };
};

/** @type {Act} */
const neighbor = (ctx) => realmsOffered(ctx, () => "");

/** @type {Act} What a realm of about this size sends, by the families of the ruler's own. */
const gift = (ctx) => {
  const gp = product(num(ctx, "giftGp"), ctx.realm);
  const { buttons = [], ...offered } = /** @type {Outcome} */ (realmsOffered(ctx, () => ""));
  return { ...offered, buttons: [...(gp ? [button("tribute", "fa-coins", { domain: ctx.domain.uuid, gp }, { gp: gpText(gp) })] : []), ...buttons] };
};

/** @type {Act} */
const idleTroops = (ctx, entry) => ({ forces: [force(ctx, entry, { morale: minus(num(ctx, "idleTroopsMorale")) })], buttons: [change(ctx, entry, "busy", "fa-check", { ends: entry.does ?? "" })] });

/** @type {Act} Merchants pass; the trade they do is coin by the townsfolk (VOP 7). */
async function caravan(ctx) {
  const count = await dice(ctx, "caravanDice");
  const cargo = [];
  for (let i = 0; i < (count ?? 0); i += 1) cargo.push(await dice(ctx, "caravanCargoDice"));
  const gp = product(num(ctx, "caravanGp"), ledgerFamilies(ctx.domain).urban);
  const { buttons, rows } = await comes("venturer", num(ctx, "caravanLeader"), { classKey: "venturer" });
  return {
    rows: [row("wagons", shown(product(count, num(ctx, "caravanWagons")))), row("barges", shown(product(count, num(ctx, "caravanBarges")))), row("cargo", shown(product(cargo.reduce((/** @type {number} */ n, one) => n + (one ?? 0), 0), num(ctx, "caravanCargo"))), loc("peace.stones")), ...rows],
    buttons: [...buttons, ...(gp ? [button("tribute", "fa-coins", { domain: ctx.domain.uuid, gp }, { gp: gpText(gp) })] : [])],
  };
}

/* ------------------------- vassals ------------------------- */

/** @type {(ctx: PeaceCtx) => Actor.Stored[]} the rulers of the realm's vassal domains */
const vassalRulers = ({ domain }) => vassalsUnder(domain).flatMap(({ system: { rulerUuid } }) => /** @type {Actor.Stored | null} */ (wholeDoc(rulerUuid)) ?? []);

/** @type {(ctx: PeaceCtx) => Outcome} */
const noVassals = (ctx) => ({ passes: true, lines: [loc("peace.fewVassals")], buttons: [again(ctx)] });

/** @type {Act} */
async function vassalStrife(ctx) {
  const rulers = vassalRulers(ctx);
  if (rulers.length < 2) return noVassals(ctx);
  const [one, other] = await pickTwo(rulers, ctx.throwOne);
  const [up, down] = [num(ctx, "vassalStrifeFavored"), minus(num(ctx, "vassalStrifeSpurned"))];
  if (!one || !other) return {};
  const favor = (/** @type {Actor.Stored} */ who, /** @type {Actor.Stored} */ against) => button("favor", "fa-scale-unbalanced", { actor: who.uuid, by: up ?? 0, other: against.uuid, less: down ?? 0 }, { name: who.name });
  return { rows: [row("vassal", "", one.name), row("vassal", "", other.name)], buttons: [favor(one, other), favor(other, one)] };
}

/** @type {Act} The vassal with the lowest loyalty (VOP 6). */
async function tributeLate(ctx) {
  const [vassal] = vassalRulers(ctx).toSorted((a, b) => scoresOf(a).loyalty - scoresOf(b).loyalty);
  if (!vassal) return noVassals(ctx);
  return { rows: [row("vassal", signedText(scoresOf(vassal).loyalty), vassal.name), row("weeks", shown(await dice(ctx, "tributeLateWeeks")), loc("peace.ifDelayed"))] };
}

/** @type {Act} */
async function petition(ctx) {
  const [vassal] = await pickTwo(vassalRulers(ctx), ctx.throwOne);
  if (!vassal) return noVassals(ctx);
  const rolled = await dice(ctx, "petitionDice");
  const plus = num(ctx, "petitionPlus");
  const asked = rolled === null || plus === null ? null : rolled + plus;
  const favors = /** @type {{rows?: {name: string, min: number, max: number}[]} | null} */ (optTable("domain", "favorsDuties"))?.rows ?? [];
  const favor = asked === null ? null : /** @type {{name: string} | null} */ (bracketRow(favors, asked));
  return { rows: [row("vassal", "", vassal.name), row("asks", shown(asked), favor?.name ?? "")], buttons: loyaltyButton(vassal, num(ctx, "petitionLoyalty")) };
}

/* ------------------------- the court ------------------------- */

/** @type {(ctx: PeaceCtx, count?: number) => Promise<{rows: RollCardRow[], people: (Actor.Stored | null)[]}>} */
async function courtiers(ctx, count = 1) {
  const rows = [];
  /** @type {(Actor.Stored | null)[]} */
  const people = [];
  for (let i = 0; i < count; i += 1) {
    const { actor, thrown, kind } = await pickCourtier(ctx, people);
    people.push(actor);
    rows.push(row("courtier", shown(thrown), [actor?.name ?? loc("peace.nobodyOfKind"), kind].filter(Boolean).join(", ")));
  }
  return { rows, people };
}

/** @type {(unread: boolean) => string} */
const allWell = (unread) => loc(unread ? "result.unsaved" : "peace.allWell");

/** @type {Act} */
async function courtDeath(ctx) {
  const { rows, failed, unread } = await firstToFail(ctx, ctx.court.all, "death", (a, b) => scoresOf(b).age - scoresOf(a).age);
  return { rows, lines: [failed ? loc("result.dies", { name: failed.name }) : allWell(unread)], buttons: failed ? [button("slain", "fa-skull", { actor: failed.uuid, name: failed.name }, { name: failed.name })] : [] };
}

/** @type {Act} */
async function vanishing(ctx) {
  const { rows, failed, unread } = await firstToFail(ctx, ctx.court.all, "paralysis", (a, b) => scoresOf(a).age - scoresOf(b).age);
  if (!failed) return { rows, lines: [allWell(unread)] };
  return { rows: [...rows, row("days", shown(await dice(ctx, "vanishingDays")), loc("peace.untilKnown")), row("weeks", shown(await dice(ctx, "vanishingWeeks")), loc("peace.ifBusiness")), row("ransom", coin(product(num(ctx, "vanishingRansom"), classLevel(failed))), loc("peace.ifTaken"))], lines: [loc("peace.gone", { name: failed.name })] };
}

/** @type {Act} */
async function twoCourtiers(ctx, entry) {
  const { rows, people } = await courtiers(ctx, 2);
  const named = people.map((actor) => actor?.name ?? "—").join(", ");
  return { rows, forces: [{ ...force(ctx, entry, {}), name: `${entry.name}: ${named}` }] };
}

/** @type {Act} */
async function scandal(ctx, entry) {
  const { rows } = await courtiers(ctx);
  return { rows, buttons: [change(ctx, entry, "stopped", "fa-check", { ends: entry.does ?? "" })], forces: [force(ctx, entry, { moraleRoll: minus(num(ctx, "scandalRoll")) }, [await dice(ctx, "scandalMonths"), "month"])] };
}

/** @type {Act} */
async function bribery(ctx, entry) {
  const { rows } = await courtiers(ctx);
  return { rows, buttons: [change(ctx, entry, "cutIn", "fa-hand-holding-dollar", { hijinks: num(ctx, "briberyShare") }), change(ctx, entry, "lookAway", "fa-eye-slash", { hijinks: num(ctx, "briberyBlind") }), change(ctx, entry, "stopped", "fa-check", { ends: entry.does ?? "" })] };
}

/** @type {Act} */
async function ambition(ctx) {
  const { rows, people } = await courtiers(ctx);
  return { rows, buttons: loyaltyButton(people[0] === ctx.leader ? null : people[0] ?? null, num(ctx, "ambitionLoyalty")) };
}

/** @type {Act} */
async function pet(ctx) {
  const { rows } = await courtiers(ctx);
  return { rows: [...rows, row("petLoyalty", signedText(minus(num(ctx, "petLoyalty")) ?? 0))] };
}

/** @type {Act} The best loved is the one of the highest Charisma beside the ruler (VOP 7). */
function popular(ctx, entry) {
  const [best] = ctx.court.others.toSorted((a, b) => abilityMod(b, "cha") - abilityMod(a, "cha"));
  return {
    rows: [row("courtier", best ? signedText(abilityMod(best, "cha")) : "—", best?.name ?? loc("peace.nobodyOfKind"))],
    buttons: [change(ctx, entry, "belovedGone", "fa-heart-crack", { nextMorale: minus(num(ctx, "popularNext")), ends: entry.does ?? "" })],
    forces: [{ ...force(ctx, entry, {}), name: [entry.name, best?.name].filter(Boolean).join(": ") }],
  };
}

/** @type {Act} Old quarrels in force may be the ones that are made up. */
const accord = (ctx, entry) => ({ buttons: endings(ctx, entry, ["enmity", "feud", "factions"]) });

/* ------------------------- people who come ------------------------- */

/** @type {Act} */
const pretender = (ctx) => comes("pretender", levelBy(ctx, minus(num(ctx, "pretenderBelow"))));

/** @type {Act} */
async function assassin(ctx, entry) {
  const { hit } = await chance(ctx, "assassinChance");
  const [rolled, less] = [await dice(ctx, "assassinDice"), num(ctx, "assassinLess")];
  const level = rolled === null || less === null || !ctx.leader ? null : Math.max(num(ctx, "assassinLeast") ?? 0, classLevel(ctx.leader) + rolled - less);
  const kind = hit ? "assassin" : "nightblade";
  return { ...(await comes(kind, level, { classKey: kind })), forces: [force(ctx, entry, {})] };
}

/** @type {Act} What a thief takes comes off the domain's income as well as its treasury (VOP 8). */
async function thief(ctx, entry) {
  const gp = product(num(ctx, "thiefGp"), ctx.level);
  const { rows, buttons } = await comes("thief", ctx.level, { classKey: "thief" });
  return { rows: [...rows, row("steals", coin(gp))], buttons: [...buttons, change(ctx, entry, "stolen", "fa-sack-dollar", { gp: minus(gp), ends: entry.does ?? "" })], forces: [force(ctx, entry, {})] };
}

/** @type {Act} */
const courtSpy = async (ctx, entry) => ({ ...(await comes("spy", num(ctx, "courtSpyLevel"), { classKey: "thief" })), forces: [force(ctx, entry, {}, [await dice(ctx, "courtSpyMonths"), "month"])] });

/** @type {Act} */
async function censure(ctx, entry) {
  const { hit } = await chance(ctx, "censureChance");
  const { rows, buttons } = await comes("offended", levelBy(ctx, await dice(ctx, "censureDice")));
  return { rows: [row("author", "", loc(hit ? "peace.preacher" : "peace.bard")), ...rows], buttons: [...buttons, change(ctx, entry, "abandoned", "fa-gavel", { nextMorale: minus(num(ctx, "censureNext")) })] };
}

/** @type {Act} */
const visitor = (ctx) => comes("visitor", levelBy(ctx, minus(num(ctx, "visitorBelow"))));

/** @type {Act} */
const greatVisitor = async (ctx) => ({ rows: [row("above", shown(await dice(ctx, "greatVisitorAbove")))] });

/** @type {Act} */
const cult = async (ctx, entry) => ({ ...(await comes("cultLeader", levelBy(ctx, minus(num(ctx, "cultBelow")), num(ctx, "cultLeast") ?? 0), { classKey: "crusader" })), forces: [force(ctx, entry, {})] });

/** @type {Act} */
const envoy = (ctx) => comes("envoy", levelBy(ctx, minus(num(ctx, "envoyBelow"))), { classKey: "bard" });

/** @type {Act} */
async function soldier(ctx) {
  const [thrown, drop] = [ctx.figures["soldierDice"], num(ctx, "soldierDrop")];
  /** @type {RollCardRow[]} */
  const scores = [];
  if (typeof thrown === "string" && drop !== null) for (const key of ["int", "wil", "cha"]) scores.push(row(`score.${key}`, await ctx.throwOne(`${thrown}dl${drop}`)));
  const { rows, buttons } = await comes("soldier", num(ctx, "soldierLevel"), { classKey: "fighter" });
  return { rows: [...rows, ...scores], buttons };
}

/** The abilities, in the book's order. */
const ABILITIES = Object.freeze(["str", "int", "wil", "dex", "con", "cha"]);

/** @type {Act} One ability at its best, the rest thrown for. */
async function youth(ctx) {
  const at = (await ctx.throwOne(`1d${ABILITIES.length}`)) - 1;
  const scores = [];
  for (const [i, key] of ABILITIES.entries()) scores.push(row(`score.${key}`, shown(i === at ? num(ctx, "youthBest") : await dice(ctx, "youthDice"))));
  const [least, more] = [num(ctx, "youthAge"), await dice(ctx, "youthAgeDice")];
  return { rows: [...scores, row("age", least === null || more === null ? "—" : least + more, loc("peace.ifHuman"))] };
}

/** @type {Act} An old adventurer and the marks a life of it left (VOP 8). */
async function hero(ctx, entry) {
  const less = async (/** @type {string} */ key) => {
    const [rolled, by] = [await dice(ctx, `hero${key}Dice`), num(ctx, `hero${key}Less`)];
    return rolled === null || by === null ? "—" : rolled - by;
  };
  const [age, more] = [num(ctx, "heroAge"), await dice(ctx, "heroAgeDice")];
  const { rows, buttons } = await comes("hero", ctx.level);
  return { rows: [...rows, row("age", age === null || more === null ? "—" : age + more), row("wounds", await less("Wound")), row("marks", await less("Marks"))], buttons, forces: [force(ctx, entry, {})] };
}

/** @type {(ctx: PeaceCtx, key: string) => number | null} A figure the page gives by the kind of realm. */
const byRealm = (ctx, key) => num(ctx, `${key}${ctx.realmKind.charAt(0).toUpperCase()}${ctx.realmKind.slice(1)}`);

/** @type {Act} */
const party = (ctx) => ({ rows: [row("party", shown(byRealm(ctx, "party")), loc("peace.level"))] });

/** @type {Act} The sage's work brings a vagary of its own each season (VOP 9). */
const sage = (ctx, entry) => ({ rows: [row("fee", coin(num(ctx, "sageGp")))], lines: [loc("peace.byHand.fee")], buttons: [change(ctx, entry, "takeOn", "fa-handshake", { every: "season" })] });

/** @type {Act} */
async function artisan(ctx) {
  const { hit: grand } = await chance(ctx, "artisanChance");
  const fine = await chance(ctx, grand ? "artisanFinest" : "artisanFine");
  return {
    rows: [
      row("work", coin(product(num(ctx, "artisanGp"), ctx.realm)), loc(grand ? "peace.grandMaster" : "peace.master")),
      { ...row("magnificent", fine.thrown, loc("result.chance", { chance: String(fine.chance), thrown: String(fine.thrown) })), outcome: fine.hit ? loc("peace.courtReaction", { n: signedText(num(ctx, "artisanCourt") ?? 0) }) : loc("peace.ordinary") },
    ],
  };
}

/** @type {Act} */
const innovation = (ctx) => ({ rows: [row("invest", coin(byRealm(ctx, "innovation")))] });

/** @type {Act} */
function architect(ctx) {
  const worth = byRealm(ctx, "architect");
  const pct = num(ctx, "architectPct");
  return { rows: [row("work", coin(worth)), row("cost", coin(worth === null || pct === null ? null : (worth * pct) / 100))] };
}

/** @type {Act} */
const letter = async (ctx) => ({ rows: [row("treasure", coin(product(product(await dice(ctx, "letterDice"), num(ctx, "letterGp")), ctx.level)), loc("peace.ifMap"))] });

/* ------------------------- the way in ------------------------- */

/** @type {(way: number) => Act} What is foretold is thrown at once, so the Judge can hint at it, and comes at the domain's next throw. */
const prophecy = (way) => async (ctx, entry) => {
  const { entry: told, how } = await drawVagary("peace", {}, { parts: [], keep: way > 0 ? "better" : "worse", throwOne: ctx.throwOne });
  return { rows: told ? [{ name: loc("peace.foretold"), detail: `${told.name}: ${how}`, total: "" }] : [], forces: [{ ...force(ctx, entry, { nextPeace: way }), then: told && { act: "told", group: "", stack: told.id, count: 0, name: told.name } }] };
};

/** @type {Act} */
const oddWeather = (ctx, entry) => ({ forces: [force(ctx, entry, {}, [1, "week"])] });

/** @type {Readonly<Record<string, Act>>} What each result does; one not listed is told by its own words alone. */
const ACTS = Object.freeze({
  plague, emigration, pretender, catastrophe, assassin, ruin, envy: neighbor, cropFailure, raiders, armyPasses, hysteria, courtDeath, vanishing, thief, vassalStrife, courtSpy, feud, factions,
  tradeSlows: trade("tradeSlows", -1), tributeLate, stronghold, censure, enmity: twoCourtiers, idleTroops, scandal, bribery, malcontents, syndicate, oddWeather, popular, doom: prophecy(-1), fortune: prophecy(1),
  ambition, census, pet, accord, visitor, greatVisitor, letter, courtLove: twoCourtiers, charter, soldier, petition, cult, hero, party, envoy, sage, artisan, innovation, tradeBooms: trade("tradeBooms", 1),
  foreignSettlers, caravan, youth, marriage: neighbor, colony, architect, gift, hoard, harvest, settlers, blessed,
});

/**
 * Throw on each list of choices the entry's own sentences state; a list of vagaries to come waits for its time.
 * @param {PeaceCtx} ctx
 * @param {Vagary} entry
 * @returns {Promise<RollCardRow[]>}
 */
async function chosen({ throwOne }, { detail = "" }) {
  const entries = entriesOf("peace");
  const rows = [];
  for (const list of choicesIn(detail).filter((one) => !leadsOn(one, entries))) {
    const thrown = await throwOne(list.die);
    rows.push({ name: list.die, detail: choiceAt(list, thrown)?.text ?? "", total: thrown });
  }
  return rows;
}

/** @type {(month: MonthChange) => string[]} */
const monthLines = ({ landValue = 0, nextMorale = 0 }) => [landValue === 0 ? "" : loc("peace.landValue", { n: signedText(landValue) }), nextMorale === 0 ? "" : loc("peace.nextMorale", { n: signedText(nextMorale) })];

/**
 * Carry an entry out: its throws, its choices, its buttons, and what it leaves in force or on the month.
 * @param {PeaceCtx} ctx
 * @param {Vagary} entry
 * @returns {Promise<{rows: RollCardRow[], lines: string[], buttons: RollCardAction[], forces: Force[], month: MonthChange, shift: Shift | null, passes: boolean}>}
 */
export async function carryPeace(ctx, entry) {
  const { rows = [], lines = [], buttons = [], forces = [], month = {}, shift = null, passes = false } = (await ACTS[entry.does ?? ""]?.(ctx, entry)) ?? {};
  const told = forces.flatMap(({ effects, until }) => [...Object.entries(effects).map(([key, value]) => effectText(value, key)), until === null ? loc("card.untilEnded") : loc("card.until", { when: dateLabel(until) })]);
  return { rows: [...rows, ...(await chosen(ctx, entry))], lines: [...monthLines(month), ...told, ...lines].filter(Boolean), buttons, forces, month, shift, passes };
}
