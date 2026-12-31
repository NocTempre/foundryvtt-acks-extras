// @ts-check
/* global game, CONST */
/**
 * The people a row of an encounter table brings, written under its text as links a
 * Judge can edit: a count and the creature, or a table of its own for a die the page
 * throws for who it is. The encounter's card offers whoever the links name
 * (`formation/creature-link.mjs`).
 */
import { noteBlank } from "../blank-reads.mjs";
import { LANG_PREFIX } from "../constants.mjs";
import { escape as esc } from "../../lib/util.mjs";
import { rowBrings } from "../transforms/encounter-people.mjs";
import { makeTable } from "./games.mjs";
import { creatureOf } from "./family-members.mjs";

/** @typedef {import("../transforms/encounter-people.mjs").Brought} Brought */
/** @typedef {{uuid: string, name: string, type?: string}} Linked */
/** @typedef {{id: string, bookId: string, cite: string, name: string, group: string, tableOf: (id: string) => Promise<Linked|null>}} From the table the row stands in */

/** @type {(part: string, data: Record<string, string>) => string} */
const said = (part, data) => game.i18n.format(`${LANG_PREFIX}.ui.${part}`, data);

/**
 * People as counted links, "" for none. One person alone, and people the page gives no number of, are links with no count.
 * @param {Brought[]} people
 * @param {From} from
 */
async function linksTo(people, from) {
  /** @type {string[]} */
  const links = [];
  for (const one of people) {
    const actor = /** @type {Linked|null} */ (await creatureOf(one.ref));
    if (!actor) {
      noteBlank(from.id, `${one.ref} is nobody this world holds, left off its row`);
      continue;
    }
    const count = one.formula || (one.quantity === 1 && actor.type === "character" ? "" : `${one.quantity ?? ""}`);
    links.push(`${count ? `${count} ` : ""}@UUID[${actor.uuid}]{${esc(actor.name)}}`);
  }
  return links.join(", ");
}

/**
 * What stands under each row that states its people, by section.
 * @param {Record<string, import("../transforms/encounter-people.mjs").RowPeople>|undefined} brings
 * @param {Map<string, string>} texts each row's text, by section
 * @param {From} from
 * @param {Record<string, string>} [counts] each row's cell in the column of numbers, by section
 * @returns {Promise<Map<string, string>>}
 */
export async function peopleUnder(brings, texts, from, counts = {}) {
  /** @type {Map<string, string>} */
  const under = new Map();
  for (const [section, stated] of Object.entries(brings ?? {})) {
    const { people, formula, outcomes, problems } = rowBrings(stated, texts.get(section) ?? "", counts[section]);
    for (const problem of problems) noteBlank(from.id, `${section}: ${problem}, left out`);
    const links = [await linksTo(people, from)];
    if (formula && outcomes.length > 0) {
      const results = [];
      for (const outcome of outcomes) {
        const who = await linksTo(outcome.people, from);
        const text = who ? said("tablePeople", { who }) : said("tableNobody", {});
        results.push({ type: CONST.TABLE_RESULT_TYPES.TEXT, text, range: [outcome.from, outcome.to] });
      }
      const name = said("tableWho", { table: from.name, row: section.slice(1) });
      const table = await makeTable(from.bookId, { id: `${from.id}.${section}`, name, cite: from.cite, group: from.group, formula }, results, from.tableOf);
      if (table) links.push(`@UUID[${table.uuid}]{${name}}`);
    }
    const who = links.filter(Boolean).join(", ");
    if (who) under.set(section, `<p>${said("tablePeople", { who })}</p>`);
  }
  return under;
}
