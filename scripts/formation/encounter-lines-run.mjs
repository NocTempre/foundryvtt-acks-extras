// @ts-check
/* global game, Hooks */
/**
 * The two presses on a wandering encounter's lines (`encounter-lines.mjs`): keep them on
 * the roster of the place the party stood in, or put them on the map, hidden. A press on the
 * card or in Sightings settles both, and a settled encounter offers neither again.
 */
import { isHexScene } from "../battlemap/terrain-paint.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { makeEncounter } from "../lib/group-encounter.mjs";
import { addStack, deploy } from "../lib/group.mjs";
import { placeBodies } from "../lib/body-placement.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { countCard } from "../lib/occupant-count.mjs";
import { addOccupant } from "../lib/place.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { loadVariantCreatures, makeVariant } from "../lib/template-variants.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { importPerson } from "../lib/world-person.mjs";
import { ENCOUNTER_DRAWN, MODULE_ID } from "./constants.mjs";
import { MET_FLAG, MET_PREFIX, actorOf, creaturesDrawn, metButtons, metFlags, metIn, metOf, rollMet, standing } from "./encounter-lines.mjs";
import { getFormation } from "./formation-model.mjs";
import { addSighting, patchSighting, sightingsOf } from "./sighting-store.mjs";

/** @typedef {import("./encounter-lines.mjs").Formation} Formation */
/** @typedef {import("./encounter-lines.mjs").MetLine} MetLine */
/** @typedef {import("./encounter-lines.mjs").Met} Met */
/** @typedef {import("./encounter-lines.mjs").How} How */
/** @typedef {{id: string, messageId?: string | null, secret?: boolean, data?: {met?: Met}}} Entry */

const loc = makeLoc(MET_PREFIX);

/** What a card's button is found by, and what its press does. */
const PRESSES = Object.freeze({ "acks-extras-met-keep": "kept", "acks-extras-met-place": "placed" });

/**
 * The lines with the counts and lair marks the Judge leaves them at, asked on a right click; null for a closed board.
 * @param {How} how
 * @param {Met} met
 * @param {unknown} event
 * @returns {Promise<MetLine[] | null>}
 */
async function askCounts(how, met, event) {
  if (!asksBoard(event)) return met.lines;
  const [button] = metButtons(met).slice(how === "kept" ? 0 : 1);
  return askBoard({
    title: loc("title"),
    content: `<p class="hint">${loc("boardHint")}</p>${met.lines.map((l, i) => fieldHtml({ name: `count.${i}`, label: l.name, value: l.count }) + fieldHtml({ name: `lair.${i}`, label: loc("lairOf", { name: l.name }), kind: "checkbox", value: l.lair })).join("")}`,
    once: { icon: button?.icon ?? "", label: button?.label ?? "" },
    read: (valueOf) => met.lines.map((l, i) => ({ ...l, count: Math.max(0, Math.floor(Number(valueOf(`count.${i}`)) || 0)), lair: valueOf(`lair.${i}`) === "1" })),
  });
}

/**
 * The creatures of the lines that hold a body, each with its document; a template's variant is made here.
 * @param {MetLine[]} lines
 * @returns {Promise<{actor: Actor, line: MetLine}[]>}
 */
async function bodiesIn(lines) {
  const read = await Promise.all(lines.filter((l) => l.count > 0).map(async (line) => ({ line, actor: await (line.variant ? makeVariant(line) : actorOf(line.uuid)) })));
  return read.flatMap(({ line, actor }) => (actor ? [{ line, actor }] : []));
}

/**
 * Add the lines to the place's roster, hidden from players.
 * @param {Met} met
 * @param {MetLine[]} lines
 * @returns {Promise<string>} the place's name, "" where nothing was kept
 */
async function keepLines(met, lines) {
  const place = await actorOf(met.placeUuid);
  if (!place) return "";
  let kept = 0;
  for (const { actor, line } of await bodiesIn(lines)) {
    if (await addOccupant(place, actor, { quantity: line.count, formula: line.formula, hidden: true, again: true, lair: line.lair })) kept += 1;
  }
  return kept ? place.name : "";
}

/** The side a met character stands on, the creatures' own. A character's token is friendly, so the surprise roll, the experience and the search of the fallen would take one met on the way for the party's. */
const metSide = () => ({ disposition: CONST.TOKEN_DISPOSITIONS.HOSTILE });

