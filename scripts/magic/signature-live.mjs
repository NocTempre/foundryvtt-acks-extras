// @ts-check
/* global game, canvas, ChatMessage, Hooks, foundry */
/**
 * Spell signatures in the live world (`signature.mjs` is the model): the cards
 * that show them, the throw that recognises one, the record of a scene's arcane
 * casts, and what Sensing Power reads from it.
 *
 * Every press follows the click rule (`lib/throw-dialog.mjs`): a click runs it and
 * posts a card, a right click opens its board first. A scene's record is written
 * by the active GM's client; a cast made with no GM connected leaves none.
 */
import { FLAG_SENSED_HOURS, FLAG_TRACES, MODULE_ID, SIGNATURE_CARD_FLAG, TRACE_HANDLER } from "./constants.mjs";
import { SENSING, agoText, recogniseButton, recognisersOf, sameOrder, sensedOf, signatureKept, signatureLoc as loc, signatureOf, traceOf, tracesOf, withTraces } from "./signature.mjs";
import { abilityModifiers } from "../lib/effect-scan.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { heldAbility } from "../lib/capabilities.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { askBoard, askThrow, asksBoard, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { autoVerdict, naturalDecidedLine, rollThrow } from "../lib/throws.mjs";
import { SECONDS_PER_HOUR } from "../lib/time-unit.mjs";
import { docOf, escape as esc, judgesAndOwners, numOrNull, unset, viewedTokenOf } from "../lib/util.mjs";

/** @typedef {import("./signature.mjs").Signature} Signature */
/** @typedef {import("./signature.mjs").Trace} Trace */
/** @typedef {import("./signature.mjs").Recogniser} Recogniser */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{update: (changes: Record<string, unknown>) => Promise<unknown>}} Writable a document, written by dotted paths the system's types do not know */
/** @typedef {{target: number | null, source: string, parts?: {label: string, value: number}[]}} Check a member's resolved throw (`formation/party-rolls.mjs`) */

/** The Recognise button of this file's own cards. */
const RECOGNISE = "magicSignatureRecognise";

/**
 * The canvas as a seat has it: one with the canvas switched off has no layers.
 * @returns {{scene?: Scene.Stored | null, tokens?: {controlled: {actor?: Actor.Stored | null}[]}}}
 */
const stage = () => /** @type {ReturnType<typeof stage>} */ (/** @type {unknown} */ (canvas));

/** @returns {boolean} whether this seat is a Judge's */
const isJudge = () => game.user.isGM;

/**
 * The scene an actor stands on, else the one in view.
 * @param {Actor.Stored} actor
 * @returns {Scene.Stored | null}
 */
function sceneOf(actor) {
  return /** @type {Scene.Stored | null} */ (/** @type {unknown} */ (viewedTokenOf(actor)?.parent ?? stage().scene ?? null));
}

/**
 * The character a card's press acts as: the first selected token's actor this seat owns, else the user's own.
 * @returns {Actor.Stored | null}
 */
function pressingActor() {
  const picked = stage().tokens?.controlled.find((token) => token.actor?.isOwner)?.actor;
  return /** @type {Actor.Stored | null} */ (picked ?? game.user.character);
}

/* -------------------------------------------- */
/*  The record of a scene's casts                */
/* -------------------------------------------- */

/**
 * Note an arcane cast on its caster's scene. A divine one leaves nothing Sensing
 * Power reads (RR p. 183); one of no single kind is noted, and is the Judge's to hide.
 * @param {{caster: Actor.Stored, spell: {name: string}, castId?: string, signature: Signature}} cast
 * @returns {Promise<void>}
 */
export async function noteCast({ caster, spell, castId = foundry.utils.randomID(), signature }) {
  const scene = sceneOf(caster);
  if (!scene || signature.kind === "divine") return;
  const { askActiveGM, executeAsGM } = await import("../lib/sockets.mjs");
  const payload = { sceneId: scene.id, casterUuid: caster.uuid, trace: { ...signature, id: castId, caster: caster.name, spell: spell.name } };
  await (isJudge() ? executeAsGM(TRACE_HANDLER, payload) : askActiveGM(TRACE_HANDLER, payload));
}

