// @ts-check
/**
 * What the page of each type of spell does not let stand together in a build (JJ pp. 344, 348-363). The Judge is told, and nothing is refused. Foundry-free.
 */
import { NO_ROW, UNWILLING_SAVES, WALL_SAVED, admits, aimOf, lastingOf, mends, named, numbersOf, pieceOf, reachOf, saveOf, secondChoices, workingOn } from "./spell-pieces.mjs";

/** @typedef {import("./spell-cost.mjs").BuildRow} BuildRow */
/** @typedef {import("./spell-pieces.mjs").Aim} Aim */
/** @typedef {import("./spell-pieces.mjs").Lasting} Lasting */

/** @typedef {{chosen: BuildRow, works: BuildRow[], aim: Aim, save: string, effects: BuildRow[]}} Chosen an effect, the rows that work on it, what they aim at, the save they give, and every effect of the build */

/** An effect its page holds to a saving throw, which the build gives none. */
const unsaved = (/** @type {Chosen} */ { chosen, save }) => pieceOf(chosen)?.harms === true && save === "none";

/** @type {(of: Chosen) => BuildRow[]} */
function deathLimits(of) {
  const { chosen, works, aim: { model, hdBelow }, save } = of;
  return [
    ...(unsaved(of) && model !== "hdPool" && !hdBelow ? [chosen] : []),
    ...(model === "area" ? named(works, "hdUnder") : []),
    ...(save && save !== "negates" ? named(works, "concentrationSave") : []),
  ];
}

/** @type {(of: Chosen) => BuildRow[]} */
function enchantmentLimits(of) {
  const { chosen, works, aim: { model, count, hdBelow, filters = [] } } = of;
  const most = Number(Reflect.get(hdBelow ?? {}, "flat") ?? Infinity);
  const alone = model === "creature" && Reflect.get(count ?? {}, "flat") === 1;
  const typed = named(works, "onlyTypeAsked").length > 0 || filters.some((kind) => kind !== "living");
  return [
    ...(unsaved(of) && model !== "hdPool" ? [chosen] : []),
    ...(model === "hdPool" || (model === "area" && typed) ? named(works, "hdUnder") : []),
    ...(named(works, "onlyMoral").length > 0 ? [] : named(works, "alsoUndead")),
    ...(alone || named(works, "hdUnder").length > 0 ? named(works, "fewestFirst") : []),
    ...(alone || model === "area" ? named(works, "saveWorseAlone") : []),
    // A save that none of those it reaches may throw is none.
    ...named(works, "saveNegatesFrom").filter(({ numbers }) => model !== "hdPool" && Number(numbersOf(numbers)[0] ?? 0) >= most),
  ];
}

/**
 * A save, and a throw, are for the reversed spell alone; its damage is thrown for from afar unless a row says not.
 * @type {(of: Chosen) => BuildRow[]}
 */
function healingLimits({ chosen, works }) {
  const made = pieceOf(chosen)?.row?.([], []) ?? null;
  const dearer = ["repairs", "restoresLife"].includes(chosen.piece) ? [] : named(works, "sourceSome");
  if (mends(made)) return [...named(works, "saveHalf", "saveNegates", "attack", "attackNone"), ...dearer];
  const throws = named(works, "attack", "attackNone");
  const unsaid = throws.length === 0 && made?.["type"] === "damage" && pieceOf(reachOf(works) ?? NO_ROW)?.reach === "far";
  return [...(unsaid ? [chosen] : []), ...(throws.length > 1 ? throws : []), ...named(works, "saveBoon"), ...dearer];
}

/**
 * A favour is one done to the creature it is laid on, and the dearer source is for hiding one from sight or hearing.
 * @type {(of: Chosen) => BuildRow[]}
 */
const illusionLimits = ({ chosen, works, aim }) => [
  ...(chosen.piece === "haunts" || (chosen.piece === "feigns" && aim.model === "area") ? named(works, "saveBoon") : []),
  ...(["conceals", "silences"].includes(chosen.piece) ? [] : named(works, "sourceSome")),
];

