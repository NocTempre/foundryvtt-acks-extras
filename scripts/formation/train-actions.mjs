/* global game, ui, fromUuidSync */
/**
 * The Train tab's handlers: dragging a card to a column or onto a vehicle, the
 * two selects that do the same from the keyboard, and the Earlier and Later
 * buttons that move a column. A card's place is a press on the party's groups
 * (`party-press.mjs`) through `requestPartyPress`, so it follows the ownership
 * of the actor it moves exactly as the strip's controls do; the roles a place
 * gives are written by that press, on the Judge's client, against the record as
 * it stands. A seat the press would refuse is told in words before it is sent.
 *
 * A vehicle drop is no press: it asks what the actor should be aboard
 * (`vehicles/drop-dialog.mjs`, the dialog the vehicle's own sheet uses) and
 * writes the attachment on the actor with `attach`, which Foundry lets only the
 * actor's owner do. A member who is riding is pinned to the vehicle (and one
 * taken off, to their own feet), because the party's arrangement would
 * otherwise seat them again at the next dawn (`conveyance.mjs`).
 */
import { makeLoc } from "../lib/util.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { spendPicks } from "../lib/picks.mjs";
import { attach, attachmentOf, detach } from "../lib/attachment.mjs";
import { dismount } from "../lib/mount.mjs";
import { routeActorDrop } from "../vehicles/drop-dialog.mjs";
import { CONVEYANCE_FLAG, ON_FOOT } from "./conveyance.mjs";
import { subgroupPlaceRefusal, subgroupRemoveRefusal } from "./membership.mjs";
import { requestPartyPress, sayPressAnswer } from "./player-requests.mjs";
import { subgroupOf, subgroupsOf } from "./subgroups.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The payload type a dragged card carries, so no other drop mistakes it for an actor. */
const DRAG_TYPE = "acksExtrasTrainCard";

/** The roles a vehicle gives a member that the party's arrangement may move again. */
const RIDING_ROLES = Object.freeze(["rider", "passenger"]);

/** The controls already carrying a listener, so a re-render that kept an element does not stack a second. */
const bound = new WeakSet();

/** The card being dragged, with the party whose sheet it left: `dragover` cannot read a payload, so the drag says which, and another party's sheet takes none of it. */
let carried = null;

/** Say a refusal as the press would, before anything is sent. */
const say = (refusal) => sayPressAnswer({ ok: false, refused: refusal.key });

/**
 * Put an actor in a column, or in no group for the loose column (`groupId`
 * empty). Into the first or last column the press also gives the role the place
 * carries; an actor already in the column stays where it is.
 */
async function placeCard(app, actorId, groupId) {
  const formation = app.formation;
  if (!formation || !actorId) return;
  const was = subgroupOf(formation, actorId);
  if (!groupId) {
    if (!was) return;
    const no = subgroupRemoveRefusal(formation, actorId, game.user);
    if (no) return say(no);
    await requestPartyPress(formation, "subgroupRemove", { actorId });
  } else {
    if (was?.id === groupId) return;
    const no = subgroupPlaceRefusal(formation, actorId, game.user);
    if (no) return say(no);
    await requestPartyPress(formation, was ? "subgroupMove" : "subgroupAdd", { groupId, actorId, roleByPlace: true });
  }
  app.render?.();
}

/**
 * Whether a fight leaves the party's carriers alone: it does not hold the Judge, who is warned and goes on, and it holds every other seat.
 * @returns {boolean} false where the press must stop, with the reason said
 */
function fightClear(formation) {
  if (!formation?.combat?.active) return true;
  ui.notifications.warn(loc(game.user.isGM ? "train.fightJudge" : "train.fightHolds"));
  return !!game.user.isGM;
}

/**
 * Put a member aboard a vehicle: the vehicle's drop dialog asks what they are
 * to it, then the attachment is written. A rider is pinned to the vehicle.
 */
async function board(app, actorId, vehicleUuid) {
  const formation = app.formation;
  const actor = game.actors.get(actorId);
  const vehicle = fromUuidSync(vehicleUuid);
  const member = formation?.members.find((m) => m?.actorId === actorId);
  if (!actor || !member || vehicle?.documentName !== "Actor" || vehicle.id === actor.id) return;
  if (!game.user.isGM && !actor.testUserPermission(game.user, "OWNER")) return say({ key: "notYours" });
  if (!fightClear(formation)) return;
  const pick = await routeActorDrop(vehicle, actor);
  if (!pick) return;
  if (attachmentOf(actor)?.role === "rider") await dismount(actor);
  const res = await attach(actor, vehicle, pick.role, { station: pick.station, kind: pick.kind });
  if (!res.ok) {
    ui.notifications.warn(game.i18n.format(`ACKS-VEHICLES.${res.reason === "circular" ? "team.circular" : "team.cantHitch"}`, { name: actor.name }));
    return;
  }
  if (RIDING_ROLES.includes(pick.role)) await actor.setFlag(MODULE_ID, CONVEYANCE_FLAG, { pinned: vehicle.uuid });
  app.render?.();
}

