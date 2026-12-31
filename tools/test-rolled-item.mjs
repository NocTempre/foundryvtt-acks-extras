// @ts-check
// What a list's row makes of the item it names (`magic-items/rolled-item.mjs`, `importer/item-links.mjs`). Every name and figure is invented.
import { holds as check, same, tally } from "./suite.mjs";
import "./foundry-mock.mjs";
const words = { lang: "en", localize: (/** @type {string} */ key) => key, format: (/** @type {string} */ key, /** @type {Record<string, string>} */ data) => `${key} ${Object.values(data).join(" ")}` };
Object.assign(globalThis, { game: { i18n: words } });
const { asAmmunition, asRow, countOf, ofType, plainArmOf } = await import("../scripts/magic-items/rolled-item.mjs");
const { linkBands } = await import("../scripts/importer/item-links.mjs");
const { itemKey } = await import("../scripts/importer/printed-name.mjs");
const { potionData, armData } = await import("../scripts/importer/importing/magic-rows.mjs");

/** @type {(item: {system: object}) => {cost?: number, description?: string, type?: string, ac?: {value: number}}} */
const has = ({ system }) => system;
/** @type {(rows: (string | {item: string, arms?: object})[], index: Record<string, string | null>, column: string) => (string | null | undefined)[]} */
const refs = (rows, index, column) => linkBands(rows.map((item, i) => ({ min: i, max: i, ...(typeof item === "string" ? { item } : item) })), index, column).map(({ ref }) => ref);
const index = { [itemKey("Ring of Zub")]: "zz.ring", [`rings:${itemKey("Ring of Zub")}`]: "zz.ring", [`potions:${itemKey("Potion of Quux")}`]: "zz.quux", [`potions:${itemKey("Vorp")}`]: "zz.vorp", [`potions:${itemKey("Twin")}`]: null };
same("a potion's row finds the potion, with the noun or without it, and never a ring", refs(["Quux", "Potion of Vorp", "Zub", "Twin", "constructor"], index, "potions"), ["zz.quux", "zz.vorp", null, null, null]);
same("a mixed list's row is of the kind its noun names", refs(["Potion of Zub", "Ring of Zub", "Potion of Quux (roll for hue)"], index, "common1"), [null, "zz.ring", "zz.quux"]);
same("a strength and a mark after a name are not part of it", refs(["Quux +3", "Quux, Greater*"], index, "potions"), ["zz.quux", "zz.quux"]);
same("an arm of its bonus alone has an item of its own", refs([{ item: "Flail +7", arms: { kind: "k" } }, { item: "Flail +7, +9 versus X", arms: { kind: "k" } }, "Flail +7"], {}, "weapons"), ["def.magicrow.arm-flail-7", "def.magicrow.arm-flail-7-foe-9", null]);

same("a plain arm reads", [plainArmOf("Flail +7/+9 versus Zubs"), plainArmOf("Flail of Zub"), plainArmOf("Flail +7, Zubbing")], [{ noun: "Flail", bonus: 7, foe: 2, versus: "Zubs" }, null, null]);
same("a count reads", ["Dart +7 (3d4)", "Dart +7", "Zub (17)", "Zub (3d4 hours)"].map(countOf), ["3d4", "", "17", ""]);

const arm = { name: "Flail +7", type: "weapon", system: { cost: 9000, description: "", damage: { base: { formula: "" } } }, flags: {} };
const base = { name: "Zubflail", type: "weapon", img: "z.webp", system: { damage: { base: { formula: "1d17" } }, weight6: 5, cost: 3 }, flags: {} };
const made = asRow(arm, { text: "Flail +7, +9 versus Zubs", armsType: "Zubflail" }, base);
same("an arm rolled as a kind has that kind's figures, its own price and bonus", [made.name, made.img, made.system], ["Zubflail +7, +9 versus Zubs", "z.webp", { cost: 9000, description: "", damage: { base: { formula: "1d17" } }, weight6: 5, bonus: { attack: 7, damage: 7 } }]);
check("with no kind rolled the item stays as it is", asRow(arm, { text: "Flail +7" }, null) === arm);
const plate = asRow({ name: "Armor +7", type: "armor", system: { ac: { value: 7 } } }, { text: "Armor +7", armsType: "Zubmail" }, { name: "Zubmail", type: "armor", system: { ac: { value: 11 }, type: "heavy" } });
same("an armor's bonus is on the kind's own armor class", [has(plate).ac?.value, has(plate).type], [18, "heavy"]);

