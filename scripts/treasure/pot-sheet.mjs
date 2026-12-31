/* global game, foundry, fromUuid, Hooks, ui */
/**
 * The pot's window: the stash a table turns over, and the Judge's staging room
 * for the same pile. One sheet serves every seat and re-renders whenever a Card
 * or the pile changes, so its part root scrolls and core restores the position
 * (`scrollable: [""]`).
 *
 * A player's view is built by `cardView`, which carries nothing the seat may
 * not be told; this file only words it. Every act a seat makes (turn a card,
 * take one) is a request to the relay (`pot-relay.mjs`), never a write.
 * Staging splits in two. The pile's owner writes the deal list and its choices
 * (mode, toggles, lair, style, arms, rows) directly, and presses Deal and Open
 * through the relay when it is not a Judge, since the cards a deal makes are the
 * Judge's to hold; its window draws no card, total, seed or struck mark. What
 * the pot holds (dropping cards, buckets, removing a card, Add a value) is a
 * Judge's direct write, refused to anyone else in `pot.mjs`.
 */
import { dealGroup } from "./printed-hoards.mjs";
import { pickOne } from "../lib/ask.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { actingActors } from "../lib/acting-actors.mjs";
import { providers } from "../lib/storage-read.mjs";
import { executeAsGM } from "../lib/sockets.mjs";
import { writeOnChange } from "../lib/press-safe-change.mjs";
import { BAND_COUNT, BUCKET, LANG, MODE, MODULE_ID, PHASE, POOL, POT_HANDLER, REFUSAL, TREASURE_TABLE_DOCS } from "./constants.mjs";
import { DEAL_LIST, DEAL_STYLE, DEAL_TOGGLE, apparentName, bucketCards, cardInPot, cardView, dealOf, haulOf, normalizeTruth, potCards, rowKey, seatCards, turnedOf, withBands } from "./pot-logic.mjs";
import { slowestSpeed, speedOfRank } from "./grab-pot.mjs";
import { TEXTURE, backArt, backDress, faceArt, faceDress, textureArt } from "./card-art.mjs";
import { canBrowseTables, dealLines, dealMessages, dealOptionsView, lairWarning, listDealt, monsterRows, planTableOpen, tableWaiting } from "./deal-logic.mjs";
import { armsSource, dealLettersIntoPot } from "./deal.mjs";
import { armsBandParts } from "./magic-deal-logic.mjs";
import { askDeal } from "./deal-board.mjs";
import { listXp } from "./deal-terms.mjs";
import { STYLE_TABLE, typesNear } from "./hoard-map.mjs";
import { TREASURE_DOC_ID } from "../lib/rules/table-ids.mjs";
import { keyboardTabs } from "../lib/tab-keys.mjs";
import { optTable } from "../lib/tables.mjs";
import { asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { hoardTypes, styleCite } from "./hoard.mjs";
import { treasureSets } from "./rules.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { gpText, stoneLabel } from "../lib/figure-text.mjs";
import { serialLane } from "../lib/lanes.mjs";
import {
  addDealHand, addDealMonster, addTruths, changeTruth, closePot, mayGrab, offerPot, openPot, partyFigures, potOf, potPartyId, removeDealRow, removeStaged, rosterParties, setDealMetInLair, setDealOption, setDealToggle, setMode, setPotParty, stepDealRow, truthsOfDrop, viewOf,
} from "./pot.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";
import { givesGoods, loadStones } from "./goods-logic.mjs";
import { askGoods } from "./goods-board.mjs";
import { givenInstead, facedWith } from "./find-logic.mjs";
import { askVersus } from "./versus-board.mjs";
import { tradeGoods } from "./trade-goods.mjs";

const { HandlebarsApplicationMixin, DocumentSheetV2, DialogV2 } = foundry.applications.api;
const loc = makeLoc(LANG);

/** @type {(said: {pool: string, label: string, gp: number}) => ReturnType<typeof normalizeTruth>} The card a value added by hand makes: one piece of goods where it is special treasure. */
const valueTruth = ({ pool, label, gp }) => normalizeTruth({ pool, label, valueGp: gp, ...(pool === POOL.special ? { goods: { name: label, count: 1, each6: 0, category: "" } } : {}) });

/** The classes every dialog this feature opens names: the module's own, and the scroll contract. */
const DIALOG_CLASSES = ["acks-ui", "acks", "acks-extras", "acks-extras-scroll", "acks-extras-treasure-dialog"];

/** A card's true name (the Judge's own view), or empty where no Card answers. */
const bucketNameOf = (view, id) => view.cards.find((c) => c.id === id)?.truth.label ?? "";

/** A card's weight in stone, in its sentence. */
const stoneText = (w6) => loc("card.weight", { n: stoneLabel(w6) });

/**
 * A refusal said to the seat that asked, or a Judge's warning that went
 * through. No answer is said nothing: `executeAsGM` has already told the seat
 * that no Judge is connected.
 */
export function report(result) {
  if (!result) return;
  if (!result.ok) notifyGuidance("warn", loc(`refuse.${result.reason ?? REFUSAL.failed}`));
  else if (result.warn) notifyGuidance("warn", loc("refuse.judgeGave"));
}

/** @type {(finder: import("./pot-logic.mjs").Finder|null) => string} Who found a card and where, in words. */
function foundWords(finder) {
  if (!finder?.at) return "";
  return finder.name ? loc("card.foundBy", { name: finder.name, at: finder.at }) : loc("card.foundAt", { at: finder.at });
}

/** What a Quick grab did: the pace the party now keeps, the cards that fit nobody and the members who took nothing. */
function reportGrab(result) {
  if (!result?.ok) return report(result);
  ui.notifications?.info(loc("grab.done", { n: result.placed, speed: result.speed ?? "—" }));
  if (result.leftover.length) notifyGuidance("warn", loc("grab.leftover", { names: result.leftover.map((l) => l.name).join(", ") }));
  if (result.excluded.length) {
    const who = result.excluded.map((e) => loc("grab.excluded", { name: e.name, why: loc(`grab.why.${e.why}`) })).join(", ");
    notifyGuidance("warn", loc("grab.takesNothing", { who }));
  }
}

/** @typedef {{uuid: string, name: string, mayTake: boolean, load6: number|null, capacity6: number|null}} Taker  A member a Take may go to. */

/** @typedef {import("./pot-logic.mjs").Truth} Truth */

/**
 * What each control of a Judge's card asks, and the change it then makes; null where the board was closed.
 * @type {Record<string, (truth: Truth) => Promise<((held: Truth) => Truth | null) | null>>}
 */
const SETTLES = {
  editGoods: async (truth) => {
    const said = truth.goods ? await askGoods(/** @type {import("./goods-logic.mjs").GoodsTruth} */ (truth)) : null;
    return said && ((held) => (held.goods ? { ...held, ...said } : null));
  },
  editVersus: async ({ versus }) => {
    const creature = versus ? await askVersus(versus) : null;
    return creature ? (held) => facedWith(held, creature) : null;
  },
  giveInstead: () => Promise.resolve(givenInstead),
};

/**
 * The words by the parts of a Judge's card that can be settled another way.
 * @param {{name: string, either: import("./find-logic.mjs").Either | null}} card
 * @returns {{versusLabel: string, eitherText: string, eitherLabel: string}}
 */
const settledWords = ({ name, either }) => ({
  versusLabel: loc("versus.edit", { name }),
  eitherText: either ? loc("either.offers", { what: either.label, gp: gpText(either.valueGp) }) : "",
  eitherLabel: either ? loc("either.give", { what: either.label, name }) : "",
});

/** The pot's window. Chosen per pot by `flags.core.sheetClass`; never the default sheet for a pile. */
export default class PotSheet extends RulesMixin(HandlebarsApplicationMixin(DocumentSheetV2)) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks", "acks-extras", "acks-extras-scroll", "acks-extras-treasure", "acks-extras-win--wide", "acks-extras-win--tall", "acks-extras-least--wide"],
    tag: "div",
    window: { icon: "fa-solid fa-gem", resizable: true },
    actions: {
      flip: PotSheet.#onFlip,
      take: PotSheet.#onTake,
      pickTaker: PotSheet.#onPickTaker,
      grab: PotSheet.#onGrab,
      setMode: PotSheet.#onSetMode,
      toggleDeal: PotSheet.#onToggleDeal,
      dealStep: PotSheet.#onDealStep,
      dealRemove: PotSheet.#onDealRemove,
      dealPicker: PotSheet.#onDealPicker,
      dealPick: PotSheet.#onDealPick,
      dealStyle: PotSheet.#onDealStyle,
      dealSpecial: PotSheet.#onDealSpecial,
      dealLair: PotSheet.#onDealLair,
      dealTables: PotSheet.#onDealTables,
      dealRun: rollAction(PotSheet.#onDealRun, (target) => target.dataset.board === "true"),
      dealConfirm: PotSheet.#onDealConfirm,
      dealCancel: PotSheet.#onDealCancel,
      openTable: PotSheet.#onOpen,
      offerConfirm: PotSheet.#onOfferConfirm,
      offerCancel: PotSheet.#onOfferCancel,
      tableDeal: PotSheet.#onTableDeal,
      closePot: PotSheet.#onClose,
      removeCard: PotSheet.#onRemove,
      addValue: PotSheet.#onAddValue,
      editGoods: PotSheet.#onSettle,
      editVersus: PotSheet.#onSettle,
      giveInstead: PotSheet.#onSettle,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/treasure/pot.hbs`, templates: ["templates/generic/tab-navigation.hbs"], scrollable: [".acks-extras-treasure__pot", ".acks-extras-treasure__deal", ".acks-extras-treasure__grid"] },
  };

  /** The pages of a pot being laid out: what lies in it, and the hoards to deal into it. */
  static TABS = {
    primary: {
      tabs: [
        { id: "pot", icon: "fa-solid fa-gem" },
        { id: "deal", icon: "fa-solid fa-dice" },
      ],
      initial: "pot",
      labelPrefix: "ACKS-TREASURE.tab",
    },
  };

  /** Card ids this window has already shown turned, so a render animates only a card that has just turned. */
  #shown = null;

  /** What a hand typed over the picker's worth fields; null reads the listed monsters' own experience and the imported ratio. */
  /** @type {{xp: number | null, ratio: number | null}} */
  #match = { xp: null, ratio: null };

  /** The figures the board answered, waiting on the lair warning a deal stopped at; null deals by the pot's own. */
  #edits = null;

  /** Whether the lair warning has been asked for by a Deal press and not yet answered; the warning shows only while this holds and the warning still stands. */
  #warned = false;

  /** Whether the next render should put focus on the warning's Deal anyway button, set by the Deal press that raised it. */
  #focusWarning = false;

  /** Whether a Deal is under way, so a second press while the first is rolling does nothing. A seat's deal of an offered pot holds it too. */
  #dealing = false;

  /** Whether the Judge's Open has raised the lair warning its offer waits behind and not yet had an answer. */
  #offerWarned = false;

  /** Whether the next render should put focus on the offer warning's Open anyway button. */
  #focusOffer = false;

  /** The `userConnected` hook that re-draws a waiting panel when a Judge comes or goes. */
  #userHook = null;

  /** Whether the treasure-type picker is open. Window state: it is not stored and a re-render keeps it. */
  #picking = false;

  /**
   * The member a Take goes to, by actor uuid, once this seat has picked one. Window state: it is not stored.
   * @type {string|null}
   */
  #taker = null;

  /** @type {Map<string, string>} The trade goods' names by key, read for the Judge's tiles. */
  #tradeNames = new Map();

  /** The deal list's writes in the order they were pressed, so a second press reads the pot the first one wrote. */
  #writes = serialLane();

  /** Run a deal-list write after every write pressed before it has settled; a failed write does not stop the ones behind it. */
  #queue(write) {
    return this.#writes(write);
  }

  /** Resolves once every write pressed so far has settled, failed or not. */
  #writesSettled() {
    return this.#writes(() => {});
  }

  /** @override A pot is not a form: its seats act through buttons, so core's disabling of a non-owner's controls must not apply. */
  _toggleDisabled() {}

  /** @override */
  get title() {
    return this.document.name;
  }

  /**
   * What the seat is drawn for the pot's phase: `staging` is the Judge's room, `ownerStage` the owner's deal list and choices in place of the waiting panel.
   * A staging pot holds what the Judge sees, a seat is drawn it from a view with no card in it, and a pot offered to the table is a waiting panel.
   */
  #stages() {
    const isGM = game.user.isGM;
    const owner = this.document.isOwner;
    const waiting = tableWaiting(viewOf(this.document), { isGM, owner, seated: Boolean(this.document.testUserPermission(game.user, "LIMITED")) });
    const view = withBands(waiting.view);
    const { pot } = view;
    const staging = pot.phase === PHASE.staging && !waiting.stripped;
    const ownerStage = pot.phase === PHASE.staging && waiting.stripped && owner;
    return { isGM, owner, waiting, view, pot, staging, ownerStage };
  }

  /** The pot's window is a console: both stages draw the deal panel, which reads the hoard types and the arms source, so only they load the deal tables as the window draws. */
  _ruleSets() {
    const { staging, ownerStage } = this.#stages();
    return staging || ownerStage ? [treasureSets.deal] : [];
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { isGM, waiting, view, pot, staging, ownerStage } = this.#stages();
    const open = pot.phase === PHASE.open;
    // A player is shown found lots only; the Judge's tiles carry them all, an unfound one marked (`found`). Display-level: every seat can read every Card's flag.
    const seat = seatCards(view, { isGM }).map((c) => cardView(c, { isGM }));
    const table = seatCards(view).map((c) => cardView(c, { isGM: false }));
    const deal = staging ? dealOf(view) : null;
    const struck = new Set(deal ? [...deal.removed, ...deal.struck] : []);
    const seeds = [BUCKET.add, BUCKET.replace].flatMap((key) => bucketCards(view, key)).map((c) => cardView(c, { isGM: true }));
    const total = staging ? haulOf([...seat.filter((v) => !struck.has(v.id)), ...seeds.filter((v) => !deal.removed.includes(v.id))], { all: true }) : haulOf(table);
    const cite = loc("cite.haul");
    const { turned, count } = turnedOf(view);
    const held = potCards(view).length;

    context.isGM = isGM;
    // What staging holds is the Judge's, so an owner who is not a Judge closes an open pot only.
    context.canClose = this.document.isOwner && (isGM || open);
    Object.assign(context, { staging, ownerStage, stage: staging || ownerStage, tabs: this._prepareTabs("primary") });
    context.noJudge = ownerStage && !game.users.activeGM;
    context.ownerLine = ownerStage && listDealt(pot) ? loc(dealLines(pot.deal).length === 1 ? "owner.dealtOne" : "owner.dealt", { n: dealLines(pot.deal).length }) : "";
    context.open = open;
    context.totalText = loc("bar.gp", { gp: gpText(total.totalGp) });
    context.totalTip = total.parts.length
      ? loc("tip.haulParts", { parts: total.parts.map((p) => loc("tip.haulPart", { pool: loc(`pool.${p.poolKey}`), gp: gpText(p.gp) })).join(" · "), cite })
      : loc("tip.haulNone", { cite });
    context.foundText = staging ? loc("bar.staged", { n: held }) : loc(count === 1 ? "bar.foundOne" : "bar.found", { n: count });
    context.foundTip = loc("bar.turned", { turned, count }) + (isGM && !staging && held > count ? ` · ${loc("bar.unfound", { n: held - count })}` : "");
    context.bands = Array.from({ length: BAND_COUNT }, (_, rank) => ({ rank, name: loc(`band.${rank}`) }));
    const takenBy = new Map();
    for (const p of deal?.replace ?? []) for (const id of p.struck) takenBy.set(id, bucketNameOf(view, p.seedId));
    if (seat.some((v) => v.goods?.category)) this.#tradeNames = new Map(((await tradeGoods()?.goods()) ?? []).map(({ key, label }) => [key, label]));
    const party = open ? this.#partyContext(view) : null;
    const taker = party ? this.#takerOf(party) : null;
    context.cards = seat.map((v) => ({
      ...this.#cardContext(v, { open, staging, taker }),
      struck: struck.has(v.id),
      struckText: takenBy.has(v.id) ? loc("card.replacedBy", { name: takenBy.get(v.id) }) : loc("card.struck"),
    }));
    context.toggles = Object.values(DEAL_TOGGLE).map((key) => ({
      key,
      label: loc(`toggle.${key}`),
      hint: loc(`toggle.${key}Hint`),
      pressed: pot.deal.toggles[key],
    }));
    context.deal = (staging && isGM) || ownerStage ? this.#dealContext(pot) : null;
    context.waiting = waiting.waiting ? this.#waitingContext(waiting.count) : null;
    context.offer = (staging && isGM) || ownerStage ? this.#offerContext(pot) : null;
    context.party = party ? { ...party, members: party.members.map((m) => ({ ...m, picked: m === taker })) } : null;
    context.modeJudge = pot.mode === MODE.judge;
    context.modeTable = pot.mode === MODE.table;
    context.modeHint = loc(pot.mode === MODE.judge ? "judge.modeJudgeHint" : "judge.modeTableHint");
    context.buckets = [BUCKET.add, BUCKET.replace].map((key) => ({
      key,
      title: loc(`judge.bucket.${key}`),
      hint: loc(`judge.bucket.${key}Hint`),
      drop: loc("judge.bucket.drop"),
      rows: bucketCards(view, key).map((c) => {
        const v = cardView(c, { isGM: true });
        const row = { id: v.id, name: v.name, worthText: this.#worthText(v), removeLabel: loc("card.removeLabel", { name: v.name }) };
        const plan = key === BUCKET.replace ? deal?.replace.find((p) => p.seedId === v.id) : null;
        return plan ? { ...row, ...this.#takesText(view, plan) } : row;
      }),
    }));
    return context;
  }

  /**
   * The deal controls of the pile's owner as the template reads them: the list of hoards to
   * deal (the staged monster rows, then the by-hand rows), the picker of the
   * imported treasure types, the table style and the two toggles, each with the
   * provenance of its figure, and the lair warning while one stands. A monster
   * row with no letter is disabled, and its tooltip says so with the page
   * reference alone.
   */
  #dealContext(pot) {
    const { deal } = pot;
    const cite = loc("cite.deal");
    const rows = [
      ...deal.monsters.map((row) => {
        const title = row.letter ? loc("search.letter", { letter: row.letter }) : loc("deal.noLetter");
        const source = loc("deal.monster", { name: row.name, count: row.count });
        return {
          list: DEAL_LIST.monsters,
          key: rowKey(DEAL_LIST.monsters, row),
          monster: true,
          off: !row.letter,
          badge: row.letter ?? "–",
          title,
          source,
          sourceTip: loc("deal.tip.count", { count: row.count }),
          hoardsText: loc("deal.hoardCount", { n: row.hoards }),
          tip: row.letter ? loc("deal.tip.letter", { name: row.name, letter: row.letter, cite }) : loc("deal.tip.noLetter", { name: row.name, cite }),
          ...this.#rowLabels(`${title}, ${source}`),
        };
      }),
      ...deal.hand.map((row) => {
        const title = loc("search.letter", { letter: row.letter });
        const source = loc("judge.byHand");
        return {
          list: DEAL_LIST.hand,
          key: rowKey(DEAL_LIST.hand, row),
          monster: false,
          off: false,
          badge: row.letter,
          title,
          source,
          sourceTip: "",
          hoardsText: loc("deal.hoardCount", { n: row.hoards }),
          tip: loc("deal.tip.hand", { letter: row.letter, cite }),
          ...this.#rowLabels(`${title}, ${source}`),
        };
      }),
    ];
    const lines = dealLines(deal);
    const types = hoardTypes(deal.style);
    const listed = new Set(deal.hand.map((h) => h.letter));
    const pickCite = styleCite(deal.style) ?? cite;
    const options = dealOptionsView({ deal, styleKeys: DEAL_STYLE, styleCite, arms: armsSource(), loc, canBrowse: canBrowseTables(game.user) });
    const standing = this.#warned && Boolean(lairWarning({ letters: lines, metInLair: deal.metInLair }));
    return {
      rows,
      hoardsText: loc(lines.length === 1 ? "deal.hoardsTotalOne" : "deal.hoardsTotal", { n: lines.length }),
      hoardsTip: loc("deal.tip.total", { monsters: lines.filter((l) => l.name !== null).length, hand: lines.filter((l) => l.name === null).length, cite }),
      types: types.map((letter) => ({ letter, listed: listed.has(letter), label: loc("deal.pickLabel", { letter }), tip: loc("deal.tip.pick", { letter, cite: pickCite }) })),
      picking: this.#picking && types.length > 0,
      canAdd: types.length > 0,
      match: this.#picking ? this.#matchContext(deal) : null,
      addTip: types.length ? "" : cite,
      runText: lines.length ? loc(lines.length === 1 ? "deal.runOne" : "deal.runN", { n: lines.length }) : loc("deal.run"),
      ...options,
      board: game.user.isGM && !pot.offered && lines.length > 0,
      dealTip: loc("deal.tip.deal"),
      warning: standing ? { body: loc("deal.warn.body", { toggle: loc("deal.lair") }), tip: cite } : null,
    };
  }

  /**
   * The picker's worth fields: the listed monsters' experience, the gold each
   * point of it asks for, and the type of each category whose average comes
   * nearest their product (JJ 124). With no ratio nothing is matched.
   */
  #matchContext(deal) {
    const xp = this.#match.xp ?? listXp(deal.monsters, (id) => game.actors.get(id)?.system.details?.xp);
    const ratio = this.#match.ratio ?? optTable("stocking", "figures")?.gpPerXp ?? null;
    const aim = xp > 0 && ratio > 0 ? xp * ratio : null;
    const near = aim === null ? [] : typesNear(optTable(TREASURE_DOC_ID, STYLE_TABLE[deal.style]), aim);
    return {
      xp,
      ratio: ratio ?? "",
      cite: loc("cite.match"),
      aimText: aim === null ? "" : loc("match.aim", { gp: gpText(aim) }),
      types: near.map((type) => ({ letter: type.letter, label: loc("match.type", { ...type, gp: gpText(type.gp) }) })),
    };
  }

  /** A worth field changed: a figure of zero or more is held for this window, a cleared one goes back to its own. */
  #setMatch(key, value) {
    const n = Number(value);
    this.#match[key] = value.trim() && n >= 0 ? n : null;
    void this.render();
  }

  /**
   * The waiting panel a seat is shown for an offered pot: a caption, the press
   * worded with the number of hoards only, and, while no Judge is connected,
   * the press disabled and the line that says why. Nothing here names a letter
   * or a monster.
   */
  #waitingContext(count) {
    return {
      caption: loc("table.waiting"),
      runText: loc(count === 1 ? "deal.runOne" : "deal.runN", { n: count }),
      tip: loc("table.tip"),
      noGm: !game.users.activeGM,
    };
  }

  /**
   * What the Judge's Open does on this pot, as the rail words it: whether it
   * offers the pot to the table (`planTableOpen`), a note while the pot stands
   * offered, and the lair warning the offer waits behind while one stands.
   */
  #offerContext(pot) {
    const plan = planTableOpen(pot);
    const cite = loc("cite.deal");
    return {
      offers: plan.action === "warn" || plan.action === "offer",
      offered: pot.offered,
      openTip: plan.action === "open" ? "" : loc("table.openTip"),
      warning: this.#offerWarned && plan.action === "warn" ? { body: loc("deal.warn.body", { toggle: loc("deal.lair") }), tip: cite } : null,
    };
  }

  /** The three labels a deal-list row's buttons carry, each naming the row it acts on. */
  #rowLabels(what) {
    return { lessLabel: loc("deal.less", { what }), moreLabel: loc("deal.more", { what }), removeLabel: loc("deal.removeRow", { what }) };
  }

  /**
   * The party aside's "Party" row: a select of the roster's parties for a seat
   * that may update the pot, the chosen party's name as text for any other. The
   * empty option stands while no party is resolved. Null with no party listed.
   */
  #partyChoice() {
    const parties = rosterParties();
    if (!parties.length) return null;
    const chosen = potPartyId(this.document);
    const options = parties.map((p) => ({ id: p.id, uuid: p.uuid, name: p.name, selected: p.id === chosen }));
    return {
      canSet: this.document.canUserModify(game.user, "update"),
      unset: !chosen,
      options,
      name: options.find((o) => o.selected)?.name ?? "",
    };
  }

  /**
   * The party aside as the template reads it: each member's name, speed and
   * load with the provenance of both, the pace the party keeps now, and the
   * cards the last grab left that are still in the pot. A figure the roster or
   * the actor does not give is a dash, and its tooltip is the page reference
   * alone.
   */
  #partyContext(view) {
    const figures = partyFigures(this.document);
    const cite = loc("cite.pace");
    const members = (figures?.members ?? []).map((m) => {
      const speed = speedOfRank(figures.paceWith(m.id, 0));
      const stated = m.hasDocument && m.capacity6 !== null && m.load6 !== null;
      const note = !m.hasDocument ? loc("party.noGoods") : m.casualty ? loc("party.down") : "";
      return {
        name: m.name,
        uuid: m.uuid,
        load6: m.load6,
        capacity6: m.capacity6,
        mayTake: Boolean(m.uuid) && (game.user.isGM || docOf(m.ownerUuid)?.isOwner === true),
        drop: Boolean(m.uuid),
        counted: m.hasDocument && !m.casualty && speed !== null,
        speed,
        speedText: speed === null ? "—" : loc("party.speed", { n: speed }),
        speedTip: speed === null ? cite : loc("tip.memberSpeed", { name: m.name, n: speed, cite }),
        pct: stated && m.capacity6 > 0 ? Math.min(100, Math.round((m.load6 / m.capacity6) * 100)) : 0,
        over: stated && m.load6 > m.capacity6,
        loadText: stated ? loc("party.load", { load: stoneLabel(m.load6), cap: stoneLabel(m.capacity6), items: m.items ?? 0 }) : "—",
        loadTip: stated ? loc("tip.memberLoad", { name: m.name, load: stoneLabel(m.load6), cap: stoneLabel(m.capacity6), cite }) : cite,
        note,
      };
    });
    const pace = slowestSpeed(members.map((m) => (m.counted ? m.speed : null)));
    const left = (potOf(this.document).grab?.leftover ?? [])
      .map((l) => ({ l, card: cardInPot(view, l.cardId) }))
      .filter(({ card }) => card && card.face !== null && card.face !== undefined && !card.truth.claimedBy)
      .map(({ l, card }) => ({ name: apparentName(card.truth), code: l.code }));
    return {
      choice: this.#partyChoice(),
      members,
      canGrab: mayGrab(this.document, game.user),
      movesText: pace === null ? "—" : loc("party.speed", { n: pace }),
      movesTip: loc("tip.partyMoves", { cite }),
      leftover: left.length ? loc("party.leftover", { names: left.map((x) => x.name).join(", ") }) : "",
      leftoverTip: left.map((x) => loc("tip.leftoverPart", { name: x.name, why: loc(`grab.code.${x.code}`) })).join(" · "),
    };
  }

  /**
   * The member a Take goes to: the one picked, else the only one of the party this seat may give goods to.
   * @param {{members: Taker[]}} party
   * @returns {Taker|null}
   */
  #takerOf(party) {
    const mine = party.members.filter((m) => m.mayTake);
    return mine.find((m) => m.uuid === this.#taker) ?? (mine.length === 1 ? mine[0] : null);
  }

  /**
   * What a card's Take says: who it goes to and what they would then carry, or the plain word where nobody is picked.
   * @param {Taker|null} taker
   * @param {number|null} weight6
   */
  #takeWords(taker, weight6) {
    if (!taker) return { takeText: loc("card.take"), takeTip: "" };
    const { load6: held, capacity6: cap } = taker;
    return { takeText: loc("card.takes", { name: taker.name }), takeTip: held === null || cap === null ? "" : loc("tip.wouldCarry", { name: taker.name, load: stoneLabel(held + (weight6 ?? 0)), cap: stoneLabel(cap), cite: loc("cite.pace") }) };
  }

  /**
   * What a replace seed takes, worded for its bucket row: the lots by their
   * true names and how far they overshoot, with a tooltip of the figures. A seed
   * the lots cannot cover, or one stating no worth, takes none and says so. The
   * planner is the module's own procedure, so the tooltip names its parts and
   * cites no page.
   */
  #takesText(view, plan) {
    if (!plan.ok) {
      const figures = { worth: gpText(plan.worthGp), available: gpText(plan.availableGp) };
      return { takes: loc("bucket.takesShort", { short: gpText(plan.shortGp) }), takesTip: loc("tip.takesShort", figures) };
    }
    if (!plan.struck.length) return { takes: loc("bucket.takesNone"), takesTip: "" };
    const lots = plan.struck.map((id) => bucketNameOf(view, id)).join(", ");
    const figures = { worth: gpText(plan.worthGp), taken: gpText(plan.takenGp), over: gpText(plan.overGp) };
    return { takes: plan.overGp > 0 ? loc("bucket.takesOver", { lots, over: figures.over }) : loc("bucket.takes", { lots }), takesTip: loc("tip.takes", figures) };
  }

  #worthText(v) {
    return v.worthGp == null ? loc("card.worthUnknown") : loc("card.worth", { gp: gpText(v.worthGp) });
  }

  /** @type {(goods: import("./goods-logic.mjs").Goods | null) => string} The trade good a card's goods are, as the Judge's tile says it. */
  #goodsWords(goods) {
    if (!goods || !givesGoods({ goods })) return "";
    if (!goods.category) return loc("goods.noTrade");
    const good = this.#tradeNames.get(goods.category) ?? goods.category;
    return loc(loadStones(goods) > 0 ? "goods.load" : "goods.sells", { good });
  }

  /**
   * One card as the template reads it: the view, worded.
   * @param {ReturnType<typeof cardView>} v
   * @param {{open: boolean, staging: boolean, taker?: Taker|null}} seat
   */
  #cardContext(v, { open, staging, taker = null }) {
    const pool = v.look === "cursed" ? loc("card.cursed") : loc(`pool.${v.poolKey}`);
    const backPool = loc(`pool.${v.backKey}`);
    const bandName = loc(`band.${v.band}`);
    // The Judge's view alone carries the parts an arm ranked by; the same tooltip names them after the band, with the page that prints the procedure.
    const parts = v.armsParts ? armsBandParts(v.armsParts, { cite: loc("cite.arms"), loc, gp: gpText }) : "";
    return {
      ...v,
      tag: pool,
      band: v.band,
      bandPips: "◆".repeat(v.band + 1),
      bandName,
      bandTip: parts ? `${loc("tip.band", { band: bandName })} · ${parts}` : loc("tip.band", { band: bandName }),
      rolledText: v.rolledType ? loc("card.rolledType", { type: v.rolledType }) : "",
      // A player's tooltip names the displayed pool's page and nothing else, so no card can be told from another by it.
      tip: loc("tip.pool", { pool: backPool, cite: loc(`cite.${v.backKey}`) }),
      backTag: backPool,
      backLabel: loc(v.auraBack ? "card.backLabelAura" : "card.backLabel", { pool: backPool, band: bandName }),
      removeLabel: loc("card.removeLabel", { name: v.name }),
      worthText: this.#worthText(v),
      weightText: v.weight6 ? stoneText(v.weight6) : loc("card.weightless"),
      stateText: loc(v.up ? "card.stateUp" : "card.stateDown"),
      foundText: foundWords(v.finder),
      goodsText: this.#goodsWords(v.goods),
      goodsLabel: loc("goods.edit", { name: v.name }),
      ...settledWords(v),
      ...this.#takeWords(taker, v.weight6),
      canFlip: open && v.down && !v.claimed && v.found,
      canTake: open && v.up && !v.claimed,
      dragUuid: open && v.up && !v.claimed ? (this.document.cards.get(v.id)?.uuid ?? "") : "",
      staging,
      back: this.#withTextures(backDress(v), v.band, backArt(v)),
      face: this.#withTextures(faceDress(v), v.band, faceArt(v)),
    };
  }

  /**
   * A dress with the textures its layers paint: a layer the dress asks for is
   * rendered only where the reader finds a texture for it.
   */
  #withTextures(dress, band, art) {
    const foilKind = dress.foil === "magic" ? TEXTURE.foilMagic : TEXTURE.foil;
    return {
      ...dress,
      art,
      grimeTex: dress.grime ? textureArt(TEXTURE.grime, band) : null,
      foilTex: dress.foil ? textureArt(foilKind, band) : null,
      vignetteTex: dress.vignette ? textureArt(TEXTURE.vignette, band) : null,
    };
  }

  /** @override */
  _onFirstRender(context, options) {
    const rendered = super._onFirstRender(context, options);
    this.#userHook = Hooks.on("userConnected", () => {
      if (this.rendered) this.render();
    });
    return rendered;
  }

  /** @override */
  _onClose(options) {
    if (this.#userHook !== null) Hooks.off("userConnected", this.#userHook);
    this.#userHook = null;
    super._onClose(options);
  }

  /** @override */
  async _onRender(context, options) {
    await super._onRender(context, options);
    keyboardTabs(this.element);
    const first = this.#shown === null;
    const seen = new Set();
    for (const el of this.element.querySelectorAll("[data-up]")) {
      const id = el.closest("[data-card-id]")?.dataset.cardId;
      if (!id) continue;
      seen.add(id);
      if (!first && !this.#shown.has(id)) el.classList.add("is-turning");
    }
    this.#shown = seen;
    this.#bindDrops();
    this.#bindChoices();
    if (this.#focusWarning) {
      this.#focusWarning = false;
      this.element.querySelector("[data-deal-warning] [data-action='dealConfirm']")?.focus();
    }
    if (this.#focusOffer) {
      this.#focusOffer = false;
      this.element.querySelector("[data-offer-warning] [data-action='offerConfirm']")?.focus();
    }
  }

  /**
   * Bound once per window element: the arms column is written when its field
   * changes, since a pot is not a form and nothing else stores it. A change
   * made by pressing Deal is written after the press (`writeOnChange`), so the
   * re-render does not swallow Deal's click. The target is told by `matches`,
   * never by `instanceof`.
   */
  #bindChoices() {
    const root = this.element;
    if (root.dataset.choiceBound) return;
    root.dataset.choiceBound = "1";
    writeOnChange(root, (field) => {
      if (field?.matches?.("[data-pot-party]")) void setPotParty(this.document, field.value);
      else if (field.matches("[data-deal-match]")) this.#setMatch(field.dataset.dealMatch, field.value);
      else if (this.document.isOwner && field?.matches?.("[data-deal-arms]")) void setDealOption(this.document, "armsSetting", field.value);
    });
  }

  /**
   * Core's drag and drop, bound again to the nodes of each render; the
   * zone light's listeners sit once on the window element, so a re-render of
   * the part keeps them. A turned card is dragged as a Card; a member's zone
   * takes one (any seat, once the pot is open); the deal list takes a monster
   * for the pile's owner, and the Judge's other zones in staging take items.
   * Nodes are told by `closest`, never by `instanceof`.
   */
  #bindDrops() {
    const root = this.element;
    const ZONES = "[data-accept-drop], [data-member-drop]";
    this.#dragDrop ??= new foundry.applications.ux.DragDrop.implementation({
      dragSelector: "[data-drag-uuid]",
      dropSelector: ZONES,
      callbacks: {
        dragstart: (event) => {
          const el = event.target?.closest?.("[data-drag-uuid]");
          if (!el?.dataset.dragUuid || !event.dataTransfer) return;
          event.dataTransfer.setData("text/plain", JSON.stringify({ type: "Card", uuid: el.dataset.dragUuid }));
          event.dataTransfer.effectAllowed = "move";
        },
        drop: (event) => {
          this.#light(null);
          // Zones nest and a drop bubbles through each: only the innermost answers.
          const zone = event.target.closest?.(ZONES);
          if (!zone || zone !== event.currentTarget) return;
          if (zone.dataset.memberDrop) void this.#onMemberDrop(event, zone.dataset.actorUuid);
          else if (zone.dataset.acceptDrop === "deal" ? this.document.isOwner : game.user.isGM) void this.#onDrop(event, zone.dataset.acceptDrop);
        },
      },
    });
    this.#dragDrop.bind(root);
    if (root.dataset.dropBound) return;
    root.dataset.dropBound = "1";
    // A zone's own dragover handler (core's) accepts the drop; the root, which every dragover reaches, lights the zone under the pointer and puts the light out when the pointer is over none.
    root.addEventListener("dragover", (event) => this.#light(event.target.closest?.(ZONES) ?? null));
    root.addEventListener("dragleave", (event) => {
      if (!root.contains(event.relatedTarget)) this.#light(null);
    });
    root.addEventListener("dragend", () => this.#light(null));
  }

  /** Core's drag and drop wiring for the pot's cards and zones, built once and bound again after each render. */
  #dragDrop = null;

  /** The drop zone lit while a drag is over it. */
  #lit = null;

  /** Light `zone` and put out the one lit before it. */
  #light(zone) {
    if (zone === this.#lit) return;
    this.#lit?.classList.remove("is-dropping");
    this.#lit = zone;
    this.#lit?.classList.add("is-dropping");
  }

  /** A card dropped on a member's zone: ask the relay to put it on that member's actor. */
  async #onMemberDrop(event, actorUuid) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const card = data?.type === "Card" && data.uuid ? await fromUuid(data.uuid) : null;
    if (!card || card.parent?.id !== this.document.id) {
      notifyGuidance("warn", loc(`refuse.${REFUSAL.notInPot}`));
      return;
    }
    report(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "claim", cardId: card.id, actorUuid }));
  }

  /**
   * An actor dropped on the deal list's zone becomes a monster row, or raises the
   * hoards of the row that stands for it. A drop that is not a monster is said
   * not to be taken and adds nothing; a monster whose sheet states no treasure
   * type is listed disabled, as a selected token of that kind is.
   */
  async #onActorDrop(event) {
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const actor = data?.type === "Actor" && data.uuid ? await fromUuid(data.uuid) : null;
    if (actor?.type !== "monster") {
      notifyGuidance("warn", loc("deal.dropKind"));
      return;
    }
    for (const row of monsterRows([dealGroup(actor)])) await this.#queue(() => addDealMonster(this.document, row));
  }

  /** Items dropped on the pot become cards; on a bucket, seed cards of that bucket. Anything else is said not to be taken. */
  async #onDrop(event, zone) {
    if (zone === "deal") return this.#onActorDrop(event);
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const item = data?.type === "Item" && data.uuid ? await fromUuid(data.uuid) : null;
    if (!item) {
      notifyGuidance("warn", loc("refuse.dropKind"));
      return;
    }
    const bucket = zone === BUCKET.add || zone === BUCKET.replace ? zone : null;
    await addTruths(this.document, await truthsOfDrop(item), { bucket });
  }

  /* -------------------------------------------- */
  /*  Actions                                      */
  /* -------------------------------------------- */

  /** Ask the relay to turn a card. */
  static async #onFlip(_event, target) {
    report(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "flip", cardId: target.dataset.cardId }));
  }

  /** Pick an actor the seat may give goods to, then ask the relay to put the card on it. */
  static async #onTake(_event, target) {
    const actorUuid = this.#takerOf(this.#partyContext(viewOf(this.document)))?.uuid ?? (await this.#chooseActor());
    if (!actorUuid) return;
    report(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "claim", cardId: target.dataset.cardId, actorUuid }));
  }

  /**
   * Pick the member every Take goes to; pressing the picked one again asks each time instead.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onPickTaker(_event, target) {
    const { actorUuid } = target.dataset;
    this.#taker = this.#taker === actorUuid ? null : actorUuid;
    this.render();
  }

  /** Ask the relay to share what is turned across the party; it plans again on the Judge's client. */
  static async #onGrab() {
    reportGrab(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "grab" }));
  }

  /**
   * The actor a Take goes to. A seat that owns one candidate takes it without
   * a question; with several it is asked; a Judge is asked among every actor
   * that carries goods. Null when cancelled or when the seat owns none.
   */
  async #chooseActor() {
    const mine = actingActors();
    if (!mine.length) {
      notifyGuidance("warn", loc("refuse.noActor"));
      return null;
    }
    if (mine.length === 1 && !game.user.isGM) return mine[0].uuid;
    return pickOne({
      title: loc("take.title"),
      icon: "fa-solid fa-hand",
      label: loc("take.to"),
      name: "actor",
      okLabel: loc("card.take"),
      classes: ["acks", "acks-extras-scroll", "acks-extras-treasure-dialog"],
      options: mine.map((a) => ({ value: a.uuid, label: a.name })),
    });
  }

  /** Owner of the pile: who rolls. */
  static async #onSetMode(_event, target) {
    await setMode(this.document, target.dataset.mode === MODE.table ? MODE.table : MODE.judge);
  }

  /** Owner of the pile: set or clear one deal toggle on the staged pot. */
  static async #onToggleDeal(_event, target) {
    await setDealToggle(this.document, target.dataset.toggle, target.getAttribute("aria-pressed") !== "true");
  }

  /** Owner of the pile: raise or lower one deal-list row's hoards by the step its button carries; a step down from one removes the row. */
  static #onDealStep(_event, target) {
    return this.#queue(() => stepDealRow(this.document, target.dataset.list, target.dataset.key, Number(target.dataset.step)));
  }

  /** Owner of the pile: remove one deal-list row. */
  static #onDealRemove(_event, target) {
    return this.#queue(() => removeDealRow(this.document, target.dataset.list, target.dataset.key));
  }

  /** Owner of the pile: open or close the treasure-type picker. */
  static #onDealPicker() {
    this.#picking = !this.#picking;
    this.render();
  }

  /** Owner of the pile: add one by-hand hoard of the picked treasure type. */
  static #onDealPick(_event, target) {
    return this.#queue(() => addDealHand(this.document, target.dataset.letter));
  }

  /** Owner of the pile: pick the table style a Deal rolls on. */
  static async #onDealStyle(_event, target) {
    await setDealOption(this.document, "style", target.dataset.style);
  }

  /** Owner of the pile: set or clear the special treasure choice. */
  static async #onDealSpecial(_event, target) {
    await setDealOption(this.document, "special", target.getAttribute("aria-pressed") !== "true");
  }

  /** Owner of the pile: set or clear "Met in their lair". Any warning shown is dropped, since the answer to it changed. */
  static async #onDealLair(_event, target) {
    this.#warned = false;
    this.#offerWarned = false;
    await setDealMetInLair(this.document, target.getAttribute("aria-pressed") !== "true");
    this.render();
  }

  /** A seat with the permission to modify world settings: open the rules compendium on the treasure tables the deal reads. */
  static async #onDealTables() {
    if (!canBrowseTables(game.user)) return;
    await globalThis.acksExtras?.location?.openRulesTables?.([...TREASURE_TABLE_DOCS]);
  }

  /**
   * Deal. A Judge is shown the lair warning, in place of the deal, while one
   * stands; any other owner asks the relay. A Judge's right click opens the
   * hoards' figures first, and deals by them unless it was closed or saved.
   */
  static async #onDealRun(event) {
    this.#edits = null;
    if (asksBoard(event)) {
      const { deal } = potOf(this.document);
      const edits = await askDeal(this.document, { style: deal.style, letters: dealLines(deal).map((line) => line.letter) });
      if (!edits) return;
      this.#edits = edits;
    }
    await this.#deal({ confirmed: false });
  }

  /** Judge: Deal anyway, from the lair warning. */
  static #onDealConfirm() {
    return this.#deal({ confirmed: true });
  }

  /** Judge: Cancel, from the lair warning. Nothing is dealt and nothing is said. */
  static #onDealCancel() {
    this.#warned = false;
    this.#edits = null;
    this.render();
  }

  /**
   * Deal the list's hoards into this pot, each letter once per hoard. Unless
   * confirmed, a standing lair warning is raised in the rail and nothing is dealt;
   * confirmed, the deal runs without asking. What the Judge is told comes from
   * `dealMessages`, one notification each. A second press while a deal runs does
   * nothing.
   */
  async #deal({ confirmed }) {
    if (this.#dealing) return;
    this.#dealing = true;
    try {
      await this.#writesSettled();
      if (!game.user.isGM) return await this.#ownerDeal();
      const { deal } = potOf(this.document);
      const letters = dealLines(deal).map((line) => line.letter);
      const offered = potOf(this.document);
      // A lair the Judge confirmed at the offer is not asked again.
      const settled = confirmed || (offered.offered && offered.offeredLair);
      if (!settled && lairWarning({ letters, metInLair: deal.metInLair })) {
        this.#warned = true;
        this.#focusWarning = true;
        return;
      }
      this.#warned = false;
      // An offered pot is dealt the way a seat deals it: dealt, opened, and said under the Judge's name.
      if (offered.offered) {
        report(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "deal", lair: confirmed }));
        return;
      }
      const outcome = await dealLettersIntoPot(this.document, { letters, style: deal.style, special: deal.special, edits: this.#edits, confirmLair: confirmed ? () => true : undefined });
      this.#edits = null;
      // What was dealt is on the other page.
      this.tabGroups.primary = "pot";
      for (const m of dealMessages(outcome)) (m.fault ? notifyFault : notifyGuidance)(m.level, loc(m.key, m.args));
    } catch (error) {
      console.error(`${MODULE_ID} | treasure deal failed`, error);
      notifyFault("error", loc("deal.refuse.failed"));
    } finally {
      this.#dealing = false;
      this.render();
    }
  }

  /**
   * The pile's owner who is not a Judge: ask the Judge's client to deal the list
   * (a pot the Judge offered to the table is dealt and opened as a seat's deal is).
   * The relay refuses what the pot's lair choice does not allow, and answers
   * counts only.
   */
  async #ownerDeal() {
    const offered = potOf(this.document).offered;
    const result = await executeAsGM(POT_HANDLER, { potId: this.document.id, op: offered ? "deal" : "dealStaged" });
    report(result);
    if (result?.ok && result.rows === 0) notifyGuidance("warn", loc("owner.nothing"));
  }

  /** Open the staged pot to the table, or offer it when Table mode leaves its list for a seat to deal. */
  static #onOpen() {
    return this.#open({ confirmed: false });
  }

  /** Judge: Open anyway, from the lair warning an offer waits behind. */
  static #onOfferConfirm() {
    return this.#open({ confirmed: true });
  }

  /** Judge: Cancel, from the offer's lair warning. Nothing is offered and nothing is said. */
  static #onOfferCancel() {
    this.#offerWarned = false;
    this.render();
  }

  /**
   * What Open does (`planTableOpen`): offer the pot while a lair warning that
   * stands is settled first, or open it as it always has. An offered pot is
   * not offered again.
   */
  async #open({ confirmed }) {
    await this.#writesSettled();
    if (!game.user.isGM) {
      report(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "openStaged" }));
      return;
    }
    const plan = planTableOpen(potOf(this.document), { confirmed });
    if (plan.action === "warn") {
      this.#offerWarned = true;
      this.#focusOffer = true;
      this.render();
      return;
    }
    this.#offerWarned = false;
    if (plan.action === "offered") return;
    const result = plan.action === "offer" ? await offerPot(this.document, { lair: plan.lair }) : await openPot(this.document);
    if (!result.ok) notifyGuidance("warn", loc(`refuse.${result.reason}`));
    else if (plan.action === "offer") this.render();
  }

  /** A seat: deal the pot the Judge offered. The press runs on the Judge's client through the relay, which reads this seat's level on the pile when it arrives. */
  static async #onTableDeal() {
    if (this.#dealing) return;
    this.#dealing = true;
    try {
      report(await executeAsGM(POT_HANDLER, { potId: this.document.id, op: "deal" }));
    } finally {
      this.#dealing = false;
      this.render();
    }
  }

  /** Judge: take a card out of the staged pot. */
  static async #onRemove(_event, target) {
    await removeStaged(this.document, target.dataset.cardId);
  }

  /** Judge: a value card by hand, a gem or a piece of jewelry or a special treasure worth some gp. */
  static async #onAddValue() {
    const esc = foundry.utils.escapeHTML;
    const pools = [POOL.gems, POOL.jewelry, POOL.special].map((p) => `<option value="${p}">${esc(loc(`pool.${p}`))}</option>`).join("");
    const got = await DialogV2.prompt({
      classes: DIALOG_CLASSES,
      window: { title: loc("value.title"), icon: "fa-solid fa-gem" },
      content: `<label>${esc(loc("value.pool"))} <select name="pool">${pools}</select></label>
        <label>${esc(loc("value.label"))} <input type="text" name="label"></label>
        <label>${esc(loc("value.gp"))} <input type="number" name="gp" min="0" step="any" value="0"></label>`,
      ok: {
        label: loc("value.add"),
        callback: (_event, button) => {
          const f = button.form.elements;
          return { pool: f.pool.value, label: f.label.value.trim(), gp: Number(f.gp.value) };
        },
      },
    });
    if (!got || !got.label || !(got.gp >= 0)) return;
    await addTruths(this.document, [valueTruth(got)]);
  }

  /**
   * Settle a card another way: its goods, its creature, or what it is given as.
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onSettle(_event, target) {
    const { action = "", cardId = "" } = target.dataset;
    /** @type {Cards.Stored} */
    const pile = this.document;
    const { truth } = viewOf(pile).cards.find((c) => c.id === cardId) ?? {};
    const change = truth && (await SETTLES[action]?.(truth));
    if (change) await changeTruth(pile, cardId, change);
  }

  /**
   * Close the pot, filing what is left at a place when one is chosen. The
   * places offered are the ones this seat owns; a Judge owns every one.
   */
  static async #onClose() {
    const places = providers().filter((p) => p.isOwner).map((p) => ({ value: p.uuid, label: p.name }));
    const place = await pickOne({
      title: loc("close.title"),
      icon: "fa-solid fa-box-archive",
      lead: loc("close.body"),
      label: loc("close.place"),
      name: "place",
      okLabel: loc("close.confirm"),
      classes: ["acks", "acks-extras-scroll", "acks-extras-treasure-dialog"],
      options: [{ value: "", label: loc("close.noPlace") }, ...places],
    });
    if (place === null) return;
    report(await closePot(this.document, { placeUuid: place || null }));
  }
}
