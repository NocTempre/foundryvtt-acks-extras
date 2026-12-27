/* global game, foundry, ui */
/**
 * Foundry-side face of the class builder (advanced mode): resolves what the
 * pure engine cannot — the ruledata document, the bound race Item, the
 * progenitor classes' casting grids — runs the derivation, and writes the
 * plan onto the class document after showing what will change.
 *
 * The write keeps applyClass's contract: a field the tables could not answer
 * is SKIPPED, never zeroed, and the whole write is one update.
 */
import { getDoc, hasDoc, expectTables } from "../lib/tables.mjs";
import { BUILDER_DOC_ID, BUILDER_TABLE_IDS, derivePlan } from "./builder-logic.mjs";
import { importedSkillFor, skillKeyOf, skillLadderRungs } from "../abilities/skill-ladders.mjs";
import { castingEntries } from "./builder-powers.mjs";
import { chassisKeyMap, heldParts, partLines, powerDocs, powerDocsReady } from "./builder-held.mjs";
import { classByKey, classByPrintedName, classDocuments, findByRef, ladderRungs, laddersOf, chassisBands, redrawClassReaders } from "./registry.mjs";
import { LANG_PREFIX, MODULE_ID, CLASS_TYPE, MAGIC_TYPE, RACE_TYPE, CHASSIS_KEYS } from "./constants.mjs";
import { libraryHeld, libraryDocsWhere } from "../lib/library.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { classesSets, refuseUnloaded } from "./rules.mjs";
import { withMagicTypes } from "./magic-types.mjs";

const DERIVED_PREFIX = `${LANG_PREFIX}.builder.derived`;

/**
 * Every race Item the library holds now, answered as `classItems` answers:
 * synchronously from what the shelves hold, the rest loaded by id in the
 * background and `redraw` re-rendering once it has landed.
 * @param {Function|object|null} [redraw] what to re-render when a read this ask started lands
 */
export function raceItems(redraw = redrawClassReaders) {
  return libraryHeld("Item", (row) => row.type === RACE_TYPE, { redraw });
}

/**
 * Every race document the library holds, read through the shelves' indexes by
 * type (`libraryDocsWhere`); once it resolves `raceItems` answers them held. A
 * reader that cannot redraw, or must not act on a short list, awaits it first.
 * The answer carries `failed`, the shelves that could not be read.
 * @returns {Promise<object[] & {failed: string[]}>}
 */
export const raceDocuments = () => libraryDocsWhere("Item", (row) => row.type === RACE_TYPE);

/**
 * Resolves once the library's class and race documents are loaded, so
 * `raceKeyOfClass` and `raceOfCharacterClass` answer from the whole library. A
 * caller that writes on those answers awaits it first; a class a shelf has let
 * go reads as a name no class answers to.
 */
export const classRacesReady = () => Promise.all([classDocuments(), raceDocuments()]);

/** The race Item a class names (by cookbook ref, uuid:…, or key), or null. */
export function raceForClass(classItem) {
  const ref = classItem?.system?.race;
  if (!ref) return null;
  const direct = findByRef(ref);
  if (direct?.type === RACE_TYPE) return direct;
  const k = String(ref).toLowerCase();
  return raceItems().find((i) => (i.system.key || "").toLowerCase() === k) ?? null;
}

/**
 * The race key of the class a name or class key names — the race document it
 * is bound to, else the race its import read off its spread — or null for a
 * class of no race, or a name no class in the library answers to. How a
 * subsystem that holds only a class's name (an actor's class field, a
 * henchman roll's class column) learns its race without matching the name's
 * words.
 */
export function raceKeyOfClass(nameOrKey) {
  const cls = classByPrintedName(nameOrKey);
  return cls ? raceKeyOfClassItem(cls) : null;
}

/**
 * The race key a class document is bound to, or null: the key of the race
 * document it names, else the race its import read off its spread, else a
 * `system.race` written as a bare key (no cookbook id, no `uuid:`) where no
 * race document could be loaded to answer it. `raceKeyOfClass` reads a class by
 * name through this.
 * @param {Item|null} cls a class document
 * @returns {string|null}
 */
export function raceKeyOfClassItem(cls) {
  const ref = String(cls?.system?.race ?? "").trim();
  const bare = ref && !ref.startsWith("uuid:") && !ref.includes(".") ? ref : "";
  const key = raceForClass(cls)?.system?.key || cls?.flags?.[MODULE_ID]?.tongues?.race || bare;
  return key ? String(key).toLowerCase() : null;
}

