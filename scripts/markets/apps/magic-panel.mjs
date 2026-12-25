/* global foundry, game, ui, document */
/**
 * The magic-item panel the equipment item sheet mounts on its Construction
 * tab (the goods-schema precedent: equipment owns the sheet and one mount
 * line; markets owns this panel and the flag it edits).
 *
 * GM: declare the item magic and set its market identity — kind, rarity,
 * base cost, identification state.
 * Owners (a Judge included): the apparent value and whether the owner made
 * it, and attempts at identification through the JJ method ladder with any
 * qualified character or henchman.
 */
import { MODULE_ID, LANG, ITEM_FLAG } from "../constants.mjs";
import { RARITIES, MAGIC_KINDS, ID_STATES } from "../config.mjs";
import { bindCardButton } from "../../lib/card-buttons.mjs";
import { availableMethods, methodGaps, askIdentify, identifyAttempt, candidateIdentifiers } from "../engine/identify.mjs";
import { refusalText } from "../engine/refusal.mjs";
import { makeLoc, el } from "../../lib/util.mjs";
import { priceInputsOf, setListedPrice } from "../../equipment/properties.mjs";
import { isMagical, magicKindOf, magicKnowledge, markIdentified } from "../../lib/item-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const loc = makeLoc(LANG);

/** A labelled row around one input: core's own form group. */
function labeled(labelKey, input) {
  return foundry.applications.fields.createFormGroup({ label: loc(labelKey), input });
}

/** A select over `{ v, label }` options that reports its new value. */
function select(options, value, onChange) {
  const node = foundry.applications.fields.createSelectInput({
    options: options.map(({ v, label }) => ({ value: v, label })),
    value,
  });
  node.addEventListener("change", () => onChange(node.value));
  return node;
}

/** A whole-number input from zero up that reports its new value. */
function numberInput(value, onChange) {
  const node = foundry.applications.fields.createNumberInput({ value: value ?? 0, min: 0, step: 1 });
  node.addEventListener("change", () => onChange(Number(node.value) || 0));
  return node;
}

/**
 * Attempt identification: a click tries the picked method, a right click opens its throw's board first.
 * @param {unknown} item
 * @param {() => {identifier: unknown, method: string}} picked  who tries, and how, at the press
 * @returns {HTMLButtonElement}
 */
function attemptButton(item, picked) {
  const btn = /** @type {HTMLButtonElement} */ (el("button", "acks-location-btn", loc("identify.attempt")));
  btn.type = "button";
  btn.dataset.tooltip = game.i18n.localize("ACKS-LIB.throwDialog.boardTip");
  bindCardButton(btn, async (_button, event) => {
    const press = /** @type {{identifier: Actor, method: string}} */ (picked());
    const edit = press.method ? await askIdentify({ ...press, event }) : null;
    if (!edit) return;
    /** @type {{error?: string}|null} */
    const result = await identifyAttempt(item, { ...press, edit });
    const text = result?.error ? refusalText(result.error, result, "identify.error") : "";
    if (text) notifyGuidance("warn", text);
  }, { board: true, failed: "an identification attempt failed" });
  return btn;
}

