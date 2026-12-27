// @ts-check
/**
 * Where the Judges Journal prints the builds of the rulebook's spells (JJ pp. 342-363), and what the module leaves as a
 * spell's own page has it. `transforms/build-reader.mjs` reads the builds from the Judge's copy; no build is stated here.
 */

/** The types whose charts have worked builds after them, each with the table their text is imported to (`<type>Builds`). */
export const BUILT_TYPES = Object.freeze(["blast", "death", "detection", "enchantment", "healing", "illusion", "movement", "protection", "summoning", "transmogrification", "wall"]);

/**
 * What a spell keeps as its own page has it, by the spell: effect rows by key, `effects` for all of them, or parts of the spell. Each is
 * a part the module reads better from the page's own rows than it composes from a build.
 * @type {Readonly<Record<string, readonly string[]>>}
 */
export const OWN_WORDS = Object.freeze({
  // The page's rows drive what the cast asks or picks.
  arrowsOfTheSun: ["effects", "target"],
  darkWhisper: ["affliction"],
  circleOfAgony: ["target"],
  deathlessMinion: ["creature"],
  dispelMagic: ["target", "extinguish"],
  forestEnchantment: ["save"],
  snakesToStaffs: ["target"],
  // A cast places one area and moves it as one.
  conflagration: ["target"],
  // Its page tells in full what crossing the winds and shooting through them does, so the build's two rows for them add nothing.
  circlingWinds: ["target", "duration", "save", "effect1Part2", "effect1Part3"],
  // The page's own figure or shape is what the cast uses.
  iceSheet: ["range"],
  rouseTheFallen: ["range"],
  illusoryFigment: ["range"],
  noiselessness: ["target"],
  slicingBlow: ["target", "blow"],
  callOfTheWolfPack: ["range", "creature"],
  vigor: ["attack"],
  telekinesis: ["duration"],
  // One row of the page already does all of the build's.
  holyPrayer: ["effects"],
  magicCarpet: ["effects"],
});
