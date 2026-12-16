// @ts-check
/* global foundry, CONFIG */
/* eslint-disable max-classes-per-file -- the detection modes extend core's DetectionMode, which exists only once Foundry has loaded, so each is declared inside `buildDetectionModes` */

/**
 * The ACKS senses as Foundry perception modes: `senses.mjs` decides WHAT a
 * creature perceives, this file registers what each sense IS to Foundry
 * (vision modes and detection modes), reading the statuses that switch a
 * sense off.
 */

import { MODULE_ID } from "./constants.mjs";
import { holdsAbility } from "./capabilities.mjs";
import { conditionSet } from "./conditions.mjs";

/** The Hidden condition's status id; lightless vision reads it. */
export const STATUS_HIDDEN = "hidden";
/** A creature moving at its running speed: a status, and no condition. */
export const STATUS_RUNNING = `${MODULE_ID}.running`;
/** The Deafened condition's status id; the hearing senses read it. */
const STATUS_DEAFENED = "deafened";

/** Vision-mode ids registered in `CONFIG.Canvas.visionModes`. */
export const VISION_MODES = Object.freeze({
  BASIC: "basic",
  LIGHTLESS: `${MODULE_ID}Lightless`,
  SHADOWY: `${MODULE_ID}Shadowy`,
  ECHOLOCATION: `${MODULE_ID}Echolocation`,
  NIGHT: `${MODULE_ID}Night`,
  BLINDED: `${MODULE_ID}Blinded`,
});

/** Detection-mode ids. Terrestrial mechanoreception reuses core's own tremor. */
export const DETECTION_MODES = Object.freeze({
  LIGHTLESS: `${MODULE_ID}LightlessVision`,
  SHADOWY: `${MODULE_ID}ShadowySenses`,
  ECHOLOCATION: `${MODULE_ID}Echolocation`,
  MECHANORECEPTION: `${MODULE_ID}Mechanoreception`,
  /** A blinded creature's claim on a target: by touch, at the engagement reach. */
  TOUCH: `${MODULE_ID}Touch`,
  /** Core's own: ground-borne vibration, through walls, moving targets only. */
  TREMOR: "feelTremor",
});

/**
 * Sight without light, as a capability token; Hiding, for who can beat it. The
 * name test is anchored at the start, so a power named for a creature's hide
 * ("Scaly Hide") is never read as the skill.
 */
const CAP_HIDING = "kw:hiding";
const HIDING_PATTERN = /^hid(?:e|ing)\b/iu;

/** @typedef {foundry.canvas.sources.PointVisionSource.Any} VisionSource */
/** @typedef {foundry.canvas.groups.CanvasVisibility.TestObject | undefined} DetectTarget */
/** @typedef {InstanceType<typeof foundry.canvas.placeables.Token>} TokenObject */

/**
 * Is this actor's Hiding good enough to beat lightless vision (RULES §4: proficient only)?
 * @param {Actor.Implementation | null} actor
 * @returns {boolean}
 */
function hidesFromLightless(actor) {
  return holdsAbility(actor, CAP_HIDING, HIDING_PATTERN);
}

/**
 * The token a vision source belongs to, or null for a source that is none's.
 * @param {VisionSource | null | undefined} visionSource
 * @returns {TokenObject | null}
 */
const sourceToken = (visionSource) => {
  const object = visionSource?.object;
  return object instanceof foundry.canvas.placeables.Token ? object : null;
};

/**
 * Does the perceiving token currently carry this status?
 * @param {VisionSource | null | undefined} visionSource
 * @param {string} status
 * @returns {boolean}
 */
const srcHas = (visionSource, status) => sourceToken(visionSource)?.document.hasStatusEffect(status) ?? false;

/**
 * Is the perceiving token deafened, by that condition or by one that carries it?
 * @param {VisionSource | null | undefined} visionSource
 * @returns {boolean}
 */
const srcDeaf = (visionSource) =>
  srcHas(visionSource, STATUS_DEAFENED) || conditionSet(sourceToken(visionSource)?.actor?.statuses).has(STATUS_DEAFENED);

/* -------------------------------------------- */
/*  Vision modes — how each sense looks          */
/* -------------------------------------------- */

/**
 * The colour cast of each dim-light sense, as red, green and blue shares from 0 to 1.
 */
const TINTS = Object.freeze({
  // Heat, not light: warm cast, colourless.
  LIGHTLESS: { r: 1.0, g: 0.72, b: 0.55 },
  // Hearing, scent and touch assembled into a picture: flat and cold.
  SHADOWY: { r: 0.72, g: 0.8, b: 1.0 },
  // A returned pulse: colourless and slightly harder-edged.
  ECHOLOCATION: { r: 0.85, g: 0.9, b: 0.85 },
  // Touch alone, for a blinded creature with no other sense: the dimmest, flattest picture.
  BLINDED: { r: 0.6, g: 0.6, b: 0.66 },
});

