// @ts-check
/* global foundry, Actor, Hooks */
/**
 * One concrete actor from a template: the Foundry half of the generator, shared
 * by the template's own sheet and a family dropped on a group sheet.
 * template-logic.mjs holds the pure choosing and merging.
 */
import { MODULE_ID, LANG_PREFIX, TEMPLATE_HOOKS } from "./constants.mjs";
import { chooseAxes, mergePatch, resolveActor, rollDice, rollMenu } from "./template-logic.mjs";
import { registryBands, registryCarry } from "./template-bands.mjs";
import { hitDiceOrLevel } from "./actor-read.mjs";
import { getPath } from "./dotted-path.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { actorFolder } from "./util.mjs";
import { wordOf } from "./words.mjs";
import { cookbookId } from "./library.mjs";
import { namesakeAbility } from "../importer/stats-map.mjs";

/** @typedef {import("./template-logic.mjs").TemplateSystem} TemplateSystem */
/** @typedef {import("./template-logic.mjs").Patch} Patch */
/** @typedef {import("./template-logic.mjs").Choices} Choices */
/** @typedef {import("./template-logic.mjs").LogEntry} LogEntry */
/** @typedef {ReturnType<typeof resolveActor>} Resolved */
/** @typedef {ReturnType<typeof rollMenu>["picks"]} MenuPicks */
/** @typedef {{resolved: Resolved, template: Actor.Stored, type: string, choices: Choices, menuPicks: MenuPicks}} GenerateContext the resolved hook's own payload */
/** @typedef {(made: Actor.CreateData) => Promise<Actor.Stored | null | undefined>} WriteCreature */
/** @typedef {(ctx: GenerateContext) => Promise<void> | void} GenerateRead */

/**
 * Where a generated creature goes: a top-level folder of its own, never the
 * template's, since a template in a compendium has a folder id the sidebar
 * cannot resolve. A seat that may create an actor and not a folder files at
 * the top level instead of failing the generation.
 * @returns {Promise<Awaited<ReturnType<typeof actorFolder>> | null>}
 */
async function generatedFolder() {
  try {
    return await actorFolder(wordOf(`${LANG_PREFIX}.template.folder`));
  } catch (error) {
    console.warn(`${MODULE_ID} | the generated folder could not be made; the creature is filed at the top level`, error);
    return null;
  }
}

/** @type {GenerateRead[]} */
const generateReadies = [];

/**
 * Register a read the generator waits for before it fires the resolved hook, so
 * a listener of that hook reads documents that are already loaded. `fn` is
 * handed `{resolved, template, type, choices}`, the hook's own payload, and
 * returns what to await; it loads only what this creature needs and answers at
 * once for one that needs nothing. A `fn` that throws is reported and does not
 * hold the generation. The same function registers once.
 * @param {GenerateRead} fn
 */
export function addGenerateReady(fn) {
  if (typeof fn === "function" && !generateReadies.includes(fn)) generateReadies.push(fn);
}

/**
 * Wait for every registered read; a failed one is reported and the others still count.
 * @param {GenerateContext} ctx
 * @returns {Promise<void>}
 */
async function generateReady(ctx) {
  await Promise.all(
    generateReadies.map(async (fn) => {
      try {
        await fn(ctx);
      } catch (error) {
        console.error(`${MODULE_ID} | a generate read failed; the creature is made without it`, error);
      }
    }),
  );
}

/**
 * Wait for every registered read before a sheet draws the choices a generation makes: the sheet's marks read what the generation reads, with no creature yet (an empty choice set).
 * @param {Actor.Stored} template
 * @returns {Promise<void>}
 */
export async function readyForSheet(template) {
  await generateReady(/** @type {GenerateContext} */ ({ template, choices: {} }));
}

/**
 * The actor type a template's creatures are made as: the template's own output type, else a monster.
 * @param {TemplateSystem | null | undefined} system
 * @returns {string}
 */
export const outputActorType = (system) => {
  const actorType = getPath(system, "output.actorType");
  return typeof actorType === "string" && actorType ? actorType : "monster";
};

/**
 * Whether a type is one an actor takes: a core type, or a module's `<module>.<type>`.
 * @param {string} type
 * @returns {type is Actor.SubType}
 */
const isActorType = (type) => ["base", "character", "monster"].includes(type) || /^[^.]+\.[^.]+$/u.test(type);

/**
 * A template actor's system, as the generator reads it.
 * @param {Actor.Stored} template
 * @returns {TemplateSystem}
 */
function systemOf(template) {
  /** @type {unknown} */
  const system = template.system;
  return isRecord(system) ? system : {};
}

/**
 * Values an axis may derive from a dropped base.
 * @param {Actor.Stored | null} base
 * @returns {Record<string, unknown>}
 */
