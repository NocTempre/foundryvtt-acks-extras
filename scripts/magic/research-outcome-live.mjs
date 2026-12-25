/* global game, fromUuid, Hooks, Item, ChatMessage */
/**
 * What a research project's Finish writes in the live world (`research-project.mjs` `finish` is the model and
 * decides the order; this is the half that touches documents): the natural die, the researcher's formulas, the
 * components bucket's rows, the result written by kind and the card.
 *
 * - a known item reaches the researcher through lib's `deliverDrop`, a known spell joins their repertoire
 *   (`spellPayload`, skipped where they already carry it) and an identification marks the item fully identified
 *   through `markIdentified` and lifts its mask as the markets' own identification does;
 * - a subject no document answers to (a novel spell or item) becomes a blank document filled with what the project
 *   knows (its name, picture and a spell's level), opened for the Judge to finish;
 * - the formula is recorded on the researcher, `flags["acks-extras"].magic.formulas` (`cleanFormulas`), and is
 *   read by the next project for the same subject (`formulasOf`);
 * - the bucket is settled by lib (`settlementPlan` decides, `applySettlement` writes) and a power row is spent from
 *   the researcher's ledger (`acksExtras.magic.power.settle`);
 * - the result is one card through lib's `renderRollCard`, naming the throw's parts and what was written;
 * - where a cast ritual's effect goes (`place`): a new scroll item for the researcher, or one charge more in an item the
 *   researcher holds, either marked in `flags["acks-extras"].magic.stored` (`STORED_KEY`) with the effect it holds, and one
 *   short card naming where it went. Taking the effect at once opens the cast on the requester's own client (`takeEffectNow`).
 *
 * Every heavy import is taken where it is used, so the model's suites load this file without the world.
 */
import { MODULE_ID, LANG_PREFIX, FLAG_MAGIC } from "./constants.mjs";
import { FORMULAS_KEY, STORED_KEY, PLACEMENT, PROJECT_KIND, powerRowFit, powerRowValue, componentPolicy, cleanFormulas, withFormula, withStored, subjectFits } from "./research-project.mjs";
import { kindOfRow, POWER_ROW_PREFIX } from "./power-ledger.mjs";
import { cookbookId } from "../lib/library.mjs";
import { ACTOR_TYPE, ITEM_TYPE } from "../lib/vocab.mjs";
import { isMagical, magicKindOf } from "../lib/item-model.mjs";
import { itemWorthTrue } from "../lib/item-worth.mjs";
import { xpAwardOf } from "../lib/monster-xp.mjs";
import { ITEM_FLAG } from "../markets/constants.mjs";
import { docOf as resolve, makeLoc } from "../lib/util.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { changedOf, savedThrow, throwSources } from "./research-throw.mjs";
import { isCreatureKind } from "./research-creature.mjs";
import { efficientEntries, timesOf } from "./research-experiment.mjs";
import { aftermathCard, aftermathDice, createdCreature, creatureLine, madeItem, readCreationTables, throwTable } from "./research-aftermath.mjs";

/** A string of the research lang group. */
const RESEARCH_PREFIX = `${LANG_PREFIX}.research`;
const loc = makeLoc(RESEARCH_PREFIX);

/** A document of a uuid, loading a compendium's if need be; null for none. */
const resolveAsync = (uuid) => (uuid ? fromUuid(uuid).catch(() => null) : Promise.resolve(null));

/** A researcher's recorded formulas, cleaned. */
export const formulasOf = (uuid) => cleanFormulas(resolve(uuid)?.flags?.[MODULE_ID]?.[FLAG_MAGIC]?.[FORMULAS_KEY]);

/** A subject's cookbook id, "" where the document has none or does not resolve. */
export const cookbookOf = (uuid) => cookbookId(resolve(uuid));

/** The type of a subject's document, null where it names none that resolves. */
export const subjectTypeOf = (uuid) => resolve(uuid)?.type ?? null;

/**
 * What a ritual values a component document by: null for a document that is no component, else `{xp, effects}` where the
 * part was taken from a monster (the monster's own XP award, null while it is not read: the default zero is not an award)
 * and the part's `researchEffects` for the fit match. A component with no monster behind it carries no XP, so it is blank.
 */
