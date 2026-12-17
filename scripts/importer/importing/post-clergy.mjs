/**
 * A divine-caster variant of a hosted post, built from staging records: the
 * Foundry-free transform. A variant is a copy of the stored class its map row
 * names (`base`, a published crusader or priestess) with what the post states
 * of it written over the copy: the weapon and fighting-style training, the
 * class powers, the spell list, the code of behavior and the description. Every
 * other part of the base, its chassis and tables, is the base's own and stays.
 *
 * It reads the post's staging records, the row's references and the stored
 * classes the world holds (`world.sibling`); no page is opened and the build
 * tables are not asked for. A base the world does not hold is not built: the
 * report names the class id. The base's level-1 class powers are replaced by
 * the ones the section lists, except the power the post's shared section names
 * as given to every variant, which stays; the base's later awards stay whole.
 * The spell list is the section's own printed list, each name resolved by
 * `world.spell` (a slash double resolves each side: `resolveSpellName`). A name
 * that resolves nowhere is kept by name in the builder notes and counted: a list
 * holds references only.
 *
 * A name that resolves nowhere is a spell the post names and no book prints:
 * the variant's list carries a spell made for it (`mintedSpell`), a copy of the
 * stored spell it follows (`mintSpell`) at the level the list prints, so a
 * book that prints the name later is found first and the list moves to it. The
 * level each listed spell stands at in this class is recorded beside the list
 * (`spellLevels`), since a spell is printed at one level and a class's list
 * may place it at another.
 */
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { trainingIsBlank } from "../../classes/training-logic.mjs";
import { MODULE_ID } from "../constants.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { foldLabel, printKey } from "../printed-name.mjs";
import { bookText } from "../prose.mjs";
import { mintSpell, resolveSpellName, wordsApart } from "../../magic/spell-names.mjs";
import { coreFieldsFrom } from "../../magic/spell-logic.mjs";
import { FLAG_SPELL, SPELL_TYPE } from "../../magic/constants.mjs";
import { ARB_CREDIT, ARB_SOURCE, postOf } from "../arb/posts.mjs";

/** The picture a spell made with no stored spell to follow wears. */
const MINTED_SPELL_ICON = "icons/sundries/scrolls/scroll-bound-sealed-black-orange.webp";

/** The cookbook id of the spell made for a printed name: one per name, whichever list prints it. */
export const mintedSpellId = (name) => `def.spell.arb${printKey(name)}`;
import { COMMUNITY_EDITION, classIdOf, trainingOf } from "./post-classes.mjs";
import { clausesOf } from "./post-class-parts.mjs";

/** The characters a plain-text line is escaped in before it is set in markup. */
const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"]]);

/** A plain-text line as markup text. */
const escaped = (text) => [...String(text ?? "")].map((c) => ESCAPES.get(c) ?? c).join("");

/**
 * The spells a section prints, by block: each block's level record and the
 * spell records after it, in reading order.
 *
 * @param {object[]} records the section's `spellLevel` and `spells` records
 * @returns {{level: string, names: string[]}[]}
 */
function printedSpells(records) {
  const blocks = [...new Set(records.map((r) => r.in.block))].sort((a, b) => a - b);
  return blocks.map((block) => {
    const own = records.filter((r) => r.in.block === block).sort((a, b) => a.in.at - b.in.at);
    return { level: own.find((r) => r.field === "spellLevel")?.value ?? "", names: own.filter((r) => r.field === "spells" && r.as === "spell").map((r) => r.value) };
  });
}

/**
 * The divine-caster variant a map row builds, as creation data and a report.
 *
 * @param {object} o
 * @param {object} o.row the post's section row: its `base` (the class it copies)
 * @param {object[]} o.records the post's staging records, the shared section's among them
 * @param {string} o.slug the post's slug
 * @param {object} o.world what the world holds: `sibling(id)` (a stored class's `{name, system, flags, training}` or null), `power(name)` and `proficiency(name)` (`{ref}` or null), `spell(name)` (`{ref}` or null), `printed(name)` (whether a book prints a spell of the name, held or not), `stored` (the spells the libraries hold, `{ref, name, level, reversedName}` each), `label(name)` (the edition's document name) and `trainingEffect(name, training)`
 * @returns {{data: object|null, report: object, powers: object[], spells: object[]}} `spells` are the spells made for the list's unresolved names (`{ref, name, level, kind, base}`); `data` is null where the base class is not in the world (`report.missing`)
 */
