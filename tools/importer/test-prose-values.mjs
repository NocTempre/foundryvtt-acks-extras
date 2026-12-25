/**
 * The `quantity` reading of a prose value: a figure with its floor and its
 * rate, in the one shape `lib/tables.mjs` `quantity` reads back.
 *
 * Every sentence below is INVENTED — no page is reproduced. What this pins is
 * the reading: a sign carried, a "+" after the figure read as a floor and one
 * before another figure read as arithmetic, "or more" read as a floor, and a
 * "per" always yielding a unit, so a rate is never counted once.
 *
 * Also the reading of a modifier list: the `signed` take, which reads only a
 * figure carrying its sign, and `label: true`, which lifts the row's own
 * wording from between the row edges either side of the anchor. And the
 * `num`, `rollFormula` and `fractionWord` takes.
 */
import { extractTable } from "../../scripts/importer/table-extract.mjs";
import { printKey } from "../../scripts/importer/printed-name.mjs";
import { boxesText } from "../../scripts/importer/prose-rows.mjs";
import { textHash } from "../../scripts/importer/text-spans.mjs";
import { quantity, scaleQuantity } from "../../scripts/lib/tables.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

/** One line per item, stacked down a single column. */
const page = (lines) => lines.map((str, i) => ({ x: 100, y: 100 + i * 12, str }));
const read = (lines, values) => extractTable(page(lines), { shape: "proseValues", column: { xMin: 20, xMax: 600 }, values });

const got = read(
  [
    "The raider gains +2 per banner, and more besides.",
    "A hold of 4+ towers is counted a fortress.",
    "If 7 or more packs gather, the valley empties.",
    "A lame mule suffers -3 to every march.",
    "The ferryman rolls 2 + 1 dice for the crossing.",
    "A guide asks 5 silver per long winding day of travel.",
  ],
  [
    { key: "banner", find: "gains", take: "quantity" },
    { key: "towers", find: "a hold of", take: "quantity" },
    { key: "packs", find: "if", take: "quantity" },
    { key: "lame", find: "suffers", take: "quantity" },
    { key: "ferry", find: "rolls", take: "quantity" },
    { key: "guide", find: "asks", take: "quantity" },
  ],
);

check("a rate carries its figure and its unit", got.banner?.value === 2 && got.banner.per === "banner" && !got.banner.atLeast);
check("a trailing + is a floor", got.towers?.value === 4 && got.towers.atLeast === true && !got.towers.per);
check("or more is a floor", got.packs?.value === 7 && got.packs.atLeast === true);
check("a minus sign is carried", got.lame?.value === -3 && !got.lame.atLeast && !got.lame.per);
check("a + before another figure is arithmetic, not a floor", got.ferry?.value === 2 && !got.ferry.atLeast);
check("a long unit is cut at three words, never dropped", got.guide?.value === 5 && got.guide.per === "long winding day");

// What the extractor writes is what the lib reads back.
check("the lib reads the stored shape back", quantity(got.towers)?.atLeast === true && quantity(got.lame)?.value === -3);
check("a rate scales by its count", scaleQuantity(got.banner, 3) === 6 && scaleQuantity(got.lame, 3) === -3);

const none = read(["Nothing here is counted."], [{ key: "x", find: "nothing", take: "quantity" }]);
check("a window with no figure yields no value", !("x" in none));

/* --- a modifier list: the signed figure of a row, and the row's own wording --- */

