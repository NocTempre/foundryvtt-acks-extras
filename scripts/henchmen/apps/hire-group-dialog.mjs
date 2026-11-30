/* global game, foundry, ui, fromUuidSync */
/**
 * "Hire as Group" — assemble a unit from the location's available market and
 * hire it onto ONE lib group card: pick the card (a new company, an existing
 * company, or a platoon card inside one, listed as the faction Join dialog's
 * Under select lists a chart's rows), troop rows with quantities, and an
 * optional officer, and the engine turns troops into counted merc stacks and
 * makes the officer the card's commander (see engine/hire-group.mjs). Troops =
 * the mercenary rows; officers = what `troopCapability` says can lead, which
 * is the employer in person, the employer's hired characters and the market's
 * officers (a marshal commands no troops of his own and is not offered).
 */
import { companyRows, hireAsGroup, newCompanyName, officerChoices } from "../engine/hire-group.mjs";
import { pickEmployer } from "./recruit-dialog.mjs";
import { underOptions } from "../../lib/org-tree-logic.mjs";
import { elementOf, escape as esc, locOr } from "../../lib/util.mjs";

const loc = (key, data) => (data ? game.i18n.format(`ACKS-HENCHMEN.group.${key}`, data) : game.i18n.localize(`ACKS-HENCHMEN.group.${key}`));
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

/**
 * Wire the Company select to the Name field and to the "Replaces" line: the
 * name is asked only of a new company, and the line names the officer the
 * chosen card holds whenever an officer is chosen to take his place. Controls
 * are told by `name`, never by `instanceof`.
 * @param {Map<string, string>} officerNames each card's uuid to the name of the officer it holds
 */
function wireCompany(element, officerNames) {
  const root = elementOf(element);
  if (!root) return;
  const company = root.querySelector('select[name="company"]');
  const nameField = root.querySelector(".hg-company-name");
  const officer = root.querySelector('select[name="officer"]');
  const note = root.querySelector(".hg-note");
  const sync = () => {
    const key = company?.value ?? "";
    if (nameField) nameField.hidden = !!key;
    const replaced = key && officer?.value ? officerNames.get(key) : "";
    if (note) {
      note.hidden = !replaced;
      note.textContent = replaced ? loc("officerReplaces", { name: replaced }) : "";
    }
  };
  company?.addEventListener("change", sync);
  officer?.addEventListener("change", sync);
  sync();
}

/** The reason a refused hire is shown under, in the lang file's words where it has them. */
const reasonText = (code) => locOr(`ACKS-HENCHMEN.group.error.${code}`, code);