export function clergyClass({ row, records, slug, world }) {
  const id = classIdOf(row);
  const mine = records.filter((r) => r.entry === row.id);
  const of = (field) => mine.filter((r) => r.field === field);
  const report = { id, row: row.id, name: "", built: false, missing: [], issues: [], compare: {}, adjusted: null, dropped: [], unresolved: 0, nameOnly: 0, blank: [], counts: {}, awards: { printed: 0, unresolved: 0 }, spells: { listed: 0, resolved: 0, unresolved: 0, from: "" } };
  const printed = of("name")[0]?.value ?? "";
  report.name = printed;
  if (!printed) return { data: null, report: { ...report, missing: [{ figure: "name" }] }, powers: [] };
  const base = world.sibling(row.base);
  if (!base) return { data: null, report: { ...report, missing: [{ figure: "class", value: row.base }] }, powers: [] };

  const notes = [];
  const baseRefs = (base.system.awards ?? []).map((a) => a.ref).filter(Boolean);
  const lookup = (name) => world.power(name, baseRefs) ?? world.proficiency?.(name) ?? null;

  /* ---- awards: the base's, with its level-1 class powers replaced by the section's ---- */
  const held = structuredClone(base.system.awards ?? []);
  const common = records.find((r) => r.field === "commonPower");
  const keepRef = common ? (lookup(common.value)?.ref ?? null) : null;
  if (!keepRef) {
    report.dropped.push("commonPower");
    notes.push("class powers: the shared power was not found, so the copied class's level-1 powers stand as they were");
  }
  const firsts = held.filter((a) => a.atLevel === 1);
  // Without the shared power resolved, nothing says which level-1 award stays: the base's all stand.
  const stays = keepRef ? firsts.filter((a) => a.ref === keepRef) : firsts;
  const awards = held.filter((a) => a.atLevel !== 1 || stays.includes(a));
  const given = new Set(awards.filter((a) => a.atLevel === 1).map((a) => a.ref).filter(Boolean));
  if (keepRef) {
    for (const group of clausesOf(of("classPowers"))) {
      const power = group.find((r) => r.as === "power");
      if (!power) continue;
      report.awards.printed++;
      const note = group.filter((r) => r.as === "qualifier").map((r) => r.value).join(" ");
      const hit = lookup(power.value);
      if (!hit) {
        report.awards.unresolved++;
        report.unresolved++;
        report.nameOnly++;
        awards.push({ atLevel: 1, kind: "fixed", ref: "", name: power.value, note });
      } else if (!given.has(hit.ref)) {
        given.add(hit.ref);
        const own = firsts.find((a) => a.ref === hit.ref);
        awards.push(own ? { ...own, note: [own.note, note].filter(Boolean).join(" ") } : { atLevel: 1, kind: "fixed", ref: hit.ref, name: "", note });
      }
    }
  }
  awards.sort((a, b) => a.atLevel - b.atLevel);

  /* ---- the spell list: the section's own printed list, each name resolved ---- */
  const printedLists = printedSpells([...of("spellLevel"), ...of("spells")]);
  const refs = [];
  const levels = new Map();
  const made = new Map();
  const seen = new Set();
  const find = (name) => world.spell(name)?.ref ?? null;
  const listed = new Set(printedLists.flatMap(({ names }) => names.flatMap((name) => resolveSpellName(name, find).hits.map((h) => h.ref))));
  for (const { level, names } of printedLists) {
    const at = Number.parseInt(level, 10);
    const put = (ref) => {
      if (refs.includes(ref)) return;
      refs.push(ref);
      if (Number.isFinite(at)) levels.set(ref, at);
    };
    for (const name of names) {
      if (seen.has(foldLabel(name))) continue;
      seen.add(foldLabel(name));
      const { hits, misses } = resolveSpellName(name, find);
      for (const { ref } of hits) put(ref);
      for (const miss of misses) {
        const follows = mintSpell(miss, Number.isFinite(at) ? at : null, world.stored ?? [], listed);
        // A name another book prints is that book's, so a copy of a like spell never stands for it.
        const { kind, base: followed } = follows.kind === "substitute" && world.printed?.(miss) ? { kind: "none", base: null } : follows;
        const ref = mintedSpellId(miss);
        if (!made.has(ref)) made.set(ref, { ref, name: miss, level: Number.isFinite(at) ? at : null, kind, base: followed ? { ref: followed.ref, name: followed.name } : null, unprinted: !followed && Boolean(world.unprinted?.(miss)) });
        put(ref);
      }
    }
  }
  report.spells = { listed: seen.size, resolved: refs.length - made.size, minted: made.size, from: "printed" };
  const spellLevels = [...levels].map(([ref, level]) => ({ ref, level }));
  const casting = structuredClone(base.system.casting ?? []).map((t) => (t.key === "divine" || (base.system.casting ?? []).length === 1 ? { ...t, spellList: [...refs], spellLevels } : t));
  if (!casting.length) report.dropped.push("casting");

  /* ---- training: the section's weapons and styles over the base's armour ---- */
  const { training: stated, blank } = trainingOf([...of("weapons"), ...of("fightingStyles")]);
  const training = { weapons: stated.weapons, armour: base.training?.armour ?? "", styles: stated.styles };
  report.blank = blank;
  if (blank.includes("weapons")) notes.push(`weapons: ${of("weapons").map((r) => r.value).join(", ")}`);
  if (blank.includes("styles")) notes.push(`fighting styles: ${of("fightingStyles").map((r) => r.value).join(", ")}`);

  /* ---- the code of behavior and the description ---- */
  const items = of("codeOfBehavior").map((r) => r.value);
  const code = items.length ? `<ul>${items.map((t) => `<li>${escaped(t)}</li>`).join("")}</ul>` : (base.system.codeOfBehavior ?? "");
  const credit = postOf(slug);
  const cite = credit ? `${credit.credit}: ${credit.title}` : ARB_CREDIT;
  const inventory = structuredClone(base.system.inventory ?? {});
  const dropped = new Set(firsts.filter((a) => !stays.includes(a)).map((a) => a.ref));
  inventory.powers = [...new Set([...(inventory.powers ?? []).filter((r) => !dropped.has(r)), ...awards.map((a) => a.ref).filter((r) => String(r).startsWith("def.power."))])];
  // The sibling's own `source` (its Judge's page) is not copied: the new class's is its own to set.
  const { source: _siblingSource, ...baseSystem } = structuredClone(base.system);
  const system = {
    ...baseSystem,
    key: `${foldLabel(printed)}-${COMMUNITY_EDITION}`,
    description: bookText(of("note").map((r) => r.value), cite, { id, url: credit?.url ?? "" }),
    awards,
    inventory,
    casting,
    codeOfBehavior: code,
  };
  if (notes.length) system.builder = { ...system.builder, notes: [system.builder?.notes, ...notes].filter(Boolean).join("\n") };
  report.templates = Array.isArray(base.system.templates) ? base.system.templates.length : 0;
  const data = {
    name: world.label(printed),
    ...(row.icon ? { img: row.icon } : {}),
    type: CLASS_TYPE,
    system,
    ...(trainingIsBlank(training) ? {} : { effects: [world.trainingEffect(printed, training)] }),
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id, book: ARB_SOURCE, cite, edition: COMMUNITY_EDITION, ...(credit ? { url: credit.url } : {}) }, { run: false, require: ["id", "book", "cite"] }),
        ...(base.flags?.[MODULE_ID]?.tongues ? { tongues: base.flags[MODULE_ID].tongues } : {}),
        minted: true,
      },
    },
  };
  report.built = true;
  return { data, report, powers: [], spells: [...made.values()] };
}

