// @ts-check
/* global Roll, game */
/**
 * The loyalty roll a hired company makes after a calamity (RR 429-430): a throw
 * for the whole unit, on the hirelings' own result bands, told to the Judges
 * alone. A click rolls it as worked out; a right click opens what is added.
 */
import { employerLoyaltyMods } from "./events.mjs";
import { changeUnitLoyalty } from "./unit-loyalty.mjs";
import { henchmenSets } from "../rules.mjs";
import { loyaltyChange } from "../rules/loyalty.mjs";
import { printedBands } from "../../influence/printed.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { docOf, escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";

/** @typedef {import("./army.mjs").Group} Group */

const LANG_PREFIX = "ACKS-HENCHMEN.unitLoyalty";
const loc = makeLoc(LANG_PREFIX);

/** @type {(key: string) => number | null} One imported loyalty change, or null where it was not read. */
const changeOf = loyaltyChange;

/** The least and the most two dice show. */
const LOWEST = 2;
const HIGHEST = 12;

/** What a unit hears of its own loyalty roll (RR 430), worst first. */
const RESULTS = ["hostility", "resignation", "grudging", "loyal", "fanatic"];

/** @typedef {{id: string, label: string, value: number}} LoyaltyPart */

/**
 * What a company's loyalty roll adds: its own loyalty, its leader's Charisma and powers, and each calamity past the first.
 * @param {Group} group
 * @param {number} more what the other calamities take off
 * @returns {LoyaltyPart[]}
 */
function unitLoyaltyParts(group, more) {
  const { employerUuid, loyalty } = group.system.unit;
  const mods = employerLoyaltyMods(/** @type {never} */ (docOf(employerUuid)));
  return [
    { id: "loyalty", label: loc("own"), value: loyalty ?? 0 },
    { id: "leader", label: loc("leader"), value: mods.chaLoyalty + mods.baseLoyaltyBonus },
    ...(more === 0 ? [] : [{ id: "more", label: loc("more"), value: more }]),
  ];
}

/**
 * Roll a company's loyalty and tell the Judges alone. A fanatic result adds its imported change; what the others mean is the Judge's to play.
 * @param {Group} group
 * @param {{modifier: number, parts: LoyaltyPart[]}} said `modifier` is all that is added, `parts` what it was worked out from
 */
async function rollUnitLoyalty(group, { modifier, parts }) {
  const roll = await new Roll(`2d6 + ${modifier}`).evaluate();
  const { total } = roll;
  const natural = total - modifier;
  const bands = /** @type {{min?: number, max?: number, key: string}[] | null} */ (printedBands("hirelingLoyalty", RESULTS, "influence"));
  const at = bands?.findIndex(({ min, max }) => (min === undefined || total >= min) && (max === undefined || total <= max)) ?? -1;
  let result = at === -1 ? "" : RESULTS[at] ?? "";
  // The dice themselves outrank every modifier at either end (RR 166).
  if (natural === LOWEST && at > 1) result = "resignation";
  if (natural === HIGHEST && at !== -1 && at < RESULTS.indexOf("loyal")) result = "loyal";
  if (result === "fanatic") await changeUnitLoyalty(group, changeOf("fanatic") ?? 0, { reason: "fanatic" });
  const worked = parts.reduce((sum, { value }) => sum + value, 0);
  const rows = [...parts, ...(worked === modifier ? [] : [{ id: "typed", label: loc("typed"), value: modifier - worked }])];
  await postToJudges({ rolls: /** @type {never} */ ([roll]), content: renderRollCard({
    title: loc("title"), subtitle: group.name, sections: [{ rows: [{ name: loc("dice"), total: String(natural) }, ...rows.map(({ label, value }) => ({ name: label, total: signed(value) })), { name: loc("total"), total: String(total), ...(result ? { outcome: game.i18n.localize(`ACKS-INFLUENCE.mode.loyalty.${result}`) } : {}) }] }],
    lines: ["RR 429-430"],
  }) });
}

/**
 * Roll a company's loyalty as a press asks: at once, or with what is added opened first.
 * @param {Group} group
 * @param {{more?: number, event?: Event | null}} [how] `more` is what the calamities past the first take off
 */
async function press(group, { more = 0, event = null } = {}) {
  const parts = unitLoyaltyParts(group, more);
  const modifier = parts.reduce((sum, { value }) => sum + value, 0);
  /** @type {unknown} */
  const said = event && asksBoard(event) ? await askBoard({
    title: loc("board", { name: group.name }),
    content: `<p class="hint">${esc(parts.map(({ label, value }) => `${label} ${signed(value)}`).join(", "))}</p><div class="form-group"><label for="unit-loyalty">${esc(loc("modifier"))}</label><input type="number" id="unit-loyalty" name="modifier" step="1" value="${modifier}"></div>`,
    read: (valueOf) => ({ modifier: numOrNull(valueOf("modifier")) ?? 0 }),
  }) : { modifier };
  const board = /** @type {{modifier: number} | null} */ (said);
  if (board) await rollUnitLoyalty(group, { ...board, parts });
}

/** `press`, once the loyalty tables are in hand. */
export const pressUnitLoyalty = /** @type {typeof press} */ (/** @type {unknown} */ (henchmenSets["loyalty"]?.command(press)));

/**
 * Count calamities against a company's loyalty (RR 166, 429); a change that was not read writes nothing.
 * @param {Group} group
 * @param {number} calamities
 * @param {string} note
 */
async function suffer(group, calamities, note) {
  const change = changeOf("calamity");
  if (change !== null && calamities > 0) await changeUnitLoyalty(group, change * calamities, { reason: "calamity", note });
}

/** `suffer`, once the loyalty tables are in hand. */
export const countCalamities = /** @type {typeof suffer} */ (/** @type {unknown} */ (henchmenSets["loyalty"]?.command(suffer)));
