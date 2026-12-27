/**
 * A class of a hosted post, built from staging records: the Foundry-free
 * transform. It reads only the records a post's mapped section produced
 * (`arb/extract.mjs`), the post's map row (the references it states), and what
 * the world holds (the class builder's tables, the race documents, the
 * library's powers, the stored sibling and gains classes), and it writes the
 * creation data of one `acks-extras.class` plus a report of what could not be
 * bound. No page is opened and no prose is parsed here.
 *
 * Everything printed arrives in a record; the allocation goes through the
 * builder's own derivation (`derivePlan`) so the document is the builder's
 * answer. A figure the post states and the tables derive is compared, and the
 * stated one stands (the experience through `builder.xpAdjustment`, the level
 * cap through the table that sets it). A class whose allocation needs a table
 * row the world lacks is not built: the report names the missing row, and it
 * builds without more code once the row is imported.
 *
 * A magic letter that names one of several types (`EITHER_LETTERS`) is decided
 * from the section's own records: a progression stated as a ceremony
 * progression is the ceremonial type, one stated as a spell progression of the
 * eldritch kind is the eldritch type; a section that states neither takes the
 * type under which the allocation's derived experience equals the stated one
 * when exactly one does, and is otherwise held back, naming why. A rung that
 * carries a cost and no fraction still builds, its tradition named with blank
 * slots. A section's new powers come out as ability documents the class's
 * awards reference.
 *
 * An open read in a key attribute line leaves the field blank and the line goes
 * to `builder.notes` as printed. A requirement clause the class data cannot hold
 * (an alignment) takes no row, and the whole line goes to `builder.notes`. A reference row's omitted `racialPowers` leaves the race out of
 * the class: its race token is not built from.
 */
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { derivePlan, deriveTradition, pointsSpent, valueRow } from "../../classes/builder-logic.mjs";
import { effectiveMagicValue, racialStacking } from "../../classes/builder-powers.mjs";
import { trainingIsBlank } from "../../classes/training-logic.mjs";
import { ARMOR_LADDER } from "../../equipment/config.mjs";
import { MODULE_ID } from "../constants.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { foldLabel, printKey } from "../printed-name.mjs";
import { bookText } from "../prose.mjs";
import { VOCAB } from "../arb/terms.mjs";
import { ARB_CREDIT, ARB_SOURCE, postOf } from "../arb/posts.mjs";
import { knownWeaponGrants, readTrainingReads, trainingWords } from "../training-terms.mjs";
import { CATEGORY_LETTERS, COUNT_WORDS, EITHER_LETTERS, MAGIC_LETTERS, figureOf, inListOrder, levelOf, raceForLetters, readToken, tradeoffKeys } from "./build-terms.mjs";
import { clausesOf, pathOptions, proficiencyAwards, proficiencyList } from "./post-class-parts.mjs";

/** The edition a community class is filed under: its name suffix, key suffix and folder. */
export const COMMUNITY_EDITION = "arb";

/** The class document id a map row builds: the id it states, else one made from its ordinal. */
export const classIdOf = (row) => row.doc ?? `def.class.arb${String(row.id).slice(String(row.id).indexOf("-") + 1)}`;

/**
 * The new powers a section states, one per block that holds a new-power name,
 * with the text read beside it (a name standing inside its own text is put back
 * where it stood) and the blocks of text that follow it with no name of their
 * own. The id is built from the section's ordinal and the power's place in it,
 * so a refused section never renumbers another's. `level` is the level the
 * block states beside the name, or null.
 *
 * @param {object[]} records the section's records
 * @param {string} entry the section row's id
 * @returns {{ref: string, name: string, text: string, paragraphs: string[], level: number|null, records: object[]}[]}
 */
function newPowersOf(records, entry) {
  const ordinal = String(entry).slice(String(entry).indexOf("-") + 1);
  const fields = new Set(["newPowerName", "newPowerText", "newPowerLevel"]);
  const blocks = [...new Set(records.filter((r) => fields.has(r.field)).map((r) => r.in.block))].sort((a, b) => a - b);
  const out = [];
  for (const block of blocks) {
    const own = records.filter((r) => r.in.block === block && fields.has(r.field));
    const name = own.find((r) => r.field === "newPowerName");
    const texts = own.filter((r) => r.field === "newPowerText");
    if (!name) {
      const held = out.at(-1);
      if (held && texts.length) {
        held.paragraphs.push(...texts.map((r) => r.value));
        held.text = held.paragraphs.join(" ");
        held.records.push(...own);
      }
      continue;
    }
    const inline = texts.some((r) => r.in.at < name.in.at);
    const pieces = (inline ? own.filter((r) => r.field !== "newPowerLevel") : texts).sort((a, b) => a.in.at - b.in.at).map((r) => r.value);
    const level = own.find((r) => r.field === "newPowerLevel");
    out.push({ ref: `def.power.arb${ordinal}p${out.length + 1}`, name: name.value, text: pieces.join(" "), paragraphs: [pieces.join(" ")], level: level ? levelOf(level.value) : null, records: own });
  }
  return out;
}

