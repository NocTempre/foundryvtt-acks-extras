/**
 * The Revised Rulebook's table extraction for the `equipment` document that reads
 * the Movement Actions list (RR p. 294): what each step of putting one weapon
 * away and taking another out costs in actions. Anchors only: the extraction holds
 * the opening words of the list entries and of one parenthetical, never a cost,
 * and `scripts/equipment/switch-costs.mjs` reads the stored ids. A file here
 * never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `equipment`, `{docId: {pages, tables}}`.
 * `weaponSwitch` answers an `ACCESS_COSTS` key (`action` | `free`) or nothing
 * for each of four steps, each read with the `actionCost` take. Three steps are
 * list entries, each anchored on its opening words and read from the list head
 * before it; the fourth is the parenthetical after the sheathing entry, read
 * from its own first clause. A `sheathe` key is read by no value: the page
 * states no cost for a bare sheathing, and a Judge's override of this table may
 * carry one.
 */
export const equipmentExtractions = {
  equipment: {
    pages: "RR 294",
    tables: {
      weaponSwitch: {
        shape: "proseValues",
        book: "rr",
        printedPage: 294,
        locate: "retrieve an item from",
        locateBare: true,
        values: [
          { key: "sheatheDraw", findRe: "sheathe\\s*a\\s*weapon", before: true, take: "actionCost", listHead: true, span: 1400 },
          { key: "pickUp", findRe: "pick\\s*an\\s*item", before: true, take: "actionCost", listHead: true, span: 1400 },
          { key: "readyShield", findRe: "ready\\s*or\\s*loosen", before: true, take: "actionCost", listHead: true, span: 1400 },
          { key: "drop", findRe: "\\(\\s*dropping", take: "actionCost", span: 160 },
        ],
      },
    },
  },
};
