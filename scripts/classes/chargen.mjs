/* global game, foundry, ChatMessage, fromUuid */
/**
 * Chargen: applying a starting template — the printed selection rule, the
 * Intellect accounting, and the starting gear.
 *
 * RAW (RR p.23): roll the template die, then take the rolled template or any template
 * from a LOWER band, never a higher one; a Judge may allow a straight pick.
 * The rolling and the choosing happen on the character's own Scores Generator
 * ([stat-page.mjs](stat-page.mjs)); this file applies what was chosen —
 * proficiencies as owned abilities (a printed rank N grants N copies — the
 * family's taken-multiple-times convention), equipment as copies of the base
 * item with the printed wording inside as a variation, coin as a money item, and the Intellect bonus general picks.
 *
 * A template is a bundle of linked documents (starting-templates.mjs), and
 * what stands at a wear slot of it starts worn. template-packages.mjs owns
 * base resolution and the gear payload of a printed name nothing stands for yet.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { findByRefAsync } from "./registry.mjs";
import { PACKAGE_MARK, applyClass, readyToApply, syncClassTraining } from "./apply.mjs";
import { templateSelection, setActorPath, actorPaths } from "./paths.mjs";
import { slotRowAt } from "./casting.mjs";
import { awardKey, awardsAt, choiceLists, grantAbility, grantAdventuring, grantDependents, grantFixed, learnedBy, offeredProficiencyType, rankedCopies, refOf, roundPicks, rungsTaken, studiedLists } from "./grants.mjs";
import { isOffer, mintPendingChoices } from "./pending-choices.mjs";
import { writeStartingBook } from "../magic/spell-known-live.mjs";
import { grantLanguages } from "./languages.mjs";
import { grantRepertoire, owedRepertoire, repertoireHtml } from "./order-repertoire.mjs";
import { noticeCard } from "../lib/roll-card.mjs";
import { ITEM_TYPE, SELECTION_VOCAB_SET, slug } from "../lib/vocab.mjs";
import { coinTemplate, creditCoin, ownCoin } from "../lib/money.mjs";
import { bundleSizeOf, unitsOfCount, stackCountOf } from "../lib/item-model.mjs";
import { nameWith } from "../lib/name-match.mjs";
import { allDescribedGoods } from "../lib/bundles.mjs";
import { withVariations } from "../equipment/variation-items.mjs";
import { resolveBase, templateItemName, buildGearData } from "./template-packages.mjs";
import { COIN_NAMES, applyShortfall, coinOf, expandTemplate, legalTemplates } from "./starting-templates.mjs";
import { intBonusPicks } from "./chargen-values.mjs";
import { placeItems } from "../equipment/placement.mjs";
import { isUnidentifiedWeapon } from "../equipment/profiles.mjs";
import { perfMark, unset } from "../lib/util.mjs";
import { drawnOnce } from "../lib/press-safe-change.mjs";
import { libraryRows } from "../lib/library.mjs";
import { grantReversed } from "../magic/reversed-grants.mjs";
import { VARIATION_TYPE } from "../lib/constants.mjs";
import { stripForCopy } from "../lib/doc-copy.mjs";
import { rollStartingAge, startingAgeOf } from "./starting-age.mjs";
import { watermarkUpdate } from "../character-sheet/old-age-schedule.mjs";
import { stampBirthday } from "../character-sheet/birthday.mjs";

// The base-resolution layer lives in template-packages.mjs (the
// materializer resolves once, at import; this file resolves at grant time only
// for a name still waiting). Re-exported so consumers keep one import site.
export { legalTemplates, resolveBase, templateItemName };

const fold = slug;

/** Coin written the way a page prints it: "34 gp, 5 sp", or "" for nothing. */
export const coinLine = (coin = {}) =>
  Object.keys(COIN_NAMES)
    .map((key) => (Number(coin[key]) ? `${Number(coin[key])} ${key}` : ""))
    .filter(Boolean)
    .join(", ");

