import { readFileSync } from 'node:fs'

// The digit reader's weights, models/digit-reader.bin (5,392,584 bytes,
// SHA-256 e0254c86661a316197c8f420c9a496a4151caae79005ebd7e39643576e8b1434),
// are fixed data: nothing in this repository builds or refreshes them. They
// are six convolutional networks of 449,371 numbers each, trained for
// Egret in November 2026 on:
// - handwritten digits of the NIST Special Database 19 as QMNIST prepares
//   them (https://github.com/facebookresearch/qmnist, BSD-style licence,
//   copyright Facebook, Inc. and its affiliates): QMNIST's reconstruction of
//   the 60,000 MNIST training digits, and the digits of 1,231 further NIST
//   writers;
// - the scanned digits of ten writers of kensanata/numbers, set 1
//   (https://github.com/kensanata/numbers, CC0 1.0);
// - the pen traces of 27 writers of the UCI "Pen-Based Recognition of
//   Handwritten Digits" set (E. Alpaydin and F. Alimoglu,
//   https://doi.org/10.24432/C5MG6K, CC BY 4.0);
// - the pen traces of the 40 training writers of "UJI Pen Characters
//   (Version 2)" (D. Llorens, F. Prat, A. Marzal, J. M. Vilar and others,
//   UCI Machine Learning Repository, dataset 177, CC BY 4.0);
// - the 32x32 bitmaps of the 30 training writers of the UCI "Optical
//   Recognition of Handwritten Digits" set (E. Alpaydin and C. Kaynak,
//   dataset 80, CC BY 4.0);
// - the "Semeion Handwritten Digit" set (Semeion Research Center of Sciences
//   of Communication, Rome, and Tattile, Mairano; UCI dataset 178, CC BY 4.0);
// - digits drawn by program in forms the first set misread: ones with a
//   flag, sevens with a bar, fours open, closed and in two strokes.
// No writer of a training digit wrote any digit the reader was calibrated or
// tested on, where the set names its writers. No digit of a set whose licence
// forbids commercial use trained these weights. The weights themselves are
// Egret's own work, under Egret's licence; the licences above are those of
// the data they learned from. The author keeps a record of how they were made
// and measured.
const MODEL = new URL('../models/digit-reader.bin', import.meta.url)

/** Whatever a reading says, it is graded without the instructor when every
 * network gives the digit read at least this chance. The value was chosen on
 * calibration digits alone (80,694 of NIST's and those of writers of the
 * other sets who trained nothing); the author's record has the counts and
 * what the choice costs. */
export const SURE = 0.99

/** The ten digits and one more class: something that is not one digit, such as two digits written
 * into each other. */
const CLASSES = 11

/** One network: five convolutions (the first 5x5, the others 3x3, each with a
 * bias and ReLU), 2x2 max-pooling after the first, third and fifth, and a
 * linear layer to eleven scores: the ten digits and "not one digit". */
interface Network {
  channels: number[]
  kernels: Float32Array[]
  biases: Float32Array[]
}

/** The number a 16-bit float holds. */
function fromHalfPrecision(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1
  const exponent = (bits >> 10) & 31
  const fraction = bits & 1023
  if (exponent === 0) return sign * fraction * 2 ** -24
  if (exponent === 31) return fraction ? NaN : sign * Infinity
  return sign * (1 + fraction / 1024) * 2 ** (exponent - 15)
}

let networks: Network[] | undefined

function loadNetworks(): Network[] {
  const file = readFileSync(MODEL)
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  if (file.subarray(0, 8).toString('latin1') !== 'PLDIGIT1') {
    throw new Error('the digit reader file is not an Egret digit reader')
  }
  const count = view.getUint32(8, true)
  const found: Network[] = []
  let position = 12
  for (let index = 0; index < count; index++) {
    found.push({
      channels: [0, 1, 2, 3, 4].map(layer => view.getUint32(position + 4 * layer, true)),
      kernels: [],
      biases: [],
    })
    position += 20
  }
  const floats = (length: number) => {
    if (position + 2 * length > file.byteLength) {
      throw new Error('the digit reader file is cut short')
    }
    const out = new Float32Array(length)
    for (let index = 0; index < length; index++) {
      out[index] = fromHalfPrecision(view.getUint16(position + 2 * index, true))
    }
    position += 2 * length
    return out
  }
  for (const network of found) {
    const [a, b, c, d, e] = network.channels as [number, number, number, number, number]
    for (const [outputs, inputs, side] of [
      [a, 1, 5],
      [b, a, 3],
      [c, b, 3],
      [d, c, 3],
      [e, d, 3],
      [CLASSES, e * 9, 1],
    ] as const) {
      network.kernels.push(floats(outputs * inputs * side * side))
      network.biases.push(floats(outputs))
    }
  }
  if (position !== file.byteLength) {
    throw new Error('the digit reader file has more in it than its heading says')
  }
  return found
}

/** A convolution with zero padding that keeps the size, a bias and ReLU, over `channels` planes of
 * `size` x `size`. */
