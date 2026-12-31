/* global game */
/**
 * The party's Sightings feed: the journey's results, kept on the party actor
 * until somebody clears them.
 *
 * Entries live in `flags["acks-extras"].sightings`, keyed by entry id, so each
 * write names exactly one key and a clear unsets only the keys it names. The
 * feed is not under the formation record: that ledger is rewritten and
 * broadcast on every move, and a flag diff dies with the party actor.
 *
 * An entry is `{ id, kind, at, day, hex, summary, data, messageId, secret,
 * revealed }`. `summary` names the line (`ACKS-FORMATION.sighting.*`) and
 * `data` holds its figures: every entry stores a key and data, never a
 * localized sentence, so each seat reads it in its own language
 * (`sightingsView`). `kind` is the chip group (`SIGHTING_KINDS`). `hex` is the
 * hex the party BELIEVES it stands in, read here from the record and never
 * handed in: a throw reads the true position, and a lost party told it is lost
 * would be told by its own feed. A `secret` entry is the Judge's: a player's
 * view does not draw it, though Foundry still sends the flag to every seat.
 *
 * Written on the GM client that posts the card; a write from any other seat,
 * or for a party with no actor, is a quiet no-op, and a failed write never
 * fails the card or the day beside it.
 */
import { MODULE_ID } from "./constants.mjs";
import { makeLoc, unset } from "../lib/util.mjs";
import { announce } from "./announce.mjs";
import { getPartyActor } from "./formation-model.mjs";
import { travelOf } from "./travel-state.mjs";
import { addSighting, flagPath, patchSighting, SIGHTINGS_FLAG, sightingsOf } from "./sighting-store.mjs";

export { addSighting } from "./sighting-store.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** How a Judge settled an encounter, the tiles a Judge-only entry offers; `unseen` closes the entry with nothing said. */
export const ENCOUNTER_RESOLUTIONS = Object.freeze(["evaded", "parleyed", "fought", "unseen"]);

const isGM = () => Boolean(game.user?.isGM);

/**
 * Whether an actor update changed nothing but the feed. The party sheet then
 * redraws only the tab row and the Sightings tab, not every part, on each seat
 * that has it open.
 * @param {object} changes the update's `changed` data
 * @returns {boolean}
 */
export function changesOnlyFeed(changes) {
  const { _id, _stats, ...rest } = changes ?? {};
  const keys = Object.keys(rest);
  const flags = rest.flags;
  if (keys.length !== 1 || keys[0] !== "flags" || !flags || typeof flags !== "object") return false;
  const mine = flags[MODULE_ID];
  if (Object.keys(flags).length !== 1 || !mine || typeof mine !== "object") return false;
  const named = Object.keys(mine);
  return named.length === 1 && named[0] === SIGHTINGS_FLAG;
}

/**
 * Clear entries: the ids named, or every entry with `all`. A seat other than
 * the Judge's clears only what its own view draws, so a Player's Clear all
 * leaves the Judge-only entries standing. Nothing is written for a seat the
 * party actor is not its own (Foundry's ownership is the test).
 * @param {object} formation
 * @param {{ids?: string[], all?: boolean}} [options]
 * @returns {Promise<number>} how many entries were cleared
 */
export async function clearSightings(formation, { ids = [], all = false } = {}) {
  const actor = getPartyActor(formation ?? {});
  if (!actor?.isOwner) return 0;
  const named = new Set(ids);
  const keys = sightingsOf(formation)
    .filter((e) => (all || named.has(e.id)) && (isGM() || !e.secret))
    .map((e) => e.id);
  if (!keys.length) return 0;
  await actor.update(Object.fromEntries(keys.map((id) => [flagPath(id), unset()])));
  return keys.length;
}

/**
 * Settle a Judge-only encounter entry: `resolved` is one of
 * `ENCOUNTER_RESOLUTIONS`, kept on the entry. `unseen` also closes it, since
 * nothing is said to the party. Judge only.
 * @returns {Promise<boolean|null>} true once written, null where nothing was
 */
export async function settleSighting(formation, id, resolved) {
  if (!isGM() || !ENCOUNTER_RESOLUTIONS.includes(resolved)) return null;
  const entry = sightingsOf(formation).find((e) => e.id === id);
  if (!entry?.secret || entry.summary !== "encounterJudge") return null;
  return patchSighting(formation, id, { "data.resolved": resolved, ...(resolved === "unseen" ? { revealed: true } : {}) });
}

/**
 * Tell the party what a Judge-only entry holds. An encounter takes the Judge's
 * own words (`text`): they go out as one public line spoken by the party, and
 * the encounter's public entry now reads them (written fresh when that entry
 * was cleared). A land survey tells its count through `tellParty`, which also
 * flips the entry. Judge only; an entry already revealed, or an encounter with
 * no words, is refused.
 * @param {object} formation
 * @param {string} id
 * @param {{text?: string}} [options]
 * @returns {Promise<boolean|null>} true once told, null where nothing was
 */
export async function revealSighting(formation, id, { text = "" } = {}) {
  if (!isGM()) return null;
  const entry = sightingsOf(formation).find((e) => e.id === id);
  if (!entry?.secret || entry.revealed) return null;
  if (entry.summary === "survey") {
    if (entry.data?.told == null) return null;
    const { tellParty } = await import("./hex-stock-run.mjs");
    return (await tellParty(formation.id, entry.data.told, { sightingId: entry.id })) ? true : null;
  }
  const words = String(text ?? "").replaceAll(/\s+/g, " ").trim();
  if (entry.summary !== "encounterJudge" || !words) return null;
  const message = await announce(formation, words);
  const night = Boolean(entry.data?.night);
  const seen = { "summary": "encounterSeen", "data.night": night, "data.text": words, "messageId": message?.id ?? null };
  const publicId = entry.data?.publicId;
  if (!(publicId && (await patchSighting(formation, publicId, seen)))) {
    await addSighting(formation, { kind: "encounter", summary: "encounterSeen", data: { night, text: words }, messageId: message?.id ?? null });
  }
  await patchSighting(formation, id, { revealed: true });
  return true;
}

