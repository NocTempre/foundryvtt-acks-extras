// @ts-check
/**
 * Gnostic trinkets (BTA pp. 123-125): an invocation stored in an item instead of
 * performed. A stored one is a power of the item (`item-power.mjs`) with its
 * maker and its invocation level on it, so using it is the item use every magic
 * item has: no throw, no implements, no stigma. FOUNDRY-FREE: the documents
 * arrive in the ctx and are written through their own methods.
 */
import { MODULE_ID } from "./constants.mjs";
import { FLAG_MAGIC_ITEM, POWER_ACTIVATION, POWER_SPEND, powersOf } from "./item-power.mjs";
import { citeFrag, frag, PREFIX } from "./gnosis-parts.mjs";
import { splitPowerUuid } from "./power-uuid.mjs";
import { ENTRY_KIND, OUTCOME, SETTLE } from "../lib/bucket.mjs";
import { applySettlement } from "../lib/bucket-apply.mjs";
import { itemWorthSeen } from "../lib/item-worth.mjs";
import { cookbookId } from "../lib/library.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/**
 * @typedef {import("./gnosis-parts.mjs").ThrowPart} ThrowPart
 * @typedef {import("./gnosis-parts.mjs").Fragment} Fragment
 * @typedef {Item.Stored & {system: {charges?: {value?: number}}}} Goods  an item with a count
 * @typedef {{uuid: string, qty: number, fit: string}} Held  a bucket's row as the answer holds it
 * @typedef {{store?: unknown, buckets?: Record<string, Held[] | undefined>}} Answer
 * @typedef {Item.Stored} Spell  the spell the invocation is
 * @typedef {{actor: Actor.Stored, spell: Spell, invocationLevel: number | null, mode?: string, casts?: {unit?: string} | null, resolve?: (uuid: string) => unknown}} Ctx  the cast procedure's ctx
 * @typedef {Ctx & Record<string, unknown>} CastCtx  the whole ctx, whose other members are not read here
 * @typedef {{kind: TrinketKind, refill: Goods | null}} Store  what the seat chose; `refill` is the empty trinket filled again
 * @typedef {"disposable" | "rechargeable"} TrinketKind
 * @typedef {{rows: Record<number, Record<TrinketKind, number | null> | undefined>, cite: string | null, byHand: boolean}} Costs
 * @typedef {{storing: number | null, substitute: number | null, cites: Record<string, string | null>, byHand: Record<string, boolean>}} Prose
 * @typedef {{made: string | null, filled: string | null, back: object[]}} TrinketUndo  what a revert deletes, empties and gives back
 */

/** The bucket's key among the cast's own. */
const TRINKET_BUCKET = "trinket";

/** @type {readonly TrinketKind[]} */
const KINDS = Object.freeze(/** @type {const} */ (["disposable", "rechargeable"]));

/** What a row of the bucket is: the object, components of the invocation's own, or others in their place. */
const FIT = Object.freeze({ object: "object", matched: "matched", substitute: "substitute" });

/** The answer a refill is held under, before the trinket's id. */
const REFILL = "refill:";

/** @type {(spell: Spell) => string} What a power names a spell by. */
const refOf = (spell) => cookbookId(spell) || spell.uuid;

/** @type {(item: Goods) => number} The charges an item holds. */
const chargesOf = (item) => item.system.charges?.value ?? 0;

/**
 * The empty trinkets an invoker carries that hold this invocation at this level.
 * @param {Ctx} ctx
 * @returns {Goods[]}
 */
function emptied({ actor, spell, invocationLevel }) {
  const items = /** @type {Goods[]} */ (/** @type {unknown} */ ([...actor.items]));
  return items.filter((item) => powersOf(item).some((p) => p.maker !== "" && p.spend === POWER_SPEND.charges && p.spell === refOf(spell) && p.invocationLevel === invocationLevel) && chargesOf(item) < 1);
}

/**
 * What the seat chose to store the invocation in, null where it is performed.
 * @param {Ctx} ctx
 * @param {Answer | null | undefined} answer
 * @returns {Store | null}
 */
export function storeOf(ctx, answer) {
  const asked = answer?.store;
  const kind = KINDS.find((k) => k === asked);
  if (kind) return { kind, refill: null };
  const refill = emptied(ctx).find((item) => `${REFILL}${item.id}` === asked);
  return refill ? { kind: "rechargeable", refill } : null;
}

/**
 * The choices of the band's menu; `key` is a lang key under `band.store`.
 * @param {Ctx} ctx
 * @param {Answer | null | undefined} answer
 * @returns {{value: string, key: string, name: string, selected: boolean}[]}
 */
