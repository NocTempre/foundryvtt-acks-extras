/* global game, performance */
/**
 * The posting board on a location sheet's Recruitment tab: a tile for each
 * post the market takes (general henchmen, each henchman level, each
 * mercenary and specialist type the imported tables list). Pressing a tile
 * posts it for the employer chosen above the board; pressing a posted tile
 * closes that post. A context click or Shift+F10 on a tile opens the full
 * "PostingDialog" for it.
 *
 * "preparePostingBoard(sheet, context)" fills the context keys the template
 * reads, "POSTING_BOARD_ACTIONS" are action handlers the sheet spreads into
 * its "actions" (invoked with the sheet as "this"), and "bindPostingBoard"
 * wires the employer picker and the options gesture, which an action cannot
 * reach, from the sheet's render. The chosen employer is held per sheet, not
 * stored.
 */
import { MODULE_ID } from "../constants.mjs";
import { optTable } from "../../lib/tables.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { executeAsGM, writerElsewhere } from "../../lib/sockets.mjs";
import { closePosting } from "../engine/recruitment.mjs";
import { henchmanLevels } from "../rules/availability.mjs";
import { maxHenchmanLevel } from "../rules/wages.mjs";
import { livedAs } from "../engine/living-expenses.mjs";
import * as adapter from "../acks-adapter.mjs";
import { POST_OPTIONS_FLAG, activePostingsFor, boardGroups, formOfSpec, postOptions, postingWeek, specOfTileKey, tileKey } from "../rules/posting-board.mjs";
import { networkState, openPostingDialog, submitPosting } from "./posting-dialog.mjs";

/** The employer each open sheet has chosen to post as. */
const chosen = new WeakMap();

/** The actors this seat may post as: the Judge's every acting actor, a player's own. */
function employersOf() {
  return actingActors();
}

/**
 * The employer a sheet posts as: its picker's choice while that is still a
 * listed actor, else this user's own character where listed, else the first.
 * @param {object} sheet
 * @returns {Actor|null}
 */
export function boardEmployer(sheet) {
  const list = employersOf();
  return list.find((a) => a.id === chosen.get(sheet)) ?? list.find((a) => a.id === game.user.character?.id) ?? list[0] ?? null;
}

/**
 * Closes one of a location's postings: where this seat can write the place it
 * closes it here, and otherwise through the GM relay, which re-reads the
 * sender's ownership of the employer. Local-first, except while a GM is
 * connected on another client, whose chain the write then runs on.
 * @param {Actor} location
 * @param {string} postingId
 */
export async function closePostingFromSeat(location, postingId) {
  if (writerElsewhere()) {
    await executeAsGM("closePosting", { locationUuid: location.uuid, postingId });
  } else if (location.isOwner) {
    await closePosting(location, postingId, { requestUserId: game.user.isGM ? null : game.user.id });
  } else {
    await executeAsGM("closePosting", { locationUuid: location.uuid, postingId });
  }
}

/** A tile's name: the general post, a henchman level, or the type's own label. */
function tileLabel(group, tile) {
  if (group === "henchmen") return tile.level == null ? game.i18n.localize("ACKS-HENCHMEN.posting.board.anyHenchman") : game.i18n.format("ACKS-HENCHMEN.posting.board.level", { level: tile.level });
  return game.i18n.localize(group === "mercenaries" ? `ACKS-HENCHMEN.troop.${tile.type}` : `ACKS-HENCHMEN.specialist.${tile.type}`);
}

/**
 * Fills "context.postingBoard" (the picker, the chip, the three groups of
 * tiles) and "context.postingRows" (the postings no tile shows: closed and
 * exhausted ones, and active ones the board has no tile for). Reads
 * "context.postings", the sheet's postings as it prepared them.
 * @param {object} sheet  the location sheet
 * @param {object} context
 */
