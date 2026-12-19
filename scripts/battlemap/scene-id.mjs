// @ts-check
/**
 * The scene's id on its configuration window: what a clue, a scene link or a
 * macro names the scene by, read-only, with a button that copies it.
 */
import { makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX } from "./constants.mjs";

const ROW_PREFIX = `${LANG_PREFIX}.sceneConfig`;
const loc = makeLoc(ROW_PREFIX);

/**
 * The row to place beside the scene's name. Its input carries no `name`, so
 * core's Save never submits it.
 * @param {{id: string, uuid: string}} scene
 * @returns {HTMLElement}
 */
export function sceneIdRow({ id, uuid }) {
  const group = document.createElement("div");
  group.className = "form-group acks-extras-battlemap-row";
  const label = document.createElement("label");
  label.textContent = loc("id");
  const input = document.createElement("input");
  Object.assign(input, { type: "text", readOnly: true, value: id, ariaLabel: loc("id") });
  input.addEventListener("focus", () => {
    input.select();
  });
  const copy = document.createElement("button");
  Object.assign(copy, { type: "button", className: "icon fa-solid fa-copy", ariaLabel: loc("copyId") });
  copy.dataset["tooltip"] = "";
  copy.addEventListener("click", () => {
    void game.clipboard.copyPlainText(id);
    ui.notifications.info(loc("idCopied", { id }));
  });
  const fields = document.createElement("div");
  fields.className = "form-fields";
  fields.append(input, copy);
  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = loc("idHint", { uuid });
  group.append(label, fields, hint);
  return group;
}
