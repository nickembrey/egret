/** Reads one digit, and says how surely. */
import { chancesByNetwork, NOT_ONE_DIGIT } from './digit-networks'

/** What the reader makes of one symbol. */
interface DigitReading {
  /** The likeliest digit. */
  digit: number
  /** The least chance any of the networks gives that digit, 0 to 1. */
  confidence: number
  /** For each digit 0 to 9, the greatest chance any one network gives it. */
  seen: number[]
  /** False when the networks, taken together, find the symbol likelier to be no one digit (two
   * written into each other, say) than any digit. */
  single: boolean
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

/** Reads a 28x28 image of one symbol (white on black, 0 to 1, as `digitImage` makes it). */
export function readDigit(image: Float32Array): DigitReading {
  const networks = chancesByNetwork(image)
  const meanChance = (of: number) =>
    networks.reduce((sum, chances) => sum + chances[of]!, 0) / networks.length
  const means = DIGITS.map(meanChance)
  const best = Math.max(...means)
  const digit = means.indexOf(best)
  const confidence = Math.min(...networks.map(chances => chances[digit]!))
  return {
    digit,
    confidence,
    seen: DIGITS.map(of => Math.max(...networks.map(chances => chances[of]!))),
    single: meanChance(NOT_ONE_DIGIT) <= best,
  }
}
