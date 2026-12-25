// @ts-check
/* global foundry, fromUuidSync, ChatMessage */
/**
 * The spell sheet's Build tab: the imported charts a custom spell is chosen
 * from (JJ pp. 339-363), the rows chosen, and the press that sets the level
 * they come to and posts the sum on a card. A chosen row is a copy, so its
 * words and figure stay the sheet's to edit, and a row may be typed whole.
 * A second press writes what the rows do at the cast (`spell-pieces.mjs`) as
 * the spell's own effect rows and shape, each still edited where it always was.
 */
import { MODULE_ID, FLAG_SPELL, LANG_PREFIX, SPELL_TYPE } from "./constants.mjs";
import { magicSets, refuseUnloaded } from "./rules.mjs";
import { BUILD_PARTS, levelOfPoints, priceBuild } from "./spell-cost.mjs";
import { PIECES, WRITTEN, applyBuild, composeSpell, limitsPage, offLimits, ownRows, piecesOf, variantsOf } from "./spell-pieces.mjs";
import SpellExtras from "./spell-extras.mjs";
import { effectRowView } from "./describe.mjs";
import { coreFieldsFrom, splitList } from "./spell-logic.mjs";
import { CONDITION_KEYS, DAMAGE_TYPES, choicesOf } from "../lib/vocab.mjs";
import { MONSTER_TYPES } from "../monsters/config.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { automationOn } from "../lib/automations.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { TARGET_FILTERS, vocabChoices, vocabLabel } from "../lib/magic-vocab.mjs";
import { byCookbookIdAsync, cookbookId, cookbookRow } from "../lib/library.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { worldTableSocket } from "../lib/board-tables.mjs";

/** The imported document the charts are read from. */
const SPELL_CHARTS = "customSpells";
const BUILD_PREFIX = `${LANG_PREFIX}.build`;
const loc = /** @type {(key: string, data?: Record<string, unknown>) => string} */ (makeLoc(BUILD_PREFIX));
const BUILD_PATH = `flags.${MODULE_ID}.${FLAG_SPELL}.build`;

const CONDITIONS = () => /** @type {Record<string, string>} */ (choicesOf(CONDITION_KEYS));
/**
 * Every way to choose so many of a list.
 * @param {string[]} list
 * @param {number} count
 * @returns {string[][]}
 */
const chosenOf = (list, count) => (count < 1 ? [[]] : list.flatMap((one, i) => chosenOf(list.slice(i + 1), count - 1).map((rest) => [one, ...rest])));
/** Each set of so many saving throws, as one choice. */
function saveSets(/** @type {string} */ numbers) {
  const { none: _none, ...saves } = vocabChoices("saveCategory");
  const [count = ""] = splitList(numbers);
  return Object.fromEntries(chosenOf(Object.keys(saves), Number(count) || 1).map((set) => [set.join(", "), set.map((key) => saves[key]).join(", ")]));
}
/**
 * What a kind of piece names, as the module's own list of it; an element is typed, as the spell's are.
 * @type {Record<string, (numbers: string) => Record<string, string>>}
 */
const KINDS = { save: saveSets, spellType: () => vocabChoices("spellType"), creatureType: () => /** @type {Record<string, string>} */ (choicesOf(MONSTER_TYPES)), damage: () => /** @type {Record<string, string>} */ (choicesOf(DAMAGE_TYPES)), condition: CONDITIONS, filter: () => vocabChoices("targetFilter") };
/**
 * The kinds that are documents: what each sits in a socket as, and what its socket takes.
 * @type {Record<string, {type: string, legend: string, refusal: string, takes: (doc: {documentName?: string, type?: string}) => boolean}>}
 */
const HELD = {
  creature: { type: "Actor", legend: "kind.creature", refusal: "creatureRefused", takes: ({ documentName }) => documentName === "Actor" },
  spell: { type: "Item", legend: "kind.spell", refusal: "spellRefused", takes: ({ documentName, type }) => documentName === "Item" && type === SPELL_TYPE },
};
/** The document a build row names, by its imported id or its uuid. */
const heldBy = (/** @type {string} */ ref, type = "Actor") => /** @type {{uuid: string, name: string} | null} */ (/** @type {unknown} */ (ref ? (cookbookRow(type, ref) ?? fromUuidSync(/** @type {never} */ (ref), { strict: false })) : null));
const choiceLabel = (/** @type {() => Record<string, string>} */ choices, /** @type {string} */ key) => choices()[key] ?? key;

