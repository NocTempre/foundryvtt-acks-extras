/* global CONFIG, Hooks, CONST, foundry */
/**
 * Domains — a ruler's domain as an actor: its land, what it holds, its month's
 * lines, its morale, and its place in a realm of lieges and vassals.
 *
 * Owns the `acks-extras.domain` sub-type (`data/domain-data.mjs`), the
 * `acks-extras.structure` items its stronghold is made of, and their sheets, and registers the map's domain layer and the Domains map
 * mode into battlemap's registries (`domain-map.mjs`, at import). The api is
 * published at `init`, not `ready`, because the location feature's
 * empty-location prune runs at `ready` and asks `holdsPlace` before it
 * deletes anything.
 */
import { acksExtras } from "../namespace.mjs";
import {
  MODULE_ID, DOMAIN_TYPE, STRUCTURE_TYPE, CLASSIFICATIONS, HOLDING_ROLES, REVENUE_LINES, EXPENSE_LINES,
} from "./constants.mjs";
import { DomainData } from "./data/domain-data.mjs";
import StructureData from "./data/structure-data.mjs";
import StructureSheet from "./apps/structure-sheet.mjs";
import { DomainSheet, registerDomainSheet, registerDomainSheetRefresh } from "./apps/domain-sheet.mjs";
import {
  allDomains, domainOf, domainsHolding, domainsRuledBy, familiesOf, foundSettlement, hold, holdsPlace, isDomain,
  ledgerFor, liegeOf, promoteVassal, release, setLiege, vassalsOf, wouldCycle,
} from "./domains.mjs";
import {
  blankDomain, hexCountOf, ledgerOf, normalizeDomain, peasantFamiliesOf, strongholdValueOf, tributeInOf,
  urbanFamiliesOf,
} from "./domain-logic.mjs";
import * as services from "../lib/services.mjs";
import { domainIncome, domainMonth, monthSet, moraleEffectsOf, prevailingAt, runMonth, workedLedger } from "./month.mjs";
import { charterTerms } from "./charters.mjs";
import { installVassalLoyalty } from "./apps/fealty-board.mjs";
import { installCourt } from "./court.mjs";
import { installLand } from "./apps/land-board.mjs";
import { hexCountFor, installDomainMap, territoryOf } from "./domain-map.mjs";
import { raisedBy } from "./site.mjs";
import { countLost, installLevies } from "./levies.mjs";
import { garrisonWages, militiaAway } from "./levy-troops.mjs";
import { installForayVagaries } from "./foray-vagaries.mjs";
import { installVagaries } from "./war-vagaries.mjs";
import { installVagariesWindow } from "./apps/vagaries-window.mjs";

/** The picture a domain is made with when its maker names none: core's castle. */
const DOMAIN_IMG = "icons/svg/castle.svg";

const TEMPLATES = [
  "domain-band", "domain-bonds", "domain-lines", "domain-tabs", "month-card", "site-tab", "structure-item", "vagaries-window",
  ...["arrivals", "duties", "events", "expenses", "favors", "hexes", "judge-notes", "monopolies", "monsters", "month", "morale", "notes", "odds", "others", "overview", "past", "people", "places", "plan", "realm-month", "revenue", "stronghold", "troops", "vassals"].map((tab) => `domain-tab-${tab}`),
].map((name) => `modules/${MODULE_ID}/templates/domains/${name}.hbs`);

Hooks.once("init", () => {
  // The data model and the sheet register HERE and only here — this feature
  // owns the sub-type.
  CONFIG.Actor.dataModels[DOMAIN_TYPE] = DomainData;
  registerDomainSheet();
  CONFIG.Item.dataModels[STRUCTURE_TYPE] = StructureData;
  foundry.documents.collections.Items.registerSheet(MODULE_ID, StructureSheet, { types: [STRUCTURE_TYPE], makeDefault: true, label: "ACKS-DOMAINS.structure.sheet" });
  services.register("domain-troops", { wages: garrisonWages, away: militiaAway, lost: countLost });
  services.register("campaign-income.domains", { of: domainIncome });
  services.register("trade-charters", { of: charterTerms });
  services.register("domain-morale", { of: moraleEffectsOf });
  services.register("domain-people", { at: prevailingAt });
  registerDomainSheetRefresh();
  installDomainMap();
  installCourt();
  installVassalLoyalty();
  installLand();
  installLevies();
  // Off until asked for: the article is extra material, not a rule of the books.
  game.settings.register(MODULE_ID, "peaceVagaries", {
    name: "ACKS-DOMAINS.setting.peaceVagaries",
    hint: "ACKS-DOMAINS.setting.peaceVagariesHint",
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
  });
  installVagaries();
  installVagariesWindow();
  installForayVagaries();

  foundry.applications.handlebars
    .loadTemplates(TEMPLATES)
    .catch((error) => console.warn(`${MODULE_ID} | template preload skipped`, error));

  /**
   * A domain opens with default ownership. Its token is a marker like a
   * place's — named on hover, on no side, tracking no bars, seeing nothing.
   * Field by field, and only where the creation data said nothing.
   */
  Hooks.on("preCreateActor", (doc, data) => {
    if (doc.type !== DOMAIN_TYPE) return;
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
      changes.img = DOMAIN_IMG;
      token.texture = { src: DOMAIN_IMG };
    }
    if (Object.keys(token).length) changes.prototypeToken = token;
    if (Object.keys(changes).length) doc.updateSource(changes);
  });

  services.register("campaign-income.construction", { of: raisedBy });

  acksExtras.domains = {
    apiVersion: 4,
    DOMAIN_TYPE,
    CLASSIFICATIONS,
    HOLDING_ROLES,
    REVENUE_LINES,
    EXPENSE_LINES,
    DomainSheet,
    isDomain,
    allDomains,
    // Who holds what. `domainOf` answers for the place and everything it
    // stands inside; `domainsHolding` and `holdsPlace` for the place alone.
    domainOf,
    domainsHolding,
    holdsPlace,
    domainsRuledBy,
    vassalsOf,
    liegeOf,
    wouldCycle,
    // The record's shape and its sums. `normalizeDomain` is what a writer —
    // the importer's binding included — hands `system`.
    normalizeDomain,
    blankDomain,
    familiesOf,
    ledgerFor,
    ledgerOf,
    peasantFamiliesOf,
    urbanFamiliesOf,
    hexCountOf,
    strongholdValueOf,
    tributeInOf,
    // The territory with the map read in: the stored rows, then a row per
    // hex painted into the domain that none names; and the hexes it covers.
    territoryOf,
    hexCountFor,
    // The writers a sheet cannot type in; each says why it refused.
    setLiege,
    hold,
    release,
    promoteVassal,
    foundSettlement,
    // The month: the ledger with its unset lines worked out, the figures a
    // month opens on, and the press that runs it.
    ...monthSet.api({ workedLedger, domainMonth }),
    runMonth,
  };
});
