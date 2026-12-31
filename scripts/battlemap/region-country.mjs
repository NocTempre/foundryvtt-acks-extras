// @ts-check
/* global document, foundry, fromUuidSync, game, Hooks */
/**
 * What country a Region is, said in core's own Region window: a field for each
 * registered layer (terrain, territory, a domain) on the Appearance tab of a
 * Region on a hex map. The fields are core's form's own, saved with it.
 */
import { associateLabels } from "../lib/a11y.mjs";
import { drawSocket, socketView } from "../lib/document-socket.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { battlemapSets } from "./rules.mjs";
import { isHexScene, layerColorFor, layerFields, layerLabelFor, layerVisibility, paintableValues } from "./terrain-paint.mjs";

/** @typedef {import("./terrain-paint.mjs").LayerField} Layer */
/** @typedef {{parent: object | null, getFlag: (scope: string, key: string) => unknown}} Region */
/** @typedef {{document: Region, isEditable: boolean, element: HTMLElement}} RegionWindow */

const loc = makeLoc(LANG_PREFIX);
const GROUP = "acks-extras-region-country";
/** The class of the Place row, which the location feature draws under the Name field. */
const PLACE_ROW = "acks-extras-region-place";

/** @type {(root: HTMLElement, name: string) => HTMLInputElement | null} */
const fieldOf = (root, name) => root.querySelector(`[name="${name}"]`);

/** Whether a name is still the one core gives a Region it has just drawn. */
const isCoreName = (/** @type {string} */ name) => {
  const word = game.i18n.localize("DOCUMENT.Region");
  return !name || name === word || (name.startsWith(`${word} (`) && name.endsWith(")"));
};

/**
 * Fill in the name, the colour and who sees it as the value is known by, while
 * they are still core's or the last value's: a name typed by hand keeps all three.
 * @param {HTMLElement} root
 * @param {Layer} layer
 * @param {string} value
 * @param {string} was
 */
function prefill(root, { key }, value, was) {
  const name = fieldOf(root, "name");
  if (!name || !value || !(isCoreName(name.value.trim()) || (was && name.value === layerLabelFor(was, key)))) return;
  name.value = layerLabelFor(value, key);
  const [color, visibility] = [fieldOf(root, "color"), fieldOf(root, "visibility")];
  const shade = layerColorFor(value, key);
  if (color && shade.startsWith("#")) color.value = shade;
  if (visibility) visibility.value = String(layerVisibility(key));
}

/** @type {(label: string, input: HTMLElement) => HTMLElement} */
const groupOf = (label, input) => /** @type {HTMLElement} */ (foundry.applications.fields.createFormGroup({ label, input }));

/**
 * A layer's drop-down; a value the world no longer offers stays in it, so a save of another field keeps it.
 * @param {HTMLElement} root
 * @param {Layer} layer
 * @param {string} held
 * @param {boolean} editable
 */
function selectOf(root, layer, held, editable) {
  const values = [...new Set([...paintableValues(layer.key), held])].filter(Boolean);
  const input = foundry.applications.fields.createSelectInput({
    name: `flags.${MODULE_ID}.${layer.flag}`, value: held, blank: loc("terrain.none"),
    options: values.map((value) => ({ value, label: layerLabelFor(value, layer.key) })),
  });
  input.disabled = !editable;
  let was = held;
  // Heard before the form's own listener, so core's preview already has the name and the colour.
  input.addEventListener("change", () => {
    prefill(root, layer, input.value, was);
    was = input.value;
  });
  return groupOf(game.i18n.localize(layer.title), input);
}

/**
 * A layer whose values are documents: a socket over a hidden field of the form.
 * @param {HTMLElement} root
 * @param {Layer} layer
 * @param {string} held
 * @param {boolean} editable
 */
async function socketOf(root, layer, held, editable) {
  const input = document.createElement("input");
  Object.assign(input, { type: "hidden", name: `flags.${MODULE_ID}.${layer.flag}`, value: held, disabled: !editable });
  const [box, place] = [groupOf(game.i18n.localize(layer.title), document.createElement("div")), document.createElement("div")];
  box.querySelector(".form-fields")?.replaceChildren(input, place);
  const draw = () => {
    const uuid = input.value;
    const view = socketView({
      key: `country-${layer.key}`, legend: game.i18n.localize(layer.title), hint: loc("terrain.dropDomain"), editable, listed: true, uuid,
      ...(uuid ? { name: layerLabelFor(uuid, layer.key) } : {}),
    });
    return drawSocket(place, view, socket, { editable });
  };
  const socket = /** @type {NonNullable<Layer["socket"]>} */ (layer.socket)(async (/** @type {string} */ uuid) => {
    prefill(root, layer, uuid, input.value);
    input.value = uuid;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await draw();
  });
  await draw();
  return box;
}

/** Whether this seat may read what a document's uuid names; a value no document answers to hides nothing. */
const mayRead = (/** @type {string} */ uuid) => {
  const doc = /** @type {{testUserPermission?: (user: unknown, level: string) => boolean} | null} */ (/** @type {unknown} */ (uuid ? fromUuidSync(uuid) : null));
  return doc?.testUserPermission?.(game.user, "LIMITED") ?? true;
};

/**
 * Draw the fields into a Region's window, once for each time core draws its
 * Appearance tab: a redraw of another tab keeps what is picked and not saved.
 * @param {RegionWindow} app
 */
async function drawOn({ document: region, isEditable, element }) {
  if (!isHexScene(region.parent)) return;
  await battlemapSets["travel"]?.load();
  const root = /** @type {HTMLElement | null} */ (elementOf(element));
  const tab = root?.querySelector('section[data-tab="appearance"]');
  if (!root || !tab || tab.querySelector(`.${GROUP}`)) return;
  const group = document.createElement("div");
  group.className = GROUP;
  const above = tab.querySelector(`.${PLACE_ROW}`) ?? fieldOf(root, "name")?.closest(".form-group");
  if (above) above.after(group);
  else tab.prepend(group);
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = loc("terrain.regionHint");
  group.append(hint);
  for (const layer of layerFields()) {
    const said = region.getFlag(MODULE_ID, layer.flag);
    const held = typeof said === "string" ? said : "";
    if (layer.socket && !mayRead(held)) continue;
    group.append(layer.socket ? await socketOf(root, layer, held, isEditable) : selectOf(root, layer, held, isEditable));
  }
  associateLabels(group);
}

/** Draw them whenever a Region's window is drawn. Call once, at init. */
export const installRegionCountry = () => Hooks.on("renderRegionConfig", (/** @type {unknown} */ app) => {
  drawOn(/** @type {RegionWindow} */ (app)).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | a Region's country was not drawn`, error);
  });
});
