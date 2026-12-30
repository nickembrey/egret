/** Reads one digit, and says how surely. */
import { chancesByNetwork, NOT_ONE_DIGIT } from './digit-networks'

/** Whatever a reading says, it is graded without the instructor when every
 * network gives the digit read at least this chance. The value was chosen on
 * calibration digits alone (80,694 of NIST's and those of writers of the
 * other sets who trained nothing); the author's record has the counts and
 * what the choice costs. */
export const SURE = 0.99

/** A number read as something other than the right answer is graded wrong
 * without the instructor only when no network gives the right answer's digit
 * even this chance, at every place where the two differ. It is the mildest
 * level at which the calibration sets left no digit that could be read either
 * way among right answers graded wrong unseen; the record named above has
 * the tables ("Using the right answer"). */
export const SEEN = 1e-4

/** A reading that is the paper's right answer is graded right without the
 * instructor when every network gives each of its digits at least this
 * chance, which is less than SURE asks. For such a reading to be a mistake,
 * a wrong answer must have been misread as exactly the right one, which is
 * far rarer than a misreading of any kind, and the mistake takes nothing from
 * any student. It is the lowest level at which, on the calibration writers,
 * fewer than one wrong answer in 7,500 was graded right this way when wrong
 * answers differ from the right one by any digit; the record named above has
 * the tables ("The decision rule"), and what the level cost on writers kept
 * out of calibration, which was more. */
export const MATCH = 0.9

/** What the reader makes of one symbol. */
interface DigitReading {
  /** The likeliest digit. */
  digit: number
  /** The least chance any of the networks gives that digit, 0 to 1. */
  confidence: number
  /** Whether that chance reaches SURE. */
  sure: boolean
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
    sure: confidence >= SURE,
    seen: DIGITS.map(of => Math.max(...networks.map(chances => chances[of]!))),
    single: meanChance(NOT_ONE_DIGIT) <= best,
  }
}
