// @ts-check
/**
 * Party clocks: the Judge keeps a bookmark of the date each party stands at
 * on the shared calendar, and switches between them with one button.
 * Switching keeps the running party's date, makes the other party the
 * running one, and moves the calendar (Calendaria follows the world clock)
 * to that party's date. While a party runs, the other parties' posted days
 * wait and their open stays are left alone (`month-bookmarks.mjs`), and each
 * month's market is bookmarked and restored as the calendar crosses it.
 *
 * Parties are the module's own rosters (its "Market parties" setting); with
 * none, the whole table is one party.
 */
import { unswitched } from "../lib/automations.mjs";
import { MODULE_ID, LANG } from "./constants.mjs";
import { PartyConfigApp } from "../markets/apps/party-config.mjs";
import * as parties from "../markets/engine/parties.mjs";
import { switchParty } from "./bookmark-logic.mjs";
import { CLOCKS_SETTING, clocksState, queueShift } from "./month-bookmarks.mjs";

const TEMPLATE = `modules/${MODULE_ID}/templates/marketplace/party-clocks.hbs`;
/** @type {(key: string, data?: any) => string} */
const loc = (key, data) => (data ? game.i18n.format(`${LANG}.clocks.${key}`, data) : game.i18n.localize(`${LANG}.clocks.${key}`));

/** A world time as Calendaria writes a date ("21 Vicelen 382, 18:40"); Foundry's own reading where Calendaria is absent. */
export function dateText(/** @type {any} */ t) {
  const cal = game.time.calendar;
  try {
    const api = /** @type {any} */ (game.modules.get("calendaria"))?.api ?? /** @type {any} */ (globalThis).CALENDARIA?.api;
    const c = cal.timeToComponents(t);
    if (api?.formatDate && api.getCurrentDateTime) {
      // Calendaria counts years, months and days from one where Foundry counts them from zero.
      const nowC = cal.timeToComponents(game.time.worldTime);
      const yearOffset = api.getCurrentDateTime().year - nowC.year;
      const date = { year: c.year + yearOffset, month: c.month + 1, day: c.dayOfMonth + 1, hour: c.hour, minute: c.minute, second: c.second };
      return `${api.formatDate(date)}, ${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`;
    }
    return cal.format(t);
  } catch {
    return String(t);
  }
}

/** The parties: the module's rosters, then the whole table (the characters no roster claims) where any are left. */
async function partyList() {
  const rosters = parties.partiesConfig().map((p) => ({ id: p.id, name: p.name || p.id, members: parties.partyMembers(p.id).map((a) => a.name) }));
  const rest = parties.partyMembers(parties.DEFAULT_PARTY_ID).map((a) => a.name);
  if (!rosters.length || rest.length) rosters.push({ id: parties.DEFAULT_PARTY_ID, name: loc("wholeTable"), members: rest });
  return rosters;
}

/** Switch to a party: keep the running party's date, run this one, and move the calendar to its date. */
async function switchTo(/** @type {any} */ partyId) {
  if (!game.user.isGM) return;
  const now = Math.floor(game.time.worldTime);
  const { state, time } = switchParty(clocksState(), partyId, now);
  // The running party changes first, so the jump that follows parks the right days.
  await /** @type {any} */ (game.settings).set(MODULE_ID, CLOCKS_SETTING, state);
  if (time !== now) await game.time.set(time);
}

/** Stop running parties apart: every parked day and stay comes back, on one timeline. */
async function stopClocks() {
  if (!game.user.isGM) return;
  const st = clocksState();
  await /** @type {any} */ (game.settings).set(MODULE_ID, CLOCKS_SETTING, { active: null, clocks: st.clocks ?? {} });
}

/** Keep a party's date as the calendar's now (without switching to it). */
async function markNow(/** @type {any} */ partyId) {
  const st = foundry.utils.deepClone(clocksState());
  st.clocks ??= {};
  st.clocks[partyId] = { ...st.clocks[partyId], time: Math.floor(game.time.worldTime) };
  await /** @type {any} */ (game.settings).set(MODULE_ID, CLOCKS_SETTING, st);
}

