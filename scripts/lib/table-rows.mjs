// @ts-check
/* global document, foundry, fromUuid, game */
/**
 * A socketed table and which of its rows one use reads (`table-walk.mjs`): the
 * socket with its "No roll" choice, the window where a Judge assigns the rows,
 * and the walk on Foundry's own documents. What is assigned belongs to the
 * holder of the socket; no table is written to.
 */
import { MODULE_ID } from "./constants.mjs";
import { drawSocket, isRollTable, socketView } from "./document-socket.mjs";
import { notifyFault } from "./notify.mjs";
import { afterPress } from "./press-safe-change.mjs";
import { drawQuietly } from "./roll-audience.mjs";
import { assignmentFor, BY_FIXED, BY_THROW, idOf, isTableLink, placedRows, placeValue, readSaved, rowsAt, rowText, startingRows, tablesReached, walkTable, withAssignment, writeSaved } from "./table-walk.mjs";
import { escape as esc, makeLoc } from "./util.mjs";

/** @typedef {import("./table-walk.mjs").WalkTable} WalkTable */
/** @typedef {import("./table-walk.mjs").WalkRow} WalkRow */
/** @typedef {import("./table-walk.mjs").Assignment} Assignment */
/** @typedef {import("./table-walk.mjs").Facts} Facts */
/** @typedef {import("./table-walk.mjs").Fault} Fault */
/** @typedef {{uuid: string, noRoll: boolean, rows: string}} TableChoice what a holder keeps: its table, whether nothing is rolled there, and its assignments as `writeSaved` writes them */

const LANG_PREFIX = "ACKS-LIB.tableRows";
const loc = makeLoc(LANG_PREFIX);
/** The socket's own key for "No roll", which no document stands for. */
const NO_ROLL = "noRoll";

/**
 * The document a uuid names, null where there is none or it can't be read.
 * @param {string} uuid
 * @returns {Promise<unknown>}
 */
export async function loadLinked(uuid) {
  try {
    return await fromUuid(/** @type {`RollTable.${string}`} */ (uuid));
  } catch (error) {
    console.warn(`${MODULE_ID} | ${uuid} could not be read`, error);
    return null;
  }
}

/**
 * Throw for one table's row alone, as Foundry throws: a table drawn without replacement marks the row it gave.
 * @param {WalkTable} table
 */
async function drawRow(table) {
  const { roll, results } = await drawQuietly(/** @type {RollTable} */ (/** @type {unknown} */ (table)), { recursive: false });
  return { total: /** @type {{total?: number}} */ (/** @type {unknown} */ (roll)).total ?? null, rows: /** @type {WalkRow[]} */ (/** @type {unknown} */ (results)), roll };
}

/**
 * Walk the table a holder names, by the holder's assignments.
 * @param {TableChoice} choice
 * @param {Facts} facts
 * @returns {Promise<import("./table-walk.mjs").Walk & {table: WalkTable | null}>} `table` is null, with a fault, where the holder's table is gone
 */
export async function walkChoice({ uuid, rows }, facts) {
  const table = /** @type {WalkTable | null} */ (await loadLinked(uuid));
  if (!table) return { table, steps: [], leaves: [], fault: { kind: "tableGone", table: "", uuid, data: {} } };
  return { table, ...(await walkTable(table, { saved: readSaved(rows), facts, load: loadLinked, draw: drawRow })) };
}

/** What stopped a walk, and what the Judge can do about it, in words. */
export const faultText = (/** @type {Fault} */ { kind, table, data }) => `${loc(`fault.${kind}`, { table, ...data })} ${loc("fault.byHand")}`;

/**
 * The steps of a walk as card rows: the table, how its row was picked, and the row.
 * @param {import("./table-walk.mjs").Step[]} steps
 * @param {Facts} facts
 */
export const stepRows = (steps, facts) => steps.map(({ table, by, value, total, rows }) => ({
  name: table.name,
  detail: by === BY_THROW ? loc("byThrow") : loc("byValue", { fact: facts[by]?.label ?? loc("fixed"), value }),
  total: total ?? "—",
  outcome: rows.map(rowText).join("; "),
  emphasis: /** @type {const} */ ("neutral"),
}));

/** Run what a press or a change does; an error is logged and told, and the window stays as it is. */
const guarded = (/** @type {() => unknown} */ act) => () => {
  Promise.resolve().then(act).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the table's rows could not be shown`, error);
    notifyFault("error", loc("broken"));
  });
};