/** Whether a figure is a finite number. */
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/** The levels from `after` + 1 to `last`. */
const levelsAfter = (after, last) => Array.from({ length: Math.max(0, last - after) }, (_, i) => after + 1 + i);

/** How a stated figure stands to the one the tables derive. */
const compare = (stated, derived) => (stated == null ? "unstated" : derived == null ? "underived" : stated === derived ? "agree" : "differ");

/**
 * The training a class's weapon, armour and style records state, through the
 * training vocabulary: a group with a word the vocabulary does not hold is left
 * blank whole and its records are reported.
 *
 * @returns {{training: {weapons: string[], armour: string, styles: string[]}, blank: string[], dropped: string[]}}
 */
export function trainingOf(mine) {
  const training = { weapons: [], armour: "", styles: [] };
  const blank = new Set();
  for (const r of mine.filter((x) => x.field === "weapons")) {
    if (r.as === "weaponCategory") {
      // A category the family's weapon vocabulary names stands as its own grant token.
      const token = VOCAB.weaponCategory[foldLabel(r.value)];
      if (!token) blank.add("weapons");
      else if (!training.weapons.includes(token)) training.weapons.push(token);
      continue;
    }
    if (r.as === "allWeapons") {
      if (!training.weapons.includes("all")) training.weapons.push("all");
      continue;
    }
    const words = trainingWords(r.value);
    const read = r.open || !words.length
      ? null
      : readTrainingReads({ reads: [{ group: "weapons", at: 0, n: words.length, as: r.as === "weaponGroup" ? "group" : "item" }] }, r.value);
    const grants = read?.training.weapons ?? [];
    if (grants.length) training.weapons.push(...grants);
    else blank.add("weapons");
  }
  if (blank.has("weapons")) training.weapons = [];
  // A token the weapon table does not hold is never written; the report names it.
  const known = knownWeaponGrants(training.weapons);
  training.weapons = known.weapons;
  let top = -1;
  for (const r of mine.filter((x) => x.field === "armor")) {
    const form = foldLabel(r.value);
    const rung = form === "all" || form === "allarmor" ? ARMOR_LADDER.length - 1 : ARMOR_LADDER.indexOf(VOCAB.armor[form]);
    if (rung < 0) blank.add("armour");
    else top = Math.max(top, rung);
  }
  if (!blank.has("armour") && top >= 0) training.armour = ARMOR_LADDER[top];
  for (const r of mine.filter((x) => x.field === "fightingStyles" && x.as !== "styleExcept")) {
    const key = VOCAB.style[foldLabel(r.value)];
    if (key) training.styles.push(key);
    else if (key !== "") blank.add("styles");
  }
  return { training, blank: [...blank], dropped: known.dropped };
}

/**
 * The class a map row builds, as creation data and a report.
 *
 * @param {object} o
 * @param {object} o.row the post's map row (a section row, or a reference row naming one)
 * @param {object[]} o.rows every row of the post
 * @param {object[]} o.records the post's staging records
 * @param {string} o.slug the post's slug
 * @param {object} o.world what the world holds: `tables` (the builder's), `races` (`{ref, key, name, system}`), `power(name, awarded)` (`{ref}` or null; `awarded` the base class's award refs), `classNamed(name)` (a stored class's `system` or null), `base(name)` (the `system` of the current edition's class of that name, or null), `sibling(id)` (a stored class's `{name, system, flags}` or null), `deriveInputs(builder)` (the derivation's chassis, ladder and progenitor inputs), `label(name)` (the edition's document name) and `trainingEffect(name, training)`
 * @returns {{data: object|null, report: object, powers: {ref: string, name: string, cite: string, url: string, description: string}[]}} `data` is null where a table row the allocation needs is missing (`report.missing`); `powers` are the new powers the section states, which its class's awards reference
 */
