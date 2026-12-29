// @ts-check
/**
 * Special treasure from the module's own hoards as goods a character can
 * carry. Foundry-free.
 *
 * The module deals a counted lot ("3 × crates of nails") as a card
 * that states a worth, and pays such a card out in coin. Here it becomes an
 * item: merchandise by the stone where its value is about the market's price
 * for that good, else a stack of what it says it is.
 */

/** Words in a lot's name and the good they are, the narrower ones first. */
const WORDS = [
  [/\bsilks?\b/u, "silk"], [/\bspices?\b/u, "spices"], [/\bporcelain\b/u, "finePorcelain"], [/\brare books?\b/u, "rareBooksArt"],
  [/\b(?:precious|rare) metals?\b/u, "preciousMetals"], [/\bivory\b/u, "ivory"], [/\brare (?:[a-z]+ )?furs?\b/u, "rareFurs"],
  [/\bfurs?\b/u, "commonFurs"], [/\brare woods?\b/u, "rareWood"], [/\b(?:hardwood|common woods?|logs)\b/u, "commonWood"],
  [/\bcommon metals?\b/u, "commonMetal"], [/\bpreserved fish\b/u, "preservedFish"], [/\bpreserved meats?\b/u, "preservedMeat"],
  [/\b(?:monster|antlers?|horns?|tusks?|troph(?:y|ies)|special components?)\b/u, "monsterParts"], [/\bglassware\b/u, "glassware"], [/\bpottery\b/u, "pottery"],
  [/\bgrains?\b/u, "grainVegetables"], [/\bsalt\b/u, "salt"], [/\bbeer\b/u, "beerAle"], [/\bwines?\b/u, "wineSpirits"], [/\boils?\b/u, "oilsSauces"],
  [/\btextiles?\b/u, "textiles"], [/\bdyes?\b/u, "dyesPigments"], [/\bherbs?\b/u, "botanicals"], [/\bclothing\b/u, "clothing"],
  [/\barmou?r and weapons?\b/u, "armorWeapons"], [/\btools\b/u, "tools"], [/\bsemi-?precious\b/u, "semipreciousStones"],
];

/** The trade good a lot's words name, or "". */
export const goodNamed = (/** @type {any} */ words) => WORDS.find(([re]) => /** @type {RegExp} */ (re).test(String(words ?? "").toLowerCase()))?.[1]?.toString() ?? "";

/** A card's label taken apart: "1,200 × feathers" is 1200 of "feathers". */
export function lotLabel(/** @type {any} */ label) {
  const m = /^(\d[\d.,\u{A0}\u{202F}' ]*)[×x] (.+)$/u.exec(String(label ?? "").trim());
  return m ? { count: Math.max(1, Number(m[1]?.replaceAll(/\D/gu, "")) || 1), noun: (m[2] ?? "").trim() } : { count: 1, noun: String(label ?? "").trim() };
}

const tidy = (/** @type {any} */ n) => Math.round(n * 1e6) / 1e6;
/** How far from the market's own price a lot may be worth and still trade as merchandise. */
const PRICE_SPAN = 2;

/**
 * What a lot becomes on its bearer: so many, each worth and weighing so much.
 * @param {{label: string, valueGp: number, weight6: number}} lot  the whole lot's worth and weight, in sixths of a stone
 * @param {(key: string) => {label: string, pricePerStoneGp: number} | null} goodFor
 */
export function stackOf({ label, valueGp, weight6 }, goodFor) {
  const { count, noun } = lotLabel(label);
  const key = goodNamed(noun);
  const good = key ? goodFor(key) : null;
  const stones = weight6 / 6;
  const ratio = good && stones > 0 ? valueGp / stones / (Number(good.pricePerStoneGp) || Infinity) : 0;
  if (ratio >= 1 / PRICE_SPAN && ratio <= PRICE_SPAN) {
    const quantity = Math.max(1, Math.round(stones));
    return { key, name: good?.label, quantity, cost: tidy(valueGp / quantity), weight6: 6 };
  }
  return { key: "", name: noun, quantity: count, cost: tidy(valueGp / count), weight6: tidy(weight6 / count) };
}
