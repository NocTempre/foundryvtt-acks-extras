// @ts-check
/* global Hooks, game, Roll */
/**
 * The land's own presses: the families who come with a ruler's followers
 * (RR 339), a click to roll them and a right click to set the figures first,
 * and the press on a card that raises a domain's classification (RR 340).
 */
import { ARRIVALS, CLASSIFICATIONS, DOMAIN_KINDS, LANG_PREFIX } from "../constants.mjs";
import { LAND_WAYS } from "../land-logic.mjs";
import { sharedOut } from "../month-logic.mjs";
import { allDomains } from "../domains.mjs";
import { askMuster } from "./levy-board.mjs";
import { MUSTER, RAISE, daysToAdminister, familyRoom, followersOf, hexLimitOf, monthSet, shiftOf } from "../month.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { MODULE_ID } from "../../lib/constants.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { PEOPLES, peopleOfLand } from "../../lib/peoples.mjs";
import { peopleName } from "../../henchmen/spec-label.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { elementOf, escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";
import { dateLabel } from "../../lib/world-time.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {{hexes: number, families: number | null}} Asked `families` is a hand's, blank to roll */

const LAND_PREFIX = `${LANG_PREFIX}.land`;
const loc = makeLoc(LAND_PREFIX);

/**
 * The options of a choice whose blank has a name of its own.
 * @param {readonly string[]} values
 * @param {string} chosen
 * @param {string} group
 */
const choices = (values, chosen, group) => ["", ...values].map((value) => ({ value, label: loc(`${group}.${value || "none"}`), selected: value === chosen }));

/**
 * What the sheet draws of the land and of what is on its way to the domain.
 * @param {DomainActor} domain
 */
export function landView(domain) {
  const { land, arrivals } = domain.system;
  const days = daysToAdminister(domain);
  return {
    howOptions: choices(LAND_WAYS, land.how, "how"),
    kindOptions: choices(DOMAIN_KINDS, land.kind, "kind"),
    peopleOptions: [{ value: "", label: peopleName(peopleOfLand({ kind: land.kind })), selected: land.people === "" }, ...PEOPLES.filter((people) => people === land.people || people !== peopleOfLand({ kind: land.kind })).map((value) => ({ value, label: peopleName(value), selected: value === land.people }))],
    shift: String(shiftOf(domain)),
    perHex: String(hexLimitOf(domain) ?? ""),
    days: days === null ? "" : loc("days", { n: gpText(Math.ceil(days * 10) / 10) }),
    arrivals: arrivals.map((row, index) => ({
      ...row,
      index,
      when: row.dueAt === null ? loc("arrival.next") : dateLabel(row.dueAt),
      kindOptions: ARRIVALS.map((value) => ({ value, label: loc(`arrival.kind.${value}`), selected: value === row.kind })),
    })),
  };
}

/**
 * The board: the hexes counted and the families, blank to roll them.
 * @param {Asked} opened
 * @returns {Promise<Asked | null>}
 */
function askFollowers({ hexes }) {
  const field = (/** @type {string} */ name, /** @type {number | ""} */ value) =>
    `<div class="form-group"><label for="land-${name}">${esc(loc(`board.${name}`))}</label><input type="number" id="land-${name}" name="${name}" min="0" step="1" value="${value}"></div>`;
  return askBoard({
    title: loc("followers"),
    content: `<p class="hint">${esc(loc("board.hint"))}</p>${field("hexes", hexes)}${field("families", "")}`,
    read: (valueOf) => ({ hexes: Math.max(0, numOrNull(valueOf("hexes")) ?? 0), families: numOrNull(valueOf("families")) }),
    once: { label: loc("board.once"), icon: "fa-solid fa-dice" },
  });
}

/**
 * Settle the families who came with the followers over the domain's tracts, held to what its hexes may hold.
 * @param {DomainActor} domain
 * @param {Event} event
 */
async function settleFollowers(domain, event) {
  if (domain.system.territory.length === 0) {
    notifyGuidance("warn", loc("noTract"));
    return;
  }
  const { hexes: counted, limit, living } = familyRoom(domain);
  const asked = asksBoard(event) ? await askFollowers({ hexes: counted, families: null }) : { hexes: counted, families: null };
  if (!asked) return;
  const formula = followersOf(domain, asked.hexes);
  if (asked.families === null && !formula) {
    notifyGuidance("warn", loc("blank"));
    return;
  }
  const roll = asked.families === null ? await new Roll(formula).evaluate() : null;
  const came = roll ? roll.total : Math.max(0, asked.families ?? 0);
  const stay = limit === null ? came : Math.min(came, Math.max(0, limit - living));
  const { territory } = /** @type {import("../month.mjs").DomainSystem} */ (/** @type {unknown} */ (domain.system.toObject()));
  const shares = sharedOut(stay, territory.map((row) => row.families));
  await domain.update(/** @type {never} */ ({ "system.territory": territory.map((row, i) => ({ ...row, families: shares[i] ?? row.families })) }));
  await postToJudges({
    ...(roll ? { rolls: [roll] } : {}),
    content: renderRollCard({
      title: loc("followers"),
      subtitle: domain.name,
      sections: [{ rows: [{ name: loc("card.came"), detail: roll ? formula : loc("card.typed"), total: gpText(came), outcome: loc("card.now", { n: gpText(living + stay) }) }] }],
      lines: [stay < came ? loc("card.held", { limit: gpText(limit) }) : "", "RR 339"].filter(Boolean),
    }),
  });
}

/** Roll the families who come with the followers; the tables load first. */
const pressFollowers = monthSet.command(settleFollowers);

/** The land's press, by its `data-action`; AppV2 calls it with the sheet as `this`. */
export const LAND_ACTIONS = {
  landFollowers: rollAction(/** @type {(this: {actor: DomainActor, submit: () => Promise<unknown>}, event: Event) => Promise<void>} */ (async function landFollowers(event) {
    if (!game.user.isGM) return;
    await this.submit();
    await pressFollowers(this.actor, event);
  })),
};

/** Bind the press that raises a classification, on the Judge's own cards. Called once. */
export function installLand() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    bindCardButtons(root, {
      [`[data-action="${MUSTER}"]`]: async (button) => {
        const { domain: uuid = "", from = "", gp = "" } = button.dataset;
        const domain = /** @type {DomainActor | null} */ (wholeDoc(uuid));
        const sender = /** @type {DomainActor[]} */ (/** @type {unknown} */ (allDomains())).find(({ name, system }) => name === from && system.parentUuid === uuid);
        if (domain) await askMuster(domain, { gp: numOrNull(gp), from, ...(sender ? { people: peopleOfLand(sender.system.land) } : {}) });
      },
      [`[data-action="${RAISE}"]`]: async (button) => {
        const domain = /** @type {DomainActor | null} */ (wholeDoc(button.dataset["domain"] ?? ""));
        const { to = "" } = button.dataset;
        if (!domain || !CLASSIFICATIONS.includes(to)) return false;
        await domain.update(/** @type {never} */ ({ "system.classification": to }));
        return true;
      },
    }, { failed: `${MODULE_ID}: the classification could not be changed`, busy: true, spent: Boolean });
  });
}
