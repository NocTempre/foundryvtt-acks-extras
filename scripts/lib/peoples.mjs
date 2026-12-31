// @ts-check
/**
 * The peoples troops are raised from, for markets and domains alike: which there
 * are, which kinds of troops the pages list, in the pages' order (RR 429, 463),
 * and which people prevails where. Foundry-free, and no figure of a page's.
 */

/** @typedef {"human" | "dwarf" | "elf" | "kobold" | "goblin" | "orc" | "hobgoblin" | "gnoll" | "lizardman" | "bugbear" | "ogre"} People */

/** The peoples in the pages' order (RR 429, 463). */
export const PEOPLES = Object.freeze(/** @type {const} */ (["human", "dwarf", "elf", "kobold", "goblin", "orc", "hobgoblin", "gnoll", "lizardman", "bugbear", "ogre"]));

/** The people of a place that names none. */
export const HUMAN = "human";

/** The troop types in the order the mercenary tables list them (RR 429, 463). */
export const TROOP_ORDER = Object.freeze(["lightInfantry", "heavyInfantry", "slinger", "bowman", "compositeBowman", "crossbowman", "longbowman", "lightCavalry", "horseArcher", "mediumCavalry", "heavyCavalry", "cataphractCavalry", "camelArcher", "camelLancer", "warElephant", "mountedCrossbowman", "beastRider"]);

/** The peoples whose mercenaries all count as veterans and whose militia is trained (RR 430, 439). */
const DEMI_HUMANS = Object.freeze(["dwarf", "elf"]);

/** The people an underground vault or a woodland fastness belongs to (RR 354-355). */
const STRONGHOLDS = Object.freeze(/** @type {Record<string, string | undefined>} */ ({ vault: "dwarf", fastness: "elf" }));

/** @type {(word: unknown) => string} The people a word names, human for one that names none. */
export const peopleIn = (word) => PEOPLES.find((people) => people === word) ?? HUMAN;

/** @type {(kind: string | undefined) => string | undefined} Whose people an underground or woodland stronghold belongs to; none for any other kind of domain. */
export const strongholdPeople = (kind) => STRONGHOLDS[kind ?? ""];

/** @type {(people: unknown) => boolean} */
export const isDemiHuman = (people) => DEMI_HUMANS.includes(/** @type {string} */ (people));

/** @type {(people: unknown) => boolean} Whether troops of this people are found only in Chaotic places (RR 427). */
export const isBeastman = (people) => peopleIn(people) !== HUMAN && !isDemiHuman(people);

/**
 * The people that prevails in a domain, whose troops it gives (RR 427): the one a hand chose, else its stronghold's.
 * @param {{people?: string, kind?: string} | null | undefined} land
 * @returns {string}
 */
export const peopleOfLand = (land) => (land?.people ? peopleIn(land.people) : peopleIn(strongholdPeople(land?.kind)));

/**
 * The people that prevails in a settlement (RR 427): the one a hand chose for it, else that of the domain it lies in.
 * @param {{people?: string, place?: object} | null | undefined} market `place` is the settlement itself
 * @param {{at: (place: object) => {people: string} | null} | null} domains what answers for a place's domain, null where nothing does
 * @returns {string}
 */
export const peopleOfMarket = (market, domains) => (market?.people ? peopleIn(market.people) : peopleIn(market?.place && domains?.at(market.place)?.people));

/** @type {(people: string) => {people?: string}} What a stack or a row keeps of its people: nothing for a human one, as those from before peoples were kept. */
export const peopleKept = (people) => (peopleIn(people) === HUMAN ? {} : { people });
