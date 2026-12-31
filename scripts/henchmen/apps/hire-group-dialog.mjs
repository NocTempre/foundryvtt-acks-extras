/* global game, foundry, ui, fromUuidSync */
/**
 * "Hire as Group" — assemble a unit from the location's available market and
 * hire it onto ONE lib group card: pick the card (a new company, an existing
 * company, or a platoon card inside one, listed as the faction Join dialog's
 * Under select lists a chart's rows), troop lines (a market row with a Kind and a
 * count; a row may take several lines, which share its heads), and an
 * optional officer, and the engine turns troops into counted merc stacks and
 * makes the officer the card's commander (see engine/hire-group.mjs). Troops =
 * the mercenary rows; officers = what `troopCapability` says can lead, which
 * is the employer in person, the employer's hired characters and the market's
 * officers (a marshal commands no troops of his own and is not offered). Every
 * head the press reaches answers the Reaction to Hiring Offer before it is hired
 * (`rollGroupHire`); the Judge's seat alone may tick No roll to skip it.
 */
import { announceGroupHire, companyRows, hireAsGroup, hiredHumans, newCompanyName, officerChoices, reasonText } from "../engine/hire-group.mjs";
import { kindOptions, lineLimit, peopleOf, serviceFigures, serviceOfKind, veteranCeiling, TROOP_KINDS } from "../rules/troops.mjs";
import { wageTroopType } from "../rules/wages.mjs";
import { troopTitle } from "../spec-label.mjs";
import { HUMAN } from "../../lib/peoples.mjs";
import { marketView } from "../engine/recruitment.mjs";
import { pickEmployer, rollGroupHire } from "./recruit-dialog.mjs";
import { underOptions } from "../../lib/org-tree-logic.mjs";
import { elementOf, escape as esc, locOr, makeLoc } from "../../lib/util.mjs";
import { wordOf } from "../../lib/words.mjs";
import { henchmenSets } from "../rules.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { holdForm, reasonShown } from "../../lib/greyed.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.group";
const loc = makeLoc(LANG_PREFIX);
/** @typedef {{id: string, kind?: string, name?: string, masked?: boolean, troopType?: string, specialistType?: string, people?: string, quantity?: number}} Candidate */
/** @typedef {{type: string, people: string}} TroopOf */

const isTroop = (/** @type {Candidate} */ c) => c.kind === "mercenary" || Boolean(c.troopType);

/** Localised troop-type name, falling back to the raw key; a row the seat is shown masked reads as the sheet shows it. */
function troopLabel(/** @type {Candidate} */ c) {
  if (c.masked) return game.i18n.localize("ACKS-HENCHMEN.candidate.masked");
  return c.troopType ? troopTitle(c.troopType, peopleOf(c)) : c.name || wordOf("ACKS-HENCHMEN.group.trooper");
}

/**
 * Localised officer label, disambiguated by the officer's own name (several
 *  of a type can be on the market — a bare type label repeats in a dropdown);
 *  a row the seat is shown masked reads as the sheet shows it.
 */
function officerLabel(/** @type {Candidate} */ c) {
  if (c.masked) return game.i18n.localize("ACKS-HENCHMEN.candidate.masked");
  const base = locOr(`ACKS-HENCHMEN.specialist.${c.specialistType}`, c.specialistType || wordOf("ACKS-HENCHMEN.command.officer"));
  return c.name && c.name !== c.specialistType ? `${base} — ${c.name}` : base;
}

/**
 * Wire the troop lines: the +/− steppers, "take all", the Kind select, a line
 * added for the same market row and a line removed. Every count is held to what
 * its line may take (`lineLimit`): the row's heads shared by all of its lines
 * and, for a Player's veteran line, the veteran share; a note under the lines
 * says where a veteran count stands and which kind has no stored figure.
 * Event-delegated off the dialog root so it survives DialogV2's DOM; a missing
 * root leaves the number inputs (which carry min/max) as the fallback.
 * @param {object} ctx
 * @param {Map<string, number>} ctx.caps each market row's heads on offer
 * @param {Map<string, {type: string, people: string}>} ctx.types each market row's wage type and people
 * @param {boolean} ctx.judge whether this is the Judge's seat
 * @param {{humans: number, veterans: number}} ctx.hired the employer's hired human mercenaries
 * @returns {() => string} why the lines as they stand are refused, "" where nothing refuses them
 */
