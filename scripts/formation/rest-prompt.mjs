/* global game, foundry, ui, Hooks */
/**
 * The dungeon's rest prompt (RR p. 271): when a party standing in a delve has
 * spent the rest interval, every seat that owns a member who takes part is
 * asked, on its own client, to lock Rest for its own members, and every Judge
 * is asked for all of them.
 *
 * Nothing is sent to open it. Each client derives the prompt from the clock it
 * already reads (`evaluateRestPrompts`), so a seat that joins late or reloads
 * finds it too. A prompt belongs to one interval (`restPromptKey`) and is shown
 * once for it on a client; a seat that answered or closed it is not asked again
 * for that interval, which a user flag remembers across a reload. It closes
 * when the party is no longer due, the turn changes, the party moves, a fight
 * starts, or a seat has nothing left to lock.
 *
 * Rest here is the turn plan's lock (`turn-plan.mjs`), never the whole party's
 * rest: only the Turn and Rest presses resolve a plan. A player's press is the
 * `plan` request with `actorIds`. A Judge's press is made on the active Judge's
 * client, asked by user when the pressing Judge is another one.
 */
import { FORMATION_DOC, MODULE_ID, REST_PROMPT_FLAG, SETTING_REST_REQUIRED, restDueFor, restInterval } from "./constants.mjs";
import { atRestChanged } from "./at-rest.mjs";
import { SETTING_FORMATIONS, getFormation, getFormations, getMemberActor, hasEndurance, isDown, realMembers } from "./formation-model.mjs";
import { travelOf } from "./travel.mjs";
import { memberBlock } from "./turn-plan-logic.mjs";
import { lockPlanAsJudge, planNote, planRefusal, reasonText, readPlan, resolvePlanTurn, activityLabel } from "./turn-plan.mjs";
import { REST_KEY } from "../lib/turn-activities.mjs";
import { requestPartyAction } from "./player-requests.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { RenderMemo } from "../lib/rules/render-memo.mjs";
import { partFailed } from "../lib/rules/part-failed.mjs";
import { citeOf, onTablesChanged, peeking } from "../lib/tables.mjs";
import { executeAsGM, registerHandler, writerElsewhere } from "../lib/sockets.mjs";
import { atTypeScale, makeLoc } from "../lib/util.mjs";
import { TABLES_UNLOADED, formationSets } from "./rules.mjs";
import { ROW_STATES, judgeStartsTicked, promptWanted, restPromptKey, restRowState, seatKind } from "./rest-prompt-logic.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const say = makeLoc("ACKS-FORMATION");
const loc = (key, data) => say(`restPrompt.${key}`, data);
const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The socket handler a Judge's press is sent to the active Judge's client by. */
const JUDGE_HANDLER = "restPromptLock";

/** How long a burst of document writes settles before the prompts are read again. */
const SETTLE_MS = 80;

/** The window id of one party's prompt: one window per party, found again through `foundry.applications.instances`. */
const promptWindowId = (formationId) => `acks-extras-rest-prompt-${formationId}`;

/** The interval key each formation's prompt was last shown for on this client, by formation id. */
const shown = new Map();

/**
 * Whether a party is asked right now: the interval is reached in a delve, with
 * no fight and no move this turn.
 */
function wantedFor(formation) {
  return promptWanted({
    mode: travelOf(formation).mode,
    inCombat: Boolean(formation.combat?.active),
    moved: Boolean(formation.clock?.movedThisTurn),
    due: restDueFor(formation),
  });
}

/**
 * The rows a seat sees: every member for a Judge, the seat's own members
 * otherwise, each with its state (`restRowState`). A player's row the turn plan
 * would refuse is disabled with the refusal's words; a Judge's lock is warned
 * past, so nothing is disabled for one.
 */
function promptRows(formation, user = game.user) {
  const plan = readPlan(formation);
  const judge = user.isGM;
  const rows = [];
  for (const member of realMembers(formation)) {
    const actor = getMemberActor(member);
    if (!actor) continue;
    if (!judge && !actor.testUserPermission(user, "OWNER")) continue;
    const entry = plan[member.actorId] ?? null;
    const block = memberBlock({ member, down: isDown(actor, member) });
    const row = { actorId: member.actorId, actor, entry, ...restRowState({ block, endures: hasEndurance(actor), entry, restKey: REST_KEY }) };
    if (judge) {
      const owners = game.users.filter((u) => !u.isGM && actor.testUserPermission(u, "OWNER"));
      row.owners = owners;
      row.seat = seatKind(owners);
    } else if (!row.disabled) {
      const refused = planRefusal(formation, { actorId: member.actorId, key: REST_KEY });
      if (refused) Object.assign(row, { disabled: true, ticked: false, refusal: reasonText(refused.reason, actor) });
    }
    rows.push(row);
  }
  return rows;
}

