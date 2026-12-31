/* global game, canvas, CONFIG, fromUuid, ui */
/**
 * Dealing treasure letters into a staged pot: the Foundry side of
 * `deal-logic.mjs`. It reads the selected tokens as monster groups, and deals
 * letters through the hoard generator (`hoard.mjs`) into a pot the way Search
 * the fallen stages one (`pot.mjs` `addTruths`), behind the lair warning, with
 * each magic card rolled on the imported item tables first. The
 * pot window (`pot-sheet.mjs`) asks for a deal and supplies `confirmLair`; the
 * monster sheet and the scene control open a pot staged with monster rows
 * (`newDealPot`).
 */
import { dealGroup, sheetHoards } from "./printed-hoards.mjs";
import { acksExtras } from "../namespace.mjs";
import { heldCostAdd, heldVariations, isLibraryVariation, masterworkFigure } from "../equipment/printed-layers.mjs";
import { keyOfItem, rowsSettled } from "../equipment/weapon-rows.mjs";
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { isMagical } from "../lib/item-model.mjs";
import { byCookbookIdAsync, isWorldCopy, libraryDocsWhere, libraryHeld } from "../lib/library.mjs";
import * as services from "../lib/services.mjs";
import { citeOf, ensure, getDoc, hasDoc, optTable } from "../lib/tables.mjs";
import { LANG_PREFIX as ITEM_LANG, MAGIC_ITEM_DOC } from "../magic-items/constants.mjs";
import { contentHtml, contentRows } from "../magic-items/contents-words.mjs";
import { asAmmunition, asRow, ofType } from "../magic-items/rolled-item.mjs";
import { effectRowsOf, pickGroups } from "../magic/cast-rows.mjs";
import { POWER_SPEND } from "../lib/ability-powers.mjs";
import { cleanDesign, workDesign } from "../magic/item-design.mjs";
import { powersOf } from "../magic/item-power.mjs";
import { readDesignTables } from "../magic/research-aftermath.mjs";
import { variationDataOf } from "../lib/variation-copy.mjs";
import { makeLoc } from "../lib/util.mjs";
import { LANG, MAGIC_ITEM_ROLL_CONTRACT, MODULE_ID, PHASE } from "./constants.mjs";
import { dealKey, dealLines, dealMessages, groupMonsters, monsterRows, runLetterDeal } from "./deal-logic.mjs";
import { letterOf } from "./search-logic.mjs";
import { dealHoard, goldTruths } from "./hoard.mjs";
import { changeLines } from "../lib/throw-dialog.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { savedDeal } from "./deal-board.mjs";
import { dealRecord } from "./deal-record.mjs";
import { rollerFrom } from "./hoard-logic.mjs";
import { magicItemSets } from "../magic-items/rules.mjs";
import { refuseNull } from "./rules.mjs";
import { armsBases, armsColumns, derivedApparentOf, findBase, holdsMagicPlaceholder, isArmsBaseRow, rollMagicTruths } from "./magic-deal-logic.mjs";
import { addTruths, markDealt, newPot, openPot, postTableLine, potOf, truthsFromItem } from "./pot.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc(LANG);
const itemLoc = makeLoc(ITEM_LANG);

/**
 * The selected monster and animal tokens (a character or any other actor type is
 * skipped), grouped one row per kind of monster. A token's kind is
 * its base actor (`TokenDocument#actorId`), so unlinked tokens of one actor are
 * one row; its letter is read from the token's own actor, whose data an
 * unlinked token may have changed. Empty where no canvas is up.
 * @returns {Array<{actorId: string|null, name: string, count: number, letter: string|null}>}
 */
export function selectedMonsterGroups() {
  const controlled = canvas?.tokens?.controlled ?? [];
  return groupMonsters(
    controlled.filter((token) => isMonsterChassis(token.actor)).map((token) => {
      const actorId = token.document?.actorId ?? token.actor?.id ?? null;
      return {
        actorId,
        name: (actorId && game.actors?.get(actorId)?.name) || token.name || "",
        ...sheetHoards(token.actor),
      };
    }),
  );
}

/**
 * A new pot in staging with the monster rows of each kind in `groups`, nothing
 * rolled. Without a kind it is the By hand pot
 * `newPot()` makes, for a seat that may create Cards.
 * @param {Array<{actorId: string|null, name: string, count: number, letter: string|null}>} [groups]
 *   `groupMonsters`' rows; the selected tokens' by default
 * @param {string} [name] the pot's own name, the plain one by default
 * @returns {Promise<Cards.Stored|null>}
 */