/**
 * Put a person on the map beside where the encounter stands, as a token of their own sheet. One who stands there already is not put out twice.
 * @param {Actor} person
 * @param {import("./encounter-lines.mjs").PartyPoint} at
 * @param {{hidden: boolean, elevation: number, level?: string}} stand
 * @returns {Promise<number>} how many of them stand there now
 */
async function placePerson(person, { scene, point }, stand) {
  const actor = await importPerson(null, person);
  if (!actor) return 0;
  if (scene.tokens.some((token) => token.actorLink && token.actorId === actor.id)) return 1;
  const { width: w, height: h } = actor.prototypeToken;
  const [spot] = placeBodies(scene, { ...scene.grid.getTopLeftPoint(point), ...stand }, [{ w, h }]);
  const token = await actor.getTokenDocument({ ...stand, ...spot, ...metSide(), actorLink: true }, /** @type {never} */ ({ parent: scene }));
  return (await scene.createEmbeddedDocuments("Token", [token.toObject()])).length;
}

/**
 * Put the lines on the party's map, hidden: each person as their own token, and the creatures as one
 * encounter group, its bodies beside the party or its base, or on a hex map the group's one token.
 * @param {Formation} formation
 * @param {Met} met
 * @param {MetLine[]} lines
 * @returns {Promise<string>} the scene's name, "" where nothing was placed
 */
async function placeLines(formation, met, lines) {
  const at = standing(formation, met.base);
  if (!at) return "";
  const { scene, elevation } = at;
  const stand = { hidden: true, elevation, ...(at.level ? { level: at.level } : {}) };
  const bodies = await bodiesIn(lines);
  /** @type {(body: {actor: Actor, line: MetLine}) => boolean} A person met alone, and not one sheet that stands for several. */
  const alone = ({ actor, line }) => actor.type === "character" && line.count === 1;
  let placed = 0;
  for (const { actor } of bodies.filter(alone)) placed += await placePerson(actor, at, stand);
  const [first, ...rest] = bodies.filter((body) => !alone(body));
  if (!first) return placed ? scene.name : "";
  const group = await makeEncounter(first.actor, { count: first.line.count, lair: first.line.lair });
  if (!group) return "";
  for (const { actor, line } of rest) await addStack(group, /** @type {Actor.Stored} */ (actor), { count: line.count, lair: line.lair });
  const corner = scene.grid.getTopLeftPoint(at.point);
  if (isHexScene(scene)) {
    const token = await group.getTokenDocument({ ...corner, ...stand }, /** @type {never} */ ({ parent: scene }));
    return (await scene.createEmbeddedDocuments("Token", [token.toObject()])).length ? scene.name : "";
  }
  for (const { key, size, template } of group.system.stacks) {
    const side = /** @type {{type?: string} | undefined} */ (template?.snapshot)?.type === "character" ? metSide() : {};
    placed += (await deploy(/** @type {never} */ (group), scene, { stackKey: key, count: size.current, ...corner, stand: { ...stand, ...side } })).length;
  }
  return placed ? scene.name : "";
}

/** The encounters whose press is under way, by message or entry id, so a second press waits for none and does nothing. */
const busy = new Set();

/**
 * An encounter's card, its Judge-only entry and its lines, from whichever of the two was pressed; `key` names it.
 * @param {Formation} formation
 * @param {Entry | null} entry
 * @param {ChatMessage | null} message
 */
function sidesOf(formation, entry, message) {
  const card = message ?? /** @type {ChatMessage | null} */ (/** @type {unknown} */ (game.messages.get(entry?.messageId ?? "") ?? null));
  const row = entry ?? /** @type {Entry[]} */ (sightingsOf(formation)).find((e) => e.secret && card && e.messageId === card.id) ?? null;
  return { card, row, met: row?.data?.met ?? metFlag(card), key: card?.id ?? row?.id ?? "" };
}

/**
 * Mark a settled encounter's sighting and its card, with the lines as the Judge left them.
 * @param {Formation} formation
 * @param {{row: Entry | null, card: ChatMessage | null, settled: {how: How, where: string}, lines: MetLine[]}} done
 */
async function markSettled(formation, { row, card, settled, lines }) {
  if (row) await patchSighting(formation, row.id, { "data.met.settled": settled, "data.met.lines": lines });
  if (!card || !metFlag(card)) return;
  /** @type {Record<string, unknown>} */
  const changes = { [`flags.${MODULE_ID}.${MET_FLAG}.settled`]: settled, [`flags.${MODULE_ID}.${MET_FLAG}.lines`]: lines };
  await card.update(changes);
}

