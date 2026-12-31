// @ts-check
/* global Actor, CONST, Roll, game */
/**
 * A party of NPC adventurers met by the party (JJ 259-260): how many, their
 * classes, alignments and levels, what each carries, and who serves whom.
 *
 * A click makes them on the book's figures; a right click opens the board first,
 * where every figure can be set. Each is a character of the Judge's, filed in
 * one folder and gathered in a party of their own, so all of it can be changed
 * on their sheets after.
 */
import { BUSY_LONG_MS, beginBusy, endBusy } from "../lib/busy-mark.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import * as services from "../lib/services.mjs";
import { bracketRow, optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { actorFolder, docOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { FLAG_FORMATION_ID } from "./constants.mjs";
import { delveZones } from "./encounter-zone.mjs";
import { createFormation, updateFormation } from "./formation-model.mjs";
import { addMember } from "./party-changes.mjs";
import { placesUnderParty } from "./hazard-entry.mjs";
import { RARITIES, alignmentsNear, carriedOf, carriedRow, dieOf, itemsIn, levelAt, withHenchmen } from "./npc-party-logic.mjs";
import { isParty } from "./party-record.mjs";
import { formationSets, sayUnloaded } from "./rules.mjs";

/** @typedef {import("./npc-party-logic.mjs").Npc} Npc */
/** @typedef {import("./npc-party-logic.mjs").Tables} Tables */
/** @typedef {import("./npc-party-logic.mjs").Rarity} Rarity */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{count: number | null, base: number | null, alignment: string, swaps: number, wild: boolean, treasure: boolean, magicBy: number | null}} Asked What the board holds; a blank count or alignment is rolled. */
/** @typedef {{rollClass: () => Promise<string | null>, make: (ask: {level: number, classKey: string, alignment: string, folder: string | null}) => Promise<{actor: Actor.Stored, className: string} | null>, serve: (master: Actor.Stored, actor: Actor.Stored) => Promise<unknown>}} Maker */
/** @typedef {{carry: (load: {actorUuid: string, letter: string, times: number, magic: Record<string, number>}) => Promise<{ok: boolean, goods: string[], magic: string[], unrolled: number}>}} Hoards */

const NPCS_PREFIX = "ACKS-FORMATION.npcs";
const loc = makeLoc(NPCS_PREFIX);

const DOC = "npcs";
const PERCENT = "1d100";

/** The most a hand may ask for in one press. */
const MOST = 30;

/** @type {(id: string) => never[]} */
const rowsOf = (id) => /** @type {{rows?: never[]} | null} */ (optTable(DOC, id))?.rows ?? [];

/**
 * The imported tables, empty where none are read.
 * @returns {Tables}
 */
const tablesNow = () => ({ alignments: rowsOf("alignments"), levels: rowsOf("levels"), carried: rowsOf("carried"), figures: optTable(DOC, "figures") ?? {} });

/**
 * One throw's total, never below none.
 * @param {string} formula
 * @returns {Promise<number>}
 */
async function thrown(formula) {
  const roll = await new Roll(formula).evaluate();
  return Math.max(0, roll.total);
}

/**
 * The base level the party's surroundings give: the level of the dungeon it is
 * in, else the figure for a settlement less its market class. Null in the wild.
 * @param {object} formation
 * @param {Tables} tables
 * @returns {number | null}
 */
function baseHere(formation, { figures }) {
  const dungeon = Number(/** @type {{dungeonLevel?: unknown}} */ (delveZones(formation).fields).dungeonLevel);
  if (dungeon > 0) return dungeon;
  const places = /** @type {{uuid: string}[]} */ (placesUnderParty(formation));
  const market = places.map(({ uuid }) => Number(/** @type {{system?: {marketClass?: unknown}} | null} */ (docOf(uuid))?.system?.marketClass)).find((n) => n > 0);
  return market && figures.settlementFrom ? Math.max(1, figures.settlementFrom - market) : null;
}

/**
 * The board of what is asked for.
 * @param {Tables} tables
 * @param {Asked} opened
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Asked | null>}
 */
function askParty({ figures }, opened, swap) {
  const group = (/** @type {string} */ id, /** @type {string} */ field) => `<div class="form-group"><label for="npcs-${id}">${esc(loc(`board.${id}`))}</label>${field}</div>`;
  const number = (/** @type {string} */ id, /** @type {number | null} */ value, /** @type {number} */ min) => group(id, `<input type="number" id="npcs-${id}" name="${id}" min="${min}" step="1" value="${value ?? ""}">`);
  const tick = (/** @type {string} */ id, /** @type {boolean} */ on) => group(id, `<input type="checkbox" id="npcs-${id}" name="${id}"${on ? " checked" : ""}>`);
  const options = () => ["", ...tablesNow().alignments.map(({ name }) => name)].map((name) => `<option value="${esc(name)}">${esc(name || loc("board.rollIt"))}</option>`).join("");
  return askBoard({
    title: loc("title"),
    tables: { keys: ["npcs.alignments", "npcs.levels"], swap },
    content: () => [
      `<p class="hint">${esc(loc("board.hint", { dice: [figures.countDice, loc("board.noDice")].find(Boolean) }))}</p>`,
      number("count", opened.count, 1),
      number("base", opened.base, 1),
      group("alignment", `<select id="npcs-alignment" name="alignment">${options()}</select>`),
      number("swaps", opened.swaps, 0),
      tick("wild", opened.wild),
      tick("treasure", opened.treasure),
      number("magicBy", opened.magicBy, 1),
    ].join(""),
    read: (valueOf) => {
      const whole = (/** @type {string} */ id) => {
        const said = numOrNull(valueOf(id));
        return said === null ? null : Math.trunc(said);
      };
      const alignment = valueOf("alignment");
      return { count: whole("count"), base: whole("base"), alignment: typeof alignment === "string" ? alignment : "", swaps: Math.max(0, whole("swaps") ?? 0), wild: valueOf("wild") === "1", treasure: valueOf("treasure") === "1", magicBy: whole("magicBy") };
    },
    once: { icon: "fa-solid fa-dice", label: loc("board.do"), class: "acks-btn--roll" },
  });
}

/**
 * Who the party is, before anyone is made.
 * @param {Asked} asked
 * @param {Tables} tables
 * @param {Maker} maker
 * @returns {Promise<{party: Npc[], alignment: string} | null>} null where a figure is neither imported nor typed
 */
async function draw({ count, base, alignment, swaps }, { alignments, levels, figures }, maker) {
  const many = count ?? (figures.countDice ? await thrown(figures.countDice) : null);
  const levelDie = dieOf(levels);
  if (!many || !base) return null;
  const alignDie = dieOf(alignments);
  const leaning = alignment || (alignDie ? /** @type {{name: string} | null | undefined} */ (bracketRow(alignments, await thrown(`1d${alignDie}`)))?.name ?? "" : "");
  const near = alignmentsNear(alignments, leaning);
  /** @type {Npc[]} */
  const party = [];
  for (let left = Math.min(many, MOST); left > 0; left -= 1) {
    const classKey = await maker.rollClass();
    if (classKey === null) return null;
    const own = near.length > 1 ? near[await thrown(`1d${near.length}`) - 1] : near[0];
    party.push({ classKey, level: levelDie ? levelAt(levels, base, await thrown(`1d${levelDie}`)) : base, alignment: own ?? "", master: null });
  }
  return { party: withHenchmen(party, swaps, figures), alignment: leaning };
}

/**
 * What one of them has with it, thrown and put on its sheet, as the card says it.
 * @param {Actor.Stored} actor
 * @param {number} level
 * @param {Asked} asked
 * @param {Tables} tables
 * @returns {Promise<string[]>}
 */
async function burden(actor, level, { treasure, magicBy }, { carried }) {
  const hoards = /** @type {Hoards | null} */ (services.get("treasure-finds"));
  const row = carriedRow(carried, level);
  if (!treasure || !hoards || !row) return [];
  /** @type {Record<string, number>} */
  const magic = {};
  for (const rarity of RARITIES) {
    const cell = itemsIn(row[rarity]);
    const owned = await ownedOf(cell);
    magic[rarity] = carriedOf(owned, magicBy);
  }
  const took = await hoards.carry({ actorUuid: actor.uuid, letter: row.letter ?? "", times: row.times ?? 0, magic });
  return [
    row.letter ? loc("card.type", { letter: row.letter, times: String(row.times ?? 0) }) : "",
    ...took.goods,
    ...took.magic,
    took.ok ? "" : loc("card.noHoard"),
    took.unrolled > 0 ? loc("card.unrolled", { n: took.unrolled }) : "",
  ].filter(Boolean);
}

/**
 * How many items a cell gives once its die is thrown.
 * @param {ReturnType<typeof itemsIn>} cell
 * @returns {Promise<number>}
 */
async function ownedOf(cell) {
  if ("chance" in cell) return (await thrown(PERCENT)) <= cell.chance ? 1 : 0;
  return "dice" in cell ? thrown(cell.dice) : cell.count;
}

/**
 * A party of their own for the people made.
 * @param {string} name
 * @param {Actor.Stored[]} people
 * @param {string | null} folder
 * @returns {Promise<Actor.Stored | null>}
 */
async function gather(name, people, folder) {
  const formation = await createFormation(name);
  const sheet = /** @type {Actor.Stored | undefined} */ (await Actor.create(/** @type {never} */ ({
    name,
    type: `${MODULE_ID}.party`,
    folder,
    prototypeToken: { name, actorLink: true, disposition: CONST.TOKEN_DISPOSITIONS.NEUTRAL },
    flags: { [MODULE_ID]: { [FLAG_FORMATION_ID]: formation.id } },
  })));
  if (!sheet) return null;
  await updateFormation(Object.assign(formation, { actorId: sheet.id }));
  for (const actor of people) {
    await addMember(formation, actor);
  }
  return sheet;
}

/**
 * Make each of them, laden, and say so in a row.
 * @param {Npc[]} party
 * @param {Asked} asked
 * @param {Tables} tables
 * @param {{maker: Maker, folder: string | null}} by
 * @returns {Promise<{people: Actor.Stored[], rows: RollCardRow[]}>}
 */
async function makeAll(party, asked, tables, { maker, folder }) {
  /** @type {(Actor.Stored | null)[]} */
  const made = [];
  /** @type {RollCardRow[]} */
  const rows = [];
  const { mountChance } = tables.figures;
  for (const { level, classKey, alignment, master } of party) {
    const npc = await maker.make({ level, classKey, alignment, folder });
    made.push(npc?.actor ?? null);
    if (!npc) continue;
    const { actor, className } = npc;
    const lord = master === null ? null : made[master] ?? null;
    if (lord) await maker.serve(lord, actor);
    const mounted = asked.wild && mountChance ? (await thrown(PERCENT)) <= mountChance * level : false;
    const load = await burden(actor, level, asked, tables);
    rows.push({
      name: actor.name,
      detail: [className || loc("card.pickClass"), alignment, lord ? loc("card.serves", { name: lord.name }) : "", mounted ? loc("card.mounted") : ""].filter(Boolean).join(", "),
      trace: load.join(", "),
      total: level,
    });
  }
  return { people: made.filter((actor) => actor !== null), rows };
}

/**
 * Make those drawn and tell the Judge.
 * @param {{party: Npc[], alignment: string}} drawn
 * @param {Asked} asked
 * @param {Tables} tables
 * @param {Maker} maker
 * @returns {Promise<Actor.Stored | null>}
 */
async function bring(drawn, asked, tables, maker) {
  const folder = (await actorFolder(loc("folder")))?.id ?? null;
  const { people, rows } = await makeAll(drawn.party, asked, tables, { maker, folder });
  const sheet = people.length > 0 ? await gather(loc("name", { alignment: drawn.alignment }).trim(), people, folder) : null;
  if (!sheet) return null;
  await postToJudges({ content: renderRollCard({
    title: loc("title"),
    subtitle: loc("card.sub", { base: String(asked.base), alignment: drawn.alignment || "—" }),
    sections: [{ rows }],
    labels: { total: loc("card.level") },
    lines: [loc("card.open"), loc("cite")],
  }) });
  void /** @type {{render: (how: {force: boolean}) => Promise<unknown>} | null} */ (sheet.sheet)?.render({ force: true });
  return sheet;
}

/**
 * @param {unknown} formation the party that meets them
 * @param {{event?: unknown, control?: HTMLElement | null}} options `control` shows the wait while they are made
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Actor.Stored | null>} the new party's sheet; null where nothing was made
 */
async function meetOn(formation, { event = null, control = null }, swap) {
  if (!isParty(formation) || !game.user.isGM) return null;
  const maker = /** @type {Maker | null} */ (services.get("npc-maker"));
  if (!maker) return null;
  const opening = tablesNow();
  const base = baseHere(formation, opening);
  /** @type {Asked} */
  const opened = { count: null, base, alignment: "", swaps: 0, wild: base === null, treasure: true, magicBy: opening.figures.magicBy ?? null };
  const asked = asksBoard(event) || base === null ? await askParty(opening, opened, swap) : opened;
  if (!asked) return null;
  // Read after the board, which may have put another table in place of one.
  const tables = tablesNow();
  const key = `npcs.${formation.id}`;
  if (!beginBusy(key, control, { limit: BUSY_LONG_MS })) return null;
  try {
    const drawn = await draw(asked, tables, maker);
    if (drawn) return await bring(drawn, asked, tables, maker);
    notifyGuidance("warn", loc("noFigures"));
    return null;
  } finally {
    endBusy(key);
  }
}

/**
 * @param {unknown} formation
 * @param {{event?: unknown, control?: HTMLElement | null}} [options]
 */
const meet = (formation, options = {}) => withSwap((swap) => meetOn(formation, options, swap));

/** Make a party of NPC adventurers met by a party; answers the new party's sheet. */
export const meetNpcParty = /** @type {typeof meet} */ (/** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["npcs"]).command(meet, { refuse: () => {
  sayUnloaded();
  return null;
} }));