// A list that prints each figure AFTER its wording, behind a bullet. A symbol
// font's bullet arrives as a C1 control as readily as U+2022.
const after = read(
  [
    "When the kettle boils, apply these:",
    "\u{8D} The cook has burned 1/3 or more of the loaves -3",
    "\u{8D} The cook has burned 3/4 or more of the loaves -6",
    "• Guests outnumber chairs by 3:1 or more +4",
    "• The cellar is dry +0",
    "Afterwards the hall is swept.",
  ],
  [
    { key: "burn1", find: "of the loaves", occurrence: 1, take: "signed", span: 8, label: true },
    { key: "burn2", find: "of the loaves", occurrence: 2, take: "signed", span: 8, label: true },
    { key: "chairs", find: "guests outnumber chairs", take: "signed", span: 30, label: true },
    { key: "cellar", find: "the cellar is dry", take: "signed", span: 8, label: true },
  ],
);
check("a row's signed figure is read past the fraction it is worded with", after.burn1 === -3 && after.burn2 === -6);
check("a ratio in the wording is not the figure", after.chairs === 4);
check("a printed zero is a figure", after.cellar === 0);
check("a row's wording runs from its bullet to its figure, as printed", after.burn1Label === "The cook has burned 1/3 or more of the loaves");
check("the rungs of one ladder keep their own wording", after.burn2Label === "The cook has burned 3/4 or more of the loaves");
check("the wording keeps what follows the anchor", after.chairsLabel === "Guests outnumber chairs by 3:1 or more");

// A grid that prints each figure BEFORE its wording. Small caps split a row's
// first letter into its own lowercase run.
const before = read(
  ["+3 Baker alongside the apprentice at the oven", "+0 o ther bakers at the oven", "-2 t he apprentice alone at the oven"],
  [
    { key: "baker", find: "baker alongside", before: true, take: "signed", span: 10, label: true },
    { key: "others", find: "ther bakers", before: true, take: "signed", span: 10, label: true },
    { key: "alone", find: "he apprentice alone", before: true, take: "signed", span: 10, label: true },
  ],
);
check("a figure before its wording is the nearest one behind the anchor", before.baker === 3 && before.others === 0 && before.alone === -2);
check("the wording runs from its figure to the next row's", before.bakerLabel === "Baker alongside the apprentice at the oven");
check("a small-caps initial is rejoined and capitalized", before.othersLabel === "Other bakers at the oven");
check("the row that ends the page runs to the end of the text", before.aloneLabel === "The apprentice alone at the oven");

const bare = read(["The door is worth +5 to the knock."], [{ key: "door", find: "the door is worth", take: "signed", label: true }]);
check("a figure with no row edge before it keeps its value and takes no label", bare.door === 5 && !("doorLabel" in bare));

const unsigned = read(["The gate stands 7 high."], [{ key: "gate", find: "the gate stands", take: "signed" }]);
check("a bare number is not a signed figure", !("gate" in unsigned));

/* --- decimals, a die as Foundry rolls it, and a share in words --------------- */

const forms = read(
  [
    "The weaver keeps 7.25% of the bolt, and the dyer 1,250.5 coins over 0.4 of a season.",
    "Each spring the orchard throws 2d8! for its yield, and the hives 1d6.",
    "A wall at least two thirds its height holds; one at a quarter falls; at half it sags.",
  ],
  [
    { key: "keeps", find: "the weaver keeps", take: "num", span: 8 },
    { key: "dyer", find: "the dyer", take: "num", span: 10 },
    { key: "season", find: "coins over", take: "num", span: 5 },
    { key: "seasonBefore", find: "of a season", before: true, take: "num", span: 30 },
    { key: "orchard", find: "the orchard throws", take: "rollFormula", span: 6 },
    { key: "hives", find: "the hives", take: "rollFormula", span: 5 },
    { key: "orchardDice", find: "the orchard throws", take: "dice", span: 6 },
    { key: "holds", find: "at least", take: "fractionWord", span: 15 },
    { key: "falls", find: "one at", take: "fractionWord", span: 10 },
    { key: "sags", find: "falls; at", take: "fractionWord", span: 6 },
  ],
);
check("a decimal reads whole, with or without separators", forms.keeps === 7.25 && forms.dyer === 1250.5 && forms.season === 0.4);
check("a before-window decimal is the last figure behind the anchor", forms.seasonBefore === 0.4);
check("an exploding mark is Foundry's x; a plain die stays plain", forms.orchard === "2d8x" && forms.hives === "1d6");
check("dice still reads past the mark", forms.orchardDice === "2d8");
check("a share in words is its fraction", forms.holds === 2 / 3 && forms.falls === 0.25 && forms.sags === 0.5);