/**
 * Put the starting coin in the character's purses.
 *
 * The coin is known here by its NAME and by nothing else: what a gold piece
 * is worth is a value read off a page, which no repo in this family ships. So
 * each purse is the character's own row of that name where they keep one,
 * else a copy of the world's coin of that name (the lib's `coinTemplate`),
 * and the lib lands the count on it — topping a purse up rather than making
 * a second. Whether a template pays the coin or a gold roll does, it lands
 * here.
 *
 * @param {Actor} actor
 * @param {object} coin - amounts by denomination key (`gp`, `sp`)
 */
export async function grantCoin(actor, coin = {}) {
  const credits = [];
  for (const [key, name] of Object.entries(COIN_NAMES)) {
    const count = Number(coin[key] ?? 0) || 0;
    if (!count) continue;
    const purse = ownCoin(actor).find((i) => i.name.toLowerCase() === name);
    // A purse built from nothing takes the schema's copper valuation — the
    // last resort, where neither the character nor the world has the coin.
    const source = purse?.toObject()
      ?? (await coinTemplate({ name }))
      ?? { name: name.replace(/^\w/, (c) => c.toUpperCase()), type: ITEM_TYPE.money, system: {} };
    credits.push({ source, count });
  }
  await creditCoin(actor, credits);
}

/**
 * The general picks the PLAYER still gets to make, after what the template has
 * already spent.
 *
 * Most templates assume no Intellect bonus (RR Ch. 2 §II.1), so the whole bonus
 * is theirs. A studious spellcaster's templates assume one, so a character
 * whose bonus is no larger has already been given it and chooses nothing
 * further.
 */
export const netBonusPicks = (intScore, assumed = 0, actor = null) =>
  Math.max(0, intBonusPicks(intScore, actor) - (assumed || 0));

/**
 * What a template hands out that its character cannot hold (RR Ch. 2 §II.1).
 *
 * A studious spellcaster whose Intellect bonus is below the one its templates
 * assume is handed more proficiencies and spells than they may hold, and the
 * procedure says which to remove: the bonus proficiency is the one listed LAST
 * and the bonus spell is the one listed SECOND. Returns how many of each to
 * drop — zero for every class whose templates assume nothing, which is most of
 * them. The bonus pays for one spell of each list the class studies (`system`).
 */
export function templateShortfall(intScore, assumed = 0, actor = null, /** @type {unknown} */ system = null) {
  const short = Math.max(0, (assumed || 0) - intBonusPicks(intScore, actor));
  return { profs: short, spells: short * Math.max(1, studiedLists(system).length) };
}

/**
 * The 1st-level spells an Intellect bonus past the one the templates assume still owes, as picks: one a point for each
 * list the class studies (RR p. 182).
 * @param {unknown} classItem
 * @param {unknown} bonus how many points past the assumed ones
 * @returns {{offer: true, choice: {key: string, list: string}}[]}
 */
export function bonusSpellOffers(classItem, bonus) {
  return studiedLists(/** @type {{system?: unknown} | null | undefined} */ (classItem)?.system).filter((t) => (slotRowAt(t, 1)?.s1 ?? 0) > 0).flatMap((t) =>
    Array.from({ length: Math.max(0, Number(bonus)) }, (_, i) => ({
      offer: /** @type {const} */ (true),
      choice: { from: "spellList", list: t.key, filter: "any", count: 1, refs: [], label: game.i18n.format(`${LANG_PREFIX}.chargen.bonusSpell`, { list: t.label || t.key }), key: `bonus:${t.key}:${i + 1}` },
    })));
}

/** Grant one ability ref N times (rank N = N copies, the family convention). */
async function grantRanked(actor, entry, report) {
  const source = await findByRefAsync(entry.ref);
  if (!source) {
    report.unresolved.push(entry.name || entry.ref);
    return;
  }
  await SELECTION_VOCAB_SET.load();
  const copies = rankedCopies(source, { rank: entry.rank, selection: entry.selection });
  await actor.createEmbeddedDocuments("Item", copies);
  report.granted.push(copies.length > 1 ? `${copies[0].name} ×${copies.length}` : copies[0].name);
}