/** @typedef {import("./spell-cost.mjs").BuildPart} BuildPart */
/** @typedef {import("./spell-cost.mjs").BuildRow} BuildRow */
/** @typedef {import("./spell-cost.mjs").SpellBuild} SpellBuild */
/** @typedef {import("./spell-pieces.mjs").Piece} Piece */
/** @typedef {{label?: string, baseCost?: string, factor?: string, baseCostFigure?: number | null, baseCostTimes?: boolean, factorFigure?: number | null, spellBuildPoints?: number | null, piece?: string, numbers?: string, kind?: string}} ChartRow */
/** @typedef {{id: string, label: string, figure: number | null, times: boolean, group: string, piece: string, numbers: string, kind: string}} ChartOption */
/** @typedef {{lists?: {level?: number | null}[], build: SpellBuild}} SpellData */
/** @typedef {{update: (change: Record<string, unknown>) => Promise<unknown>}} Writable */
/** @typedef {{item: Item.Stored, isEditable: boolean, submit: () => Promise<unknown>, render: () => Promise<unknown>}} BuildSheet the sheet a press comes from */

const PARTS = /** @type {BuildPart[]} */ (Object.keys(BUILD_PARTS));

/**
 * @param {string} id
 * @returns {Record<string, ChartRow>}
 */
const chart = (id) => /** @type {Record<string, ChartRow> | null} */ (optTable(SPELL_CHARTS, id)) ?? {};

/**
 * The points one level spans.
 * @returns {number | null}
 */
function pointsPerLevel() {
  const read = /** @type {{level?: {points?: number}} | null} */ (optTable(SPELL_CHARTS, "spellLevel"));
  return read?.level?.points ?? null;
}

/** What tells one choice of a chart's row from the next: a piece, a condition, a kind, a creature, or the dice as they stand. */
function variantLabel(/** @type {string} */ of) {
  if (Object.hasOwn(PIECES, of)) return loc(`piece.${of}`);
  if (Object.hasOwn(TARGET_FILTERS, of)) return vocabLabel("targetFilter", of);
  return Object.hasOwn(CONDITION_KEYS, of) ? choiceLabel(CONDITIONS, of) : (heldBy(of)?.name ?? of);
}

/**
 * The rows of one chart to choose from; a row with a label alone heads those under it.
 * @param {string} school
 * @param {BuildPart} part
 * @returns {ChartOption[]}
 */
function chartOptions(school, part) {
  let group = "";
  /** @type {ChartOption[]} */
  const options = [];
  for (const [id, row] of Object.entries(chart(`${school}${BUILD_PARTS[part]}`))) {
    const label = row.label ?? "";
    const effect = part === "effect";
    const printed = effect ? row.baseCost : row.factor;
    if (!printed) {
      group = label;
      continue;
    }
    const priced = { figure: (effect ? row.baseCostFigure : row.factorFigure) ?? null, times: !effect || row.baseCostTimes === true, group };
    // A cost of so many for each level of a spell has no figure until the spell is named, so what it prints is the piece's number.
    const each = PIECES[row.piece ?? ""]?.kind === "spell" ? { numbers: /[\d.]+/u.exec(printed)?.[0] ?? "" } : {};
    // A row that offers one of several pieces, dice, conditions or creatures is a choice for each.
    for (const [i, { of, ...does }] of variantsOf(row).entries()) options.push({ ...priced, ...does, ...each, id: i ? `${id}:${i}` : id, label: of ? loc("variant", { label, of: variantLabel(of) }) : label });
  }
  return options;
}

/**
 * @param {unknown} item
 * @returns {SpellData}
 */
const dataOf = (item) => /** @type {SpellData} */ (/** @type {unknown} */ (SpellExtras.fromItem(item).toObject()));

/**
 * A figure as the tab and the card show it.
 * @param {number | null} value
 * @param {boolean} [times]
 * @returns {string}
 */
const shown = (value, times = false) => (value === null ? "—" : `${times ? "×" : ""}${Math.round(value * 1000) / 1000}`);

/**
 * The options of one chart as a select draws them, under the page's own headings.
 * @param {ChartOption[]} options
 * @returns {{group: string, options: {value: string, label: string}[]}[]}
 */