// The sizeList take: the size words of the clause, up to the word that ends it.
const sizes = read(
  [
    "A reaver striking with mini, little, or middling blades uses the quick form.",
    "A mason carrying tiny, small, or large tools and, separately, a huge anvil.",
    "A cook ladling a tiny spoon, a tiny spoon, and a medium spoon, then weapons of large size.",
    "A scribe uses neither.",
  ],
  [
    { key: "none", find: "a reaver striking with", take: "sizeList", span: 60 },
    { key: "mason", find: "a mason carrying", take: "sizeList", span: 60 },
    { key: "cook", find: "a cook ladling", take: "sizeList", span: 100 },
    { key: "scribe", find: "a scribe uses", take: "sizeList", span: 30 },
  ],
);
check("a clause naming no size reads nothing", sizes.none === undefined && sizes.scribe === undefined);
check("sizes read in order, a word outside the size vocabulary skipped", JSON.stringify(sizes.mason) === JSON.stringify(["tiny", "small", "large"]));
check("a size is listed once, and words after the list's end are not read", JSON.stringify(sizes.cook) === JSON.stringify(["tiny", "medium"]));

/* --- the nounList take: a comma list cut where the clause after it begins --- */

const nouns = read(
  [
    "A porter fetches a crate, hamper, or sack and stows it. (A runner fetching a wicker basket, lantern case, pouch, hook, or flask does not pause.)",
    "A hawker names a lone cart and nothing more.",
    "A clerk files the writs.",
  ],
  [
    { key: "stowed", find: "a porter fetches", take: "nounList", until: "\\s+and\\s+stows", span: 80 },
    { key: "unpausing", find: "a runner fetching", take: "nounList", until: "\\s+(?:does|do)\\s+not\\b", span: 100 },
    { key: "alone", find: "a hawker names", take: "nounList", until: "\\s+and\\s+nothing", span: 40 },
    { key: "uncut", find: "a clerk files", take: "nounList", span: 30 },
    { key: "absent", find: "a clerk burns", take: "nounList", span: 30 },
    { key: "uncutEnd", find: "a porter fetches", take: "nounList", until: "\s+and\s+sweeps", span: 80 },
  ],
);
check("a list reads in order, the leading article and the final 'or' dropped", JSON.stringify(nouns.stowed) === JSON.stringify(["crate", "hamper", "sack"]));
check("a list ends at its cut and keeps a two-word noun whole", JSON.stringify(nouns.unpausing) === JSON.stringify(["wicker basket", "lantern case", "pouch", "hook", "flask"]));
check("one noun is a list of one", JSON.stringify(nouns.alone) === JSON.stringify(["lone cart"]));
check("with no cut the window's words are read to its end", Array.isArray(nouns.uncut) && nouns.uncut[0] === "writs");
check("an anchor the page does not hold reads nothing", !("absent" in nouns));
check("a cut the window does not hold reads nothing, never the whole window", !("uncutEnd" in nouns));

/* --- a word named by its key: `findKey` finds it and `take: "anchor"` reads it as printed --- */