/**
 * Grant one template row's printed entries the legacy way: abilities by ref,
 * equipment resolved at grant time, spells by uuid or world name.
 * The whole path when no bundle is bound; in bundle mode it carries only the
 * leftover cells the materializer could not place, so nothing printed is
 * silently dropped.
 */
async function grantRowEntries(actor, { abilities = [], items = [], spells = [] }, report, offerCtx = null) {
  // A row that OFFERS a pick is not a grant and not a failure to resolve one:
  // it becomes a marker the player answers. Minted before anything else so a
  // later throw cannot leave the offer unrecorded.
  if (offerCtx) {
    for (const [kind, rows] of [["ability", abilities], ["spell", spells]]) {
      const minted = await mintPendingChoices(actor, rows, { ...offerCtx, kind });
      report.pending.push(...minted.map((m) => m.name));
    }
  }
  for (const entry of abilities) {
    if (isOffer(entry)) continue;
    if (entry.ref) await grantRanked(actor, entry, report);
    else if (entry.name) report.unresolved.push(entry.name);
  }
  const built = [];
  for (const entry of items) built.push(await buildGearData(entry));
  const payloads = built.map((b) => b.data);
  if (payloads.length) {
    const rows = built.flatMap((b) => withVariations([b.data], b.variations));
    await actor.createEmbeddedDocuments("Item", rows, { keepId: true });
    // Named as printed: a quiver of twenty arrows is one quiver on the card.
    report.items.push(...built.map(({ data, variations }) =>
      cardName(data, variations, Math.ceil((stackCountOf(data) ?? 1) / bundleSizeOf(data)))));
    // A weapon whose table row nothing could name is granted anyway — it rolls
    // and it weighs — but it carries no proficiency category, so the sheet will
    // call this character non-proficient with the weapon its own template gave
    // it. Said on the card, where the player is looking, rather than left to be
    // discovered as a badge.
    report.unidentified.push(...payloads.filter(isUnidentifiedWeapon).map((p) => p.name));
  }
  // The spells a spellbook carries land as spell ITEMS — a linked uuid first,
  // else the printed name matched against the world's spells; what no world
  // spell answers to stays visible on the unresolved list.
  for (const s of spells) {
    if (isOffer(s)) continue;
    const name = s.name ?? "";
    let doc = null;
    if (s.uuid) doc = await fromUuid(s.uuid).catch(() => null);
    if (!doc && name) {
      const f = fold(name);
      // The whole library's index rows, as package building reads it: a spell on an imported shelf is as findable as a sidebar one.
      // The one row that matches is loaded by its uuid.
      const isSpell = (i) => i.type === ITEM_TYPE.spell;
      let spellRows = libraryRows("Item", isSpell);
      if (spellRows.pending) {
        await spellRows.pending;
        spellRows = libraryRows("Item", isSpell);
      }
      const row
        = spellRows.find((i) => fold(i.name) === f)
          ?? (f.length >= 6 ? spellRows.find((i) => fold(i.name).includes(f)) : null)
          ?? null;
      if (row?.uuid) doc = await fromUuid(row.uuid).catch(() => null);
    }
    if (doc) {
      const data = doc.toObject();
      delete data._id;
      await actor.createEmbeddedDocuments("Item", [data]);
      report.granted.push(doc.name);
    } else if (name) await grantReversed(actor, name, report);
  }
}

/**
 * How the chat card names one thing handed out: its name with what the page adds, and how many.
 * @param {{name?: unknown}} data
 * @param {{name?: unknown, system?: {affix?: string}}[]} variations
 * @param {number} count
 * @returns {string}
 */
const cardName = (data, variations, count) =>
  `${nameWith(String(data.name), variations.map((v) => ({ name: String(v.name), affix: v.system?.affix ?? "" })))}${count > 1 ? ` ×${count}` : ""}`;

