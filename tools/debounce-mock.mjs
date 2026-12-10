/**
 * `foundry.utils.debounce` for suites that run code which schedules a trailing
 * call through it: the same timer Foundry's `common/utils/helpers.mjs` keeps.
 * Each call to the wrapper resets the timer, the callback runs `delay`
 * milliseconds after the last call with that call's arguments and `this`, and
 * `.cancel()` drops a pending call.
 */
export function debounce(callback, delay) {
  let timeoutId;
  function debounced(...args) {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => {
      callback.apply(this, args);
    }, delay);
  }
  debounced.cancel = function () {
    clearTimeout(timeoutId);
  };
  return debounced;
}