export function storeChoices(ctx, answer) {
  const store = storeOf(ctx, answer);
  const asked = store ? String(answer?.store) : "";
  const list = [{ value: "", key: "none", name: "" }, ...KINDS.map((k) => ({ value: k, key: k, name: "" })), ...emptied(ctx).map((item) => ({ value: `${REFILL}${item.id}`, key: "refill", name: item.name }))];
  return list.map((choice) => ({ ...choice, selected: choice.value === asked }));
}

/** @type {(answer: Answer | null | undefined) => Held[]} The rows the seat dropped. */
const heldOf = (answer) => answer?.buckets?.[TRINKET_BUCKET] ?? [];

/**
 * The parts storing adds to the throw: its own figure, and the one components
 * of another kind cost for each level. A figure not imported keeps its part.
 * @param {Ctx} ctx
 * @param {Answer | null | undefined} answer
 * @param {Prose | null} prose
 * @returns {ThrowPart[]}
 */
export function storingParts(ctx, answer, prose) {
  const store = storeOf(ctx, answer);
  if (!store) return [];
  /** @type {(key: "storing" | "substitute", times: number) => ThrowPart} */
  const part = (key, times) => {
    const figure = prose?.[key] ?? null;
    return { key, value: figure === null ? null : figure * times, cite: prose?.cites[key] ?? null, byHand: prose?.byHand[key] === true };
  };
  const other = !store.refill && heldOf(answer).some((row) => row.fit === FIT.substitute);
  return [part("storing", 1), ...(other ? [part("substitute", ctx.invocationLevel ?? 0)] : [])];
}

/**
 * The bucket the object and the components are dropped in, none for a refill
 * (which spends no components) and for an invocation that is performed.
 * @param {{ctx: Ctx, answer: Answer | null | undefined, costs: Costs | null, loc: (key: string, data?: Record<string, unknown>) => string}} from  `loc` takes a full lang key
 */
export function trinketBuckets({ ctx, answer, costs, loc }) {
  const store = storeOf(ctx, answer);
  if (!store || store.refill) return [];
  /** @type {(key: string, data?: Record<string, unknown>) => string} */
  const say = (key, data) => loc(`${PREFIX}.trinket.${key}`, data);
  const cost = costs?.rows[ctx.invocationLevel ?? 0]?.[store.kind] ?? null;
  const cite = costs?.byHand ? "" : (costs?.cite ?? loc(`${PREFIX}.cite.trinketCosts`));
  /** @type {(rows: (Held & {doc: Item.Stored | null})[], fits: string[]) => number | null} */
  const worthOf = (rows, fits) => rows.filter((row) => fits.includes(row.fit)).reduce((/** @type {number | null} */ sum, { doc, qty }) => {
    const each = doc ? itemWorthSeen(/** @type {Item.Implementation} */ (/** @type {unknown} */ (doc))) : null;
    return sum === null || typeof each !== "number" ? null : sum + each * qty;
  }, 0);
  // The object and the components are each held to the table's cost (BTA 124), so what is due is the sum of the parts.
  const parts = [{ label: say("fit.object"), gp: cost }, { label: say("components"), gp: cost }];
  const policy = {
    legend: say("legend"),
    icon: "fa-gem",
    dropText: say("drop"),
    emptyText: say("empty"),
    accepts: {
      kinds: [ENTRY_KIND.item],
      /** @type {(entry: unknown, doc: Item.Stored | null) => string | null} */
      reason: (_entry, doc) => (doc?.parent?.uuid === ctx.actor.uuid ? null : say("notCarried")),
    },
    fit: { options: [{ key: FIT.object, label: say("fit.object") }, { key: FIT.matched, label: say("fit.matched"), tone: "ok" }, { key: FIT.substitute, label: say("fit.substitute"), tone: "warn" }], fallback: FIT.matched },
    due: { gp: parts.reduce((/** @type {number | null} */ sum, { gp }) => (sum === null || gp === null ? null : sum + gp), 0), cite },
    parts,
    /** @type {(rows: (Held & {doc: Item.Stored | null})[]) => {key: string, notice: string, warn: string, tip: string}[]} */
    verdicts: (rows) => {
      /** @type {(key: string, fits: string[]) => {key: string, notice: string, warn: string, tip: string}[]} */
      const short = (key, fits) => {
        const worth = worthOf(rows, fits);
        return cost !== null && worth !== null && worth < cost ? [{ key, notice: say(key, { cost }), warn: say(`${key}Warn`, { cost }), tip: cite }] : [];
      };
      return [...short("objectShort", [FIT.object]), ...short("componentsShort", [FIT.matched, FIT.substitute])];
    },
  };
  return [{ key: TRINKET_BUCKET, policy, initial: [] }];
}