function baseValuesOf(base) {
  /** @type {Record<string, unknown>} */
  const values = {};
  if (base) {
    const hd = /** @type {number | null | undefined} */ (hitDiceOrLevel(base));
    if (hd != null) values["hd"] = hd;
  }
  return values;
}

/**
 * A dropped base actor seeds generation (full system/items/flags), the
 * template's patches layered on top: what makes templates compose.
 * @param {Resolved} resolved
 * @param {Actor.Stored} base
 */
function seedFromBase(resolved, base) {
  /** @type {unknown} */
  const source = base.toObject().system;
  /** @type {Patch} */
  const seeded = isRecord(source) ? source : {};
  mergePatch(seeded, resolved.system);
  resolved.system = seeded;
  resolved.items = [...base.items.map((i) => i.toObject()), ...resolved.items];
  /** @type {Patch} */
  const stackedFlags = foundry.utils.deepClone(base.flags);
  delete stackedFlags["core"];
  const own = stackedFlags[MODULE_ID];
  if (isRecord(own)) delete own["generated"];
  mergePatch(stackedFlags, resolved.flags);
  resolved.flags = stackedFlags;
  if (!resolved.art && base.img) resolved.art = base.img;
}

/**
 * The ability menu: the rows the chosen options have, then those rolled on the budget printed on the budget axis's chosen row.
 * @param {TemplateSystem} sys
 * @param {Choices} choices
 * @returns {MenuPicks}
 */
function menuPicksOf(sys, choices) {
  if (!(sys.menu?.rows ?? []).length) return [];
  const budgetAxis = getPath(sys.menu, "budgetAxis");
  const axis = (sys.axes ?? []).find((a) => a.key === budgetAxis);
  const option = axis?.options?.find((o) => o.key === choices[axis.key]);
  const innate = (sys.axes ?? []).flatMap((each) => each.options?.find((o) => o.key === choices[each.key])?.innate ?? []);
  return rollMenu(sys.menu, option?.menuBudget ?? 0, Math.random, innate).picks;
}

/**
 * A rolled ability's text: its html, else its label, then its resolved sub-roll as a rolled note.
 * @param {MenuPicks[number]} pick
 * @returns {string}
 */
function pickHtml(pick) {
  let part = pick.html || `<p>${pick.label ?? ""}</p>`;
  const s = pick.subResult;
  if (s) part += `<p><em>${s.die}${s.twice ? " ×2" : ""} → ${s.rolls.join(", ")}: ${s.texts.join("; ")}</em></p>`;
  return part;
}

/**
 * The description: the option snippets, then the rolled abilities.
 * @param {Resolved} resolved
 * @param {MenuPicks} menuPicks
 * @returns {string}
 */
function biographyOf(resolved, menuPicks) {
  return [...resolved.htmlParts, ...menuPicks.map(pickHtml)].join("");
}

/**
 * Each rolled ability as an ability item named by its label, its text the
 * description. A pick the creature already carries an item for, by name, adds none.
 * @param {Resolved} resolved
 * @param {MenuPicks} menuPicks
 */
function addMenuItems(resolved, menuPicks) {
  /** @param {unknown} name */
  const folded = (name) => (typeof name === "string" ? name.trim().toLowerCase() : "");
  const held = new Set(resolved.items.map((item) => folded(item["name"])));
  for (const pick of menuPicks) {
    const key = folded(pick.label);
    if (!key || held.has(key)) continue;
    held.add(key);
    const item = namesakeAbility(pick.label?.trim() ?? "");
    item.system.description = pickHtml(pick);
    resolved.items.push(item);
  }
}

/**
 * Append rolled text to the payload's biography.
 * @param {Patch} system
 * @param {string} biography
 */
function appendBiography(system, biography) {
  const details = isRecord(system["details"]) ? system["details"] : {};
  const prior = details["biography"];
  system["details"] = { ...details, biography: `${typeof prior === "string" ? prior : ""}${biography}` };
}

/**
 * The prototype token's fragments: the art and tint a preset option carries, under the options' own token channel.
 * @param {Resolved} resolved
 * @returns {Patch}
 */
function prototypeTokenOf(resolved) {
  return {
    ...(resolved.art || resolved.tint
      ? { texture: { ...(resolved.art ? { src: resolved.art } : {}), ...(resolved.tint ? { tint: resolved.tint } : {}) } }
      : {}),
    ...resolved.token,
  };
}

/**
 * A caster level given as a die is rolled here, before the repertoire
 * listener reads the level, and logged beside the axis choices.
 * @param {Resolved} resolved
 * @param {LogEntry[]} log
 */
