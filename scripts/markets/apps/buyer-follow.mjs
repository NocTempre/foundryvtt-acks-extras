// @ts-check
/**
 * Keeps a drawn hire question on the one who pays: its fees, and the line that says their Bargaining is in them.
 */
import { actorOfUuid } from "../../lib/util.mjs";
import { serviceNote } from "../engine/bargain.mjs";

/**
 * @param {HTMLElement} root the form; `*Gp` names its fees, and the line goes once a hand has typed one
 * @param {(buyer: {uuid: string, name: string} | null) => void} show writes the buyer's fees
 */
export function followBuyer(root, show) {
  const picked = /** @type {HTMLSelectElement | null} */ (root.querySelector('[name="buyerUuid"]'));
  const line = root.querySelector("[data-trade-line]");
  let typed = false;
  const draw = () => {
    const buyer = /** @type {{uuid: string, name: string} | null} */ (actorOfUuid(picked?.value ?? ""));
    show(buyer);
    if (line) line.textContent = typed ? "" : serviceNote(buyer);
  };
  picked?.addEventListener("change", draw);
  root.addEventListener("input", ({ target }) => {
    const fee = /** @type {HTMLInputElement | null} */ (target);
    if (!fee?.matches('[name$="Gp"]')) return;
    typed = fee.value !== "";
    draw();
  });
  draw();
}
