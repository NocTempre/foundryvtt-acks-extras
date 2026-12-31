// @ts-check
/**
 * Source registry: every PDF the streamer can read, with edition fingerprints,
 * and the picture files the importer takes beside them.
 * A PDF's fingerprint is page count plus metadata title, never a file hash (the
 * retailer watermarks each customer's copy, so bytes differ per person).
 * A picture file has no pages or title to read, and nothing drawn from its
 * bytes or pixels names it: `RASTERS` holds the pixel size each copy is
 * measured on, never an identity.
 *
 * A book id is a promise that connecting that PDF unlocks something; a book
 * that unlocks nothing is not registered.
 * See docs/importer/DECISIONS-through-v11.14.5.md, "Withdrawn surface".
 *
 * `line` names the series a book belongs to, and is what its imports are
 * shelved under: a book declaring one goes to that line's own compendia, and a
 * book declaring none goes to the ACKS ones. Only books from outside the ACKS
 * library carry it.
 *
 * `judge` marks a book whose own rows are the Judge's — an adventure, a
 * gazetteer, a supplement that prints a keyed place: every document its ids
 * name (its places, people, organisations, lists, maps, monsters and its
 * Adventure) is shelved where no player seat is shown them (`lineOf` in
 * `importing.mjs`). What such a book contributes to the library's own lists —
 * a class, a power, a proficiency — carries a `def.` id and files on its
 * line's OPEN shelf (`lineOfClaim`): the series' own for a book with a
 * `line`, the ACKS library's for one without; a mixed book is marked by its
 * Judge's half.
 *
 * `form` marks a fillable form rather than a book: nothing imports from it,
 * and connecting it unlocks the official-sheet export, which writes a character
 * into it. It is read through its fields, so a copy that is not the fillable
 * form is refused when opened, and its shelf journal is shared with every
 * player, whose exports read it too.
 *
 * `singlePage` marks a book sold in two layouts and read from the one whose page
 * is a single printed page: the other, two printed pages side by side, is
 * refused when opened, and a picked file named for it is told apart.
 *
 * `inProgress` names what of a book does not import in full yet, the whole
 * `"book"` or its `"scenarios"`: its row on the Books tab says so.
 *
 * `off` switches a book off: the module does not offer it, and what a world
 * already holds of it stays as it is. Taking the line out offers it again.
 *
 * `published` is the copyright year the registered printing carries on its
 * credits page, and `laterBook` orders by it first. Only the ACKS line carries
 * it: a pair never crosses lines.
 *
 * `seriesOrder` orders books whose years tie: the later number is the later
 * printing. Only the AX series carries it, as its own number, so a year tie
 * between two books that do not both carry one stays unordered.
 *
 * `supersedes` lists the books whose printing of an item this one's replaces,
 * where the year and the series cannot order the pair: `laterBook` answers the
 * book that names the other, whichever way round it is asked.
 */

/**
 * `printedOffset`: printed folio = PDF page - offset. Register pages and every
 * compiled instruction address the PDF page; `citeFor` applies the offset where
 * a page number is shown to a reader. Every book carries one.
 *
 * `chapters`: the printed folio each chapter or appendix opens on, for a
 * reference that names a chapter and no page.
 *
 * `REGISTRY` is every book this file knows, the answer to a question about an
 * id a world, a flag or a citation already holds. `BOOKS` names the books the
 * module offers.
 */
