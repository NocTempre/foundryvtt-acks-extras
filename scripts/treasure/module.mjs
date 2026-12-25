/* global Hooks, foundry, game, ui */
/**
 * Treasure: a window a table turns treasure over in, built on one core `pile`
 * Cards document per pot. This file wires the feature: the pot's sheet (chosen
 * per pot, never the default for a pile), the one relay handler, a card dragged
 * onto an actor's sheet, the doorway card, the scene control that starts a pot for a seat that may create Cards,
 * `acksExtras.treasure`, and the `treasure-finds` contract the rewards window
 * divides a pot through.
 */
import { acksExtras } from "../namespace.mjs";
import { executeAsGM, registerHandler } from "../lib/sockets.mjs";
import { docOf } from "../lib/util.mjs";
import { DEAL_BLOCK_TEMPLATE, DEAL_OPTIONS_TEMPLATE, LANG, MODULE_ID, POT_HANDLER } from "./constants.mjs";
import { carryTreasure } from "./carry.mjs";
import { dealOfferedPot, dealStagedPot, derivedApparentWorth, newDealPot, offerHoard, stageFound } from "./deal.mjs";
import { registerApparentDerivation } from "../lib/item-model.mjs";
import { declareTreasureTables } from "./expected.mjs";
import { installDoorway } from "./doorway.mjs";
import PotSheet, { report } from "./pot-sheet.mjs";
import * as services from "../lib/services.mjs";
import { createPotRelay, divideFinds, findPot, findsFor, isPot, newPot, potOf } from "./pot.mjs";
import { createCardDrop } from "./sheet-drop.mjs";
import "./search.mjs";
import "./search-deal.mjs";
import { notifyFault } from "../lib/notify.mjs";

registerHandler(POT_HANDLER, createPotRelay({ dealOffered: dealOfferedPot, dealStaged: dealStagedPot }).handle);

Hooks.on(
  "dropActorSheetData",
  createCardDrop({
    resolveCard: docOf,
    potOf: (pile) => (isPot(pile) ? potOf(pile) : null),
    send: (request) => executeAsGM(POT_HANDLER, request),
    report,
  }),
);

Hooks.once("init", () => {
  foundry.applications.apps.DocumentSheetConfig.registerSheet(foundry.documents.Cards, MODULE_ID, PotSheet, {
    types: ["pile"],
    makeDefault: false,
    label: `${LANG}.sheet.name`,
  });
  acksExtras.treasure = { newPot, newDealPot, findPot };
  // The contract formation's rewards window divides a pot's treasure through (docs/lib/API.md, `treasure-finds`).
  services.register("treasure-finds", { finds: findsFor, divide: divideFinds, stage: stageFound, offer: offerHoard, carry: carryTreasure });
  declareTreasureTables();
  registerApparentDerivation(derivedApparentWorth);
  // The shared deal-options partial, which the pot's rail and the fight-over card's Deal block name as `{{> …}}`, and the block that names it.
  foundry.applications.handlebars.loadTemplates([DEAL_OPTIONS_TEMPLATE, DEAL_BLOCK_TEMPLATE]);
});

installDoorway();

/**
 * A way in: a button on the token controls, drawn for a seat that may create
 * Cards, that starts a pot in staging, with one monster row per kind among the selected tokens (By hand
 * when none are selected). A `button: true` tool's `onChange` is not awaited by
 * core, so a failure is logged and said where the Judge is looking.
 */
Hooks.on("getSceneControlButtons", (controls) => {
  const tokens = controls.tokens ?? controls.find?.((c) => c.name === "tokens");
  if (!tokens) return;
  const tool = {
    name: "acksTreasure",
    title: game.i18n.localize(`${LANG}.control.title`),
    icon: "fa-solid fa-gem",
    order: 30,
    button: true,
    visible: game.user.can("CARDS_CREATE"),
    onChange: () =>
      newDealPot().catch((error) => {
        console.error(`${MODULE_ID} | treasure pot failed`, error);
        notifyFault("error", game.i18n.localize(`${LANG}.control.failed`));
      }),
  };
  if (Array.isArray(tokens.tools)) tokens.tools.push(tool);
  else tokens.tools[tool.name] = tool;
});
