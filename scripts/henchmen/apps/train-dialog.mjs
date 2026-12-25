/* global game, foundry, ui */
/**
 * "Train conscripts" and "Inspect": the two small windows of a hired unit's training (RR 114, 431).
 * One trainer select answers for everyone who can train, whether the employer holding the
 * proficiencies, a hired character who does or a hired marshal: the choices are
 * `trainersOf` over `troopCapability`, and the press writes through `beginTraining` and
 * `inspectUnit`, which never ask what kind of person the trainer is. The figures shown
 * are `trainingPlan`'s and are read again where the press is applied; a Player's seat is
 * held off by any problem with the batch, a Judge's is shown each one and may go on.
 */
import { billedRootOf } from "../engine/hire-group.mjs";
import { beginTraining, inspectUnit, inspectable, trainersOf, trainingPlan } from "../engine/training.mjs";
import { inspectionFigures } from "../rules/training.mjs";
import { troopCite } from "../rules/troops.mjs";
import { henchmenSets } from "../rules.mjs";
import { countKey, elementOf, docOf, escape as esc, locOr, makeLoc } from "../../lib/util.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.train";
const loc = makeLoc(LANG_PREFIX);
const typeText = (type) => locOr(`ACKS-HENCHMEN.troop.${type}`, type);
const option = (value, text, on, uuid = "") => `<option value="${esc(value)}"${uuid ? ` data-uuid="${esc(uuid)}"` : ""}${on ? " selected" : ""}>${esc(text)}</option>`;
const countText = (key, n) => loc(countKey(key, n), { n });
const timeText = (time) => (time ? `${time.value} ${locOr(countKey(`ACKS-HENCHMEN.train.unit.${time.unit}`, Number(time.value)), time.unit)}` : loc("blank"));
const goldText = (gp) => (gp === null || gp === undefined ? loc("blank") : `${gpText(gp)} ${loc("gp")}`);

/** The employer who pays for a group's training, or null where the group's unit has none. */
const employerOf = (group) => {
  const root = billedRootOf(group);
  return root ? docOf(root.system.unit.employerUuid) : null;
};

/**
 * Ask which trainer, which troop type and how many, then begin the training. The dialog offers
 * only the trainers this seat owns, and only where this seat owns the employer who pays; the
 * stack is read again where the press lands.
 * @param {Actor} group
 * @param {string} stackKey the conscript stack
 * @returns {Promise<boolean>} whether training began
 */