export function partXpOf(doc) {
  const flags = doc?.flags?.[MODULE_ID];
  if (doc?.documentName !== "Item" || !flags?.component) return null;
  /** @type {{system?: unknown} | null} */
  const monster = doc.parent?.documentName === "Actor" && doc.parent.type === ACTOR_TYPE.monster ? doc.parent : null;
  return { xp: xpAwardOf(monster), effects: Array.isArray(flags.researchEffects) ? flags.researchEffects : [] };
}

/**
 * The components bucket of a project as lib entries, valued and fitted by the project's policy: each stored row's
 * document read again, then the power rows (a row names no document; it is read from the researcher's ledger, held
 * to the balance, and is matched unless the stored row says otherwise: power is no substitute, so it takes no
 * penalty and does not turn the formula off). An item row reads the worth the seat is shown; with `settle` it reads
 * the true worth (`itemWorthTrue`), which the throw's substitution share and the Finish gate work on, so a Finish
 * lands the same on a Judge's client and a Player's.
 * @param {object} project
 * @param {{settle?: boolean}} [options]
 */
export async function projectEntries(project, { settle = false } = {}) {
  const { entriesFromAnswer } = await import("../lib/bucket.mjs");
  const policy = componentPolicy(project, { cite: loc("cite.costs"), partXp: partXpOf });
  if (settle) policy.worth = itemWorthTrue;
  const docs = (await entriesFromAnswer(project.bucket, resolveAsync, { policy })).entries;
  const { powerApi } = await import("./power-ledger-live.mjs");
  const actor = resolve(project.researcher);
  const powers = [];
  for (const row of project.bucket) {
    const kind = kindOfRow(row.uuid);
    const entry = kind && actor ? powerApi.row(actor, kind, { amount: row.qty, fit: powerRowFit(row.fit), value: powerRowValue() }) : null;
    if (entry) powers.push(entry);
  }
  return efficientEntries([...docs, ...powers], timesOf(project, readCreationTables(), "efficiency"));
}

/** The spell or item a known subject names, and the researcher who is to have it. */
async function parties(project) {
  return { doc: await resolveAsync(project.subject.uuid), actor: resolve(project.researcher) };
}

/**
 * What a placement reads of an item: `{documentName, uuid, name, type, hasCharges, kind, currency, parentUuid}`, null for no document.
 * `hasCharges` is whether its type carries `system.charges` (only the system's plain item does), `kind` its magic kind
 * (`magicKindOf`; "" for an item that is not magic), `parentUuid` the actor that holds it ("" where none does). Nothing in the module classifies a ring, a rod,
 * a staff or a wand, so any held plain item that is not a consumable takes a charge (`chargeRefusal`).
 */
export function heldItemInfo(doc) {
  if (!doc) return null;
  return {
    documentName: doc.documentName,
    uuid: doc.uuid,
    name: doc.name,
    type: doc.type,
    hasCharges: doc.type === ITEM_TYPE.item && doc.system?.charges !== undefined && doc.system?.charges !== null,
    kind: isMagical(doc) ? magicKindOf(doc) : "",
    currency: doc.type === ITEM_TYPE.money,
    parentUuid: doc.parent?.documentName === "Actor" ? doc.parent.uuid : "",
  };
}

/**
 * Take the effect of a cast ritual at once: the researcher's own spell item (the project's subject where it is theirs, else
 * the one of that name they hold) goes through the ordinary cast with nothing spent (`castFromProject`). Runs on the
 * requester's own client, since the cast opens a dialog there; a cancel answers `{ok: false, reason: "cancelled"}`.
 * @param {{researcher: string, subject: {uuid: string, name: string}}} project
 */
export async function takeEffectNow(project) {
  const actor = resolve(project.researcher);
  let spell = await resolveAsync(project.subject.uuid);
  if (spell?.parent !== actor) {
    const { foldName } = await import("../lib/spell-sources.mjs");
    spell = [...(actor?.items ?? [])].find((i) => i.type === "spell" && foldName(i.name) === foldName(project.subject.name)) ?? null;
  }
  if (!spell || spell.parent !== actor) return { ok: false, reason: "spellGone" };
  const { castFromProject } = await import("./cast-spell.mjs");
  return castFromProject(spell);
}

/**
 * The class power whose imported Outcome row narrows the failing band of the holder's research throws (JJ p. 316): the
 * capability an imported entry answers to, the name a hand-made ability answers to, and the library definition whose
 * rows a holder copied before the row was imported falls back on. Kept apart from `PROFICIENCY_QUERIES`, which the
 * travel throws iterate.
 */
export const FLAWLESS_PRECISION = Object.freeze({ token: "kw:flawlessprecision", pattern: /flawless\s*precision/i, defId: "def.power.flawlessPrecision" });

