// @ts-check
/** The socket on an attitude's sheet for whom the attitude is about. */
import { actorSocket, makeActorLabel } from "../lib/actor-socket.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { makeLoc } from "../lib/util.mjs";

/** @typedef {{name: string, system: {targetUuid: string, targetName: string, targetImg: string}, update: (change: object) => Promise<unknown>}} Attitude */
/** @typedef {{item: Attitude, element: HTMLElement, isEditable: boolean}} Sheet */

const LANG_PREFIX = "ACKS-INFLUENCE.attitude";
const loc = makeLoc(LANG_PREFIX);

/** @param {Sheet} sheet */
export function targetSocket({ item: { system: { targetUuid, targetName, targetImg } }, isEditable }) {
  return socketView({
    key: "target", legend: loc("target"), uuid: targetUuid, word: targetName, img: targetUuid ? targetImg : "",
    hint: loc("targetDrop"), editable: isEditable, listed: true, makeLabel: makeActorLabel(loc("target")),
  });
}

/**
 * Wire the socket. The name the module gave the item follows whom it is about; a name a hand gave stays.
 * @param {Sheet} sheet
 */
export function bindTarget({ item, element, isEditable }) {
  const { targetUuid, targetName } = item.system;
  bindSockets(element, { target: actorSocket({
    name: targetUuid ? "" : targetName,
    write: (_uuid, doc) => {
      const { uuid = "", name = "", img = "" } = doc ?? {};
      const follows = name !== "" && item.name === loc("itemName", { name: targetName });
      return item.update({ "system.targetUuid": uuid, "system.targetName": name, "system.targetImg": img ?? "", ...(follows ? { name: loc("itemName", { name }) } : {}) });
    },
  }) }, { editable: isEditable });
}