/* ---------------------------------- the socket ---------------------------------- */

const worldTables = () => /** @type {{tables: {contents: {uuid: string, name: string, img: string | null}[]}}} */ (/** @type {unknown} */ (game)).tables.contents.map(({ uuid, name, img }) => ({ uuid, name, img }));

/** The line under what the socket holds. */
function captionOf(/** @type {TableChoice} */ { uuid, noRoll, rows }) {
  if (noRoll) return loc("noRollCaption");
  const { bad, rows: saved } = readSaved(rows);
  if (bad) return loc("badCaption");
  return saved.some(({ table }) => table === uuid) ? loc("assigned") : "";
}

/**
 * Draw the socket of a holder's table, its "No roll" choice and the button that
 * assigns its rows. `choice` is changed in place, and `changed` told after.
 * @param {HTMLElement} place
 * @param {TableChoice} choice
 * @param {{legend: string, empty: string, facts: Facts | null, changed: () => unknown}} use `empty` says what is used while the socket is empty; null `facts` leaves the rows button out
 * @returns {Promise<void>}
 */
export async function drawTableChoice(place, choice, use) {
  const socket = document.createElement("div");
  const held = choice.noRoll ? { uuid: NO_ROLL, name: loc("noRoll"), glyph: "fa-ban" } : { uuid: choice.uuid };
  const wrote = async () => {
    await drawTableChoice(place, choice, use);
    await use.changed();
  };
  await drawSocket(socket, socketView({ key: "tableChoice", legend: use.legend, icon: "fa-dice", ...held, caption: captionOf(choice), hint: use.empty, listed: true }), {
    takes: isRollTable,
    refusal: loc("refused"),
    choices: () => [{ uuid: NO_ROLL, name: loc("noRoll"), glyph: "fa-ban", caption: loc("noRollCaption") }, ...worldTables()],
    write: (uuid) => {
      choice.noRoll = uuid === NO_ROLL;
      choice.uuid = choice.noRoll ? "" : uuid;
      return wrote();
    },
  });
  place.replaceChildren(socket);
  const { facts } = use;
  if (!choice.uuid || !facts) return;
  place.append(rowsButton(async () => {
    const table = /** @type {WalkTable | null} */ (await loadLinked(choice.uuid));
    if (!table) {
      notifyFault("warn", faultText({ kind: "tableGone", table: "", uuid: choice.uuid, data: {} }));
      return;
    }
    const kept = await askRows(table, readSaved(choice.rows).rows, facts);
    if (!kept) return;
    choice.rows = writeSaved(kept);
    await wrote();
  }));
}

/**
 * Draw the socket over the form fields its choice is saved by: the fields are
 * hidden and written to, and the form's own Save keeps them.
 * @param {HTMLElement} place
 * @param {{uuid: HTMLInputElement, noRoll: HTMLInputElement, rows?: HTMLInputElement | null}} fields
 * @param {TableChoice} choice what the fields hold
 * @param {{legend: string, empty: string, facts: Facts | null}} use
 */
export function drawTableFields(place, { uuid, noRoll, rows = null }, choice, use) {
  const changed = () => {
    uuid.value = choice.uuid;
    noRoll.checked = choice.noRoll;
    if (rows) rows.value = choice.rows;
  };
  guarded(() => drawTableChoice(place, choice, { ...use, changed }))();
}

/** The small button that opens a table's rows. */
function rowsButton(/** @type {() => Promise<void>} */ press) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "acks-btn--sm";
  button.dataset["tableRows"] = "";
  button.append(loc("open"));
  button.addEventListener("click", guarded(press));
  return button;
}

/* ---------------------------------- the window ---------------------------------- */

