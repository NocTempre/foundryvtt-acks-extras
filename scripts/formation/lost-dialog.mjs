/* global game, foundry, ui */
/**
 * The Judge's controls for a party that has lost its way: the Where page's
 * own opening, which asks which way the party strayed and offers a blind
 * roll for a Judge who would rather not choose (the navigation card's
 * failure opens at the belief instead); Shift the truth, one hex toward a
 * direction or a blind face; and the confirms for the realisation, the
 * re-anchor and the ending.
 */
import { makeLoc } from "../lib/util.mjs";
import { isHexScene } from "../battlemap/terrain-paint.mjs";
import { HEX_FACES, rollStrayFace, tokenCentre } from "./travel.mjs";
import { travelOf } from "./travel-state.mjs";
import { beginEpisode, discoverEpisode, endEpisode, episodeScene, reanchorEpisode, walkAstray } from "./lost-episode.mjs";
import { canFake } from "./lost-fog.mjs";
import { shadowFor, shadowsOf } from "./shadow.mjs";
import { neighbourToward } from "./plate.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc("ACKS-FORMATION");

/**
 * Where a party ends up after straying by one face.
 *
 * The grid's own neighbour order IS the face order, so a face index is an
 * index into it — no geometry of ours, and it stays right on any hex layout
 * Foundry supports.
 */
export function strayTo(scene, offset, face) {
  const neighbours = scene?.grid?.getAdjacentOffsets?.(offset) ?? [];
  if (!neighbours.length) return null;
  const n = ((Math.floor(Number(face)) % neighbours.length) + neighbours.length) % neighbours.length;
  return neighbours[n] ?? null;
}

/** The six faces, labelled for the picker. */
function faceChoices() {
  return Array.from({ length: HEX_FACES }, (_, i) => ({
    value: String(i),
    label: loc("lost.face", { n: i + 1 }),
  }));
}

/**
 * Ask which way the party wandered, then open the episode.
 *
 * The dialog is the only place the answer can come from, so it does not
 * default: a Judge who wants the dice presses the dice. An episode already
 * open, in either phase, asks nothing: opening places the shadow, and a second
 * opening would move the one that stands.
 */
export async function askStrayAndBegin(formation) {
  const { DialogV2 } = foundry.applications.api;
  const scene = game.scenes?.get(formation?.sceneId) ?? null;
  const t = travelOf(formation);
  if (t.lost.phase) return null;
  const here = (t.hex?.i != null && t.hex?.j != null) ? { i: t.hex.i, j: t.hex.j } : null;
  if (!scene || !canFake(scene.id)) {
    notifyGuidance("warn", loc("lost.viewScene"));
    return null;
  }
  if (!here) {
    notifyGuidance("warn", loc("lost.needHex"));
    return null;
  }

  const choices = faceChoices()
    .map((c) => `<option value="${c.value}">${c.label}</option>`).join("");
  const content = `<p>${loc("lost.askBody")}</p>`
    + `<div class="form-group"><label>${loc("lost.askFace")}</label>`
    + `<div class="form-fields"><select name="face">${choices}</select></div></div>`
    + `<p class="hint">${loc("lost.askHint")}</p>`;

  const picked = await DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("lost.askTitle"), icon: "fa-solid fa-compass-drafting" },
    content,
    buttons: [
      { action: "chosen", label: loc("lost.askChoose"), default: true,
        callback: (_e, button) => ({ face: Number(button.form.elements.face.value) }) },
      { action: "rolled", label: loc("lost.askRoll"), class: "acks-btn--roll", callback: () => ({ roll: true }) },
      // `false`, never null: core resolves a nullish callback result to the button's action string.
      { action: "cancel", label: loc("lost.askCancel"), callback: () => false },
    ],
  });

  if (!picked) return null;
  const face = picked.roll ? (await rollStrayFace()).face : picked.face;
  const trueOffset = strayTo(scene, here, face);
  if (!trueOffset) {
    notifyGuidance("warn", loc("lost.noNeighbour"));
    return null;
  }

  return beginEpisode(formation, {
    day: t.dayCount,
    anchor: here,
    trueOffset,
    judgeNote: loc("lost.note", { face: face + 1 }),
  });
}

