/* global game, foundry, Hooks, ChatMessage, fromUuid, CONFIG */
/**
 * Chargen: applying a starting template — the printed selection rule, the
 * Intellect accounting, and the named-item skinning layer.
 *
 * RAW (RR p.23): roll the template die, then take the rolled template or any template
 * from a LOWER band, never a higher one; a Judge may allow a straight pick.
 * The rolling and the choosing happen on the character's own Scores Generator
 * ([stat-page.mjs](stat-page.mjs)); this file applies what was chosen —
 * proficiencies as owned abilities (a printed rank N grants N copies — the
 * family's taken-multiple-times convention), equipment as SKINS — the
 * printed descriptor becomes the item's name over the base item's mechanics
 * — coin as a money item, and the Intellect bonus general picks.
 *
 * A template bound to a materialized bundle grants the bundle's linked world
 * documents instead — the repairable layer template-packages.mjs owns, which
 * also owns base resolution and the skinning payloads for a template with no
 * bundle.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_CLASSES } from "./constants.mjs";
import { findByRefAsync } from "./registry.mjs";
import { applyClass, readyToApply, syncClassTraining } from "./apply.mjs";
import { templateSelection, setActorPath, actorPaths } from "./paths.mjs";
import { awardKey, choiceLists, grantAbility, grantAdventuring, offeredProficiencyType, rankedCopies, refOf } from "./grants.mjs";
import { isOffer, mintPendingChoices } from "./pending-choices.mjs";
import { grantLanguages } from "./languages.mjs";
import { ACTOR_TYPE, ITEM_TYPE, SELECTION_VOCAB_SET, slug } from "../lib/vocab.mjs";
import { coinTemplate, creditCoin, ownCoin } from "../lib/money.mjs";
import { bundleSizeOf, stackCountOf } from "../lib/item-model.mjs";
import { resolveBase, templateItemName, buildGearData, expandTemplate, applyShortfall } from "./template-packages.mjs";
import { isUnidentifiedWeapon } from "../equipment/profiles.mjs";
import { elementOf, unset } from "../lib/util.mjs";
import { libraryRows } from "../lib/library.mjs";
import { stripForCopy } from "../lib/doc-copy.mjs";
import { rollStartingAge, startingAgeOf } from "./starting-age.mjs";
import { watermarkUpdate } from "../character-sheet/old-age-schedule.mjs";
import { stampBirthday } from "../character-sheet/birthday.mjs";

// The base-resolution and skinning layer lives in template-packages.mjs (the
// materializer resolves once, at import; this file resolves at grant time only
// on the legacy row path). Re-exported so consumers keep one import site.
export { resolveBase, templateItemName };

const fold = slug;

/**
 * The money items the system's own coin bookkeeping recognises, by name.
 *
 * `Actor#manageMoney` finds a coin pile BY NAME and by nothing else, so these
 * are the names a purse has to carry to be reachable afterwards.
 */
const PURSES = { gp: "gold", sp: "silver" };

/** Coin written the way a page prints it: "34 gp, 5 sp", or "" for nothing. */
export const coinLine = (coin = {}) =>
  Object.keys(PURSES)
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
 * @param {object} coin - amounts by denomination key (`gp`, `sp`)
 */