/**
 * The GM's client writes a cast a seat sent, once it finds the sender owns the caster.
 * @param {unknown} payload
 * @returns {Promise<boolean>}
 */
async function traceHandler(payload) {
  if (!isRecord(payload)) return false;
  const { senderOwns } = await import("../lib/sockets.mjs");
  const caster = docOf(String(payload["casterUuid"]));
  const sender = typeof payload["requestUserId"] === "string" ? payload["requestUserId"] : null;
  const scene = game.scenes.get(String(payload["sceneId"]));
  const sent = isRecord(payload["trace"]) ? payload["trace"] : {};
  const trace = traceOf({ ...sent, at: game.time.worldTime, hidden: false });
  if (!scene || !trace || !senderOwns(sender, /** @type {Actor.Stored} */ (caster))) return false;
  await writeTraces(scene, withTraces(tracesOf(scene), [trace]));
  return true;
}

/**
 * @param {Scene.Stored} scene
 * @param {Trace[]} traces
 * @returns {Promise<unknown>}
 */
const writeTraces = (scene, traces) => /** @type {Writable} */ (scene).update({ [`flags.${MODULE_ID}.${FLAG_TRACES}`]: traces });

/**
 * A spell cast with no cast window has no cast card: its signature is shown on a card of its own.
 * @param {Item} item
 * @param {string | null} kind  the cast's magic kind
 * @returns {Promise<void>}
 */
export async function showBareCast(item, kind) {
  const caster = /** @type {Actor.Stored | null} */ (item.parent);
  if (!caster) return;
  const signature = signatureOf(caster, item, kind);
  if (signature.look || signature.order) {
    const content = renderRollCard({ title: item.name, subtitle: caster.name, flavor: signature.look, bare: true, buttons: [recogniseButton(RECOGNISE)] });
    await postInChatMode({ speaker: ChatMessage.getSpeaker({ actor: caster }), content, flags: cardFlags([signature]) });
  }
  await noteCast({ caster, spell: item, signature });
}

/**
 * The flags of a card with signatures to recognise.
 * @param {Signature[]} rows
 * @returns {ChatMessage.CreateData["flags"]}
 */
const cardFlags = (rows) => /** @type {ChatMessage.CreateData["flags"]} */ ({ [MODULE_ID]: { [SIGNATURE_CARD_FLAG]: rows.map(({ look, order, kind }) => ({ look, order, kind })) } });

/* -------------------------------------------- */
/*  Recognising one                              */
/* -------------------------------------------- */

/** @typedef {{label: string, value: number}} CheckPart */

/**
 * How a member's throw is resolved and its parts are worded (`formation/party-rolls.mjs`), set at registration.
 * @type {{resolveCheck: (actor: Actor.Stored, cfg: object) => unknown, partText: (part: CheckPart) => string}}
 */
let checks = { resolveCheck: () => null, partText: (part) => part.label };

/**
 * What a character recognises a signature with: the proficiency held and its own
 * throw, conditions and the Judge's adjustment included; null where none is held.
 * @param {Actor.Stored} actor
 * @param {string} kind
 * @returns {{by: Recogniser, name: string, target: number | null, source: string} | null}
 */
function recogniseFigures(actor, kind) {
  const { resolveCheck, partText } = checks;
  for (const by of recognisersOf(kind)) {
    const held = heldAbility(actor, by.token, by.name);
    if (!held) continue;
    const check = /** @type {Check | null} */ (resolveCheck(actor, { flagKey: by.token, capability: by.token, advKey: null, pattern: by.name, rollKey: null }));
    const name = held.name ?? "";
    return { by, name, target: check?.target ?? null, source: check ? [check.source, ...(check.parts ?? []).map((part) => partText(part))].join(", ") : name };
  }
  return null;
}

/**
 * The card's sentence for a verdict.
 * @param {boolean | null} success
 * @param {string} order
 * @returns {string}
 */
function verdictNote(success, order) {
  if (success === null) return loc("noTarget");
  if (!success) return loc("notRecognised");
  return order ? loc("recognised", { order }) : loc("recognisedUnnamed");
}