/**
 * The failing band the researcher's own ability narrows a research throw to, from the imported Outcome row of the power
 * (the holder's own row, else the library definition's): `{naturalMax, label, cite}`, or null for a researcher who holds
 * none or whose row is not read. A row's `naturalMax` is the natural result at or below which the throw fails.
 * @param {string} uuid the researcher's actor uuid
 */
export async function failBandOf(uuid) {
  const actor = resolve(uuid) ?? (await resolveAsync(uuid));
  if (!actor) return null;
  const { byCookbookIdAsync } = await import("../lib/library.mjs");
  await byCookbookIdAsync("Item", FLAWLESS_PRECISION.defId, { original: true });
  const { proficiencyRows } = await import("../lib/typed-modifiers.mjs");
  const found = proficiencyRows(actor, FLAWLESS_PRECISION);
  if (!found) return null;
  const fits = (r) => r?.type === "outcome" && r.trigger === "naturalBand" && Number.isInteger(r.naturalMax) && r.naturalMax >= 1;
  const row = found.rows.find(fits) ?? found.library.find(fits) ?? null;
  return row ? { naturalMax: row.naturalMax, label: found.label, cite: found.cite } : null;
}

/**
 * The writers and the card, in the shape `projectOps`'s `deps.outcome` takes.
 * @param {{chatMode?: string|null}} [o] `chatMode`: the chat message mode of the seat that asked, for a Finish relayed here
 */