function convolve(
  input: Float32Array,
  channels: number,
  size: number,
  side: number,
  kernels: Float32Array,
  bias: Float32Array,
  outputs: number,
): Float32Array {
  const pad = (side - 1) / 2
  const wide = size + 2 * pad
  const padded = new Float32Array(channels * wide * wide)
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < size; y++) {
      padded.set(
        input.subarray((c * size + y) * size, (c * size + y + 1) * size),
        (c * wide + y + pad) * wide + pad,
      )
    }
  }
  const out = new Float32Array(outputs * size * size)
  const sums = new Float64Array(size * size)
  for (let o = 0; o < outputs; o++) {
    sums.fill(bias[o]!)
    for (let c = 0; c < channels; c++) {
      const k = (o * channels + c) * side * side
      const plane = c * wide * wide
      if (side === 3) {
        // Most of the reader's time is spent here, so the nine taps are written out.
        const k0 = kernels[k]!
        const k1 = kernels[k + 1]!
        const k2 = kernels[k + 2]!
        const k3 = kernels[k + 3]!
        const k4 = kernels[k + 4]!
        const k5 = kernels[k + 5]!
        const k6 = kernels[k + 6]!
        const k7 = kernels[k + 7]!
        const k8 = kernels[k + 8]!
        for (let y = 0; y < size; y++) {
          let top = plane + y * wide
          let middle = top + wide
          let bottom = middle + wide
          let at = y * size
          for (let x = 0; x < size; x++, top++, middle++, bottom++, at++) {
            sums[at]! +=
              k0 * padded[top]! +
              k1 * padded[top + 1]! +
              k2 * padded[top + 2]! +
              k3 * padded[middle]! +
              k4 * padded[middle + 1]! +
              k5 * padded[middle + 2]! +
              k6 * padded[bottom]! +
              k7 * padded[bottom + 1]! +
              k8 * padded[bottom + 2]!
          }
        }
      } else {
        for (let ky = 0; ky < side; ky++) {
          for (let kx = 0; kx < side; kx++) {
            const weight = kernels[k + ky * side + kx]!
            for (let y = 0; y < size; y++) {
              let from = plane + (y + ky) * wide + kx
              let at = y * size
              for (let x = 0; x < size; x++, from++, at++) sums[at]! += weight * padded[from]!
            }
          }
        }
      }
    }
    const start = o * size * size
    for (let index = 0; index < size * size; index++) {
      out[start + index] = sums[index]! > 0 ? sums[index]! : 0
    }
  }
  return out
}

/** 2x2 max-pooling; an odd last row and column are dropped. */
function pool(input: Float32Array, channels: number, size: number): Float32Array {
  const side = Math.floor(size / 2)
  const out = new Float32Array(channels * side * side)
  for (let c = 0; c < channels; c++) {
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const from = (c * size + 2 * y) * size + 2 * x
        out[(c * side + y) * side + x] = Math.max(
          input[from]!,
          input[from + 1]!,
          input[from + size]!,
          input[from + size + 1]!,
        )
      }
    }
  }
  return out
}

/** One network's chances for the eleven classes. */
function chances(network: Network, image: Float32Array): Float64Array {
  const [a, b, c, d, e] = network.channels as [number, number, number, number, number]
  const [k, bias] = [network.kernels, network.biases]
  let planes = pool(convolve(image, 1, 28, 5, k[0]!, bias[0]!, a), a, 28)
  planes = convolve(planes, a, 14, 3, k[1]!, bias[1]!, b)
  planes = pool(convolve(planes, b, 14, 3, k[2]!, bias[2]!, c), c, 14)
  planes = convolve(planes, c, 7, 3, k[3]!, bias[3]!, d)
  planes = pool(convolve(planes, d, 7, 3, k[4]!, bias[4]!, e), e, 7)
  const linear = k[5]!
  const scores = new Float64Array(CLASSES)
  let top = -Infinity
  let total = 0
  for (let index = 0; index < CLASSES; index++) {
    let sum = bias[5]![index]!
    for (let from = 0; from < planes.length; from++) {
      sum += planes[from]! * linear[index * planes.length + from]!
    }
    scores[index] = sum
    if (sum > top) top = sum
  }
  for (let index = 0; index < CLASSES; index++) {
    scores[index] = Math.exp(scores[index]! - top)
    total += scores[index]!
  }
  return scores.map(score => score / total)
}

/** What the reader makes of one symbol. `digit` is the likeliest digit.
 * `confidence` is the least chance any of the networks gives that digit, 0 to
 * 1, and `sure` says whether it reaches SURE. `seen` gives, for each digit 0
 * to 9, the greatest chance any one network gives it. */
/** `single` is false when the networks, taken together, find the symbol likelier to be no one digit
 * (two written into each other, say) than any digit. */
interface DigitReading {
  digit: number
  confidence: number
  sure: boolean
  seen: number[]
  single: boolean
}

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

/** Reads a 28x28 image of one symbol (white on black, 0 to 1, as `normalize` in read.ts makes it).
 */
export function readDigit(image: Float32Array): DigitReading {
  if (image.length !== 784) throw new Error('a digit image is 28 by 28')
  networks ??= loadNetworks()
  const each = networks.map(network => chances(network, image))
  let digit = 0
  let best = -1
  for (let candidate = 0; candidate < 10; candidate++) {
    const mean = each.reduce((sum, one) => sum + one[candidate]!, 0) / each.length
    if (mean > best) {
      best = mean
      digit = candidate
    }
  }
  const confidence = Math.min(...each.map(one => one[digit]!))
  const seen = Array.from({ length: 10 }, (_unused, candidate) =>
    Math.max(...each.map(one => one[candidate]!)),
  )
  const notOne = each.reduce((sum, one) => sum + one[CLASSES - 1]!, 0) / each.length
  return { digit, confidence, sure: confidence >= SURE, seen, single: notOne <= best }
}