/** Whether a seat has a row to lock: a Judge always has a member to answer for. */
const hasWork = (rows, user) => (user.isGM ? rows.length > 0 : rows.some((row) => !row.disabled));

/** The interval key this user last answered or closed for a party, or undefined. */
const dismissedKey = (formation) => game.user.getFlag(MODULE_ID, REST_PROMPT_FLAG)?.[formation.id];

/**
 * Lock Rest for these members as the Judge, one write each, on a Judge's client.
 * A press made for another turn than the clock's does nothing. The entry of
 * the press, whichever seat runs it (the writing Judge's handler and the
 * pressing Judge's own branch both call this): where the party's tables did not
 * load nothing is locked and the answer carries `refused`, which the press says.
 * @returns {Promise<{stale: boolean, results: {actorId: string, ok: boolean, reason: string|null}[], refused?: string}>}
 */
const lockAsJudge = formationSets.party.command(async (formation, actorIds, turn, by) => {
  const now = getFormation(formation.id) ?? formation;
  if (now.clock?.turnsTotal !== turn) return { stale: true, results: [] };
  const results = [];
  for (const actorId of actorIds) {
    const done = await lockPlanAsJudge(now, { actorId, key: REST_KEY, by });
    results.push({ actorId, ok: done.ok, reason: done.ok ? (done.warned?.reason ?? null) : done.reason });
  }
  return { stale: false, results };
}, { refuse: () => ({ stale: false, results: [], refused: TABLES_UNLOADED }) });

/**
 * What a part draws from: the shared pass's fields, and what the table figures add once they land.
 * @typedef {import("../lib/rules/rules-mixin.mjs").RulesContext & Record<string, unknown> & {partNotImported?: string}} PartContext
 */

/**
 * The rest prompt of one party on one client. One window stands per party. The
 * body is its own scroller over a pinned footer, so Rest never scrolls away.
 */