/** A figure's lang line, with the entry's data as its arguments (text arguments pass through as written). */
const line = (key, data) => loc(`sighting.line.${key}`, data);

/**
 * One line of a day's foraging.
 * @param {import("./forage-run.mjs").ForageLine} l
 * @returns {string}
 */
function forageLine(l) {
  const kind = game.i18n.localize(l.label ?? "");
  if (l.k === "fed") return loc("forageRun.fed", { names: l.names });
  if (l.k === "automatic") return loc("forageRun.automatic", { kind });
  // A party-wide throw carries `by`: the thrower's name, "" for the party's pooled best.
  const by = typeof l.by === "string" ? ` ${loc("forageRun.thrownBy", { name: l.by || loc("forageRun.pooled") })}` : "";
  if (l.k === "nothing") return loc("forageRun.nothing", { kind, throws: l.throws }) + by;
  if (l.k === "foundStone") return loc("forageRun.foundStone", { kind, amount: l.amount, throws: l.throws }) + by;
  return loc("forageRun.found", { kind, days: l.amount, throws: l.throws }) + by;
}

/** @typedef {import("./encounter-lines.mjs").Met} Met */

/** The creatures an encounter met, each with its count, or "". */
const metLine = (/** @type {unknown} */ met) => (/** @type {Met | null | undefined} */ (met)?.lines ?? []).map(({ name, count }) => line("met", { name, count })).join(", ");

/** Where an encounter's creatures were put, or "" while they are nowhere yet. */
const settledLine = (/** @type {unknown} */ met) => {
  const settled = /** @type {Met | null | undefined} */ (met)?.settled;
  return settled ? line(`met_${settled.how}`, { where: settled.where }) : "";
};

/**
 * The lines an entry's summary prints, localized for the seat that calls: the
 * feed's rows, and the public cards that carry the same result, read one way.
 * @param {{summary: string, data?: object}} entry
 * @returns {string[]}
 */
export function sightingLines(entry) {
  const d = entry.data ?? {};
  switch (entry.summary) {
    case "forage":
      return (d.lines ?? []).map((l) => forageLine(l));
    case "rest":
      return (d.rows ?? []).map((r) => line(r.restful ? "restRestful" : "restRestless", { name: r.name }));
    case "toll":
      return [d.names?.length ? line("tollSuffering", { names: d.names.join(", ") }) : line("tollNone", {})];
    case "hop":
      return [loc(d.turns > 0 ? "settlement.poi.arrived" : "settlement.poi.arrivedFree", {
        place: d.place, turns: d.turns, relation: loc(`settlement.poi.relation.${d.relation}`),
      })];
    case "nav":
      return [loc(`nav.${d.verdict}`)];
    case "encounterJudge":
      return [[
        d.outcomeLabel ? game.i18n.localize(d.outcomeLabel) : null,
        d.creature,
        metLine(d.met),
        d.distance != null ? line("distance", { feet: d.distance }) : null,
      ].filter(Boolean).join(", "), settledLine(d.met)].filter(Boolean);
    case "encounterSeen":
      return [d.text];
    case "survey":
      return [
        loc(`hexStock.survey.${d.state}`),
        d.told != null ? loc("hexStock.survey.told", { count: d.told }) : (d.reveals ? loc("hexStock.survey.askJudge") : null),
      ].filter(Boolean);
    case "surveyTold":
      return [loc("hexStock.survey.public", { count: d.count })];
    default:
      return [line(entry.summary, d)];
  }
}

/** The day, night and hex an entry is dated by, as one line; the hex only where this seat may read it. */
function metaOf(entry, { showHex }) {
  const parts = [line("day", { day: entry.day })];
  if (entry.data?.night) parts.push(line("night", {}));
  if (showHex && entry.hex) parts.push(line("hex", { hex: entry.hex }));
  return parts.join(", ");
}

/**
 * The feed as a seat draws it, newest first. A Player's seat is not drawn the
 * Judge-only entries, and is not drawn a hex while the party is shown unknown
 * country. Each row carries `{ id, kind, summary, title, meta, lines,
 * messageId, secret, revealed }`; the Judge's rows also carry `data` (the
 * figures a reveal dialog is prefilled from). Text is built here, on the seat
 * that draws it.
 * @param {object} formation
 * @param {{gm?: boolean}} [options]
 * @returns {{rows: object[], count: number, canClear: boolean}}
 */
export function sightingsView(formation, { gm = isGM() } = {}) {
  const showHex = gm || travelOf(formation).shown !== "unknown";
  const rows = sightingsOf(formation)
    .filter((e) => gm || !e.secret)
    .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0))
    .map((e) => ({
      id: e.id,
      kind: e.kind,
      summary: e.summary,
      title: loc(`sighting.title.${e.summary}`),
      meta: metaOf(e, { showHex }),
      lines: sightingLines(e).filter(Boolean),
      messageId: e.messageId ?? null,
      secret: Boolean(e.secret),
      revealed: Boolean(e.revealed),
      ...(gm ? { data: e.data ?? {} } : {}),
    }));
  return { rows, count: rows.length, canClear: Boolean(getPartyActor(formation ?? {})?.isOwner) };
}