export function newDealPot(groups = selectedMonsterGroups(), name = "") {
  const rows = monsterRows(groups);
  return newPot({ name, ...(rows.length ? { deal: { monsters: rows } } : {}) });
}

/**
 * A staged pot with one hoard of a letter listed to deal, or with no letter the creature's own. The hoards and
 * further types a creature's own sheet states are listed where the letter is its own.
 * @param {{name: string, what: string, letter: string, creature?: unknown}} found
 * @returns {Promise<Cards.Stored|null>}
 */
export function offerHoard({ name, what, letter, creature = null }) {
  const own = creature ? dealGroup(creature) : null;
  const group = own && (letter === "" || own.letter === letterOf(letter)) ? { ...own, actorId: game.actors.get(own.actorId)?.id ?? null } : { actorId: null, name: what, count: 1, letter };
  return newDealPot([group], name);
}

/**
 * Deal treasure letters into a staged pot, once per letter, behind the lair
 * warning. Judge-only. The warning stands unless the pot's "Met in their lair"
 * toggle is set: `confirmLair(warning)` is awaited and the deal runs only on
 * `true`; with no `confirmLair` the deal refuses `lairUnconfirmed` and stages
 * nothing. The pot's deal toggles are honoured; the truths are staged face down,
 * and the Judges are sent the record of every throw.
 * @param {Cards} pile the staged pot
 * @param {object} args
 * @param {Array<string|{letter: string|null}>} args.letters one entry per hoard to deal
 * @param {"classic"|"heroic"|"gritty"} [args.style]
 * @param {boolean} [args.special]
 * @param {(warning: {letters: string[]}) => (boolean|Promise<boolean>)} [args.confirmLair]
 * @param {{[letter: string]: import("./deal-terms.mjs").DealEdit[]}|null} [args.edits] a Judge's figures for this deal; the ones the pot keeps by default
 * @returns {Promise<{ok: boolean, reason?: string, dealt?: object[], staged?: string[]}>}
 */
export async function dealLettersIntoPot(pile, { letters, style = "classic", special, confirmLair, edits = null, roller } = {}) {
  const pot = pile ? potOf(pile) : null;
  const outcome = await runLetterDeal({
    isGM: Boolean(game.user?.isGM),
    pot,
    letters,
    confirmLair,
    deal: ({ letter, toggles }) => dealHoard({ letter, style, toggles, special, edits: edits ? edits[letter] : savedDeal(pile, style, letter) }),
    rollMagic: magicRollerFor({ pot, style, roller }),
    stage: (truths) => addTruths(pile, truths),
  });
  // The list that was dealt is recorded, so a Table-mode Open does not roll it again.
  if (outcome.ok && outcome.staged.length) await markDealt(pile, dealKey({ hand: letters.map((l) => ({ letter: typeof l === "string" ? l : l?.letter })) }));
  if (outcome.ok) await postDealRecord(pile, outcome.dealt);
  return outcome;
}

/**
 * The Judges' card of a deal: every throw behind it, hoard by hoard. A deal that threw nothing posts none.
 * @param {{name: string}} pile
 * @param {object[]} dealt the hoards as `runLetterDeal` answers them
 */
export async function postDealRecord(pile, dealt) {
  const { sections, lines } = dealRecord(dealt, { loc, number: gpText, changeLines, contentRows: (contents) => contentRows(contents, itemLoc) });
  if (!sections.length) return;
  await postToJudges({ content: renderRollCard({ title: loc("audit.title", { name: pile.name }), sections, lines, labels: { name: loc("record.what"), result: loc("record.found") } }) });
}

/**
 * A staged pot of what a company brought home: its gold, `times` hoards of a
 * letter with nothing but their magic items kept, and items as they stand.
 * `into` is a staged pot to add them to. Judge-only.
 * @param {{name: string, gp: number, letter: string, times: number, items?: Item.Stored[], into?: string}} found
 * @returns {Promise<Cards.Stored|null>}
 */
