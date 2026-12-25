// @ts-check
/** The world setting of the mounted overlay (RR p. 308), read by each file that hangs off it. */
import { overlayGate } from "../settings.mjs";
import { SETTINGS } from "../constants.mjs";

/** Whether the `overlayMounted` world setting is on. */
export const overlayEnabled = overlayGate(SETTINGS.OVERLAY_MOUNTED);
