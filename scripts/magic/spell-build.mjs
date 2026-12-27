// @ts-check
/* global foundry, fromUuid, game, ChatMessage, Item */
/**
 * The spell sheet's Build tab: the library's pieces a custom spell is built from
 * (JJ pp. 339-363, `piece-library.mjs`) in the sockets of its parts, and the press
 * that sets the level they come to and posts the sum on a card. What a spell
 * holds is a copy of a piece, so its words, figure and choices are the spell's
 * own to edit. A second press writes what the rows do at the cast
 * (`spell-pieces.mjs`) as the spell's own effect rows and shape, each still
 * edited where it always was.
 */
import { MODULE_ID, FLAG_SPELL, LANG_PREFIX, SPELL_PIECE_TYPE } from "./constants.mjs";
import { magicSets, refuseUnloaded } from "./rules.mjs";
import { countedRows, idleRows, levelOfPoints, priceBuild } from "./spell-cost.mjs";
import { PIECES, WRITTEN, applyBuild, composeSpell, dealsDamage, ownRows, settles } from "./spell-pieces.mjs";
import { limitsPage, offLimits } from "./spell-limits.mjs";
import { HELD, PARTS, PART_MARKS, SPELL_CHARTS, behaviorView, chart, heldBy, isSpellPiece, leftOpen, pieceRows, piecesFor, rowWords } from "./piece-library.mjs";
import { rowsOver } from "./printed-rows.mjs";
import SpellExtras from "./spell-extras.mjs";
import { effectRowView } from "./describe.mjs";
import { coreFieldsFrom, splitList } from "./spell-logic.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { automationOn } from "../lib/automations.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { sourceOf, spellMark } from "../lib/magic-sources.mjs";
import { BUILD_ORIGIN, PRINTED_ORIGIN, REGISTER_ORIGIN, vocabChoices } from "../lib/magic-vocab.mjs";
import { byCookbookIdAsync, cookbookId } from "../lib/library.mjs";
import { bindSockets, socketListView, socketView } from "../lib/document-socket.mjs";

const BUILD_PREFIX = `${LANG_PREFIX}.build`;
const loc = /** @type {(key: string, data?: Record<string, unknown>) => string} */ (makeLoc(BUILD_PREFIX));
const BUILD_PATH = `flags.${MODULE_ID}.${FLAG_SPELL}.build`;
const ROW_BOARD = `modules/${MODULE_ID}/templates/magic/build-row.hbs`;

/** @typedef {import("./spell-cost.mjs").BuildPart} BuildPart */
/** @typedef {import("./spell-cost.mjs").BuildRow} BuildRow */
/** @typedef {import("./spell-cost.mjs").SpellBuild} SpellBuild */
/** @typedef {import("./piece-library.mjs").PieceItem} PieceItem */
/** @typedef {{lists?: {level?: number | null}[], build: SpellBuild}} SpellData */
/** @typedef {import("./spell-pieces.mjs").SpellFlag & {build: SpellBuild}} BuiltSpell */
/** @typedef {{update: (change: Record<string, unknown>) => Promise<unknown>}} Writable */
/** @typedef {{item: Item.Stored, isEditable: boolean, submit: () => Promise<unknown>, render: () => Promise<unknown>}} BuildSheet the sheet a press comes from */

/** Which column of the tab each part stands in. */
const COLUMNS = Object.freeze([["effect", "source"], ["target", "range", "duration", "save"]]);

/**
 * The points one level spans.
 * @returns {number | null}
 */