/**
 * Post what came of a try at one signature.
 * @param {Actor.Stored} actor
 * @param {Signature} signature
 * @param {{row: RollCardRow, success: boolean | null, cite: string, rolls?: Awaited<ReturnType<typeof rollThrow>>["roll"][]}} made
 * @returns {Promise<unknown>}
 */
function postRecognised(actor, signature, { row, success, cite, rolls = [] }) {
  const content = renderRollCard({ title: loc("recogniseTitle"), flavor: signature.look, note: verdictNote(success, signature.order), sections: [{ rows: [row] }], footnote: cite });
  return postInChatMode({ speaker: ChatMessage.getSpeaker({ actor }), content, rolls: /** @type {ChatMessage.CreateData["rolls"]} */ (/** @type {unknown} */ (rolls)) });
}

/** @type {(success: boolean | null) => Partial<RollCardRow>} */
const verdictOf = (success) => (success === null ? {} : { outcome: game.i18n.localize(success ? "ACKS-ABILITIES.roll.success" : "ACKS-ABILITIES.roll.failure"), emphasis: success ? "success" : "failure" });

/** @typedef {NonNullable<ReturnType<typeof recogniseFigures>>} Figures */

/**
 * What a plain click settles with no throw: one of the signature's own order who
 * holds the proficiency knows it, and a character with nothing to throw is told so.
 * @param {Actor.Stored} actor
 * @param {Signature} signature
 * @param {Figures | null} figures
 * @param {string} cite
 * @returns {Promise<boolean>} whether it was settled
 */
async function settledByClick(actor, signature, figures, cite) {
  if (!figures) {
    notifyGuidance("warn", loc("noProficiency", { name: actor.name, cite }));
    return true;
  }
  if (sameOrder(signatureKept(actor).order, signature.order)) {
    await postRecognised(actor, signature, { row: { name: actor.name, total: "—", detail: loc("ownOrder", { ability: figures.name }), ...verdictOf(true) }, success: true, cite });
    return true;
  }
  if (figures.target !== null) return false;
  notifyGuidance("warn", loc("noThrow", { ability: figures.name, cite }));
  return true;
}

/**
 * Throw to recognise a signature, the board first on a right click, where a target nobody imported is typed.
 * @param {Actor.Stored} actor
 * @param {Signature} signature
 * @param {Figures | null} figures
 * @param {{cite: string, event: Event | null}} press
 * @returns {Promise<void>}
 */
async function throwToRecognise(actor, signature, figures, { cite, event }) {
  const target = figures?.target ?? null;
  const source = figures?.source ?? loc("untrained");
  // A saved change is a difference from a worked-out target, so with none there is nothing to keep it against.
  const kept = figures && target !== null ? { holder: actor, id: figures.by.saved } : { holder: null, id: "" };
  const edit = await askThrow({ title: loc("recogniseTitle"), name: actor.name, source, target, blank: target === null, ...kept, event });
  if (!edit) return;
  const thrown = editedThrow({ target }, edit, savedChange(kept.holder, kept.id));
  const { roll, natural, total } = await rollThrow({ asked: thrown.asked });
  const aimed = thrown.target === null ? {} : { target: thrown.target };
  const success = autoVerdict(natural, { proficient: figures !== null }) ?? (thrown.target === null ? null : total >= thrown.target);
  const decided = success === null ? null : naturalDecidedLine({ natural, total, ...aimed, success });
  const row = { name: actor.name, total, ...aimed, targetTooltip: cite, detail: source, trace: traceLine(roll), decided: decided ?? "", changed: thrown.changed, ...verdictOf(success) };
  await postRecognised(actor, signature, { row, success, cite, rolls: [roll] });
}

/**
 * Press Recognise for the selected character.
 * @param {unknown} card  a card's kept data, or anything with the `signature` to recognise
 * @param {Event | null} [event]
 * @returns {Promise<void>}
 */
export async function pressRecognise(card, event = null) {
  const signature = signatureAt(isRecord(card) ? card["signature"] : null);
  const actor = pressingActor();
  if (!actor) {
    notifyGuidance("warn", loc("noCharacter"));
    return;
  }
  const figures = recogniseFigures(actor, signature.kind);
  const cite = (figures ? [figures.by] : recognisersOf(signature.kind)).map((by) => by.cite).join(", ");
  if (!asksBoard(event) && (await settledByClick(actor, signature, figures, cite))) return;
  await throwToRecognise(actor, signature, figures, { cite, event });
}

