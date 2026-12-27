/* global Hooks, game, foundry, canvas, CONFIG */
import { acksExtras, assertAcksSystem } from "../namespace.mjs";
import { registerHandler } from "../lib/sockets.mjs";
import { registerYieldedMenu } from "./yielded.mjs";
import InfluenceApp from "./influence-app.mjs";
import { collectModifiers } from "./modifier-hook.mjs";
import AttitudeData from "./attitude-data.mjs";
import AttitudeSheet from "./attitude-sheet.mjs";
import {
  ATTITUDE_TYPE,
  attitudeLabels,
  MODULE_ID,
  REACTION_CHANGE_KEY,
  LOYALTY_CHANGE_KEY,
  MORALE_CHANGE_KEY,
  ROLL_FAMILY,
  INFLUENCE_TONE,
  influenceTimeLadder,
  henchmanMonthlyWage,
  HOOKS,
  EXTERNAL_MODES,
  INFLUENCE_DOC,
} from "./constants.mjs";
import { conditionEntries, conditionRows } from "./condition-rows.mjs";
import { subjectOf } from "../lib/conditions.mjs";
import { conditionNameKey } from "../lib/status-effects.mjs";
import { getActorHD, monthlyWageForHD, getProficiencies, getEffectReactionMods, openingTarget } from "./actor-data.mjs";
import { kindOf, matchesKind, registerRaceRelations, relationFor } from "./racial.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import * as services from "../lib/services.mjs";
import { expectTables } from "../lib/tables.mjs";
import { MORALE_ROLL_CONTRACT } from "../lib/patches/morale-roll.mjs";
import { MORALE_DOC } from "./printed.mjs";
import { CHECKS_TABLE } from "./morale-fight.mjs";
import { SETTING_REMINDER, installMoraleReminder } from "./morale-reminder.mjs";
import { REACTION_ROLL_CONTRACT } from "../lib/patches/reaction-roll.mjs";
import { installFearInFight } from "./fear-in-fight.mjs";
import { installFriendlyHire } from "./friendly-hire.mjs";
import { installAttemptTime } from "./attempt-time.mjs";
import { reactionPress } from "./reaction-press.mjs";
import { influenceSets } from "./rules.mjs";
import { elementOf } from "../lib/util.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { signed } from "../lib/frame-model.mjs";
import { SHEET_CLASS } from "../character-sheet/constants.mjs";

/**
 * Open the influence roller for a given actor (or standalone if none).
 *
 * Collects external modifiers from two routes before construction: whatever
 * the caller already passed in `options.modifiers` (a consumer module that
 * holds the roll, e.g. the henchmen feature's per-settlement slander
 * penalty), and whatever `HOOKS.INFLUENCE_MODIFIERS` listeners push onto the
 * same array (a consumer that only knows the party's current surroundings,
 * e.g. a district's reaction figure). Neither route replaces the other.
 *
 * The hook is handed the target the page will use: the one the caller names,
 * else the actor of the user's first targeted token, and never the actor
 * itself. The same resolved target goes on to the constructor, so a listener
 * and the page cannot disagree about who is across the table. The open dialog
 * fires the hook again, through the same `collectModifiers`, whenever it takes
 * another target; the caller's own rows go on with `callerModifiers` so the
 * dialog can keep them while the listeners' rows are replaced. A dialog whose
 * caller named its target does not follow the user's targeting (`followTarget`).
 *
 * Deliberately synchronous. See docs/influence/DECISIONS.md, "Opening the
 * roller stays synchronous so a constructor throw reaches the caller".
 * @param {Actor|null} actor
 * @param {object} [options] - { targetActor, mode, modifiers } where `modifiers` is `[{label, value, note?, blank?, tip?}]`
 *   or a function of `{ actor, targetActor }` that returns them, asked again whenever the roller or target changes
 * @returns {Promise<InfluenceApp>} what `render` returns; the throw itself is
 *   synchronous, the render is core's and is async.
 */
function openInfluenceApp(actor = null, options = {}) {
  return influencePage(actor, options).render(true);
}

/**
 * The page `openInfluenceApp` shows, built and not drawn.
 * @param {unknown} actor
 * @param {{targetActor?: unknown, mode?: string, modifiers?: unknown[]}} options
 * @returns {InfluenceApp}
 */
function influencePage(actor, options) {
  const targetActor = openingTarget(actor, options.targetActor);
  const callerModifiers = options.modifiers ?? [];
  const modifiers = collectModifiers({ actor, targetActor, mode: options.mode ?? null, callerModifiers });
  const followTarget = !options.targetActor;
  return new InfluenceApp({ actor, ...options, targetActor, modifiers, callerModifiers, followTarget });
}

