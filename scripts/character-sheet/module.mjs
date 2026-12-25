/* global Hooks, foundry, Actor */
/**
 * The character sheet — this module's own window for `character` actors,
 * registered as this module's default for the type (DECISIONS 2026-09-03,
 * "The module's own character sheet, and it is the default"). Whether a
 * world opens on it is `lib/ui-preset.mjs`'s ladder; the system's own sheet
 * stays registered, and Sheet Config switches an actor back.
 *
 * Registered at `ready`, not `init`: Foundry flushes queued sheet
 * registrations late in setup, so a default claim has to land after the
 * system's own.
 */
import { acksExtras, assertAcksSystem } from "../namespace.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { AcksCharacterSheet, CHARACTER_SHEET_TEMPLATES } from "./sheet.mjs";
import { rollInventory, rollById } from "./rolls.mjs";
import { snapshotFrame } from "./snapshot.mjs";
import { buildFrameModel } from "./view-model.mjs";
import { installFate } from "./fate.mjs";
import { installSheetPdf, sheetPdfApi } from "./pdf/entry.mjs";
import { registerAgeEffect } from "./age-effect.mjs";
import { registerOldAge } from "./old-age.mjs";
import { registerBirthdays } from "./birthday-clock.mjs";
import { registerWounds } from "./wounds.mjs";
import { registerWoundDeath } from "./wound-death.mjs";
import { registerScarringEffect } from "./scarring-effect.mjs";
import { traderMenuControl } from "../markets/apps/trader-tab.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { registerHomelandLanguagesMenu } from "./homeland-languages.mjs";
import { registerHomelandFigure } from "./homeland-figure.mjs";
import { registerBandClassFigure } from "./band-class-figure.mjs";

Hooks.once("init", () => {
  try {
    foundry.applications.handlebars.loadTemplates([...CHARACTER_SHEET_TEMPLATES]);
  } catch (error) {
    console.warn(`${MODULE_ID} | character sheet template preload skipped`, error);
  }

  acksExtras.characterSheet = {
    /** The sheet class, for a macro that wants to open one directly. */
    Sheet: AcksCharacterSheet,
    /** Every throw the sheet lists for a character, with its stable id. */
    rollInventory,
    /** Make one of them by id — what the folded bar and the Rolls tab call. */
    rollById,
    /** The frame snapshot and the decisions made on it, for a live check. */
    snapshotFrame,
    buildFrameModel,
    /** The official character sheet's form: the import/export window and its parts. */
    pdf: sheetPdfApi,
  };
  installSheetPdf();
  installFate();
  // The Judge's form pairing each people with a language item, under Game Settings.
  registerHomelandLanguagesMenu();
  // A homeland's label and language are stored on the character when its people is written, and drawn from there.
  registerHomelandFigure();
  // The class the band shows is stored on the character, so the band draws before any class loads.
  registerBandClassFigure();
  // The age effect is the module's to keep: a hand cannot delete it, and an age or race update rewrites it.
  registerAgeEffect();
  // The old-age schedule is settled by the lead Judge's client when the age changes, at ready and as the world clock moves.
  registerOldAge();
  // A birthday passed by the world clock raises the age, on the lead Judge's client.
  registerBirthdays();
  // A core Mortal Wounds or Tampering with Mortality card offers to record its result as a wound on the character.
  registerWounds();
  // A wound whose cell states a death save owes one each period of the world clock, posted as old age's card.
  registerWoundDeath();
  // The scarring standing is the module's to keep as one effect: a hand cannot delete it, and a change to a wound rewrites it.
  registerScarringEffect();

  // The header menu's Trader switch: the way to the Trade tab for a character that is not yet a trader.
  Hooks.on("getHeaderControlsActorSheetV2", (app, controls) => {
    if (!(app instanceof AcksCharacterSheet)) return;
    const control = traderMenuControl(app.document);
    if (control) controls.push(control);
  });
});

Hooks.once("ready", () => {
  if (!assertAcksSystem("the character sheet expects acks character actors.")) return;
  try {
    foundry.applications.apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, AcksCharacterSheet, {
      types: [ACTOR_TYPE.character],
      makeDefault: true,
      label: `${LANG}.sheet.label`,
    });
    console.log(`${MODULE_ID} | character sheet registered (default for ${ACTOR_TYPE.character}).`);
  } catch (error) {
    console.error(`${MODULE_ID} | character sheet failed to register; the system's sheet stands`, error);
  }
});