export function outcomeDeps({ chatMode = null } = {}) {
  return {
    band: failBandOf,
    savedChange: savedThrow,
    subject: async (project) => {
      const doc = await resolveAsync(project.subject.uuid);
      return doc?.documentName === (isCreatureKind(project.kind) ? "Actor" : "Item") ? { type: doc.type, cookbookId: cookbookId(doc) } : null;
    },
    entries: (project) => projectEntries(project, { settle: true }),
    formulas: async (uuid) => formulasOf(uuid),
    /** The die, rolled here as `{die, rolled, roll}` (its first face and its whole total, which differ where the twenties explode); the roll rides on to the card. */
    roll: async (formula) => {
      const { explodedD20, rollThrow } = await import("../lib/throws.mjs");
      // The modifier typed on the board is in the plan (`handThrown`), which `throwResult` adds to this die.
      const { roll, natural, total } = await rollThrow({ formula: explodedD20(formula), asked: null });
      return { die: natural ?? total, rolled: total, roll };
    },
    table: throwTable,
    creature: createdCreature,
    deliver: async (project) => {
      const { doc, actor } = await parties(project);
      const { deliverDrop } = await import("../lib/bundles.mjs");
      const got = await deliverDrop(actor, doc);
      return { name: doc.name, actor: actor.name, ids: [...got.created, ...got.updated].map((i) => i.id) };
    },
    addSpell: async (project) => {
      const { doc, actor } = await parties(project);
      const { foldName } = await import("../lib/spell-sources.mjs");
      const held = [...actor.items].some((i) => i.type === doc.type && foldName(i.name) === foldName(doc.name));
      if (held) return { name: doc.name, actor: actor.name, held: true };
      const { spellPayload } = await import("./repertoire.mjs");
      const made = await actor.createEmbeddedDocuments("Item", [spellPayload(doc)]);
      return { name: doc.name, actor: actor.name, ids: (made ?? []).map((i) => i.id) };
    },
    identify: async (project) => {
      const { doc, actor } = await parties(project);
      const { markIdentified } = await import("../lib/item-model.mjs");
      const { ITEM_FLAG, HOOKS } = await import("../markets/constants.mjs");
      await doc.setFlag(MODULE_ID, ITEM_FLAG, markIdentified(doc.getFlag(MODULE_ID, ITEM_FLAG) ?? {}, "full"));
      // The markets' own listener lifts the item's mask on the client that wrote the mark.
      // hook-ok: HOOKS.IDENTIFIED is the markets' namespaced constant, imported dynamically so the check cannot follow it.
      Hooks.callAll(HOOKS.IDENTIFIED, { item: doc, identifier: actor, method: "research", depth: "full" });
      return { name: doc.name };
    },
    blank: async (project) => {
      const spell = project.kind === PROJECT_KIND.spell;
      const data = { name: project.subject.name || loc(`kind.${project.kind}`), type: spell ? "spell" : "item" };
      if (project.subject.img) data.img = project.subject.img;
      if (!spell) Object.assign(data, madeItem(project));
      if (spell && project.level !== null) data.system = { lvl: project.level };
      const item = await Item.create(data);
      // The Judge finishes it: the sheet opens on a Judge's client, which is where a document is made for a Player's project.
      if (game.user.isGM) item.sheet?.render({ force: true });
      return { uuid: item.uuid, name: item.name };
    },
    recordFormula: async (project, entry) => {
      const actor = resolve(project.researcher);
      const entries = withFormula(formulasOf(project.researcher), { kind: project.kind, name: project.subject.name, project: project.id, ...entry });
      await actor.update({ [`flags.${MODULE_ID}.${FLAG_MAGIC}.${FORMULAS_KEY}`]: entries });
      return { name: project.subject.name, actor: actor.name };
    },
    /** Apply the settlement and spend what it handed back for a power row from the researcher's ledger. */
    settle: async (project, plan) => {
      const { applySettlement } = await import("../lib/bucket-apply.mjs");
      const done = await applySettlement(plan, resolveAsync);
      const { powerApi } = await import("./power-ledger-live.mjs");
      const actor = resolve(project.researcher);
      const power = [];
      for (const step of done.handed) {
        if (!String(step.uuid).startsWith(POWER_ROW_PREFIX)) continue;
        power.push(await powerApi.settle(actor, step, { name: loc("card.title", { name: project.subject.name }), ref: project.id }));
      }
      return { spent: done.spent.length, marked: done.marked.length, gone: done.gone.length, failed: done.failed.length, power };
    },
    /** An item as a placement reads it (`heldItemInfo`), null where the uuid names none. */
    heldItem: async (uuid) => heldItemInfo(await resolveAsync(uuid)),
    /** A scroll made for the researcher, or one charge more in the item `item` names; both carry the effect in the stored list. */
    place: async (project, mode, { item, entry }) => {
      const actor = resolve(project.researcher);
      if (mode === PLACEMENT.scroll) {
        const { markIdentified } = await import("../lib/item-model.mjs");
        const data = {
          name: loc("scrollName", { name: entry.name }),
          type: ITEM_TYPE.item,
          flags: { [MODULE_ID]: { [ITEM_FLAG]: markIdentified({ magic: true, kind: "scroll" }, "full"), [FLAG_MAGIC]: { [STORED_KEY]: withStored([], entry) } } },
        };
        if (project.subject.img) data.img = project.subject.img;
        const made = (await actor.createEmbeddedDocuments("Item", [data]))?.[0];
        return { what: "scroll", name: made?.name ?? data.name, uuid: made?.uuid ?? "", actor: actor.name };
      }
      const doc = await resolveAsync(item.uuid);
      const charges = doc.system?.charges ?? {};
      const value = Math.max(0, Number(charges.value) || 0) + 1;
      const max = Math.max(Number(charges.max) || 0, value);
      await doc.update({
        "system.charges.value": value,
        "system.charges.max": max,
        [`flags.${MODULE_ID}.${FLAG_MAGIC}.${STORED_KEY}`]: withStored(doc.flags?.[MODULE_ID]?.[FLAG_MAGIC]?.[STORED_KEY], entry),
      });
      return { what: "charge", name: doc.name, uuid: doc.uuid, charges: value, actor: actor?.name ?? "" };
    },
    /** One short card naming where the ritual's effect went, through lib's roll card. */
    placeCard: async ({ project, mode, written }) => {
      const { renderRollCard } = await import("../lib/roll-card.mjs");
      const actor = resolve(project.researcher);
      const name = project.subject.name || loc(`kind.${project.kind}`);
      const content = renderRollCard({ title: loc("card.title", { name }), subtitle: loc(`kind.${project.kind}`), empty: loc(`card.placed.${mode}`, { name, actor: actor?.name ?? "", item: written?.name ?? "" }) });
      await ChatMessage.create({ content, speaker: actor ? ChatMessage.getSpeaker({ actor }) : undefined });
    },
    /** The outcome as one card through lib's roll card, posted in the poster's chat message mode. */
    card: async ({ project, plan, result, rolled, written, failed, settled, made, aftermath }) => {
      const { renderRollCard } = await import("../lib/roll-card.mjs");
      const actor = resolve(project.researcher);
      const name = project.subject.name || loc(`kind.${project.kind}`);
      const modifier = plan.modifier;
      // A Finish with no throw carries no die, total or target, and its outcome strip says how it was made.
      const parts = result.noThrow ? [] : throwSources(plan, project);
      const lines = [];
      if (result.auto) lines.push(loc("card.auto", { cite: loc("cite.prose") }));
      for (const w of written) {
        if (w.what === "identify") lines.push(loc("card.identified", { name: w.name }));
        else if (w.what === "spell") lines.push(w.held ? loc("card.spellHeld", { name: w.name, actor: w.actor }) : loc("card.spellAdded", { name: w.name, actor: w.actor }));
        else if (w.what === "item") lines.push(loc("card.itemDelivered", { name: w.name, actor: w.actor }));
        else if (w.what === "blank") lines.push(loc("card.blank", { name: w.name }));
        else if (w.what === "formula") lines.push(loc("card.formula", { name: w.name, actor: w.actor }));
        else if (w.what === "library") lines.push(loc("card.library", { gp: gpText(w.gp), cite: loc("cite.library") }));
        else if (w.what === "creature") lines.push(creatureLine(w));
        else if (w.what === "ritual") lines.push(loc("card.ritualCast", { name: w.name }));
      }
      if (settled && (settled.spent || settled.marked || settled.power.some((p) => p?.ok))) lines.push(loc("card.settled", { spent: settled.spent + settled.power.filter((p) => p?.ok).length, marked: settled.marked }));
      for (const f of failed) lines.push(loc("card.failed", { what: loc(`card.what.${f.what}`) }));
      const outcome = { outcome: result.success ? loc("card.success") : loc("card.failure"), emphasis: result.success ? "success" : "failure" };
      const row = result.noThrow
        ? { name: actor?.name ?? "", total: "", outcome: loc(`card.noThrow.${result.noThrow}`), emphasis: outcome.emphasis }
        : {
            name: actor?.name ?? "",
            total: result.total,
            target: result.target,
            targetSuffix: "+",
            targetTooltip: plan.by === "hand" ? loc("throwTipHand") : loc("throwTip", { cite: loc("cite.ladder") }),
            detail: parts.join(" · "),
            changed: changedOf(plan),
            tooltipText: loc("card.dieTip", { die: result.die, modifier: modifier >= 0 ? `+${modifier}` : String(modifier) }),
            ...outcome,
          };
      const content = renderRollCard({ title: loc("card.title", { name }), subtitle: loc(`kind.${project.kind}`), sections: [{ rows: [row] }], footnote: lines.join(" ") || undefined, ...aftermathCard(aftermath) });
      await postInChatMode({ content, rolls: aftermathDice(rolled, aftermath), speaker: actor ? ChatMessage.getSpeaker({ actor }) : undefined }, chatMode);

      return made;
    },
  };
}