/**
 * Shift the truth: the party's true position moves one hex toward
 * `direction` — a compass name (`HEX_DIRECTIONS`), or `"roll"` for a blind
 * face off the shadow's hex — and the party token, what they believe, stays.
 * Only while an episode is open, on a hex scene where the shadow stands. The
 * step is `walkAstray`'s, so an astray party's believed hex is recorded
 * against the new truth; an astray party with no hex of its own recorded
 * moves nothing, since the ledger would key a hex it cannot name.
 *
 * @returns {Promise<{to: {i: number, j: number}, face: number|null}|null>}
 *   the true hex it moved to and the face a roll threw, or null when nothing moved
 */
export async function shiftTruth(formation, direction) {
  if (!game.user?.isGM) return null;
  const t = travelOf(formation);
  if (!t.lost.phase) return null;
  const scene = episodeScene(formation, t.lost);
  const shadow = scene && isHexScene(scene) ? shadowFor(scene, formation.id) : null;
  if (!shadow) {
    notifyGuidance("warn", loc("where.noShadow"));
    return null;
  }
  const believed = t.hex.i != null && t.hex.j != null ? { i: t.hex.i, j: t.hex.j } : null;
  if (t.lost.phase === "astray" && !believed) {
    notifyGuidance("warn", loc("lost.needHex"));
    return null;
  }
  const from = scene.grid.getOffset(tokenCentre(shadow, scene));
  const face = direction === "roll" ? (await rollStrayFace()).face : null;
  const to = face != null ? strayTo(scene, from, face) : neighbourToward(scene, from, direction);
  if (!to) {
    notifyGuidance("warn", loc("lost.noNeighbour"));
    return null;
  }
  await walkAstray(formation, { believedOffset: believed, trueOffset: to });
  return { to, face };
}

/** They realise they are lost. Strict RAW: it gives back nothing else. */
export async function confirmDiscovery(formation) {
  return discoverEpisode(formation);
}

/**
 * A yes/no in the module's dialog frame. Resolves `false` on no, or
 * `{checked: {name: bool}}` for the checkboxes in the content, read before
 * the dialog closes.
 */
function ask(title, content, yes) {
  return foundry.applications.api.DialogV2.confirm({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title, icon: "fa-solid fa-compass-drafting" },
    content,
    yes: {
      label: loc(yes),
      callback: (_e, button) => ({
        checked: Object.fromEntries(
          [...(button.form?.querySelectorAll('input[type="checkbox"]') ?? [])].map((i) => [i.name, i.checked]),
        ),
      }),
    },
    no: { label: loc("lost.askCancel"), default: false },
  });
}

/**
 * They find the landmark. The only ending that credits the ground they really
 * crossed, so it is a deliberate press rather than an automatic consequence.
 * The Judge chooses whether the party token steps onto its true position;
 * with no episode open, the press moves the party onto a leftover marker and
 * retires it.
 */
export async function confirmReanchor(formation) {
  const open = Boolean(travelOf(formation).lost.phase);
  const hasShadow = shadowsOf(formation.id).length > 0;
  const move = hasShadow
    ? `<label class="checkbox"><input type="checkbox" name="moveToTruth" checked> ${loc("lost.reanchorMove")}</label>`
    : "";
  const picked = open
    ? await ask(loc("lost.reanchor"), `<p>${loc("lost.reanchorBody")}</p>${move}`, "lost.reanchorConfirm")
    : await ask(loc("lost.leftoverMove"), `<p>${loc("lost.leftoverMoveHint")}</p>`, "lost.leftoverMove");
  if (!picked) return null;
  const moveToTruth = open ? Boolean(picked.checked.moveToTruth) : true;
  return reanchorEpisode(formation, { moveToTruth });
}

/**
 * They turn back, or the Judge closes the episode: nothing is credited, the
 * party token stays, and the true-position marker goes. With no episode open,
 * the press only removes a leftover marker.
 */
export async function confirmEnd(formation) {
  const open = Boolean(travelOf(formation).lost.phase);
  const picked = open
    ? await ask(loc("lost.end"), `<p>${loc("lost.endHint")}</p>`, "lost.end")
    : await ask(loc("lost.leftoverClear"), `<p>${loc("lost.leftoverClearHint")}</p>`, "lost.leftoverClear");
  if (!picked) return null;
  return endEpisode(formation);
}
