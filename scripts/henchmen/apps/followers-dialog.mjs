/* global game, ui, foundry, Roll, ChatMessage */
/**
 * Follower generation (RR 334-337) — roll & record. At the imported arrival
 * level with a class-appropriate stronghold, roll the class's follower grants:
 * troops (with a type roll per platoon, on the troop table the Judge picks),
 * companions (a level roll each), and apprentices. Results post as a
 * GM-visible chat card; hiring the companions/apprentices as no-slot henchmen
 * is a follow-up the Judge does with the normal tools (the card records
 * everything needed).
 *
 * The stronghold prerequisite resolves through the "has X" chain
 * (scripts/facts.mjs): structures-module API → flag → inventory marker item
 * ("Stronghold: Castle", cost = value) → GM confirm.
 */
import { bandDie, bracketRow, getTable } from "../rules/tables.mjs";
import { henchmenSets } from "../rules.mjs";
import { optOrigin } from "../../lib/tables.mjs";
import {
  arrivalLevel, arrivalLevelCite, followerGate, followerTablesImported, knownLevel, platoonCount, platoonSizeCite,
  troopTableChoice, troopTableOptions, troopTablesCite, troopTablesOpen,
} from "../rules/followers.mjs";
import { getStronghold } from "../facts.mjs";
import * as adapter from "../acks-adapter.mjs";
import { elementOf, escape as esc, makeLoc } from "../../lib/util.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.followers";
const loc = makeLoc(LANG_PREFIX);

/** A grant's formula, as the importer wrote it, rolled; the total. */
async function roll(formula) {
  return (await new Roll(String(formula)).evaluate()).total;
}

/**
 * Roll one platoon-type row on a troop table, with the die its own bands reach
 * (lib `bandDie`); null where the table is not imported or its bands reach none.
 */
async function rollTroopType(tableId) {
  const rows = getTable("followers", "troopTypeTables").tables?.[tableId];
  const die = bandDie(rows);
  if (!rows || !die) return null;
  const total = await roll(die);
  return { die, total, type: bracketRow(rows, total)?.type ?? "?" };
}

/** A class row's stronghold, as the select shows it: name and value, the name alone where the value was not read, nothing where neither was. */
function strongholdText(row) {
  if (row.value != null) return game.i18n.format("ACKS-HENCHMEN.followers.strongholdReq", { stronghold: esc(row.stronghold ?? ""), value: row.value });
  return row.stronghold ? game.i18n.format("ACKS-HENCHMEN.followers.strongholdReqName", { stronghold: esc(row.stronghold) }) : "";
}

/** The end of a figure's tooltip: the page its table was read from, the Judge's override, or nothing. */
function originTail(tableId) {
  const { state, cite } = optOrigin("followers", tableId);
  if (state === "override") return loc("judgeSet");
  return cite ? ` (${cite})` : "";
}

const tipped = (figure, tip) => `<span data-tooltip-text="${esc(tip)}">${figure}</span>`;
const gridLevel = (level) => tipped(level, loc("levelTip", { cite: originTail("followersByClass") }));
const rolledCount = (count, formula) => tipped(count, loc("countTip", { formula, cite: originTail("followersByClass") }));
const bandLevel = (level, total, die) => tipped(level, loc("companionLevelTip", { total, die, cite: originTail("companionLevel") }));

/**
 * Keeps the troop table select in step with the class select: each change of
 * class stands the troop select on that class's first linked table, or on no
 * type and disabled with its reason shown where the class gains no troops. On
 * a Player's seat the tables the class does not link stand disabled
 * (`troopTablesOpen`).
 */