/**
 * Whether this seat may write everything a placement touches: a Judge always, anyone else only where Foundry lets them modify
 * the location and the researcher, and for a charge the item that takes it.
 */
export function canPlace(location, args) {
  if (game.user.isGM) return true;
  const project = (location?.flags?.[MODULE_ID]?.[FLAG_MAGIC]?.projects ?? []).find((p) => p?.id === args?.id);
  if (!project) return false;
  const may = (doc) => doc?.canUserModify?.(game.user, "update") === true;
  if (!may(location) || !may(resolve(project.researcher))) return false;
  return args.mode === PLACEMENT.charge ? may(resolve(args.itemUuid)) : true;
}

/**
 * Whether this seat may write everything a Finish touches: a Judge always, anyone else only where Foundry lets them
 * modify the location, the researcher, every component (a deletion), and the subject an identification marks, and the
 * result makes no document (a novel spell or item is made on a Judge's client).
 */
export function canFinish(location, id) {
  if (game.user.isGM) return true;
  const project = (location?.flags?.[MODULE_ID]?.[FLAG_MAGIC]?.projects ?? []).find((p) => p?.id === id);
  if (!project) return false;
  const may = (doc, action) => doc?.canUserModify?.(game.user, action) === true;
  const subject = resolve(project.subject?.uuid);
  if (project.kind !== PROJECT_KIND.identify && (!subject || !subjectFits(project.kind, subject.type))) return false;
  if (!may(location, "update") || !may(resolve(project.researcher), "update")) return false;
  if (project.kind === PROJECT_KIND.identify && !may(subject, "update")) return false;
  return (project.bucket ?? []).filter((row) => !kindOfRow(row.uuid)).every((row) => may(resolve(row.uuid), "delete"));
}