/** One conditions entry as the wording of its row. */
function conditionLabel(entry) {
  return game.i18n.format(`ACKS-INFLUENCE.condition.${entry.kind}`, {
    condition: game.i18n.localize(conditionNameKey(entry.condition)),
    when: entry.when ? game.i18n.localize(`ACKS-LIB.conditionRoll.when.${entry.when}`) : "",
    figure: entry.value == null ? "" : signed(entry.value),
  });
}

// A page that names the roll it is takes its subject's conditions as rows.
// The subject is the creature the roll is for: an external page's target, or
// its actor where the mode says so.
Hooks.on(HOOKS.INFLUENCE_MODIFIERS, ({ actor, targetActor, mode, modifiers }) => {
  const config = EXTERNAL_MODES[mode];
  if (!config?.conditions) return;
  const subject = config.subject === "actor" ? actor : targetActor;
  modifiers.push(...conditionRows(conditionEntries(config.conditions, subjectOf(subject)), conditionLabel));
});

// GM-side socket handler (via the shared transport): resolve a player's roll
// against a hidden target on an active GM client, which re-resolves it with
// the real target data the player can't see.
registerHandler("resolveHiddenRoll", (payload) => InfluenceApp.resolveExternal(payload));

Hooks.once("init", () => {
  registerYieldedMenu();
  // World settings for the racial layer (docs/influence/DECISIONS.md,
  // "Racial and cross-species reactions ship strict-RAW").
  game.settings.register(MODULE_ID, "enableBtaCaste", {
    name: "ACKS-INFLUENCE.settings.btaCaste.name",
    hint: "ACKS-INFLUENCE.settings.btaCaste.hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });
  game.settings.register(MODULE_ID, SETTING_REMINDER, {
    name: "ACKS-INFLUENCE.settings.moraleReminder.name",
    hint: "ACKS-INFLUENCE.settings.moraleReminder.hint",
    scope: "world",
    config: false,
    type: Boolean,
    default: true,
  });
  game.settings.register(MODULE_ID, "raceRelations", {
    name: "ACKS-INFLUENCE.settings.raceRelations.name",
    hint: "ACKS-INFLUENCE.settings.raceRelations.hint",
    scope: "world",
    config: true,
    type: String,
    default: "[]",
  });

  // Public API for macros / other modules. Set this FIRST so nothing below can
  // prevent it from being assigned.
  const api = {
    apiVersion: 12, // 12: `roll` makes a page's throw as it opens, with nobody at its controls. 11: the hiring page reads its bands and penalties from the `influence` ruledata document, draws a held power's row only when the roller holds it, and takes the opener's own power rows through `ctx.offeredModifiers`
    // Synchronous: a listener's own throw is already caught inside
    // openInfluenceApp, but a constructor throw must reach the caller
    // unaltered. See docs/influence/DECISIONS.md, "Opening the roller stays
    // synchronous so a constructor throw reaches the caller".
    open: (actor, options) => openInfluenceApp(actor, options),
    roll: (/** @type {Actor.Implementation | null} */ actor, /** @type {Parameters<typeof influencePage>[1]} */ options) => influenceSets.roller.command(() => influencePage(actor, options).rollAsFilled())(),
    InfluenceApp,
    // Racial & cross-species helpers (docs/influence/DECISIONS.md, "Racial
    // and cross-species reactions ship strict-RAW"):
    kindOf,
    matchesKind,
    relationFor,
    registerRaceRelations,
    // Rules constants & helpers exported for consumer features (the henchmen feature).
    constants: {
      REACTION_CHANGE_KEY,
      LOYALTY_CHANGE_KEY,
      MORALE_CHANGE_KEY,
      ROLL_FAMILY,
      INFLUENCE_TONE,
      influenceTimeLadder,
      henchmanMonthlyWage,
    },
    getActorHD,
    monthlyWageForHD,
    getProficiencies,
    getEffectReactionMods,
    // Custom hooks fired (camelCase module namespace — TOOLCHAIN §5b):
    hooks: {
      rollComplete: "acksExtras.influenceRollComplete",
      attitudeChanged: "acksExtras.influenceAttitudeChanged",
    },
  };
  // Also expose globally as a resilient fallback for macros.
  acksExtras.influence = api;

  // The printed tables the morale, hiring, loyalty and tone pages read,
  // declared so the import names them while a Judge's books have not
  // supplied them.
  expectTables(MORALE_DOC, ["monsterMorale", CHECKS_TABLE, "hirelingObedience", "hirelingObedienceText"]);
  expectTables(INFLUENCE_DOC, [
    "hiringOffer", "apparentLevel", "hirelingLoyalty", "irrefusableOffer", "bribeTiers", "mysticAura", "characterAging", "ageAdjustments", "agingRule",
    "loyaltyChanges", "bribeCrime", "attemptTime", "bribeCost",
    "diplomacyModifiers", "intimidationModifiers", "seductionModifiers",
    "diplomacyReaction", "intimidationReaction", "seductionReaction",
    "diplomacyAttitude", "intimidationAttitude", "seductionAttitude",
    "diplomacyResultText", "intimidationResultText", "seductionResultText", "intimidationNotes", "hiringOfferText", "hirelingLoyaltyText", "irrefusableOfferText",
  ]);

  // Every sheet's Morale button (lib's `morale-roll` contract): the creature
  // is the page's subject, and nobody stands opposite it.
  /** @type {import("./morale-reminder.mjs").MoralePress} */
  const open = (actor) => openInfluenceApp(null, { mode: "morale", targetActor: actor });
  /** @type {import("./morale-reminder.mjs").MoralePress} */
  const roll = (actor) => influenceSets.roller.command(() => influencePage(null, { mode: "morale", targetActor: actor }).rollAsFilled())();
  services.register(MORALE_ROLL_CONTRACT, { open: (/** @type {unknown} */ actor, /** @type {{asFilled?: boolean} | null} */ options) => (options?.asFilled ? roll(actor) : open(actor)) });
  services.register(REACTION_ROLL_CONTRACT, reactionPress(influencePage));
  installFearInFight();
  installFriendlyHire();
  installAttemptTime();
  // The page is filled as it is built, so its tables are in hand first.
  installMoraleReminder({ open, roll });

  // Register the stored-attitude Item subtype + its sheet.
  CONFIG.Item.dataModels[ATTITUDE_TYPE] = AttitudeData;
  try {
    foundry.documents.collections.Items.registerSheet(MODULE_ID, AttitudeSheet, {
      types: [ATTITUDE_TYPE],
      makeDefault: true,
      label: "ACKS Influence: Attitude",
    });
  } catch (error) {
    console.warn(`${MODULE_ID} | attitude sheet registration failed`, error);
  }

  // Preload templates so first render and chat cards are instant (best-effort).
  try {
    foundry.applications.handlebars.loadTemplates([
      `modules/${MODULE_ID}/templates/influence/influence.hbs`,
      `modules/${MODULE_ID}/templates/influence/influence-result.hbs`,
      `modules/${MODULE_ID}/templates/influence/mode-result.hbs`,
      `modules/${MODULE_ID}/templates/influence/attitude-item.hbs`,
      ...["favor-list", "regard-reasons", "regard-lesson"].map((name) => `modules/${MODULE_ID}/templates/influence/${name}.hbs`),
    ]);
  } catch (error) {
    console.warn(`${MODULE_ID} | template preload skipped`, error);
  }
});

Hooks.once("ready", () => {
  assertAcksSystem("the character-sheet button may not appear.");
});

/**
 * Resolve the character whose sheet is being rendered, for the injectors
 * below. Gated on the document, never on `.actor`. See
 * docs/influence/DECISIONS.md, "Sheet injectors gate on the document, never
 * on `.actor`".
 * @param {foundry.applications.api.ApplicationV2} app
 * @returns {Actor|null} The sheet's character, or null if this is not one.
 */
function characterOf(app) {
  const doc = app?.document ?? null;
  if (doc?.documentName !== "Actor" || doc.type !== ACTOR_TYPE.character) return null;
  return doc;
}

/**
 * Inject an "Influence" button into the ACKS character sheet header, styled to
 * match the system's existing header icon buttons. Fails gracefully if the
 * header structure changes.
 * @param {foundry.applications.api.ApplicationV2} app
 * @param {HTMLElement|JQuery} element
 */
function injectSheetButton(app, element) {
  try {
    const actor = characterOf(app);
    if (!actor) return;

    const root = elementOf(element);
    if (!root || root.querySelector(".acks-influence-btn")) return;

    const anchor = root.querySelector(".sheet-header .health-box") ?? root.querySelector(".sheet-header");
    if (!anchor) return;

    const wrap = document.createElement("div");
    wrap.className = "form-icon-btn";
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "plain icon fa-regular fa-comments acks-influence-btn";
    btn.dataset.tooltip = game.i18n.localize("ACKS-INFLUENCE.button.tooltip");
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      try {
        void openInfluenceApp(actor);
      } catch (error) {
        console.error(`${MODULE_ID} | failed to open influence app`, error);
      }
    });
    wrap.appendChild(btn);

    if (anchor.classList.contains("health-box")) anchor.insertAdjacentElement("afterend", wrap);
    else anchor.appendChild(wrap);
  } catch (error) {
    console.error(`${MODULE_ID} | failed to inject sheet button`, error);
  }
}