// The words are invented; the extraction holds only their keys, computed here.
const guild = read(
  [
    "In the marches the Quillwright guild, making up about 12% of folk, keeps the ledgers.",
    "Another 30% of folk are Tallowmen, and the Quillwright (see above) hold the largest share.",
  ],
  [
    { key: "firstWord", findKey: printKey("Quillwright"), take: "anchor" },
    { key: "secondWord", findKey: printKey("Quillwright"), occurrence: 2, take: "anchor" },
    { key: "otherWord", findKey: printKey("Tallowmen"), take: "anchor" },
    { key: "absentWord", findKey: printKey("Absentee"), take: "anchor" },
    { key: "pctAfterWord", findKey: printKey("Quillwright"), take: "pct", span: 40 },
    { key: "pctBeforeWord", findKey: printKey("Tallowmen"), before: true, take: "pct", span: 30 },
  ],
);
check("a word is found by its key and read as the page prints it", guild.firstWord === "Quillwright");
check("the next occurrence of the key is the next token that folds to it", guild.secondWord === "Quillwright");
check("another word, another key", guild.otherWord === "Tallowmen");
check("trailing punctuation is not part of the word", guild.otherWord === "Tallowmen" && !/[,.]/.test(guild.otherWord));
check("a key the page does not hold reads nothing", !("absentWord" in guild));
check("a key anchors a figure's window like a phrase does", guild.pctAfterWord === 12 && guild.pctBeforeWord === 30);
check("the word keeps the page's case", read(["the LONGHOUSE stands"], [{ key: "w", findKey: printKey("longhouse"), take: "anchor" }]).w === "LONGHOUSE");

