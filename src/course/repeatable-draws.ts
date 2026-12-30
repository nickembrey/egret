/** Draws that come out the same each time for the same seed, so a paper on show keeps its numbers
 * while it is edited. */
export function repeatableDraws(seed: number): (exclusiveMaximum: number) => number {
  let state = seed >>> 0
  return most => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * most)
  }
}
