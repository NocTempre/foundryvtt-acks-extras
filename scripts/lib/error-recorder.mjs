// @ts-check
/* global Hooks */
/**
 * Keeps this session's uncaught errors for the problem report (`report-data.mjs`).
 *
 * It is the FIRST import of `scripts/module.mjs` and listens as it is
 * evaluated, so an error thrown in `init` or `setup` is held. It hears what
 * reaches the window uncaught and what Foundry caught in a hook or a render
 * (the `error` hook). `console` is never wrapped, so an error a feature caught
 * and logged itself is in the browser console alone.
 */
import { createErrorList } from "./report-logic.mjs";

const list = createErrorList();
let phase = "load";
/** @param {string} name */
const enter = (name) => {
  phase = name;
};

/** The errors held, oldest first. */
export const recordedErrors = () => list.entries();

/** How many errors were let go to hold the rest. */
export const droppedErrors = () => list.dropped();

// The Node test harness defines neither a window nor Hooks.
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("error", (event) => {
    // A picture or a script that failed to load carries no error.
    if (event.error) list.add(phase, event.error);
  });
  window.addEventListener("unhandledrejection", (event) => {
    list.add(phase, event.reason);
  });
}
if (typeof Hooks !== "undefined") {
  // The platform's types leave this hook out.
  const hooks = /** @type {{on: (name: string, heard: (location: string, error: unknown) => void) => unknown}} */ (/** @type {unknown} */ (Hooks));
  hooks.on("error", (_location, error) => {
    list.add(phase, error);
  });
  for (const name of /** @type {const} */ (["init", "setup", "ready"])) {
    Hooks.once(name, () => {
      enter(name);
    });
  }
}