/**
 * Inject a native-looking "Relationships" section (stored attitudes) into the
 * Notes tab — click a row to open the record, drag it to another actor to
 * transfer, or delete it (owner only). The module's own character sheet draws
 * this section in its Notes template, so it is never injected there.
 */
function injectRelationships(app, element) {
  try {
    const actor = characterOf(app);
    if (!actor) return;
    if (app.options?.classes?.includes?.(SHEET_CLASS)) return;
    const root = elementOf(element);
    if (!root) return;
    // A sheet with no primary tab strip has no Notes tab to extend; not a
    // failure. See docs/influence/DECISIONS.md, "Sheet injectors gate on the
    // document, never on `.actor`".
    if (!root.querySelector('section.tab[data-group="primary"]')) return;
    const host
      = root.querySelector('.tab[data-tab="notes"] .content .flexcol')
        ?? root.querySelector('.tab[data-tab="notes"] .flexcol')
        ?? root.querySelector('.tab[data-tab="notes"] .content')
        ?? root.querySelector('.tab[data-tab="notes"]');
    if (!host) {
      // The core sheet's Notes-tab DOM changed shape: the attitude Items are
      // still stored on the actor, just with nowhere to render. Warn once so
      // the loss is visible without spamming every render.
      if (!injectRelationships.warnedNoHost) {
        injectRelationships.warnedNoHost = true;
        console.warn(`${MODULE_ID} | relationships: no Notes-tab host found on the character sheet; section not rendered`);
      }
      return;
    }
    if (host.querySelector(".acks-influence-relationships")) return;

    const items = actor.items.filter((i) => i.type === ATTITUDE_TYPE);

    const row = document.createElement("section");
    row.className = "flexrow col-stretch acks-influence-relationships";
    const section = document.createElement("section");
    section.className = "item-list-section";
    const header = document.createElement("div");
    header.className = "list-header";
    header.innerHTML = `<div class="list-header__name">${game.i18n.localize("ACKS-INFLUENCE.attitude.relationships")}</div>`;
    section.appendChild(header);

    const ul = document.createElement("ul");
    ul.className = "item-list unlist";
    for (const item of items) {
      const attKey = attitudeLabels(item.system)[item.system.attitude] ?? "";
      const li = document.createElement("li");
      li.className = "item";
      li.dataset.itemId = item.id;
      li.draggable = true;
      li.addEventListener("dragstart", (ev) =>
        ev.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData())),
      );

      const row2 = document.createElement("div");
      row2.className = "item-row";
      const name = document.createElement("a");
      name.className = "item__name";
      name.textContent = `${item.system.targetName || item.name} — ${game.i18n.localize(attKey)}`;
      name.addEventListener("click", () => item.sheet.render(true));
      row2.appendChild(name);

      if (actor.isOwner) {
        const controls = document.createElement("div");
        controls.className = "list-header__controls";
        const del = document.createElement("a");
        del.className = "item-control";
        del.innerHTML = '<i class="fas fa-trash"></i>';
        del.dataset.tooltip = game.i18n.localize("ACKS.Delete");
        del.addEventListener("click", (ev) => {
          ev.stopPropagation();
          void confirmDelete({ name: item.name }).then((confirmed) => {
            if (confirmed) void item.delete();
          });
        });
        controls.appendChild(del);
        row2.appendChild(controls);
      }
      li.appendChild(row2);
      ul.appendChild(li);
    }
    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "item ai-rel-empty";
      empty.textContent = game.i18n.localize("ACKS-INFLUENCE.attitude.none");
      ul.appendChild(empty);
    }
    section.appendChild(ul);
    row.appendChild(section);
    host.insertBefore(row, host.firstChild);
  } catch (error) {
    console.error(`${MODULE_ID} | failed to inject relationships`, error);
  }
}

function onRenderCharacterSheet(app, element) {
  injectSheetButton(app, element);
  injectRelationships(app, element);
}

// Anchored on the base-class hook, which fires whatever the system's sheet
// class is called; the character-document gate above makes the broad hook
// harmless. See docs/influence/DECISIONS.md, "Sheet injectors gate on the
// document, never on `.actor`".
Hooks.on("renderApplicationV2", onRenderCharacterSheet);

/**
 * Support the `/influence` chat command. Returning false prevents the message
 * from being created as normal chat.
 */
Hooks.on("chatMessage", (_chatLog, message) => {
  const command = message.trim().toLowerCase();
  if (command !== "/influence" && command !== "/inf") return true;

  // Prefer a controlled token's actor, then the user's assigned character.
  const controlled = canvas?.tokens?.controlled?.[0]?.actor ?? null;
  const actor = controlled ?? game.user?.character ?? null;
  try {
    void openInfluenceApp(actor);
  } catch (error) {
    console.error(`${MODULE_ID} | failed to open influence app`, error);
  }
  return false;
});
