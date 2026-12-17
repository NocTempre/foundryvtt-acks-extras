/* global game, foundry, ui, ChatMessage, CONST, fromUuid */
/**
 * The Foundry half of a player's legacy: the
 * ledger kept on the PLAYER's User, a will kept on the character, the writes
 * that record into them, and the window that shows both.
 *
 * A ledger write follows Foundry's own permissions: a User writes its own flags
 * and a GM writes any, so the seat that owns the character may record the
 * reserve fund, strike an entry and start a character from it for the player
 * whose ledger it is. A heroic funeral and the settling of a will stay the
 * Judge's presses, since the printed procedure leaves each to the Judge
 * (RR ch. 6, Heroic Funeral and Inheritance). A will is the character's
 * owner's to write.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { getDoc, hasDoc } from "../lib/tables.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { classesSets } from "./rules.mjs";
import { gmIds, makeLoc } from "../lib/util.mjs";
import { spendGold } from "../henchmen/acks-adapter.mjs";
import { payIntoVault } from "../location/vault-sweep.mjs";
import { EXPERIENCE_DOC } from "./xp-bonus.mjs";
import { uncappedXp } from "./levelup.mjs";
import { LEGACY_KIND, legacyTotals, settleEstate, startingXp, xpForGp } from "./legacy-logic.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const classLoc = makeLoc(LANG_PREFIX);
/** This window's strings, under `ACKS-CLASSES.legacy.*`. */
const loc = (key, data) => classLoc(`legacy.${key}`, data);

/** User flag: `{entries: [{id, kind, gp, xp, actorUuid, actorName, note, at, claimedBy?}], starts: [...]}`. */
export const FLAG_LEGACY = "legacy";
/** Actor flag: the User id whose ledger this character belongs to, where no player owns it. */
export const FLAG_LEGACY_PLAYER = "legacyPlayer";
/** Actor flag: `{heirUuid, heirName, estateGp, note, settled?: {at, fee, net, heirName}}`. */
export const FLAG_WILL = "will";

/**
 * The imported percentages, each null until read from a book. Reads the
 * experience document, which is in hand inside the presses below and the Legacy
 * window (the `experience` set); the public export answers through `whenInHand`.
 */
export function legacyRates() {
  const t = hasDoc(EXPERIENCE_DOC) ? getDoc(EXPERIENCE_DOC)?.tables ?? {} : {};
  const pct = (v) => (Number.isFinite(v) ? v : null);
  return { reserve: pct(t.reserveRate), funeral: pct(t.funeralRate), bankFee: pct(t.bankFee) };
}

/**
 * The player whose ledger a character feeds: the one named on it (by whoever
 * owns the character), else the first non-GM owner, else null.
 */
export function playerOf(actor) {
  const named = game.users.get(actor?.getFlag?.(MODULE_ID, FLAG_LEGACY_PLAYER) ?? "");
  if (named) return named;
  return game.users.find((u) => !u.isGM && actor?.testUserPermission?.(u, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)) ?? null;
}

/**
 * Whether this seat may write `user`'s ledger on behalf of `actor`: it owns the
 * character and Foundry lets it update that User (the User itself, or a GM).
 */
const canLedger = (actor, user) => Boolean(user) && Boolean(actor?.isOwner) && user.canUserModify(game.user, "update");

/** A user's ledger, never null. */
export const ledgerOf = (user) => foundry.utils.deepClone(user?.getFlag(MODULE_ID, FLAG_LEGACY) ?? { entries: [], starts: [] });

/**
 * The `updateUser` answer: when a user's legacy ledger changed, re-render every
 * open character sheet whose player that user is, so the Class tab's Legacy
 * chip shows the fund the write left. The write lands on the User after the
 * coin that paid for it has already re-rendered the sheet, so the sheet reads
 * the new ledger only through this.
 * @param {User} user the updated user
 * @param {object} changes the update's diff
 */
export function rerenderLegacySheets(user, changes) {
  const flags = changes?.flags?.[MODULE_ID];
  if (!flags || !(FLAG_LEGACY in flags)) return;
  for (const app of foundry.applications.instances.values()) {
    const actor = app.rendered ? app.actor ?? app.document : null;
    if (actor?.documentName !== "Actor" || actor.type !== "character") continue;
    if (playerOf(actor)?.id === user?.id) app.render();
  }
}

const now = () => game.time?.worldTime ?? 0;

/** Each key's queue of writes. */
const writes = keyedLanes();