export class RestPromptApp extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  #formationId;

  /** The interval and the turn this prompt was opened for. */
  #key;
  #turn;

  /** A box the seat ticked or cleared, by actor id; a row not named here starts as its state says. */
  #ticked = new Map();

  /** The line a refused row carries after a press, by actor id. */
  #notes = new Map();

  /** Whether code, not the user, is closing the window. */
  #auto = false;

  /** The debounced redraw. */
  #renderSoon = null;

  constructor({ formationId, key, turn, ...options } = {}) {
    super({ ...options, id: promptWindowId(formationId) });
    this.#formationId = formationId;
    this.#key = key;
    this.#turn = turn;
  }

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks", "acks2", "acks-extras", "acks-extras-scroll", "acks-extras-rest-prompt-window"],
    window: { title: "ACKS-FORMATION.restPrompt.windowTitle", icon: "fa-solid fa-campfire" },
    // The canvas width; `_initializeApplicationOptions` scales it to the seat's type size.
    position: { width: 440 },
    actions: {
      ...formationSets.party.actions({ rest: RestPromptApp.#onRest, restTurn: RestPromptApp.#onRestTurn }),
      dismiss: RestPromptApp.#onDismiss,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/formation/rest-prompt.hbs`, scrollable: [""] },
    footer: { template: `modules/${MODULE_ID}/templates/formation/rest-prompt-footer.hbs` },
  };

  /** The rows and the interval read the party's figures: both parts wait on them and fill together. */
  static RULE_PARTS = {
    body: [formationSets.party],
    footer: [formationSets.party],
  };

  /**
   * The figures both parts draw from, built once for a render.
   * @type {RenderMemo<Record<string, unknown>>}
   */
  #figures = new RenderMemo();

  get formation() {
    return getFormation(this.#formationId);
  }

  /** The party the prompt is for. */
  get formationId() {
    return this.#formationId;
  }

  /** The turn the prompt was opened on. */
  get turn() {
    return this.#turn;
  }

  /** @override */
  get title() {
    return loc("title", { party: this.formation?.name ?? "" });
  }

  /** @override */
  _initializeApplicationOptions(options) {
    const opts = super._initializeApplicationOptions(options);
    if (opts.position?.width) opts.position.width = atTypeScale(opts.position.width);
    return opts;
  }

  /** Draw again once a burst of writes has settled. */
  refresh() {
    this.#renderSoon ??= foundry.utils.debounce(() => {
      if (this.rendered) this.render();
    }, SETTLE_MS);
    this.#renderSoon();
  }

  /** Close without recording an answer: the party moved on, so nothing was asked of this seat. */
  async closeAuto() {
    this.#auto = true;
    await this.close();
  }

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // A box's state is the seat's own, and drawing again must keep it; the footer's buttons follow the count.
    this.element.addEventListener("change", (event) => {
      const box = event.target;
      if (box?.nodeType !== 1 || !box.matches("input[data-tick]")) return;
      this.#ticked.set(box.dataset.tick, box.checked);
      const any = Boolean(this.element.querySelector("input[data-tick]:checked"));
      for (const button of this.element.querySelectorAll("button[data-needs-tick]")) button.disabled = !any;
    });
  }

  /** @override */
  async _onClose(options) {
    if (!this.#auto) await game.user.setFlag(MODULE_ID, REST_PROMPT_FLAG, { [this.#formationId]: this.#key });
    await super._onClose(options);
  }

  /** The rows with their ticks applied. */
  #rows(formation) {
    const rows = promptRows(formation);
    for (const row of rows) {
      const start = game.user.isGM ? judgeStartsTicked(row, row.seat) : row.ticked && !row.disabled;
      row.ticked = !row.disabled && (this.#ticked.has(row.actorId) ? this.#ticked.get(row.actorId) : start);
    }
    return rows;
  }

  /**
   * Build a part whose figures have landed, or say its load failed.
   * @override
   * @param {string} partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  _prepareRulesPart(partId, context) {
    if (partFailed(this._ruleParts()[partId], context)) return Promise.resolve(Object.assign(context, { partNotImported: context.rulesNotImported }));
    return Promise.resolve(Object.assign(context, this._rulesShared(this.#figures, () => this.#readFigures())));
  }

  /** What the body and the footer draw: the rows and the interval, read from the party's tables. */
  #readFigures() {
    const formation = this.formation;
    const judge = game.user.isGM;
    const clock = formation?.clock ?? {};
    const max = restInterval(formation);
    const cite = game.i18n.localize("ACKS-FORMATION.strip.tip.refRest");
    const rows = formation ? this.#rows(formation) : [];
    const view = rows.map((row) => {
      const entry = row.entry;
      let state = loc(`state.${row.state}`);
      let tip = "";
      if (row.state === ROW_STATES.busy) {
        const turns = entry.turns ?? entry.remaining;
        state = loc("state.busy", { activity: activityLabel(entry.key), remaining: entry.remaining, turns });
        tip = game.i18n.format("ACKS-FORMATION.plan.entryTip", { remaining: entry.remaining, turns });
      } else if (row.state === ROW_STATES.endures) {
        tip = loc("tip.endures", { name: row.actor.name, cite });
      }
      if (row.refusal) state = row.refusal;
      let seat = "";
      if (judge) {
        const names = row.owners.map((u) => u.name).join(", ");
        seat = row.seat === "none" ? loc("seatNone") : row.seat === "away" ? loc("seatAway", { player: names }) : row.owners.filter((u) => u.active).map((u) => u.name).join(", ");
      }
      return { actorId: row.actorId, name: row.actor.name, ticked: row.ticked, disabled: row.disabled, state, tip, seat, note: this.#notes.get(row.actorId) ?? "" };
    });
    return {
      judge,
      line: loc("line", { n: clock.turnsSinceRest ?? 0, max: max ?? "" }),
      lineTip: game.i18n.format("ACKS-FORMATION.strip.tip.rest", {
        since: clock.turnsSinceRest ?? 0,
        max: max ?? "",
        cite: citeOf(FORMATION_DOC, "restInterval") ?? game.i18n.localize("ACKS-FORMATION.app.lightJudgeTable"),
      }),
      rows: view,
      anyTicked: view.some((row) => row.ticked),
    };
  }

  /** The ticked, enabled rows' actor ids. */
  #tickedIds() {
    const formation = this.formation;
    return formation ? this.#rows(formation).filter((row) => row.ticked).map((row) => row.actorId) : [];
  }

  /** Hold a row's line and draw it. */
  #note(actorId, text) {
    if (text) this.#notes.set(actorId, text);
    else this.#notes.delete(actorId);
  }

  /** Lock Rest for the ticked members: a player asks the Judge's client, a Judge writes it. */
  static async #onRest() {
    const formation = this.formation;
    const ids = this.#tickedIds();
    if (!formation || !ids.length) return;
    const turn = formation.clock.turnsTotal;
    this.#notes.clear();
    if (!game.user.isGM) {
      const accepted = [];
      for (const actorId of ids) {
        const refused = planRefusal(formation, { actorId, key: REST_KEY });
        if (!refused) {
          accepted.push(actorId);
          continue;
        }
        const actor = game.actors.get(actorId);
        const said = reasonText(refused.reason, actor);
        if (said) notifyGuidance("warn", said);
        this.#note(actorId, planNote("refused", refused.reason, actor, turn)?.text);
      }
      if (!accepted.length) return void this.render();
      if (!game.users.activeGM) return void notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.request.noGM"));
      await requestPartyAction(formation.id, "plan", { actorIds: accepted, key: REST_KEY, turn });
      await this.close();
      return;
    }
    const answer = (writerElsewhere() ? await executeAsGM(JUDGE_HANDLER, { formationId: formation.id, actorIds: ids, turn, by: game.user.id }) : undefined) ?? (await lockAsJudge(formation, ids, turn, game.user.id));
    if (answer.refused === TABLES_UNLOADED) notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.request.tablesUnloaded"));
    for (const { actorId, ok, reason } of answer.results ?? []) {
      if (!reason) continue;
      this.#note(actorId, planNote(ok ? "warned" : "refused", reason, game.actors.get(actorId), turn)?.text);
    }
    this.render();
  }

  /** The Judge's own Rest press: the turn rests and the plan resolves. */
  static async #onRestTurn() {
    const formation = this.formation;
    if (!formation || !game.user.isGM) return;
    await resolvePlanTurn(formation, { resting: true });
  }

  /** Close the prompt for this interval. */
  static async #onDismiss() {
    await this.close();
  }
}