function grouped(options) {
  /** @type {Map<string, {value: string, label: string}[]>} */
  const groups = new Map();
  for (const { id, label, figure, times, group } of options) groups.set(group, [...(groups.get(group) ?? []), { value: id, label: `${label} (${shown(figure, times)})` }]);
  return [...groups].map(([group, rows]) => ({ group, options: rows }));
}

/** The id an import stamped on a document, "" for one made by hand. */
const importedId = (/** @type {unknown} */ doc) => (doc ? cookbookId(/** @type {never} */ (doc)) : "");
const heldKey = (/** @type {string} */ key) => `held-${key}`;
/** A row priced by the level of the spell it names (JJ p. 356), once that is known. */
const pricedBy = (/** @type {BuildRow} */ { piece, numbers, figure }, /** @type {unknown} */ doc) => {
  const level = numOrNull(/** @type {{system?: {lvl?: number}}} */ (doc)?.system?.lvl);
  const each = numOrNull(splitList(numbers)[0]);
  return PIECES[piece]?.kind === "spell" && level !== null && each !== null ? level * each : figure;
};

/**
 * The socket of each part's chart, by part; a part whose chart was not imported has none.
 * @param {BuildSheet} sheet
 * @returns {Map<BuildPart, NonNullable<ReturnType<typeof worldTableSocket>>>}
 */
function chartSockets(sheet) {
  const { school } = dataOf(sheet.item).build;
  const made = school ? PARTS.map((part) => /** @type {const} */ ([part, worldTableSocket(`${SPELL_CHARTS}.${school}${BUILD_PARTS[part]}`, { name: `chart-${part}`, legend: loc("chart", { part: loc(`part.${part}`) }), written: () => sheet.render() })])) : [];
  return new Map(made.flatMap(([part, socket]) => (socket ? [[part, socket]] : [])));
}

/**
 * Wire the tab's sockets: each part's chart, and the document of each row that names one.
 * @param {BuildSheet} sheet
 * @param {HTMLElement} element
 */
function bindBuild(sheet, element) {
  /** @type {Record<string, import("../lib/document-socket.mjs").Socket>} */
  const sockets = {};
  for (const { view, socket } of chartSockets(sheet).values()) sockets[view.key] = socket;
  for (const { key, piece } of dataOf(sheet.item).build.rows) {
    const held = HELD[PIECES[piece]?.kind ?? ""];
    if (!held) continue;
    sockets[heldKey(key)] = {
      takes: held.takes,
      refusal: loc(held.refusal),
      write: async (uuid, doc) => {
        await sheet.submit();
        await writeRows(sheet.item, (rows) => rows.map((row) => (row.key === key ? { ...row, kind: importedId(doc) || uuid, figure: pricedBy(row, doc) } : row)));
      },
    };
  }
  bindSockets(element, sockets, { editable: sheet.isEditable });
}

/**
 * What a row does at the cast, as the tab edits it: its piece, the numbers that piece reads, and what it names.
 * @param {BuildRow} row
 * @param {boolean} editable
 */
function pieceView({ key, part, piece, numbers, kind }, editable) {
  const names = piecesOf(part);
  const read = names.includes(piece) ? PIECES[piece] : undefined;
  const known = KINDS[read?.kind ?? ""]?.(numbers) ?? null;
  const held = HELD[read?.kind ?? ""];
  const kinds = known && kind && !Object.hasOwn(known, kind) ? { ...known, [kind]: splitList(kind).map((/** @type {string} */ one) => choiceLabel(() => known, one)).join(", ") } : known;
  return {
    pieces: Object.fromEntries(names.map((name) => [name, loc(`piece.${name}`)])),
    // A part with one piece leaves nothing to pick.
    picks: names.length > 1,
    asksNumbers: Boolean(read?.numbers.length),
    numberNames: (read?.numbers ?? []).map((name) => loc(`number.${name}`)).join(", "),
    kindLabel: read?.kind ? loc(`kind.${read.kind}`) : "",
    // A document sits in a socket of its own.
    held: held ? socketView({ key: heldKey(key), legend: loc(held.legend), uuid: kind && (heldBy(kind, held.type)?.uuid ?? kind), editable }) : null,
    kinds,
  };
}