/**
 * Grant a bundle's resolved rows: each linked document cloned onto the actor
 * — an ability as rank-N copies stamped `grantedFrom` so a re-apply
 * recognises them, gear with the row's quantity (stackables on the quantity
 * field, the rest as copies — the same shape core's own bundle drop makes), a
 * kit description as its base with the description inside (`describedGoods`),
 * spells as spell items, and coin of any kind but the printed two on the
 * character's own row of it (the caller pays gold and silver). A thing that
 * stands at a wear slot is put on: one copy to a hand, the whole row anywhere else.
 * @param {Actor} actor
 * @param {(import("./starting-templates.mjs").OpenRow & {doc: Item.Stored})[]} rows
 * @param {{granted: string[], items: string[], unresolved: string[]}} report
 */
async function grantBundleRows(actor, rows, report) {
  // Everything but coin is created at once: each create is a trip to the server and a redraw of the sheet.
  /** @typedef {{_id?: string, name: string, type: string, flags?: Record<string, Record<string, unknown>>}} Copy */
  /** @type {(Copy & {_id: string})[]} */
  const arriving = [];
  /** @type {{id: string, slot: string}[]} */
  const worn = [];
  /** @type {{source: object, count: number}[]} */
  const coins = [];
  /** @type {(copies: Copy[], variations?: Copy[], slots?: string[]) => void} */
  const arrive = (copies, variations = [], slots = []) => {
    const made = /** @type {Copy[]} */ (withVariations(copies, variations)).map((row) => ({ ...row, _id: row._id ?? foundry.utils.randomID() }));
    arriving.push(...made);
    const things = made.filter(({ type }) => type !== VARIATION_TYPE);
    for (const [i, slot] of slots.entries()) worn.push({ id: (things[i] ?? things[0])?._id ?? "", slot });
  };
  const wanted = rows.filter((r) => !(r.type === ITEM_TYPE.money && coinOf(r.name)));
  const described = /** @type {({data: Copy, variations: Copy[]} | null)[]} */ (await allDescribedGoods(wanted.map((r) => r.doc)));
  perfMark(`${PACKAGE_MARK}goods read`);
  for (const [at, r] of wanted.entries()) {
    const goods = described[at];
    if (!goods) {
      report.unresolved.push(r.name);
      continue;
    }
    const { variations } = goods;
    const data = /** @type {Copy} */ (stripForCopy(goods.data));
    const quantity = Math.max(1, r.quantity || 1);
    /** @type {() => Copy[]} */
    const copies = () => Array.from({ length: quantity }, () => foundry.utils.deepClone(data));
    if (r.type === ITEM_TYPE.ability) {
      const mine = data.flags?.[MODULE_ID] ?? {};
      data.flags = { ...data.flags, [MODULE_ID]: { ...mine, grantedFrom: mine.grantedFrom ?? refOf(r.doc) } };
      arrive(copies());
      report.granted.push(cardName(data, [], quantity));
    } else if (r.type === ITEM_TYPE.spell) {
      arrive([data]);
      report.granted.push(data.name);
    } else if (r.type === ITEM_TYPE.money) {
      coins.push({ source: data, count: quantity });
      report.items.push(cardName(data, [], quantity));
    } else if (stackCountOf(data) !== null) {
      const units = unitsOfCount(quantity, data);
      foundry.utils.setProperty(data, "system.quantity", units);
      arrive([data], variations, r.worn);
      report.items.push(cardName(data, variations, Math.ceil(units / bundleSizeOf(data))));
    } else {
      arrive(copies(), variations, r.worn);
      report.items.push(cardName(data, variations, quantity));
    }
  }
  const made = /** @type {Item.Stored[]} */ (arriving.length ? await actor.createEmbeddedDocuments("Item", /** @type {never} */ (arriving), { keepId: true }) : []);
  const landed = new Map(made.map((item) => [item.id, item]));
  perfMark(`${PACKAGE_MARK}goods written`);
  // Coin lands on the character's row of its own kind, never a second.
  if (coins.length) await creditCoin(actor, coins);
  perfMark(`${PACKAGE_MARK}other coin landed`);
  // Last, so a weapon drawn for one hand is weighed against everything carried.
  const places = worn.flatMap(({ id, slot }) => {
    const item = landed.get(id);
    return item ? [{ item, slot }] : [];
  });
  if (places.length) await placeItems(actor, places);
  perfMark(`${PACKAGE_MARK}worn items placed`);
}

