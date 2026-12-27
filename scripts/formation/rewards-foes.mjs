// @ts-check
/* global fromUuid */
/**
 * The Rewards window's figures for the experience to divide: the defeated
 * creatures on the party's record, the treasure in its pot, the other
 * experience, and a total typed over them. What is typed is held here until the record keeps it.
 */
import { MONSTER_XP_CITE, experienceTable, monsterXpTables, ratingText, wholeFigure } from "../lib/monster-xp.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { askOne } from "../lib/ask.mjs";
import { bindHeld, bindSockets, heldView, socketView } from "../lib/document-socket.mjs";
import { creatureOrGroupChoices, isCreatureOrGroup } from "../lib/library-choices.mjs";
import { makeLoc } from "../lib/util.mjs";
import { countsOf } from "./foes.mjs";
import { viewFoes } from "./foes-logic.mjs";
import { requestPartyAction } from "./player-requests.mjs";
import { TREASURE_XP_CITE, treasureRates, treasureXp } from "./treasure-xp.mjs";
import { COPPER_PER_GP } from "./rewards-view.mjs";

/** @typedef {import("./foes-logic.mjs").FoeDraft} FoeDraft */
/** @typedef {import("./foes-logic.mjs").FoeView} FoeView */
/** @typedef {{rows: FoeView[], sum: number, treasure: number, found: import("./treasure-xp.mjs").TreasureXp | null, other: number, typed: boolean, said: number, total: number}} Worth `said` is the total as typed, `total` what may be dealt */

const FOES_PREFIX = "ACKS-FORMATION.rewards.foes";
const loc = makeLoc(FOES_PREFIX);

/** @type {Readonly<Record<string, keyof FoeDraft>>} The row field each of a creature's inputs sets. */
const FOE_FIELDS = Object.freeze({ foeCount: "count", foeXp: "xp" });

/** Names the sockets of the creatures listed and of the next to be added. */
const [FOE_SOCKET, NEXT_SOCKET] = ["foe-", "foes"];

/**
 * One creature's row as the page draws it: its fields as typed so far, and where its figure came from.
 * @param {FoeView} row
 * @param {FoeDraft} [draft]
 * @returns {Record<string, unknown>}
 */
function cells(row, draft = {}) {
  const { worked, stated } = row;
  const said = [];
  if (stated !== null) said.push(loc("sheet", { xp: stated }));
  if (worked && worked.xp !== stated) said.push(loc("worked", { rating: ratingText(worked), base: worked.base, abilities: worked.abilities, each: worked.perAbility, xp: worked.xp, page: MONSTER_XP_CITE }));
  const own = said.join(" ") || MONSTER_XP_CITE;
  return {
    ...row,
    held: heldView({ key: `${FOE_SOCKET}${row.id}`, legend: loc("nameCol"), uuid: row.uuid, name: row.name }),
    eachValue: draft.xp ?? row.each ?? "",
    count: draft.count ?? row.count,
    eachTip: row.from === "typed" ? loc("typed", { own }) : own,
    countTip: loc(row.countTyped ? "countTyped" : "countTip", { down: row.down, met: row.met }),
  };
}

/**
 * What a total is made of, a line each: the creatures paid for, the treasure, the other experience, and a total set by hand.
 * @param {Worth} worth
 * @returns {string[]}
 */
export function sourceLines({ rows, sum, treasure, found, other, typed }) {
  const lines = rows.filter((row) => row.count > 0 && row.each !== null).map((row) => loc(row.from === "typed" ? "cardTyped" : "card", { count: row.count, name: row.name, each: row.each, xp: row.xp }));
  if (treasure > 0) lines.push(found?.xp === treasure ? loc("cardTreasure", { xp: treasure, gp: gpText((found.cp - found.paidCp) / COPPER_PER_GP) }) : loc("cardTreasureTyped", { xp: treasure }));
  if (other > 0) lines.push(loc("cardOther", { xp: other }));
  if (typed && lines.length > 0) lines.push(loc("cardTotal", { total: sum + treasure + other }));
  return lines;
}

/**
 * Where the treasure's figure comes from: its worth, what was paid for before, and the lots left out.
 * @param {Worth["found"]} found
 * @returns {string}
 */
function treasureTip(found) {
  if (!found) return loc("treasureNone", { page: TREASURE_XP_CITE });
  const gp = (/** @type {number} */ cp) => gpText(cp / COPPER_PER_GP);
  return [
    loc("treasureTip", { gp: gp(found.cp), page: TREASURE_XP_CITE }),
    ...(found.paidCp > 0 ? [loc("treasurePaid", { gp: gp(found.paidCp) })] : []),
    ...(found.light.length > 0 ? [loc("treasureLight", { lots: found.light.join(", ") })] : []),
  ].join(" ");
}

/** One window's experience fields. */
export class ExperienceFields {
  #total = "";
  #treasure = "";
  #other = "";
  /** @type {Map<string, FoeDraft>} */
  #foes = new Map();
  /** @type {string} */
  #formationId;
  /** @type {() => void} */
  #redraw;

  /**
   * @param {string} formationId
   * @param {() => void} redraw called once the record has kept a typed field
   */
  constructor(formationId, redraw) {
    this.#formationId = formationId;
    this.#redraw = redraw;
  }