/**
 * A tint as the `[r, g, b]` triple core's shaders take.
 * @param {{r: number, g: number, b: number}} tint
 * @returns {[number, number, number]}
 */
const rgbOf = ({ r, g, b }) => [r, g, b];

function buildVisionModes() {
  const { VisionMode } = foundry.canvas.perception;
  const shader = foundry.canvas.rendering.shaders.ColorAdjustmentsSamplerShader;

  /**
   * The shared shape of a "sees without light, as dim light" mode. Never
   * remaps DIM to BRIGHT, unlike core's darkvision. `tint` is the only thing
   * that varies.
   * @param {string} id
   * @param {string} label
   * @param {[number, number, number]} tint
   * @param {number} [saturation]
   * @returns {InstanceType<typeof VisionMode>}
   */
  const dimSense = (id, label, tint, saturation = -1) =>
    new VisionMode({
      id,
      label,
      canvas: { shader, uniforms: { contrast: 0, saturation, brightness: 0 } },
      lighting: {
        background: { postProcessingModes: ["SATURATION"], uniforms: { saturation, tint } },
        illumination: { postProcessingModes: ["SATURATION"], uniforms: { saturation, tint } },
        coloration: { postProcessingModes: ["SATURATION"], uniforms: { saturation, tint } },
      },
      vision: {
        darkness: { adaptive: false },
        defaults: { attenuation: 0, contrast: 0, saturation, brightness: 0 },
      },
    });

  return {
    [VISION_MODES.LIGHTLESS]: dimSense(VISION_MODES.LIGHTLESS, "ACKS-LIB.vision.lightless", rgbOf(TINTS.LIGHTLESS)),
    [VISION_MODES.SHADOWY]: dimSense(VISION_MODES.SHADOWY, "ACKS-LIB.vision.shadowy", rgbOf(TINTS.SHADOWY)),
    [VISION_MODES.ECHOLOCATION]: dimSense(VISION_MODES.ECHOLOCATION, "ACKS-LIB.vision.echolocation", rgbOf(TINTS.ECHOLOCATION)),
    [VISION_MODES.BLINDED]: dimSense(VISION_MODES.BLINDED, "ACKS-LIB.vision.blinded", rgbOf(TINTS.BLINDED), -1),
    // The one light-based sense: promotes dim to bright like core's
    // lightAmplification, without its green cast.
    [VISION_MODES.NIGHT]: new VisionMode({
      id: VISION_MODES.NIGHT,
      label: "ACKS-LIB.vision.night",
      canvas: { shader, uniforms: { contrast: 0, saturation: -0.3, brightness: 0.3 } },
      lighting: {
        levels: { [VisionMode.LIGHTING_LEVELS.DIM]: VisionMode.LIGHTING_LEVELS.BRIGHT },
        background: { visibility: VisionMode.LIGHTING_VISIBILITY.REQUIRED },
      },
      vision: {
        darkness: { adaptive: false },
        defaults: { attenuation: 0, contrast: 0, saturation: -0.3, brightness: 0.3 },
      },
    }),
  };
}

/* -------------------------------------------- */
/*  Detection modes — what each sense can find   */
/* -------------------------------------------- */

