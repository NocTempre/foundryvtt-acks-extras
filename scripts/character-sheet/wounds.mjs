/* global game, Hooks, foundry, ChatMessage, CONFIG, console, document, DOMParser */
/**
 * A character's recorded wounds: the permanent effects a core Mortal Wounds or
 * Tampering with Mortality result becomes, and the rows the Effects tab lists
 * them in.
 *
 * Core rolls both tables and posts the result as a chat card flagged
 * `flags.acks.mortalWounds`, speaking for the character. This file adds one
 * press to that card's foot, which writes ONE Active Effect on the speaking
 * character: no duration, no changes, no statuses, core's result text as its
 * description, and the record below under `flags["acks-extras"].wound`. A wound
 * recorded with nothing imported is bare and its scar tier is picked by hand on
 * its row (`WOUND_TIERS`); core's prose is display only and is never read for a
 * tier or a mechanic. The card's table, d20 band and d6 are stored as the key
 * that joins the wound to the book's row.
 *
 * The card is never written: a seat cannot update another seat's message, so
 * "recorded" is found by searching the character's effects for the wound whose
 * `message` is the card's uuid. The press and the foot are repainted from that
 * search on render, after a press, and whenever a wound effect is created or
 * deleted. Who may press is Foundry's own permission, the character's
 * ownership. Where the decisions were made is `docs/character-sheet/DECISIONS.md`.
 */
import { MODULE_ID, LANG } from "./constants.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { changesLine } from "../lib/changes-line.mjs";
import { makeLoc, elementOf } from "../lib/util.mjs";
import { scarringRule, scarringStanding, SCAR_TIERS } from "../lib/wounds.mjs";

const loc = makeLoc(LANG);

/** The flag under `flags["acks-extras"]` that marks a wound effect and holds its record. */
export const WOUND_FLAG = "wound";

/** The scar tiers a wound row's select offers; the scarring standing counts the tier of every recorded wound. */
export const WOUND_TIERS = SCAR_TIERS;

/** The icon a recorded wound wears: a core `icons/svg` path, referenced and never copied. */
export const WOUND_ICON = "icons/svg/blood.svg";

/** Where core ships the tables its two windows roll, relative to the server root. */
const CORE_TABLES = "systems/acks/ruledata/internal_tables.json";

/** The class of the foot added to a core card. */
const FOOT = "acks-extras-wound-foot";

/**
 * The record a wound carries. `kind` is `"mortal"` or `"tampering"` (null for a
 * wound added by hand), `table` the core table's key within its `category`
 * (null where core's table file could not be read), `band` the d20 band
 * `[min, max]` and `d6` the die that picked the cell. `message` is the uuid of
 * the card it was recorded from.
 * @typedef {{kind: string|null, category: string|null, table: string|null, tableName: string|null, d20: number|null, band: number[]|null, d6: number|null, tier: string, message: string|null}} WoundRecord
 */

/** A whole number, else null. */
function whole(v) {
  const n = Number(v);
  return v !== null && v !== "" && v !== undefined && Number.isFinite(n) ? n : null;
}

/** A string with content, else null. */
function text(v) {
  return typeof v === "string" && v.trim() ? v : null;
}

/**
 * Read a wound's record from an effect, or null for an effect that is not one.
 * Every field is read as unknown: a tier that is not one of `WOUND_TIERS` reads
 * as `"none"`, a band that is not two numbers as null.
 * @param {{flags?: object}|null|undefined} effect
 * @returns {WoundRecord|null}
 */
export function woundOf(effect) {
  const raw = effect?.flags?.[MODULE_ID]?.[WOUND_FLAG];
  if (!raw || typeof raw !== "object") return null;
  const band = Array.isArray(raw.band) && raw.band.length === 2 ? raw.band.map(whole) : null;
  return {
    kind: raw.kind === "mortal" || raw.kind === "tampering" ? raw.kind : null,
    category: text(raw.category),
    table: text(raw.table),
    tableName: text(raw.tableName),
    d20: whole(raw.d20),
    band: band && band.every((n) => n !== null) ? band : null,
    d6: whole(raw.d6),
    tier: WOUND_TIERS.includes(raw.tier) ? raw.tier : "none",
    message: text(raw.message),
  };
}

/** Whether an effect is a recorded wound. */
export function isWoundEffect(effect) {
  return woundOf(effect) !== null;
}

/**
 * A fresh wound record: bare, tier none, every join field null unless given.
 * @param {Partial<WoundRecord>} [fields]
 * @returns {WoundRecord}
 */
export function bareWound(fields = {}) {
  return { kind: null, category: null, table: null, tableName: null, d20: null, band: null, d6: null, message: null, ...fields, tier: "none" };
}

/** The wounds recorded on an actor: its own effects that carry the record. */
export function woundEffects(actor) {
  return [...(actor?.effects ?? [])].filter(isWoundEffect);
}