/**
 * Run `fn` after every earlier write under `key` has settled. Each write reads
 * the ledger (or the will) it changes and then writes it back; two clicks
 * close together must not both read the state before either wrote, or the
 * later write drops the earlier one's entry — or a will pays twice.
 */
function serial(key, fn) {
  return writes(key, fn);
}

/** Warn and answer null: the one shape of a refused legacy write. */
function refuse(key, data) {
  notifyGuidance("warn", loc(key, data));
  return null;
}

/** Whisper a line to the Judges and the player it concerns. */
function announce(user, content, actor = null) {
  void ChatMessage.create({
    content,
    speaker: actor ? ChatMessage.getSpeaker({ actor }) : undefined,
    whisper: [...new Set([...gmIds(), user?.id].filter(Boolean))],
  });
}

/**
 * Record gp spent for no tangible benefit (`kind` reserve) or on a heroic
 * funeral (`kind` funeral) against a character's player. With `pay`, the coin
 * leaves the character's purse first and nothing is recorded if it cannot.
 * An entry of the `experience` set: where the rates did not load it says one
 * line and records nothing.
 * @returns {Promise<object|null|undefined>} the entry, null when refused, undefined where the set did not load
 */
export const recordLegacy = classesSets.experience.command(async (actor, { kind, gp, note = "", pay = false } = {}) => {
  const user = playerOf(actor);
  const rate = kind === LEGACY_KIND.funeral ? legacyRates().funeral : legacyRates().reserve;
  const amount = Math.max(0, Math.floor(Number(gp) || 0));
  if (!user) return refuse("noPlayer", { name: actor.name });
  // Refused before any coin leaves the purse.
  if (!canLedger(actor, user)) return null;
  // Whether a death earns a funeral is left to the Judge (RR ch. 6, Heroic Funeral).
  if (kind === LEGACY_KIND.funeral && !game.user.isGM) return refuse("funeralJudge", { name: actor.name });
  if (rate == null || !amount) return null;
  return serial(user.id, async () => {
    if (pay && !(await spendGold(actor, amount, loc(kind === LEGACY_KIND.funeral ? "kind.funeral" : "kind.reserve"), { chat: false, gate: false }))) return null;
    const entry = {
      id: foundry.utils.randomID(),
      kind,
      gp: amount,
      xp: xpForGp(amount, rate),
      actorUuid: actor.uuid,
      actorName: actor.name,
      note: String(note ?? "").trim(),
      at: now(),
    };
    const ledger = ledgerOf(user);
    ledger.entries = [...(ledger.entries ?? []), entry];
    await user.setFlag(MODULE_ID, FLAG_LEGACY, ledger);
    announce(user, loc(kind === LEGACY_KIND.funeral ? "card.funeral" : "card.reserve", { name: actor.name, gp: amount, xp: entry.xp, player: user.name }), actor);
    return entry;
  });
});

/**
 * Strike one entry from a player's ledger. The strike writes only the User, so
 * it is the seat Foundry lets update that User: the player themself, or a GM.
 */
export async function deleteLegacyEntry(user, entryId) {
  if (!user?.canUserModify(game.user, "update")) return false;
  return serial(user.id, async () => {
    const ledger = ledgerOf(user);
    const before = ledger.entries?.length ?? 0;
    ledger.entries = (ledger.entries ?? []).filter((e) => e.id !== entryId);
    if (ledger.entries.length === before) return false;
    await user.setFlag(MODULE_ID, FLAG_LEGACY, ledger);
    return true;
  });
}

/**
 * Start `actor` from its player's legacy against `prior`, the character it
 * follows: its experience is raised to what the legacy grants and the
 * funerals it used are claimed. Refused, with nothing claimed, when the grant
 * would not raise it.
 * @returns {Promise<object|null>} the `startingXp` result, or null when refused
 */
export async function startFromLegacy(actor, prior) {
  if (!prior) return null;
  const user = playerOf(actor);
  if (!user) return refuse("noPlayer", { name: actor.name });
  if (!canLedger(actor, user)) return null;
  return serial(user.id, async () => {
    const ledger = ledgerOf(user);
    const result = startingXp(ledger, prior.system?.details?.xp?.value);
    const current = Number(actor.system?.details?.xp?.value) || 0;
    // Nothing to raise: refuse whole, so no funeral is claimed for a start that gave nothing.
    if (result.xp <= current) return refuse("nothingToGrant", { name: actor.name, xp: current, grant: result.xp });
    // A successor's starting experience is not an adventure's award, so the
    // one-level cap does not reach it; the level-up wizard climbs it.
    await actor.update({ "system.details.xp.value": result.xp }, uncappedXp());
    const claims = new Set(result.claims);
    ledger.entries = (ledger.entries ?? []).map((e) => (claims.has(e.id) ? { ...e, claimedBy: { uuid: actor.uuid, name: actor.name } } : e));
    ledger.starts = [...(ledger.starts ?? []), { actorUuid: actor.uuid, actorName: actor.name, priorName: prior.name, xp: result.xp, capped: result.capped, at: now() }];
    await user.setFlag(MODULE_ID, FLAG_LEGACY, ledger);
    announce(user, loc(result.capped ? "card.startCapped" : "card.start", { name: actor.name, xp: result.xp, prior: prior.name }), actor);
    return result;
  });
}

