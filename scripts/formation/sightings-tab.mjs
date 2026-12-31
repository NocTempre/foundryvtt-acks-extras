/* global game */
/**
 * The Sightings tab's feed as the sheet draws it: the chip row, the rows a seat
 * is drawn (`sightingsView`, which already holds back the Judge-only entries
 * from a player's seat) narrowed to the chip chosen, and per row the controls
 * its summary offers a Judge. Only text and flags go out: the template prints
 * every line escaped.
 */
import { makeLoc } from "../lib/util.mjs";
import { metIn, metKeepTip, metPlaceTip } from "./encounter-lines.mjs";
import { ENCOUNTER_RESOLUTIONS, sightingsView } from "./sightings.mjs";
import { SIGHTING_KINDS } from "./sighting-store.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The chip that shows every kind. */
export const ALL_KINDS = "all";

/** The creatures of an entry that are nowhere yet, or null. */
function waitingIn(/** @type {unknown} */ row) {
  const lines = metIn(/** @type {{data?: {met?: unknown}}} */ (row).data?.met);
  return lines?.settled ? null : lines;
}

/**
 * What a Judge can do with a Judge-only row, by its summary: an encounter
 * takes an outcome and Reveal (a dialog for the Judge's words), and Keep it here
 * and Put on the map while its creatures are nowhere yet; a land survey
 * takes Reveal once the count to tell exists, and the others only Clear.
 */
function judgeControls(row) {
  if (!row.secret) return { tiles: null, canReveal: false, met: null };
  const data = row.data ?? {};
  const encounter = row.summary === "encounterJudge";
  const waiting = waitingIn(row);
  return {
    tiles: encounter
      ? ENCOUNTER_RESOLUTIONS.map((value) => ({ value, label: loc(`sightingsTab.tile.${value}`), active: data.resolved === value }))
      : null,
    canReveal: !row.revealed && (encounter || (row.summary === "survey" && data.told != null)),
    met: waiting && { keep: Boolean(waiting.placeUuid), keepTip: metKeepTip(waiting), placeTip: metPlaceTip(waiting) },
  };
}

/**
 * The tab's context: `{ chips, rows, count, clear, canClear, empty }`. `canClear`
 * is whether Foundry lets this seat write the party actor (each row's Clear
 * reads it); `clear` is the Clear all control's state. `count` is the
 * entries the seat is drawn whatever chip is chosen; `empty` says why the list
 * is bare (`"none"` with no entry at all, `"kind"` with none of the chip's
 * kind).
 * @param {object} formation
 * @param {{kind?: string, gm?: boolean}} [options]
 */
export function buildFeedView(formation, { kind = ALL_KINDS, gm = Boolean(game.user?.isGM) } = {}) {
  const feed = sightingsView(formation, { gm });
  const chosen = SIGHTING_KINDS.includes(kind) ? kind : ALL_KINDS;
  const rows = feed.rows
    .filter((row) => chosen === ALL_KINDS || row.kind === chosen)
    .map((row) => ({
      id: row.id,
      title: row.title,
      meta: row.meta,
      lines: row.lines,
      secret: row.secret,
      // Passed unseen closes an entry with nothing said, so it is not "told".
      told: row.revealed && row.data?.resolved !== "unseen",
      card: Boolean(row.messageId) && Boolean(game.messages?.get(row.messageId)?.visible),
      ...judgeControls(row),
    }));
  return {
    chips: [ALL_KINDS, ...SIGHTING_KINDS].map((value) => ({ kind: value, label: loc(`sightingsTab.chip.${value}`), active: value === chosen })),
    rows,
    count: feed.count,
    // Clear all is drawn disabled, saying why, where Foundry lets this seat not write the party or there is nothing to clear.
    clear: {
      disabled: !feed.canClear || !rows.length,
      tip: loc(feed.canClear ? "sightingsTab.clearAllTip" : "sightingsTab.clearNeedsOwner"),
    },
    canClear: feed.canClear,
    empty: rows.length ? null : (feed.count ? "kind" : "none"),
  };
}