  /**
   * One edit of the party's rows, written by the Judge's client.
   * @param {Record<string, unknown>} edit
   * @returns {Promise<{ok?: boolean} | null | undefined>}
   */
  async #edit(edit) {
    return /** @type {{ok?: boolean} | null | undefined} */ (await requestPartyAction(this.#formationId, "foes", edit, { sent: false }));
  }

  /**
   * Take a field as it is typed. A row's field is kept on the record once it is committed.
   * @param {{value: string, dataset: DOMStringMap}} input
   * @param {boolean} committed
   * @returns {boolean} whether the field is one of these
   */
  take({ value, dataset }, committed) {
    const { field = "", key = "" } = dataset;
    if (field === "total") this.#total = value;
    else if (field === "treasureXp") this.#treasure = value;
    else if (field === "other") this.#other = value;
    else {
      const part = FOE_FIELDS[field];
      if (part === undefined) return false;
      this.#foes.set(key, { ...this.#foes.get(key), [part]: value });
      if (committed) this.#keep(key, part, value).catch(console.error);
    }
    return true;
  }

  /**
   * @param {string} id
   * @param {keyof FoeDraft} part
   * @param {string} value
   * @returns {Promise<void>}
   */
  async #keep(id, part, value) {
    const answer = await this.#edit({ op: "set", id, field: part, value });
    const draft = this.#foes.get(id);
    if (!answer?.ok || draft?.[part] !== value) return;
    this.#foes.set(id, { ...draft, [part]: undefined });
    this.#redraw();
  }

  /**
   * The experience to divide as the fields and the record stand.
   * @param {unknown} formation
   * @param {Parameters<typeof treasureXp>[0]} recovered the lots of the pot the window has open
   * @returns {Worth}
   */
  worth(formation, recovered) {
    const { foes = [], treasurePaid } = /** @type {{foes?: import("./foes-logic.mjs").FoeRow[], treasurePaid?: Record<string, number>}} */ (formation);
    const found = treasureXp(recovered, treasurePaid, treasureRates(experienceTable("treasureXp")));
    const treasure = wholeFigure(this.#treasure) ?? found?.xp ?? 0;
    const { rows, sum } = viewFoes(foes, Object.fromEntries(this.#foes), monsterXpTables());
    const other = wholeFigure(this.#other) ?? 0;
    const typed = this.#total.trim() !== "";
    const figure = Number(this.#total.replaceAll(",", ""));
    const hand = Number.isFinite(figure) ? figure : 0;
    const said = typed ? hand : sum + treasure + other;
    return { rows, sum, treasure, found, other, typed, said, total: Math.max(0, said) };
  }

  /**
   * The fields as the template reads them.
   * @param {Worth} worth
   * @returns {Record<string, unknown>}
   */
  context({ rows, sum, treasure, found, other, typed, said }) {
    const worked = sum + treasure + other;
    return {
      total: this.#total,
      worked,
      totalTip: loc(typed ? "totalTyped" : "totalWorked", { monsters: sum, treasure, other, total: worked }),
      treasure: this.#treasure,
      treasureWorked: found?.xp ?? "",
      treasureTip: treasureTip(found),
      potsWaiting: found?.waiting ? loc("potsWaiting", { count: found.waiting }) : "",
      other: this.#other,
      foes: rows.map((row) => cells(row, this.#foes.get(row.id))),
      next: socketView({ key: NEXT_SOCKET, legend: loc("add"), hint: loc("dropFoe"), listed: true }),
      foesUnread: rows.some((row) => row.from === "none" && row.name !== ""),
      negative: said < 0,
    };
  }

  /**
   * Paid for: the creatures leave the record, the treasure's worth is kept as paid, and nothing typed carries to the next press.
   * @param {Worth} worth
   * @returns {Promise<void>}
   */
  async dealt({ rows, found }) {
    this.#total = "";
    this.#treasure = "";
    this.#other = "";
    this.#foes.clear();
    if (rows.length > 0) await this.#edit({ op: "clear", ids: rows.map((row) => row.id) });
    if (found) await this.#edit({ op: "paid", pot: found.potId, cp: Math.max(found.cp, found.paidCp) });
  }

  /**
   * @param {string | undefined} id
   * @returns {Promise<void>}
   */
  async remove(id) {
    await this.#edit({ op: "clear", ids: [id] });
  }

  /** A creature no sheet stands for joins the defeated by its name alone. */
  async addNamed() {
    const name = await askOne({ title: loc("byName"), label: loc("nameCol"), trim: true });
    if (name) await this.#edit({ op: "add", foes: [{ name, met: 1, down: 1 }] });
  }

  /**
   * A creature or a group joins the defeated.
   * @param {string} uuid
   * @returns {Promise<void>}
   */
  async #add(uuid) {
    const actor = await fromUuid(/** @type {`Actor.${string}`} */ (uuid));
    if (actor) await this.#edit({ op: "add", foes: countsOf(actor) });
  }

  /**
   * Wire the page's sockets: each creature's name opens its sheet, and the last takes the next.
   * @param {HTMLElement} element
   * @param {{id: string}[]} rows
   */
  bind(element, rows) {
    bindHeld(element, rows.map(({ id }) => `${FOE_SOCKET}${id}`));
    bindSockets(element, { [NEXT_SOCKET]: { takes: isCreatureOrGroup, refusal: loc("dropFoe"), choices: creatureOrGroupChoices, write: (uuid) => this.#add(uuid) } });
  }
}