/** @type {(item: Goods, qty?: number) => object} An item as it stands, to give back; `qty` of it where a stack is only spent in part. */
function sourceOf(item, qty) {
  const data = /** @type {{system: {quantity?: number}}} */ (/** @type {unknown} */ (item.toObject()));
  if (qty !== undefined && data.system.quantity !== undefined) data.system.quantity = qty;
  return data;
}

/**
 * The item a stored invocation makes, from the object it is stored in.
 * @param {Ctx} ctx
 * @param {TrinketKind} kind
 * @param {Goods | null} object
 * @param {number | null} cost
 * @param {(key: string, data?: Record<string, unknown>) => string} loc
 */
function trinketData({ actor, spell, invocationLevel, mode, casts }, kind, object, cost, loc) {
  const once = kind === "disposable";
  const power = {
    key: TRINKET_BUCKET,
    spell: refOf(spell),
    mode: mode ?? "",
    invocationLevel,
    maker: actor.uuid,
    spend: once ? POWER_SPEND.item : POWER_SPEND.charges,
    cost: 1,
    // An invocation whose spell takes a turn takes one from a trinket too.
    activation: casts?.unit === "turns" ? POWER_ACTIVATION.turn : POWER_ACTIVATION.round,
  };
  return {
    name: loc(`${PREFIX}.trinket.name`, { object: object?.name ?? loc(`${PREFIX}.trinket.${kind}`), spell: spell.name, level: invocationLevel ?? "" }),
    type: ITEM_TYPE.item,
    img: object?.img ?? spell.img,
    system: { weight6: 1, quantity: 1, ...(cost === null ? {} : { cost }), ...(once ? {} : { charges: { value: 1, max: 1 } }) },
    flags: { [MODULE_ID]: { [FLAG_MAGIC_ITEM]: { powers: [power] } } },
  };
}

/** @type {(actor: Actor.Stored, data: object[], keepId?: boolean) => Promise<Item.Stored[]>} */
const createOn = async (actor, data, keepId = false) => (data.length ? /** @type {Item.Stored[]} */ (await actor.createEmbeddedDocuments("Item", /** @type {never} */ (data), { keepId })) : []);

/** @type {(item: Goods, value: number) => Promise<unknown>} */
const setCharges = (item, value) => item.update(/** @type {object} */ ({ "system.charges.value": value }));

/** @type {(trinket: Goods, made: boolean) => Promise<TrinketUndo>} Fill an empty trinket again, or lose it to a botch. */
async function refillTrinket(trinket, made) {
  if (made) {
    await setCharges(trinket, 1);
    return { made: null, filled: trinket.uuid, back: [] };
  }
  const back = [sourceOf(trinket)];
  await trinket.delete();
  return { made: null, filled: null, back };
}

/**
 * Store the invocation as its throw came out: a success makes the trinket (or
 * fills the empty one) and spends the object and the components, a botch
 * destroys them, and a failure leaves them.
 * @param {{ctx: Ctx, answer: Answer, outcome: string, costs: Costs | null, loc: (key: string, data?: Record<string, unknown>) => string}} from
 * @returns {Promise<{section: object, undo: TrinketUndo | null} | null>}  null where nothing is stored
 */
export async function storeTrinket({ ctx, answer, outcome, costs, loc }) {
  const store = storeOf(ctx, answer);
  if (!store) return null;
  const { actor } = ctx;
  const { kind, refill } = store;
  /** @type {TrinketUndo} */
  const undo = { made: null, filled: null, back: [] };
  /** @type {(key: string, name: string) => {key: string, nameKey: string, detail: Fragment, total: null, tips: {detail: Fragment[]}}} */
  const row = (key, name) => ({ key, nameKey: `${PREFIX}.row.${key}`, detail: frag("row.trinketDetail", { name }), total: null, tips: { detail: [citeFrag(costs?.cite, "trinketCosts", costs?.byHand)] } });
  const section = { key: "trinket", titleKey: `${PREFIX}.section.trinket`, rows: [row("trinketNone", "")] };
  if (outcome !== OUTCOME.success && outcome !== OUTCOME.botch) return { section, undo: null };
  const made = outcome === OUTCOME.success;
  if (refill) {
    section.rows = [row(made ? "trinketFilled" : "trinketLost", refill.name)];
    return { section, undo: await refillTrinket(refill, made) };
  }
  const goods = heldOf(answer).flatMap((held) => {
    const doc = /** @type {Goods | null} */ (ctx.resolve?.(held.uuid) ?? null);
    return doc?.parent?.uuid === actor.uuid ? [{ ...held, doc }] : [];
  });
  const cost = costs?.rows[ctx.invocationLevel ?? 0]?.[kind] ?? null;
  const object = goods.find((g) => g.fit === FIT.object)?.doc ?? null;
  section.rows = [];
  if (made) {
    const [item] = await createOn(actor, [trinketData(ctx, kind, object, cost, loc)]);
    undo.made = item?.uuid ?? null;
    section.rows.push(row("trinketMade", item?.name ?? ""));
  }
  const back = goods.map((g) => ({ uuid: g.uuid, name: g.doc.name, data: sourceOf(g.doc, g.qty) }));
  const { spent } = await applySettlement(goods.map((g) => ({ uuid: g.uuid, kind: ENTRY_KIND.item, qty: g.qty, action: SETTLE.consume })));
  const gone = back.filter((g) => spent.includes(g.uuid));
  undo.back = gone.map((g) => g.data);
  if (gone.length || !made) section.rows.push(row(made ? "trinketSpent" : "trinketLost", gone.map((g) => g.name).join(", ")));
  return { section, undo };
}