/**
 * What the Build tab draws. It reads the charts, so the sheet asks for it once they are in hand.
 * @param {BuildSheet} sheet
 * @returns {Record<string, unknown>}
 */
function buildView(sheet) {
  const { build } = dataOf(sheet.item);
  const charts = chartSockets(sheet);
  const price = priceBuild(build, pointsPerLevel());
  const effects = build.rows.filter((row) => row.part === "effect" && !row.times);
  const all = { value: "", label: loc("allEffects") };
  return {
    buildPath: BUILD_PATH,
    build,
    schools: vocabChoices("spellType"),
    parts: PARTS.map((part) => ({
      part,
      label: loc(`part.${part}`),
      cite: loc("cite"),
      rows: build.rows.flatMap((row, index) => (row.part === part ? [{ ...row, index, modifies: effects.length > 1 && (part !== "effect" || row.times), targets: [all, ...effects.map(({ key, label }) => ({ value: key, label }))], ...pieceView(row, sheet.isEditable) }] : [])),
      chart: charts.get(part)?.view ?? null,
      groups: build.school ? grouped(chartOptions(build.school, part)) : [],
    })),
    price: { effectCost: shown(price.effectCost), factors: price.factors.map(({ part, factor }) => ({ label: loc(`part.${part}`), factor: shown(factor, true) })), points: shown(price.points), level: shown(price.level) },
    missing: price.missing.map((part) => loc(`part.${part}`)).join(", "),
    blank: price.blank.join(", "),
    offLimits: offLimits(build).join(", "),
    limitsPage: limitsPage(build.school),
    unpriced: price.level === null,
    writes: automationOn("automateSpellBuild"),
    breakthroughs: Object.values(chart("breakthroughPoints")).flatMap(({ label, spellBuildPoints }) => (label && spellBuildPoints ? [{ label: loc("breakthrough", { label, points: spellBuildPoints }), points: spellBuildPoints }] : [])),
  };
}

/**
 * Write the rows of a spell's build.
 * @param {Item.Stored} item
 * @param {(rows: BuildRow[]) => BuildRow[]} change
 */
async function writeRows(item, change) {
  await /** @type {Writable} */ (/** @type {unknown} */ (item)).update({ [`${BUILD_PATH}.rows`]: change(dataOf(item).build.rows) });
}

/**
 * The dice, the bonus a level and the damage types of an imported spell's row, for a piece whose chart leaves any of them out; blank where the spell is not imported.
 * @param {Piece["like"]} like
 * @returns {Promise<{numbers: string, kind: string}>}
 */
async function likeRow(like) {
  const spell = like && (await byCookbookIdAsync("Item", like.id));
  if (!spell) return { numbers: "", kind: "" };
  const { effects = [] } = /** @type {import("./spell-pieces.mjs").SpellFlag} */ (/** @type {unknown} */ (dataOf(spell)));
  if (!like.key) return { numbers: "", kind: [...new Set(effects.flatMap(({ damage }) => (Array.isArray(damage) ? damage.map(String) : [])))].join(", ") };
  const row = /** @type {{roll?: string, rollBonus?: {per?: number | null}, value?: {flat?: number | null}, damage?: Iterable<string>} | undefined} */ (effects.find(({ key }) => key === like.key));
  return { numbers: row?.roll ? [row.roll, row.rollBonus?.per ?? ""].join(", ") : String(row?.value?.flat ?? ""), kind: [...(row?.damage ?? [])].join(", ") };
}

/** The choice a row typed by hand starts from. */
const BLANK_CHOICE = Object.freeze({ label: "", figure: null, piece: "", numbers: "", kind: "" });

/**
 * Add a row to a part: the chart's row the part's select names, else a blank one to type.
 * @param {BuildSheet} sheet
 * @param {HTMLElement} target
 */
