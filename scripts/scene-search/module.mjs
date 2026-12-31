/* global Hooks */
/**
 * Scene search: wires the feature. Its activities register at init on every
 * client (a player's own refusal reads them), the party-check seams are handed
 * to the resolution, and `acksExtras.sceneSearch` is the api a screen calls. The
 * Round press is `acksExtras.sceneSearch.resolveRound(formation)`; the screen the
 * session is read and assigned on is `acksExtras.sceneSearch.openScreen(partyId)`.
 * The two ways in, the fight-over card's Search the scene and the Dungeon tab's
 * Search here, are `acksExtras.sceneSearch.searchHere`.
 */
import { acksExtras } from "../namespace.mjs";
import { requestPartyAction } from "../formation/player-requests.mjs";
import { PARTY_CHECKS, checkThrowRow, resolveCheck, rollCheckFor } from "../formation/party-rolls.mjs";
import { citeOf } from "../abilities/ability-rolls.mjs";
import { turnPlan } from "./published.mjs";
import { revealSecretDoor } from "../formation/doors.mjs";
import { drawFallenTable, markCardOpened, recordOfMessage, takeOffBodies } from "../treasure/search.mjs";
import { registerHarvestActivity } from "./harvest.mjs";
import { addLockHolder } from "../formation/door-reach.mjs";
import { chestsNear, registerUseActivity } from "./handling.mjs";
import { configureSceneChecks, registerSceneActivities } from "./activities.mjs";
import {
  askScenePress,
  assignSceneCheck,
  configureSceneSearchApi,
  endSceneSearch,
  joinSceneSearch,
  openSceneSearch,
  readSceneSearch,
  sceneAssignments,
  sceneOptions,
  showSceneSearch,
  unassignSceneCheck,
} from "./api.mjs";
import { resolveSceneRound } from "./round.mjs";
import { announceSceneShown, openSceneScreen, registerSceneScreen } from "./screen.mjs";
import { configureWaysIn, foughtAt, searchForParty, searchSceneHere, seatOwnsCardParty } from "./ways-in-live.mjs";
import { postRollCard, sceneReasonText } from "./words.mjs";

Hooks.once("init", () => {
  configureSceneChecks({
    checks: { PARTY_CHECKS, resolveCheck, rollCheckFor, throwRow: checkThrowRow, citeOf },
    postRoll: postRollCard,
    planBy: (formation, actorId) => turnPlan.readPlan(formation)?.[actorId]?.by ?? null,
    takeOff: takeOffBodies,
    reveal: revealSecretDoor,
  });
  registerSceneActivities();
  addLockHolder(chestsNear);
  registerUseActivity();
  registerHarvestActivity({ takeOff: takeOffBodies });
  registerSceneScreen();
  configureSceneSearchApi({ plan: turnPlan, request: requestPartyAction, announce: announceSceneShown, drawTable: drawFallenTable });
  configureWaysIn({ open: openSceneSearch, join: joinSceneSearch, openScreen: openSceneScreen, stamp: markCardOpened, record: recordOfMessage });
  acksExtras.sceneSearch = {
    open: openSceneSearch,
    searchHere: searchSceneHere,
    /** The same search with no party named: the selected one, the one on this scene, or the one picked. */
    searchForParty,
    seatOwnsCardParty,
    foughtAt,
    end: endSceneSearch,
    show: showSceneSearch,
    openScreen: openSceneScreen,
    assign: assignSceneCheck,
    unassign: unassignSceneCheck,
    ask: askScenePress,
    read: readSceneSearch,
    assignments: sceneAssignments,
    options: sceneOptions,
    resolveRound: resolveSceneRound,
    reasonText: sceneReasonText,
  };
});