/**
 * The spell document made for a name a post's list prints and no library holds,
 * as creation data: a copy of the stored spell it follows (its school, range,
 * duration, rolls, effects and type) under the printed name, at the level the
 * list prints and divine, with a one-line lead in the module's words saying
 * which spell it follows (or reverses) and linking it, and the followed spell's
 * id on the `follows` of its cookbook flag, and the followed spell's own text after it. With no stored spell to follow it
 * carries the lead and the list level alone. A summon row of the followed spell is kept with the creature the made
 * spell's own words name in the followed creature's place (`creature`), and left out where they name none, so a
 * made spell never calls the creature it was copied with. The lead says so where the System Compatibility Guide lists the name as one
 * ACKS II does not print (`unprinted`, SCG p. 5).
 *
 * @param {object} o
 * @param {{ref: string, name: string, level: number|null, kind: string, unprinted: boolean}} o.mint one of `clergyClass`'s `spells`
 * @param {{ref: string, name: string, uuid: string, img: string, system: object, flags: object}|null} o.base the followed spell's document data, or null
 * @param {string} o.slug the post's slug
 * @param {function(string): string|null} [o.creature] the one creature id a word names
 * @param {{title: string, text: string}[]} [o.notes] what the author's posts print of the name
 * @returns {object} creation data, without a folder
 */