/** The actor's wound recorded from the card with this uuid, or null. */
export function woundForMessage(actor, uuid) {
  return uuid ? woundEffects(actor).find((e) => woundOf(e).message === uuid) ?? null : null;
}

/**
 * Index core's table file by table display name: `{kind, category, table}` for
 * each name, `kind` being `"mortal"` for the `mortal_wounds` category and
 * `"tampering"` for `tampering`. A name that appears twice is dropped as
 * ambiguous.
 * @param {object} json core's `internal_tables.json`
 * @returns {Map<string, {kind: string, category: string, table: string}>}
 */
export function indexCoreTables(json) {
  const index = new Map();
  const dupes = new Set();
  for (const [category, kind] of [["mortal_wounds", "mortal"], ["tampering", "tampering"]]) {
    const tables = json?.[category];
    if (!tables || typeof tables !== "object") continue;
    for (const [table, def] of Object.entries(tables)) {
      const name = def?.name;
      if (typeof name !== "string") continue;
      if (index.has(name)) dupes.add(name);
      index.set(name, { kind, category, table });
    }
  }
  for (const name of dupes) index.delete(name);
  return index;
}

/** The index of core's tables, fetched once per client; null where the file could not be read. */
let coreIndex;

/** Fetch core's table file once and index it; a failure is remembered as null. */
async function coreTables() {
  if (coreIndex !== undefined) return coreIndex;
  try {
    const res = await fetch(foundry.utils.getRoute(CORE_TABLES));
    coreIndex = res.ok ? indexCoreTables(await res.json()) : null;
  } catch (err) {
    console.warn(`${MODULE_ID} | core's wound tables could not be read; wounds record without a table key`, err);
    coreIndex = null;
  }
  return coreIndex;
}

/**
 * The record a core card's roll result makes: the table found by its display
 * name in core's index (a name core's file does not hold leaves the kind and
 * table null), the d20 and its band, the d6, and the card's uuid.
 * @param {object} rollResult core's `flags.acks.rollResult`
 * @param {string} uuid the card's uuid
 * @param {Map<string, {kind: string, category: string, table: string}>|null} index
 * @returns {WoundRecord}
 */
export function recordFromRoll(rollResult, uuid, index) {
  const name = text(rollResult?.tableName);
  const found = name ? index?.get(name) ?? null : null;
  const min = whole(rollResult?.min);
  const max = whole(rollResult?.max);
  return bareWound({
    kind: found?.kind ?? null,
    category: found?.category ?? null,
    table: found?.table ?? null,
    tableName: name,
    d20: whole(rollResult?.d20Result),
    band: min !== null && max !== null ? [min, max] : null,
    d6: whole(rollResult?.d6Result),
    message: uuid,
  });
}

/** Plain text of an HTML string, read inertly (a parsed document runs no script and loads no image). */
export function plainText(html) {
  if (!html) return "";
  return (new DOMParser().parseFromString(String(html), "text/html").body.textContent ?? "").trim();
}

/** A wound's name from its table: "{table} wound", "{table} side effect" for a tampering result, the table's own name where its kind is unknown, a plain name with no table. */
export function woundName(record) {
  if (!record.tableName) return loc("wounds.nameBare");
  if (!record.kind) return record.tableName;
  return loc(record.kind === "tampering" ? "wounds.nameTampering" : "wounds.nameMortal", { table: record.tableName });
}

/**
 * Write one wound on an actor from a core card and return it. Nothing is
 * written to the card.
 * @param {Actor} actor
 * @param {ChatMessage} message a card flagged `flags.acks.mortalWounds`
 * @returns {Promise<ActiveEffect|null>}
 */
export async function recordWound(actor, message) {
  const existing = woundForMessage(actor, message.uuid);
  if (existing) return existing;
  const result = message.flags?.acks?.rollResult ?? {};
  const record = recordFromRoll(result, message.uuid, await coreTables());
  const body = text(result.selectedEffect);
  const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
    {
      name: woundName(record),
      img: WOUND_ICON,
      disabled: false,
      ...(body ? { description: `<p>${foundry.utils.escapeHTML(body)}</p>` } : {}),
      flags: { [MODULE_ID]: { [WOUND_FLAG]: record } },
    },
  ]);
  return effect ?? null;
}

/** Write a bare wound by hand and return its effect: tier none, no join key, no changes. */
export async function addBareWound(actor) {
  const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [
    { name: loc("wounds.nameBare"), img: WOUND_ICON, disabled: false, flags: { [MODULE_ID]: { [WOUND_FLAG]: bareWound() } } },
  ]);
  return effect ?? null;
}

/** Set the scar tier a wound carries; a value that is not a tier is refused. */
export async function setWoundTier(effect, tier) {
  if (!WOUND_TIERS.includes(tier) || !isWoundEffect(effect)) return;
  await effect.update({ [`flags.${MODULE_ID}.${WOUND_FLAG}.tier`]: tier });
}