export async function stageFound({ name, gp, letter, times, items = [], into = "" }) {
  if (!game.user.isGM) return null;
  const held = into ? /** @type {Cards.Stored | null} */ (await fromUuid(into)) : null;
  const pile = held && potOf(held).phase === PHASE.staging ? held : await newPot({ name });
  if (!pile) return null;
  const pot = /** @type {{deal: {style: "classic"|"heroic"|"gritty", toggles: object}}} */ (potOf(pile));
  const { style, toggles } = pot.deal;
  const truths = await goldTruths(gp);
  for (let owed = letter ? times : 0; owed > 0; owed -= 1) {
    const hoard = await dealHoard({ letter, style, toggles });
    const magic = await magicRollerFor({ pot, style })({ letter, truths: hoard.truths.filter((truth) => truth.tableRef) });
    truths.push(...magic.truths);
    const errors = [...hoard.errors, ...magic.errors];
    const said = errors.length > 0 ? dealMessages({ ok: true, dealt: [{ letter, cards: magic.truths.length, errors }], staged: [] }) : [];
    for (const m of said) (m.fault ? notifyFault : notifyGuidance)(m.level, loc(m.key, m.args));
  }
  await addTruths(pile, [...truths, ...items.flatMap((item) => truthsFromItem(item))]);
  return pile;
}

/**
 * The Judge's client's half of a seat dealing an offered pot (the relay's
 * `deal`): the list is dealt as the Judge's own Deal deals it (unless `resume`,
 * a list already dealt whose open did not land), the pot opens with its
 * offer's doorway kept, and one line is said under `user`'s name. `lair`
 * carries the Judge's confirmation of the lair warning. What a Deal tells a
 * Judge (a table not imported, nothing staged) is told here, on this client.
 * @param {Cards} pile the offered pot
 * @param {User} user the seat that pressed, or the Judge
 * @param {{lair: boolean, resume: boolean}} how
 * @returns {Promise<{ok: boolean, reason?: string, hoards?: number}>}
 */
export async function dealOfferedPot(pile, user, { lair, resume }) {
  const pot = potOf(pile);
  const lines = dealLines(pot.deal);
  if (!resume) {
    const outcome = await dealLettersIntoPot(pile, { letters: lines.map((l) => l.letter), style: pot.deal.style, special: pot.deal.special, confirmLair: lair ? () => true : undefined });
    for (const m of dealMessages(outcome)) (m.fault ? notifyFault : notifyGuidance)(m.level, loc(m.key, m.args));
    if (!outcome.ok) return outcome;
  }
  const opened = await openPot(pile, { doorway: false });
  if (!opened.ok) return opened;
  await postTableLine(pile, user, lines.length);
  return { ok: true, hoards: lines.length };
}

/**
 * The Judge's client's half of the pot's owner pressing Deal on a staged pot
 * (the relay's `dealStaged`): the list is dealt as the Judge's own Deal deals
 * it, the cards staged face down and nothing opened. `lair` carries the answer
 * to the lair warning the relay settled (`planStagedAct`). What a Deal tells a
 * Judge is told here, on this client; the answer carries only how many hoards
 * staged cards, never a letter or a card.
 * @param {Cards} pile the staged pot
 * @param {object} _sender the seat that pressed
 * @param {{lair: boolean}} how
 * @returns {Promise<{ok: boolean, reason?: string, rows?: number}>}
 */
export async function dealStagedPot(pile, _sender, { lair }) {
  const pot = potOf(pile);
  const outcome = await dealLettersIntoPot(pile, { letters: dealLines(pot.deal).map((l) => l.letter), style: pot.deal.style, special: pot.deal.special, confirmLair: lair ? () => true : undefined });
  for (const m of dealMessages(outcome)) (m.fault ? notifyFault : notifyGuidance)(m.level, loc(m.key, m.args));
  if (!outcome.ok) return outcome;
  return { ok: true, rows: outcome.dealt.filter((d) => d.cards > 0).length };
}

/**
 * The magic roll of a pot's deal, bound to the pot's arms column and the deal's
 * style: the `rollMagic` a letter deal (`runLetterDeal`) takes. The pot's own
 * deal and a scene's haul both hand it to their letter deal, so a hoard's magic
 * is rolled one way wherever the hoard is dealt.
 * @param {object} args
 * @param {object|null} args.pot the pot's normalized flag, whose `deal.armsSetting` is the arms column
 * @param {"classic"|"heroic"|"gritty"} [args.style]
 * @param {import("./magic-deal-logic.mjs").Die} [args.roller] dice for the walk; core's by default
 * @returns {(args: {letter: string, truths: object[]}) => Promise<{truths: object[], errors: object[], audit: object[]}>}
 */
