// @ts-check
/* global game, CONFIG */
/**
 * What a hiring board draws: a row for each kind and a button for each search,
 * with what the button stands at and why it is grey. It reads the place and
 * writes nothing; the window (`board-window.mjs`) holds the presses.
 */
import { CLASS_TYPE } from "../../classes/constants.mjs";
import { reasonShown } from "../../lib/greyed.mjs";
import { ownPicture } from "../../lib/scene-art.mjs";
import { libraryRows } from "../../lib/library.mjs";
import { optTable } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { monthsToDays, secondsPerDay, secondsPerWeek } from "../../lib/world-time.mjs";
import { RARITY_TIERS } from "../config.mjs";
import { boardAt, boardName, mayUse, playerOf, reachOf, searchesOf } from "../engine/boards.mjs";
import { artOfKind, familyOf, isFamily } from "../kind-art.mjs";
import { henchmanLevels, offerableClasses, shownSearchFee } from "../rules/availability.mjs";
import { printedRanks, refusalOf } from "../rules/board-reach.mjs";
import { classOffer, localOffers, offerOf } from "../rules/offers.mjs";
import { awaitsThrow, beganAt, boardOf, countHere, paidUntil, payerOf, searchKey } from "../rules/searches.mjs";
import { specLabel, troopLabel } from "../spec-label.mjs";
import { now } from "../time.mjs";

/** @typedef {import("../engine/boards.mjs").Place} Place */
/** @typedef {import("../engine/boards.mjs").Board} Board */
/** @typedef {import("../engine/boards.mjs").Posting} Posting */
/** @typedef {import("../rules/searches.mjs").Spec} Spec */
/** @typedef {{key: string, label: string, aria: string, on: boolean, ending: boolean, waiting: boolean, month: boolean, shared: boolean, off: boolean, why: string, tip: string}} Button */
/** @typedef {{name: string, uuid?: string, art?: object | null, img?: string, caption: string, lit: boolean, buttons: Button[], prof?: object}} Row */

const LANG_PREFIX = "ACKS-HENCHMEN.board";
const loc = makeLoc(LANG_PREFIX);
const rarityName = (/** @type {string | null} */ tier) => (tier ? game.i18n.localize(`ACKS-HENCHMEN.rarity.${tier}`) : "");

/** What a class's row says of how rare it is here. */
function rarityLine(/** @type {ReturnType<typeof classOffer>} */ { seenOff, seen, book }) {
  if (seenOff) return loc("state.off");
  return seen === book ? rarityName(seen) : loc("rarityHere", { rarity: rarityName(seen) });
}

/** A class's name as two spellings of it compare. */
export const folded = (/** @type {string} */ name) => name.trim().toLowerCase();

/** How many ranks a class proficiency's row has buttons for, and a general one's with no rarities imported: this picker's own limit. */
const MOST_RANKS = 3;

/** One draw of one board: what stands on it, and each button's search by its key. */
export class BoardView {
  /** @type {Map<string, Spec>} */
  specs = new Map();

  /**
   * @param {Place} place
   * @param {string} id
   */
  constructor(place, id) {
    this.place = place;
    this.board = boardAt(place, id);
    this.market = place.system.market;
    this.judge = game.user.isGM;
    this.may = mayUse(this.board);
    this.reach = reachOf(place, this.board);
    /** @type {Map<string, Posting>} */
    this.mine = new Map(searchesOf(place, id).map((one) => [searchKey(one.spec), one]));
    this.time = now();
    this.fee = shownSearchFee(this.reach.marketClass);
  }

  /** The board that pays for a search this one shares, null where none does. */
  payer(/** @type {Spec} */ spec, commissioned = this.board.waits) {
    const paying = payerOf(/** @type {Posting[]} */ (this.place.system.postings), { spec, commissioned });
    const id = paying ? boardOf(paying, playerOf) : "";
    return id && id !== this.board.id ? boardName(boardAt(this.place, id)) : "";
  }

  /** Whole days from now, at least one. */
  days(/** @type {number} */ until) {
    return String(Math.max(1, Math.ceil((until - this.time) / secondsPerDay())));
  }

  /**
   * What a standing search is doing, in a few words.
   * @param {Posting} one
   */
  stand(one) {
    if (one.status === "waiting") return loc("state.waiting", { name: this.payer(one.spec, one.commissioned) || loc("state.nobody") });
    if (one.ending) return loc("state.ending", { n: this.days(paidUntil(one, secondsPerWeek())) });
    const began = beganAt(one);
    const month = monthsToDays(1);
    if (awaitsThrow(one) && month !== null) return loc("state.month", { n: this.days(began + month * secondsPerDay()) });
    return loc("state.week", { n: String(Math.max(1, one.feesPaid.length)) });
  }

  /** The rule against a search here, or null. */
  refusal(/** @type {Spec} */ spec) {
    return refusalOf(spec, this.reach);
  }