function wireTroopSelect(element, rows, options) {
  const root = elementOf(element);
  if (!root) return;
  const sync = () => {
    const classSelect = root.querySelector('select[name="classKey"]');
    const troopSelect = root.querySelector('select[name="troopTable"]');
    if (!classSelect || !troopSelect) return;
    const row = rows.find((r) => r.class === classSelect.value);
    const choice = troopTableChoice(row, options);
    const open = troopTablesOpen(row, options, game.user.isGM);
    for (const option of troopSelect.options) option.disabled = !open.has(option.value);
    troopSelect.value = choice.selected;
    troopSelect.disabled = choice.disabled;
    const reason = root.querySelector("[data-troop-reason]");
    if (reason) reason.hidden = !choice.disabled;
  };
  root.addEventListener("change", (event) => {
    if (event.target?.matches?.('select[name="classKey"]')) sync();
  });
  sync();
}

/**
 * Rolls the follower grants for `actor` and posts them as a GM-visible chat card; does nothing where the arrival level or tables are not imported.
 * A Player is blocked, a Judge warned and let through, where the level is unmet or no stronghold is found (`followerGate`).
 */
export async function openFollowersDialog(actor) {
  await henchmenSets.followers.load();
  const arrival = arrivalLevel();
  if (arrival == null || !followerTablesImported()) return;

  const level = adapter.getLevel(actor);
  const stronghold = getStronghold(actor);
  const gate = followerGate({ isGM: game.user.isGM, level, arrival, hasStronghold: Boolean(stronghold) });
  for (const key of gate.warn) {
    if (key === "levelGate") {
      const cite = arrivalLevelCite();
      notifyGuidance("warn",
        game.i18n.format("ACKS-HENCHMEN.followers.levelGate", {
          name: actor.name,
          level,
          arrival,
          cite: cite ? ` (${cite})` : "",
        }),
      );
    } else {
      notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.followers.strongholdMissing"));
    }
  }
  if (gate.block) return;

  const rows = getTable("followers", "followersByClass").rows;
  const className = String(actor.system?.details?.class ?? "").toLowerCase();
  const autoRow = rows.find((r) => className.includes(r.class)) ?? null;

  const classOptions = rows
    .map((r) => {
      const req = strongholdText(r);
      return `<option value="${esc(r.class)}" ${autoRow?.class === r.class ? "selected" : ""}>${esc(r.class)}${req ? ` — ${req}` : ""}</option>`;
    })
    .join("");
  const troopTables = troopTableOptions(getTable("followers", "troopTypeTables"));
  const startChoice = troopTableChoice(autoRow ?? rows[0], troopTables);
  const troopOptions = [{ id: "", label: loc("troopTableNone") }, ...troopTables]
    .map((o) => `<option value="${esc(o.id)}" ${o.id === startChoice.selected ? "selected" : ""}>${esc(o.label)}</option>`)
    .join("");
  const strongholdLine = stronghold
    ? game.i18n.format("ACKS-HENCHMEN.followers.strongholdFound", {
        name: esc(stronghold.name),
        value: stronghold.value ?? "?",
      })
    : game.i18n.localize("ACKS-HENCHMEN.followers.strongholdMissing");

  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: game.i18n.format("ACKS-HENCHMEN.followers.title", { name: actor.name }) },
    content: `<p>${strongholdLine}</p>
      <div><label>${loc("classLabel")} <select name="classKey">${classOptions}</select></label></div>
      <div><label>${loc("troopTableLabel")} <select name="troopTable">${troopOptions}</select></label></div>
      <p class="hint" data-troop-reason>${loc("troopTableNoTroops")}</p>`,
    render: (_event, dialog) => wireTroopSelect(dialog?.element, rows, troopTables),
    ok: {
      callback: (_e, button) => ({ classKey: button.form.elements.classKey.value, troopTable: button.form.elements.troopTable.value }),
    },
  });
  if (!picked?.classKey) return;
  const row = rows.find((r) => r.class === picked.classKey);
  if (!row) return;
  const troopChoice = troopTableChoice(row, troopTables);
  // A value the seat may not take rolls no type for a Judge (no such table) and
  // the class's own table for a Player (a table the class does not link).
  const open = troopTablesOpen(row, troopTables, game.user.isGM);
  const troopTable = troopChoice.disabled || (!open.has(picked.troopTable) && game.user.isGM) ? ""
    : open.has(picked.troopTable) ? picked.troopTable : troopChoice.selected;

  const companionLevels = getTable("followers", "companionLevel");
  const companionDie = bandDie(companionLevels.rows);
  const results = [];
  for (const grant of row.grants) {
    const count = await roll(grant.formula);
    const shownCount = rolledCount(count, grant.formula);
    if (grant.kind === "troops") {
      const platoons = platoonCount(count) ?? 0;
      const platoonCite = platoonSizeCite() ? ` (${platoonSizeCite()})` : "";
      const types = [];
      for (let i = 0; i < platoons; i++) {
        const t = troopTable ? await rollTroopType(troopTable) : null;
        types.push(t ? `${esc(t.type)} (${t.die}: ${t.total})` : loc("troopsGeneric"));
      }
      const troopLevel = knownLevel(grant.level);
      const heading = troopTables.find((o) => o.id === troopTable)?.label;
      const tableCite = troopTablesCite();
      const list = types.join("; ");
      results.push({
        kind: grant.kind,
        text: game.i18n.format(
          troopLevel == null ? "ACKS-HENCHMEN.followers.troopsUnleveled" : "ACKS-HENCHMEN.followers.troopsResult",
          {
            count: shownCount,
            level: troopLevel == null ? null : gridLevel(troopLevel),
            types: types.length
              ? game.i18n.format("ACKS-HENCHMEN.followers.troopsTypes", {
                  list: heading
                    ? `<span data-tooltip-text="${esc(loc("troopsTableTip", { heading, cite: tableCite ? ` (${tableCite})` : "" }))}">${list}</span>`
                    : list,
                  cite: platoonCite,
                })
              : "",
          },
        ),
      });
    } else if (grant.kind === "companions") {
      const levels = [];
      for (let i = 0; i < count; i++) {
        if (!grant.levelDie) {
          const printed = knownLevel(grant.level);
          if (printed != null) levels.push(gridLevel(printed));
        } else if (companionDie) {
          const total = await roll(companionDie);
          const banded = knownLevel(bracketRow(companionLevels.rows ?? [], total)?.level);
          if (banded != null) levels.push(bandLevel(banded, total, companionDie));
        }
      }
      results.push({
        kind: grant.kind,
        text: game.i18n.format(
          levels.length ? "ACKS-HENCHMEN.followers.companionsResult" : "ACKS-HENCHMEN.followers.companionsUnleveled",
          { count: shownCount, class: esc(grant.class ?? row.class), levels: levels.join(", ") },
        ),
      });
    } else {
      const apprenticeLevel = knownLevel(grant.level);
      results.push({
        kind: grant.kind,
        text: game.i18n.format(
          apprenticeLevel == null ? "ACKS-HENCHMEN.followers.apprenticesUnleveled" : "ACKS-HENCHMEN.followers.apprenticesResult",
          { count: shownCount, level: apprenticeLevel == null ? null : gridLevel(apprenticeLevel) },
        ),
      });
    }
  }

  const loyaltyTable = getTable("followers", "followerLoyalty");
  const fanatic = loyaltyTable.fanatic.classes.includes(row.class);
  const loyaltyNote = fanatic
    ? game.i18n.localize("ACKS-HENCHMEN.followers.loyaltyFanatic")
    : game.i18n.localize("ACKS-HENCHMEN.followers.loyaltyDefault");

  const lines = results.map((r) => `<li>${r.text}</li>`).join("");
  void postToJudges({
    content: `<div class="acks-henchmen-card event-card"><header class="card-header"><h3>${game.i18n.format(
      "ACKS-HENCHMEN.followers.cardTitle",
      { name: esc(actor.name), class: esc(row.class) },
    )}</h3></header><div class="card-content"><ul>${lines}</ul><p class="hint">${loyaltyNote}</p><p class="hint">${game.i18n.localize(
      "ACKS-HENCHMEN.followers.slotNote",
    )}</p></div></div>`,
    speaker: ChatMessage.getSpeaker({ actor }),
  });
  ui.notifications.info(game.i18n.localize("ACKS-HENCHMEN.followers.rolled"));
}
