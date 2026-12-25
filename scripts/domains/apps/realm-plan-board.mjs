// @ts-check
/* global game */
/**
 * The realm's plan on the Realm tab, which only the Judge is shown: its fields,
 * and the press that lays the realm out. A click plans from the tab's fields; a
 * right click opens them first. The fields are the sheet's own form.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { REALM_KINDS } from "../realm-plan-logic.mjs";
import { densitiesNow, planOf, planRealm, planShown, realmSet } from "../realm-plan.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../realm-plan.mjs").RealmSaid} RealmSaid */

const PLAN_PREFIX = `${LANG_PREFIX}.realmPlan`;
const loc = makeLoc(PLAN_PREFIX);

/** The plan's number fields, in the order they are read. */
const NUMBERS = Object.freeze(/** @type {const} */ (["families", "hexes", "vassals", "density", "ownDensity", "miles"]));

/**
 * What each field shows: its value, and what a blank comes to.
 * @param {DomainActor} domain
 */
function fieldsOf(domain) {
  const plan = planOf(domain);
  const shown = planShown(domain);
  /** @type {Partial<Record<typeof NUMBERS[number], number | null>>} */
  const blanks = { families: shown.families, vassals: shown.vassals, density: shown.density, ownDensity: shown.ownDensity };
  return {
    kinds: [{ value: "", label: shown.kind && !plan.kind ? loc("workedAs", { kind: loc(`kind.${shown.kind}`) }) : loc("worked"), selected: !plan.kind }, ...REALM_KINDS.map((value) => ({ value, label: loc(`kind.${value}`), selected: value === plan.kind }))],
    numbers: NUMBERS.map((key) => ({ key, value: plan[key] ?? "", placeholder: blanks[key] ?? "", label: loc(`field.${key}`), tip: loc(`tip.${key}`), listed: key === "density" || key === "ownDensity" })),
    densities: densitiesNow(),
    blank: shown.blank,
  };
}

/**
 * What the Realm tab draws of the plan.
 * @param {DomainActor} domain
 */
export async function realmPlanView(domain) {
  await realmSet.load();
  return fieldsOf(domain);
}

/**
 * The board: every figure of the plan, and how far down it goes.
 * @param {DomainActor} domain
 * @returns {Promise<RealmSaid | null>} null when nothing is to be planned
 */
async function askPlan(domain) {
  const { kinds, numbers, densities } = fieldsOf(domain);
  const box = numbers.map(({ key, value, placeholder, label, tip, listed }) => `<div class="form-group"><label for="realm-plan-${key}">${esc(label)}</label>
    <input type="number" id="realm-plan-${key}" name="${key}" min="0" step="1" value="${value}" placeholder="${esc(String(placeholder || loc(key === "vassals" ? "rolled" : "worked")))}"${listed ? ' list="realm-plan-densities"' : ""}>
    <p class="hint">${esc(tip)}</p></div>`).join("");
  const options = kinds.map(({ value, label, selected }) => `<option value="${value}"${selected ? " selected" : ""}>${esc(label)}</option>`).join("");
  return askBoard({
    title: loc("boardTitle", { name: domain.name }),
    content: `<p class="hint">${esc(loc("boardHint"))}</p>
      <div class="form-group"><label for="realm-plan-kind">${esc(loc("field.kind"))}</label><select id="realm-plan-kind" name="kind">${options}</select></div>
      ${box}<datalist id="realm-plan-densities">${densities.map(({ hex, name }) => `<option value="${hex}">${esc(name)}</option>`).join("")}</datalist>
      <div class="form-group"><label for="realm-plan-deeper">${esc(loc("field.deeper"))}</label><input type="checkbox" id="realm-plan-deeper" name="deeper"></div>`,
    read: (valueOf) => {
      const kind = valueOf("kind");
      const [families, hexes, vassals, density, ownDensity, miles] = NUMBERS.map((key) => numOrNull(valueOf(key)));
      return { kind: typeof kind === "string" ? kind : "", families: families ?? null, hexes: hexes ?? null, vassals: vassals ?? null, density: density ?? null, ownDensity: ownDensity ?? null, miles: miles ?? null, deeper: valueOf("deeper") === "1" };
    },
    save: async ({ deeper: _once, ...plan }) => {
      await domain.update(/** @type {never} */ ({ "system.realm": plan }));
    },
  });
}

/** Plan the realm on a click; on a right click ask the board first. */
const pressPlan = realmSet.command(
  /**
   * @param {DomainActor} domain
   * @param {Event} event
   */
  async (domain, event) => {
    const said = asksBoard(event) ? await askPlan(domain) : planOf(domain);
    if (said && !(await planRealm(domain, said))) notifyGuidance("warn", loc("noKind"));
  },
);

/** The plan's press, by its `data-action`; AppV2 calls it with the sheet as `this`. */
export const PLAN_ACTIONS = {
  planRealm: rollAction(/** @type {(this: {actor: DomainActor, isEditable: boolean, submit: () => Promise<unknown>}, event: Event) => Promise<void>} */ (async function planRealmPress(event) {
    if (!game.user.isGM || !this.isEditable) return;
    await this.submit();
    await pressPlan(this.actor, event);
  })),
};
