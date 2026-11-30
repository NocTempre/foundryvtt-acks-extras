/* global game */
/**
 * The camp's night rows, as the sheet draws them: one row a head, the party's
 * own line above, and what each head owes at dawn.
 *
 * A head is `mouthsOf`'s row, keyed by `member.actorId` (`camp-head.mjs`), so a
 * stack is one row and a dead body, a vehicle or an empty stack has none. A
 * seat edits the rows whose actor it owns (`editable`); every other row reads
 * as text. The Dawn cell projects what End day will ask of the head from its
 * own answers, with no die thrown: the night's restfulness read through
 * `restfulNight`, and a throw owed where the head declared sleeping in armour
 * and nothing else already made the night restless. Only the Judge's seat is
 * told what that throw is against (`target`).
 *
 * The partial `formation-camp-heads.hbs` reads `campHeads` at the sheet's root.
 */
import { headOf } from "./camp-head.mjs";
import { mouthsOf } from "./formation-model.mjs";
import { sheltered } from "./provision-day.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects } from "./weather-effects.mjs";
import { exposureBites, heatBurden } from "../lib/survival.mjs";
import { restfulNight } from "../lib/fatigue.mjs";
import { borneWeight6 } from "../lib/capacity.mjs";
import { STONE } from "../lib/item-model.mjs";

const oneDecimal = (n) => Math.round((Number(n) || 0) * 10) / 10;

/**
 * Whether the hours in the open cost anything today: the band runs a cold
 * clock, the heat asks an armour save by the hour, or the sky burns. A mild
 * day shows the hours greyed rather than inviting a figure that does nothing.
 */
function hoursBite(t, fx) {
  const band = t.weather?.temperature ?? "";
  return exposureBites(band) || heatBurden({ band }).armourAt != null || !!fx.sunburn;
}

/**
 * The context of the night rows.
 * @param {object} formation
 * @param {object} t  a `travelOf` result
 * @param {{isGM: boolean, gmConnected: boolean}} seat
 */
export function campHeadsView(formation, t, { isGM, gmConnected }) {
  const loc = (key, data) => (data ? game.i18n.format(`ACKS-FORMATION.${key}`, data) : game.i18n.localize(`ACKS-FORMATION.${key}`));
  const fx = weatherEffects(conditionsOf(t.weather ?? {}), { terrain: t.ground });
  const rows = mouthsOf(formation).rows.filter((r) => r.actor && r.bodies > 0).map(({ member, actor }) => {
    const head = headOf(t.camp.heads[member.actorId]);
    const night = restfulNight({
      noSleep: head.noSleep, rest: fx.rest, atHeatSource: head.fire, sheltered: sheltered(actor), armour: null,
    });
    let dawn;
    if (!night.restful) {
      dawn = { state: "restless", label: loc("rest.restless"), tip: night.reasons.map((r) => loc(`rest.reason.${r}`)).join(", ") };
    } else if (head.armour) {
      dawn = {
        state: "owed",
        label: loc("camp.heads.dawn.owed"),
        note: isGM ? loc("camp.heads.dawn.carrying", { stone: oneDecimal(borneWeight6(actor) / STONE) }) : "",
      };
    } else {
      dawn = { state: "rested", label: loc("rest.restful") };
    }
    return {
      actorId: member.actorId,
      name: actor.name,
      ...head,
      editable: !!actor.isOwner,
      dawn,
    };
  });
  // A press from a seat that is no Judge's runs on the Judge's client, so
  // without one the controls stand disabled with the reason beneath.
  const disabled = !isGM && !gmConnected;
  return {
    rows,
    anyEditable: rows.some((r) => r.editable),
    disabled,
    // The hours field is greyed on a mild day, and with every other control.
    hoursOff: disabled || !hoursBite(t, fx),
  };
}
