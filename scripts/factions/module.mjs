/* global game, CONFIG, Hooks, CONST, foundry */
/**
 * Factions — organisations as actors, and the Judge's ledger of how each
 * stands toward a party.
 *
 * Owns the `acks-extras.faction` sub-type (`data/faction-data.mjs`), its
 * sheet, the world's one standing knob, and two consumers of the ledger that
 * live here because they read it: the influence roller's faction rows
 * (`influence-listener.mjs`) and the market-class shift the henchmen feature
 * asks for through the api (`standing.mjs`, `marketClassShift`). The hunt —
 * a faction that wants the party marking the settlement board hunted in the
 * quarters it controls — is the formation feature's to apply (`hunt.mjs`
 * there); this feature only answers who is hunting whom where.
 */
import { MADE_WITH_IMG } from "../lib/constants.mjs";
import { acksExtras } from "../namespace.mjs";
import {
  MODULE_ID, LANG_PREFIX, FACTION_TYPE, FACTION_KINDS, RELATION_STANCES, STANDING_SOURCES, SUBJECT_SCOPES, HOOKS,
  SETTING_STANDING_STEP,
} from "./constants.mjs";
import { FactionData } from "./data/faction-data.mjs";
import { FactionSheet, registerFactionSheet, districtRegionOptions } from "./apps/faction-sheet.mjs";
import { hijinkIncome } from "./hijinks.mjs";
import { installFactionMoney } from "./money.mjs";
import { smugglingThrow } from "./smuggling-throw.mjs";
import * as services from "../lib/services.mjs";
import { installFactionInfluence } from "./influence-listener.mjs";
import { addStanding, editStanding, removeStanding, turnStanding } from "./ledger.mjs";
import { installHiddenStanding } from "./hidden-standing.mjs";
import { installWorldLinks } from "./world-links.mjs";
import {
  addHolding, allFactions, authoritiesRostering, factionsAt, factionsControlling, factionsHolding,
  factionsOfMember, groundHolder, huntersOf, isFaction, isWantedBy, marketClassShift, regardedByFactions, relationBetween,
  removeHolding, removeRelation, setGroundHolder, setRelation, standingFor, standingRowsFor, subjectsOfActor,
  subjectsOfFormation,
} from "./standing.mjs";
import {
  classStepsFor, matchesSubject, normalizeStrength, strengthColumnTotals, strengthRevenue, strengthTotal, subjectsOf,
  sumStanding,
} from "./standing-logic.mjs";

const LIB_PARTS = ["portrait-board", "record-strip", "bucket", "bucket-row", "ledger-link"].map((part) => `modules/${MODULE_ID}/templates/lib/${part}.hbs`);
const TEMPLATES = [...LIB_PARTS, `modules/${MODULE_ID}/templates/factions/faction-sheet.hbs`, `modules/${MODULE_ID}/templates/factions/members-tab.hbs`, `modules/${MODULE_ID}/templates/factions/staff-money.hbs`, `modules/${MODULE_ID}/templates/factions/hijinks-tab.hbs`, `modules/${MODULE_ID}/templates/factions/senate-tab.hbs`, `modules/${MODULE_ID}/templates/factions/dealings-tab.hbs`, `modules/${MODULE_ID}/templates/factions/tracker-tab.hbs`, `modules/${MODULE_ID}/templates/factions/judge-only.hbs`, ...["yard", "terms", "staff-edit"].map((page) => `modules/${MODULE_ID}/templates/location/school-${page}.hbs`), ...["carousing", "fire-pages", "secret-pages"].map((page) => `modules/${MODULE_ID}/templates/location/${page}.hbs`), "templates/generic/tab-navigation.hbs"];

Hooks.once("init", () => {
  // The one place the data model and the sheet register; this feature owns the
  // sub-type.
  CONFIG.Actor.dataModels[FACTION_TYPE] = FactionData;
  registerFactionSheet();
  services.register("campaign-income.hijinks", { of: hijinkIncome });
  services.register("smuggling-throw", smugglingThrow);

  game.settings.register(MODULE_ID, SETTING_STANDING_STEP, {
    name: `${LANG_PREFIX}.settings.standingStep.name`,
    hint: `${LANG_PREFIX}.settings.standingStep.hint`,
    scope: "world",
    config: true,
    type: Number,
    default: 0,
  });

  installFactionInfluence();
  installHiddenStanding();
  installWorldLinks();
  installFactionMoney();

  foundry.applications.handlebars
    .loadTemplates(TEMPLATES)
    .catch((error) => console.warn(`${MODULE_ID} | template preload skipped`, error));

  /**
   * A faction opens with default ownership, so a player sees it only when
   * given it. Its token is a marker like a place's: named on hover, on no
   * side, no bars, no sight. Set field by field, only where the creation data
   * said nothing.
   */
  Hooks.on("preCreateActor", (doc, data) => {
    if (doc.type !== FACTION_TYPE) return;
    const changes = {};
    const proto = data?.prototypeToken ?? {};
    const token = {};
    if (proto.displayName == null) token.displayName = CONST.TOKEN_DISPLAY_MODES.HOVER;
    if (proto.disposition == null) token.disposition = CONST.TOKEN_DISPOSITIONS.NEUTRAL;
    if (proto.bar1?.attribute === undefined) token.bar1 = { attribute: null };
    if (proto.bar2?.attribute === undefined) token.bar2 = { attribute: null };
    if (proto.sight?.enabled == null) token.sight = { enabled: false };
    // The token's picture is copied from the actor's at construction, before
    // this hook runs, so a default icon has to land on both.
    if (data?.img == null && proto.texture?.src == null) {
      changes.img = MADE_WITH_IMG[FACTION_TYPE];
      token.texture = { src: MADE_WITH_IMG[FACTION_TYPE] };
    }
    if (Object.keys(token).length) changes.prototypeToken = token;
    if (Object.keys(changes).length) doc.updateSource(changes);
  });
});

Hooks.once("ready", () => {
  acksExtras.factions = {
    apiVersion: 3,
    FACTION_TYPE,
    FACTION_KINDS,
    RELATION_STANCES,
    STANDING_SOURCES,
    SUBJECT_SCOPES,
    HOOKS,
    FactionSheet,
    isFaction,
    allFactions,
    // Who holds what: a region, a place, an actor. `factionsAt` answers for the
    // place and everything it is inside of; `factionsHolding` for the place alone.
    factionsControlling,
    factionsAt,
    factionsHolding,
    // The one faction in a place's socket, and what puts it there.
    groundHolder,
    setGroundHolder,
    factionsOfMember,
    authoritiesRostering,
    districtRegionOptions,
    // The subject set of one side of a dealing, and what a ledger says of it.
    subjectsOf,
    subjectsOfActor,
    subjectsOfFormation,
    matchesSubject,
    sumStanding,
    standingFor,
    standingRowsFor,
    isWantedBy,
    huntersOf,
    // The one knob: standing into market steps. The henchmen feature reads
    // `marketClassShift` through this api.
    classStepsFor,
    marketClassShift,
    // How organisations regard one another; a stance is a label.
    relationBetween,
    regardedByFactions,
    // The strength table: the unnamed people, counted. Readers over a stored
    // block; `normalizeStrength` is the shape a writer hands `system.strength`.
    normalizeStrength,
    strengthTotal,
    strengthColumnTotals,
    strengthRevenue,
    // The writers: a seat that owns the faction writes; the hidden marks are a Judge's.
    addStanding,
    editStanding,
    turnStanding,
    removeStanding,
    setRelation,
    removeRelation,
    addHolding,
    removeHolding,
  };
});