/** Name an heir and the estate a character's will leaves them. */
export async function saveWill(actor, { heirUuid = "", estateGp = 0, note = "" } = {}) {
  if (!actor?.isOwner) return false;
  const heir = heirUuid ? await fromUuid(heirUuid) : null;
  const will = {
    heirUuid: heir?.uuid ?? "",
    heirName: heir?.name ?? "",
    estateGp: Math.max(0, Math.floor(Number(estateGp) || 0)),
    note: String(note ?? "").trim(),
  };
  await actor.setFlag(MODULE_ID, FLAG_WILL, will);
  return true;
}

/**
 * Settle a will: the estate less the bank's charge is paid into the heir's
 * vault — the place their banked coin is kept — and the will is marked
 * settled so it cannot pay twice. The deceased's own belongings are not
 * touched.
 * Nothing loads for a seat that is not the Judge's.
 * @returns {Promise<object|null|undefined>} `{fee, net}`, null when refused, undefined where the experience set did not load
 */
export async function settleWill(actor) {
  // The Judge's press: the printed procedure names the Judge's permission (RR ch. 6, Inheritance).
  if (!game.user.isGM) return null;
  return settleWillHere(actor);
}

/** The settling itself: an entry of the `experience` set, outside the lane its writes share. */
const settleWillHere = classesSets.experience.command((actor) => {
  return serial(`will:${actor.uuid}`, async () => {
    const will = actor.getFlag(MODULE_ID, FLAG_WILL);
    const fee = legacyRates().bankFee;
    if (!will?.heirUuid || will.settled || fee == null) return null;
    const heir = await fromUuid(will.heirUuid);
    if (!heir) return refuse("heirGone", { name: will.heirName });
    const result = settleEstate(will.estateGp, fee);
    // Paid before the will is marked: a vault that cannot be made refuses the
    // settlement whole, so nothing is recorded as paid that was not.
    if (result.net > 0 && !(await payIntoVault(heir, result.net))) return refuse("noVault", { name: heir.name });
    await actor.setFlag(MODULE_ID, FLAG_WILL, { ...will, settled: { at: now(), ...result, heirName: heir.name } });
    announce(playerOf(heir) ?? playerOf(actor), loc("card.settled", { name: actor.name, heir: heir.name, net: result.net, fee: result.fee }), actor);
    return result;
  });
});

/** Open (or bring forward) the Legacy window for a character. */
export function openLegacy(actor) {
  const id = `acks-extras-legacy-${actor.id}`;
  const open = foundry.applications.instances.get(id);
  if (open) return open.bringToFront?.() ?? open.render({ force: true });
  return new LegacyApp({ actor, id }).render({ force: true });
}

/**
 * The Legacy window: the player's reserve fund and funerals, starting a
 * character from them, and the character's will. Buttons act; the inputs are
 * read at the moment a button is pressed.
 */