export function communityClass({ row, rows, records, slug, world }) {
  const reference = row.sameAs !== undefined;
  const source = reference ? rows.find((r) => r.id === row.sameAs) : row;
  const omit = new Set(reference ? (row.omit ?? []) : []);
  const id = classIdOf(row);
  const mine = records.filter((r) => r.entry === source?.id);
  const of = (field) => mine.filter((r) => r.field === field);
  const state = new Map();
  const mark = (list, how) => list.forEach((r) => state.set(r, how));
  const report = { id, row: row.id, name: "", built: false, missing: [], issues: [], compare: {}, adjusted: null, dropped: [], unresolved: 0, nameOnly: 0, blank: [], counts: {} };
  if (!source || !mine.length) return { data: null, report: { ...report, missing: [{ figure: "records" }] } };

  const { tables } = world;
  const sibling = row.sibling ? world.sibling(row.sibling) : null;
  if (row.sibling && !sibling) report.dropped.push("sibling");
  // A reference row is another class: it takes the name of its sibling, never the source's.
  const printed = reference ? (sibling?.printed ?? "") : (of("name")[0]?.value ?? "");
  mark(of("name"), reference ? "annotation" : "bound");
  report.name = printed;
  if (!printed) return { data: null, report: { ...report, missing: [{ figure: "name" }] } };
  const notes = [];
  const say = (label, list) => notes.push(`${label}: ${list.map((r) => r.value).join(" ")}`);
  const newPowers = newPowersOf(mine, source.id);

  /* ---- the allocation: the builder's state, every row it needs from the world's tables ---- */
  const builder = {
    enabled: true, hdValue: 0, fighting: { value: 0, sub: "", damageBonus: "" }, thievery: { value: 0, skills: [] },
    magic: [], race: { value: -1 }, tradeoffs: [], powers: [], xpAdjustment: null, notes: "",
  };
  let race = null;
  const eitherEntries = [];
  if (!tables) report.missing.push({ figure: "tables" });
  const needs = (cond, figure) => cond || report.missing.push(figure);
  for (const record of of("allocation")) {
    const token = readToken(record.value);
    mark([record], "bound");
    if (!token || !tables) continue;
    const { letters, value, sub } = token;
    const category = CATEGORY_LETTERS[letters];
    if (category === "hd") {
      builder.hdValue = value;
      needs(isNum(valueRow(tables.hd, value)?.cost), { figure: "hd", value });
    } else if (category === "fighting") {
      builder.fighting = { ...builder.fighting, value, sub };
      needs(isNum(valueRow(tables.fighting, value, sub)?.cost), { figure: "fighting", value, sub });
    } else if (category === "thievery") {
      builder.thievery.value = value;
      needs(isNum(valueRow(tables.thievery, value)?.cost), { figure: "thievery", value });
    } else if (record.as !== "raceAllocation" && (MAGIC_LETTERS[letters] || EITHER_LETTERS[letters])) {
      const type = MAGIC_LETTERS[letters] ?? "";
      const entry = { type, label: "", value, delayed: false };
      builder.magic.push(entry);
      if (type) needs(isNum(valueRow(tables.magicTypes?.[type]?.values, value)?.cost), { figure: "magic", type, value });
      else eitherEntries.push({ entry, letters });
    } else if (omit.has("racialPowers")) {
      mark([record], "reported");
      report.dropped.push("race");
    } else {
      const found = raceForLetters(letters, world.races);
      race = found.race;
      builder.race = { value };
      needs(Boolean(race) && isNum(valueRow(race.system.values, value)?.xpCost), { figure: "race", letters, value, problem: found.problem });
    }
  }
  if (report.missing.length) return { data: null, report };

  /* ---- trade-offs, the damage bonus election, key attributes, requirements ---- */
  const fightingRow = valueRow(tables.fighting, builder.fighting.value, builder.fighting.sub);
  const tradeoffs = of("tradeoff");
  const addTrade = (keys) => {
    for (const key of keys) if (!builder.tradeoffs.includes(key)) builder.tradeoffs.push(key);
  };
  for (const r of of("tradeoffPhrase")) {
    const { keys, problem } = tradeoffKeys(foldLabel(r.value), tables, fightingRow);
    mark([r], problem ? "reported" : "bound");
    if (problem) {
      say("trade", [r]);
      report.dropped.push(`tradeoff:${problem}`);
    }
    addTrade(keys);
  }
  for (const group of clausesOf(tradeoffs)) {
    const phrase = group.find((r) => r.as === "tradeoff");
    if (!phrase) {
      mark(group, "reported");
      say("trade", group);
      report.dropped.push("tradeoff");
      continue;
    }
    const { keys, problem } = tradeoffKeys(foldLabel(phrase.value), tables, fightingRow);
    mark(group, problem ? "reported" : "bound");
    if (problem) {
      say("trade", group);
      report.dropped.push(`tradeoff:${problem}`);
    }
    for (const key of keys) if (!builder.tradeoffs.includes(key)) builder.tradeoffs.push(key);
  }
  builder.tradeoffs = inListOrder(builder.tradeoffs, tables.tradeoffs);
  const sides = new Set(of("damageBonus").map((r) => foldLabel(r.value)).filter((f) => f === "melee" || f === "missile"));
  const elected = of("damageBonus").some((r) => r.as === "choice");
  if (sides.size === 1 && !elected) builder.fighting.damageBonus = [...sides][0];
  const damageAside = of("damageBonus").some((r) => r.as === "damageQualifier" || r.as === "text");
  mark(of("damageBonus"), damageAside ? "reported" : "bound");
  if (damageAside) {
    say("damage bonus", of("damageBonus"));
    report.dropped.push("damageBonus");
  }

  const keyAttributes = [];
  const keyRecords = of("keyAttributes");
  /** @typedef {{as: string, value: string}} Named */
  /** @type {(record: Named) => string | undefined} */
  const keyOf = ({ as, value }) => /** @type {Record<string, Record<string, string>>} */ (VOCAB)[as]?.[foldLabel(value)];
  if (keyRecords.every((r) => !r.open && keyOf(r))) {
    mark(keyRecords, "bound");
    for (const r of keyRecords) keyAttributes.push(keyOf(r));
  } else {
    mark(keyRecords, "reported");
    say("key attributes", keyRecords);
    report.dropped.push("keyAttributes");
  }
  const requirements = [];
  const requirementRecords = of("requirements");
  const clauses = clausesOf(requirementRecords).map((clause) => {
    if (clause.length === 1 && clause[0].as === "nothing") return { clause, rows: [] };
    const attr = clause.find((r) => r.as === "attribute" || r.as === "allAttributes" || r.as === "anyAttribute");
    const min = clause.find((r) => r.as === "minimum" || r.as === "number");
    const held = clause.length === 2 && attr && min && clause.every((r) => !r.open);
    if (!held) return { clause, rows: null };
    /** @type {Named} */
    const named = attr;
    const keys = named.as === "allAttributes" ? Object.values(VOCAB.attribute) : [keyOf(named)];
    return { clause, rows: keys.filter(Boolean).map((k) => ({ attr: k, min: figureOf(min.value) })) };
  });
  for (const { clause, rows: held } of clauses) {
    mark(clause, held ? "bound" : "reported");
    requirements.push(...(held ?? []));
  }
  if (clauses.some((c) => !c.rows)) {
    say("requirements", requirementRecords);
    report.dropped.push("requirements");
  }

  /* ---- the stated figures, compared with the derivation; the stated ones stand ---- */
  const statedXp = figureOf(of("xp")[0]?.value);
  const raceSystemEarly = race?.system ?? null;
  const progressions = [...clausesOf(of("classPowers")), ...clausesOf(of("additionalClassPowers"))].filter((g) => g.some((r) => r.as === "spellKind"));
  const statesCeremony = progressions.some((g) => g.some((r) => r.as === "ceremony"));
  const statesEldritch = progressions.some((g) => g.every((r) => !(r.as === "ceremony")) && g.some((r) => foldLabel(r.value) === "eldritch"));
  for (const { entry, letters } of eitherEntries) {
    const options = EITHER_LETTERS[letters].filter((t) => isNum(valueRow(tables.magicTypes?.[t]?.values, entry.value)?.cost));
    const byXp = options.filter((t) => {
      entry.type = t;
      return derivePlan({ builder, tables, race: raceSystemEarly, titles: [], ...world.deriveInputs(builder) }).summary.baseXp === statedXp;
    });
    const stated = statesCeremony && !statesEldritch ? "ceremonial" : statesEldritch && !statesCeremony ? "eldritch" : null;
    entry.type = stated ?? (byXp.length === 1 ? byXp[0] : "");
    report.eitherBy = stated ? "records" : byXp.length === 1 ? "xp" : "";
    report.eitherXp = byXp;
    if (!entry.type || !options.includes(entry.type)) {
      report.missing.push({ figure: "magic", type: letters, value: entry.value, problem: options.length ? (byXp.length > 1 ? "ambiguous" : "unstated") : "noTableRow" });
    }
  }
  if (report.missing.length) return { data: null, report };
  const statedMax = levelOf(of("maxLevel")[0]?.value);
  const statedDie = of("hd")[0]?.value ?? null;
  mark([...of("xp"), ...of("xpLevel"), ...of("maxLevel"), ...of("hd")], "stated");
  mark([...of("powerCount"), ...of("delayedCount"), ...of("delayedGain"), ...of("delayedLevels"), ...of("delayedAfter")], "annotation");
  // What the build line states beside its counts has no field to bind to: it is kept in the notes as printed.
  const beside = [...of("powerExtra"), ...of("delayedNote")];
  mark(beside, "reported");
  if (beside.length) say("build", beside.filter((r) => r.as !== "join"));
  const raceSystem = race?.system ?? null;
  const base = sibling?.system ?? world.base(printed);
  const titles = base?.levels ?? [];
  const derive = (b, t = tables) => derivePlan({ builder: b, tables: t, race: raceSystem, titles, ...world.deriveInputs(b) });
  const first = derive(builder);
  const capped = (cap) => {
    const budget = { ...tables.budget };
    if (builder.race.value >= 0) budget.racialCaps = [...(budget.racialCaps ?? []).filter((c) => c.points !== pointsSpent(builder)), { points: pointsSpent(builder), maxLevel: cap }];
    else budget.humanMaxLevel = cap;
    return { ...tables, budget };
  };
  report.compare = {
    xp: compare(statedXp, first.summary.baseXp),
    maxLevel: compare(statedMax, first.update.maximumLevel ?? null),
    hd: compare(statedDie && `1${statedDie}`, first.update.hitDie ?? null),
  };
  if (isNum(statedXp) && isNum(first.summary.baseXp) && statedXp !== first.summary.baseXp) {
    builder.xpAdjustment = statedXp - first.summary.baseXp;
    report.adjusted = builder.xpAdjustment;
  }
  const restate = isNum(statedMax) && report.compare.maxLevel !== "agree";
  const plan = restate || builder.xpAdjustment != null ? derive(builder, restate ? capped(statedMax) : tables) : first;
  report.issues = plan.issues.map((i) => i.key);
  const last = statedMax ?? plan.update.maximumLevel ?? null;

  /* ---- the powers: what a class gains, by group ---- */
  const awards = [];
  const baseRefs = (base?.awards ?? []).map((a) => a.ref).filter(Boolean);
  const ownPowers = new Map(newPowers.map((p) => [printKey(p.name), p.ref]));
  const lookup = (name) => (ownPowers.has(printKey(name)) ? { ref: ownPowers.get(printKey(name)) } : world.power(name, baseRefs));
  const resolve = (name, note = "") => {
    const hit = lookup(name);
    if (!hit) report.unresolved++;
    return hit ? { atLevel: 0, kind: "fixed", ref: hit.ref, name: "", note } : { atLevel: 0, kind: "fixed", ref: "", name, note };
  };
  const put = (levels, award) => levels.forEach((atLevel) => awards.push({ ...award, atLevel }));
  const gainsOf = (group, levels) => {
    const powers = group.filter((r) => r.as === "power");
    const choice = group.some((r) => r.as === "choice");
    const note = (i) => group.filter((r) => r.as === "qualifier" && group.indexOf(r) === group.indexOf(powers[i]) + 1).map((r) => r.value).join(" ");
    const qualified = group.filter((r) => r.as === "qualifier").map((r) => r.value).join(" ");
    if (group.some((r) => r.as === "spellKind" || r.as === "ceremony")) {
      mark(group, "stated");
      return;
    }
    const count = group.find((r) => r.as === "number" && group.some((p) => p.as === "power"));
    const counted = group.find((r) => r.as === "anyCount");
    if (counted && group.some((r) => r.as === "profList")) {
      put(levels, { kind: "choice", ref: "", name: "", choice: { from: "generalList", filter: "any", count: COUNT_WORDS[foldLabel(counted.value)] ?? 1, refs: [], label: "" }, note: "" });
    } else if (count) {
      put(levels, { kind: "fixed", ref: "", name: [count.value, ...powers.map((r) => r.value)].join(" "), note: qualified });
      report.nameOnly++;
    } else if (choice && powers.length > 1) {
      const hits = powers.map((r) => lookup(r.value));
      if (hits.every(Boolean)) put(levels, { kind: "choice", ref: "", name: "", choice: { from: "custom", filter: "", count: 1, refs: hits.map((h) => h.ref), label: "" }, note: qualified });
      else {
        report.nameOnly++;
        put(levels, { kind: "fixed", ref: "", name: powers.map((r) => r.value).join(" / "), note: qualified });
      }
    } else {
      const rank = group.find((r) => r.as === "rank");
      powers.forEach((r, i) => put(levels, resolve(r.value, [note(i), rank?.value].filter(Boolean).join(" "))));
    }
    mark(group, "bound");
  };
  for (const group of clausesOf(of("classPowers"))) gainsOf(group, [1]);
  const after = of("afterLevel")[0];
  for (const group of clausesOf([...of("additionalClassPowers"), ...of("afterLevel"), ...of("foundation"), ...of("foundationVerb"), ...of("foundationCost"), ...of("foundationReduction")])) {
    const own = group.filter((r) => r.field === "additionalClassPowers");
    const levels = own.filter((r) => r.as === "level").map((r) => levelOf(r.value));
    const reach = group.find((r) => r.field === "afterLevel");
    const span = reach && last ? levelsAfter(levelOf(reach.value), last) : levels;
    if (own.some((r) => r.as === "spellKind" || r.as === "ceremony")) say("progression", own);
    gainsOf(own.filter((r) => r.as !== "level"), span.length ? span : [0]);
    const place = group.find((r) => r.field === "foundation");
    if (place) {
      const verb = group.find((r) => r.field === "foundationVerb");
      const cost = group.find((r) => r.field === "foundationCost");
      const cut = group.find((r) => r.field === "foundationReduction");
      const held = lookup(place.value);
      put(levels.length ? levels : [0], { kind: "fixed", ref: held?.ref ?? "", name: held ? "" : [verb?.value, place.value].filter(Boolean).join(" "), note: [cost?.value, cut && `${cut.value} cost reduction`].filter(Boolean).join(", ") });
      if (!held) report.nameOnly++;
    }
    mark(group, "bound");
  }
  if (after && !last) report.dropped.push("afterLevel");

  /* ---- a section's own power is gained at the level it states, else at the start when its block stands under the start heading and no list gave it ---- */
  const sections = of("section");
  mark(sections, "annotation");
  const sectionAt = (block) => VOCAB.section[foldLabel(sections.findLast((r) => r.in.block < block)?.value ?? "")] ?? "";
  for (const p of newPowers) {
    mark(p.records, "bound");
    const block = Math.min(...p.records.map((r) => r.in.block));
    if (p.level != null) awards.push({ atLevel: p.level, kind: "fixed", ref: p.ref, name: "", note: "" });
    else if (sectionAt(block) === "start" && awards.every((a) => !(a.ref === p.ref))) awards.push({ atLevel: 1, kind: "fixed", ref: p.ref, name: "", note: "" });
  }

  /* ---- proficiency picks the page states by level, the class list, and the path options ---- */
  const picks = proficiencyAwards(of("profLevels"), last);
  mark(of("profLevels"), "bound");
  awards.push(...picks.awards);
  report.profPicks = picks.awards.length;
  report.profUnpaired = picks.unpaired;
  const profs = proficiencyList(of("proficiencyList"), world.proficiency ?? (() => null));
  mark(of("proficiencyList"), "bound");
  if (profs.qualified.length) notes.push(`proficiency list: ${profs.qualified.join("; ")}`);
  report.profs = { listed: profs.refs.length + profs.unresolved.length, unresolved: profs.unresolved.length };
  const pathRecords = mine.filter((r) => r.field.startsWith("path"));
  const paths = pathOptions(pathRecords, { power: (name) => lookup(name) ?? world.proficiency?.(name) ?? null });
  mark(pathRecords, "bound");
  for (const key of paths.keys) say(`path ${key.name} key attributes`, key.records);
  if (paths.options.length) {
    report.paths = { options: paths.options.length, offered: paths.refs.length, unresolved: paths.unresolved, styleBlank: paths.blank };
    awards.push({ atLevel: 1, kind: "choice", ref: "", name: "", choice: { from: "custom", filter: "", count: paths.count, refs: paths.refs, label: "Path powers" }, note: "" });
  }

  /* ---- gains: proficiency picks, copied from the stored class the line names ---- */
  const gainsClass = of("proficiencyClass")[0];
  mark(of("proficiencyClass"), "bound");
  mark([...of("subject"), ...of("lead"), ...of("progression")], "annotation");
  const build = of("buildNote");
  mark(build, "reported");
  if (build.length) {
    // The account of the build is kept whole: its closed reads (the allocation, the trade-offs) stand in it where the page has them.
    const lines = new Set(build.map((r) => r.in.block));
    say("build", mine.filter((r) => lines.has(r.in.block)).sort((a, b) => a.in.block - b.in.block || a.in.at - b.in.at));
  }
  const gains = gainsClass ? world.classNamed(gainsClass.value) : null;
  if (gainsClass && !gains) report.dropped.push("gains");
  for (const a of gains?.awards ?? []) {
    if (a.kind === "choice" && ["classInventory", "generalList"].includes(a.choice?.from) && (!last || a.atLevel <= last)) awards.push(structuredClone(a));
  }
  awards.sort((a, b) => a.atLevel - b.atLevel);

  /* ---- racial traits, training ---- */
  const racialRecords = omit.has("racialPowers") ? [] : of("racialPowers");
  mark(of("racialPowers"), omit.has("racialPowers") ? "reported" : "bound");
  const racialTraits = racialRecords.filter((r) => r.as === "power").map((r) => {
    const hit = lookup(r.value);
    if (!hit) report.unresolved++;
    return hit ? { name: "", ref: hit.ref, html: "" } : { name: r.value, ref: "", html: "" };
  });
  const { training, blank, dropped } = trainingOf(mine);
  report.blank = blank;
  if (dropped.length) notes.push(`weapons the weapon table does not hold, left out: ${dropped.join(", ")}`);
  for (const [field, group] of [["weapons", "weapons"], ["armor", "armour"], ["fightingStyles", "styles"]]) {
    const list = of(field);
    mark(list, blank.includes(group) ? "reported" : "bound");
    if (blank.includes(group)) say(field, list);
  }

  /* ---- the spell percent the post states beside a spell kind, against the table ---- */
  const stacking = racialStacking(builder, raceSystem);
  let slotsBlank = null;
  const traditions = new Map();
  for (const group of [...clausesOf(of("classPowers")), ...clausesOf(of("additionalClassPowers"))]) {
    const percent = group.find((r) => r.as === "percent");
    const kind = group.find((r) => r.as === "spellKind");
    const tradition = group.find((r) => r.as === "tradition");
    if (!kind) continue;
    const type = group.some((r) => r.as === "ceremony") ? "ceremonial" : foldLabel(kind.value);
    if (tradition) traditions.set(type, tradition.value);
    if (!percent) continue;
    const entry = builder.magic.find((m) => m.type === type);
    const row = entry ? valueRow(tables.magicTypes[entry.type].values, effectiveMagicValue(entry, stacking)) : null;
    const share = isNum(row?.fraction) ? row.fraction : row?.share;
    report.compare.spell = compare(figureOf(percent.value), isNum(share) ? Math.round(share * 100) : null);
    if (report.compare.spell === "differ") slotsBlank = entry.type;
  }
  mark([...of("classPowers"), ...of("additionalClassPowers")].filter((r) => ["percent", "spellKind", "ceremony", "tradition"].includes(r.as)), "stated");

  /* ---- the document ---- */
  const notePrints = of("note");
  mark(notePrints, "bound");
  mark([...of("newPowerName"), ...of("newPowerText")], "bound");
  /* A builder leaf is named only where the records or the tables supply it: the repair writes what the build names, so a leaf never named stays as a Judge set it. */
  const written = { ...builder, thievery: { value: builder.thievery.value } };
  if (!written.powers.length) delete written.powers;
  if (written.xpAdjustment == null) delete written.xpAdjustment;
  if (notes.length) written.notes = notes.join("\n"); else delete written.notes;
  const credit = postOf(slug);
  const cite = credit ? `${credit.credit}: ${credit.title}` : ARB_CREDIT;
  const siblingKey = String(sibling?.system?.key ?? "");
  const baseKey = sibling ? (siblingKey.endsWith("-acks1") ? siblingKey.slice(0, -"-acks1".length) : siblingKey) : foldLabel(printed);
  const system = {
    key: `${baseKey}-${COMMUNITY_EDITION}`,
    description: bookText(notePrints.map((r) => r.value), cite, { id, url: credit?.url ?? "" }),
    awards,
    inventory: { classProfs: of("proficiencyList").length ? profs.refs : (base?.inventory?.classProfs ?? []), powers: [...new Set([...awards.map((a) => a.ref), ...newPowers.map((p) => p.ref)].filter((r) => r.startsWith("def.power.")))] },
    builder: written,
  };
  const stated = {
    requirements: requirementRecords.length ? requirements : (plan.update.requirements ?? []),
    keyAttributes,
    racialTraits: racialRecords.length ? racialTraits : (plan.update.racialTraits ?? []),
  };
  for (const [key, value] of Object.entries(stated)) if (value.length) system[key] = value;
  if (profs.unresolved.length) system.unresolvedProfs = profs.unresolved;
  else if (base?.unresolvedProfs?.length) system.unresolvedProfs = base.unresolvedProfs;
  if (paths.options.length) system.paths = [{ key: "path", label: "Path", note: "", options: paths.options }];
  if (base?.languages) system.languages = base.languages;
  for (const [path, value] of Object.entries(plan.update)) {
    if (path === "requirements" || path === "racialTraits") continue;
    if (path === "inventory.skills") {
      if (value.length) system.inventory.skills = value;
    } else system[path] = value;
  }
  if (!system.casting && builder.magic.some((m) => effectiveMagicValue(m, stacking) > 0)) {
    // The derivation leaves casting out when any tradition has no grid; each tradition the page's allocation names is kept, those with no answer blank.
    system.casting = builder.magic.filter((m) => effectiveMagicValue(m, stacking) > 0).map((m) => {
      const typeDef = tables.magicTypes?.[m.type];
      const derived = deriveTradition(m, typeDef, world.deriveInputs(builder).progenitors.get(m.type) ?? null, last, [], effectiveMagicValue(m, stacking));
      if (derived?.tradition.slots.length || derived?.tradition.pool.length) return derived.tradition;
      return { key: m.type, label: typeDef?.label || m.type, kind: typeDef?.kind || "vancian", repertoire: typeDef?.repertoire || "", spellList: [], slots: [], pool: [], casterLevel: "" };
    });
    report.blank.push("casting");
  }
  if (system.casting) {
    system.casting = system.casting.map((t) => {
      if (traditions.has(t.key)) t = { ...t, label: `${t.label} (${traditions.get(t.key)})` };
      const kept = (base?.casting ?? []).find((s) => s.key === t.key);
      return {
        ...t,
        ...(kept ? { repertoire: kept.repertoire || t.repertoire, spellList: kept.spellList ?? t.spellList } : {}),
        ...(slotsBlank === t.key ? { slots: [], pool: [] } : {}),
      };
    });
  }
  if (race) system.race = race.ref;
  if (report.compare.hd === "differ" && statedDie) {
    system.hitDie = `1${statedDie}`;
    if (Array.isArray(system.levels)) system.levels = system.levels.map((l) => ({ ...l, hd: String(l.hd ?? "").replace(/^(\d+)d\d+/, `$1${statedDie}`) }));
  }
  const data = {
    name: world.label(printed),
    ...(row.icon ? { img: row.icon } : {}),
    type: CLASS_TYPE,
    system,
    ...(trainingIsBlank(training) ? {} : { effects: [world.trainingEffect(printed, training)] }),
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id, book: ARB_SOURCE, cite, edition: COMMUNITY_EDITION, ...(row.sibling ? { sibling: row.sibling } : {}), ...(credit ? { url: credit.url } : {}) }, { run: false, require: ["id", "book", "cite"] }),
        ...(sibling?.flags?.[MODULE_ID]?.tongues ? { tongues: sibling.flags[MODULE_ID].tongues } : {}),
        minted: true,
      },
    },
  };
  report.built = true;
  report.newPowers = newPowers.length;
  const tally = {};
  for (const r of mine) tally[state.get(r) ?? "unaccounted"] = (tally[state.get(r) ?? "unaccounted"] ?? 0) + 1;
  report.counts = tally;
  report.unaccounted = mine.filter((r) => !state.has(r)).map((r) => `${r.field}/${r.as}`);
  const powers = reference ? [] : newPowers.map((p) => ({
    ref: p.ref,
    name: p.name,
    cite,
    url: credit?.url ?? "",
    description: bookText(p.paragraphs, cite, { id: p.ref, url: credit?.url ?? "" }),
  }));
  return { data, report, powers };
}