/**
 * Take a storing back: the trinket made goes, the one filled is empty again, and what was spent or lost returns.
 * @param {{actor: Actor.Stored, undo: TrinketUndo, resolve?: ((uuid: string) => unknown) | undefined}} from
 */
export async function unstoreTrinket({ actor, undo, resolve }) {
  /** @type {(uuid: string | null) => Goods | null | undefined} */
  const find = (uuid) => /** @type {Goods | null | undefined} */ (uuid ? resolve?.(uuid) : null);
  const filled = find(undo.filled);
  if (filled) await setCharges(filled, 0);
  await createOn(actor, undo.back);
  await find(undo.made)?.delete();
}

/**
 * Destroy the trinket whose declared use was lost, and post which one it was (BTA p. 124). Any other declaration is left alone.
 * @param {string} spellUuid what the lost declaration was to cast
 */
export async function loseTrinket(spellUuid) {
  const { uuid, key } = splitPowerUuid(spellUuid);
  if (!key) return;
  const item = /** @type {Item.Stored | null} */ (await fromUuid(uuid));
  const actor = /** @type {Actor.Stored | null | undefined} */ (item?.parent);
  if (!item || !actor || (powersOf(item).find((p) => p.key === key)?.maker ?? "") === "") return;
  await item.delete();
  const content = renderRollCard({ title: item.name, subtitle: actor.name, lines: [game.i18n.format(`${PREFIX}.trinket.struck`, { name: actor.name })] });
  await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ actor }) });
}

/** @typedef {{back: object[], filled: string[]}} Drained  the disposable trinkets a purify took, and the ids of those it emptied */

/** @type {(drained: Drained | null | undefined) => number} How many trinkets a purify took or emptied. */
export const drainedCount = (drained) => (drained ? drained.back.length + drained.filled.length : 0);

/**
 * What an invoker's purifying does to the trinkets it made and carries: a
 * disposable one is destroyed and a rechargeable one emptied.
 * @param {Actor.Stored} actor
 * @returns {Promise<Drained>}
 */
export async function drainTrinkets(actor) {
  const own = /** @type {Goods[]} */ (/** @type {unknown} */ ([...actor.items])).filter((item) => powersOf(item).some((p) => p.maker === actor.uuid));
  const recharges = (/** @type {Goods} */ item) => powersOf(item).some((p) => p.spend === POWER_SPEND.charges);
  const full = own.filter((item) => recharges(item) && chargesOf(item) > 0);
  const once = own.filter((item) => !recharges(item) && (quantityOf(item)?.value ?? 1) > 0);
  const out = { back: once.map((item) => sourceOf(item)), filled: full.flatMap((item) => (item.id ? [item.id] : [])) };
  if (full.length) await actor.updateEmbeddedDocuments("Item", /** @type {never} */ (full.map((item) => ({ "_id": item.id, "system.charges.value": 0 }))));
  if (once.length) await actor.deleteEmbeddedDocuments("Item", once.flatMap((item) => (item.id ? [item.id] : [])));
  return out;
}

/**
 * Put back what a purify took from the trinkets.
 * @param {Actor.Stored} actor
 * @param {Drained} drained
 */
export async function undrainTrinkets(actor, { back, filled }) {
  await createOn(actor, back, true);
  const held = filled.filter((id) => actor.items.has(id));
  if (held.length) await actor.updateEmbeddedDocuments("Item", /** @type {never} */ (held.map((id) => ({ "_id": id, "system.charges.value": 1 }))));
}