/** The officer a select value names, `actor:<uuid>` for a character already hired or `market:<id>` for a market row to hire, else null. */
function officerOf(value) {
  const at = String(value ?? "").indexOf(":");
  if (at < 0) return null;
  const rest = value.slice(at + 1);
  if (!rest) return null;
  return value.slice(0, at) === "actor" ? { actorUuid: rest } : value.slice(0, at) === "market" ? { candidateId: rest } : null;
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
  // Only what this seat can use: its own characters, and no one who already leads a card.
  const choices = officerChoices(employer, available);
  const hired = choices.hired.filter((a) => a.isOwner);
  const self = choices.self?.isOwner ? choices.self : null;
  const officers = choices.market;
  const rows = companyRows(employer).filter((r) => r.owned);
  if (!troops.length && !officers.length && !hired.length && !self) return ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.group.noneAvailable"));

  // The Company select: a new company first, then every card of the employer's companies as the Under select of a chart's Join dialog lists its rows, the first company chosen where there is one.
  const companyOptions = underOptions(rows, loc("newCompany"));
  const firstKey = rows[0]?.key ?? "";
  const officerNames = new Map(rows.map((r) => [r.key, (r.officerUuid && fromUuidSync(r.officerUuid)?.name) || ""]));
  const companyBlock = `<div class="hg-company">
      <div class="hg-company-row">
        <label for="hg-company-select">${loc("company")}</label>
        <select id="hg-company-select" name="company" data-tooltip-text="${esc(loc("companyTip"))}">
          ${companyOptions.map((o) => `<option value="${esc(o.key)}"${o.key === firstKey ? " selected" : ""}>${esc(o.text)}</option>`).join("")}
        </select>
      </div>
      <div class="hg-company-row hg-company-name">
        <label for="hg-company-name">${loc("companyNameLabel")}</label>
        <input type="text" id="hg-company-name" name="companyName" value="${esc(newCompanyName(employer))}" maxlength="80" />
      </div>
    </div>`;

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
  const optionOf = (value, text) => `<option value="${esc(value)}">${esc(text)}</option>`;
  const officerBlock = self || hired.length || officers.length
    ? `<div class="hg-officer">
        <label for="hg-officer-select">${loc("officer")}</label>
        <select id="hg-officer-select" name="officer" data-tooltip-text="${esc(loc("officerTip"))}">
          <option value="">${loc("noOfficer")}</option>
          ${self ? optionOf(`actor:${self.uuid}`, loc("officerInPerson", { name: self.name })) : ""}
          ${hired.length ? `<optgroup label="${esc(loc("officerHired", { name: employer.name }))}">${hired.map((a) => optionOf(`actor:${a.uuid}`, a.name)).join("")}</optgroup>` : ""}
          ${officers.length ? `<optgroup label="${esc(loc("officerMarket"))}">${officers.map((c) => optionOf(`market:${c.id}`, officerLabel(c))).join("")}</optgroup>` : ""}
        </select>
        <p class="hg-note" role="status" hidden></p>
      </div>`
    : "";

  const content = `<div class="acks-henchmen-hire-group">
      <p>${game.i18n.format("ACKS-HENCHMEN.group.forEmployer", { name: esc(employer.name) })}</p>
      ${companyBlock}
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
    render: (_event, dialog) => {
      wireSteppers(dialog?.element);
      wireCompany(dialog?.element, officerNames);
    },
    ok: {
      label: game.i18n.localize("ACKS-HENCHMEN.group.hireButton"),
      callback: (_event, button) => {
        const f = button.form.elements;
        // A company deleted while the window was open is refused here, before anything is written.
        const company = f.company?.value ?? "";
        if (company && !fromUuidSync(company)) {
          ui.notifications.warn(reasonText("no-target"));
          return false;
        }
        const chosen = troops
          .map((c) => ({
            candidateId: c.id,
            // Clamp again here so the cap holds even if the UI wiring never ran.
            quantity: Math.max(0, Math.min(cap(c), Math.floor(Number(f[`q_${c.id}`]?.value) || 0))),
          }))
          .filter((x) => x.quantity > 0);
        return {
          target: { groupUuid: company || null, name: f.companyName?.value ?? "" },
          troops: chosen,
          officer: officerOf(f.officer?.value),
        };
      },
    },
  }).catch(() => null);
  if (!picks || (!picks.troops.length && !picks.officer)) return;

  const result = await hireAsGroup(location, employer, picks);
  if (result.error === "no-writer") return ui.notifications.warn(game.i18n.localize("ACKS-HENCHMEN.group.noWriter"));
  if (result.error) {
    return ui.notifications.warn(game.i18n.format("ACKS-HENCHMEN.group.hireFailed", { reason: reasonText(result.error) }));
  }
  if (result.officerError) ui.notifications.warn(game.i18n.format("ACKS-HENCHMEN.group.officerFailed", { reason: reasonText(result.officerError) }));
  ui.notifications.info(
    game.i18n.format("ACKS-HENCHMEN.group.hiredInfo", { group: result.group?.name ?? "", stacks: result.stacks.length })
  );
  result.group?.sheet?.render(true);
  location.sheet?.render(false);
}