function pointsPerLevel() {
  const read = /** @type {{level?: {points?: number}} | null} */ (optTable(SPELL_CHARTS, "spellLevel"));
  return read?.level?.points ?? null;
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

/** The id an import stamped on a document, "" for one made by hand. */
const importedId = (/** @type {unknown} */ doc) => (doc ? cookbookId(/** @type {never} */ (doc)) : "");
/** The document behind a uuid, in full. */
const whole = (/** @type {string} */ uuid) => /** @type {Promise<PieceItem | null>} */ (/** @type {unknown} */ (fromUuid(/** @type {`Item.${string}`} */ (uuid))));

/** The library's piece a row was taken from, or null where it is gone or the row was typed. */
async function sourcePiece(/** @type {BuildRow} */ { from = "" }) {
  if (!from) return null;
  const doc = /** @type {unknown} */ (from.startsWith("spellPiece.") ? await byCookbookIdAsync("Item", from) : await whole(from));
  return /** @type {PieceItem | null} */ (doc);
}

/** What a row keeps of a piece. */
const copyOf = (/** @type {PieceItem} */ { name, system }) => {
  const { figure, times, piece, numbers, kind, effects } = /** @type {{toObject?: () => import("./piece-library.mjs").PieceSystem}} */ (system).toObject?.() ?? system;
  return { label: name, figure, times, piece, numbers, kind, effects };
};

/** A row priced by the level of the spell it names (JJ p. 356), once that is known. */
const pricedBy = (/** @type {BuildRow} */ { piece, numbers, figure }, /** @type {unknown} */ doc) => {
  const level = numOrNull(/** @type {{system?: {lvl?: number}}} */ (doc)?.system?.lvl);
  const each = numOrNull(splitList(numbers)[0]);
  return PIECES[piece]?.kind === "spell" && level !== null && each !== null ? level * each : figure;
};

/**
 * The effects a row may work on, by key, and whether there is one to pick: of several, or in place of one that is gone.
 * @param {BuildRow[]} rows
 * @param {BuildRow} row
 */
function reachOf(rows, { part, times, to }) {
  const effects = rows.filter((one) => one.part === "effect" && !one.times);
  return { modifies: (effects.length > 1 || Boolean(to && effects.every(({ key }) => key !== to))) && (part !== "effect" || times), targets: Object.fromEntries(effects.map(({ key, label }) => [key, label])) };
}

/** The glyph of a piece with no picture of its own: its type of spell for an effect, its part for any other. */
const markOf = (/** @type {BuildPart} */ part, /** @type {string} */ school) => (part === "effect" && school ? spellMark({ type: school }, sourceOf(null)).icon : PART_MARKS[part].icon);

/**
 * One row as its socket draws it: what it does in words, the effect it works on, and its figure, gold where the spell's own differs from the library's.
 * @param {SpellBuild} build
 * @param {BuildRow} row
 * @param {PieceItem | null} piece
 * @param {{text: string} | undefined} warning what is out of place about it
 */
function rowView({ school, rows }, row, piece, warning) {
  const { modifies, targets } = reachOf(rows, row);
  const words = rowWords(row, school);
  const on = modifies ? targets[row.to] : "";
  // Every other part works on them all as a matter of course; an effect's modifier says so.
  const everywhere = modifies && row.part === "effect" ? loc("onAll", { words }) : words;
  const reach = on ? loc("onEffect", { words, effect: on }) : everywhere;
  const caption = idleRows(rows).includes(row) ? loc("onNothing", { words }) : reach;
  const changed = piece !== null && piece.system.figure !== row.figure;
  const mark = PART_MARKS[/** @type {BuildPart} */ (row.part)];
  return {
    uuid: piece?.uuid ?? "", name: row.label, nameTip: row.label, caption, captionTip: caption, glyph: markOf(/** @type {BuildPart} */ (row.part), school), img: piece && piece.img !== mark.img ? piece.img : "",
    chips: [{ text: shown(row.figure, row.times), ...(changed ? { tone: "gold", tip: loc("changed", { figure: shown(piece.system.figure, row.times) }) } : {}) }],
    ...(warning ? { chips: [{ text: shown(row.figure, row.times), tone: "warn", tip: warning.text }] } : {}),
    editAction: "buildEdit", editKey: row.key, editLabel: loc("editRow", { name: row.label }),
  };
}

/** The names of the rows whose piece the library lists under other types of spell. */
const offType = (/** @type {SpellBuild} */ { school, rows }, /** @type {(PieceItem | null)[]} */ pieces) => rows.filter((_row, i) => {
  const types = pieces[i]?.system.types ?? [];
  return school && types.length > 0 && !types.includes(school);
}).map(({ label }) => label);

const changesDamage = (/** @type {BuildRow} */ row) => Boolean(PIECES[row.piece]?.change);

/** The effects a row works on. */
const worked = (/** @type {BuildRow[]} */ rows, /** @type {BuildRow} */ { to }) => {
  const effects = rows.filter((one) => one.part === "effect" && !one.times);
  const own = effects.filter(({ key }) => key === to);
  return own.length > 0 ? own : effects;
};

/** The names of the rows that settle one thing twice for an effect, as two ranges do. */
const twiceSettled = (/** @type {BuildRow[]} */ rows) => rows.filter((row) => settles(row) && rows.some((other) => other !== row && settles(other) === settles(row) && worked(rows, other).some((effect) => worked(rows, row).includes(effect)))).map(({ label }) => label);

/** The names of the rows that change damage on an effect that deals none. */
const changeNothing = (/** @type {BuildRow[]} */ rows) => rows.filter((row) => changesDamage(row) && worked(rows, row).some((one) => !dealsDamage(one))).map(({ label }) => label);

/** What is out of place in a build: a tag for each, and the rows it speaks of. */
const warningsOf = (/** @type {SpellBuild} */ build) => {
  const rows = countedRows(build.rows);
  return Object.entries({ idle: idleRows(build.rows).map(({ label }) => label), twice: twiceSettled(rows), noDamage: changeNothing(rows), offLimits: offLimits({ ...build, rows }) })
    .filter(([, named]) => named.length > 0)
    .map(([key, named]) => ({ rows: named, text: loc(key), tip: loc(`${key}Tip`, { rows: named.join(", "), page: limitsPage(build.school) }) }));
};

/** What stands in the way of a level, or beside it, in lines. */
function notesOf(/** @type {SpellBuild} */ build, /** @type {(PieceItem | null)[]} */ pieces, /** @type {import("./spell-cost.mjs").SpellPrice} */ price) {
  if (build.rows.length === 0) return [];
  const line = (/** @type {string} */ key, /** @type {string[]} */ rows, more = {}) => (rows.length > 0 ? [loc(key, { rows: rows.join(", "), ...more })] : []);
  const missing = price.missing.map((part) => loc(`part.${part}`)).join(", ");
  return [
    ...(missing ? [loc("missing", { parts: missing })] : []),
    ...line("blank", price.blank),
    ...line("offType", offType(build, pieces)),
  ];
}

/** What a build writes on its spell now, the book's own rows beside it where a printed build stood. */
function composedOver(/** @type {BuiltSpell} */ spell) {
  const composed = composeSpell(spell.build);
  // The book's own build says less of some effects than their page did.
  if (spell.effects?.some((row) => row["origin"] === PRINTED_ORIGIN)) composed.effects = [...rowsOver(composed.effects, spell.effects), ...composed.effects.filter(({ type }) => type === "limitation")];
  return composed;
}

/** What the spell still has from before its build was changed, in lines: another level, and effects a press has yet to write. The order a form or the build wrote an object's fields in is no difference. */
export function behindOf(/** @type {Item.Stored} */ item, /** @type {BuiltSpell} */ spell, /** @type {import("./spell-cost.mjs").SpellPrice} */ price) {
  const level = numOrNull(/** @type {{lvl?: number}} */ (/** @type {unknown} */ (item.system)).lvl);
  const other = price.level !== null && level !== null && level !== price.level ? [loc("otherLevel", { level })] : [];
  if (!automationOn("automateSpellBuild") || !spell.effects?.some((row) => row["origin"] === BUILD_ORIGIN)) return other;
  const { change } = applyBuild(spell, composedOver(spell), { parts: WRITTEN, school: spell.build.school, ownSave: !importedId(item) });
  const clean = /** @type {Record<string, unknown>} */ (SpellExtras.normalize({ ...spell, ...change }));
  const now = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (spell));
  return Object.keys(change).every((path) => foundry.utils.equals(clean[path], now[path])) ? other : [...other, loc("notWritten")];
}

