// @ts-check
/* global game, fromUuid */
/**
 * A vassal's loyalty as the lord's Vassals page and the favor card show it (RR
 * 347): where it starts, why, and the secret roll. A click rolls; a right click
 * opens the distance, the range and the loyalty first.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { isDomain, liegeOf, rulerNameOf } from "../domains.mjs";
import { fealtySet, loyalty, servesLord, standingOf } from "../fealty.mjs";
import { registerCardAction } from "../../henchmen/chat/cards.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { optTable } from "../../lib/tables.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { docOf, escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../fealty.mjs").Standing} Standing */
/** @typedef {import("../fealty-logic.mjs").Typed} Typed */

const FEALTY_PREFIX = `${LANG_PREFIX}.fealty`;
const loc = makeLoc(FEALTY_PREFIX);
const CARD_ACTION = "rollVassalLoyalty";

/** @type {(n: number) => string} a modifier as it is printed */
export const signed = (n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

/** @type {(domain: DomainActor) => DomainActor | null} */
const lordOf = (domain) => /** @type {DomainActor | null} */ (/** @type {unknown} */ (liegeOf(domain)));

/**
 * How far off a vassal lies, in words; "" where nothing says.
 * @param {Standing} standing
 */
const farText = ({ way }) => (way ? loc(`by.${way.source === "hand" ? "hand" : way.source}${way.water ? "Water" : ""}`, { miles: String(way.miles) }) : "");

/**
 * Where a vassal who is no henchman starts from, for the card: the one figure that holds, or the page's two where the distance is not known.
 * @param {DomainActor} domain
 * @param {DomainActor | null} lord
 * @returns {string[]} none where no figure is imported or typed
 */
export function strangerLines(domain, lord) {
  const standing = standingOf(domain, lord);
  const { near, far } = /** @type {{near?: number, far?: number}} */ (optTable("domain", "strangerVassal") ?? {});
  if (!standing || standing.loyalty === null) return near === undefined || far === undefined ? [] : [loc("either", { near: signed(near), far: signed(far) })];
  return [startsAt(standing), ...(standing.lordMods === 0 || standing.score === null ? [] : [loc("withLord", { lord: signed(standing.lordMods), n: signed(standing.score) })])];
}

/**
 * The line that says where a stranger's loyalty starts and why.
 * @param {Standing} standing
 */
function startsAt(standing) {
  const n = signed(standing.loyalty ?? 0);
  if (standing.byHand.loyalty) return loc("startsByHand", { n });
  if (standing.senate) return loc("startsSenate", { n });
  return loc(standing.range === "far" ? "startsFar" : "startsNear", { n, how: farText(standing) || loc("rangeByHand") });
}

/**
 * The button that throws a vassal's loyalty, none where there is no score to throw at.
 * @param {DomainActor} domain
 * @param {DomainActor | null} lord
 * @param {string} reason
 */
export function loyaltyButtons(domain, lord, reason) {
  const face = { label: game.i18n.localize("ACKS-HENCHMEN.card.rollLoyalty"), icon: "fas fa-eye-slash acks-extras-gi--hooded-figure" };
  const button = (/** @type {string} */ action, /** @type {object} */ payload) => [{ ...face, action, data: { acksExtrasAction: action, payload: JSON.stringify({ ...payload, reason }) } }];
  if (servesLord(domain, lord)) return button("rollLoyaltySecret", { actorUuid: domain.system.rulerUuid });
  return (standingOf(domain, lord)?.score ?? null) === null ? [] : button(CARD_ACTION, { domainUuid: domain.uuid });
}

/** @type {(o: {word: string, byHand: boolean}) => string} the chip's colour: gold for a hand's, a warning out of range */
function rangeTone({ word, byHand }) {
  if (byHand) return "gold";
  return word === "far" ? "warn" : "";
}

/**
 * What the lord's Vassals page draws of one vassal's standing.
 * @param {DomainActor} domain
 * @param {DomainActor} lord
 */
export function fealtyView(domain, lord) {
  const standing = /** @type {Standing} */ (standingOf(domain, lord));
  const { henchman, range, reach, seat, score, way, byHand, loyalty: base, lordMods } = standing;
  const word = henchman ? "henchman" : range || "unknown";
  const far = farText(standing);
  const why = [far, reach === null ? "" : loc("reach", { miles: String(reach) }), seat ? loc("from", { seat: seat.name }) : loc("noSeat")];
  const parts = base === null ? loc("noFigure") : loc("parts", { base: signed(base), lord: signed(lordMods) });
  return {
    range: loc(`range.${word}`), rangeTone: rangeTone({ word, byHand: !henchman && byHand.range }), miles: !henchman && way ? loc(way.source === "map" ? "milesAbout" : "miles", { n: String(way.miles) }) : "", unknown: word === "unknown",
    rangeTip: henchman ? loc("tip.henchman") : loc("tip.range", { why: why.filter(Boolean).join(", ") }),
    score: score === null ? "—" : signed(score), scoreGold: !henchman && byHand.loyalty,
    scoreTip: henchman ? loc("tip.henchmanScore") : loc(standing.senate && !byHand.loyalty ? "tip.scoreSenate" : "tip.score", { parts }),
  };
}

/**
 * The board: the distance, the range and the loyalty, each standing in for the worked figure.
 * @param {DomainActor} domain
 * @param {DomainActor} lord
 * @returns {Promise<Typed | null>} null when nothing is to be rolled
 */
function askFealty(domain, lord) {
  const typed = domain.system.fealty;
  const worked = standingOf(domain, lord, { miles: null, water: false, range: "", loyalty: null });
  const number = (/** @type {string} */ name, /** @type {number | null} */ value, /** @type {number | null | undefined} */ shown, /** @type {string} */ attributes) => `<div class="form-group"><label for="fealty-${name}">${esc(loc(`board.${name}`))}</label>
    <input type="number" id="fealty-${name}" name="${name}" value="${value ?? ""}" placeholder="${shown ?? ""}" ${attributes}><p class="hint">${esc(loc(`board.${name}Hint`))}</p></div>`;
  const ranges = ["", "near", "far"].map((key) => `<option value="${key}"${typed.range === key ? " selected" : ""}>${esc(loc(key ? `range.${key}` : "board.byMiles"))}</option>`).join("");
  return askBoard({
    title: loc("board.title", { name: domain.name }),
    content: `<p class="hint">${esc(loc("board.hint"))}</p>${number("miles", typed.miles, worked?.way?.miles, 'min="0" step="any"')}
      <div class="form-group"><label for="fealty-water">${esc(loc("board.water"))}</label><input type="checkbox" id="fealty-water" name="water" value="1"${typed.water ? " checked" : ""}></div>
      <div class="form-group"><label for="fealty-range">${esc(loc("board.range"))}</label><select id="fealty-range" name="range">${ranges}</select></div>
      ${number("loyalty", typed.loyalty, worked?.loyalty, 'step="1"')}`,
    read: (valueOf) => ({ miles: numOrNull(valueOf("miles")), water: Boolean(valueOf("water")), range: valueOf("range") ?? "", loyalty: numOrNull(valueOf("loyalty")) }),
    save: async (said) => {
      await domain.update(/** @type {never} */ ({ "system.fealty": said }));
    },
  });
}

/**
 * Throw a vassal's loyalty in secret: a henchman's own score on the henchmen's page, anyone else's from their standing.
 * @param {DomainActor} domain
 * @param {{event?: Event | null, reason?: string}} [press]
 */
export const throwVassalLoyalty = fealtySet.command(async (/** @type {DomainActor} */ domain, /** @type {{event?: Event | null, reason?: string}} */ { event = null, reason = "" } = {}) => {
  const lord = lordOf(domain);
  if (!game.user.isGM || !lord) return;
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));
  if (servesLord(domain, lord)) {
    loyalty()?.press(ruler, { reason });
    return;
  }
  const typed = event && asksBoard(event) ? await askFealty(domain, lord) : domain.system.fealty;
  if (typed === null) return;
  const { score = null } = standingOf(domain, lord, typed) ?? {};
  if (score === null) notifyGuidance("warn", loc("noScore", { name: domain.name }));
  else loyalty()?.stranger(docOf(lord.system.rulerUuid), { actor: ruler, name: rulerNameOf(domain) === "" ? domain.name : String(rulerNameOf(domain)), img: domain.img ?? "" }, { loyalty: score, reason });
});

/** The favor card's button, heard on the Judge's seat. */
export function installVassalLoyalty() {
  registerCardAction(CARD_ACTION, async (/** @type {{domainUuid: string, reason: string}} */ { domainUuid, reason }) => {
    const domain = /** @type {DomainActor | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (domainUuid))));
    if (isDomain(domain)) await throwVassalLoyalty(domain, { reason });
  });
}

/** The press on the Vassals page. */
export const FEALTY_ACTIONS = {
  vassalLoyalty: rollAction(/** @type {(event: Event, target: HTMLElement) => Promise<void>} */ (async (event, target) => {
    const uuid = /** @type {HTMLElement | null} */ (target.closest("[data-uuid]"))?.dataset["uuid"];
    const domain = /** @type {DomainActor | null} */ (/** @type {unknown} */ (wholeDoc(uuid)));
    if (isDomain(domain)) await throwVassalLoyalty(domain, { event });
  })),
};