/* -------------------------------------------- */
/*  Sensing Power                                */
/* -------------------------------------------- */

/**
 * How many hours back an actor's Sensing Power reads: the figure typed on the
 * board, else the ability's own; null where neither is there.
 * @param {Actor.Stored} actor
 * @param {{id?: string | null, flags?: unknown} | null} item
 * @returns {{own: number | null, hours: number | null}}
 */
function hoursBack(actor, item) {
  const own = abilityModifiers(actor, "signatureHours").find((modifier) => modifier.itemId === item?.id)?.value ?? null;
  const flags = isRecord(item?.flags) ? item.flags[MODULE_ID] : null;
  const typed = isRecord(flags) ? numOrNull(flags[FLAG_SENSED_HOURS]) : null;
  return { own, hours: typed ?? own };
}

/** @typedef {{hours: number | null, traces: Trace[]}} SensedSaid what the board answers: the hours back, and the scene's casts as the Judge left them */

/**
 * The Judge's part of the board: each cast with a box that lists it, and the fields that add one.
 * @param {Trace[]} traces
 * @param {number} now
 * @returns {string}
 */
function tracesHtml(traces, now) {
  const rows = traces.map((trace, i) => {
    const name = [trace.caster, trace.spell].filter(Boolean).join(", ");
    return `<tr><td><input type="checkbox" name="listed.${i}"${trace.hidden ? "" : " checked"} aria-label="${esc(loc("listed"))}: ${esc(name)}" /></td><td>${esc(name)}<span class="acks-extras-roll-detail">${esc(trace.look || loc("noLook"))}</span></td><td>${esc(agoText(now - trace.at))}</td></tr>`;
  });
  const heads = ["listed", "cast", "when"].map((key) => `<th>${esc(loc(key))}</th>`).join("");
  const table = rows.length > 0 ? `<table class="acks-table"><thead><tr>${heads}</tr></thead><tbody>${rows.join("")}</tbody></table>` : "";
  const field = (/** @type {string} */ name, type = "text") => `<div class="form-group"><label>${esc(loc(`add.${name}`))}</label><input type="${type}" name="add.${name}"${type === "number" ? ' min="0" step="any"' : ""} /></div>`;
  return `${table}<fieldset><legend>${esc(loc("add.title"))}</legend>${field("look")}${field("order")}${field("hours", "number")}</fieldset>`;
}

/**
 * Read the board's fields: the hours, each cast's box, and the cast added by hand where one was described.
 * @param {(name: string) => unknown} valueOf
 * @param {Trace[]} traces
 * @param {number} now
 * @returns {SensedSaid}
 */
function readSensed(valueOf, traces, now) {
  const kept = traces.map(({ hidden, ...trace }, i) => {
    const box = valueOf(`listed.${i}`);
    return (box === null ? hidden === true : box === "") ? { ...trace, hidden: true } : trace;
  });
  const [look, order] = [valueOf("add.look"), valueOf("add.order")];
  const at = now - (numOrNull(valueOf("add.hours")) ?? 0) * SECONDS_PER_HOUR;
  const added = look || order ? traceOf({ id: foundry.utils.randomID(), look, order, kind: "arcane", at }) : null;
  return { hours: numOrNull(valueOf("hours")), traces: withTraces(kept, added ? [added] : []) };
}

/**
 * The board of Sensing Power: the hours back, and for a Judge the scene's casts.
 * Saving keeps the hours on the ability and the casts on the scene.
 * @param {Scene.Stored} scene
 * @param {{item: Item.Stored | null, own: number | null, hours: number | null, now: number}} at
 * @returns {Promise<SensedSaid | null>}
 */