function wireLines(element, { caps, types, judge, hired }) {
  const root = elementOf(element);
  let over = "";
  if (!root) return () => over;
  // Set as a property, not an `inputmode` attribute — DialogV2's cleanHTML
  // strips it, and so it strips `disabled` on an option. See docs/henchmen/DECISIONS.md, "Attributes outside Foundry's
  // allowlist are set from the render callback".
  const prepare = (scope) => {
    for (const input of scope.querySelectorAll('input[type="number"][data-cap]')) input.inputMode = "numeric";
    for (const option of scope.querySelectorAll("option[data-held]")) option.disabled = true;
  };
  prepare(root);
  const lines = () => [...root.querySelectorAll(".hg-line")];
  const input = (line) => line.querySelector('input[type="number"]');
  const kind = (line) => line.querySelector("select")?.value || "regular";
  const heads = (line) => Math.max(0, Math.floor(Number(input(line)?.value) || 0));
  const human = (/** @type {HTMLElement} */ line) => /** @type {Map<string | undefined, TroopOf>} */ (types).get(line.dataset["row"])?.people === HUMAN;
  const sum = (list) => list.reduce((n, line) => n + heads(line), 0);
  const limit = (line) => {
    const others = lines().filter((l) => l !== line);
    return lineLimit({
      cap: caps.get(line.dataset.row) ?? 0,
      rowOthers: sum(others.filter((l) => l.dataset.row === line.dataset.row)),
      allOthers: sum(others.filter(human)),
      otherVeterans: sum(others.filter((l) => kind(l) === "veteran")),
      kind: kind(line),
      judge,
      humans: hired.humans,
      veterans: hired.veterans,
    });
  };
  const clamp = (line) => {
    const field = input(line);
    const max = limit(line);
    field.dataset.cap = String(max);
    field.max = String(max);
    field.value = String(Math.min(max, heads(line)));
  };
  const note = root.querySelector(".hg-lines-note");
  // The line just changed gives way first: it takes what the row has left and never another line's heads.
  const sync = (changed) => {
    if (changed) clamp(changed);
    lines().forEach(clamp);
    // A row holds one line of each kind at most, so its add control rests when every offered kind has one.
    for (const line of lines()) {
      const add = line.querySelector(".hg-add");
      if (add) add.disabled = lines().filter((l) => l.dataset.row === line.dataset.row).length >= line.querySelectorAll("option").length;
    }
    if (!note) return;
    const said = [];
    over = "";
    let warn = false;
    const taken = lines().filter((l) => heads(l) > 0);
    const vets = sum(taken.filter((l) => kind(l) === "veteran"));
    if (vets) {
      const ceiling = veteranCeiling(hired.humans + sum(taken.filter(human)));
      warn = ceiling === null || hired.veterans + vets > ceiling;
      if (ceiling === null) said.push(loc("veteranUnread"));
      else if (warn) over = reasonShown(loc("veteranOver", { n: hired.veterans + vets, max: ceiling }));
      else said.push(loc("veteranCount", { n: hired.veterans + vets, max: ceiling }));
    }
    for (const k of ["veteran", "elite", "eliteMarine"]) {
      const unread = taken.filter((l) => kind(l) === k && serviceFigures({ ...types.get(l.dataset.row), ...serviceOfKind(k) })?.each == null);
      if (unread.length) {
        said.push(loc(`kindUnread.${k}`));
        warn = true;
      }
    }
    note.textContent = said.join(" ");
    note.hidden = !said.length;
    note.classList.toggle("is-over", warn);
  };
  const inputFor = (target) => (target ? root.querySelector(`[name="${target}"]`) : null);
  const newLine = (source) => {
    const copy = source.cloneNode(true);
    const n = Math.max(...lines().filter((l) => l.dataset.row === source.dataset.row).map((l) => Number(l.dataset.line) || 0)) + 1;
    copy.dataset.line = String(n);
    const id = source.dataset.row;
    const field = input(copy);
    field.name = `q_${id}_${n}`;
    field.value = "0";
    const select = copy.querySelector("select");
    select.name = `k_${id}_${n}`;
    const used = new Set(lines().filter((l) => l.dataset.row === id).map(kind));
    const free = [...select.options].find((o) => !used.has(o.value) && !o.disabled);
    if (free) select.value = free.value;
    for (const step of copy.querySelectorAll(".hg-step")) step.dataset.target = field.name;
    const offer = copy.querySelector(".hg-offer");
    const del = source.ownerDocument.createElement("button");
    del.type = "button";
    del.className = "hg-del";
    del.textContent = "×";
    del.setAttribute("aria-label", loc("removeLine"));
    del.dataset.tooltipText = loc("removeLine");
    offer.replaceChildren(del);
    return copy;
  };
  root.addEventListener("click", (event) => {
    const step = event.target.closest(".hg-step");
    if (step) {
      const field = inputFor(step.dataset.target);
      if (field) field.value = String((Number(field.value) || 0) + Number(step.dataset.delta));
      return sync(step.closest(".hg-line"));
    }
    const max = event.target.closest(".hg-max");
    if (max) {
      const field = inputFor(max.dataset.target);
      if (field) field.value = String(limit(field.closest(".hg-line")));
      return sync();
    }
    const add = event.target.closest(".hg-add");
    if (add) {
      const line = add.closest(".hg-line");
      const same = lines().filter((l) => l.dataset.row === line.dataset.row);
      same.at(-1).after(newLine(line));
      prepare(root);
      return sync();
    }
    const del = event.target.closest(".hg-del");
    if (del) {
      del.closest(".hg-line")?.remove();
      sync();
    }
  });
  root.addEventListener("input", (event) => {
    if (event.target.matches?.('input[type="number"][data-cap]')) sync(event.target.closest(".hg-line"));
  });
  root.addEventListener("change", (event) => {
    if (event.target.matches?.("select.hg-kind")) sync(event.target.closest(".hg-line"));
  });
  sync();
  return () => over;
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
  const note = root.querySelector(".hg-officer .hg-note");
  const sync = () => {
    const key = company?.value ?? "";
    if (nameField) nameField.hidden = Boolean(key);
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

/** The officer a select value names, `actor:<uuid>` for a character already hired or `market:<id>` for a market row to hire, else null. */
function officerOf(value) {
  const at = String(value ?? "").indexOf(":");
  if (at === -1) return null;
  const rest = value.slice(at + 1);
  if (!rest) return null;
  return value.slice(0, at) === "actor" ? { actorUuid: rest } : value.slice(0, at) === "market" ? { candidateId: rest } : null;
}

/** Opens the "Hire as Group" dialog over the troops and officers available at `location`, for an employer the user picks. */
export async function openHireGroupDialog(location) {
  await henchmenSets.pay.load();
  const employer = await pickEmployer(game.user.character);
  if (!employer) return notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.group.noEmployer"));

  // The rows this seat's sheet shows on offer, and of those not another employer's network finds.
  const view = marketView((location.system.postings ?? []).map((p) => p.toObject?.() ?? p));
  const available = (location.system.candidates ?? [])
    .map((c) => c.toObject?.() ?? c)
    .filter((c) => c.status === "available" && view.shown(c) && (!c.networkFor || c.networkFor === employer.uuid))
    .map((c) => (view.masked(c) ? { ...c, masked: true } : c));
  const troops = available.filter(isTroop);
  // Only what this seat can use: its own characters, and no one who already leads a card.
  const choices = officerChoices(employer, available);
  const hired = choices.hired.filter((a) => a.isOwner);
  const self = choices.self?.isOwner ? choices.self : null;
  const officers = choices.market;
  const rows = companyRows(employer).filter((r) => r.owned);
  if (!troops.length && !officers.length && !hired.length && !self) return notifyGuidance("warn", game.i18n.localize("ACKS-HENCHMEN.group.noneAvailable"));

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

  // Each market row is a line with a Kind and a stepper capped at what the market has (0 = not taken);
  // [+] adds another line of the same row, which shares the row's heads.
  const judge = Boolean(game.user.isGM);
  const cap = (/** @type {Candidate} */ c) => Math.max(0, c.quantity ?? 1);
  const typeOf = (/** @type {Candidate} */ c) => /** @type {string} */ (c.troopType ? wageTroopType(c.troopType, location.system?.market?.compositeVariant, peopleOf(c)) : "");
  const kindText = (k) => loc(`kind.${k}`);
  // A kind whose figure is not stored says so in its own words, and a Player's is held off.
  const kindOption = (o) =>
    `<option value="${o.kind}"${o.disabled ? ' data-held="1"' : ""}>${esc(o.unread || o.disabled ? loc("kindNotImported", { kind: kindText(o.kind) }) : kindText(o.kind))}</option>`;
  const troopLine = (/** @type {Candidate} */ c) => {
    const name = esc(troopLabel(c));
    const options = kindOptions(typeOf(c), { judge, people: peopleOf(c) }).map(kindOption).join("");
    return `<div class="hg-line" data-row="${esc(c.id)}" data-line="0">
        <span class="hg-name" data-tooltip-text="${name}">${name}</span>
        <select class="hg-kind" name="k_${esc(c.id)}_0" aria-label="${esc(loc("colKind"))}: ${name}" data-tooltip-text="${esc(loc(judge ? "kindTipJudge" : "kindTip"))}">${options}</select>
        <div class="hg-stepper">
          <button type="button" class="hg-step" data-target="q_${esc(c.id)}_0" data-delta="-1" aria-label="−">&minus;</button>
          <input type="number" name="q_${esc(c.id)}_0" value="0" min="0" max="${cap(c)}" data-cap="${cap(c)}" aria-label="${esc(loc("colCount"))}: ${name}" />
          <button type="button" class="hg-step" data-target="q_${esc(c.id)}_0" data-delta="1" aria-label="+">+</button>
        </div>
        <span class="hg-offer">
          <button type="button" class="hg-max" data-target="q_${esc(c.id)}_0" data-tooltip-text="${esc(loc("takeAll"))}">${loc("ofAvailable", { n: cap(c) })}</button>
          <button type="button" class="hg-add" aria-label="${esc(loc("addLine"))}" data-tooltip-text="${esc(loc("addLine"))}">+</button>
        </span>
      </div>`;
  };
  const troopCells = `<div class="hg-head"><span>${loc("colType")}</span><span>${loc("colKind")}</span><span>${loc("colCount")}</span><span>${loc("colOffer")}</span></div>${troops.map(troopLine).join("")}<p class="hg-note hg-lines-note" role="status" hidden></p>`;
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
  // Only the Judge's seat may hire without the roll of every head's reaction.
  const rollBlock = judge
    ? `<div class="hg-roll"><label data-tooltip-text="${esc(loc("noRollTip"))}"><input type="checkbox" name="noRoll" /> ${loc("noRoll")}</label></div>`
    : "";

  const content = `<div class="acks-henchmen-hire-group">
      <p>${game.i18n.format("ACKS-HENCHMEN.group.forEmployer", { name: esc(employer.name) })}</p>
      ${companyBlock}
      ${troops.length ? `<fieldset><legend>${game.i18n.localize("ACKS-HENCHMEN.group.troops")}</legend><div class="hg-lines">${troopCells}</div></fieldset>` : ""}
      ${officerBlock}
      ${rollBlock}
    </div>`;

  let passed = () => false;
  const picks = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--form"],
    // One line per troop type on offer, so the list is as tall as the market is
    // deep: the window has to be draggable and the content has to scroll.
    window: { title: game.i18n.localize("ACKS-HENCHMEN.group.hireTitle"), resizable: true },
    content,
    render: (_event, /** @type {{element?: HTMLElement}} */ dialog) => {
      const root = elementOf(dialog.element);
      const why = wireLines(root, { caps: new Map(troops.map((c) => [c.id, cap(c)])), types: new Map(troops.map((c) => [c.id, { type: typeOf(c), people: peopleOf(c) }])), judge, hired: hiredHumans(employer) });
      wireCompany(root, officerNames);
      if (root) passed = holdForm(root, why);
    },
    ok: {
      label: game.i18n.localize("ACKS-HENCHMEN.group.hireButton"),
      callback: (_event, button) => {
        const f = button.form.elements;
        // A company deleted while the window was open is refused here, before anything is written.
        const company = f.company?.value ?? "";
        if (company && !fromUuidSync(company)) {
          notifyGuidance("warn", reasonText("no-target"));
          return false;
        }
        // One entry per line, the lines of a row taking its heads in turn: clamped again here so the
        // cap holds even if the UI wiring never ran. The engine refuses what this seat may not take.
        const left = new Map(troops.map((c) => [c.id, cap(c)]));
        const chosen = [...button.form.querySelectorAll(".hg-line")]
          .map((line) => {
            const row = line.dataset.row;
            const quantity = Math.max(0, Math.min(left.get(row) ?? 0, Math.floor(Number(line.querySelector('input[type="number"]')?.value) || 0)));
            left.set(row, (left.get(row) ?? 0) - quantity);
            const kind = line.querySelector("select")?.value;
            return { candidateId: row, quantity, kind: TROOP_KINDS.includes(kind) ? kind : "regular" };
          })
          .filter((x) => x.quantity > 0);
        return {
          target: { groupUuid: company || null, name: f.companyName?.value ?? "" },
          troops: chosen,
          officer: officerOf(f.officer?.value),
          noRoll: judge && Boolean(f.noRoll?.checked),
        };
      },
    },
  });
  if (!picks || (!picks.troops.length && !picks.officer)) return;
  if (passed()) picks.passes = true;

  // Every head answers the Reaction to Hiring Offer (RR 162) before it is hired, unless the Judge's seat asks for none; the
  // answer of a rolled press is shown where its roll resolves.
  const result = picks.noRoll ? await hireAsGroup(location, employer, picks) : await rollGroupHire(location, employer, picks);
  if (result.rolling) return;
  announceGroupHire(location, result);
}
