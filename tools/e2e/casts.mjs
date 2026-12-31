// @ts-check
/**
 * What the walks of powers, classes and spells read off a page and set up that
 * no sheet makes in a few presses: a document that starts with a record of the
 * module's on it, what a cast left on an actor, and what a window draws with
 * nothing but its class to be found by. A spec reaches them as `casts` through
 * `fixtures.mjs` and runs no page code itself.
 */
import { put } from "./play.mjs";

/** @typedef {import("@playwright/test").Page} Page */
/** @typedef {import("@playwright/test").Locator} Locator */
/** @typedef {{ id: string, uuid: string, name: string }} Made */
/** @typedef {{ id: string, name: string, ref: string | null, quantity: number | null, charges: number | null, level: unknown }} Held */
/** @typedef {{ id: string, name: string, system: { quantity?: number, charges?: { value: number } }, flags: Record<string, { cookbook?: { id?: string }, grantedFrom?: string, magicItem?: { powers?: { invocationLevel?: unknown }[] } } | undefined> }} RawItem */
/** @typedef {{ name: string, duration: object, flags: Record<string, { spellEffect?: { role?: string, spellUuid?: string, duration?: object } } | undefined> }} RawEffect */
/** @typedef {{ system: { hp?: { value: number } }, items: Iterable<RawItem>, effects: Iterable<RawEffect> & { size: number }, createEmbeddedDocuments: (type: string, data: object[]) => Promise<unknown> }} RawActor */
/** @typedef {{ collection: string, deleteCompendium: () => Promise<unknown> }} Pack */
/**
 * @typedef {object} World
 * @property {(uuid: string) => Promise<RawActor>} fromUuid
 * @property {{ messages: { contents: { id: string, flags: Record<string, { castCard?: object } | undefined> }[] } }} game
 * @property {{ tokens: { activate: () => void, get: (id: string) => { control: (how: object) => void } } }} canvas
 * @property {{ lib: { worldTime: { clockReading: () => { dawn: number, hoursPerDay: number } } } }} acksExtras
 * @property {{ documents: { collections: { CompendiumCollection: { createCompendium: (data: object) => Promise<Pack> } } } }} foundry
 * @property {{ create: (data: object, options: object) => Promise<RawActor> }} Actor
 */

/** What a window or a card draws with nothing but its class to be found by. */
export const PART = Object.freeze({
  fact: ".acks-extras-frame__fact", factValue: ".acks-extras-frame__fact-value", factNote: ".acks-extras-frame__fact-note", worked: ".acks-extras-frame__fact-value[data-tooltip-text]",
  row: ".acks-extras-frame__row", rowName: ".acks-extras-frame__row-name", rowValue: ".acks-extras-frame__row-value", switchedOff: '[data-action="effectToggle"]:has(.fa-toggle-off)',
  scanned: ".acks-extras-repair-findings, .acks-extras-repair-clean", attackApply: ".acks-extras-attack-apply button", slotUse: ".acks-extras-slot-use button", cleave: "#chat .acks-extras-cleave",
  windFrom: "select[name='travel.sea.from']", pickSource: "select[name='system.awards.0.choice.from']",
  modifier: ".influence-mod", figure: "td.acks-nums", group: ".form-group", bucketTotal: ".acks-extras-bucket__total", bucketRow: ".acks-extras-bucket__row", regain: ".acks-extras-classes-regain",
  throwPart: ".acks-extras-gnosis__parts li", blocks: ".acks-extras-cast-verdicts li[data-severity='block']", warns: ".acks-extras-cast-verdicts li[data-severity='warn']",
  power: ".acks-extras-item-powers__power", powerName: ".acks-extras-gear-rows__name", points: ".acks-magic-build__level", summonCap: ".acks-extras-cast-summon .acks-extras-cast-invlevel .acks-extras-cast-cap",
  attackWindow: ".application:has(.attack-throw-preview__formula)", waiting: ".acks-extras-research__awaiting-row", card: ".acks-extras-roll-card", warned: ".is-warn",
});

/** @type {<T extends object>(data: T, record: object) => T & { flags: Record<string, object> }} A document's data with a record of the module's on it, as its own window or an import leaves one. */
export const recorded = (data, record) => ({ ...data, flags: { "acks-extras": record } });
/** @type {(data: object, record: object) => object} A token's data whose own creature bears a record of the module's. */
export const recordedToken = (data, record) => ({ ...data, delta: { flags: { "acks-extras": record } } });
/** @type {(page: Page, uuid: string, at: string, value: unknown) => Promise<void>} Write one figure of the module's record on a document. */
export const setRecord = (page, uuid, at, value) => put(page, uuid, { [`flags.acks-extras.${at}`]: value });

/** @type {(options: Locator) => Promise<string[]>} The value of each of these options or boxes, blank ones left out. */
export const valuesOf = (options) => options.evaluateAll((all) => all.map((one) => one.getAttribute("value") ?? "").filter(Boolean));

/** @type {(page: Page) => Promise<string>} The id of the newest chat message. */
export const newestMessage = (page) => page.evaluate(() => /** @type {World} */ (/** @type {unknown} */ (globalThis)).game.messages.contents.at(-1)?.id ?? "");