/** @returns {HTMLElement} the panel root */
export function buildMagicPanel(item) {
  const root = el("section", "acks-extras-markets-magic");
  const flag = () => item.getFlag(MODULE_ID, ITEM_FLAG) ?? {};
  const setFlag = (patch) => item.setFlag(MODULE_ID, ITEM_FLAG, { ...flag(), ...patch });
  const f = flag();
  const magical = isMagical(item);

  // The panel names the item's magic and its identification state, so a player
  // is shown it only once the magic is known (`magicKnowledge`).
  if (magical && !game.user.isGM && !magicKnowledge(item).known) {
    root.remove();
    return root;
  }

  root.appendChild(el("h3", null, loc("magic.header")));

  if (game.user.isGM) {
    const magicToggle = document.createElement("input");
    magicToggle.type = "checkbox";
    magicToggle.checked = magical;
    magicToggle.addEventListener("change", () => setFlag({ magic: magicToggle.checked }));
    root.appendChild(labeled("magic.isMagic", magicToggle));
  }

  if (!magical) {
    if (!game.user.isGM) root.remove();
    return root;
  }

  // Kind, rarity, base cost and identification are the Judge's truth; Apparent
  // value (what a player is already shown) and Self-made (priced only once the
  // item is fully identified) are the item's owner's, who may update it.
  const owns = Boolean(item.isOwner);
  if (game.user.isGM) {
    root.appendChild(
      labeled("magic.kind", select(MAGIC_KINDS.map((v) => ({ v, label: loc(`magic.kinds.${v}`) })), magicKindOf(item), (v) => setFlag({ kind: v }))),
    );
    root.appendChild(
      labeled("magic.rarity", select(RARITIES.map((v) => ({ v, label: loc(`magic.rarities.${v}`) })), f.rarity ?? "common", (v) => setFlag({ rarity: v }))),
    );
  } else {
    const state = f.identified ?? "none";
    root.appendChild(el("p", "hint", game.i18n.format(`${LANG}.magic.stateLine`, { state: loc(`magic.states.${state}`) })));
  }
  if (owns) root.appendChild(labeled("magic.apparentValue", numberInput(f.apparentValueGp ?? 0, (v) => setFlag({ apparentValueGp: v }))));
  // Base cost is the item's listed price, the one store of its worth: the same
  // figure the Details tab's Listed price control edits.
  if (game.user.isGM) root.appendChild(labeled("magic.baseCost", numberInput(priceInputsOf(item).base, (v) => setListedPrice(item, v))));
  if (owns) {
    const selfMade = document.createElement("input");
    selfMade.type = "checkbox";
    selfMade.checked = Boolean(f.selfMade);
    selfMade.addEventListener("change", () => setFlag({ selfMade: selfMade.checked }));
    root.appendChild(labeled("magic.selfMade", selfMade));
  }
  if (game.user.isGM) {
    root.appendChild(
      labeled("magic.identified", select(ID_STATES.map((v) => ({ v, label: loc(`magic.states.${v}`) })), f.identified ?? "none", (v) => item.setFlag(MODULE_ID, ITEM_FLAG, markIdentified(flag(), v)))),
    );
  }

  // Identification attempts: any qualified character or henchman the user
  // may act through.
  if ((f.identified ?? "none") !== "full") {
    const identifiers = candidateIdentifiers();
    if (identifiers.length) {
      const box = el("div", "acks-extras-markets-identify");
      box.appendChild(el("h4", null, loc("identify.header")));
      let chosen = identifiers[0];
      const methodSelect = document.createElement("select");
      // Methods the identifier qualifies for but cannot be offered, each with its reason.
      const gapNote = el("div", "hint");
      const refreshMethods = () => {
        methodSelect.innerHTML = "";
        gapNote.replaceChildren(
          ...methodGaps(item, chosen).filter((g) => g.why !== "table").map((g) =>
            el("p", null, loc(`identify.gap.${g.why}`, { method: loc(`identify.method.${g.method}`), table: g.table ?? "", ability: g.ability ?? "" })),
          ),
        );
        for (const key of availableMethods(item, chosen)) {
          const opt = document.createElement("option");
          opt.value = key;
          opt.textContent = loc(`identify.method.${key}`);
          methodSelect.appendChild(opt);
        }
        if (!methodSelect.options.length) {
          const opt = document.createElement("option");
          opt.value = "";
          opt.textContent = loc("identify.noneAvailable");
          methodSelect.appendChild(opt);
        }
      };
      const who = select(identifiers.map((a) => ({ v: a.id, label: a.name })), chosen.id, (v) => {
        chosen = game.actors.get(v) ?? chosen;
        refreshMethods();
      });
      refreshMethods();
      box.appendChild(labeled("identify.who", who));
      box.appendChild(labeled("identify.methodLabel", methodSelect));
      box.appendChild(gapNote);
      const btn = attemptButton(item, () => ({ identifier: chosen, method: methodSelect.value }));
      box.appendChild(btn);
      root.appendChild(box);
    }
  }

  return root;
}