/**
 * Put an encounter's lines where the Judge says and mark its card and its sighting settled.
 * The press gives the card or the entry; the other is found by the message both name.
 * @param {How} how
 * @param {{formation: Formation, entry?: Entry | null, message?: ChatMessage | null, event?: unknown}} pressed
 * @returns {Promise<boolean>} whether anything was kept or placed
 */
export async function settleMet(how, { formation, entry = null, message = null, event = null }) {
  const { card, row, met, key } = sidesOf(formation, entry, message);
  if (!met || met.settled || busy.has(key)) return false;
  busy.add(key);
  try {
    const lines = await askCounts(how, met, event);
    if (!lines) return false;
    const where = how === "kept" ? await keepLines(met, lines) : await placeLines(formation, met, lines);
    if (where) await markSettled(formation, { row, card, settled: { how, where }, lines });
    else notifyGuidance("warn", loc(how === "kept" ? "notKept" : "notPlaced"));
    return Boolean(where);
  } finally {
    busy.delete(key);
  }
}

/**
 * The lines a message carries, or null.
 * @param {ChatMessage | null} message
 * @returns {(Met & {formationId: string}) | null}
 */
function metFlag(message) {
  const scope = /** @type {Record<string, unknown> | undefined} */ (/** @type {unknown} */ (message?.flags))?.[MODULE_ID];
  return /** @type {(Met & {formationId: string}) | null} */ (metIn(isRecord(scope) ? scope[MET_FLAG] : null));
}

/**
 * Post what a dungeon or city throw met, for the Judges alone, and file it in Sightings.
 * A throw that named no creature posts nothing.
 * @param {{formation: Formation, results: TableResult[] | undefined, distance: number | null, base: string}} drawn
 */
async function postMet({ formation, results, distance, base }) {
  // Most of a bestiary's families are one template each, and its members are read only once it is loaded.
  await loadVariantCreatures();
  const lines = await rollMet(await creaturesDrawn(results ?? []), "dungeon", standing(formation, base));
  if (!lines.length) return;
  const met = metOf(formation, lines, base);
  const message = await postToJudges({
    content: countCard({
      title: loc("title"),
      subtitle: loc("judgeOnly"),
      lines,
      footnote: met.placeName ? loc("stands", { place: met.placeName }) : "",
      buttons: metButtons(met),
    }),
    speaker: { alias: loc("title") },
    rolls: lines.flatMap(({ roll }) => (roll ? [roll.die] : [])),
    flags: { [MODULE_ID]: metFlags(formation, met) },
  });
  await addSighting(formation, { kind: "encounter", summary: "encounterJudge", secret: true, messageId: message?.id ?? null, data: { distance, met, resolved: null } });
}

/**
 * The expedition a card was posted for, or null once it is gone.
 * @param {string} id
 * @returns {Formation | null}
 */
function formationOf(id) {
  /** @type {unknown} */
  const held = getFormation(id);
  return /** @type {Formation | null} */ (held);
}

/**
 * Bind a card's two buttons on render: a settled card says where its creatures went in their
 * place, and a seat that is no Judge has none. A turn's drawn table is posted as lines here
 * too, heard as a hook because the sightings reach the turn engine. Called once.
 */
export function installMetActions() {
  /** @type {(hook: string, heard: typeof postMet) => unknown} */ (/** @type {unknown} */ (Hooks.on))(ENCOUNTER_DRAWN, postMet);
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const met = metFlag(message);
    const root = met ? elementOf(html) : null;
    if (!met || !root) return;
    for (const [action, how] of Object.entries(PRESSES)) {
      const button = /** @type {HTMLButtonElement | null} */ (root.querySelector(`[data-action="${action}"]`));
      if (!button) continue;
      const formation = formationOf(met.formationId);
      if (met.settled || !formation || !game.user.isGM) {
        const footer = button.parentElement;
        if (met.settled && footer) footer.textContent = game.i18n.format(`ACKS-FORMATION.sighting.line.met_${met.settled.how}`, { where: met.settled.where });
        else button.remove();
        continue;
      }
      if (!button.disabled) bindCardButton(button, (_button, event) => settleMet(/** @type {How} */ (how), { formation, message: /** @type {ChatMessage} */ (message), event }), { board: true, spent: Boolean });
    }
  });
}
