/* global ChatMessage */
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
 *    one too, waived only by holding BOTH proficiencies; a rider or a mount out
 *    of hit points takes everyone off. `mounted-seat.mjs` posts the save card
 *    and writes what a failed save costs.
 *  - **The action-economy card.** Who may act ({rider, passengers, mount} by
 *    {mount moved, stationary, charged}, a war-trained mount joining the
 *    charge) and the vehicle mirror for transporters, rendered as a chat card
 *    on demand.
 *
 * See docs/equipment/DECISIONS.md, "The mounted overlay ships its structure; the numbers wait".
 */
import { mountOf, riderOf, riderWaivers } from "../../lib/mount.mjs";
import { roleKey } from "../../lib/animal-training.mjs";
import { makeLoc } from "../../lib/util.mjs";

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

/**
 * A military saddle among the MOUNT's own gear (the saddle is tack).
 * @param {{items?: Iterable<{name?: string | null}>} | null | undefined} mount
 * @returns {boolean}
 */
export function hasMilitarySaddle(mount) {
  return [...(mount?.items ?? [])].some((it) => /military\s+saddle|saddle,\s*military/i.test(it.name ?? ""));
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
/*  The card                                                            */
/* -------------------------------------------------------------------- */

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
      + `<table class="acks-table acks-table--compact"><thead><tr><th>${L("state.header")}</th><th>${L("economy.header")}</th></tr></thead><tbody>${rows}</tbody></table>`
      + `<p class="hint">${saves.join(" ")}</p><p class="hint">${L("bonusesHint")}</p>`,
  });
}