/**
 * What a name still waiting grants, in the shape `grantRowEntries` takes: found now if the library
 * holds it by now, reported otherwise, and a pick the player owes as one.
 * @param {import("./starting-templates.mjs").WaitingRow[]} waiting
 */
function waitingEntries(waiting) {
  const of = (kind) => waiting.filter((row) => row.kind === kind).map((row) => ({ ...row, rank: row.qty }));
  return { abilities: of("ability"), items: of("gear"), spells: of("spell") };
}

/**
 * Apply one template's full package to the actor.
 * @param {Actor} actor
 * @param {ClassItem} classItem
 * @param {import("./starting-templates.mjs").StartingTemplate} template
 * @param {object} [options]
 * @param {number|null} [options.gold] the coin actually granted; the printed
 *   `gp` when nothing overrides it (the page shows the figure it will write,
 *   and a Judge may set it there)
 */
export async function applyTemplate(actor, classItem, template, { generalRefs = [], intScore = null, gold = null } = {}) {
  const gp = (gold ?? template.gp) || 0;
  const { sp } = template;
  const report = { granted: [], items: [], unresolved: [], unidentified: [], pending: [], gp, sp, dropped: [], path: null };
  // What identifies an offer on THIS package, so the marker minted for it is
  // the same one however the row is rewritten afterwards: the class and the
  // printed band. The kind (ability or spell) is added per list at mint time.
  const offerCtx = {
    classKey: classItem?.system?.key || classItem?.name || "",
    band: String(template?.name ?? template?.rollMin ?? ""),
    classUuid: classItem?.uuid ?? "",
  };
  // The class option a template belongs to is an option of the path group
  // the class states it under, so taking the template answers that group and
  // its training follows without asking twice. Never overwrites an answer
  // already given.
  const selection = templateSelection(classItem?.system, template);
  if (selection && !actorPaths(actor)[selection.group]) {
    const merged = await setActorPath(actor, selection.group, selection.option);
    await syncClassTraining(actor, classItem, merged);
    report.path = selection;
  }
  // A template that assumes an Intellect bonus its character does not have
  // prints more than they may hold. The book names the entries to remove
  // rather than leaving it to taste, so the drop is positional, taken before
  // anything is granted.
  const assumed = classItem?.system?.templatesAssumeIntBonus ?? 0;
  const short = intScore == null ? { profs: 0, spells: 0 } : templateShortfall(intScore, assumed, actor, classItem?.system);

  const { rows, missing, waiting } = await expandTemplate(template);
  perfMark(`${PACKAGE_MARK}package opened`);
  const { kept, dropped } = applyShortfall([...rows, ...waiting], short);
  report.dropped.push(...dropped);
  report.unresolved.push(...missing);
  await grantBundleRows(actor, kept.filter((row) => "doc" in row), report);
  await grantRowEntries(actor, waitingEntries(kept.filter((row) => !("doc" in row))), report, offerCtx);
  if (intScore !== null) await grantRowEntries(actor, { spells: bonusSpellOffers(classItem, netBonusPicks(intScore, assumed, actor)) }, report, offerCtx);
  perfMark(`${PACKAGE_MARK}offers written`);
  await grantCoin(actor, { gp, sp });
  perfMark(`${PACKAGE_MARK}coin landed`);
  for (const ref of generalRefs) await grantRanked(actor, { ref, rank: 1 }, report);
  return report;
}

/**
 * Apply a chosen class and template to a character.
 *
 * The CHOOSING happens on the character's own Scores Generator (stat-page.mjs)
 * — the page that already rolls the attributes and the template die — so this
 * takes the decisions rather than asking for them. Keeping it separate is what
 * lets the same sequence be driven from a page, a macro or a test.
 *
 * Order matters: the class lands first so the template's grants sit on a
 * character who already has their level-1 row, and the class's own first-level
 * awards land last so `grantAbility`'s dedupe can see what the template
 * already gave. A class whose `startingAge` holds a formula also rolls it, sets
 * `system.details.age` to the result and posts the roll to chat, unless the run
 * keeps what the character holds (`wipe: false`) and an age above zero is
 * already stated.
 *
 * @param {object} [options]
 * @param {boolean} [options.wipe] clear what the character already holds
 *   first. Generating a character REPLACES the last run of the page, so a
 *   class rerolled is a character rebuilt rather than a character carrying two
 *   starting packages. A Judge who means to add a second one says so on the
 *   page.
 * @returns {Promise<object|null>} the template report, or null where the class
 *   apply refused (a stub class, a dismissed damage-bonus election), in which
 *   case nothing was cleared or written
 */
