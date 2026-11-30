/* global game, foundry, ui */
/**
 * "Hire as Group" — assemble a unit from the location's available market and
 * hire it as ONE lib group: pick troop rows (with quantities) and an
 * optional officer, and the engine turns troops into counted merc stacks and
 * links the officer as commander (see engine/hire-group.mjs). Troops = the
 * mercenary rows; officers = the mercOfficer/marshal leader specialists.
 */
import { hireAsGroup } from "../engine/hire-group.mjs";
import { troopCapability } from "../engine/troop-capability.mjs";
import { pickEmployer } from "./recruit-dialog.mjs";
import { elementOf, escape as esc, locOr } from "../../lib/util.mjs";

/** A market row the Officer select offers: one `troopCapability` says can lead a unit, whether or not its figures are imported. */
const isOfficer = (c) => troopCapability(c).command !== null;
const isTroop = (c) => c.kind === "mercenary" || !!c.troopType;

/** Localised troop-type name, falling back to the raw key. */
function troopLabel(c) {
  return locOr(`ACKS-HENCHMEN.troop.${c.troopType}`, c.troopType || c.name || "Trooper");
}

/** Localised officer label, disambiguated by the officer's own name (several
 *  of a type can be on the market — a bare type label repeats in a dropdown). */
function officerLabel(c) {
  const base = locOr(`ACKS-HENCHMEN.specialist.${c.specialistType}`, c.specialistType || "Officer");
  return c.name && c.name !== c.specialistType ? `${base} — ${c.name}` : base;
}

/**
 * Wire the +/− steppers and the "take all" affordance on the group dialog,
 * and keep every count within [0, cap]. Event-delegated off the dialog root
 * so it survives DialogV2's DOM; a missing root leaves the number inputs
 * (which already carry min/max) as the fallback.
 */
function wireSteppers(element) {
  const root = elementOf(element);
  if (!root) return;
  // Set as a property, not an `inputmode` attribute — DialogV2's cleanHTML
  // strips it. See docs/henchmen/DECISIONS.md, "Attributes outside Foundry's
  // allowlist are set from the render callback".
  for (const input of root.querySelectorAll('input[type="number"][data-cap]')) input.inputMode = "numeric";
  const clamp = (input) => {
    const cap = Number(input.dataset.cap) || 0;
    const v = Math.floor(Number(input.value) || 0);
    input.value = String(Math.max(0, Math.min(cap, v)));
  };
  const inputFor = (target) => (target ? root.querySelector(`[name="${target}"]`) : null);
  root.addEventListener("click", (event) => {
    const step = event.target.closest(".hg-step");
    if (step) {
      const input = inputFor(step.dataset.target);
      if (input) {
        input.value = String((Number(input.value) || 0) + Number(step.dataset.delta));
        clamp(input);
      }
      return;
    }
    const max = event.target.closest(".hg-max");
    if (max) {
      const input = inputFor(max.dataset.target);
      if (input) input.value = input.dataset.cap ?? input.value;
    }
  });
  root.addEventListener("input", (event) => {
    if (event.target.matches?.('input[type="number"][data-cap]')) clamp(event.target);
  });
}

/** Opens the "Hire as Group" dialog over the troops and officers available at `location`, for an employer the user picks. */
export async function openHireGroupDialog(location) {
  const employer = await pickEmployer(game.user.character);
  if (!employer) return ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.group.noEmployer"));

  // another employer's network finds are not in this employer's market
  const available = (location.system.candidates ?? [])
    .map((c) => c.toObject?.() ?? c)
    .filter((c) => c.status === "available" && (!c.networkFor || c.networkFor === employer.uuid));
  const troops = available.filter(isTroop);
  const officers = available.filter(isOfficer);
  if (!troops.length && !officers.length) return ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.group.noneAvailable"));

  // Each troop type is a stepper capped at what the market has (0 = not taken).
  const cap = (c) => Math.max(0, Number(c.quantity ?? 1));
  const troopCells = troops
    .map(
      (c) => `<div class="hg-cell">
        <span class="hg-name" title="${esc(troopLabel(c))}">${esc(troopLabel(c))}</span>
        <div class="hg-stepper">
          <button type="button" class="hg-step" data-target="q_${c.id}" data-delta="-1" aria-label="−">&minus;</button>
          <input type="number" name="q_${c.id}" value="0" min="0" max="${cap(c)}" data-cap="${cap(c)}" />
          <button type="button" class="hg-step" data-target="q_${c.id}" data-delta="1" aria-label="+">+</button>
        </div>
        <button type="button" class="hg-max" data-target="q_${c.id}" title="${game.i18n.localize("ACKS-HENCHMEN.group.takeAll")}">${game.i18n.format("ACKS-HENCHMEN.group.ofAvailable", { n: cap(c) })}</button>
      </div>`
    )
    .join("");
  const officerBlock = officers.length
    ? `<div class="hg-officer">
        <label for="hg-officer-select">${game.i18n.localize("ACKS-HENCHMEN.group.officer")}</label>
        <select id="hg-officer-select" name="officer">
          <option value="">${game.i18n.localize("ACKS-HENCHMEN.group.noOfficer")}</option>
          ${officers.map((c) => `<option value="${c.id}">${esc(officerLabel(c))}</option>`).join("")}
        </select>
      </div>`
    : "";

  const content = `<div class="acks-henchmen-hire-group">
      <p>${game.i18n.format("ACKS-HENCHMEN.group.forEmployer", { name: esc(employer.name) })}</p>
      ${troops.length ? `<fieldset><legend>${game.i18n.localize("ACKS-HENCHMEN.group.troops")}</legend><div class="hg-grid">${troopCells}</div></fieldset>` : ""}
      ${officerBlock}
    </div>`;

  const picks = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    // One cell per troop type on offer, so the grid is as tall as the market is
    // deep: the window has to be draggable and the content has to scroll.
    window: { title: game.i18n.localize("ACKS-HENCHMEN.group.hireTitle"), resizable: true },
    position: { width: 560 },
    content,
    render: (_event, dialog) => wireSteppers(dialog?.element),
    ok: {
      label: game.i18n.localize("ACKS-HENCHMEN.group.hireButton"),
      callback: (_event, button) => {
        const f = button.form.elements;
        const chosen = troops
          .map((c) => ({
            candidateId: c.id,
            // Clamp again here so the cap holds even if the UI wiring never ran.
            quantity: Math.max(0, Math.min(cap(c), Math.floor(Number(f[`q_${c.id}`]?.value) || 0))),
          }))
          .filter((x) => x.quantity > 0);
        return { troops: chosen, officerCandidateId: f.officer?.value || null };
      },
    },
  }).catch(() => null);
  if (!picks || (!picks.troops.length && !picks.officerCandidateId)) return;

  const result = await hireAsGroup(location, employer, picks);
  if (result.error === "no-writer") return ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.group.noWriter"));
  if (result.error) {
    return ui.notifications.warn(game.i18n.format("ACKS-HENCHMEN.group.hireFailed", { reason: result.error }));
  }
  ui.notifications.info(
    game.i18n.format("ACKS-HENCHMEN.group.hiredInfo", { group: result.group?.name ?? "", stacks: result.stacks.length })
  );
  result.group?.sheet?.render(true);
  location.sheet?.render(false);
}