/** Open, refresh or close one party's prompt on this client, as the clock says. */
function syncPrompt(formation) {
  const app = foundry.applications.instances.get(promptWindowId(formation.id));
  const wanted = wantedFor(formation);
  const rows = wanted ? promptRows(formation) : [];
  if (app) {
    if (!wanted || app.turn !== formation.clock.turnsTotal || !hasWork(rows, game.user)) app.closeAuto();
    else app.refresh();
    return;
  }
  if (!wanted || !hasWork(rows, game.user)) return;
  const key = restPromptKey(formation.clock);
  if (shown.get(formation.id) === key || dismissedKey(formation) === key) return;
  shown.set(formation.id, key);
  new RestPromptApp({ formationId: formation.id, key, turn: formation.clock.turnsTotal }).render({ force: true });
}

/** Read every party's clock and open, refresh or close its prompt on this client. */
export function evaluateRestPrompts() {
  const formations = getFormations();
  for (const formation of Object.values(formations)) syncPrompt(formation);
  for (const app of foundry.applications.instances.values()) if (app instanceof RestPromptApp && !formations[app.formationId]) void app.closeAuto();
}

/**
 * Start the rest prompt on this client: the Judge-press handler, and the
 * triggers that read the clock again (the formations setting, the rest setting,
 * a party or member actor's flags, ownership or hit points, a user connecting,
 * a changed table) and once now.
 */
export function installRestPrompt() {
  registerHandler(JUDGE_HANDLER, async ({ formationId, actorIds, turn, by, requestUserId } = {}) => {
    // A call a player sent carries their id; only a Judge's press is taken.
    if (requestUserId || !game.user.isGM || !Array.isArray(actorIds)) return undefined;
    const formation = getFormation(formationId);
    if (!formation) return undefined;
    const ids = actorIds.filter((id) => typeof id === "string");
    return lockAsJudge(formation, ids, turn, game.users.get(by)?.isGM ? by : null);
  });
  // The first check runs from a hook with no entry to load the formation's tables at: it reads what is held and runs again when they land.
  const soon = foundry.utils.debounce(() => peeking(evaluateRestPrompts), SETTLE_MS);
  const onSetting = (setting) => {
    if (setting?.key === `${MODULE_ID}.${SETTING_FORMATIONS}` || setting?.key === `${MODULE_ID}.${SETTING_REST_REQUIRED}`) soon();
  };
  Hooks.on("createSetting", onSetting);
  Hooks.on("updateSetting", onSetting);
  Hooks.on("updateActor", (_actor, changes) => {
    if (atRestChanged(changes) || foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`) || foundry.utils.hasProperty(changes, "ownership") || foundry.utils.hasProperty(changes, "system.hp")) soon();
  });
  Hooks.on("userConnected", soon);
  onTablesChanged(soon);
  soon();
}