/**
 * The race key a character's class field answers to, for the reader lib's
 * `creatureKinds` takes (`registerCharacterRace`): the class's own race key
 * where it is bound to one, `"human"` for a library class bound to none (a
 * class with no race is a human one; RR ch. 2 defines the demi-human classes
 * by their race), and null for a name no class in the library answers to.
 * @param {string} name a class name or key
 * @returns {string|null}
 */
export function raceOfCharacterClass(name) {
  if (!classByPrintedName(name)) return null;
  return raceKeyOfClass(name) ?? "human";
}

/** The builder ruledata tables with the world's own magic types among theirs (`withMagicTypes`), or null when no world layer carries them. */
export function builderTables() {
  const tables = hasDoc(BUILDER_DOC_ID) ? getDoc(BUILDER_DOC_ID).tables : null;
  return tables ? withMagicTypes(tables) : null;
}

/**
 * Progenitor casting grids for every magic value on the builder: magic type
 * key → the tradition object off the progenitor class's document (the grid
 * the value's fraction scales). A type whose progenitor names no world class
 * simply stays absent — the engine reports it.
 * @param {import("./builder-powers.mjs").Builder | undefined} builder
 * @param {{magicTypes?: Record<string, import("./builder-powers.mjs").MagicType | undefined>} | null} tables
 * @param {import("./builder-powers.mjs").RaceSystem | null} [race]
 */
export function progenitorGrids(builder, tables, race = null) {
  const out = new Map();
  for (const m of castingEntries(builder, race)) {
    const typeDef = tables?.magicTypes?.[m.type];
    if (!typeDef?.progenitor) continue;
    const progenitor = classByKey(typeDef.progenitor);
    if (!progenitor) continue;
    const casting = progenitor.system.casting ?? [];
    const grid = casting.find((t) => t.key === (typeDef.progenitorTradition || t.key)) ?? casting[0] ?? null;
    if (grid) out.set(m.type, grid);
  }
  return out;
}

/**
 * The four chassis classes' printed attack bands, as the engine wants them,
 * read off their class Items; a writer awaits `classDocuments` first.
 */
export function chassisAttackMap() {
  const out = new Map();
  for (const key of CHASSIS_KEYS) {
    const bands = chassisBands(key, "attack").rows;
    if (bands.length) out.set(key, bands.map((b) => ({ minLevel: b.min, maxLevel: b.max, throw: b.throw })));
  }
  return out;
}

/**
 * The fighter chassis's ladders, keyed ({damageBonus} is what derive borrows):
 * the rungs and the label from its class document.
 */
export function fighterLadderMap() {
  const labels = new Map((classByKey("fighter")?.system.ladders ?? []).map((l) => [l.key, l.label]));
  const out = {};
  for (const key of laddersOf("fighter")) out[key] = { key, label: labels.get(key), values: ladderRungs("fighter", key) };
  return out;
}

/**
 * Thief-skill ladders for the chosen skills: skill ref → the progenitor
 * thief's ladder for it, matched through its own inventory.skills binding, else
 * the ladder the imported skill itself carries.
 * @param {import("./builder-powers.mjs").Builder | null | undefined} builder
 */
export function skillLadderMap(builder) {
  const out = new Map();
  const { inventory, ladders = [] } = classByKey("thief")?.system ?? {};
  const bindings = inventory?.skills ?? [];
  for (const ref of builder?.thievery?.skills ?? []) {
    if (!ref) continue;
    const bound = bindings.find((row) => row.ref === ref);
    const ladder = bound?.ladderKey ? ladders.find((l) => l.key === bound.ladderKey) : null;
    const skill = ladder?.values?.length ? null : importedSkillFor(skillKeyOf(ref));
    if (skill) out.set(ref, { key: skill.key, label: skill.name, values: skillLadderRungs(skill.key) });
    else if (ladder) out.set(ref, { key: ladder.key, label: ladder.label, values: ladder.values ?? [] });
  }
  return out;
}

/**
 * Run the derivation for one class document (no writes).
 * @param {{system: import("./builder-held.mjs").ClassSystem & {builder?: import("./builder-powers.mjs").Builder, levels?: object[]}}} classItem
 */
