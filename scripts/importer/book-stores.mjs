// @ts-check
/**
 * Where each book is sold, and the books the importer lists before it can read
 * them.
 *
 * Kept beside `books.mjs` and never inside it: a registry id promises that
 * connecting its PDF unlocks something, and a book here promises only a store
 * page. A title leaves `COMING` for the registry when its import is built.
 * Both lists hold addresses a reader is sent to; nothing is ever fetched.
 */

/** @typedef {{url: string, tip: string}} Store a store page, and the lang key that says what it opens */
/** @typedef {{id: string, label: string, publisher: string, store: Store|undefined}} ComingBook `store` is absent where no page is known, and the row draws no Buy here */
/** @typedef {(key: string, data?: Record<string, unknown>) => string} Localize */
/** @typedef {(text: unknown) => string} Escape */

const DRIVETHRU = "https://www.drivethrurpg.com/en";

/** @type {(path: string) => Store} */
const product = (path) => ({ url: `${DRIVETHRU}/product/${path}`, tip: "buyTip" });
/** @type {(path: string) => Store} */
const storefront = (path) => ({ url: `${DRIVETHRU}/publisher/${path}`, tip: "buyTipStorefront" });

const AUTARCH = storefront("4277/autarch");
const HARPOON = storefront("8632/Harpoon-Cannon-Gaming");
/** @type {Store} the store's own shelf of ACKS titles, for one sold there whose own page is not known */
const SHELF = { url: "https://legacy.drivethrurpg.com/browse.php?filters=1000229_0_0_0_0", tip: "buyTipShelf" };

/** @type {Readonly<Record<string, Store>>} a registry book's store, by book id */
export const STORES = Object.freeze({
  rr: product("500015/acks-ii-revised-rulebook"),
  jj: product("500046/acks-ii-judges-journal"),
  mm: product("500047/acks-ii-monstrous-manual"),
  tt: AUTARCH,
  bta: product("422931/by-this-axe-the-cyclopedia-of-dwarven-civilization"),
  ax1: product("156763/the-sinister-stone-of-sakkara"),
  ax2: AUTARCH,
  ax3: product("300824/capital-of-the-borderlands-revised-edition"),
  ax4: product("260886/ruined-city-of-cyfandir"),
  ax5: product("268206/eyrie-of-the-dread-eye"),
  ax6: product("317788/sepulcher-of-the-sorceress-queen"),
  le: product("197368/lairs-encounters"),
  axc: product("299276/axioms-compendium-1-8"),
  axc2: product("422743/axioms-compendium-volume-2-9-16"),
  cat: SHELF,
  pc: product("108830/acks-players-companion"),
  hfh: product("233226/heroic-fantasy-handbook"),
});

/** @type {(id: string, label: string, publisher: string, store?: Store) => ComingBook} */
const coming = (id, label, publisher, store) => ({ id, label, publisher, store });

/**
 * The books listed ahead of their import: Autarch's own, then third-party
 * titles whose own pages say they are for ACKS, by name.
 * @type {readonly ComingBook[]}
 */
