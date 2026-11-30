/**
 * The Revised Rulebook's table extraction map for the `abilityVocab` document: the
 * example lists the four open-selection proficiencies print in their own
 * passages (RR ch. 3, Proficiencies). Anchors only: each extraction holds the
 * words that open its list, never an entry, and `ability-vocab-binding.mjs`
 * assembles the stored lists into the `acks.selectionVocab` document that
 * `lib/vocab.mjs` reads. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/**
 * The Revised Rulebook's contribution for `abilityVocab`, `{docId: {pages, tables}}`.
 * One table per family, each read with the `nounList` take, which splits a
 * comma list on its commas, "and" and "or", up to the extraction's `until`:
 *
 * - `artcraft` (RR p. 107) holds two parenthesised lists, a fine art's and a
 *   guild craft's, each cut at its closing bracket;
 * - `labor` (RR p. 113) and `profession` (RR p. 117) each hold one list after
 *   the words that introduce it, cut at its sentence's stop;
 * - `performance` (RR p. 116) holds the list of what a performer does, cut
 *   where the sentence goes on to say how well.
 */
export const abilitiesExtractions = {
  abilityVocab: {
    pages: "RR 107, 113, 116, 117",
    tables: {
      artcraft: {
        shape: "proseValues",
        printedPage: 107,
        locate: "guild craft",
        locateBare: true,
        values: [
          { key: "fineArt", findRe: "fine\\s*art\\s*\\(\\s*e\\.g\\.?,?", take: "nounList", until: "\\)", span: 200 },
          { key: "guildCraft", findRe: "guild\\s*craft\\s*\\(\\s*e\\.g\\.?,?", take: "nounList", until: "\\)", span: 300 },
        ],
      },
      labor: {
        shape: "proseValues",
        printedPage: 113,
        locate: "type of physical labor",
        locateBare: true,
        values: [{ key: "list", findRe: "physical\\s*labor,\\s*such\\s*as", take: "nounList", until: "\\.", span: 200 }],
      },
      performance: {
        shape: "proseValues",
        printedPage: 116,
        locate: "type of performance",
        locateBare: true,
        values: [{ key: "list", findRe: "performance\\s*\\(\\s*g\\s*\\)\\s*the\\s*character\\s*can", take: "nounList", until: "\\s+in\\s+a\\s+skilled", span: 200 }],
      },
      profession: {
        shape: "proseValues",
        printedPage: 117,
        locate: "civil profession",
        locateBare: true,
        values: [{ key: "list", findRe: "civil\\s*profession,\\s*such\\s*as", take: "nounList", until: "\\.", span: 250 }],
      },
    },
  },
};