export const magicRollerFor = ({ pot, style, roller } = {}) => ({ letter, truths }) => rollMagicCards({ letter, truths, style, roller, armsSetting: pot?.deal.armsSetting ?? "" });

/**
 * One letter's magic placeholders rolled on the imported magic-item tables
 * (`magic-deal-logic.mjs`). The roll is the `magic-item-roll` contract's and
 * the lists a roll may begin at are the magic-items API's `starts()`; with
 * either absent the cards stay placeholders and say so. A rolled item that
 * links to a document is that document, dealt as a dropped item is. Truths that
 * hold no magic placeholder come back as they were, and the library is not read.
 * @param {object} args
 * @param {string} args.letter
 * @param {import("./hoard-map.mjs").Truth[] | null | undefined} args.truths the letter's truths
 * @param {"classic"|"heroic"|"gritty"} [args.style] the deal's style; classic by default, as the hoard is
 * @param {(expr: string) => {total: number, sides: number}|Promise<{total: number, sides: number}>} [args.roller] dice for the walk; core's by default
 * @param {string} [args.armsSetting] the pot's arms column; blank rolls no type, so only a row that names its base is priced
 *   A letter with no magic placeholder loads nothing. The roll loads the magic items' `roll` set at its entry; where it did not load, the cards stay placeholders and say so.
 */
async function rollMagicCards({ letter, truths, style = "classic", roller, armsSetting = "" }) {
  if (!holdsMagicPlaceholder(truths)) return { truths: truths ?? [], errors: [], audit: [] };
  await rowsSettled();
  const rolled = await rollWithTables({ letter, truths, style, roller, armsSetting });
  return rolled ?? rollMagicTruths({ truths, style, where: `${letter}.magic`, lists: null, roll: null, resolve: null });
}

/** @typedef {{toObject: () => object}} Linked A document a rolled row links to. */

/**
 * Whether the imported arms grids list this type as ammunition.
 * @param {string} [type]
 */
const listsAmmunition = (type) => Boolean(type) && Object.values(/** @type {Record<string, {type?: string}[]>} */ (optTable(MAGIC_ITEM_DOC, "armsAmmo") ?? {})).some((bands) => bands.some((band) => band.type === type));

/**
 * What one piece of ammunition of a bonus costs by the imported costs, null where they are not in hand.
 * @param {number} bonus
 * @param {number} foe the further bonus against one kind of creature
 */
function ammunitionCost(bonus, foe) {
  const design = cleanDesign({ bonus, foe, ammunition: "arrows" });
  return design ? workDesign(design, readDesignTables()).cost : null;
}

/**
 * A rolled row's item as the find the row says it is (`magic-items/rolled-item.mjs`): a plain arm as the kind rolled
 * for it, an item of several strengths at the row's, a potion whose spell is of one type as the type thrown for it.
 * @param {Linked} item the linked document
 * @param {{text?: string, armsType?: string}} row the roll's item
 * @param {{bases?: object[], die: (expr: string) => {total: number}|Promise<{total: number}>}} at `bases`: `armsBases`'
 * @returns {Promise<{data: object, variations: object[]} | null>} null where the row says nothing its item does not
 */
async function asRowOf(item, row, { bases = [], die }) {
  const plain = /** @type {import("../magic-items/rolled-item.mjs").ItemData} */ (/** @type {unknown} */ (item.toObject()));
  const base = row.armsType ? /** @type {{uuid?: string | null} | null} */ (findBase(row.armsType, bases)) : null;
  const kind = base?.uuid ? await fromUuid(base.uuid) : null;
  const shot = !base && listsAmmunition(row.armsType);
  let data = shot ? asAmmunition(plain, row, ({ bonus, foe }) => ammunitionCost(bonus, foe)) : asRow(plain, row, /** @type {typeof plain | null} */ (/** @type {unknown} */ (kind?.toObject() ?? null)));
  for (const power of powersOf(data)) {
    if (power.spend !== POWER_SPEND.item || !power.spell) continue;
    const spell = await byCookbookIdAsync("Item", power.spell);
    const types = pickGroups(spell ? effectRowsOf(spell) : [], power.mode).find(({ id }) => id === "type")?.options ?? [];
    const { total } = types.length > 0 ? await die(`1d${types.length}`) : { total: 0 };
    const token = types[total - 1]?.token;
    if (token) data = ofType(data, power.key, token);
  }
  return data === plain ? null : { data, variations: variationDataOf(item) };
}