export async function openTrainDialog(group, stackKey) {
  await henchmenSets.wages.load();
  const stack = group.system.stackOf(stackKey);
  const employer = employerOf(group);
  if (!stack || !employer) return false;
  const judge = Boolean(game.user.isGM);
  if (!employer.isOwner) {
    notifyGuidance("warn", loc("refused.owner"));
    return false;
  }
  const trainers = trainersOf(employer, { judge }).filter((t) => t.actor.isOwner);
  if (!trainers.length) {
    notifyGuidance("warn", loc("noTrainer"));
    return false;
  }
  const first = trainers[0];
  const content = `<div class="acks-henchmen-train">
      <div class="form-group"><label for="tr-trainer">${esc(loc("trainer"))}</label>
        <select id="tr-trainer" name="trainer" data-tooltip-text="${esc(loc("trainerTip"))}">${trainers.map((t, i) => option(String(i), t.actor.name, i === 0, t.actor.uuid)).join("")}</select></div>
      <div class="form-group"><label for="tr-type">${esc(loc("into"))}</label>
        <select id="tr-type" name="type" data-tooltip-text="${esc(loc("intoTip"))}">${first.types.map((t, i) => option(t, typeText(t), i === 0)).join("")}</select></div>
      <div class="form-group"><label for="tr-count">${esc(loc("count"))}</label>
        <div class="tr-stepper">
          <button type="button" class="tr-step" data-delta="-1" aria-label="&minus;" data-tooltip-text="${esc(loc("fewer"))}">&minus;</button>
          <input type="number" id="tr-count" name="count" value="1" min="1" data-tooltip-text="${esc(loc("countTip"))}" />
          <button type="button" class="tr-step" data-delta="1" aria-label="+" data-tooltip-text="${esc(loc("more"))}">+</button>
          <span class="tr-of" data-tooltip-text="${esc(loc("ofTip"))}"></span>
        </div></div>
      <p class="tr-sum" role="status"></p>
      <p class="hint tr-note" role="status" hidden></p>
      <p class="hint">${esc(loc("cite", { pages: [troopCite("manualOfArms"), troopCite("troopTraining")].filter(Boolean).join(", ") || loc("citeBooks") }))}</p>
    </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--prompt"],
    window: { title: loc("title"), resizable: true },
    content,
    render: (_event, dialog) => wireTrain(dialog?.element, { group, stack, trainers, judge }),
    ok: {
      label: loc("begin"),
      callback: (_event, button) => {
        const f = button.form.elements;
        const trainer = trainers[Number(f.trainer?.value)];
        return trainer ? { trainerUuid: trainer.actor.uuid, type: f.type?.value ?? "", count: Math.floor(Number(f.count?.value) || 0) } : null;
      },
    },
  });
  if (!picked) return false;
  return (await beginTraining(group, stackKey, picked)).ok;
}

/** Keep the type list, the count's limits and the figures line in step with what is chosen. */
function wireTrain(element, { group, stack, trainers, judge }) {
  const root = elementOf(element);
  if (!root) return;
  const form = (name) => root.querySelector(`[name="${name}"]`);
  const trainerSelect = form("trainer");
  const typeSelect = form("type");
  const count = form("count");
  const sum = root.querySelector(".tr-sum");
  const note = root.querySelector(".tr-note");
  const of = root.querySelector(".tr-of");
  const ok = root.querySelector('[data-action="ok"]');
  if (ok) ok.dataset.tooltipText = loc("beginTip");
  const refresh = () => {
    const trainer = trainers[Number(trainerSelect.value)];
    const plan = trainingPlan(group, stack, { type: typeSelect.value, count: Math.floor(Number(count.value) || 0), trainer: trainer?.actor ?? null });
    // A Player's count is held to what shares, room and bodies allow; a Judge's to the bodies that can be sent.
    const ceiling = judge ? plan.movable : Math.min(plan.movable, plan.qualifying ?? 0, plan.room ?? 0);
    count.max = String(Math.max(1, ceiling));
    if (Number(count.value) > Number(count.max)) count.value = count.max;
    const shown = trainingPlan(group, stack, { type: typeSelect.value, count: Math.floor(Number(count.value) || 0), trainer: trainer?.actor ?? null });
    of.textContent = loc("ofQualifying", { n: shown.qualifying ?? loc("blank") });
    const f = shown.figures;
    sum.textContent = loc("figures", { time: timeText(f?.time ?? null), training: goldText(f?.training ?? null), equipment: goldText(f?.equipment ?? null), total: goldText(f?.total ?? null) });
    const lines = shown.problems.map((code) => loc(`problem.${code}`));
    note.hidden = !lines.length;
    note.textContent = lines.join(" ");
    if (ok) ok.disabled = !judge && shown.problems.length > 0;
  };
  const types = () => {
    const trainer = trainers[Number(trainerSelect.value)];
    const held = typeSelect.value;
    typeSelect.innerHTML = trainer.types.map((t) => option(t, typeText(t), t === held)).join("");
    refresh();
  };
  trainerSelect.addEventListener("change", types);
  typeSelect.addEventListener("change", refresh);
  count.addEventListener("input", refresh);
  for (const button of root.querySelectorAll(".tr-step")) {
    button.addEventListener("click", () => {
      count.value = String(Math.max(1, (Number(count.value) || 0) + Number(button.dataset.delta)));
      refresh();
    });
  }
  types();
}

/**
 * Ask which trainer inspects the unit, showing which stacks he can train, how many troops that is,
 * the turns it takes and what it gives, then write the inspection. Offers only the trainers this seat owns.
 * @param {Actor} group
 * @returns {Promise<boolean>} whether the unit was inspected
 */
export async function openInspectDialog(group) {
  await henchmenSets.wages.load();
  const employer = employerOf(group);
  if (!employer) return false;
  const inspectors = trainersOf(employer, { judge: false }).filter((t) => t.actor.isOwner);
  if (!inspectors.length) {
    notifyGuidance("warn", loc("noTrainer"));
    return false;
  }
  const content = `<div class="acks-henchmen-train">
      <div class="form-group"><label for="in-inspector">${esc(loc("inspector"))}</label>
        <select id="in-inspector" name="inspector" data-tooltip-text="${esc(loc("inspectorTip"))}">${inspectors.map((t, i) => option(String(i), t.actor.name, i === 0, t.actor.uuid)).join("")}</select></div>
      <p class="tr-sum" role="status"></p>
      <p class="hint">${esc(loc("cite", { pages: troopCite("manualOfArms") || loc("citeBooks") }))}</p>
    </div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--prompt"],
    window: { title: loc("inspectTitle"), resizable: true },
    content,
    render: (_event, dialog) => {
      const root = elementOf(dialog?.element);
      if (!root) return;
      const select = root.querySelector('[name="inspector"]');
      const sum = root.querySelector(".tr-sum");
      const ok = root.querySelector('[data-action="ok"]');
      if (ok) ok.dataset.tooltipText = loc("inspectGoTip");
      const refresh = () => {
        const who = inspectors[Number(select.value)].actor;
        const mine = inspectable(group, who).filter(({ card }) => card.isOwner);
        const bodies = mine.reduce((n, { stack }) => n + (stack.size?.current ?? 0), 0);
        const figures = mine.length ? inspectionFigures(bodies) : null;
        sum.textContent = !mine.length ? loc("refused.nothing", { name: who.name }) : !figures ? loc("refused.unread") : loc("inspectFigures", { stacks: countText("stacks", mine.length), bodies: countText("troops", bodies), turns: countText("turns", figures.turns), bonus: figures.bonus > 0 ? `+${figures.bonus}` : String(figures.bonus), lasts: timeText(figures.lasts) });
        if (ok) ok.disabled = !figures;
      };
      select.addEventListener("change", refresh);
      refresh();
    },
    ok: {
      label: loc("inspectGo"),
      callback: (_event, button) => inspectors[Number(button.form.elements.inspector?.value)]?.actor.uuid ?? false,
    },
  });
  if (!picked) return false;
  return (await inspectUnit(group, picked)).ok;
}