function askSensed(scene, { item, own, hours, now }) {
  const traces = tracesOf(scene);
  const judge = isJudge();
  const hint = `<p class="hint">${esc(loc(judge ? "boardJudge" : "board"))}</p>`;
  const back = `<div class="form-group"><label data-tooltip-text="${esc(SENSING.cite)}">${esc(loc("hoursBack"))}</label><input type="number" min="0" step="any" name="hours" value="${hours ?? ""}" /></div>`;
  return askBoard({
    title: loc("senseTitle"),
    content: `${hint}${back}${judge ? tracesHtml(traces, now) : ""}`,
    read: (valueOf) => readSensed(valueOf, traces, now),
    once: { label: loc("senseOnce"), icon: "fa-solid fa-eye" },
    save: async (said) => {
      const typed = said.hours === null || said.hours === own ? unset() : said.hours;
      await /** @type {Writable | null} */ (item)?.update({ [`flags.${MODULE_ID}.${FLAG_SENSED_HOURS}`]: typed });
      if (judge) await writeTraces(scene, said.traces);
    },
  });
}

/**
 * Press Sensing Power: the arcane signatures cast on the character's scene, on a card for its owners and the Judges.
 * @param {Actor.Stored} actor
 * @param {Event | null} [event]
 * @returns {Promise<void>}
 */
export async function senseSignatures(actor, event = null) {
  const scene = sceneOf(actor);
  if (!scene) {
    notifyGuidance("warn", loc("noScene"));
    return;
  }
  const item = /** @type {Item.Stored | null} */ (/** @type {unknown} */ (heldAbility(actor, SENSING.token, SENSING.name)));
  const now = game.time.worldTime;
  const back = hoursBack(actor, item);
  const said = asksBoard(event) ? await askSensed(scene, { item, ...back, now }) : { hours: back.hours, traces: tracesOf(scene) };
  if (!said) return;
  if (said.hours === null) {
    notifyGuidance("warn", loc("noHours", { cite: SENSING.cite }));
    return;
  }
  const sensed = sensedOf(said.traces, { now, hours: said.hours });
  const rows = sensed.map((trace, i) => ({ name: trace.look || loc("noLook"), total: agoText(now - trace.at), actions: trace.look || trace.order ? [recogniseButton(RECOGNISE, i)] : [] }));
  const content = renderRollCard({
    title: loc("senseTitle"),
    subtitle: actor.name,
    note: loc("sensedNote", { hours: said.hours }),
    noteTooltip: SENSING.cite,
    sections: [{ rows }],
    empty: loc("sensedNone"),
    labels: { name: loc("signature"), total: loc("when"), actions: "" },
    footnote: SENSING.cite,
  });
  await postToJudges({ speaker: ChatMessage.getSpeaker({ actor }), content, flags: cardFlags(sensed), alsoTo: judgesAndOwners(actor) });
}

/* -------------------------------------------- */
/*  Registration                                 */
/* -------------------------------------------- */

/**
 * The signature a stored card row holds.
 * @param {unknown} raw
 * @returns {Signature}
 */
function signatureAt(raw) {
  const trace = isRecord(raw) ? traceOf({ ...raw, id: "card", at: 0 }) : null;
  return { look: trace?.look ?? "", order: trace?.order ?? "", kind: trace?.kind ?? "" };
}

/**
 * Bind the Recognise buttons of a card this file posted.
 * @param {ChatMessage} message
 * @param {HTMLElement} html
 */
function onRender(message, html) {
  const flags = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (message.flags))[MODULE_ID];
  const rows = isRecord(flags) ? flags[SIGNATURE_CARD_FLAG] : null;
  if (!Array.isArray(rows)) return;
  /** @type {unknown[]} */
  const kept = rows;
  bindCardButtons(html, { [`[data-action='${RECOGNISE}']`]: (button, event) => pressRecognise({ signature: kept[Number(button.dataset["row"])] }, event) }, { board: true, failed: "a signature could not be recognised" });
}

let registered = false;

/**
 * Register the cards' render hook and the scene record's relay handler. Once, at `init`.
 * @param {typeof checks} partyChecks  the formation's resolver, handed in because its file imports this one's callers
 */
export function registerSignatures(partyChecks) {
  checks = partyChecks;
  if (registered) return;
  registered = true;
  Hooks.on("renderChatMessageHTML", onRender);
  void import("../lib/sockets.mjs").then(({ registerHandler }) => {
    registerHandler(TRACE_HANDLER, traceHandler);
  });
}