async function addRow(sheet, target) {
  const part = PARTS.find((known) => known === target.dataset["part"]);
  if (!part) return;
  const picked = target.closest("[data-build-part]")?.querySelector("select[data-build-pick]");
  const value = picked ? String(Reflect.get(picked, "value")) : "";
  await sheet.submit();
  const option = chartOptions(dataOf(sheet.item).build.school, part).find(({ id }) => id === value);
  const times = option?.times ?? part !== "effect";
  // An effect's modifier works on the effect chosen before it, each being priced apart (JJ p. 341).
  const before = part === "effect" && times ? dataOf(sheet.item).build.rows.findLast((row) => row.part === "effect" && !row.times)?.key : "";
  const { label, figure, piece, numbers, kind } = option ?? BLANK_CHOICE;
  const like = await likeRow(PIECES[piece]?.like);
  const row = { key: foundry.utils.randomID(), part, label, figure, times, to: before ?? "", piece, numbers: numbers || like.numbers, kind: kind || like.kind };
  await writeRows(sheet.item, (rows) => [...rows, row]);
}

/**
 * Take a row off; a modifier that worked on it works on all the effects.
 * @param {BuildSheet} sheet
 * @param {HTMLElement} target
 */
async function removeRow(sheet, target) {
  await sheet.submit();
  await writeRows(sheet.item, (rows) => {
    const gone = rows[Number(target.dataset["index"])]?.key;
    return rows.filter(({ key }) => key !== gone).map((row) => (row.to === gone ? { ...row, to: "" } : row));
  });
}

/**
 * The board: the points, those a breakthrough gave, and the level they make unless one is typed.
 * @param {string} title
 * @param {{points: number | null, bonus: number | null}} at
 * @returns {Promise<{points: number | null, bonus: number | null, level: number | null} | null>}
 */
function askLevel(title, { points, bonus }) {
  /**
   * @param {string} name
   * @param {number | null} value
   * @returns {string}
   */
  const field = (name, value) => `<div class="form-group"><label>${esc(loc(name))}</label><input type="number" step="1" name="${name}" value="${value ?? ""}" /></div>`;
  return askBoard({
    title,
    content: `<p class="hint">${esc(loc("boardHint"))}</p>${field("points", points)}${field("bonus", bonus)}${field("level", null)}`,
    read: (valueOf) => ({ points: numOrNull(valueOf("points")), bonus: numOrNull(valueOf("bonus")), level: numOrNull(valueOf("level")) }),
    once: { icon: "fa-solid fa-check", label: loc("setLevel") },
  });
}

/**
 * The card of a spell's price: every row chosen with its figure, then the sum.
 * @param {string} name
 * @param {SpellBuild} build
 * @param {{points: number | null, bonus: number | null, level: number}} said
 * @returns {string}
 */
function priceCard(name, build, { points, bonus, level }) {
  const { effectCost } = priceBuild(build, null);
  const sections = PARTS.map((part) => ({
    title: loc(`part.${part}`),
    rows: build.rows.filter((row) => row.part === part).map((row) => ({ name: row.label, total: shown(row.figure, row.times), detail: build.rows.find(({ key }) => key === row.to)?.label ?? "" })),
  }));
  return renderRollCard({
    title: loc("cardTitle", { level }),
    subtitle: name,
    sections,
    labels: { name: loc("choice"), total: loc("figure") },
    lines: [loc("cardEffects", { cost: shown(effectCost) }), loc("cardPoints", { points: shown(points), bonus: bonus ?? 0 }), loc("cite")],
    bare: true,
  });
}

/**
 * Set the spell's level to what its build comes to, and post the sum. A right click opens the board first.
 * @param {BuildSheet} sheet
 * @param {Event} event
 */
async function setLevelNow(sheet, event) {
  await sheet.submit();
  const { item } = sheet;
  const { build, lists = [] } = dataOf(item);
  const perLevel = pointsPerLevel();
  const { points } = priceBuild(build, perLevel);
  const said = asksBoard(event) ? await askLevel(item.name, { points, bonus: build.bonus }) : { points, bonus: build.bonus, level: null };
  if (!said) return;
  const level = said.level ?? levelOfPoints(said.points, said.bonus, perLevel);
  if (level === null) {
    notifyGuidance("warn", loc("noLevel"));
    return;
  }
  // The spell's first list states core's level where it has one (`coreFieldsFrom`).
  const listed = lists.length > 0 ? { [`flags.${MODULE_ID}.${FLAG_SPELL}.lists`]: lists.map((list, i) => (i === 0 ? { ...list, level } : list)) } : {};
  await /** @type {Writable} */ (/** @type {unknown} */ (item)).update({ "system.lvl": level, ...(build.school ? { [`flags.${MODULE_ID}.${FLAG_SPELL}.type`]: build.school } : {}), ...listed });
  await postInChatMode({ speaker: ChatMessage.getSpeaker(), content: priceCard(item.name, build, { ...said, level }) });
}