function rollCasterLevel(resolved, log) {
  const casting = getPath(resolved.flags, [MODULE_ID, "extras", "spellcasting"]);
  if (!isRecord(casting)) return;
  const levelDie = casting["levelDie"];
  if (!levelDie || (typeof levelDie !== "string" && typeof levelDie !== "number") || Number.isInteger(casting["level"])) return;
  const level = rollDice(levelDie);
  if (level === null) return;
  casting["level"] = level;
  log.push({ axis: "casterLevel", option: String(level), source: "rolled", roll: level, die: String(levelDie) });
}

/**
 * A cell that gives a rating and no hit points has them rolled from the
 * rating, logged like the caster's level.
 * @param {Resolved} resolved
 * @param {LogEntry[]} log
 */
function rollHitPoints(resolved, log) {
  const system = resolved.system;
  const hp = isRecord(system["hp"]) ? system["hp"] : {};
  const die = hp["hd"];
  if (!resolved.rollHp || !die || (typeof die !== "string" && typeof die !== "number")) return;
  const rolled = rollDice(die);
  if (rolled === null) return;
  system["hp"] = { ...hp, value: rolled, max: rolled };
  log.push({ axis: "hitPoints", option: String(rolled), source: "rolled", roll: rolled, die: String(die) });
}

/**
 * The data the generated actor is created from: the resolved payload, with its provenance flag.
 * @param {{resolved: Resolved, template: Actor.Stored, type: Actor.SubType, choices: Choices, log: LogEntry[], menuPicks: MenuPicks, prototypeToken: Patch}} parts
 * @returns {Actor.CreateData}
 */
function creationData({ resolved, template, type, choices, log, menuPicks, prototypeToken }) {
  const own = getPath(resolved.flags, MODULE_ID);
  const templateRef = cookbookId(template);
  return {
    name: resolved.name || template.name,
    type,
    ...(resolved.art ? { img: resolved.art } : {}),
    ...(Object.keys(prototypeToken).length ? { prototypeToken } : {}),
    system: resolved.system,
    items: resolved.items,
    flags: {
      ...resolved.flags,
      [MODULE_ID]: {
        ...(isRecord(own) ? own : {}),
        generated: {
          templateUuid: template.uuid,
          // The family's importer id, so a summoning row that names the family names every creature made from it.
          ...(templateRef ? { templateRef } : {}),
          choices,
          log,
          menu: menuPicks.map((p) => p.label),
        },
      },
    },
  };
}

/**
 * Build one concrete actor from a template, in the generated folder or where `write` puts it.
 *
 * @param {Actor.Stored} template
 * @param {object} [opts]
 * @param {Record<string, string | string[] | null | undefined>} [opts.pins] the Judge's choice per axis key; an axis left out is rolled
 * @param {Actor.Stored | null} [opts.base] an actor that seeds generation, the template's patches on top
 * @param {string[]} [opts.noRoll] axis keys that stay unchosen rather than roll where no pin, derive or default settles them
 * @param {WriteCreature | undefined} [opts.write] creates the actor from its data; the caller files it
 * @returns {Promise<Actor.Stored | null>} null when core refused the create
 */
export async function generateFromTemplate(template, { pins = {}, base = null, noRoll = [], write } = {}) {
  const sys = systemOf(template);
  const { choices, log } = chooseAxes(sys, { pinned: pins, baseValues: baseValuesOf(base), bandOf: registryBands(), carryOf: registryCarry(), noRoll });
  const resolved = resolveActor(sys, choices, { baseName: base?.name ?? "", templateName: template.name });
  if (base) seedFromBase(resolved, base);

  const menuPicks = menuPicksOf(sys, choices);
  const biography = biographyOf(resolved, menuPicks);
  addMenuItems(resolved, menuPicks);
  const type = outputActorType(sys);
  if (biography) appendBiography(resolved.system, biography);

  // Actor-level channels from preset options: sheet-extras flags and
  // prototype-token fragments ride the resolved payload; the provenance flag
  // is ours and always wins its own key.
  const prototypeToken = prototypeTokenOf(resolved);
  rollCasterLevel(resolved, log);
  rollHitPoints(resolved, log);

  // What a generated creature carries beyond its patches is a listener's
  // to add before the write — a repertoire drawn onto its slot block.
  const hook = { resolved, template, type, choices, menuPicks };
  await generateReady(hook);
  Hooks.callAll(TEMPLATE_HOOKS.RESOLVED, hook);
  if (!isActorType(type)) return null;
  const data = creationData({ resolved, template, type, choices, log, menuPicks, prototypeToken });
  const created = await (write ? write(data) : Actor.create({ ...data, folder: (await generatedFolder())?.id ?? null }));
  return created ?? null;
}