const sized = { name: "Orb of Zub", type: "item", system: { cost: 0, description: "<p>+7: base cost 1,700gp; +8: base cost 2,900gp.</p>" } };
same("an item of several strengths takes the row's name and price", ((row) => [row.name, has(row).cost])(asRow(sized, { text: "Orb of Zub +8" }, null)), ["Orb of Zub +8", 2900]);
const kit = { name: "Regalia of the Zub", type: "item", system: { cost: 99, description: "<p>Hat of the Zub: Base Cost 1,700gp: warm. Boots of the Zub: Base Cost 2,900gp: dry.</p>" }, flags: { "acks-extras": { magicItem: { powers: [] }, markets: { magic: true } } } };
const boots = asRow(kit, { text: "Boots of the Zub" }, null);
same("a piece of a set takes its own words and price, and none of the set's powers", [boots.name, has(boots).cost, has(boots).description, Object.keys(boots.flags?.["acks-extras"] ?? {})], ["Boots of the Zub", 2900, "<p>Base Cost 2,900gp: dry.</p>", ["markets"]]);
same("a piece that is not the last ends at the next", has(asRow(kit, { text: "Hat of the Zub" }, null)).description, "<p>Base Cost 1,700gp: warm.</p>");
const late = { ...kit, system: { cost: 99, description: "<p>Hat of the Zub: Warm, +5 on 12 days. Base Cost: 1,700gp (9 parts 1,000gp each). Boots of the Zub: Dry. Base Cost: 2,900gp.</p>" } };
same("a page that prints the cost last reads the same", ["Hat of the Zub", "Boots of the Zub"].map((text) => has(asRow(late, { text }, null)).cost), [1700, 2900]);
same("an arm rolled as ammunition is a thing shot, at a piece's price", ((row) => [row.name, row.type, has(row).cost, "damage" in row.system])(asAmmunition(arm, { text: "Flail +7", armsType: "Zubdart" }, ({ bonus }) => bonus * 10)), ["Zubdart +7", "item", 70, false]);
same("a potion of one type opens on it", ofType({ name: "Potion of Zub", type: "item", system: {} }, "zub", "hot"), { name: "Potion of Zub (hot)", type: "item", system: {}, flags: { "acks-extras": { throwEdits: { "cast-zub": { picks: { type: "hot" } } } } } });

const row = { id: "def.magicrow.potion-zub-reversed", name: "Buz", column: "potions", cite: "ZZ p.1", book: "jj", lot: false, grid: "" };
const potion = potionData(row, /** @type {never} */ ({ name: "Zub", uuid: "Item.zub", flags: { "acks-extras": { spell: { lists: [{ level: 4 }, { level: 2 }] } } } }), { cap: { n: 7 }, saveAs: "blast" });
check("a potion casts its spell, reversed where it is named so, once for the dose", JSON.stringify(potion).includes(JSON.stringify([{ key: "zub", spell: "def.spell.zub", mode: "reversed", spend: "item", cap: { n: 7 }, saveAs: "blast", origin: "register" }])));
check("with no costs imported its price is left out, never nought", !("cost" in potion.system));
check("ammunition is no weapon; an arm of a group is one with its figures blank", armData({ ...row, id: "def.magicrow.arm-dart-7", name: "Dart +7", column: "weapons", lot: true }, null)?.type === "item" && JSON.stringify(armData({ ...row, name: "Flail +7", column: "weapons" }, null)).includes('"formula":""'));
tally("test-rolled-item");