/** The magic cards' roll with the item tables in hand; `null` where they did not load. */
const rollWithTables = magicItemSets.roll.command(async ({ letter, truths, style, roller, armsSetting }) => {
  const provider = services.get(MAGIC_ITEM_ROLL_CONTRACT);
  const arms = await armsSeam().catch(() => ({}));
  await ensure("itemDesign");
  const die = /** @type {(expr: string) => {total: number} | Promise<{total: number}>} */ (roller) ?? rollerFrom(() => CONFIG.Dice.randomUniform());
  return rollMagicTruths({
    truths,
    style,
    where: `${letter}.magic`,
    lists: (await acksExtras.magicItems?.starts?.()) ?? null,
    die,
    roll: typeof provider?.roll === "function" ? (args) => provider.roll({ ...args, roller }) : null,
    resolve: async (uuid, row) => {
      const item = /** @type {Linked | null} */ (await fromUuid(uuid));
      return item ? truthsFromItem(item, await asRowOf(item, row, { bases: /** @type {{bases?: object[]}} */ (arms).bases, die }), row.count ?? null) : null;
    },
    armsSetting,
    write: (/** @type {import("../magic-items/contents-logic.mjs").Contents} */ contents, /** @type {number} */ at) => {
      const part = contents.parts[at];
      return { html: contentHtml(contents, at, itemLoc), spells: part?.kind === "scroll" ? part.spells.filter((spell) => spell.uuid) : [] };
    },
    ...arms,
  });
}, { refuse: refuseNull });

/**
 * The arms column choices the deal panel offers, read from the imported
 * magic-item tables: the setting columns of the arms grids (`armsColumns`) and
 * the pages the import recorded for them (the grids' own, joined), or null where
 * it recorded none, or a Judge's override holds the table: the document's whole
 * span is no page for them. With no grid imported there are no columns.
 * @returns {{columns: Array<{key: string, label: string}>, cite: string|null}}
 */
export function armsSource() {
  const doc = hasDoc(MAGIC_ITEM_DOC) ? getDoc(MAGIC_ITEM_DOC) : null;
  const named = doc?.cites?.armsSettings;
  return { columns: armsColumns(doc?.tables ?? null), cite: typeof named === "string" && named && citeOf(MAGIC_ITEM_DOC, "armsSettings") ? named : null };
}

/**
 * What a rolled arm's apparent worth is read from: the bases found by import
 * stamp among the library's own items (no world copy, no template part) and a
 * masterwork tier's added cost, from the equipment feature's imported masterwork
 * documents (absent until imported). Only the minted weapons, the minted armour
 * and the variation documents are read (`libraryDocsWhere`), from the shelves'
 * indexes, so no shelf is loaded whole. The live walk reads it to check the
 * figures a deal stores against their documents.
 * @returns {Promise<{bases: object[], masterwork: (tier: string) => number|null|undefined}>}
 */
export async function armsSeam() {
  const docs = await libraryDocsWhere("Item", (row) => isArmsBaseRow(row) || isLibraryVariation(row));
  return { bases: armsBases(docs.filter(isMint), keyOfItem), masterwork: (tier) => masterworkFigure(tier, docs)?.costAdd };
}

/** Is this library item the library's own mint: no world copy, no class template part. */
const isMint = (i) => !isWorldCopy(i) && !i.flags?.[MODULE_ID]?.templatePart && !i.flags?.[MODULE_ID]?.templateFor;

/**
 * What a magic arm outside a pot is taken to be worth with no printed apparent
 * value, in gp or null (`derivedApparentOf`): the registered derivation behind
 * `apparentValueOf`. It is synchronous, so it reads the documents the shelves
 * hold now (`libraryHeld`, `heldVariations`); a shelf not yet held answers null
 * and loads in the background, and a document passed here is redrawn once it
 * has. No shelf is scanned for an item that is not magic or is not a weapon or
 * armour.
 * @param {Item|object} item
 * @returns {number|null}
 */
export function derivedApparentWorth(item) {
  if (!isMagical(item) || (item?.type !== "weapon" && item?.type !== "armor")) return null;
  const redraw = item?.apps ? item : null;
  const bases = libraryHeld("Item", isArmsBaseRow, { redraw }).filter(isMint);
  if (!bases.length) return null;
  const variations = heldVariations(redraw);
  return derivedApparentOf(item, { bases: armsBases(bases, keyOfItem), masterwork: (tier) => masterworkFigure(tier, variations)?.costAdd, held: heldCostAdd(item) });
}
