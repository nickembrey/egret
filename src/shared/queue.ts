/** Work that has to be done one piece after another. */

/** The last piece of work begun under each key. */
const lastTurns = new Map<string, Promise<unknown>>()

/** Runs work that has the same key one piece after another, in the order it was asked for. A piece
 * that fails does not hold up the next one.
 *
 * Work that waits for other work inside it needs another key, or it would wait for itself. */
export function inTurn<T>(key: string, work: () => Promise<T>): Promise<T> {
  const turn = (lastTurns.get(key) ?? Promise.resolve()).catch(() => undefined).then(work)
  lastTurns.set(key, turn)
  return turn
}