export async function applyChargen(actor, cls, template, options = {}) {
  return actor && cls ? drawnOnce(actor, () => buildCharacter(actor, cls, template, options)) : null;
}

/** `applyChargen`'s own writes, the character's open windows held. */
async function buildCharacter(actor, cls, template, { generalRefs = [], awardPicks = [], roll = null, gold = null, wipe = true }) {
  const intScore = Number(actor.system?.scores?.int?.value) || 0;

  // Whatever the class apply would refuse on is settled before the sheet is
  // cleared, so a refusal leaves the character as it was.
  const ready = await readyToApply(actor, cls);
  if (!ready.ok) return null;

  if (wipe) {
    const ids = actor.items.map((i) => i.id);
    if (ids.length) await actor.deleteEmbeddedDocuments("Item", ids);
    // The previous run's path answers and closed rungs live in the flag, not on
    // items; left in place they would pre-answer the new template's variant.
    // An empty object merges into the stored answers and leaves them in place;
    // only a deletion clears them. An array replaces wholesale.
    await actor.update({
      [`flags.${MODULE_ID}.${FLAG_CLASSES}.paths`]: unset(),
      [`flags.${MODULE_ID}.${FLAG_CLASSES}.awardsTaken`]: [],
    });
  }

  // Chargen rolls no hit dice of its own, so the 1st-level total is built here:
  // one roll of the class's own die, read at the imported floor, with
  // Constitution applied after it and its own per-die floor of one
  // (hitpoints.mjs). Without it a generated character keeps whatever hit points
  // the bare actor was created with — no die, no floor and no Constitution.
  // Every 1st-level choice rung leaves this page closed: either the package
  // answered it (its printed proficiencies ARE the character's starting ones)
  // or the player answered it in the picks column. Recording that is what stops
  // the class picker — which asks for the whole ladder up to a level — from
  // putting a generated character's opening choices to them a second time.
  const answered = (cls.system.awards ?? [])
    .map((award, index) => ({ award, key: awardKey(award, index) }))
    .filter(({ award }) => (award.atLevel ?? 1) === 1 && award.kind === "choice")
    .map(({ key }) => key);
  const applied = await applyClass(actor, cls, { level: 1, confirm: false, rebuildVitals: true, answered, election: ready.election });
  if (!applied?.applied) return null;

  // A class that prints a starting age sets the character's age with its own
  // roll, posted to chat. A refused apply above rolls nothing, and a run that
  // keeps what the character holds keeps a stated age.
  const startingAge = startingAgeOf(cls);
  if (startingAge && (wipe || !(Number(actor.system?.details?.age) > 0))) {
    const age = await rollStartingAge(actor, startingAge);
    // The roll owes no old-age save: the watermark moves with the age in the one write,
    // and today's date on the world clock is the birthday (none where there is no calendar).
    if (age !== null) await actor.update({ "system.details.age": age, ...watermarkUpdate(age), ...stampBirthday() });
  }

  // No template is a build made the Judges Journal's way (JJ Ch. 16,
  // Generating Characters without Templates): no package, so no equipment and
  // no spellbook, every proficiency the character is owed chosen rather than
  // printed, and a gold roll to outfit themselves with.
  let report;
  if (template) {
    report = await applyTemplate(actor, cls, template, { generalRefs, intScore, gold });
  } else {
    report = { granted: [], items: [], unresolved: [], unidentified: [], pending: [], gp: Number(gold) || 0, sp: 0, dropped: [] };
    for (const ref of generalRefs) await grantRanked(actor, { ref, rank: 1 }, report);
    await grantCoin(actor, { gp: report.gp });
  }
  // The class's own first-level awards land with the template: every fixed
  // award granted, every pick taken above granted as chosen. The Nth rung
  // printing a ref owes the Nth copy and grantAbility grants up to that count,
  // so a power the template already carried is not doubled.
  const startingGrants = [];
  // Adventuring is free with every class (RR Ch. 3 §III.4), so it is granted
  // rather than offered as a pick.
  await grantAdventuring(actor, startingGrants);
  const { before, after } = roundPicks(awardsAt(actor, cls, 1, rungsTaken(actor)).fixed.filter((rung) => !rung.needs), awardPicks);
  await grantFixed(actor, before, startingGrants);
  // The picks arrive without their rungs, so each takes the proficiency type
  // the 1st-level rungs offering it agree on.
  const pickLists = awardPicks?.length ? await choiceLists() : null;
  for (const ref of awardPicks ?? []) {
    await grantAbility(actor, ref, startingGrants, { proficiencyType: offeredProficiencyType(cls, 1, ref, pickLists), learned: learnedBy(cls, null) });
  }
  await grantFixed(actor, after, startingGrants);
  await grantDependents(actor, cls, 1, startingGrants);
  // Tongues are owed at 1st level like everything else here, and a generated
  // character was getting none: the granting rides `applyClass`'s grantAwards
  // flag, which only the paths that SET a level pass — and chargen sets its own
  // 1st level. Granted here rather than by passing that flag, because the flag
  // means "hand over the whole award ladder up to this level", which is not
  // what a 1st-level build is asking for. Runs after the template so the
  // Intellect the slots are counted from is the one the character ended with.
  await grantLanguages(actor, cls, startingGrants);
  const repertoire = await owedRepertoire(actor, cls, 1);
  await grantRepertoire(actor, repertoire);
  await writeStartingBook(actor);
  report.granted.push(...startingGrants.filter((g) => !g.missing).map((g) => g.name));
  report.unresolved.push(...startingGrants.filter((g) => g.missing).map((g) => g.name));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: noticeCard("begins", `<p>${game.i18n.format(`${LANG_PREFIX}.chargen.chat`, {
      name: actor.name,
      class: cls.name,
      template: template?.name ?? game.i18n.localize(`${LANG_PREFIX}.chargen.manualPackage`),
      roll: roll ?? "—",
    })}</p><p>${[...report.granted, ...report.items].map((n) => foundry.utils.escapeHTML(n)).join(", ")}${
      coinLine(report) ? ` — ${coinLine(report)}` : ""
    }</p>${repertoireHtml(repertoire)}${
      // What the template printed but this character may not hold is said out
      // loud — a silently shorter starting package reads as a missing import.
      report.dropped.length
        ? `<p><em>${game.i18n.localize(`${LANG_PREFIX}.chargen.dropped`)}</em> ${report.dropped
          .map((n) => foundry.utils.escapeHTML(n))
          .join(", ")}</p>`
        : ""
    }${
      // A pick the package OFFERS is not a thing granted and not a thing that
      // failed to resolve — it is something the player still owes an answer
      // to, and it is said as its own line so it is not read as either.
      report.pending.length
        ? `<p><em>${game.i18n.localize(`${LANG_PREFIX}.chargen.pending`)}</em> ${report.pending
          .map((n) => foundry.utils.escapeHTML(n))
          .join(", ")}</p>`
        : ""
    }${
      // Granted, and not usable as the class intended: distinct from unresolved
      // (nothing arrived) and from pending (an answer is owed), so it gets its
      // own line rather than being folded into either.
      report.unidentified?.length
        ? `<p><em>${game.i18n.localize(`${LANG_PREFIX}.chargen.unidentified`)}</em> ${report.unidentified
          .map((n) => foundry.utils.escapeHTML(n))
          .join(", ")}</p>`
        : ""
    }${report.unresolved.length ? `<p><em>?</em> ${report.unresolved.map((n) => foundry.utils.escapeHTML(n)).join(", ")}</p>` : ""}`),
  });
  return report;
}