export class LegacyApp extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  /** The estate's fee reads the experience set; the ledger, the record form, the start and the will draw from stored data. */
  static RULE_PARTS = { estate: [classesSets.experience] };

  /** @param {{actor: Actor}} options */
  constructor({ actor, ...options } = {}) {
    super(options);
    this.actor = actor;
  }

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks", "acks-extras", "acks-extras-scroll", "acks-extras-legacy"],
    position: { width: 620, height: "auto" },
    window: { icon: "fa-solid fa-landmark", contentClasses: ["standard-form"], resizable: true },
    actions: {
      ...classesSets.experience.actions({ record: LegacyApp.#onRecord, settleWill: LegacyApp.#onSettleWill }),
      deleteEntry: LegacyApp.#onDeleteEntry,
      start: LegacyApp.#onStart,
      saveWill: LegacyApp.#onSaveWill,
      setPlayer: LegacyApp.#onSetPlayer,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/classes/legacy.hbs` },
    will: { template: `modules/${MODULE_ID}/templates/classes/legacy-will.hbs` },
    estate: { template: `modules/${MODULE_ID}/templates/classes/legacy-estate.hbs` },
  };

  /** @override */
  get title() {
    return loc("title", { name: this.actor.name });
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.actor;
    const isGM = game.user.isGM;
    const user = playerOf(actor);
    const ledger = ledgerOf(user);
    const totals = legacyTotals(ledger);
    const priors = user
      ? game.actors.filter((a) => a.type === "character" && a.id !== actor.id && a.testUserPermission(user, "OWNER"))
      : [];
    const will = actor.getFlag(MODULE_ID, FLAG_WILL) ?? {};
    // A GM names any non-GM user; an owner names one of the character's own owners.
    const namable = game.users.filter((u) => !u.isGM && (isGM || actor.testUserPermission(u, "OWNER")));
    return {
      ...context,
      isGM,
      canLedger: canLedger(actor, user),
      canName: Boolean(actor.isOwner),
      canWill: actor.isOwner,
      actorName: actor.name,
      player: user ? { id: user.id, name: user.name } : null,
      players: namable.map((u) => ({ id: u.id, name: u.name, selected: u.id === user?.id })),
      fund: totals.fund,
      funerals: totals.funerals,
      entries: [...(ledger.entries ?? [])].reverse().map((e) => ({
        ...e,
        kindLabel: loc(`kind.${e.kind}`),
        claimed: e.claimedBy?.name ?? "",
      })),
      starts: [...(ledger.starts ?? [])].reverse(),
      priors: priors.map((a) => {
        const s = startingXp(ledger, a.system?.details?.xp?.value);
        return { uuid: a.uuid, label: loc("priorOption", { name: a.name, xp: Number(a.system?.details?.xp?.value) || 0, grant: s.xp }) };
      }),
      heirs: game.actors
        .filter((a) => a.type === "character" && a.id !== actor.id)
        .map((a) => ({ uuid: a.uuid, name: a.name, selected: a.uuid === will.heirUuid })),
      will: { estateGp: will.estateGp ?? 0, note: will.note ?? "", heirName: will.heirName ?? "", settled: will.settled ?? null },
    };
  }

  /**
   * The estate's fee, once the experience document has settled; one that did not load says so where the hint would be.
   * @override
   * @param {string} partId
   * @param {{will: {estateGp: number, settled: object | null}, rulesUnloaded?: unknown[], rulesNotImported?: string}} context
   */
  _prepareRulesPart(partId, context) {
    if (partId !== "estate") return Promise.resolve(context);
    const rates = legacyRates();
    const { estateGp, settled } = context.will;
    return Promise.resolve({
      ...context,
      partNotImported: context.rulesUnloaded?.length ? context.rulesNotImported : "",
      settle: rates.bankFee == null || settled ? null : settleEstate(estateGp, rates.bankFee),
    });
  }

  /** The value of the named control inside the pressed button's section. */
  #read(target, name) {
    const scope = target.closest("[data-legacy-section]") ?? this.element;
    const el = scope.querySelector(`[name="${name}"]`);
    if (!el) return null;
    return el.type === "checkbox" ? el.checked : el.value;
  }

  static async #onRecord(_event, target) {
    const kind = target.dataset.kind;
    const entry = await recordLegacy(this.actor, {
      kind,
      gp: this.#read(target, "gp"),
      note: this.#read(target, "note"),
      pay: this.#read(target, "pay"),
    });
    if (entry) this.render();
  }

  static async #onDeleteEntry(_event, target) {
    if (await deleteLegacyEntry(playerOf(this.actor), target.dataset.entryId)) this.render();
  }

  static async #onStart(_event, target) {
    const prior = await fromUuid(this.#read(target, "prior") ?? "");
    if (await startFromLegacy(this.actor, prior)) this.render();
  }

  static async #onSaveWill(_event, target) {
    const ok = await saveWill(this.actor, {
      heirUuid: this.#read(target, "heir"),
      estateGp: this.#read(target, "estate"),
      note: this.#read(target, "willNote"),
    });
    if (ok) this.render();
  }

  static async #onSettleWill() {
    if (await settleWill(this.actor)) this.render();
  }

  static async #onSetPlayer(_event, target) {
    const id = this.#read(target, "player");
    if (!this.actor.isOwner || !id) return;
    await this.actor.setFlag(MODULE_ID, FLAG_LEGACY_PLAYER, id);
    this.render();
  }
}