export function mintedSpell({ mint, base, slug, creature = () => null, notes = [] }) {
  const credit = postOf(slug);
  const cite = credit ? `${credit.credit}: ${credit.title}` : ARB_CREDIT;
  const own = structuredClone(base?.flags?.[MODULE_ID]?.[FLAG_SPELL] ?? {});
  const reverse = mint.kind === "reverse";
  const extras = {
    ...own,
    lists: [{ source: "divine", ...(mint.level != null ? { level: mint.level } : {}), note: "" }],
    reversible: false,
    reversedName: "",
    reverseOf: reverse ? { uuid: base?.uuid ?? "", cookbookId: base?.ref ?? "", name: base?.name ?? "" } : { uuid: "", cookbookId: "", name: "" },
    cite,
  };
  if (Array.isArray(own.effects) && mint.kind === "substitute") {
    const called = [...new Set(wordsApart(mint.name, base?.name).map(creature).filter(Boolean))];
    const ref = called.length === 1 ? called[0] : "";
    extras.effects = own.effects.flatMap((row) => (row?.type !== "summon" || !row.ref ? [row] : ref ? [{ ...row, ref }] : []));
  }
  if (reverse && own.reversedDuration) extras.duration = own.reversedDuration;
  const link = base?.uuid ? `@UUID[${base.uuid}]{${base.name}}` : "";
  const guide = mint.unprinted ? "The System Compatibility Guide lists it among the older spells with no ACKS II version (SCG p. 5)." : "";
  const lead = ["The post names this spell and prints no text for it.", guide, link && (reverse ? `It is the reversed form of ${link}.` : `It follows ${link} in everything its own name does not change.`)].filter(Boolean).join(" ");
  const system = { ...structuredClone(base?.system ?? {}), ...coreFieldsFrom(extras), description: `${bookText([lead, ...notes.map((n) => `${n.title}: ${n.text}`)], cite, { id: mint.ref, url: credit?.url ?? "" })}${base?.system?.description ?? ""}` };
  return {
    name: mint.name,
    type: SPELL_TYPE,
    img: base?.img || MINTED_SPELL_ICON,
    system,
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id: mint.ref, book: ARB_SOURCE, cite, ...(credit ? { url: credit.url } : {}), ...(base ? { follows: base.ref } : {}) }, { run: false, require: ["id", "book", "cite"] }),
        [FLAG_SPELL]: extras,
        minted: true,
      },
    },
  };
}