/** Forget a party's date. */
async function forget(/** @type {any} */ partyId) {
  const st = foundry.utils.deepClone(clocksState());
  delete st.clocks?.[partyId];
  if (st.active === partyId) st.active = null;
  await /** @type {any} */ (game.settings).set(MODULE_ID, CLOCKS_SETTING, st);
}

/** @type {any} */
let ClocksApp = null;
function clocksAppClass() {
  if (ClocksApp) return ClocksApp;
  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  ClocksApp = class PartyClocks extends /** @type {any} */ (HandlebarsApplicationMixin(ApplicationV2)) {
    static DEFAULT_OPTIONS = {
      id: "acks-extras-marketplace-clocks",
      classes: ["acks-ui", "acks-extras", "acks-marketplace-clocks", "acks-extras-win--wide"],
      window: { title: `${LANG}.clocks.title`, icon: "fas fa-clock", resizable: true },
      position: { height: "auto" },
      actions: {
        switch: async (/** @type {any} */ _e, /** @type {any} */ el) => switchTo(el.dataset.party),
        mark: async (/** @type {any} */ _e, /** @type {any} */ el) => markNow(el.dataset.party),
        forget: async (/** @type {any} */ _e, /** @type {any} */ el) => forget(el.dataset.party),
        stop: async () => stopClocks(),
        parties: async () => {
          new PartyConfigApp().render({ force: true });
        },
      },
    };

    static PARTS = { body: { template: TEMPLATE } };

    /**
     * @returns {Promise<any>}
     */
    async _prepareContext() {
      const st = clocksState();
      const parties = await partyList();
      return {
        now: dateText(game.time.worldTime),
        running: parties.find((p) => p.id === st.active)?.name ?? null,
        rows: parties.map((p) => {
          const c = st.clocks?.[p.id];
          const active = st.active === p.id;
          return { ...p, members: p.members.join(", ") || "—", date: active ? dateText(game.time.worldTime) : c ? dateText(c.time) : "", active, known: Boolean(c) };
        }),
        anyRunning: Boolean(st.active),
        noRosters: parties.length === 1,
      };
    }
  };
  return ClocksApp;
}

/** Open the party clocks (the Judge's). */
export function openPartyClocks() {
  if (!game.user.isGM) return null;
  const App = clocksAppClass();
  const open = foundry.applications.instances.get("acks-extras-marketplace-clocks");
  if (open) {
    open.render({ force: true });
    return open;
  }
  return new App().render({ force: true });
}

/** The settings menu entry opens the clocks: a stand-in class whose render opens them. */
function partyClocksMenuClass() {
  return class extends foundry.applications.api.ApplicationV2 {
    /**
     * @override
     * @returns {any}
     */
    render() {
      openPartyClocks();
      return this;
    }
  };
}

/** The setting, and its change: the running party's days are given back and the others' parked, on the primary Judge's client. */
export function registerPartyClocks() {
  /** @type {any} */ (game).settings.register(MODULE_ID, CLOCKS_SETTING, {
    scope: "world",
    config: false,
    type: Object,
    default: { active: null, clocks: {} },
    onChange: () => {
      const t = Math.floor(game.time.worldTime);
      queueShift({ from: t, to: t });
      foundry.applications.instances.get("acks-extras-marketplace-clocks")?.render();
      for (const app of /** @type {Iterable<any>} */ (foundry.applications.instances.values())) if (app.document?.type === "acks-extras.location" && app.rendered) app.render();
    },
  });
  game.settings.registerMenu(MODULE_ID, "marketplacePartyClocksMenu", {
    name: `${LANG}.clocks.menuName`,
    label: `${LANG}.clocks.menuLabel`,
    hint: `${LANG}.clocks.menuHint`,
    icon: "fas fa-clock",
    type: /** @type {any} */ (partyClocksMenuClass()),
    restricted: true,
  });
  // The rosters are the module's setting: the clocks window follows them.
  Hooks.on("updateSetting", unswitched((/** @type {any} */ setting) => setting.key === "acks-extras.marketParties" && foundry.applications.instances.get("acks-extras-marketplace-clocks")?.render()));
  // The clocks window shows the calendar's now: it follows the clock.
  Hooks.on("updateWorldTime", unswitched(() => foundry.applications.instances.get("acks-extras-marketplace-clocks")?.render()));
}