function buildDetectionModes() {
  const { DetectionMode } = foundry.canvas.perception;
  const TYPES = DetectionMode.DETECTION_TYPES;

  /** Lightless vision: real sight, and Hiding proficiency defeats it. */
  class LightlessVisionDetection extends DetectionMode {
    /**
     * @override
     * @param {VisionSource} visionSource
     * @param {DetectTarget} target
     * @param {unknown} [level]  The level of the target, which core passes since v14 and fvtt-types does not declare.
     * @returns {boolean}
     */
    _canDetect(visionSource, target, level) {
      // @ts-expect-error -- fvtt-types declares core's `_canDetect` with two arguments; v14 core takes the target's level as a third
      if (!super._canDetect(visionSource, target, level)) return false;
      // RULES §4: Hiding proficiency alone defeats it; blind/invisible are
      // already handled by core's SIGHT-mode base.
      if (target instanceof foundry.canvas.placeables.Token) {
        const doc = target.document;
        if (doc.hasStatusEffect(STATUS_HIDDEN) && hidesFromLightless(target.actor)) return false;
      }
      return true;
    }
  }

  /**
   * Shadowy senses: hearing, scent and touch. Fails while deafened, running,
   * or in magical darkness (inherited from core's wall-respecting
   * darkness bail); survives blindness and invisibility.
   */
  class ShadowySensesDetection extends DetectionMode {
    /**
     * @override
     * @param {VisionSource} visionSource
     * @param {DetectTarget} target
     * @param {unknown} [level]  The level of the target, which core passes since v14 and fvtt-types does not declare.
     * @returns {boolean}
     */
    _canDetect(visionSource, target, level) {
      // @ts-expect-error -- fvtt-types declares core's `_canDetect` with two arguments; v14 core takes the target's level as a third
      if (!super._canDetect(visionSource, target, level)) return false;
      if (srcDeaf(visionSource)) return false;
      if (srcHas(visionSource, STATUS_RUNNING)) return false;
      return true;
    }
  }

  /**
   * Echolocation: a sound pulse. Stopped by walls or deafness; not
   * by darkness or invisibility — overrides core's darkness bail, which core
   * keys to `walls` rather than to type.
   */
  class EcholocationDetection extends DetectionMode {
    /**
     * @override
     * @param {VisionSource} visionSource
     * @param {DetectTarget} target
     * @returns {boolean}
     */
    _canDetect(visionSource, target) {
      if (srcHas(visionSource, CONFIG.specialStatusEffects.BURROW)) return false;
      if (srcDeaf(visionSource)) return false;
      if (target instanceof foundry.canvas.placeables.Token && target.document.hasStatusEffect(CONFIG.specialStatusEffects.BURROW)) {
        return false;
      }
      // Deliberately no `visionSource.blinded.darkness` check: a bat in a
      // *darkness* spell hears the room exactly as well as it did before.
      return true;
    }
  }

  /**
   * Mechanoreception (aerial / aquatic / webbed): pressure and vibration
   * through air, water or a web. Not sight, not hearing — darkness, silence and
   * invisibility are all irrelevant; walls are not.
   */
  class MechanoreceptionDetection extends DetectionMode {
    /**
     * @override
     * @param {VisionSource} visionSource
     * @param {DetectTarget} target
     * @returns {boolean}
     */
    _canDetect(visionSource, target) {
      if (srcHas(visionSource, CONFIG.specialStatusEffects.BURROW)) return false;
      const burrowed = target instanceof foundry.canvas.placeables.Token && target.document.hasStatusEffect(CONFIG.specialStatusEffects.BURROW);
      return !burrowed;
    }
  }

  /**
   * Touch: the one claim a blinded creature has on a target, by contact. Stopped
   * only by burrowing, on either side; darkness, deafness and invisibility are
   * irrelevant. Deliberately never calls the base check, which bails on
   * darkness for any wall-respecting mode.
   */
  class TouchDetection extends MechanoreceptionDetection {}

  return {
    [DETECTION_MODES.LIGHTLESS]: new LightlessVisionDetection({
      id: DETECTION_MODES.LIGHTLESS,
      label: "ACKS-LIB.detection.lightless",
      type: TYPES.SIGHT,
      walls: true,
    }),
    // Hearing-based; deafness switches it off.
    [DETECTION_MODES.SHADOWY]: new ShadowySensesDetection({
      id: DETECTION_MODES.SHADOWY,
      label: "ACKS-LIB.detection.shadowy",
      type: TYPES.SOUND,
      walls: true,
    }),
    [DETECTION_MODES.ECHOLOCATION]: new EcholocationDetection({
      id: DETECTION_MODES.ECHOLOCATION,
      label: "ACKS-LIB.detection.echolocation",
      type: TYPES.SOUND, // core's own comment cites echolocation for this type
      walls: true,
    }),
    // Core files tremorsense and movement detection under MOVE.
    [DETECTION_MODES.MECHANORECEPTION]: new MechanoreceptionDetection({
      id: DETECTION_MODES.MECHANORECEPTION,
      label: "ACKS-LIB.detection.mechanoreception",
      type: TYPES.MOVE,
      walls: true,
    }),
    [DETECTION_MODES.TOUCH]: new TouchDetection({
      id: DETECTION_MODES.TOUCH,
      label: "ACKS-LIB.detection.touch",
      type: TYPES.OTHER,
      walls: true,
    }),
  };
}

/* -------------------------------------------- */

/**
 * Register everything with core. Called once at `init`, before any token is
 * drawn — a token referencing a vision mode that is not registered falls back
 * to basic, so this must not be deferred to `ready`.
 */
export function registerPerceptionModes() {
  Object.assign(CONFIG.Canvas.visionModes, buildVisionModes());
  Object.assign(CONFIG.Canvas.detectionModes, buildDetectionModes());
}