/**
 * The statuses of an effect as a comma line of their names, each from
 * `CONFIG.statusEffects` and the id itself where core has no entry.
 */
function statusLine(effect) {
  return [...(effect.statuses ?? [])]
    .map((id) => {
      const config = CONFIG.statusEffects?.find?.((s) => s.id === id);
      return config?.name ? game.i18n.localize(config.name) : id;
    })
    .join(", ");
}

/** The line a wound's row shows: its statuses and its changes, or the line that says none was imported. */
export function woundLine(effect) {
  const parts = [statusLine(effect), changesLine(effect)].filter(Boolean);
  return parts.length ? parts.join(" · ") : loc("wounds.noRow");
}

/** The table, band and d6 a wound was recorded from, as one line; empty for a wound added by hand. */
export function woundSource(record) {
  if (!record.tableName && !record.band && record.d6 === null) return "";
  const band = record.band ? (record.band[0] === record.band[1] ? `${record.band[0]}` : `${record.band[0]}–${record.band[1]}`) : null;
  return [record.tableName, band, record.d6 !== null ? `d6 ${record.d6}` : null].filter(Boolean).join(" · ");
}

/**
 * The Wounds and scars section's data for an actor: the standing line over
 * the tier of every enabled wound, and one row per wound, suppressed ones
 * included.
 * @param {Actor} actor
 * @param {{openBuckets?: Set<string>}} [options] `openBuckets` holds the `wound:<id>` keys of the rows shown open
 */
export function buildWoundsSection(actor, { openBuckets = new Set() } = {}) {
  const effects = woundEffects(actor);
  const rule = scarringRule();
  // A suppressed wound is listed with its tier but adds nothing to the standing.
  const standing = scarringStanding(effects.filter((e) => !e.disabled).map((e) => woundOf(e).tier), rule);
  const tierLabel = (tier) => loc(`wounds.tier.${tier}`);
  const rows = effects.map((effect) => {
    const record = woundOf(effect);
    const key = `wound:${effect.id}`;
    return {
      id: effect.id,
      bucket: key,
      name: effect.name,
      img: effect.img,
      line: woundLine(effect),
      tier: record.tier,
      tierOptions: WOUND_TIERS.map((t) => ({ key: t, label: tierLabel(t), selected: t === record.tier })),
      disabled: !!effect.disabled,
      open: openBuckets.has(key),
      description: plainText(effect.description),
      source: woundSource(record),
    };
  });
  return {
    rows,
    standing: {
      label: loc("wounds.standing", { tier: tierLabel(standing.tier) }),
      counts: loc("wounds.counts", { minor: standing.minorCount, notable: standing.notableCount, gruesome: standing.gruesomeCount }),
      tip: rule ? "" : loc("wounds.standingTip"),
    },
  };
}

/** The card's foot, repainted from what the character holds: the press, or the "Recorded" line with its Open link. */
function paintFoot(message, root) {
  for (const old of root.querySelectorAll(`.${FOOT}`)) old.remove();
  if (!message?.flags?.acks?.mortalWounds) return;
  const actor = ChatMessage.getSpeakerActor?.(message.speaker) ?? game.actors?.get(message.speaker?.actor);
  if (!actor?.isOwner) return;
  const foot = document.createElement("div");
  foot.className = FOOT;
  const done = woundForMessage(actor, message.uuid);
  if (done) {
    const said = document.createElement("span");
    said.textContent = loc("wounds.recordedOn", { name: actor.name });
    const open = document.createElement("button");
    open.type = "button";
    open.className = `${FOOT}__open`;
    open.textContent = loc("wounds.open");
    open.addEventListener("click", (event) => {
      event.preventDefault();
      woundForMessage(actor, message.uuid)?.sheet?.render(true);
    });
    foot.append(said, open);
  } else {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `${FOOT}__press`;
    button.textContent = loc("wounds.record", { name: actor.name });
    bindCardButton(
      button,
      async () => {
        await recordWound(actor, message);
        paintFoot(message, root);
      },
      { failed: "recording a wound failed" },
    );
    foot.append(button);
  }
  (root.querySelector(".message-content") ?? root).append(foot);
}

/** Repaint the foot of every card of the chat log that offers this wound's press, after a wound is made or removed. */
function repaintCards(effect) {
  const uuid = woundOf(effect)?.message;
  if (!uuid || typeof document === "undefined") return;
  const id = uuid.split(".").pop();
  const message = game.messages?.get(id);
  if (!message) return;
  for (const root of document.querySelectorAll(`[data-message-id="${id}"]`)) paintFoot(message, root);
}

/**
 * Wire the press onto core's Mortal Wounds and Tampering with Mortality
 * cards, and keep each card's foot in step with the wounds the character
 * holds. Called once, from the character sheet's init.
 */
export function registerWounds() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const root = elementOf(html);
    if (root) paintFoot(message, root);
  });
  for (const hook of ["createActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, repaintCards);
}