/** Take a member off whatever carries them, onto their own feet. */
async function alight(app, actorId) {
  const actor = game.actors.get(actorId);
  const at = attachmentOf(actor);
  if (!actor || !at) return;
  if (!game.user.isGM && !actor.testUserPermission(game.user, "OWNER")) return say({ key: "notYours" });
  if (!fightClear(app.formation)) return;
  if (!(at.role === "rider" ? await dismount(actor) : (await detach(actor)).ok)) return;
  if (RIDING_ROLES.includes(at.role)) await actor.setFlag(MODULE_ID, CONVEYANCE_FLAG, { pinned: ON_FOOT });
  app.render?.();
}

/** The Train's column actions, spread into `SHARED_ACTIONS`. Handlers run with `this` = the application. */
export const TRAIN_ACTIONS = {
  /** Move the column one place toward the front (`data-dir="earlier"`) or the rear. */
  async trainShift(_event, target) {
    const formation = this.formation;
    const groupId = target?.closest?.("[data-group-id]")?.dataset.groupId ?? "";
    if (!formation || !groupId) return;
    const order = subgroupsOf(formation).map((g) => g.id);
    const at = order.indexOf(groupId);
    const to = at + (target.dataset.dir === "earlier" ? -1 : 1);
    if (at < 0 || to < 0 || to >= order.length) return;
    [order[at], order[to]] = [order[to], order[at]];
    await requestPartyPress(formation, "subgroupReorder", { order });
    this.render();
  },
};

/**
 * Bind the Train's drag and its two selects. A card drags only where its seat
 * may place the actor (the template draws `draggable` there), a column takes
 * the drop, and a drop on a vehicle takes it first. A drop that is not a card
 * of this tab is left to the sheet's own (an actor from the sidebar joins the
 * party). Both selects are staging picks, so a change is no form submit, and a
 * pick is spent before the write so the redraw shows what was stored.
 */
export function bindTrain(app) {
  const root = app.element;
  for (const card of root?.querySelectorAll?.("[data-train-card][draggable]") ?? []) {
    if (bound.has(card)) continue;
    bound.add(card);
    card.addEventListener("dragstart", (event) => {
      carried = { actorId: card.dataset.actorId, formationId: app.formation?.id ?? null };
      event.dataTransfer?.setData("text/plain", JSON.stringify({ type: DRAG_TYPE, actorId: carried.actorId }));
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    });
    card.addEventListener("dragend", () => {
      carried = null;
      for (const zone of root.querySelectorAll("[data-train-drop].is-over")) zone.classList.remove("is-over");
    });
  }
  for (const zone of root?.querySelectorAll?.("[data-train-drop]") ?? []) {
    if (bound.has(zone)) continue;
    bound.add(zone);
    zone.addEventListener("dragover", (event) => {
      if (!carried || carried.formationId !== (app.formation?.id ?? null)) return;
      event.preventDefault();
      zone.classList.add("is-over");
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    });
    zone.addEventListener("dragleave", (event) => {
      if (!zone.contains(event.relatedTarget)) zone.classList.remove("is-over");
    });
    zone.addEventListener("drop", async (event) => {
      if (!carried || carried.formationId !== (app.formation?.id ?? null)) return;
      zone.classList.remove("is-over");
      event.preventDefault();
      event.stopPropagation();
      const { actorId } = carried;
      carried = null;
      const vehicleUuid = event.target?.closest?.("[data-vehicle-uuid]")?.dataset.vehicleUuid ?? "";
      if (vehicleUuid) await board(app, actorId, vehicleUuid);
      else await placeCard(app, actorId, zone.dataset.groupId ?? "");
    });
  }
  for (const select of root?.querySelectorAll?.("select[data-train-group]") ?? []) {
    if (bound.has(select)) continue;
    bound.add(select);
    select.addEventListener("change", async () => {
      spendPicks(root, [select.dataset.pick]);
      await placeCard(app, select.dataset.trainGroup, select.value);
      app.render?.();
    });
  }
  for (const select of root?.querySelectorAll?.("select[data-train-ride]") ?? []) {
    if (bound.has(select)) continue;
    bound.add(select);
    select.addEventListener("change", async () => {
      const actorId = select.dataset.trainRide;
      const value = select.value;
      spendPicks(root, [select.dataset.pick]);
      if (value === "off") await alight(app, actorId);
      else if (value) await board(app, actorId, value);
      app.render?.();
    });
  }
}