  /**
   * One button.
   * @param {Spec} spec
   * @param {string} label
   * @returns {Button}
   */
  button(spec, label) {
    const key = searchKey(spec);
    this.specs.set(key, spec);
    const name = specLabel(spec, this.market);
    const mine = this.mine.get(key);
    const covered = spec.kind === "henchman" && !spec.general && this.mine.has("henchman:*") && !mine;
    const refused = this.refusal(spec);
    const shared = mine ? "" : this.payer(spec);
    const waiting = mine?.status === "waiting";
    const off = !mine && (Boolean(refused) || covered || !this.may);
    return {
      key, label, aria: label === name ? name : `${name}: ${label}`,
      on: Boolean(mine) && !waiting, waiting, off, ending: Boolean(mine?.ending), month: mine !== undefined && !waiting && awaitsThrow(mine),
      shared: !off && shared !== "", why: refused?.why ?? "",
      tip: [this.tip({ name, mine, covered, refused, shared }), this.secret(spec)].filter(Boolean).join(" "),
    };
  }

  /**
   * What a button says on hover: what a press does, or why it does nothing.
   * @param {{name: string, mine: Posting | undefined, covered: boolean, refused: import("../rules/board-reach.mjs").Refusal | null, shared: string}} it
   */
  tip({ name, mine, covered, refused, shared }) {
    if (mine?.status === "waiting") return loc("tip.waiting", { name, board: this.payer(mine.spec, mine.commissioned) || loc("state.nobody") });
    if (mine) return loc(mine.ending ? "tip.ending" : "tip.on", { name, state: this.stand(mine), gp: String(paidGp(mine)) });
    if (refused) return reasonShown(loc(`why.${refused.why}`, { cap: String(refused.cap ?? "") }));
    if (covered) return loc("why.covered");
    if (!this.may) return loc("why.notYours");
    if (shared) return loc("tip.shared", { board: shared });
    if (!this.board.hirerUuid && !this.judge) return loc("why.noHirer");
    return loc("tip.off", { name, fee: this.fee });
  }

  /** What only the Judge reads of a search the place keeps something hidden about. */
  secret(/** @type {Spec} */ spec) {
    if (!this.judge) return "";
    if (offerOf(this.market, searchKey(spec)).hidden && offerOf(this.market, searchKey(spec)).off) return loc("secret.off");
    const { hidden, off, changed, rarity } = classOffer(this.market, spec.classKey ?? "", true);
    if (!spec.classKey || !hidden || !changed) return "";
    return off ? loc("secret.off") : loc("secret.rarity", { rarity: rarityName(rarity) });
  }

  /**
   * One row. Its caption is `plain`, then what its searches do, who else makes one, or why none can be made.
   * @param {Omit<Row, "caption" | "lit"> & {plain: string}} row
   * @returns {Row}
   */
  row({ plain, ...row }) {
    const standing = row.buttons.flatMap(({ key }) => this.mine.get(key) ?? []);
    const shared = row.buttons.find((one) => one.shared);
    const state = [...new Set(standing.map((one) => this.stand(one)))].join(" · ");
    const sought = shared && standing.length === 0 ? this.specs.get(shared.key) : null;
    const other = sought ? loc("state.other", { name: this.payer(sought) }) : "";
    const why = row.buttons[0]?.why ?? "";
    const none = why && !plain.includes(loc("state.off")) && row.buttons.every((one) => one.why && !one.on && !one.waiting) ? loc(`grey.${why}`) : "";
    return { ...row, caption: [plain, state || other || none].filter(Boolean).join(" · ") || loc("state.none"), lit: standing.length > 0 };
  }

  /** The rows of the Henchmen page: whoever is in town, and each class. */
  henchmen(/** @type {import("../../lib/library.mjs").RedrawTarget} */ redraw) {
    const levels = henchmanLevels();
    const everyone = this.row({
      name: loc("everyKind"), art: artOfKind("everyone"), plain: "",
      buttons: [this.button({ kind: "henchman", general: true }, loc("any")), ...levels.map((level) => this.button({ kind: "henchman", level }, ordinal(level)))],
    });
    const variant = [this.market.classRarityTableId, "default"].find(Boolean);
    const dropped = (this.market.rarityOverrides ?? []).map((row) => row.classKey);
    const rank = (/** @type {string | null} */ tier) => (tier ? RARITY_TIERS.indexOf(tier) : RARITY_TIERS.length);
    const classes = [...new Set([...offerableClasses(variant), ...dropped])].filter(Boolean)
      .map((name) => ({ name, offer: classOffer(this.market, name, this.judge) }))
      // A class only this place has is the Judge's until it is shown.
      .filter(({ offer }) => offer.seen !== null || offer.seenOff)
      .sort((a, b) => rank(a.offer.seen) - rank(b.offer.seen) || a.name.localeCompare(b.name));
    const docs = classRows(redraw);
    return {
      everyone,
      classes: classes.map(({ name, offer }) => {
        const doc = docs.get(folded(name));
        const spec = { kind: "henchmanByClass", classKey: name };
        return this.row({
          name, uuid: doc?.uuid ?? "", ...(doc?.img ? { img: doc.img } : { art: artOfKind("level") }),
          plain: rarityLine(offer),
          buttons: [this.button(spec, loc("any")), ...levels.filter((level) => level > 0).map((level) => this.button({ ...spec, level }, ordinal(level)))],
        });
      }),
    };
  }