export async function grantCoin(actor, coin = {}) {
  const credits = [];
  for (const [key, name] of Object.entries(PURSES)) {
    const count = Number(coin[key]) || 0;
    if (!count) continue;
    const purse = ownCoin(actor).find((i) => String(i.name).toLowerCase() === name);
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
 * The bonus general picks an Intellect score earns (RR Ch. 2 sidebar): the
 * system's own Intellect modifier, never below zero, so the system and this
 * count cannot disagree.
 *
 * With an `actor` the figure is its prepared Intellect modifier; without one
 * (a score still being generated) it is the system's modifier for `intScore`,
 * `CONFIG.Actor.dataModels.character.getAttributeModifier`.
 *
 * @param {number} intScore the Intellect score
 * @param {object|null} [actor] a character whose own score the figure is for
 */
export function intBonusPicks(intScore, actor = null) {
  const held = actor?.system?.scores?.int?.mod;
  const mod = typeof held === "number"
    ? held
    : CONFIG.Actor?.dataModels?.[ACTOR_TYPE.character]?.getAttributeModifier?.(Number(intScore) || 0);
  return Math.max(0, Number(mod) || 0);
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
  Math.max(0, intBonusPicks(intScore, actor) - (Number(assumed) || 0));

/**
 * What a template hands out that its character cannot hold (RR Ch. 2 §II.1).
 *
 * A studious spellcaster whose Intellect bonus is below the one its templates
 * assume is handed more proficiencies and spells than they may hold, and the
 * procedure says which to remove: the bonus proficiency is the one listed LAST
 * and the bonus spell is the one listed SECOND. Returns how many of each to
 * drop — zero for every class whose templates assume nothing, which is most of
 * them.
 */
export function templateShortfall(intScore, assumed = 0, actor = null) {
  const short = Math.max(0, (Number(assumed) || 0) - intBonusPicks(intScore, actor));
  return { profs: short, spells: short };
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
 * equipment as skins resolved at grant time, spells by uuid or world name.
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
  const payloads = [];
  for (const entry of items) payloads.push((await buildGearData(entry)).data);
  if (payloads.length) {
    await actor.createEmbeddedDocuments("Item", payloads);
    // Named as printed: a quiver of twenty arrows is one quiver on the card.
    report.items.push(...payloads.map((p) => {
      const printed = Math.ceil((stackCountOf(p) ?? 1) / bundleSizeOf(p));
      return printed > 1 ? `${p.name} ×${printed}` : p.name;
    }));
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
    } else if (name) {
      report.unresolved.push(name);
    }
  }
}

/**
 * Grant a bundle's resolved rows: each linked document cloned onto the actor
 * — an ability as rank-N copies stamped `grantedFrom` so a re-apply
 * recognises them, gear with the row's quantity (stackables on the quantity
 * field, the rest as copies — the same shape core's own bundle drop makes),
 * spells as spell items. A money item a Judge placed in the bundle IS the
 * coin: it lands as printed and the caller skips the row's gp/sp.
 * @returns {Promise<boolean>} whether money items paid the coin
 */
async function grantBundleRows(actor, rows, report) {
  let paidCoin = false;
  for (const r of rows) {
    const data = stripForCopy(r.doc.toObject());
    const quantity = Math.max(1, r.quantity || 1);
    if (r.type === ITEM_TYPE.ability) {
      const mine = data.flags?.[MODULE_ID] ?? {};
      data.flags = { ...data.flags, [MODULE_ID]: { ...mine, grantedFrom: mine.grantedFrom ?? refOf(r.doc) } };
      const copies = Array.from({ length: quantity }, () => foundry.utils.deepClone(data));
      await actor.createEmbeddedDocuments("Item", copies);
      report.granted.push(copies.length > 1 ? `${data.name} ×${copies.length}` : data.name);
    } else if (r.type === ITEM_TYPE.spell) {
      await actor.createEmbeddedDocuments("Item", [data]);
      report.granted.push(data.name);
    } else if (r.type === ITEM_TYPE.money) {
      // Coin lands on the character's row of its own kind, never a second.
      await creditCoin(actor, [{ source: data, count: quantity }]);
      report.items.push(quantity > 1 ? `${data.name} ×${quantity}` : data.name);
      paidCoin = true;
    } else if (r.type === ITEM_TYPE.item) {
      // The bundle lists what it prints (one quiver); a row with a bundle size
      // is counted in its units (`bundleSizeOf`: the quiver's arrows).
      foundry.utils.setProperty(data, "system.quantity", quantity * bundleSizeOf(data));
      await actor.createEmbeddedDocuments("Item", [data]);
      report.items.push(quantity > 1 ? `${data.name} ×${quantity}` : data.name);
    } else {
      const copies = Array.from({ length: quantity }, () => foundry.utils.deepClone(data));
      await actor.createEmbeddedDocuments("Item", copies);
      report.items.push(copies.length > 1 ? `${data.name} ×${copies.length}` : data.name);
    }
  }
  return paidCoin;
}

/**
 * Apply one template's full package to the actor: bundle-first when a row is
 * bound to a materialized bundle, else the unchanged legacy row path.
 *
 * @param {object} [options]
 * @param {number|null} [options.gold] the coin actually granted; the printed
 *   `gp` when nothing overrides it (the page shows the figure it will write,
 *   and a Judge may set it there)
 */
export async function applyTemplate(actor, classItem, template, { generalRefs = [], intScore = null, gold = null } = {}) {
  const gp = Number(gold ?? template.gp) || 0;
  const sp = Number(template.sp) || 0;
  const report = { granted: [], items: [], unresolved: [], unidentified: [], pending: [], gp, sp, dropped: [], path: null };
  // What identifies an offer on THIS package, so the marker minted for it is
  // the same one however the row is rewritten afterwards: the class and the
  // printed band. The kind (ability or spell) is added per list at mint time.
  const offerCtx = {
    classKey: classItem?.system?.key || classItem?.name || "",
    band: String(template?.name ?? template?.rollMin ?? ""),
    classUuid: classItem?.uuid ?? "",
  };
  // A template's printed variant annotation is an option of the path group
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
  const short = intScore == null ? { profs: 0, spells: 0 } : templateShortfall(intScore, assumed, actor);

  const expanded = template?.bundle ? await expandTemplate(template) : { bundle: null, rows: [], missing: [] };
  if (expanded.bundle && (expanded.rows.length || expanded.missing.length)) {
    const { kept, dropped } = applyShortfall(expanded.rows, short);
    report.dropped.push(...dropped);
    report.unresolved.push(...expanded.missing);
    const paidCoin = await grantBundleRows(actor, kept, report);
    // What stayed on the row is what the package could not carry — granted
    // now if a ref answers, reported otherwise. Disjoint from the bundle by
    // construction (materializing removes exactly what it bundled), so
    // nothing is handed over twice. No second shortfall: it was taken above,
    // on the bundle's own order.
    await grantRowEntries(actor, template, report, offerCtx);
    if (paidCoin) {
      report.gp = 0;
      report.sp = 0;
    } else {
      await grantCoin(actor, { gp, sp });
    }
  } else {
    let abilities = [...(template.abilities ?? [])];
    if (short.profs > 0) {
      const kept = abilities.slice(0, Math.max(0, abilities.length - short.profs));
      for (const gone of abilities.slice(kept.length)) report.dropped.push(gone.name || gone.ref);
      abilities = kept;
    }
    // The bonus spell is the one listed SECOND, so a shortfall removes that
    // entry rather than the last — the spellbook's first spell is the one
    // every character of the class begins with.
    const spells = [...(template.spells ?? [])];
    if (short.spells > 0 && spells.length > 1) {
      const removed = spells.splice(1, Math.min(short.spells, spells.length - 1));
      for (const gone of removed) report.dropped.push(gone.name || gone.uuid);
    }
    await grantRowEntries(actor, { abilities, items: template.items ?? [], spells }, report, offerCtx);
    // The template names the coin a character starts with, so this is the one
    // write of it. Core's own gold row adds to a money item the character
    // ALREADY owns and returns silently when they own none — which is every
    // character being generated — so there is nothing here to double.
    await grantCoin(actor, { gp, sp });
  }
  for (const ref of generalRefs) await grantRanked(actor, { ref, rank: 1 }, report);
  return report;
}

/** The templates a template roll legally offers: the rolled band and every lower one. */
export const legalTemplates = (templates, roll) =>
  templates.filter((t) => t.rollMin <= roll).sort((a, b) => a.rollMin - b.rollMin);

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
export async function applyChargen(
  actor,
  cls,
  template,
  { generalRefs = [], awardPicks = [], roll = null, gold = null, wipe = true } = {},
) {
  if (!actor || !cls) return null;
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
  const firstFixed = (cls.system.awards ?? []).filter((x) => x.atLevel === 1 && x.kind === "fixed" && x.ref);
  for (const [index, a] of firstFixed.entries()) {
    const copies = firstFixed.slice(0, index + 1).filter((x) => x.ref === a.ref).length;
    await grantAbility(actor, a.ref, startingGrants, { upTo: copies });
  }
  // The picks arrive without their rungs, so each takes the proficiency type
  // the 1st-level rungs offering it agree on.
  const pickLists = awardPicks?.length ? await choiceLists() : null;
  for (const ref of awardPicks ?? []) {
    await grantAbility(actor, ref, startingGrants, { proficiencyType: offeredProficiencyType(cls, 1, ref, pickLists) });
  }
  // Tongues are owed at 1st level like everything else here, and a generated
  // character was getting none: the granting rides `applyClass`'s grantAwards
  // flag, which only the paths that SET a level pass — and chargen sets its own
  // 1st level. Granted here rather than by passing that flag, because the flag
  // means "hand over the whole award ladder up to this level", which is not
  // what a 1st-level build is asking for. Runs after the template so the
  // Intellect the slots are counted from is the one the character ended with.
  await grantLanguages(actor, cls, startingGrants);
  report.granted.push(...startingGrants.filter((g) => !g.missing).map((g) => g.name));
  report.unresolved.push(...startingGrants.filter((g) => g.missing).map((g) => g.name));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<p>${game.i18n.format(`${LANG_PREFIX}.chargen.chat`, {
      name: actor.name,
      class: cls.name,
      template: template?.name ?? game.i18n.localize(`${LANG_PREFIX}.chargen.manualPackage`),
      roll: roll ?? "—",
    })}</p><p>${[...report.granted, ...report.items].map((n) => foundry.utils.escapeHTML(n)).join(", ")}${
      coinLine(report) ? ` — ${coinLine(report)}` : ""
    }</p>${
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
    }${report.unresolved.length ? `<p><em>?</em> ${report.unresolved.map((n) => foundry.utils.escapeHTML(n)).join(", ")}</p>` : ""}`,
  });
  return report;
}

/** A skinned item's sheet names what it is an instance of. */
function onRenderItemSheet(app, element) {
  const root = elementOf(element);
  if (!root) return;
  const doc = app.document;
  const skin = doc?.flags?.[MODULE_ID]?.skin;
  if (!skin?.baseName || root.querySelector(".acks-extras-classes-skinbadge")) return;
  const badge = document.createElement("p");
  badge.className = "acks-extras-classes-skinbadge hint";
  badge.textContent = skin.embellishment
    ? game.i18n.format(`${LANG_PREFIX}.skin.badgeEmbellished`, { embellishment: skin.embellishment, base: skin.baseName })
    : game.i18n.format(`${LANG_PREFIX}.skin.badge`, { base: skin.baseName });
  const anchor = root.querySelector(".sheet-header, header") ?? root.firstElementChild;
  anchor?.insertAdjacentElement("afterend", badge);
}

/**
 * Register the chargen hooks (called once from classes/module.mjs).
 *
 * There is no dice control beside the class picker any more: the character's
 * own Scores Generator already rolls the attributes and the template die, so a
 * second button opening a second dialog asked the same questions twice and
 * rolled the template a second time. The page carries the whole of chargen
 * (stat-page.mjs); what remains here is the skin badge.
 */
export function registerChargen() {
  Hooks.on("renderApplicationV2", onRenderItemSheet);
}
