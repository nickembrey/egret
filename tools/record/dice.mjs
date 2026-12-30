/** Whole numbers from 0 up to `most`, the same ones each time for the same seed. */
export function dice(seed) {
  let state = seed >>> 0
  return most => {
    state = (state + 0x9e3779b9) >>> 0
    let mixed = Math.imul(state ^ (state >>> 16), 0x21f0aaad)
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97)
    return ((mixed ^ (mixed >>> 15)) >>> 0) % most
  }
}