/** What moves the target by the caster's will, which a weight limits. */
const MOVING = Object.freeze(["lifts", "moves"]);
const TELEPORTING = Object.freeze(["teleports", "teleportsFar"]);
/** What only a creature can do, so a spell of it takes nothing off for sparing objects. */
const CREATURELY = Object.freeze(["rests", "hastens", "climbs", "treadsWater", "strikesAgain"]);
/**
 * The effect each dearer source is for.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
const SOURCED = Object.freeze({ sourceFlies: ["flies", "fliesLaden"], sourceTreads: ["treadsWater"], sourceMoves: MOVING, sourceTeleports: TELEPORTING });

/**
 * Whom a movement spell may be cast on: a row for the unwilling needs them let in, and one sparing objects must spare something.
 * @type {(of: Chosen) => BuildRow[]}
 */
function carriedLimits({ chosen, works, aim: { model, count }, save }) {
  const alone = CREATURELY.includes(chosen.piece);
  const letIn = named(works, "unwilling");
  return [
    ...(alone || model === "self" || model === "object" ? named(works, "creaturesAlone") : []),
    ...(model === "self" && Reflect.get(count ?? {}, "flat") !== 1 ? named(works, "willingStep", "willingLevel") : []),
    ...(model === "self" || model === "object" || save === "" ? letIn : []),
    ...(alone || model === "self" ? named(works, "objects") : []),
    ...(model === "self" && letIn.length > 0 ? named(works, ...UNWILLING_SAVES) : []),
    ...(letIn.length > 0 ? named(works, "saveBoon") : named(works, "attackUnwilling", "hampersUnwilling", ...UNWILLING_SAVES)),
  ];
}

/** @type {(of: Chosen) => BuildRow[]} */
function movementLimits(of) {
  const { chosen, works } = of;
  const moving = MOVING.includes(chosen.piece);
  const teleporting = TELEPORTING.includes(chosen.piece);
  const weights = named(works, "weightMost");
  const over = named(works, "instant");
  return [
    ...carriedLimits(of),
    ...(moving && weights.length === 0 ? [chosen] : []),
    ...(moving && weights.length === 1 ? [] : weights),
    ...(teleporting ? [] : named(works, "teleportErrs", "teleportBound")),
    ...(moving || teleporting ? [] : over),
    ...(over.length > 0 ? named(works, "sustained") : []),
    ...works.filter(({ piece }) => SOURCED[piece] && (unearthly(works) || !SOURCED[piece].includes(chosen.piece))),
  ];
}

/** What needs time to run. */
const RUNNING = Object.freeze(["sustained", "still", "endsDropped", "untilTriggered"]);

/**
 * A save is for what takes something away or keeps a creature off, and only a dispelling is over at once.
 * @type {(of: Chosen) => BuildRow[]}
 */
function protectionLimits({ chosen, works, aim: { model, count, filters = [] }, save }) {
  const alone = Reflect.get(count ?? {}, "flat") === 1;
  const held = named(works, "savesOnly");
  const over = named(works, "instant");
  const grounds = named(works, "sphere", "cube");
  return [
    ...(pieceOf(chosen)?.contested ? [] : named(works, "saveNone", "saveNegates")),
    ...(save !== "negates" || alone || model !== "recipient" ? named(works, "saveWorseAlone") : []),
    ...(chosen.piece === "bonusSave" && held.length === 1 ? [] : held),
    ...(chosen.piece === "dispels" ? [] : over),
    ...(over.length > 0 ? named(works, ...RUNNING) : []),
    ...(model === "self" && !alone ? named(works, "willingStep", "willingLevel", "willingNear") : []),
    ...(filters.includes("object") ? [] : named(works, "endsDropped")),
    ...(grounds.length > 0 || filters.includes("object") ? named(works, "around") : []),
  ];
}

/**
 * How long a summoning lasts beside a day, as its formats are told apart by.
 * @param {Lasting | null} lasting
 */
