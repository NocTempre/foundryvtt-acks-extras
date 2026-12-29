// @ts-check
/** Which goods a character may know by trade. Foundry-free. */

/** Words in a craft or profession that make its master a likely judge of a good. Suggestions for the Judge, nothing more. */
const TRADES = Object.freeze({
  grainVegetables: "farm agricultur mill bak",
  salt: "salt",
  beerAle: "brew innkeep tavern",
  pottery: "pott ceramic",
  commonWood: "carpent lumber wood forest shipwright bowy",
  wineSpirits: "vint wine distill",
  oilsSauces: "cook chef oil",
  preservedFish: "fish",
  preservedMeat: "butcher hunt",
  glassware: "glass",
  rareWood: "carpent cabinet wood lute",
  commonMetal: "smith blacksmith metal min smelt",
  commonFurs: "fur tann trap leather",
  textiles: "weav textile tailor spin embroid",
  dyesPigments: "dye paint",
  botanicals: "herb apothec alchem garden botan",
  clothing: "tailor cobbl shoe cloth milliner",
  tools: "smith blacksmith tool lock",
  armorWeapons: "armor armour weapon smith blacksmith bowy fletch",
  monsterParts: "taxiderm monster",
  ivory: "ivory scrimshaw bone carv",
  rareFurs: "fur trap",
  spices: "spice apothec perfum",
  finePorcelain: "porcelain pott ceramic",
  preciousMetals: "gold silver jewel mint",
  silk: "silk weav tailor embroid",
  rareBooksArt: "book scribe illumin paint sculpt calligraph librar",
  semipreciousStones: "gem jewel lapid",
  gems: "gem jewel lapid",
});

/** The trade an Art/Craft or Profession proficiency names ("Art/Craft (weaving) 2" → "weaving"); "" for any other ability. */
function tradeNamed(/** @type {any} */ name) {
  const m = /^\s*(?:art\s*\/\s*craft|art|craft|profession|labou?r)\b(.*)$/iu.exec(String(name ?? ""));
  return m?.[1] ? m[1].replaceAll(/[()\d:]+/gu, " ").replaceAll(/\s+/gu, " ").trim().toLowerCase() : "";
}

/**
 * The goods a character may well be expert in, each with the proficiencies
 * that say so.
 * @param {{name: string, rank: number}[]} abilities
 * @param {{key: string, label: string}[]} catalog
 * @returns {Map<string, {name: string, rank: number}[]>}
 */
export function likelyExpertise(abilities, catalog) {
  const found = new Map();
  for (const ability of abilities) {
    const trade = tradeNamed(ability.name);
    if (!trade) continue;
    const words = trade.split(/[^a-z]+/u).filter(Boolean);
    for (const { key, label } of catalog) {
      const said = String(label).toLowerCase();
      const hit = trade.includes(said) || said.split(/[^a-z]+/u).some((w) => w.length > 3 && !["rare", "common", "fine", "precious"].includes(w) && words.includes(w))
        || (/** @type {Record<string, string>} */ (TRADES)[key] ?? "").split(" ").some((/** @type {any} */ stem) => stem && words.some((w) => w.startsWith(stem)));
      if (!hit) continue;
      const list = found.get(key) ?? [];
      if (list.every((/** @type {any} */ a) => !(a.name === ability.name))) list.push({ name: ability.name, rank: ability.rank });
      found.set(key, list);
    }
  }
  return found;
}