/**
 * What the Build tab draws. It reads the charts and the library, so the sheet asks for it once they are in hand.
 * @param {BuildSheet} sheet
 * @returns {Promise<Record<string, unknown>>}
 */
async function buildView({ item, isEditable: editable }) {
  const spell = /** @type {BuiltSpell} */ (/** @type {unknown} */ (dataOf(item)));
  const { build } = spell;
  const { school, rows, bonus } = build;
  const pieces = await Promise.all(rows.map(sourcePiece));
  const warnings = build.rows.length > 0 ? warningsOf(build) : [];
  const price = priceBuild(build, pointsPerLevel());
  const choices = vocabChoices("spellType");
  const part = (/** @type {string} */ key) => {
    const held = rows.flatMap((row, i) => (row.part === key ? [rowView(build, row, pieces[i] ?? null, warnings.find((one) => one.rows.includes(row.label)))] : []));
    const view = socketListView({ key, legend: loc(`part.${key}`), icon: PART_MARKS[/** @type {BuildPart} */ (key)].icon, hint: loc("drop"), editable, listed: true, makeLabel: loc("make", { part: loc(`part.${key}`) }), rows: held });
    // A part that is mostly one piece keeps its room for the rows once it holds one; a drop still lands on it.
    // The part's own mark stands for a piece whose picture nobody chose.
    return { ...view, rows: view.rows.map((row, i) => (held[i]?.img ? row : { ...row, img: "", glyph: held[i]?.glyph ?? "" })), canDrop: view.canDrop && (held.length === 0 || key === "effect") };
  };
  const sum = [loc("sum", { cost: shown(price.effectCost) }), ...price.factors.map(({ part: name, factor }) => `${loc(`part.${name}`)} ${shown(factor, true)}`), ...(bonus ? [loc("lessBonus", { bonus })] : []), loc("pointsTotal", { points: shown(price.points) })].join(" · ");
  return {
    buildPath: BUILD_PATH,
    build,
    cite: loc("cite"),
    editable,
    noLibrary: editable && !pieceRows().length,
    types: { label: loc("type"), action: "buildType", editable, words: choices[school] ?? loc("noType"), options: Object.entries(choices).map(([key, label]) => ({ key, label, icon: spellMark({ type: key }, sourceOf(null)).icon, on: String(key === school) })) },
    columns: COLUMNS.map((column) => column.map(part)),
    warnings,
    notes: [...notesOf(build, pieces, price), ...behindOf(item, spell, price)],
    price: { level: price.level === null ? loc("levelUnknown") : loc("levelIs", { level: price.level }), sum: price.effectCost === null ? "" : sum },
    pressable: rows.length > 0,
    writes: automationOn("automateSpellBuild"),
    breakthroughs: Object.values(chart("breakthroughPoints")).flatMap(({ label, spellBuildPoints }) => (label && spellBuildPoints ? [{ label: loc("breakthrough", { label, points: spellBuildPoints }), points: spellBuildPoints, on: String(bonus === spellBuildPoints) }] : [])),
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

/** The row of a part at a place of its own list. */
const rowAt = (/** @type {BuildRow[]} */ rows, /** @type {string} */ part, /** @type {number} */ at) => rows.filter((row) => row.part === part)[at];

/**
 * Put a copy of a piece in the spell, in the part the piece is of, and ask for what the piece leaves open. One dropped on a row that settles the same thing takes its place.
 * @param {BuildSheet} sheet
 * @param {PieceItem} piece
 * @param {BuildRow | undefined} over the row it was dropped on
 */
async function addPiece(sheet, piece, over) {
  const { part } = piece.system;
  const { rows } = dataOf(sheet.item).build;
  const copy = copyOf(piece);
  const added = /** @type {BuildRow} */ ({ ...copy, key: foundry.utils.randomID(), part, to: "", from: importedId(piece) || piece.uuid });
  // A modifier works on the effect it is dropped on, else on all of them (JJ p. 341); one of damage goes to the last effect that deals any.
  const effects = rows.filter((one) => one.part === "effect" && !one.times);
  if (part === "effect" && copy.times) added.to = (effects.find((one) => one === over) ?? (changesDamage(added) ? effects.findLast(dealsDamage) : null))?.key ?? "";
  const swaps = over !== undefined && settles(added) !== "" && settles(added) === settles(over);
  const row = swaps ? { ...added, key: over.key, to: over.to } : added;
  // The first effect of a build takes up what the last one left behind.
  const heir = effects.length === 0 && part === "effect" && !copy.times;
  await writeRows(sheet.item, (now) => (swaps ? now.map((one) => (one.key === row.key ? row : one)) : [...(heir ? now.map((one) => ({ ...one, to: "" })) : now), row]));
  const apart = effects.length > 1 && twiceSettled([...rows.filter(({ key }) => key !== row.key), row]).includes(row.label);
  if (leftOpen(row) || apart) await editRow(sheet, row.key);
}

/**
 * Name the document a row works with, where its piece names one of that kind.
 * @param {BuildSheet} sheet
 * @param {BuildRow | undefined} over
 * @param {{uuid: string}} doc
 */
async function nameOn(sheet, over, doc) {
  const wants = HELD[PIECES[over?.piece ?? ""]?.kind ?? ""];
  if (!over || !wants?.takes(/** @type {never} */ (doc))) {
    notifyGuidance("warn", loc(wants?.refusal ?? "pieceRefused"));
    return;
  }
  await writeRows(sheet.item, (rows) => rows.map((row) => (row.key === over.key ? { ...row, kind: importedId(doc) || doc.uuid, figure: pricedBy(row, doc) } : row)));
}

/**
 * Take a row off; what worked on it alone stays, marked, until another effect is picked for it.
 * @param {BuildSheet} sheet
 * @param {string} part
 * @param {number} at
 */
async function removeRow(sheet, part, at) {
  await sheet.submit();
  await writeRows(sheet.item, (rows) => {
    const gone = rowAt(rows, part, at)?.key;
    return rows.filter(({ key }) => key !== gone);
  });
}

/** Whether a document may stand in a build: a piece, or what one of them names. */
const fitsBuild = (/** @type {{documentName: string, type?: string}} */ doc) => isSpellPiece(doc) || Object.values(HELD).some(({ takes }) => takes(doc));

/**
 * Wire the sockets of the tab's parts.
 * @param {BuildSheet} sheet
 * @param {HTMLElement} element
 */
function bindBuild(sheet, element) {
  const socket = (/** @type {BuildPart} */ part) => ({
    takes: fitsBuild,
    refusal: loc("pieceRefused"),
    write: async (/** @type {string} */ uuid, /** @type {unknown} */ _doc, /** @type {number} */ at) => {
      await sheet.submit();
      const over = rowAt(dataOf(sheet.item).build.rows, part, at);
      const doc = await whole(uuid);
      if (doc) await (isSpellPiece(doc) ? addPiece(sheet, doc, over) : nameOn(sheet, over, doc));
    },
    choices: async () => {
      const { school } = dataOf(sheet.item).build;
      const pieces = await piecesFor(part, school);
      return pieces.map(({ uuid, name, img, system }) => ({ uuid, name, caption: loc("costs", { words: rowWords(system, school), figure: shown(system.figure, system.times) }), ...(img === PART_MARKS[part].img ? { glyph: markOf(part, school) } : { img }) }));
    },
    make: () => makePiece(sheet, part),
    remove: (/** @type {number} */ at) => removeRow(sheet, part, at),
  });
  bindSockets(element, /** @type {never} */ (Object.fromEntries(PARTS.map((part) => [part, socket(part)]))), { editable: sheet.isEditable });
}

/** A piece typed whole: made in the library for a seat that may make items, and for this spell alone for any other. */
async function makePiece(/** @type {BuildSheet} */ sheet, /** @type {BuildPart} */ part) {
  const { school, rows } = dataOf(sheet.item).build;
  const blank = /** @type {BuildRow} */ ({ key: "", part, label: "", figure: null, times: part !== "effect", to: "", piece: "", numbers: "", kind: "" });
  const shared = game.user.can("ITEM_CREATE");
  const said = await askRow({ title: loc("make", { part: loc(`part.${part}`) }), hint: loc(shared ? "makeHint" : "rowHint"), row: blank, rows: shared ? [] : rows, library: null, once: loc("makeIt") });
  if (!said) return null;
  if (!shared) {
    await writeRows(sheet.item, (now) => [...now, { ...said, key: foundry.utils.randomID() }]);
    return null;
  }
  const { label, key: _key, to: _to, ...system } = said;
  return /** @type {never} */ (await Item.create(/** @type {never} */ ({ name: label || loc(`part.${part}`), type: SPELL_PIECE_TYPE, img: PART_MARKS[part].img, system: { ...system, types: school ? [school] : [] } })));
}

/**
 * What a board's fields say of a row. A field the board does not draw leaves the row's own.
 * @param {BuildRow} row
 * @param {(name: string) => string | null} valueOf
 * @returns {BuildRow}
 */
function readRow(row, valueOf) {
  const said = (/** @type {string} */ name, /** @type {string} */ now) => valueOf(name) ?? now;
  const figure = numOrNull(said("figure", String(row.figure ?? "")));
  const numbers = behaviorView(row).numbers.map(({ value }, i) => said(`numbers.${i}`, value).replaceAll(",", " ").trim());
  return {
    ...row,
    label: said("label", row.label).trim(),
    figure: figure === null ? null : Math.max(0, figure),
    times: valueOf("times") === null ? row.times : Boolean(valueOf("times")),
    to: said("to", row.to),
    piece: said("system.piece", row.piece),
    numbers: numbers.some(Boolean) ? numbers.join(", ") : "",
    kind: said("system.kind", row.kind),
  };
}

/**
 * The board of one row: its words, figure, what it does and what that names. Another piece asks its own numbers, so the fields are drawn again.
 * @param {{title: string, hint: string, row: BuildRow, rows: BuildRow[], library: PieceItem | null, once: string}} asked
 * @returns {Promise<BuildRow | null>}
 */
async function askRow({ title, hint, row, rows, library, once }) {
  let now = row;
  const draw = () => {
    const { held, ...does } = behaviorView(now);
    const effect = now.part === "effect";
    return foundry.applications.handlebars.renderTemplate(ROW_BOARD, {
      hint, row: now, effect, editable: true, partId: `row-${row.key}`, ...does, ...reachOf(rows, now), system: now, reset: library !== null,
      figureLabel: game.i18n.localize(`${LANG_PREFIX}.piece.${effect && !now.times ? "cost" : "factor"}`),
      blankPiece: `${LANG_PREFIX}.build.noPiece`, writes: rowWords(now, ""),
      held: held ? socketView({ key: "kind", legend: loc(held.legend), uuid: now.kind && (heldBy(now.kind, held.type)?.uuid ?? now.kind) }) : null,
    });
  };
  const valueIn = (/** @type {HTMLFormElement | null} */ form) => (/** @type {string} */ name) => {
    const field = form?.elements.namedItem(name);
    if (!field) return null;
    if (Reflect.get(field, "type") === "checkbox") return Reflect.get(field, "checked") === true ? "1" : "";
    return String(Reflect.get(field, "value"));
  };
  const wire = (/** @type {HTMLElement} */ place) => {
    const form = place.closest("form");
    const redraw = async (/** @type {BuildRow} */ next) => {
      now = next;
      place.replaceChildren(/** @type {HTMLElement} */ (foundry.utils.parseHTML(await draw())));
      wire(place);
    };
    const { held } = behaviorView(now);
    const say = () => {
      const said = place.querySelector("[data-piece-writes]");
      if (said) said.textContent = game.i18n.format(`${LANG_PREFIX}.piece.writes`, { what: rowWords(readRow(now, valueIn(form)), "") });
    };
    for (const field of place.querySelectorAll("input, select")) field.addEventListener("change", say);
    place.querySelector('[name="system.piece"]')?.addEventListener("change", () => {
      redraw({ ...readRow(now, valueIn(form)), numbers: "", kind: "" }).catch(console.error);
    });
    place.querySelector("[data-build-reset]")?.addEventListener("click", () => {
      if (library) redraw({ ...now, ...copyOf(library) }).catch(console.error);
    });
    if (!held) return;
    const write = (/** @type {string} */ uuid, /** @type {unknown} */ doc) => redraw({ ...pricedRow(readRow(now, valueIn(form)), doc), kind: importedId(doc) || uuid });
    bindSockets(place, { kind: { takes: /** @type {never} */ (held.takes), refusal: loc(held.refusal), write } });
  };
  return askBoard({
    title,
    content: `<div data-build-row>${await draw()}</div>`,
    read: (valueOf) => readRow(now, valueOf),
    render: (_event, dialog) => {
      const place = /** @type {HTMLElement | null} */ (dialog.element.querySelector("[data-build-row]"));
      if (place) wire(place);
    },
    once: { icon: "fa-solid fa-check", label: once },
  });
}
const pricedRow = (/** @type {BuildRow} */ row, /** @type {unknown} */ doc) => ({ ...row, figure: pricedBy(row, doc) });

/**
 * Change what this spell uses of a piece; the library's stays as it is.
 * @param {BuildSheet} sheet
 * @param {string} key
 */
async function editRow(sheet, key) {
  const { rows } = dataOf(sheet.item).build;
  const row = rows.find((one) => one.key === key);
  if (!row) return;
  const said = await askRow({ title: row.label || loc(`part.${row.part}`), hint: loc("rowHint"), row, rows, library: await sourcePiece(row), once: loc("saveRow") });
  if (said) await writeRows(sheet.item, (now) => now.map((one) => (one.key === key ? said : one)));
}

/** Say which type of spell it is, which names the pieces its lists offer; a second press on it takes that back. */
async function setType(/** @type {BuildSheet} */ sheet, /** @type {string} */ type) {
  await sheet.submit();
  const { school } = dataOf(sheet.item).build;
  await /** @type {Writable} */ (/** @type {unknown} */ (sheet.item)).update({ [`${BUILD_PATH}.school`]: type === school ? "" : type });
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
  const field = (name, value) => `<div class="form-group"><label>${esc(loc(name))}</label><input type="number" step="1" name="${name}" min="${name === "level" ? 1 : 0}" value="${value ?? ""}" /></div>`;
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
    rows: countedRows(build.rows).filter((row) => row.part === part).map((row) => ({ name: row.label, total: shown(row.figure, row.times), detail: build.rows.find(({ key }) => key === row.to)?.label ?? "" })),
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
  const level = said.level === null ? levelOfPoints(said.points, said.bonus, perLevel) : Math.max(1, said.level);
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
    const from = build.rows.find(({ key }) => [key, `_${key}`].includes(String(effect["key"])));
    return { name: read.kind, detail: read.text, total: from ? shown(from.figure, from.times) : "" };
  };
  const line = (/** @type {string} */ key, /** @type {string[]} */ rows) => (rows.length > 0 ? [loc(key, { rows: rows.join("; ") })] : []);
  const rest = shape.map((part) => ({ name: loc(`part.${part}`), detail: countedRows(build.rows).filter((row) => row.part === part).map(({ label }) => label).join("; "), total: shown(factors.find((one) => one.part === part)?.factor ?? null, true) }));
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
  const spell = /** @type {BuiltSpell} */ (/** @type {unknown} */ (dataOf(item)));
  const { build } = spell;
  if (build.rows.length === 0) {
    notifyGuidance("warn", loc("nothingToWrite"));
    return;
  }
  // The page's own rows beside the book's build stand with it, so they are no reason to ask.
  const given = spell.effects?.some((row) => row["origin"] === PRINTED_ORIGIN) === true;
  const made = new Set(build.rows.map(({ key }) => `_${key}`));
  const others = ownRows(spell).filter((row) => !made.has(String(row["key"])) && !(given && row["origin"] === REGISTER_ORIGIN)).length;
  const said = asksBoard(event) || others > 0 ? await askWrite(item.name, others) : { parts: WRITTEN, clear: false };
  if (!said) return;
  const composed = composedOver(spell);
  const { change, wrote, kept } = applyBuild(spell, composed, { ...said, school: build.school, ownSave: !importedId(item) });
  const clean = /** @type {Record<string, unknown>} */ (SpellExtras.normalize({ ...spell, ...change }));
  const core = /** @type {Record<string, string>} */ (coreFieldsFrom(clean));
  const flag = Object.fromEntries(Object.keys(change).map((path) => [`flags.${MODULE_ID}.${FLAG_SPELL}.${path}`, clean[path]]));
  await /** @type {Writable} */ (/** @type {unknown} */ (item)).update({ ...flag, ...Object.fromEntries(Object.entries(core).map(([key, value]) => [`system.${key}`, value])) });
  const shape = PARTS.filter((part) => part !== "effect" && part in change);
  await postInChatMode({ speaker: ChatMessage.getSpeaker(), content: writtenCard(item.name, { build, wrote, kept, shape, timed: "castingTime" in change, composed }) });
}

/** Give the spell the extra points a breakthrough earned, or take them back. */
const setBonus = async (/** @type {BuildSheet} */ sheet, /** @type {HTMLElement} */ target) => {
  await sheet.submit();
  const points = numOrNull(target.dataset["points"]);
  await /** @type {Writable} */ (/** @type {unknown} */ (sheet.item)).update({ [`${BUILD_PATH}.bonus`]: dataOf(sheet.item).build.bonus === points ? null : points });
};

const command = (/** @type {(sheet: BuildSheet, target: HTMLElement, event: Event) => Promise<void>} */ press) =>
  /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (magicSets["spellBuild"]).command(press, { refuse: refuseUnloaded(null) });
const setLevelPress = command((sheet, _target, event) => setLevelNow(sheet, event));

/** The Build tab's presses, for the sheet's own `actions`; a right click on the level reaches it too. */
export const BUILD_ACTIONS = Object.freeze({
  /** @this {BuildSheet} */
  async buildType(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await setType(this, target.dataset["key"] ?? "");
  },
  /** @this {BuildSheet} */
  async buildEdit(/** @type {Event} */ _event, /** @type {HTMLElement} */ target) {
    await this.submit();
    await editRow(this, target.dataset["key"] ?? "");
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
      await setLevelPress(this, target, event);
    },
  ),
});

/** The Build tab's part of the sheet. */
export const BUILD_PANE = {
  template: `modules/${MODULE_ID}/templates/magic/tab-build.hbs`,
  templates: ["templates/lib/bucket.hbs", "templates/lib/bucket-row.hbs", "templates/magic/icon-choice.hbs"].map((path) => `modules/${MODULE_ID}/${path}`),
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
    async _prepareRulesPart(partId, context) {
      if (partId !== "build") return context;
      return { ...context, ...await buildView(/** @type {BuildSheet} */ (/** @type {unknown} */ (this))) };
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