function againstDay(lasting) {
  const { shape, unit, value } = lasting?.field ?? {};
  if (shape === "perpetual" || unit === "weeks" || unit === "months" || (unit === "days" && Number(value) > 1)) return "longer";
  if (unit === "days") return "day";
  return lasting ? "shorter" : "";
}

/**
 * The format a summoning keeps every rule of, blank where it keeps none (JJ p. 358). A conjuration's least range and time are figures, left to the reader.
 * @param {BuildRow[]} works
 * @param {string} save
 */
function formatKept(works, save) {
  const all = (/** @type {string[]} */ ...pieces) => pieces.every((piece) => named(works, piece).length > 0);
  const lasts = againstDay(lastingOf(works));
  const commanded = named(works, "commandsMind", "commandsSpeech").length > 0;
  if (all("arrives", "onlyMonster", "castTurns", "commandsSpeech", "cooperates") && ["day", "longer"].includes(lasts) && save !== "negates") return "calling";
  if (all("appears", "attacks", "controlsHeld") && ["shorter", "day"].includes(lasts)) return "conjuration";
  const often = lasts === "day" ? ["limitDay", "limitLonger"] : ["limitLonger"];
  return all("appears", "resents") && commanded && ["day", "longer"].includes(lasts) && named(works, ...often).length > 0 ? "summoning" : "";
}

/** The row that prices a source's spell outside the three formats. */
const UNFORMED = Object.freeze({ sourceArcane: "unformedArcane", sourceDivine: "unformedDivine", sourceEldritch: "unformedEldritch" });
const FORMED = Object.freeze(["divineCall", "divineSummons", ...Object.values(UNFORMED)]);

/**
 * The source rows that do not fit the format a summoning keeps, or the source itself where the row for that is missing.
 * @param {BuildRow[]} works
 * @param {string} format
 */
function sourceLimits(works, format) {
  const [source] = named(works, ...Object.keys(UNFORMED));
  if (!source) return [];
  const formed = format === "calling" ? "divineCall" : "divineSummons";
  const forFormat = source.piece === "sourceDivine" ? formed : "";
  const wants = format ? forFormat : /** @type {Record<string, string>} */ (UNFORMED)[source.piece] ?? "";
  return [
    ...(wants && named(works, wants).length === 0 ? [source] : []),
    ...named(works, ...FORMED).filter(({ piece }) => piece !== wants),
    ...(source.piece === "sourceEldritch" && format === "calling" ? [] : named(works, "sourceFlyers")),
  ];
}

/**
 * A summoning says the most Hit Dice of what it calls, takes one of each choice, and is priced by the format it keeps.
 * @type {(of: Chosen) => BuildRow[]}
 */
function summoningLimits({ chosen, works, save }) {
  const format = formatKept(works, save);
  const held = named(works, "controlsHeld").length > 0;
  return [
    ...(named(works, "hdMost").length === 0 ? [chosen] : []),
    ...secondChoices(works),
    ...(held ? named(works, "arrives") : named(works, "attacks")),
    ...(format === "calling" ? named(works, "limitDay", "limitElement") : []),
    ...sourceLimits(works, format),
  ];
}

/** Whether a row is for an eldritch spell alone, and the build names another source. */
const unearthly = (/** @type {BuildRow[]} */ works) => named(works, "source").length > 0 && named(works, "sourceEldritch").length === 0;
/** The rows of the dearer sources that no effect they work on is sold for, or that another source than theirs is named beside. */
const sourcedInVain = (/** @type {BuildRow[]} */ works, /** @type {BuildRow[]} */ effects) =>
  works.filter((row) => SOURCED_CHANGES[row.piece] && (unearthly(works) || effects.every(({ key, piece }) => piece !== SOURCED_CHANGES[row.piece] || (row.to !== "" && row.to !== key))));
/** What changes a weapon as well as a creature. */
const ON_WEAPONS = Object.freeze(["strikesHarder", "betters", "returnsThrown", "gainsPower", "effectByHand"]);
/**
 * What is sold for sight or for flight alone.
 * @type {Readonly<Record<string, string>>}
 */