export function planFor(classItem) {
  const sys = classItem.system;
  const tables = builderTables();
  const race = /** @type {import("./builder-powers.mjs").RaceSystem | null} */ (raceForClass(classItem)?.system ?? null);
  return derivePlan({
    builder: sys.builder,
    tables,
    race,
    progenitors: progenitorGrids(sys.builder, tables, race),
    chassisAttack: chassisAttackMap(),
    fighterLadders: fighterLadderMap(),
    skillLadders: skillLadderMap(sys.builder),
    titles: sys.levels ?? [],
    powerDocs: powerDocs(sys.builder, race),
    chassisKeys: chassisKeyMap(),
    held: heldParts(sys),
  });
}

/**
 * One human line per derived field, for the confirm dialog.
 * @param {{update: Record<string, unknown>, summary: {baseXp: number | null}}} plan
 */
function planLines(plan) {
  const L = makeLoc(DERIVED_PREFIX);
  const u = plan.update;
  const lines = [];
  if (u.maximumLevel != null) lines.push(L("maximumLevel", { value: u.maximumLevel }));
  if (u.hitDie) lines.push(L("hitDie", { value: u.hitDie }));
  if (u.levels) lines.push(L("levels", { count: u.levels.length, base: plan.summary.baseXp }));
  if (u.attack) lines.push(L("attack", { count: u.attack.length }));
  if (u.saveChassis) lines.push(L("saveChassis", { value: u.saveChassis }));
  if (u.cleaves) lines.push(L("cleaves"));
  if (u.casting) lines.push(L("casting", { count: u.casting.length }));
  if (u["inventory.skills"]) lines.push(L("skills", { count: u["inventory.skills"].length }));
  if (u.racialTraits) lines.push(L("racialTraits", { count: u.racialTraits.length }));
  if (u.ladders) lines.push(L("ladders", { keys: u.ladders.map((l) => l.key).join(", ") }));
  lines.push(...partLines(u));
  if (u.requirements) lines.push(L("requirements", { count: u.requirements.length }));
  return lines;
}

/**
 * Localize one engine issue. An issue whose only content would be that a
 * table is not imported has no string and answers "".
 * @param {{key: string}} issue
 * @returns {string}
 */
export function issueLabel(issue) {
  const key = `${LANG_PREFIX}.builder.issues.${issue.key}`;
  return game.i18n.has(key) ? game.i18n.format(key, issue) : "";
}

/**
 * The shown lines of a plan's issues: one per issue that has a string.
 * @param {{key: string}[]} issues
 * @returns {string[]}
 */
export function issueLabels(issues) {
  return issues.map(issueLabel).filter(Boolean);
}

/**
 * Derive and write: shows the plan (every field it will set, every issue the
 * tables left open) and applies it as one update on confirm.
 * @returns {Promise<boolean>} whether the write happened
 */
async function applyBuilderNow(classItem) {
  // The plan reads the chassis classes and the race the class names off the
  // documents held; a write is derived from them only once both are loaded.
  await libraryDocsWhere("Item", (row) => [CLASS_TYPE, MAGIC_TYPE, RACE_TYPE].includes(row.type));
  await powerDocsReady(classItem, raceForClass(classItem));
  const plan = planFor(classItem);
  const lines = planLines(plan);
  const issues = issueLabels(plan.issues);
  const content = [
    `<p>${esc(game.i18n.localize(`${LANG_PREFIX}.builder.confirmIntro`))}</p>`,
    `<ul>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`,
    issues.length
      ? `<p><strong>${esc(game.i18n.localize(`${LANG_PREFIX}.builder.issuesHead`))}</strong></p><ul>${issues.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>`
      : "",
  ].join("");
  if (!lines.length) {
    notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.builder.nothingDerived`));
    return false;
  }
  // The plan lists every field the derive will write and every issue the
  // tables could not answer, so it is as long as the class is complicated —
  // the module's scroll contract keeps its confirm button reachable.
  const ok = await foundry.applications.api.DialogV2.confirm({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: game.i18n.localize(`${LANG_PREFIX}.builder.confirmTitle`), resizable: true },
    content,
    modal: true,
  });
  if (!ok) return false;
  const update = {};
  for (const [path, value] of Object.entries(plan.update)) update[`system.${path}`] = value;
  await classItem.update(update);
  return true;
}

/** `applyBuilderNow` as an entry of the `builder` set: the builder's tables load first, and where they did not load nothing is derived or written. */
export const applyBuilder = classesSets.builder.command(applyBuilderNow, { refuse: refuseUnloaded(false) });

/** Declare the tables the builder reads, so import UX can name a gap. */
export function registerBuilderExpectations() {
  expectTables(BUILDER_DOC_ID, BUILDER_TABLE_IDS);
}
