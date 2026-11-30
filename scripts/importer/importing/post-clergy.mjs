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
 * The spell list is the one of the class the row's `listFrom` names, else the
 * section's printed list, each name resolved by `world.spell`. A name that
 * resolves nowhere is kept by name in the builder notes and counted: a list
 * holds references only.
 */
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { trainingIsBlank } from "../../classes/training-logic.mjs";
import { MODULE_ID } from "../constants.mjs";
import { foldLabel } from "../printed-name.mjs";
import { bookText } from "../prose.mjs";
import { ARB_CREDIT, ARB_SOURCE, postOf } from "../arb/posts.mjs";
import { COMMUNITY_EDITION, classIdOf, trainingOf } from "./post-classes.mjs";

/** The characters a plain-text line is escaped in before it is set in markup. */
const ESCAPES = new Map([["&", "&amp;"], ["<", "&lt;"], [">", "&gt;"]]);

/** A plain-text line as markup text. */
const escaped = (text) => [...String(text ?? "")].map((c) => ESCAPES.get(c) ?? c).join("");

/** The records of a list grouped by the clause they were read in, in reading order. */
function byGroup(list) {
  const out = new Map();
  for (const r of list) out.set(r.group, [...(out.get(r.group) ?? []), r]);
  return [...out.values()];
}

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
 * @param {object} o.row the post's section row: its `base` (the class it copies) and, where the later page points the list at a class, its `listFrom`
 * @param {object[]} o.records the post's staging records, the shared section's among them
 * @param {string} o.slug the post's slug
 * @param {object} o.world what the world holds: `sibling(id)` (a stored class's `{name, system, flags, training}` or null), `power(name)` and `proficiency(name)` (`{ref}` or null), `spell(name)` (`{ref}` or null), `label(name)` (the edition's document name) and `trainingEffect(name, training)`
 * @returns {{data: object|null, report: object, powers: object[]}} `data` is null where the base class is not in the world (`report.missing`)
 */
export function clergyClass({ row, records, slug, world }) {
  const id = classIdOf(row);
  const mine = records.filter((r) => r.entry === row.id);
  const of = (field) => mine.filter((r) => r.field === field);
  const report = { id, row: row.id, name: "", built: false, missing: [], issues: [], compare: {}, adjusted: null, dropped: [], unresolved: 0, nameOnly: 0, blank: [], counts: {}, awards: { printed: 0, unresolved: 0 }, spells: { listed: 0, unresolved: 0, from: "" } };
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
    for (const group of byGroup(of("classPowers"))) {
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

  /* ---- the spell list: another class's, else the section's own ---- */
  const lister = row.listFrom ? world.sibling(row.listFrom) : null;
  if (row.listFrom && !lister) {
    report.dropped.push("listFrom");
    notes.push("spell list: the class it follows is not in this world, so the list is blank");
  }
  const printedLists = printedSpells([...of("spellLevel"), ...of("spells")]);
  const refs = [];
  let listed = 0;
  const lost = [];
  if (!row.listFrom) {
    report.spells.from = "printed";
    for (const { level, names } of printedLists) {
      for (const name of names) {
        listed++;
        const hit = world.spell(name);
        if (!hit) lost.push(`${level} ${name}`);
        else if (!refs.includes(hit.ref)) refs.push(hit.ref);
      }
    }
    if (lost.length) notes.push(`spells found in no library: ${lost.join("; ")}`);
  } else report.spells.from = lister ? "class" : "none";
  report.spells.listed = listed;
  report.spells.unresolved = lost.length;
  report.spells.resolved = refs.length;
  const listOf = (t) => {
    if (!row.listFrom) return refs;
    const rows = lister?.system?.casting ?? [];
    return (rows.find((c) => c.key === t.key) ?? (rows.length === 1 ? rows[0] : null))?.spellList ?? [];
  };
  const casting = structuredClone(base.system.casting ?? []).map((t) => ({ ...t, spellList: t.key === "divine" || (base.system.casting ?? []).length === 1 ? [...listOf(t)] : t.spellList }));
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
  const system = {
    ...structuredClone(base.system),
    key: `${foldLabel(printed)}-${COMMUNITY_EDITION}`,
    source: { book: "", cite, ref: id },
    description: bookText(of("note").map((r) => r.value), cite, { id, url: credit?.url ?? "" }),
    awards,
    inventory,
    casting,
    codeOfBehavior: code,
  };
  if (notes.length) system.builder = { ...(system.builder ?? {}), notes: [system.builder?.notes, ...notes].filter(Boolean).join("\n") };
  report.templates = Array.isArray(base.system.templates) ? base.system.templates.length : 0;
  const data = {
    name: world.label(printed),
    ...(row.icon ? { img: row.icon } : {}),
    type: CLASS_TYPE,
    system,
    ...(trainingIsBlank(training) ? {} : { effects: [world.trainingEffect(printed, training)] }),
    flags: {
      [MODULE_ID]: {
        cookbook: { id, cite, edition: COMMUNITY_EDITION, credit: ARB_CREDIT, ...(credit ? { url: credit.url } : {}), source: ARB_SOURCE },
        ...(base.flags?.[MODULE_ID]?.tongues ? { tongues: base.flags[MODULE_ID].tongues } : {}),
        minted: true,
      },
    },
  };
  report.built = true;
  return { data, report, powers: [] };
}