const SOURCED_CHANGES = Object.freeze({ sourceSees: "seesUnlit", sourceFlies: "fliesWinged" });

/**
 * A new form's own rows need one, a blow at the unwilling needs them let in, and one row sets the size.
 * @type {(of: Chosen) => BuildRow[]}
 */
function transmogrificationLimits({ chosen, works, effects, aim: { model, weapon } }) {
  const formed = named(effects, "takesForm").length > 0;
  const letIn = admits(works);
  const touched = named(works, "touch").length > 0;
  return [
    ...(formed && ["takesForm", "formGains"].includes(chosen.piece) ? [] : named(works, "formAsked")),
    ...(formed || chosen.piece !== "formGains" ? [] : [chosen]),
    ...(letIn && model !== "self" ? [] : named(works, "attackUnwilling")),
    // A touch laid on one that may resist needs a throw to hit (JJ p. 360).
    ...(letIn && touched && !weapon && named(works, "attackUnwilling").length === 0 ? named(works, "touch") : []),
    ...named(works, "sizeLarge", "sizeHuge", "sizeGigantic", "sizeAny").slice(1),
    ...(weapon ? [] : named(works, "weaponAsked", "onlyAgainst")),
    ...(weapon && !ON_WEAPONS.includes(chosen.piece) ? [chosen] : []),
    ...(weapon ? named(works, "undeadToo", "deadToo") : []),
    ...(model === "self" ? named(works, "willingStep", "willingLevel") : []),
    ...sourcedInVain(works, effects),
  ];
}

/** The choices of a wall of which one is made. */
const ONE_WALL = Object.freeze([["wallArea"], ["wallThick"], ["wallMatter"], ["wallShaped"], ["wallBonded"], ["wallForm"], ["wallMoves"], ["wallClear", "wallOver"]]);

/**
 * A wall has one size, one matter and one place, and a save lessens its harm alone.
 * @type {(of: Chosen) => BuildRow[]}
 */
function wallLimits({ works, effects }) {
  const lessened = (/** @type {BuildRow} */ save) => effects.some(({ key, piece }) => WALL_SAVED.includes(piece) && (save.to === key || effects.every((one) => one.key !== save.to)));
  return [...ONE_WALL.flatMap((pieces) => named(works, ...pieces).slice(1)), ...named(works, "saveHalf", "saveNegates").filter((save) => !lessened(save))];
}

/**
 * What a type's page does not let stand together, and the page.
 * @type {Readonly<Record<string, {page: string, of: (of: Chosen) => BuildRow[]}>>}
 */
const LIMITS = Object.freeze({ death: { page: "JJ 344", of: deathLimits }, enchantment: { page: "JJ 348-349", of: enchantmentLimits }, healing: { page: "JJ 350", of: healingLimits }, illusion: { page: "JJ 353", of: illusionLimits }, movement: { page: "JJ 354-355", of: movementLimits }, protection: { page: "JJ 356-357", of: protectionLimits }, summoning: { page: "JJ 358-359", of: summoningLimits }, transmogrification: { page: "JJ 360-361", of: transmogrificationLimits }, wall: { page: "JJ 362-363", of: wallLimits } });

/** The page that limits what a type of spell may be built of, blank where none is read. */
export const limitsPage = (/** @type {string} */ school) => LIMITS[school]?.page ?? "";

/**
 * The rows a spell's page does not let stand as they are (JJ pp. 344, 348-363): the Judge is told, and nothing is refused.
 * @param {import("./spell-cost.mjs").SpellBuild} build
 * @returns {string[]} the words of each
 */
export function offLimits({ school, rows }) {
  const page = LIMITS[school];
  if (!page) return [];
  const effects = rows.filter((row) => row.part === "effect" && !row.times);
  const keys = new Set(effects.map(({ key }) => key));
  return [...new Set(effects.flatMap((chosen) => {
    const works = workingOn(rows, keys, chosen.key);
    return page.of({ chosen, works, aim: aimOf(works), save: saveOf(works), effects }).map(({ label }) => label);
  }))];
}