  /** The proficiencies this board lists, general ones and those of a class. */
  proficiencies() {
    const general = printedRanks() || MOST_RANKS;
    const rows = this.board.profs.map((prof) => ({
      ofClass: prof.ofClass,
      ...this.row({
        name: prof.name, uuid: prof.uuid, art: artOfKind("proficiency"), prof, plain: "",
        buttons: Array.from({ length: prof.ofClass ? MOST_RANKS : general }, (_, at) => at + 1).map((rank) => this.button({
          kind: prof.ofClass ? "henchmanByClassProficiency" : "henchmanByProficiency", proficiencyName: prof.name, proficiencyRanks: rank,
          ...(prof.ofClass ? { classKey: prof.classKey } : {}),
        }, String(rank))),
      }),
    }));
    return { general: rows.filter((row) => !row.ofClass), ofClass: rows.filter((row) => row.ofClass) };
  }

  /** Kinds found only here; a hidden one is on the Judge's boards alone. */
  local(/** @type {"mercenary" | "specialist"} */ kind) {
    return localOffers(this.market, kind).filter((one) => this.judge || !one.hidden).map((one) => this.row({
      name: one.name, uuid: one.uuid, art: artOfKind("local"), plain: loc(one.hidden ? "state.hidden" : "state.onlyHere", { place: this.place.name }),
      buttons: [this.button({ kind, localId: one.id }, loc("wanted"))],
    }));
  }

  /** The troops. */
  mercenaries() {
    const types = /** @type {{rows?: {type: string}[]} | null} */ (optTable("availability", "mercenaryAvailability"))?.rows ?? [];
    return [...types.map(({ type }) => this.row({
      name: troopLabel(type, this.market), art: artOfKind(type), plain: "", buttons: [this.button({ kind: "mercenary", troopType: type }, loc("wanted"))],
    })), ...this.local("mercenary")];
  }

  /** The specialists, the kinds of one trade on one row. */
  specialists() {
    const types = (/** @type {{rows?: {type: string}[]} | null} */ (optTable("availability", "specialistAvailability"))?.rows ?? []).map((row) => row.type);
    const rows = [...new Set(types.map(familyOf))].map((family) => this.row({
      name: isFamily(family) ? loc(`family.${family}`) : game.i18n.localize(`ACKS-HENCHMEN.specialist.${family}`), art: artOfKind(family), plain: "",
      buttons: types.filter((type) => familyOf(type) === family)
        .map((type) => this.button({ kind: "specialist", specialistType: type }, isFamily(family) ? loc(`short.${type}`) : loc("wanted"))),
    }));
    return [...rows, ...this.local("specialist")].sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Every standing search, for the Wanted page: what it has cost and who it reaches, this board's count apart from the town's.
   * @param {import("../../lib/library.mjs").RedrawTarget} redraw
   */
  wanted(redraw) {
    const docs = classRows(redraw);
    const own = (/** @type {string} */ uuid) => uuid === this.board.hirerUuid;
    return [...this.mine].map(([key, one]) => {
      this.specs.set(key, one.spec);
      const { town, party } = countHere(this.place.system.candidates, key, own, !awaitsThrow(one));
      const { kind, specialistType = "", troopType = "", classKey = "", general } = one.spec;
      const art = artOfKind(general ? "everyone" : troopType || familyOf(specialistType) || (kind.includes("Proficiency") ? "proficiency" : "level"));
      return {
        key, id: one.id, name: specLabel(one.spec, this.market), art, img: kind === "henchmanByClass" ? (docs.get(folded(classKey))?.img ?? "") : "", waiting: one.status === "waiting", ending: Boolean(one.ending),
        caption: [this.stand(one), loc("soFar", { gp: String(paidGp(one)) })].join(" · "),
        party: loc("party", { n: String(party) }), town: loc("town", { n: String(town) }),
        may: this.may, secret: this.secret(one.spec),
      };
    });
  }
}

/** What a search has cost so far. */
export const paidGp = (/** @type {{feesPaid: {gp: number}[]}} */ { feesPaid }) => feesPaid.reduce((sum, { gp }) => sum + gp, 0);

/** A level as a button says it. */
export const ordinal = (/** @type {number} */ level) => (level === 0 ? "0" : loc(`ordinal.${/** @type {"one" | "two" | "few" | "other"} */ (new Intl.PluralRules("en", { type: "ordinal" }).select(level))}`, { n: String(level) }));

/**
 * The class documents, the world's own first, by name.
 * @param {import("../../lib/library.mjs").RedrawTarget} redraw
 * @returns {Map<string, {uuid: string, name: string, img: string}>}
 */
export function classRows(redraw) {
  const rows = libraryRows("Item", (row) => row.type === CLASS_TYPE, { redraw });
  return new Map(rows.toReversed().map(({ uuid, name = "", img }) => [folded(name), { uuid: uuid ?? "", name, img: ownPicture({ img: img ?? "", type: CLASS_TYPE, constructor: CONFIG.Item.documentClass }) }]));
}