/**
 * The board of what a press writes: each part, and whether the spell's other rows go.
 * @param {string} title
 * @param {number} others how many rows the spell has that its build did not write
 * @returns {Promise<{parts: import("./spell-pieces.mjs").Written[], clear: boolean} | null>}
 */
function askWrite(title, others) {
  const tick = (/** @type {string} */ name, /** @type {string} */ label, on = true) => `<div class="form-group"><label>${esc(label)}</label><input type="checkbox" name="${name}"${on ? " checked" : ""} /></div>`;
  const clear = others > 0 ? tick("clear", loc("clearOthers", { n: others }), false) : "";
  return askBoard({
    title,
    content: `<p class="hint">${esc(loc("writeHint"))}</p>${WRITTEN.map((part) => tick(part, loc(`part.${part === "effects" ? "effect" : part}`))).join("")}${clear}`,
    read: (valueOf) => ({ parts: WRITTEN.filter((part) => Boolean(valueOf(part))), clear: Boolean(valueOf("clear")) }),
    once: { icon: "fa-solid fa-check", label: loc("writeEffects") },
  });
}

/**
 * The card of what a build wrote: each effect with its cost, the rest of the spell with its factor, and what the table still handles.
 * @param {string} name
 * @param {{build: SpellBuild, wrote: Record<string, unknown>[], kept: Record<string, unknown>[], shape: BuildPart[], timed: boolean, composed: import("./spell-pieces.mjs").ComposedSpell}} said
 * @returns {string}
 */
function writtenCard(name, { build, wrote, kept, shape, timed, composed }) {
  const { factors } = priceBuild(build, null);
  const view = (/** @type {Record<string, unknown>} */ effect, /** @type {number} */ i) => {
    const read = /** @type {{kind: string, text: string}} */ (/** @type {unknown} */ (effectRowView(effect, i)));
    const from = build.rows.find(({ key }) => `_${key}` === effect["key"]);
    return { name: read.kind, detail: read.text, total: from ? shown(from.figure, from.times) : "" };
  };
  const line = (/** @type {string} */ key, /** @type {string[]} */ rows) => (rows.length > 0 ? [loc(key, { rows: rows.join("; ") })] : []);
  const rest = shape.map((part) => ({ name: loc(`part.${part}`), detail: build.rows.filter((row) => row.part === part).map(({ label }) => label).join("; "), total: shown(factors.find((one) => one.part === part)?.factor ?? null, true) }));
  const cast = timed ? build.rows.filter(({ piece }) => PIECES[piece]?.casting).slice(0, 1).map(({ label, figure }) => ({ name: loc("part.castingTime"), detail: label, total: shown(figure, true) })) : [];
  return renderRollCard({
    title: loc("writtenTitle"),
    subtitle: name,
    sections: [{ title: loc("part.effect"), rows: wrote.map(view) }, { title: loc("writtenKept"), rows: kept.map(view) }, { title: loc("writtenShape"), rows: [...rest, ...cast] }].filter(({ rows }) => rows.length > 0),
    labels: { name: loc("does"), total: loc("figure") },
    lines: [...line("writtenByHand", composed.byHand), ...line("writtenBlank", composed.blank), loc("cite")],
    bare: true,
  });
}

/**
 * Write what the build's rows do as the spell's effect rows and shape, and post them. A right click opens the
 * board first, and so does a press on a spell with rows of its own, which the build's would double.
 * @param {BuildSheet} sheet
 * @param {Event} event
 */
