/**
 * The Judges Journal's table recipes for the `formation` and `weather`
 * documents that the shared recipes do not hold. Anchors only: every figure is
 * read from the Judge's own copy at import (docs/importer/RECIPES.md), and
 * `formation-binding.mjs` and `weather-binding.mjs` assemble them. A file here
 * never imports another book's folder or `table-recipes.mjs`.
 */

/** The Judges Journal's contribution for both documents, `{docId: {pages?, tables}}`. */
export const tableRecipes = {
  formation: {
    pages: "JJ 238",
    tables: {
      // JJ ch. 8 Crude Traps (JJ 238): what a crude trap is worth to a finder, a
      // remover, an attack it makes and a save it grants. Finding and removing
      // share one figure in one clause, so one window answers for both.
      crudeTrapProse: {
        shape: "proseValues",
        printedPage: 238,
        locate: "Crude Traps",
        column: { xMin: 40, xMax: 592 },
        values: [
          { key: "findRemove", find: "characters gain a", take: "window", span: 14 },
          { key: "attack", find: "it attacks with a", take: "window", span: 14 },
          { key: "save", find: "target saves with a", take: "window", span: 14 },
        ],
      },
    },
  },
  weather: {
    tables: {
      // The optional weather-fronts rule (JJ 39): one window opened on its
      // label, from which the binding reads how far a day's result drifts and
      // which unmodified results it leaves alone.
      frontsProse: {
        shape: "proseValues",
        printedPage: 39,
        locate: "Weather Fronts",
        values: [
          { key: "rule", find: "weather fronts:", take: "window", span: 200 },
        ],
      },
    },
  },
};
