// @ts-check
/**
 * The party sheet's Skills tab: throws down the side and members across, each
 * cell the target that member would roll. A party check's figure is
 * `resolveCheck`'s and any other ability's is `throwFiguresOf`'s, the same two
 * readings the rolls make, so the table and a roll cannot disagree.
 *
 * Every seat reads every target. That a secret throw was made, and how it came
 * out, stays the Judges' (`rollPartyCheck` whispers its card).
 */
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { secrecyOf, warmBorrowedClasses } from "../abilities/ability-rolls.mjs";
import { abilityKey } from "./ability-bridge.mjs";
import { OWN_THROW, copyOf, throwFiguresOf } from "./audit-roll.mjs";
import { isDown } from "./formation-model.mjs";
import { bodiesOf } from "./party-record.mjs";
import { PARTY_CHECKS, boundChecks, checkLabel, checkTip, resolveCheck, savedIdOf } from "./party-rolls.mjs";

const LANG_PREFIX = "ACKS-FORMATION.skillsTab";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {import("./party-record.mjs").Body} Body */
/** @typedef {import("./party-rolls.mjs").Check} Check */
/** @typedef {import("./party-rolls.mjs").CheckConfig} CheckConfig */
/** @typedef {{isGM: boolean}} Seat */
/** @typedef {{actorId: string, label: string, rank: number|null, source: string, tip: string, press: boolean, best: boolean, name: string}} Cell a member's target; `rank` orders it (lower is better), null where the member has none */
/** @typedef {{check: string, ability: string, name: string, note: string, all: string, ask?: boolean, nobody: boolean, cells: Cell[]}} Row a throw; `all` is the tooltip of the press that rolls it for everyone, "" where there is none */

/** An automatic throw ranks ahead of every target. */
const AUTOMATIC = -Infinity;

const boardTip = () => game.i18n.localize("ACKS-LIB.throwDialog.boardTip");

/**
 * A row with its best cells marked and whether anybody can make it.
 * @param {Omit<Row, "nobody">} row
 * @returns {Row}
 */
function ranked(row) {
  const ranks = row.cells.flatMap((cell) => (cell.rank === null ? [] : [cell.rank]));
  const best = Math.min(...ranks);
  return { ...row, nobody: ranks.length === 0, cells: row.cells.map((cell) => ({ ...cell, best: cell.rank === best })) };
}

/**
 * The cell of a member who has no such throw.
 * @param {Body} body
 * @returns {Cell}
 */
const blank = ({ member, actor }) => ({ actorId: member.actorId, name: actor.name, label: "—", rank: null, source: "", tip: "", press: false, best: false });

/**
 * @param {Body} body
 * @param {CheckConfig} cfg
 * @param {Seat} seat
 * @returns {Cell}
 */
function checkCell(body, cfg, seat) {
  const { member, actor } = body;
  /** @type {Check|null} */
  const check = resolveCheck(actor, cfg, { auto: true });
  if (!check) return blank(body);
  const { target, changed } = editedThrow({ modifier: check.bonus, target: check.target }, null, savedChange(actor, savedIdOf(cfg)));
  const press = !cfg.solo && !isDown(actor, member) && !check.missing && (seat.isGM || (!cfg.judgeOnly && actor.isOwner));
  return {
    ...blank(body),
    label: checkLabel({ ...check, target }),
    rank: check.auto ? AUTOMATIC : target,
    source: check.source,
    tip: [checkTip(check), changed, press ? boardTip() : ""].filter(Boolean).join(" · "),
    press,
  };
}

/**
 * The row of one party check.
 * @param {string} key
 * @param {CheckConfig} cfg
 * @param {Body[]} bodies
 * @param {Seat} seat
 */
function checkRow(key, cfg, bodies, seat) {
  const all = cfg.solo || (cfg.judgeOnly && !seat.isGM) ? "" : `${loc(seat.isGM ? "allTip" : "allAskTip")} · ${boardTip()}`;
  return ranked({
    check: key,
    ability: "",
    name: game.i18n.localize(cfg.label),
    note: loc(cfg.solo ? "note.solo" : "note.secret"),
    all,
    cells: bodies.map((body) => checkCell(body, cfg, seat)),
  });
}

/**
 * The abilities the party holds that no party check takes, once each.
 * @param {Body[]} bodies
 * @returns {Map<string, string>} the ability's name by its identity
 */
function looseAbilities(bodies) {
  /** @type {Map<string, string>} */
  const found = new Map();
  for (const { actor } of bodies) {
    for (const item of /** @type {Iterable<{type: string, name: string}>} */ (actor.items)) {
      if (item.type !== ITEM_TYPE.ability || boundChecks(item).length > 0) continue;
      const key = abilityKey(item);
      if (!found.has(key)) found.set(key, item.name);
    }
  }
  return found;
}

/**
 * The row of one ability's own throw, or null where it has no target for anyone.
 * @param {string} key
 * @param {string} name
 * @param {Body[]} bodies
 * @param {Seat} seat
 * @returns {Promise<Row|null>}
 */
async function abilityRow(key, name, bodies, seat) {
  const held = await Promise.all(bodies.map(async (body) => {
    const { member, actor } = body;
    const item = /** @type {object|undefined} */ (copyOf(actor, key));
    const figures = item ? await throwFiguresOf(item, actor) : null;
    if (!item || !figures || figures.target === null) return { cell: blank(body), secret: false };
    const { target, changed } = editedThrow({ target: figures.target }, null, savedChange(item, OWN_THROW));
    const press = !isDown(actor, member) && (seat.isGM || actor.isOwner);
    const cell = { ...blank(body), label: `${target}${figures.suffix}`, rank: figures.suffix === "-" ? -Number(target) : target, source: figures.label, tip: [figures.label, changed, press ? boardTip() : ""].filter(Boolean).join(" · "), press };
    return { cell, secret: secrecyOf(figures.roll, /** @type {never} */ (item)) !== "open" };
  }));
  const row = ranked({ check: "", ability: key, name, note: held.some(({ secret }) => secret) ? loc("note.secret") : "", ask: seat.isGM && held.some(({ cell, secret }) => !secret && cell.rank !== null), all: seat.isGM ? `${loc("allHoldersTip")} · ${boardTip()}` : "", cells: held.map(({ cell }) => cell) });
  return row.nobody ? null : row;
}

/**
 * What the Skills tab draws.
 * @param {unknown} formation
 * @param {Seat} seat
 */
export async function skillsView(formation, seat) {
  const bodies = bodiesOf(formation).filter(({ member }) => !member.left);
  await Promise.all(bodies.map(({ actor }) => warmBorrowedClasses(actor)));
  const checks = Object.entries(/** @type {Record<string, CheckConfig>} */ (PARTY_CHECKS)).map(([key, cfg]) => checkRow(key, cfg, bodies, seat));
  const abilities = await Promise.all([...looseAbilities(bodies)].map(([key, name]) => abilityRow(key, name, bodies, seat)));
  const held = abilities.filter((row) => row !== null).sort((a, b) => a.name.localeCompare(b.name));
  return {
    members: bodies.map(({ member, actor }) => ({ actorId: member.actorId, name: actor.name, img: actor.img })),
    span: bodies.length + 1,
    groups: [
      { title: loc("checks"), note: loc(seat.isGM ? "checksNote" : "checksNotePlayer"), rows: checks },
      ...(held.length > 0 ? [{ title: loc("held"), note: loc("heldNote"), rows: held }] : []),
    ],
  };
}