/** @type {(page: Page) => Promise<string[]>} The ids of the chat messages that are the card of a cast, oldest first: a card of notes alone holds no table to be known by. */
export const castCards = (page) => page.evaluate(() => /** @type {World} */ (/** @type {unknown} */ (globalThis)).game.messages.contents.filter((message) => message.flags["acks-extras"]?.castCard).map(({ id }) => id));

/** @type {(page: Page) => Promise<{ dawn: number, hoursPerDay: number }>} The hour of dawn and the hours of a day, on the world's calendar. */
export const dayOf = (page) => page.evaluate(() => {
  const { dawn, hoursPerDay } = /** @type {World} */ (/** @type {unknown} */ (globalThis)).acksExtras.lib.worldTime.clockReading();
  return { dawn, hoursPerDay };
});

/** @type {(page: Page, tokenId: string) => Promise<void>} Pick a token up as a press on it does, with the token controls open. */
export const controlled = (page, tokenId) => page.evaluate((id) => {
  const { tokens } = /** @type {World} */ (/** @type {unknown} */ (globalThis)).canvas;
  tokens.activate();
  tokens.get(id).control({ releaseOthers: true });
}, tokenId);

/** @type {(page: Page, actor: { uuid: string }) => Promise<Held[]>} What an actor holds: each item's address in the library, count, charges and stored invocation's level. */
export const heldBy = (page, actor) => page.evaluate(async (uuid) => {
  const { items } = await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(uuid);
  return [...items].map((item) => {
    const own = item.flags["acks-extras"];
    return {
      id: item.id, name: item.name, ref: own?.cookbook?.id ?? own?.grantedFrom ?? null, quantity: item.system.quantity ?? null, charges: item.system.charges?.value ?? null,
      level: own?.magicItem?.powers?.[0]?.invocationLevel ?? null,
    };
  });
}, actor.uuid);

/** @type {(page: Page, actors: { uuid: string }[]) => Promise<{ hp: number | null, items: string[], effects: string[] }[]>} What a cast and its Undo must leave as they were: hit points, items and effects of each actor. */
export const stateOf = (page, actors) => page.evaluate((uuids) => Promise.all(uuids.map(async (uuid) => {
  const { system, items, effects } = await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(uuid);
  const names = (/** @type {Iterable<{ name: string }>} */ all) => [...all].map(({ name }) => name).toSorted((a, b) => a.localeCompare(b));
  return { hp: system.hp?.value ?? null, items: names(items), effects: names(effects) };
})), actors.map(({ uuid }) => uuid));

/** @type {(page: Page, actor: Made, item: Made) => Promise<{ role: string, duration: object }[]>} What the item's powers have left on the actor, the running cast's own record (`caster`) first: each record's part and duration. */
export const leftBy = (page, actor, item) => page.evaluate(async ([uuid, id]) => {
  const { effects } = await /** @type {World} */ (/** @type {unknown} */ (globalThis)).fromUuid(uuid);
  return [...effects].flatMap((effect) => {
    const record = effect.flags["acks-extras"]?.spellEffect;
    return record?.spellUuid?.includes(`Item.${id}#power.`) ? [{ role: record.role ?? "", duration: record.duration ?? effect.duration }] : [];
  });
}, /** @type {[string, string]} */ ([actor.uuid, item.id]));

/** @type {(dialog: Locator) => Promise<string[][]>} The parts of a throw as an invocation's window lists them: each one's words, then its figure. */
export const throwParts = (dialog) => dialog.locator(PART.throwPart).evaluateAll((items) => items.map((li) => [...li.querySelectorAll("span")].map((span) => span.textContent.trim())));

/** @type {(items: Locator) => Promise<string[]>} What each list item draws as its bullet: its own mark and any drawn before it. */
export const bulletsOf = (items) => items.evaluateAll((all) => all.flatMap((li) => [getComputedStyle(li).listStyleType, getComputedStyle(li, "::before").content.replace("normal", "none")]));

/** @type {(zone: Locator, uuid: string, type?: string) => Promise<void>} Drop an item, or a document of the kind named, on a place that takes one, as a drag from a sheet under another window does. */
export async function dropItem(zone, uuid, type = "Item") {
  const dataTransfer = await zone.page().evaluateHandle(([at, kind]) => {
    const data = new DataTransfer();
    data.setData("text/plain", JSON.stringify({ type: kind, uuid: at }));
    return data;
  }, [uuid, type]);
  await zone.dispatchEvent("drop", { dataTransfer });
}

/** @type {(page: Page, name: string, item: object) => Promise<number>} How many effects a character in a compendium of its own bears once it is given this item; the compendium goes again. */
export const packedEffects = (page, name, item) => page.evaluate(async ([label, data]) => {
  const { foundry: api, Actor } = /** @type {World} */ (/** @type {unknown} */ (globalThis));
  const pack = await api.documents.collections.CompendiumCollection.createCompendium({ type: "Actor", label, name: label.toLowerCase().replaceAll(" ", "-") });
  try {
    const actor = await Actor.create({ name: label, type: "character" }, { pack: pack.collection });
    await actor.createEmbeddedDocuments("Item", [data]);
    // The hooks answer a create after it resolves.
    await new Promise((done) => {
      setTimeout(done, 1500);
    });
    return actor.effects.size;
  } finally {
    await pack.deleteCompendium();
  }
}, /** @type {[string, object]} */ ([name, item]));