export const COMING = Object.freeze([
  coming("domainsAtWar", "Domains at War", "Autarch", product("130961/acks-domains-at-war-the-complete-set")),
  coming("gunsOfWar", "Guns of War", "Autarch", AUTARCH),
  coming("auranPrimer", "Auran Empire Primer", "Autarch", product("197374/auran-empire-primer")),
  coming("kanahu", "Barbarian Conquerors of Kanahu", "Autarch", product("234726/barbarian-conquerors-of-kanahu")),
  coming("almanac", "Almanac of Unusual Magic", "Autarch", product("342469/aryxymarakis-almanac-of-unusual-magic")),
  coming("acksAndCrafts", "ACKS and Crafts", "Harpoon Cannon Gaming", HARPOON),
  coming("bookOfLairs", "Book of Lairs", "theskyfullofdust", product("154293/book-of-lairs")),
  coming("lairsDesolation", "Book of Lairs 6: Desolation", "theskyfullofdust", SHELF),
  coming("lairsAbandoned", "Book of Lairs: Abandoned Places", "theskyfullofdust", product("244968/book-of-lairs-abandoned-places")),
  coming("lairsDungeons", "Book of Lairs: Dungeons", "theskyfullofdust", product("294850/book-of-lairs-dungeons")),
  coming("lairsPeople", "Book of Lairs: People & Places", "theskyfullofdust", SHELF),
  coming("lairsUrban", "The Book of Lairs: Urban Encounters", "theskyfullofdust", product("192504/the-book-of-lairs-urban-encounters")),
  coming("burnAndPillage", "Burn and Pillage", "Bustenskiold Games"),
  coming("chippedSaucer", "Chipped Saucer", "Daniel Hicks", product("558966/chipped-saucer")),
  coming("gardenFlesh", "The Garden of Flesh and Blood", "", SHELF),
  coming("goldRush", "Gold Rush", "Bustenskiold Games", product("536259/gold-rush")),
  coming("hypogeanOracle", "The Hypogean Oracle", "Michael Strauss"),
  coming("lairYsmorg", "The Lair of Ysmorg", "Old School Jelly", SHELF),
  coming("twilightWaste", "Lands of the Twilight Waste", "Harpoon Cannon Gaming", HARPOON),
  coming("mischievousMonsters", "Mischievous Monsters", "theskyfullofdust", product("154149/mischievous-monsters")),
  coming("mulyadi", "Mulyadi the Conqueror", "Chubby Funster", storefront("3655/chubby-funster")),
  coming("musayyad", "Musayyad's Tomb", "Michael Strauss"),
  coming("orchidOubliette", "The Orchid Oubliette", "Michael and Brooke Strauss"),
  coming("powersOfTheMind", "Powers of the Mind", "Harpoon Cannon Gaming", HARPOON),
  coming("shuckedOyster", "The Shucked Oyster", "Black Lodge Games", product("497131/the-shucked-oyster")),
  coming("spitefulSprings", "Spiteful Springs", "Zathras Adventures"),
  coming("stormlord", "The Stormlord's Citadel", ""),
  coming("tidalTower", "Tidal Terror Tower", "Olle Skogren"),
  coming("tombAlchemist", "Tomb of the Alchemist", "Old School Jelly", { url: "https://oldschooljelly.itch.io/tomb-of-the-alchemist", tip: "buyTip" }),
  coming("twistedShadows", "Twisted Shadows: Compendium of the Dark Elves", "Contentronix", SHELF),
  coming("lairsIronGod", "Vale of the Iron God: the Third Book of Lairs", "theskyfullofdust", product("222911/vale-of-the-iron-god-the-third-book-of-lairs")),
  coming("gavardia", "Warlords of Gavardia", "Chubby Funster", product("467718/warlords-of-gavardia")),
  coming("spinefish", "The Wreck of the Spinefish", "Flooded Realms Adventure Press"),
]);

/**
 * The Buy here link to a store page, or nothing for a book with none known.
 *
 * @param {{store: Store|undefined, book: string, esc: Escape, L: Localize}} o
 * @returns {string}
 */
export function buyHtml({ store, book, esc, L }) {
  if (!store) return "";
  const site = new URL(store.url).hostname.replace("www.", "");
  const tip = L(store.tip, { book, site });
  return `<a href="${esc(store.url)}" target="_blank" rel="noopener noreferrer" class="acks-btn acks-btn--secondary acks-btn--sm" data-buy data-tooltip-text="${esc(tip)}" aria-label="${esc(L("buyLabel", { book }))}">${esc(L("buyGo"))}</a>`;
}

/**
 * One row of a book whose import is not built: its Buy here link and an Import
 * button that cannot be pressed, under the Coming Soon stamp.
 *
 * @param {ComingBook} book
 * @param {{esc: Escape, L: Localize}} tools
 * @returns {string}
 */
function comingRowHtml(book, { esc, L }) {
  return `<div class="acks-extras-importer-reconnect-row" data-coming="${esc(book.id)}">
      <div class="acks-extras-importer-reconnect-head">
        <strong>${esc(book.label)}</strong>
        ${buyHtml({ store: book.store, book: book.label, esc, L })}
        <span class="acks-extras-importer-soon" data-tooltip-text="${esc(L("comingTip", { book: book.label }))}">
          <button type="button" class="acks-extras-importer-soon-import" disabled>${esc(L("comingImport"))}</button>
          <span class="acks-extras-importer-soon-stamp">${esc(L("comingStamp"))}</span>
        </span>
      </div>
      <p class="notes">${esc(book.publisher ? L("comingBy", { publisher: book.publisher }) : L("comingNote"))}</p>
    </div>`;
}

/**
 * The folded group of every book listed ahead of its import.
 *
 * @param {{esc: Escape, L: Localize}} tools
 * @returns {string}
 */
export const comingGroupHtml = ({ esc, L }) => `<details class="acks-extras-importer-book-group" data-coming-group>
      <summary><span data-tooltip-text="${esc(L("comingHeadTip"))}">${esc(L("comingHead", { count: COMING.length }))}</span></summary>
      ${COMING.map((book) => comingRowHtml(book, { esc, L })).join("")}
    </details>`;