/* --- `statedRows`: a paragraph a row, read by position --- */
{
  // Every word is invented. A row states where its paragraph is printed and where in it each value stands.
  const r = (str, x, y) => ({ str, x, y, w: str.length * 5, h: 9 });
  const page1 = [r("Wranglers:", 10, 100), r("Wranglers gain a +3 bonus and", 80, 100), r("roll 2 d5. Two kells ride marsh herons,", 10, 112), r("Tab", 597, 112), r("a tenth of dorns.", 10, 124)];
  const page2 = [r("Sub- chieftains carry 1,200 (see RR p. 77).", 10, 40)];
  const pages = [page1, page2];
  const box = { xMin: 0, xMax: 590, yMin: 95, yMax: 130 };
  const flow = boxesText(pages, [box]);
  /** @type {(kind: string, word: string, from?: string) => {as: string, at: number, to: number}} */
  const at = (kind, word, from = flow) => ({ as: kind, at: from.indexOf(word), to: from.indexOf(word) + word.length });
  const reads = {
    label: at("printed", "Wrangler"), bonus: at("int", "+3"), roll: at("dice", "2 d5"), pair: [at("count", "Two"), at("ordinal", "tenth")],
    rides: { pairs: [[at("slug", "kell"), at("word", "marsh herons")]] },
  };
  const first = { boxes: [box], hash: textHash(flow), reads, set: { from: "elsewhere" } };
  const later = boxesText(pages, [{ page: 1, xMin: 0, xMax: 590, yMin: 30, yMax: 50 }]);
  const second = { key: "named", boxes: [{ page: 1, xMin: 0, xMax: 590, yMin: 30, yMax: 50 }], hash: textHash(later), reads: { rank: at("role", "Sub- chieftains", later), load: at("int", "1,200", later), cite: at("cite", "RR p. 77", later) } };
  /** @type {(rows: object[]) => Record<string, object>} */
  const stated = (rows) => /** @type {Record<string, object>} */ (extractTable(page1, { shape: "statedRows", span: pages, rows, set: { book: "xx" } }));
  const both = stated([first, second]);
  check("a row is keyed by its label's slug or the key it states, in the order stated", Object.keys(both).join() === "wrangler,named");
  check("figures, dice, words and nested shapes read at their places, and what a row sets is merged in",
    JSON.stringify(both.wrangler) === JSON.stringify({ label: "Wrangler", bonus: 3, roll: "2d5", pair: [2, 10], rides: { kell: "marsh herons" }, from: "elsewhere", book: "xx" }));
  check("a rank split at a line end, a figure with its comma and a citation read off a later page",
    JSON.stringify(both.named) === '{"rank":"subChieftain","load":1200,"cite":"RR p.77","book":"xx"}');
  check("a run outside the box is not read", !flow.includes("Tab"));
  check("a paragraph of another printing is left out whole", Object.keys(stated([{ ...first, hash: "0" }, second])).join() === "named");
  check("a place that does not hold its kind leaves that field out and no other", !("bonus" in stated([{ ...first, reads: { ...reads, bonus: at("int", "gain") } }]).wrangler));
  check("a value with one part that does not read is left out whole", !("pair" in stated([{ ...first, reads: { ...reads, pair: [at("count", "Two"), at("count", "kells")] } }]).wrangler));
  check("a value block's one paragraph reads the same way, and nothing from another printing",
    extractTable(page1, { shape: "statedRow", row: first }).bonus === 3 && Object.keys(extractTable(page1, { shape: "statedRow", row: { ...first, hash: "0" } })).length === 0);

  // `group`: a phrase around a figure anchors it and the capture is the window.
  const cap = extractTable(page(["The ward is held for 12 turns by the guard."]), { shape: "proseValues", column: { xMin: 20, xMax: 600 }, values: [
    { key: "turns", findRe: "held for (\\d+) turns", group: 1, take: "int" },
    { key: "whole", findRe: "held for \\d+ turns", group: 0, take: "text" },
    { key: "none", findRe: "held for (\\d+) years", group: 1, take: "int" },
  ] });
  check("a capture group is the window the take reads, group 0 the whole match, no match nothing", cap.turns === 12 && cap.whole === "held for 12 turns" && !("none" in cap));
  const tk = (text, take, spec = {}) => extractTable(page([text]), { shape: "proseValues", column: { xMin: 20, xMax: 600 }, values: [{ key: "v", find: "", take, span: 400, ...spec }] }).v;
  check("an ordinal word reads", tk("on the third round", "ordinalWord") === 3);

  // `actionCost`: an ACCESS_COSTS id from an INVENTED list, or nothing.
  const list = read(
    [
      "Chores of the day: Action in Lieu of Movement: Do one small chore. The doer may:",
      "Polish a boot or a buckle.",
      "Wax a wand. (Dusting it first does not require an action in lieu of movement.)",
      "Tilt a helm.",
      "Action in Lieu of Attacking: Do one long chore. The doer may:",
      "Weigh a coin.",
    ],
    [
      { key: "polish", find: "polish a boot", before: true, take: "actionCost", listHead: true, span: 400 },
      { key: "tilt", find: "tilt a helm", before: true, take: "actionCost", listHead: true, span: 400 },
      { key: "weigh", find: "weigh a coin", before: true, take: "actionCost", listHead: true, span: 400 },
      { key: "noHead", find: "polish a boot", before: true, take: "actionCost", listHead: true, span: 30 },
      { key: "dust", findRe: "\\(\\s*dusting", take: "actionCost", span: 160 },
    ],
  );
  check("a list entry reads the movement head above it, past the clause that ends in a colon", list.polish === "action" && list.tilt === "action");
  check("an entry under another in-lieu head, or with no head in its window, reads nothing", !("weigh" in list) && !("noHead" in list));
  check("a parenthetical saying it costs no such action reads free", list.dust === "free");
  const cost = (text, span = 400) => tk(text, "actionCost", { span });
  check("a clause naming the movement action un-negated reads action", cost("Folding a cloak requires an action in lieu of movement.") === "action");
  check("a clause costing no action, with or without the type named, reads free", cost("A cloak costs no action.") === "free" && cost("Folding it does not take an action in lieu of movement.") === "free");
  check("a negated action of another type, or a negation the take does not know, reads nothing", cost("It does not require an action in lieu of attacking.") === undefined && cost("It is not a free action.") === undefined && cost("It is not free: it takes an action in lieu of movement.") === undefined);
  check("a clause naming the action both ways reads nothing", cost("It does not require an action in lieu of movement, but a second one takes an action in lieu of movement.") === undefined);
  check("a clause cut short by the window, or that names no action, reads nothing", cost("Folding it does not require an action in lieu of movement.", 42) === undefined && cost("A cloak is folded.") === undefined && cost("A cloak is folded, then an action in lieu of movement follows") === undefined);
}

console.log(`test-prose-values: ${pass} checks passed.`);
