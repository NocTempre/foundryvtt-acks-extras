// @ts-check
/**
 * Opens the Blood sacrifice window for a character, and what other modules reach of it.
 */
import { VICTIM_KINDS } from "./sacrifice.mjs";

/**
 * Open the Blood sacrifice window for a caster; one window per caster. The window's file is read on first use.
 * @param {Actor} actor
 */
export async function openSacrifice(actor) {
  const { SacrificeWindow } = await import("./apps/sacrifice-window.mjs");
  return SacrificeWindow.open(actor);
}

/** The API, `acksExtras.magic.sacrifice`: open the window for a caster. */
export const sacrificeApi = {
  VICTIM_KINDS,
  /** Open the Blood sacrifice window for a character; one window per caster. */
  open: openSacrifice,
};