async function writeNow(sheet, event) {
  await sheet.submit();
  const { item } = sheet;
  const spell = /** @type {import("./spell-pieces.mjs").SpellFlag & {build: SpellBuild}} */ (/** @type {unknown} */ (dataOf(item)));
  const { build } = spell;
  if (build.rows.length === 0) {
    notifyGuidance("warn", loc("nothingToWrite"));
    return;
  }
  const made = new Set(build.rows.map(({ key }) => `_${key}`));
  const others = ownRows(spell).filter((row) => !made.has(String(row["key"]))).length;
  const said = asksBoard(event) || others > 0 ? await askWrite(item.name, others) : { parts: WRITTEN, clear: false };
  if (!said) return;
  const composed = composeSpell(build);
  const { change, wrote, kept } = applyBuild(spell, composed, { ...said, school: build.school });
  const clean = /** @type {Record<string, unknown>} */ (SpellExtras.normalize({ ...spell, ...change }));
  const core = /** @type {Record<string, string>} */ (coreFieldsFrom(clean));
  const flag = Object.fromEntries(Object.keys(change).map((path) => [`flags.${MODULE_ID}.${FLAG_SPELL}.${path}`, clean[path]]));
  await /** @type {Writable} */ (/** @type {unknown} */ (item)).update({ ...flag, ...Object.fromEntries(Object.entries(core).map(([key, value]) => [`system.${key}`, value])) });
  const shape = PARTS.filter((part) => part !== "effect" && part in change);
  await postInChatMode({ speaker: ChatMessage.getSpeaker(), content: writtenCard(item.name, { build, wrote, kept, shape, timed: "castingTime" in change, composed }) });
}

/** Give the spell the extra points a breakthrough earned. */
const setBonus = async (/** @type {BuildSheet} */ sheet, /** @type {HTMLElement} */ target) => {
  await sheet.submit();
  await /** @type {Writable} */ (/** @type {unknown} */ (sheet.item)).update({ [`${BUILD_PATH}.bonus`]: numOrNull(target.dataset["points"]) });
};

const command = (/** @type {(sheet: BuildSheet, target: HTMLElement, event: Event) => Promise<void>} */ press) =>
  /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (magicSets["spellBuild"]).command(press, { refuse: refuseUnloaded(null) });
const presses = { add: command(addRow), level: command((sheet, _target, event) => setLevelNow(sheet, event)) };

/** The Build tab's presses, for the sheet's own `actions`; a right click on the level reaches it too. */
export const BUILD_ACTIONS = Object.freeze({
  /** @this {BuildSheet} */
  async buildAdd(/** @type {Event} */ event, /** @type {HTMLElement} */ target) {
    await presses.add(this, target, event);
  },
  /** @this {BuildSheet} */
  async buildRemove(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await removeRow(this, target);
  },
  /** @this {BuildSheet} */
  async buildBonus(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await setBonus(this, target);
  },
  buildWrite: rollAction(
    /** @this {BuildSheet} */
    async function write(event) {
      await writeNow(this, event);
    },
  ),
  buildLevel: rollAction(
    /** @this {BuildSheet} */
    async function level(event, target) {
      await presses.level(this, target, event);
    },
  ),
});

/** The Build tab's part of the sheet. */
export const BUILD_PANE = {
  template: `modules/${MODULE_ID}/templates/magic/tab-build.hbs`,
  // no-scroll: a part's classes, not a window's; the pane scrolls at its own root.
  classes: ["tab"],
  scrollable: [""],
};

/** @typedef {foundry.applications.api.ApplicationV2.RenderContext & {tabs?: Record<string, unknown>}} TabContext */

/**
 * The sheet with its Build tab, which draws as an outline until its charts are in hand.
 * @template {import("../lib/picks.mjs").HandlebarsBase} TBase
 * @param {TBase} Base the system's spell sheet class
 */
export function BuildTabMixin(Base) {
  return class BuildTab extends RulesMixin(Base) {
    /**
     * @override
     * @param {string} partId
     * @param {TabContext} context
     * @returns {Promise<TabContext>}
     */
    _prepareRulesPart(partId, context) {
      if (partId !== "build") return Promise.resolve(context);
      return Promise.resolve({ ...context, tab: context.tabs?.[partId], ...buildView(/** @type {BuildSheet} */ (/** @type {unknown} */ (this))) });
    }

    /**
     * The outline that stands in for the pane is a tab pane too, so a tab press shows and hides either.
     * @override
     * @param {string} partId
     * @param {HTMLElement} element
     * @param {import("../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
     */
    _attachPartListeners(partId, element, options) {
      super._attachPartListeners(partId, element, options);
      if (partId !== "build") return;
      bindBuild(/** @type {BuildSheet} */ (/** @type {unknown} */ (this)), element);
      element.dataset["group"] = "primary";
      element.dataset["tab"] = "build";
      element.classList.toggle("active", this.tabGroups["primary"] === "build");
    }
  };
}