export const REGISTRY = {
  rr: {
    label: "ACKS II Revised Rulebook",
    short: "RR",
    published: 2024,
    pages: 553,
    titleRe: /Revised Rulebook/iu,
    printedOffset: 2,
    chapters: Object.freeze({ 1: 13, 2: 23, 3: 101, 4: 123, 5: 179, 6: 263, 7: 315, 8: 333, 9: 427, 10: 447, 11: 461, 12: 473, A: 487, B: 507 }),
  },
  jj: {
    label: "ACKS II Judges Journal",
    short: "JJ",
    published: 2024,
    pages: 489,
    titleRe: /Judges Journal/iu,
    printedOffset: 2,
    chapters: Object.freeze({ 1: 11, 2: 35, 3: 97, 4: 123, 5: 179, 6: 197, 7: 213, 8: 235, 9: 245, 10: 275, 11: 281, 12: 289, 13: 333, 14: 339, 15: 365, 16: 387 }),
    judge: true,
    inProgress: "scenarios",
  },
  bta: {
    label: "By This Axe: The Cyclopedia of Dwarven Civilization",
    short: "BTA",
    published: 2022,
    pages: 273,
    titleRe: /By This Axe/iu,
    printedOffset: 1,
    typography: {
      // The gap, in points, under which the compiler glues two runs into one cell.
      // One glue width cannot serve every book: this book's right-aligned XP
      // figures sit 6-8 from their Title neighbours, while its own intra-cell
      // fragments stay under 4 apart. At the default 6 the two columns fuse into
      // one cell and no data row matches the declared count.
      cellGap: 4,
    },
  },
  mm: {
    label: "ACKS II Monstrous Manual",
    short: "MM",
    published: 2024,
    pages: 441,
    titleRe: /Monstrous Manual/iu,
    printedOffset: 2,
    chapters: Object.freeze({ 1: 9, 2: 23, 3: 349, 4: 387, 5: 405 }),
  },
  tt: {
    label: "ACKS II Treasure Tome",
    short: "TT",
    published: 2024,
    pages: 346,
    titleRe: /Treasure Tome/iu,
    printedOffset: 2,
    supersedes: ["jj"],
  },
  // ACKS I adventures (AX line). Metadata titles are EMPTY in these printings,
  // so the fingerprint gates on page count alone; titleRe stays for printings
  // that do carry one, and must also match the stock download's filename as
  // `book-match.mjs` spaces it.
  ax1: {
    label: "AX1 The Sinister Stone of Sakkara",
    short: "AX1",
    published: 2015,
    seriesOrder: 1,
    pages: 80,
    titleRe: /Sinister Stone of Sakkara/iu,
    printedOffset: 1,
    judge: true,
  },
  ax2: {
    label: "AX2 Secrets of the Nethercity",
    short: "AX2",
    published: 2018,
    seriesOrder: 2,
    pages: 186,
    titleRe: /Secrets of the Nethercity/iu,
    printedOffset: 2,
    judge: true,
  },
  ax3: {
    label: "AX3 Capital of the Borderlands",
    short: "AX3",
    published: 2018,
    seriesOrder: 3,
    pages: 226,
    titleRe: /Capital of the Borderlands/iu,
    printedOffset: 2,
    judge: true,
  },
  ax4: {
    label: "AX4 Ruined City of Cyfandir",
    short: "AX4",
    published: 2018,
    seriesOrder: 4,
    pages: 30,
    titleRe: /Ruined City of Cyfandir/iu,
    printedOffset: 2,
    judge: true,
    inProgress: "book",
    off: true,
  },
  ax5: {
    label: "AX5 Eyrie of the Dread Eye",
    short: "AX5",
    published: 2018,
    seriesOrder: 5,
    pages: 59,
    // The stock filename welds and misspells the title ("EyrireDreadEye");
    // the pattern tolerates both it and the printed form.
    titleRe: /Eyri\w*\s*(?:of the\s*)?Dread\s*Eye/iu,
    printedOffset: 2,
    judge: true,
    inProgress: "book",
    off: true,
  },
  ax6: {
    label: "AX6 Sepulcher of the Sorceress-Queen",
    short: "AX6",
    published: 2018,
    seriesOrder: 6,
    pages: 58,
    titleRe: /Sepulcher of the Sorceress[\s-]*Queen/iu,
    printedOffset: 2,
    judge: true,
    inProgress: "book",
    off: true,
  },
  // An ACKS I supplement that prints keyed lairs and a plate for some of them.
  // Its printing carries no metadata title, so the count alone names
  // it; the pattern matches the stock filename. No `line`, as for the AX books.
  le: {
    label: "Lairs & Encounters",
    short: "LE",
    published: 2016,
    pages: 229,
    titleRe: /Lairs\s*(?:and|&)\s*Encounters/iu,
    printedOffset: 0,
    judge: true,
    inProgress: "book",
  },
  // An ACKS-compatible community title, authored. The printing carries no
  // metadata title, so the fingerprint gates on the page count; the pattern
  // matches the stock filename. Set in word-processor body type: `typography`
  // reads it on the engine's size ladder and puts back the five ligatures (ti,
  // tt, tf, tti, ft) its text layer encodes as Latin Extended-B letters, and the
  // Symbol-font bullet its lists use.
  cat: {
    label: "The OSR Catgirl: Nine Lives of Adventure",
    line: "The OSR Catgirl",
    short: "CAT",
    pages: 32,
    titleRe: /OSR\s*Catgirl/iu,
    judge: true,
    printedOffset: 4,
    typography: {
      bodyPt: 12,
      // Page points, not scaled: the baseline pitch of body type, the smallest
      // gap that opens a paragraph, and the y above which nothing is body.
      leading: 18,
      paraGap: 22,
      bodyTop: 40,
      // A stat label sits on the first line of its value, never centred on it.
      wrapAlign: "top",
      glyphs: { "\u{19F}": "ti", "\u{1A9}": "tt", "\u{19E}": "tf", "\u{1AB}": "tti", "\u{14C}": "ft", "\u{F0B7}": "\u{2022}" },
      ligatureRuns: true,
      labelColon: true,
    },
  },
  // An ACKS II community class, five pages in word-processor type with a text
  // layer. The printing carries no metadata title and shares its page count with
  // the character sheet, so neither is named by count alone (`identifyBook`); the
  // pattern matches the stock filename, which names it. No `line` and not a
  // Judge's book: its class and powers file on the ACKS shelves.
  dtc: {
    label: "Dwarven Trader",
    short: "DTC",
    pages: 5,
    titleRe: /Dwarven\s*Trader/iu,
    printedOffset: 0,
    // The level table sets each experience figure and its title in one text
    // object (`figureRuns` splits it); a gap of two points glues nothing else.
    typography: { figureRuns: true, cellGap: 2 },
  },
  // Its metadata title is a working one, so the pattern takes that and the filename's; the
  // spreads layout is refused by its name and its page's shape (`singlePage`). Page 18 is a whole placeholder page.
  oys: {
    label: "The Shucked Oyster",
    line: "The Shucked Oyster",
    short: "OYS",
    pages: 274,
    titleRe: /^(?!.*Spreads).*(?:Shucked|Fixing\s*the)\s*Oyster/iu,
    judge: true,
    singlePage: true,
    printedOffset: 9,
    typography: { bodyPt: 11, labelColon: true, splitDigits: { endings: ["st", "nd", "rd", "th"] }, strays: { page: 18, keys: ["16a95ah", "1870pat", "1ec1j66"] } },
  },
  // The conversion instrument. The metadata title carries a misspelling of
  // "Compatibility", so the regex gates on the stem both spellings share.
  scg: {
    label: "ACKS II System Compatibility Guide",
    short: "SCG",
    published: 2024,
    pages: 12,
    titleRe: /System Compat/iu,
    printedOffset: 4,
  },
  // Both printings (colour and monochrome) carry no metadata title and the
  // same count; the stock filename carries the title.
  sheet: {
    label: "ACKS II Character Sheet",
    short: "SHEET",
    pages: 5,
    titleRe: /Character\s*Sheet/iu,
    printedOffset: 0,
    form: true,
  },
  // The AXIOMS compendium of issues 1-8, registered as one book: one PDF, one
  // fingerprint, one folio offset. The printing carries no metadata title, so
  // the count alone names it; the regex matches the stock filename. It unlocks
  // the beastman leader tables (`monsters` registry document). One copyright
  // year cannot order its issues against each other. The pattern refuses the
  // second volume's title and filename, which `axc2` answers for.
  axc: {
    label: "AXIOMS Compendium, Issues 1-8",
    short: "AXC",
    published: 2018,
    pages: 266,
    titleRe: /Axioms\s*Compendium(?!\s*Vol(?:ume|\.)?\s*2)/iu,
    printedOffset: 2,
  },
  // The AXIOMS compendium of issues 9-16, registered as one book the same way.
  // Its printing carries a metadata title naming the volume, and the regex
  // matches it and the stock filename. It unlocks the world calendar
  // (`calendar` registry document).
  axc2: {
    label: "AXIOMS Compendium, Issues 9-16",
    short: "AXC2",
    published: 2023,
    pages: 162,
    titleRe: /Axioms\s*Compendium\s*Vol(?:ume|\.)?\s*2/iu,
    printedOffset: 2,
  },
  // Two ACKS I supplements read for the classes they print. Neither printing
  // carries a metadata title, so the count alone names each; the patterns match
  // the stock filenames. The PDF page is the printed folio.
  pc: {
    label: "ACKS Player's Companion",
    short: "PC",
    published: 2012,
    pages: 159,
    titleRe: /Player.?s\s*Companion/iu,
    printedOffset: 0,
  },
  hfh: {
    label: "Heroic Fantasy Handbook",
    short: "HFH",
    published: 2017,
    pages: 221,
    titleRe: /Heroic\s*Fantasy\s*Handbook/iu,
    printedOffset: 0,
  },
  // An article sold as one loose PDF. It prints no footer.
  vop: {
    label: "Vagaries of Peace",
    short: "VOP",
    pages: 9,
    titleRe: /Vagaries\s*of\s*Peace/iu,
    printedOffset: 0,
    judge: true,
    typography: { footless: true },
  },
  // An article sold as one loose PDF. It prints no footer.
  sks: {
    label: "Skirmish Scale in ACKS II",
    short: "SKS",
    pages: 9,
    titleRe: /Skirmish\s*Scale/iu,
    printedOffset: 0,
    typography: { footless: true },
  },
  // The loose pages of the Judge's screen, landscape and with no printed folio: a page is
  // cited by the file's own label, which counts from the page after the cover. It prints no footer, and its tables run to the trim.
  jsi: {
    label: "ACKS II Judges Screen Inserts",
    short: "JSI",
    published: 2024,
    pages: 24,
    titleRe: /Judge.?s\s*Screen/iu,
    printedOffset: 1,
    judge: true,
    // A damage icon reads as its word; the space keeps it from being fused to its neighbours as a ligature is.
    typography: { footless: true, glyphs: { "\u{E902}": "bludgeoning ", "\u{E906}": "fire ", "\u{E90B}": "piercing " } },
  },
};

/**
 * The books the module offers: `REGISTRY` without the books switched `off`,
 * whose ids `REGISTRY` still answers for. Enumerations that
 * offer, connect or import a book read this; a fact about an id already held by
 * a world, a flag or a citation reads `REGISTRY`.
 */
export const BOOKS = /** @type {Partial<typeof REGISTRY>} */ (Object.fromEntries(Object.entries(REGISTRY).filter(([, book]) => !("off" in book))));

/** The source id a web post's staging records are keyed by. */
export const ARB_SOURCE = "arb";
