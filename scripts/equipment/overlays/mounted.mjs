/* global game, Hooks, ChatMessage */
/**
 * Overlay: mounted combat (RR p. 308; equipment RULES.md §15).
 * Gated by the `overlayMounted` world setting. The lib's attachment layer
 * knows who rides what; this overlay hangs the bookkeeping off it. It carries
 * the structure only (triggers and action economy), no figures:
 *
 *  - **Staying-mounted saves.** After every attack by a mounted rider or by
 *    a ridden mount, a rider without Riding or Mounted Combat owes a
 *    Paralysis save (the post-attack seam, `POST_ATTACK_HOOK`). Whenever the
 *    rider or the mount takes damage, a rider without a military saddle owes
 *    one too, waived only by holding BOTH proficiencies. The prompt is
 *    whispered to the Judge and the rider's player; rolling it stays at the
 *    table.
 *  - **The action-economy card.** Who may act ({rider, passengers, mount} by
 *    {mount moved, stationary, charged}, a war-trained mount joining the
 *    charge) and the vehicle mirror for transporters, rendered as a chat card
 *    on demand.
 *
 * See docs/equipment/DECISIONS.md, "The mounted overlay ships its structure; the numbers wait".
 */
import { overlayGate } from "../settings.mjs";
import { SETTINGS } from "../constants.mjs";
import { POST_ATTACK_HOOK } from "../../lib/patches/attack-throw.mjs";
import { mountOf, riderOf } from "../../lib/mount.mjs";
import { roleKey } from "../../lib/animal-training.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { onHpFall } from "../../lib/status-effects.mjs";
import { isPrimaryGM, judgesAndOwners, makeLoc } from "../../lib/util.mjs";

/** Whether the `overlayMounted` world setting is on. */
export const overlayEnabled = overlayGate(SETTINGS.OVERLAY_MOUNTED);

const MOUNTED_PREFIX = "ACKS-EQUIPMENT.mounted";
const L = makeLoc(MOUNTED_PREFIX);

/* -------------------------------------------------------------------- */
/*  Pure rules shapes (committed tests)                                 */
/* -------------------------------------------------------------------- */

/**
 * Who owes a staying-mounted save after an ATTACK: the rider, whenever the
 * rider or the mount attacks, unless the rider holds Riding or Mounted
 * Combat.
 */
export function attackSaveDue({ hasWaiver }) {
  return !hasWaiver;
}

/**
 * Who owes one on DAMAGE to either half of the pair: the rider, without a
 * military saddle — waived only by holding BOTH proficiencies.
 */
export function damageSaveDue({ militarySaddle, hasBothProficiencies }) {
  return !militarySaddle && !hasBothProficiencies;
}

/**
 * The mounted action economy for one round, by what the mount did.
 * `oneOf` means exactly one of the three parties acts; `mountOr` means the
 * mount alone, or the riders together; `charge` frees rider and passengers,
 * with a war-trained mount joining.
 */
export function whoMayAct(state, { warTrained = false } = {}) {
  if (state === "stationary") return { kind: "mountOr", rider: true, passengers: true, mount: true };
  if (state === "charged") return { kind: "charge", rider: true, passengers: true, mount: warTrained };
  return { kind: "oneOf", rider: true, passengers: true, mount: true };
}

/**
 * The vehicle mirror, for TRANSPORTERS only — the rule discriminates on HOW
 * the vehicle is carried: a back-carrier (a howdah's beast) may fight even
 * without a charge; a puller may only join one; a hand-carrier (a
 * palanquin's bearers) never fights.
 */
export function vehicleTransportersMayAct({ carriage = "pulled", charged = false } = {}) {
  if (carriage === "handCarried") return false;
  if (carriage === "backCarried") return true;
  return Boolean(charged);
}

/* -------------------------------------------------------------------- */
/*  Foundry reads                                                       */
/* -------------------------------------------------------------------- */

/** Riding or Mounted Combat, read from the rider's real abilities. */
export function riderWaivers(rider) {
  const riding = abilityRank(rider, "Riding", "kw:riding") > 0;
  const mountedCombat = abilityRank(rider, "Mounted Combat", "kw:mountedcombat") > 0;
  return { riding, mountedCombat, either: riding || mountedCombat, both: riding && mountedCombat };
}

/** A military saddle among the MOUNT's own gear (the saddle is tack). */
export function hasMilitarySaddle(mount) {
  return (mount?.items ?? []).some((it) => /military\s+saddle|saddle,\s*military/i.test(it.name ?? ""));
}