const option = (/** @type {string} */ value, /** @type {string} */ label, on = false) => `<option value="${esc(value)}"${on ? " selected" : ""}>${esc(label)}</option>`;
const rangeText = (/** @type {WalkRow} */ { range = [] }) => [...new Set(range)].join("–");
const nameOf = (/** @type {WalkRow} */ row) => rowText(row) || loc("blankRow");
const rowLabel = (/** @type {WalkRow} */ row) => `${rangeText(row)}: ${nameOf(row)}`;
const group = (/** @type {string} */ label, /** @type {string} */ field, hint = "") => `<div class="form-group"><label>${esc(label)}</label><div class="form-fields">${field}</div>${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
const glyphButton = (/** @type {string} */ data, /** @type {string} */ glyph, /** @type {string} */ says) =>
  `<button type="button" class="acks-extras-ctl" ${data} aria-label="${esc(says)}" data-tooltip><i class="fa-solid ${glyph}" inert></i></button>`;
const missingTag = () => `<span class="acks-tag is-warn"><i class="fa-solid fa-triangle-exclamation" inert></i> ${esc(loc("missing"))}</span>`;

/** @typedef {import("./table-walk.mjs").FactValue} FactValue */
/** @typedef {import("./table-walk.mjs").Fact} Fact */
/** @typedef {{table: WalkTable, how: Assignment, facts: Facts, links: Map<string, WalkTable | null>, adding: string}} Shown what the window draws: `links` holds the tables the rows lead to, null for one that is gone, and `adding` the row whose list of values is open */

/** The values a row is used for, each with the button that takes it off. */
const valueTags = (/** @type {FactValue[]} */ values) =>
  values.map(({ key, label }) => `<span class="acks-tag" data-value="${esc(key)}">${esc(label)}${glyphButton("data-take-off", "fa-xmark", loc("takeOff", { value: label }))}</span>`).join("");

/**
 * The list a row takes a value from: those with no row first, then those another row has.
 * @param {ReturnType<typeof placedRows>} placed
 * @param {string} id the row's
 */
function addList({ rows, lost, open }, id) {
  const taken = [...rows.filter(({ row }) => idOf(row) !== id), ...lost].flatMap(({ values }) => values);
  const part = (/** @type {string} */ label, /** @type {FactValue[]} */ values) => (values.length > 0 ? `<optgroup label="${esc(label)}">${values.map(({ key, label: name }) => option(key, name)).join("")}</optgroup>` : "");
  return `<select data-add-value aria-label="${esc(loc("add"))}">${option("", loc("pick"), true)}${part(loc("noRowYet"), open)}${part(loc("elsewhere"), taken)}</select>`;
}

/** What a row says and the table it leads to, with the button that opens that table's own rows. */
function rowCell(/** @type {WalkRow} */ row, /** @type {Shown["links"]} */ links) {
  const link = row.documentUuid ?? "";
  const name = `<strong>${esc(nameOf(row))}</strong>`;
  if (!isTableLink(link)) return name;
  const next = links.get(link);
  if (!next) return `${name} ${missingTag()}<br>${esc(loc("leadsNowhere"))}`;
  return `${name}<br>${esc(loc("leadsTo", { table: next.name }))}&nbsp;${glyphButton(`data-lead="${esc(link)}"`, "fa-table-list", loc("openLead", { table: next.name }))}`;
}

/**
 * The values of a fact a table is assigned by: every one of a named fact, and of a numbered one those its rows or its assignments reach.
 * @param {WalkTable} table
 * @param {Assignment} how
 * @param {Fact} fact
 */
function shownValues(table, how, { value, values }) {
  if (values.some(({ key }) => !/^\d+$/u.test(key))) return values;
  const most = Math.max([...table.results].length, Number(value), ...(how.rows ?? []).map((row) => Number(row.value)));
  return values.filter(({ key }) => Number(key) <= most);
}

/** One case of what the rows do in play: the place's own value where it has a row, else the first that has one. */
function exampleOf(/** @type {ReturnType<typeof placedRows>} */ { rows }, /** @type {Fact} */ { when, value }, /** @type {Shown["links"]} */ links) {
  const used = rows.filter(({ values }) => values.length > 0);
  const at = used.find(({ values }) => values.some(({ key }) => key === value)) ?? used[0];
  if (!at) return loc("exampleNone");
  const shown = at.values.find(({ key }) => key === value) ?? at.values[0];
  const next = links.get(at.row.documentUuid ?? "");
  return loc(next ? "exampleLeads" : "example", { when, value: shown?.label ?? "", row: rowLabel(at.row), table: next?.name ?? "" });
}

/**
 * The table's rows. By a fact, each has the values it is used for; a lost row
 * keeps its values on a line of its own until they are put on another.
 * @param {Shown} shown
 * @param {ReturnType<typeof placedRows>} placed
 * @param {Fact | undefined} fact
 */
function rowsTable({ how, links, adding }, placed, fact) {
  const lines = placed.rows.map(({ row, values }) => {
    const id = idOf(row);
    const add = adding === id ? addList(placed, id) : glyphButton("data-add", "fa-plus", loc("addTo", { row: nameOf(row) }));
    const used = fact ? `<td><div class="acks-tag-group">${valueTags(values) || `<span>${esc(loc("unused"))}</span>`}${add}</div></td>` : "";
    return `<tr data-row="${esc(id)}"><td>${esc(rangeText(row))}</td><td>${rowCell(row, links)}</td>${used}</tr>`;
  });
  const lost = fact ? placed.lost.map(({ text, state, values }) => `<tr data-lost><td>${missingTag()}</td><td>${esc(loc(state, { row: text || loc("blankRow") }))}</td><td><div class="acks-tag-group">${valueTags(values)}</div></td></tr>`) : [];
  const head = fact ? `<th>${esc(loc("usedWhen", { when: fact.when }))}</th>` : "";
  return `<table class="acks-table acks-table--compact" data-by="${esc(how.by)}"><thead><tr><th>${esc(loc("roll"))}</th><th>${esc(loc("row"))}</th>${head}</tr></thead><tbody>${[...lost, ...lines].join("")}</tbody></table>`;
}

/**
 * The window's fields for one way of picking.
 * @param {Shown} shown
 */
function rowsHtml(shown) {
  const { table, how, facts, links } = shown;
  const by = [option(BY_THROW, loc("throw"), how.by === BY_THROW), option(BY_FIXED, loc("fixed"), how.by === BY_FIXED), ...Object.entries(facts).map(([key, { label }]) => option(key, label, how.by === key))];
  const head = group(loc("by"), `<select name="by">${by.join("")}</select>`);
  const fact = Object.hasOwn(facts, how.by) ? facts[how.by] : undefined;
  const placed = placedRows(table, how, fact ? shownValues(table, how, fact) : []);
  const rows = rowsTable(shown, placed, fact);
  if (fact) {
    const open = placed.open.map(({ label }) => `<span class="acks-tag acks-tag--ghost">${esc(label)}</span>`).join("");
    const left = open ? `<div class="acks-extras-table-rows__open"><p><strong>${esc(loc("noRowYet"))}.</strong> ${esc(loc("openMeans"))}</p><div class="acks-tag-group">${open}</div></div>` : "";
    return `<p data-example>${esc(exampleOf(placed, fact, links))}</p>${head}${rows}${left}`;
  }
  if (how.by !== BY_FIXED) return head + rows;
  const landed = rowsAt(table, how.fixed ?? 0).map(rowLabel).join("; ");
  return head + group(loc("number"), `<input type="number" step="1" name="fixed" value="${how.fixed ?? ""}">`, landed ? loc("landsOn", { row: landed }) : loc("landsNowhere")) + rows;
}

/**
 * How a table is read once another way of picking is chosen for it.
 * @param {WalkTable} table
 * @param {string} by
 * @param {Facts} facts
 * @returns {Assignment}
 */
function begun(table, by, facts) {
  const fact = facts[by];
  if (fact) return { table: table.uuid, by, rows: startingRows(table, fact) };
  return by === BY_FIXED ? { table: table.uuid, by, fixed: 1 } : { table: table.uuid, by: BY_THROW };
}

/** The tables a table's rows lead to, by link. */
async function linksOf(/** @type {WalkTable} */ table) {
  const links = [...new Set([...table.results].map((row) => row.documentUuid ?? "").filter(isTableLink))];
  return new Map(await Promise.all(links.map(async (link) => /** @type {[string, WalkTable | null]} */ ([link, /** @type {WalkTable | null} */ (await loadLinked(link))]))));
}

/**
 * Ask the Judge which rows of a table one use reads, and of the tables it leads to.
 * @param {WalkTable} table
 * @param {Assignment[]} saved
 * @param {Facts} facts
 * @returns {Promise<Assignment[] | null>} the whole new list, or null where the window was closed: nothing changed
 */
async function askRows(table, saved, facts) {
  let rows = saved;
  /** @type {Shown} */
  const shown = { table, how: assignmentFor(table, saved, facts), facts, links: await linksOf(table), adding: "" };
  /**
   * Change what is shown, draw it again, and give the keyboard back its place.
   * @param {HTMLElement} body
   * @param {Partial<Shown>} change
   * @param {string} at what takes the focus, as a selector
   */
  const redraw = (body, change, at) => {
    Object.assign(shown, { adding: "" }, change);
    draw(body);
    /** @type {HTMLElement | null} */ (body.querySelector(at))?.focus();
  };
  const draw = (/** @type {HTMLElement} */ body) => {
    body.replaceChildren(.../** @type {HTMLElement} */ (foundry.utils.parseHTML(`<div>${rowsHtml(shown)}</div>`)).childNodes);
  };
  const changed = (/** @type {HTMLElement} */ body, /** @type {HTMLInputElement | HTMLSelectElement} */ field, /** @type {ReturnType<typeof afterPress>} */ calm) => {
    const { name, value } = field;
    if (name === "by") redraw(body, { how: begun(table, value, facts) }, '[name="by"]');
    else if (name === "fixed") {
      // Taken at once, for the press that ended the typing; the rows are drawn once it is over.
      shown.how = { ...shown.how, fixed: Math.trunc(Number(value)) || 0 };
      calm(() => {
        redraw(body, {}, '[name="fixed"]');
      });
    } else if (value) {
      const id = field.closest("tr")?.dataset["row"] ?? "";
      redraw(body, { how: placeValue(table, shown.how, value, id) }, `[data-row="${CSS.escape(id)}"] [data-add]`);
    }
  };
  /** Take in what was set for a table the rows lead to, beside what other windows set meanwhile. */
  const lead = async (/** @type {WalkTable} */ next) => {
    const before = rows;
    const kept = await askRows(next, before, facts);
    const set = kept?.filter((one) => !before.includes(one)) ?? [];
    rows = set.reduce(withAssignment, rows);
  };
  const pressed = async (/** @type {HTMLElement} */ body, /** @type {HTMLElement} */ button) => {
    const { dataset } = button;
    const id = button.closest("tr")?.dataset["row"] ?? "";
    if ("takeOff" in dataset) {
      const value = /** @type {HTMLElement | null} */ (button.closest("[data-value]"))?.dataset["value"] ?? "";
      redraw(body, { how: placeValue(table, shown.how, value, "") }, id ? `[data-row="${CSS.escape(id)}"] [data-add]` : '[name="by"]');
    } else if ("add" in dataset) redraw(body, { adding: id }, "[data-add-value]");
    const next = shown.links.get(dataset["lead"] ?? "");
    if (next) await lead(next);
  };
  const answer = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--board"],
    window: { title: loc("title", { table: table.name }), icon: "fa-solid fa-table-list", resizable: true },
    content: `<div class="standard-form" data-table-rows-body></div><p class="hint">${esc(loc("hint"))}</p>`,
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ dialog) => {
      const body = /** @type {HTMLElement | null} */ (dialog.element.querySelector("[data-table-rows-body]"));
      if (!body) return;
      guarded(() => {
        draw(body);
      })();
      const calm = afterPress(body);
      body.addEventListener("change", ({ target }) => {
        guarded(() => {
          changed(body, /** @type {HTMLSelectElement} */ (target), calm);
        })();
      });
      body.addEventListener("click", ({ target }) => {
        const button = /** @type {HTMLElement} */ (target).closest("button");
        if (button) guarded(() => pressed(body, button))();
      });
    },
    ok: { label: loc("keep"), callback: () => ({ kept: withAssignment(rows, shown.how) }) },
  });
  return /** @type {{kept?: Assignment[]} | null} */ (answer)?.kept ?? null;
}

/**
 * List the tables a table leads to under one use.
 * @param {HTMLElement} place
 * @param {{table: WalkTable, saved: Assignment[], facts: Facts}} use
 */
export async function drawLeads(place, { table, saved, facts }) {
  const reached = (await tablesReached(table, { saved: { rows: saved, bad: false }, facts, load: loadLinked })).slice(1);
  if (reached.length === 0) return;
  const list = document.createElement("ul");
  list.className = "acks-extras-table-leads";
  for (const { table: next, by } of reached) {
    const line = document.createElement("li");
    const how = facts[by]?.label ?? loc(by === BY_FIXED ? "fixed" : "throw");
    line.append(`${next.name} (${how})`);
    list.append(line);
  }
  const heading = document.createElement("p");
  heading.className = "acks-extras-table-leads__head";
  heading.append(loc("leads"));
  place.replaceChildren(heading, list);
}
