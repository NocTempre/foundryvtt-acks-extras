/**
 * One writer per market, writing in order. A market's lists (the market log,
 * the goods ledger, the import orders, the commissions, the item searches and
 * the venture lists `goods.actions`, `goods.ventures`, `goods.solicitations`)
 * are replaced whole on every write, so two clients that each compute the new
 * array from their own copy of the document lose the earlier write. Two rules
 * keep the lists whole for the goods engine's writes: while a GM is connected
 * every one reaches the market on that GM's client (`writerElsewhere` and
 * `executeAsGM`, lib/sockets.mjs), and on the client that writes, one market's
 * writes run one at a time (`serializeMarketWrite`), each reading the document
 * only once the one before it has landed.
 */
/** The tail of each market's write chain, keyed by the location's uuid. */
const tails = new Map();

/**
 * Run `write` once every write already queued on this market has settled, and
 * return its result. The function reads the market's documents itself, so it
 * sees what the writes before it saved. A throw rejects the caller's promise
 * and leaves the chain open for the next write. A write never queues another
 * write on the same market from inside itself: the inner one would wait on
 * the outer.
 * @param {{uuid: string}} location  The market's location actor.
 * @param {() => Promise<*>} write   Reads the market and writes it.
 * @returns {Promise<*>} What `write` returned.
 */
export function serializeMarketWrite(location, write) {
  const key = location?.uuid ?? "";
  const run = (tails.get(key) ?? Promise.resolve()).then(write);
  const tail = run.then(
    () => {},
    () => {}
  );
  tails.set(key, tail);
  tail.then(() => {
    if (tails.get(key) === tail) tails.delete(key);
  });
  return run;
}