/**
 * The war-trained mount's place in the Monstrous Manual's printed list of
 * training roles (MM pp. 355-356), the term this overlay's procedure uses
 * (RR p. 308). The list itself is the Judge's import.
 */
const WAR_TRAINED_ROLE = 6;

/**
 * A war-trained mount: its Animal tab's Trained-for role is the war-trained
 * one. A blank role, another role, or a word stored before the roles were
 * imported does not count.
 * @param {{system?: {animal?: {training?: unknown}}} | null | undefined} mount
 * @returns {boolean}
 */
export function looksWarTrained(mount) {
  return mount?.system?.animal?.training === roleKey(WAR_TRAINED_ROLE);
}

/* -------------------------------------------------------------------- */
/*  Prompts and the card                                                */
/* -------------------------------------------------------------------- */

async function whisperSave(rider, mount, reasonKey) {
  await ChatMessage.create({
    speaker: { alias: L("speaker") },
    whisper: judgesAndOwners(rider),
    content: `<p><b>${L("saveTitle", { rider: rider.name })}</b></p><p>${L(reasonKey, { rider: rider.name, mount: mount?.name ?? "?" })}</p><p class="hint">${L("saveHint")}</p>`,
  });
}

/** After a fall of hit points: the save either half's damage costs, said by the primary GM's client alone. */
function promptOnHpFall(actor) {
  const asRider = mountOf(actor) ? { rider: actor, mount: mountOf(actor) } : null;
  const asMount = riderOf(actor) ? { rider: riderOf(actor), mount: actor } : null;
  const pair = asRider ?? asMount;
  if (!pair) return;
  const waivers = riderWaivers(pair.rider);
  if (damageSaveDue({ militarySaddle: hasMilitarySaddle(pair.mount), hasBothProficiencies: waivers.both })) {
    void whisperSave(pair.rider, pair.mount, "onDamage");
  }
}

/**
 * Register the overlay's hooks (called once by the equipment feature's
 * module.mjs); every handler gates on the world setting, so the toggle works
 * without a reload.
 */
export function registerMountedOverlay() {
  // After every attack: the attacker as rider, or the attacker as mount.
  Hooks.on(POST_ATTACK_HOOK, (actor) => {
    if (!overlayEnabled()) return;
    const mount = mountOf(actor);
    if (mount) {
      if (attackSaveDue({ hasWaiver: riderWaivers(actor).either })) void whisperSave(actor, mount, "afterAttack");
      return;
    }
    const rider = riderOf(actor);
    if (rider && attackSaveDue({ hasWaiver: riderWaivers(rider).either })) {
      void whisperSave(rider, actor, "afterMountAttack");
    }
  });

  // On damage to either half of the pair. The hit-point listener reaches every
  // client, and only the primary GM's speaks, so the prompt is said once
  // whoever dealt the damage.
  onHpFall(promptOnHpFall, { where: () => overlayEnabled() && isPrimaryGM() });
}

/**
 * The action-economy card for an actor's current seat: a rider's mount
 * matrix, or a vehicle occupant's transporter rule. Published on the
 * equipment api; a Judge posts it when the question comes up.
 */
export async function mountedCombatCard(actor) {
  const mount = mountOf(actor) ?? (riderOf(actor) ? actor : null);
  if (!mount) return null;
  const rider = mountOf(actor) ? actor : riderOf(actor);
  const warTrained = looksWarTrained(mount === actor ? actor : mount);
  const rows = ["moved", "stationary", "charged"]
    .map((state) => {
      const may = whoMayAct(state, { warTrained });
      return `<tr><td>${L(`state.${state}`)}</td><td>${L(`economy.${may.kind}`, { mountJoins: may.mount })}${state === "charged" && may.mount ? ` ${L("economy.warMountJoins")}` : ""}</td></tr>`;
    })
    .join("");
  const waivers = riderWaivers(rider);
  const saves = [
    waivers.either ? L("saves.attackWaived") : L("saves.attackDue"),
    hasMilitarySaddle(mount === actor ? actor : mount) || waivers.both ? L("saves.damageWaived") : L("saves.damageDue"),
  ];
  return ChatMessage.create({
    speaker: { alias: L("speaker") },
    content:
      `<p><b>${L("cardTitle", { rider: rider?.name ?? "?", mount: (mount === actor ? actor : mount).name })}</b></p>`
      + `<table><tr><th>${L("state.header")}</th><th>${L("economy.header")}</th></tr>${rows}</table>`
      + `<p class="hint">${saves.join(" ")}</p><p class="hint">${L("bonusesHint")}</p>`,
  });
}
