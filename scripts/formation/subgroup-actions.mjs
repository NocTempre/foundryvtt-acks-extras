/* global foundry */
/**
 * The party sheet's group controls: the handlers behind the strip and the group
 * cell of a member row, each a press on the party's groups (`party-press.mjs`)
 * sent through `requestPartyPress`. A handler gates nothing on the seat owning a
 * member, because a seat that left out everything it owns must still bring it
 * back; the press tests the seat's ownership of each actor it writes, on the
 * Judge's client, and the view draws a control only where that would pass.
 */
import { makeLoc } from "../lib/util.mjs";
import { spendPicks } from "../lib/picks.mjs";
import { requestPartyPress } from "./player-requests.mjs";
import { SUBGROUP_NAME_MAX, subgroupOf, subgroupsOf } from "./subgroups.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The id of the group (or the actor) a control sits under. */
const groupIdOf = (target) => target?.closest?.("[data-group-id]")?.dataset.groupId ?? "";
const actorIdOf = (target) => target?.closest?.("[data-actor-id]")?.dataset.actorId ?? "";

/** The name fields already carrying a listener, so a re-render that kept an element does not stack a second. */
const bound = new WeakSet();

/**
 * Start a group from the strip's name field, then clear the field. An empty
 * name sends nothing.
 */
async function createFrom(app, input) {
  const formation = app.formation;
  const name = input?.value?.trim() ?? "";
  if (!formation || !name) return;
  spendPicks(app.element, [input.dataset.pick]);
  input.value = "";
  await requestPartyPress(formation, "subgroupCreate", { name });
  app.render?.();
}

/** What the More dialog answers: a new name, or the group's deletion. */
async function askMore(group) {
  const name = foundry.utils.escapeHTML(group.name);
  return foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("subgroup.moreTitle", { name: group.name }), icon: "fa-solid fa-people-group" },
    content: `<div class="form-group">
      <label>${loc("subgroup.renameLabel")}</label>
      <div class="form-fields"><input type="text" name="name" value="${name}" maxlength="${SUBGROUP_NAME_MAX}" autofocus /></div>
      <p class="hint">${loc("subgroup.deleteHint")}</p>
    </div>`,
    buttons: [
      { action: "rename", label: loc("subgroup.rename"), icon: "fa-solid fa-pen", default: true, callback: (_event, button) => ({ action: "rename", name: button.form.elements.name?.value ?? "" }) },
      { action: "delete", label: loc("subgroup.delete"), icon: "fa-solid fa-trash", callback: () => ({ action: "delete" }) },
    ],
    rejectClose: false,
  }).catch(() => null);
}

/** The party sheet's group actions, spread into `SHARED_ACTIONS`. Handlers run with `this` = the application. */
export const GROUP_ACTIONS = {
  /** Start a group named in the strip's field. */
  async groupCreate(_event, target) {
    await createFrom(this, target?.closest("[data-group-form]")?.querySelector("[data-group-new]"));
  },

  /** Rename or delete the group; the dialog names which. */
  async groupMore(_event, target) {
    const formation = this.formation;
    const group = formation ? subgroupsOf(formation).find((g) => g.id === groupIdOf(target)) : null;
    if (!group) return;
    const answer = await askMore(group);
    if (answer?.action === "rename" && answer.name.trim() && answer.name.trim() !== group.name) {
      await requestPartyPress(formation, "subgroupRename", { groupId: group.id, name: answer.name });
    } else if (answer?.action === "delete") {
      await requestPartyPress(formation, "subgroupDelete", { groupId: group.id });
    } else return;
    this.render();
  },

  /** Leave one grouped member out of the party; the group keeps their place and their roles. */
  async groupLeaveOut(_event, target) {
    const actorId = actorIdOf(target);
    if (this.formation && actorId) await requestPartyPress(this.formation, "subgroupLeaveOut", { actorId });
    this.render();
  },

  /** Bring one left-out actor back, with the roles the group kept for them. */
  async groupBringIn(_event, target) {
    const actorId = actorIdOf(target);
    if (this.formation && actorId) await requestPartyPress(this.formation, "subgroupBringIn", { actorId });
    this.render();
  },

  /** Take one actor out of its group; the party keeps them. */
  async groupRemove(_event, target) {
    const actorId = actorIdOf(target);
    if (this.formation && actorId) await requestPartyPress(this.formation, "subgroupRemove", { actorId });
    this.render();
  },

  /** Leave out every member of the group that this seat owns. */
  async groupLeaveAll(_event, target) {
    const groupId = groupIdOf(target);
    if (this.formation && groupId) await requestPartyPress(this.formation, "subgroupLeaveAll", { groupId });
    this.render();
  },

  /** Bring back every left-out actor of the group that this seat owns. */
  async groupBringAll(_event, target) {
    const groupId = groupIdOf(target);
    if (this.formation && groupId) await requestPartyPress(this.formation, "subgroupBringAll", { groupId });
    this.render();
  },
};

/**
 * A member row's group select, by the selector the party sheet's `_onChangeForm`
 * matches: a change puts the member in, moves or takes them out of a group, by
 * the select's value. It is a staging pick, so a change is no form submit, and
 * the pick is spent before the write so the redraw shows what was stored; a
 * refusal is said as a warning and the redraw puts the stored group back.
 */
export const GROUP_CHANGES = Object.freeze({
  "select[data-group-for]": async (app, select) => {
    const formation = app.formation;
    const actorId = select.dataset.groupFor;
    if (!formation || !actorId) return;
    spendPicks(app.element, [select.dataset.pick]);
    const was = subgroupOf(formation, actorId);
    const groupId = select.value;
    if (!groupId && was) await requestPartyPress(formation, "subgroupRemove", { actorId });
    else if (groupId && was && was.id !== groupId) await requestPartyPress(formation, "subgroupMove", { groupId, actorId });
    else if (groupId && !was) await requestPartyPress(formation, "subgroupAdd", { groupId, actorId });
    app.render?.();
  },
});

/**
 * Bind the strip's name field: Enter adds the group, where the form would
 * otherwise submit. The field is a staging pick, and a pick is spent before the
 * write so the redraw shows what was stored.
 */
export function bindGroups(app) {
  for (const input of app.element?.querySelectorAll?.("[data-group-new]") ?? []) {
    if (bound.has(input)) continue;
    bound.add(input);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      createFrom(app, input);
    });
  }
}
