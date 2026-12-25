/**
 * The Revised Rulebook's table extraction for the `equipment` document that reads
 * the Movement Actions list (RR p. 294), what each step of putting one weapon
 * away and taking another out costs in actions, what a shot near a melee
 * costs (RR p. 116), a thrown flask's splash and scatter (RR p. 298), what an hour gives back of nonlethal damage (RR p. 301),
 * a kick's die and penalty (RR p. 305), a fall from a mount and the save against dropped bait (RR p. 308),
 * what a bag of caltrops does (RR p. 157), the cover a vehicle gives (RR pp. 151-152). Anchors only: an extraction holds the words around a
 * figure, never the figure; `scripts/equipment/switch-costs.mjs`,
 * `melee-shot.mjs`, `splash.mjs`, `nonlethal.mjs`, `caltrops.mjs` and `brawl.mjs` read what is stored. A file here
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
    pages: "RR 37, 116, 127, 143, 144, 145, 151, 152, 157, 294, 298, 301, 305, 306, 308",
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
      // Missile attacks near a melee, all four figures from the one proficiency
      // that bears on them; `equipment/melee-shot.mjs` applies them (RR p. 297).
      shotNearMelee: {
        shape: "proseValues",
        book: "rr",
        printedPage: 116,
        locate: "Precise Shooting",
        values: [
          { key: "engaged", findRe: "against\\s*engaged\\s*targets\\s*at\\s*a", take: "signed", span: 12 },
          { key: "coverIgnored", findRe: "also\\s*ignore\\s*up\\s*to", take: "int", span: 12 },
          { key: "eachRank", findRe: "opponents\\s*in\\s*melee\\s*is\\s*reduced\\s*by", take: "int", span: 12 },
          { key: "past", findRe: "with\\s*missile\\s*attacks\\s*and\\s*suffer\\s*a", take: "signed", span: 12 },
        ],
      },
      splashThrow: {
        shape: "proseValues",
        book: "rr",
        printedPage: 298,
        locate: "Missile Attacks with Burning Oil, Holy Water, and Torches",
        locateBare: true,
        values: [
          { key: "splash", findRe: "save\\s*fails\\s*,\\s*the\\s*combatant\\s*suffers", take: "dice", span: 12 },
          { key: "radiusFt", findRe: "splash\\s*damage\\s*to\\s*all\\s*targets\\s*within", take: "int", span: 8 },
          { key: "engaged", findRe: "splash\\s*damage\\s*and\\s*scatter\\s*\\.\\s*the\\s*attack\\s*throw\\s*suffers\\s*a", take: "signed", span: 8 },
          { key: "short", findRe: "at\\s*short\\s*range\\s*,\\s*the\\s*oil\\s*flask\\s*lands", take: "dice", span: 10 },
          { key: "medium", findRe: "at\\s*medium\\s*range\\s*,\\s*it\\s*lands", take: "dice", span: 10 },
          { key: "long", findRe: "at\\s*long\\s*range\\s*,\\s*it\\s*lands", take: "dice", span: 10 },
        ],
      },
      brokenShaft: {
        shape: "proseValues",
        book: "rr",
        printedPage: 127,
        locate: "breaks its shaft",
        values: [
          { key: "repairGp", findRe: "breaks\\s*its\\s*shaft\\s*\\.\\s*it\\s*costs", take: "int", span: 8 },
          { key: "attack", findRe: "weapon\\s*can\\s*be\\s*used\\s*as\\s*an\\s*off\\s*-\\s*balance", take: "signed", span: 8 },
        ],
      },
      maneuverClamber: {
        shape: "proseValues",
        book: "rr",
        printedPage: 305,
        locate: "A combatant can attempt to clamber",
        values: [{ key: "clamber", findRe: "to\\s*clamber\\s*onto\\s*a\\s*creature\\s*,\\s*a\\s*combatant\\s*must\\s*succeed", take: "signed", span: 60 }],
      },
      // The share of a sweep's targets that must fall before a cleave.
      sweepCleave: {
        shape: "proseValues",
        book: "rr",
        printedPage: 306,
        locate: "A combatant can make a sweep attack",
        values: [{ key: "share", findRe: "successfully\\s*fells\\s*more\\s*than", take: "fractionWord", span: 14 }],
      },
      // The share of its combat speed a combatant withdraws at.
      withdrawal: {
        shape: "proseValues",
        book: "rr",
        printedPage: 294,
        locate: "Withdraw: Move away",
        values: [{ key: "share", findRe: "away\\s*from\\s*engaging\\s*enemies\\s*at\\s*up\\s*to", take: "fractionWord", span: 14 }],
      },
      mountedFall: {
        shape: "proseValues",
        book: "rr",
        printedPage: 308,
        locate: "Combatants knocked off a mount",
        locateBare: true,
        values: [{ key: "damage", findRe: "off\\s*a\\s*mount\\s*are\\s*dismounted\\s*,\\s*knocked\\s*prone\\s*,\\s*and\\s*suffer", take: "dice", span: 10 }],
      },
      forcedBack: {
        shape: "proseValues",
        book: "rr",
        printedPage: 306,
        locate: "dealt by the combatant. If this would push the opponent",
        locateBare: true,
        values: [
          { key: "damage", findRe: "the\\s*opponent\\s*is\\s*knocked\\s*down\\s*,\\s*taking", take: "dice", span: 10 },
          { key: "per", findRe: "taking\\s*\\S+\\s*\\S*\\s*damage\\s*per", take: "int", span: 8 },
        ],
      },
      droppedBait: {
        shape: "proseValues",
        book: "rr",
        printedPage: 308,
        locate: "If the monsters enjoy treasure",
        locateBare: true,
        values: [{ key: "save", findRe: "enjoy\\s*treasure\\s*,\\s*they\\s*must\\s*make\\s*a\\s*paralysis\\s*saving\\s*throw\\s*at", take: "signed", span: 8 }],
      },
      caltrops: {
        shape: "proseValues",
        book: "rr",
        printedPage: 157,
        locate: "A typical caltrop has",
        locateBare: true,
        values: [
          { key: "safeShare", findRe: "creatures\\s*moving\\s*at", take: "fractionWord", span: 12 },
          { key: "target", findRe: "must\\s*succeed\\s*on\\s*a\\s*proficiency\\s*throw\\s*of", take: "int", span: 8 },
          { key: "mountThrows", findRe: "mounts\\s*must\\s*throw", take: "times", span: 10 },
          { key: "extraBag", findRe: "scattered\\s*across\\s*the\\s*area\\s*,\\s*there\\s*is\\s*a", take: "signed", span: 8 },
          { key: "combat", findRe: "stepping\\s*on\\s*a\\s*caltrop\\s*deals", take: "int", span: 8 },
          { key: "running", findRe: "damage\\s*at\\s*combat\\s*speed\\s*or", take: "dice", span: 10 },
          { key: "fall", findRe: "or\\s*be\\s*thrown\\s*,\\s*suffering", take: "dice", span: 10 },
        ],
      },
      // What a vehicle gives those riding in it (RR pp. 151-152), a block for each kind that states one.
      vehicleCover: {
        shape: "proseValues",
        book: "rr",
        printedPage: 152,
        valueBlocks: [
          {
            id: "heavyChariot",
            printedPage: 151,
            locate: "The armored cab provides its",
            values: [
              { key: "ac", findRe: "armored\\s*cab\\s*provides\\s*its\\s*occupants\\s*with\\s*a", take: "signed", span: 8 },
            ],
          },
          {
            id: "mediumChariot",
            printedPage: 152,
            locate: "sturdily-built cab provides its",
            values: [
              { key: "ac", findRe: "sturdily-\\s*built\\s*cab\\s*provides\\s*its\\s*occupants\\s*with\\s*a", take: "signed", span: 8 },
            ],
          },
          {
            id: "howdahColossal",
            printedPage: 152,
            locate: "Colossal howdah are",
            values: [
              { key: "ac", findRe: "•\\s*colossal\\s*howdah[^•]*?the\\s*occupants\\s*gain\\s*a", take: "signed", span: 8 },
              { key: "blast", findRe: "•\\s*colossal\\s*howdah[^•]*?the\\s*occupants\\s*gain\\s*a\\s*\\S+\\s*ac\\s*bonus\\s*and\\s*a", take: "signed", span: 8 },
            ],
          },
          {
            id: "howdahGigantic",
            printedPage: 152,
            locate: "Colossal howdah are",
            values: [
              { key: "ac", findRe: "•\\s*gigantic\\s*howdah[^•]*?the\\s*occupants\\s*gain\\s*a", take: "signed", span: 8 },
              { key: "blast", findRe: "•\\s*gigantic\\s*howdah[^•]*?the\\s*occupants\\s*gain\\s*a\\s*\\S+\\s*ac\\s*bonus\\s*and\\s*a", take: "signed", span: 8 },
            ],
          },
          {
            id: "howdahHuge",
            printedPage: 152,
            locate: "Colossal howdah are",
            values: [
              { key: "ac", findRe: "•\\s*huge\\s*howdah[^•]*?the\\s*occupants\\s*gain\\s*a", take: "signed", span: 8 },
              { key: "blast", findRe: "•\\s*huge\\s*howdah[^•]*?the\\s*occupants\\s*gain\\s*a\\s*\\S+\\s*ac\\s*bonus\\s*and\\s*a", take: "signed", span: 8 },
            ],
          },
          {
            id: "mediumPalanquin",
            printedPage: 152,
            locate: "A medium palanquin is a",
            values: [
              { key: "ac", findRe: "the\\s*cabin\\s*provides\\s*its\\s*occupants\\s*with\\s*a", take: "signed", span: 8 },
            ],
          },
        ],
      },
      brawlingKick: {
        shape: "proseValues",
        book: "rr",
        printedPage: 305,
        locate: "This is called brawling",
        values: [
          { key: "die", findRe: "with\\s*a\\s*punch\\s*,\\s*or", take: "dice", span: 12 },
          { key: "attack", findRe: "kicks\\s*are\\s*rolled\\s*at\\s*a", take: "signed", span: 12 },
        ],
      },
      // The figure of each healing herb that heals or helps a throw, for `transforms/herbs.mjs`.
      herbFigures: {
        shape: "proseValues",
        book: "rr",
        printedPage: 143,
        locate: "Herb, Aloe",
        values: [
          { key: "aloe", findRe: "is\\s*a\\s*healing\\s*herb\\s*used\\s*to\\s*treat\\s*burns[\\s\\S]{0,260}?patient\\s*is\\s*healed", take: "dice", span: 12 },
          { key: "birthwort", findRe: "snakeroot[\\s\\S]{0,320}?it\\s*provides\\s*a", take: "signed", span: 8 },
          { key: "comfrey", findRe: "knitbone[\\s\\S]{0,260}?this\\s*heals", take: "dice", span: 12 },
          { key: "goldenrod", findRe: "goldenrod\\s*is\\s*a[\\s\\S]{0,320}?it\\s*provides\\s*a", take: "signed", span: 8 },
          { key: "woundwort", findRe: "heal-\\s*all[\\s\\S]{0,320}?it\\s*provides\\s*a", take: "signed", span: 8 },
        ],
      },
      // The save a lycanthrope struck with wolfsbane makes, for `transforms/gear-aids.mjs`.
      wolfsbaneSave: {
        shape: "proseValues",
        book: "rr",
        printedPage: 143,
        locate: "Herb, Wolfsbane:",
        column: { xMin: 325, xMax: 592 },
        values: [{ key: "save", findRe: "lycanthrope\\s*fails\\s*an?\\s*([a-z]+)\\s*saving\\s*throw", group: 1, take: "phrase" }],
      },
      // How long a creature that was rebuked stays frightened, which the herb's victim does too.
      rebukedLength: {
        shape: "proseValues",
        book: "rr",
        printedPage: 37,
        locate: "Rebuked undead become",
        column: { xMin: 60, xMax: 318 },
        values: [{ key: "rounds", findRe: "rebuked\\s*undead\\s*become\\s*frightened\\s*for", take: "int", span: 12 }],
      },
      // What a holy book, a fine instrument and a surgical saw each add to a throw, and what aiming by a
      // mirror takes off an attack, for `transforms/gear-aids.mjs`.
      holyBookFigure: {
        shape: "proseValues",
        book: "rr",
        printedPage: 143,
        locate: "Holy Book:",
        column: { xMin: 325, xMax: 592 },
        values: [{ key: "holyBook", findRe: "relevant\\s*holy\\s*book\\s*grants\\s*a", take: "signed", span: 8 }],
      },
      handGearFigures: {
        shape: "proseValues",
        book: "rr",
        printedPage: 144,
        locate: "Musical Instrument:",
        column: { xMin: 295, xMax: 592 },
        values: [
          { key: "superior", findRe: "a\\s*superior\\s*instrument\\s*costs\\s*[\\d,]+\\s*gp\\s*and\\s*adds", take: "signed", span: 8 },
          { key: "masterpiece", findRe: "a\\s*masterpiece\\s*instrument\\s*costs\\s*[\\d,]+\\s*gp\\s*and\\s*adds", take: "signed", span: 8 },
          { key: "mirror", findRe: "to\\s*see\\s*his\\s*target\\s*suffers\\s*a", take: "signed", span: 8 },
        ],
      },
      sawFigures: {
        shape: "proseValues",
        book: "rr",
        printedPage: 145,
        locate: "Surgical Saw:",
        column: { xMin: 325, xMax: 592 },
        values: [
          { key: "small", findRe: "the\\s*bonus\\s*is\\s*([-+]\\s?\\d+)\\s*from\\s*a\\s*small\\s*saw", take: "signed", group: 1 },
          { key: "large", findRe: "from\\s*a\\s*small\\s*saw\\s*and\\s*([-+]\\s?\\d+)\\s*from\\s*a\\s*large", take: "signed", group: 1 },
        ],
      },
      nonlethalRecovery: {
        shape: "proseValues",
        book: "rr",
        printedPage: 301,
        locate: "Nonlethal Damage",
        values: [{ key: "perHour", findRe: "nonlethal\\s*damage\\s*recovers\\s*at\\s*a\\s*rate\\s*of", take: "int", span: 12 }],
      },
    },
  },
};