export function preparePostingBoard(sheet, context) {
  const employer = boardEmployer(sheet);
  const postings = context.postings ?? [];
  const groups = boardGroups({
    levels: henchmanLevels(),
    troopTypes: (optTable("availability", "mercenaryAvailability")?.rows ?? []).map((r) => r.type),
    specialistTypes: (optTable("availability", "specialistAvailability")?.rows ?? []).map((r) => r.type),
  });
  const cap = employer ? maxHenchmanLevel(adapter.getLevel(employer), false) : null;
  const shown = new Set();
  const view = groups.map((group) => ({
    id: group.id,
    label: game.i18n.localize(`ACKS-HENCHMEN.posting.board.group.${group.id}`),
    tiles: group.tiles.map((tile) => {
      shown.add(tile.key);
      const { own, others } = activePostingsFor(postings, tile.spec, employer?.uuid ?? "");
      const label = tileLabel(group.id, tile);
      const overCap = cap !== null && tile.level != null && tile.level > cap;
      const alsoNames = [...new Set(others.map((p) => p.employerName || "?"))];
      const state = [
        own ? game.i18n.format("ACKS-HENCHMEN.posting.board.posted", { week: postingWeek(own) }) : game.i18n.localize("ACKS-HENCHMEN.posting.board.notPosted"),
        // The refusal's reason stands on the tile, since a tooltip opens on hover only.
        ...(!own && employer && overCap ? [game.i18n.format("ACKS-HENCHMEN.posting.board.overCap", { cap })] : []),
        ...alsoNames.map((name) => game.i18n.format("ACKS-HENCHMEN.posting.board.also", { name })),
      ].join(" · ");
      let tip;
      if (own) tip = game.i18n.format("ACKS-HENCHMEN.posting.board.onTip", { gp: own.feesTotal, weeks: postingWeek(own) });
      else if (!employer) tip = game.i18n.localize("ACKS-HENCHMEN.posting.board.noEmployer");
      else if (overCap) tip = game.i18n.format("ACKS-HENCHMEN.posting.board.capTip", { employer: employer.name, level: adapter.getLevel(employer), cap });
      else tip = game.i18n.format("ACKS-HENCHMEN.posting.board.offTip", { name: label, employer: employer.name });
      return {
        key: tile.key,
        label,
        state,
        tip,
        on: Boolean(own),
        disabled: !own && (!employer || overCap),
        postingId: own?.id ?? "",
        isMine: Boolean(own?.isMine),
        playersSee: Boolean(own?.playersSeeDetails),
      };
    }),
  }));
  context.postingBoard = {
    employers: employersOf().map((a) => ({ id: a.id, label: game.i18n.format("ACKS-HENCHMEN.posting.board.employerOption", { name: a.name, level: adapter.getLevel(a) }), selected: a.id === employer?.id })),
    hasEmployer: Boolean(employer),
    activeCount: employer ? postings.filter((p) => p.isActive && p.employerUuid === employer.uuid).length : 0,
    employerName: employer?.name ?? "",
    groups: view.filter((group) => group.tiles.length),
  };
  // A tile closes only the chosen employer's post, so an active post whose employer the picker does not list keeps its row, and its controls.
  const listed = new Set(employersOf().map((a) => a.uuid));
  context.postingRows = postings.filter((p) => !p.isActive || !shown.has(tileKey(p.spec)) || !listed.has(p.employerUuid));
  context.postingRowsOpen = context.postingRows.some((p) => p.isActive);
}

/** Opens the full posting form for the tile a gesture landed on. */
function openOptions(sheet, tile) {
  const spec = specOfTileKey(tile?.dataset?.tileKey);
  if (!spec) return;
  openPostingDialog(sheet.actor, { ...formOfSpec(spec), employerId: boardEmployer(sheet)?.id });
}

/**
 * Wires what an action cannot reach: the "Posting as" picker, and the options
 * gesture (a context click, the ContextMenu key or Shift+F10) on a tile.
 * @param {object} sheet
 */
export function bindPostingBoard(sheet) {
  const board = sheet.element?.querySelector("[data-post-board]");
  if (!board) return;
  board.querySelector("[data-board-employer]")?.addEventListener("change", (event) => {
    event.stopPropagation();
    chosen.set(sheet, event.target.value);
    sheet.render();
  });
  // The ContextMenu key and Shift+F10 may raise the browser's own `contextmenu` event on the focused tile as well as
  // the keydown, so the second of the two within a moment is ignored and one dialog opens.
  let lastOpen = 0;
  const open = (tile) => {
    if (performance.now() - lastOpen < 600) return;
    lastOpen = performance.now();
    openOptions(sheet, tile);
  };
  board.addEventListener("contextmenu", (event) => {
    const tile = event.target.closest?.("[data-tile-key]");
    if (!tile) return;
    event.preventDefault();
    open(tile);
  });
  board.addEventListener("keydown", (event) => {
    if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
    const tile = event.target.closest?.("[data-tile-key]");
    if (!tile) return;
    event.preventDefault();
    open(tile);
  });
}

/**
 * The board's action handlers, invoked by AppV2 with the hosting sheet as "this".
 */
export const POSTING_BOARD_ACTIONS = {
  /** Posts an unposted tile for the chosen employer with the options last used for it, or closes the employer's post of a posted one. */
  async pressPostTile(_event, target) {
    const spec = specOfTileKey(target?.dataset?.tileKey);
    const employer = boardEmployer(this);
    // A tile that cannot post says why in its tooltip and stays focusable, so it is marked and not "disabled".
    if (!spec || !employer || target.getAttribute("aria-disabled") === "true" || target.dataset.busy) return;
    // One press at a time: the tile stays dead until the write has answered, so a second click cannot post twice.
    target.dataset.busy = "true";
    try {
      const postings = (this.actor.system.postings ?? []).map((p) => ({ ...(p.toObject?.() ?? p), spec: p.spec?.toObject?.() ?? p.spec }));
      const { own } = activePostingsFor(postings, spec, employer.uuid);
      if (own) {
        await closePostingFromSeat(this.actor, own.id);
        return;
      }
      const remembered = game.user.getFlag(MODULE_ID, POST_OPTIONS_FLAG)?.[target.dataset.tileKey];
      const options = postOptions(remembered, networkState(this.actor, employer).network === "counted");
      await submitPosting(this.actor, { ...formOfSpec(spec), employer, ...options, presentedLevel: options.presentedLevel ?? livedAs(employer) });
    } finally {
      delete target.dataset.busy;
    }
  },

  /** Opens the full posting form with the chosen employer filled in, for a kind the board has no tile for. */
  async createPosting() {
    openPostingDialog(this.actor, { employerId: boardEmployer(this)?.id });
  },
};
