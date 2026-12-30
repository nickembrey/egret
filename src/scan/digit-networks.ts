/** The networks that read a digit: how they are kept, and how they are run. */
import { readFileSync } from 'node:fs'
import { IMAGE_SIDE } from './digit-image'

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

/** The ten digits and one more class: something that is not one digit, such as two digits written
 * into each other. */
export const NOT_ONE_DIGIT = 10
const CLASSES = NOT_ONE_DIGIT + 1

/** A step of a network, from some planes of numbers to others. `kernels` has a square of weights,
 * `side` across, for each pair of an output and an input, and `bias` a number for each output. */
interface Layer {
  inputs: number
  outputs: number
  side: number
  kernels: Float32Array
  bias: Float32Array
}

/** Five convolutions, each with a bias and ReLU, with 2x2 max-pooling after the first, third and
 * fifth, and then a linear layer to eleven scores: the ten digits and "not one digit". */
interface Network {
  convolutions: Layer[]
  linear: Layer
}

const KERNEL_SIDES = [5, 3, 3, 3, 3]
const POOLED = [true, false, true, false, true]

/** What pooling leaves of the picture's side: 28, 14, 7 and 3. */
const LAST_SIDE = 3

let loaded: Network[] | undefined

/** The chances each network gives a 28x28 picture for the eleven classes. */
export function chancesByNetwork(image: Float32Array): Float64Array[] {
  if (image.length !== IMAGE_SIDE ** 2) throw new Error('a digit image is 28 by 28')
  loaded ??= loadNetworks()
  return loaded.map(network => chances(network, image))
}

function chances({ convolutions, linear }: Network, image: Float32Array): Float64Array {
  let planes = image
  let size = IMAGE_SIDE
  for (const [index, layer] of convolutions.entries()) {
    planes = convolve(planes, size, layer)
    if (!POOLED[index]) continue
    planes = pool(planes, size, layer.outputs)
    size = Math.floor(size / 2)
  }
  return asChances(scoresFrom(planes, linear))
}

/** A convolution with zero padding that keeps the size, a bias and ReLU, over planes of `size` x
 * `size`. */
function convolve(input: Float32Array, size: number, layer: Layer): Float32Array {
  const { inputs, outputs, side, kernels, bias } = layer
  const padded = withPadding(input, inputs, size, (side - 1) / 2)
  const wide = size + side - 1
  const area = size * size
  const out = new Float32Array(outputs * area)
  const sums = new Float64Array(area)
  const addFiltered = side === 3 ? addFilteredBy3 : addFilteredBySquare
  for (let output = 0; output < outputs; output++) {
    sums.fill(bias[output]!)
    for (let plane = 0; plane < inputs; plane++) {
      const kernel = (output * inputs + plane) * side * side
      addFiltered(sums, size, padded, plane * wide * wide, kernels, kernel, side)
    }
    for (let index = 0; index < area; index++) {
      out[output * area + index] = sums[index]! > 0 ? sums[index]! : 0
    }
  }
  return out
}

/** Planes with `pad` noughts on every side. */
function withPadding(input: Float32Array, planes: number, size: number, pad: number) {
  const wide = size + 2 * pad
  const padded = new Float32Array(planes * wide * wide)
  for (let plane = 0; plane < planes; plane++) {
    for (let y = 0; y < size; y++) {
      const row = (plane * size + y) * size
      padded.set(input.subarray(row, row + size), (plane * wide + y + pad) * wide + pad)
    }
  }
  return padded
}

/** Adds to `sums` one padded plane as a 3x3 kernel filters it. Most of the reader's time is spent
 * here, so the nine taps are written out. */
function addFilteredBy3(
  sums: Float64Array,
  size: number,
  padded: Float32Array,
  plane: number,
  kernels: Float32Array,
  kernel: number,
): void {
  const wide = size + 2
  const k0 = kernels[kernel]!
  const k1 = kernels[kernel + 1]!
  const k2 = kernels[kernel + 2]!
  const k3 = kernels[kernel + 3]!
  const k4 = kernels[kernel + 4]!
  const k5 = kernels[kernel + 5]!
  const k6 = kernels[kernel + 6]!
  const k7 = kernels[kernel + 7]!
  const k8 = kernels[kernel + 8]!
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
}

/** The same for a kernel of any side. */
function addFilteredBySquare(
  sums: Float64Array,
  size: number,
  padded: Float32Array,
  plane: number,
  kernels: Float32Array,
  kernel: number,
  side: number,
): void {
  const wide = size + side - 1
  for (let ky = 0; ky < side; ky++) {
    for (let kx = 0; kx < side; kx++) {
      const weight = kernels[kernel + ky * side + kx]!
      for (let y = 0; y < size; y++) {
        let from = plane + (y + ky) * wide + kx
        let at = y * size
        for (let x = 0; x < size; x++, from++, at++) sums[at]! += weight * padded[from]!
      }
    }
  }
}

/** 2x2 max-pooling; an odd last row and column are dropped. */
function pool(input: Float32Array, size: number, planes: number): Float32Array {
  const side = Math.floor(size / 2)
  const out = new Float32Array(planes * side * side)
  for (let plane = 0; plane < planes; plane++) {
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const from = (plane * size + 2 * y) * size + 2 * x
        out[(plane * side + y) * side + x] = Math.max(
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

function scoresFrom(input: Float32Array, { inputs, outputs, kernels, bias }: Layer): Float64Array {
  const scores = new Float64Array(outputs)
  for (let output = 0; output < outputs; output++) {
    let sum = bias[output]!
    for (let from = 0; from < inputs; from++) {
      sum += input[from]! * kernels[output * inputs + from]!
    }
    scores[output] = sum
  }
  return scores
}

function asChances(scores: Float64Array): Float64Array {
  const top = Math.max(...scores)
  const parts = scores.map(score => Math.exp(score - top))
  const total = parts.reduce((sum, part) => sum + part, 0)
  return parts.map(part => part / total)
}

/** The file begins with eight letters and the number of networks. Then come five numbers for each
 * network, how many planes each of its convolutions makes, and then each network's weights. */
function loadNetworks(): Network[] {
  const file = readFileSync(MODEL)
  if (file.subarray(0, 8).toString('latin1') !== 'PLDIGIT1') {
    throw new Error('the digit reader file is not an Egret digit reader')
  }
  const reader = new NumberReader(file, 8)
  const planes = Array.from({ length: reader.whole() }, () =>
    KERNEL_SIDES.map(() => reader.whole()),
  )
  const networks = planes.map(outputs => readNetwork(reader, outputs))
  if (!reader.atEnd()) {
    throw new Error('the digit reader file has more in it than its heading says')
  }
  return networks
}

function readNetwork(reader: NumberReader, planes: number[]): Network {
  const layer = (inputs: number, outputs: number, side: number): Layer => ({
    inputs,
    outputs,
    side,
    kernels: reader.fractions(outputs * inputs * side * side),
    bias: reader.fractions(outputs),
  })
  return {
    convolutions: planes.map((outputs, index) =>
      layer(planes[index - 1] ?? 1, outputs, KERNEL_SIDES[index]!),
    ),
    linear: layer(planes.at(-1)! * LAST_SIDE ** 2, CLASSES, 1),
  }
}

/** Reads a file's numbers one after another. */
class NumberReader {
  readonly #view: DataView
  #position: number

  constructor(file: Uint8Array, position: number) {
    this.#view = new DataView(file.buffer, file.byteOffset, file.byteLength)
    this.#position = position
  }

  whole(): number {
    this.#position += 4
    return this.#view.getUint32(this.#position - 4, true)
  }

  fractions(length: number): Float32Array {
    const start = this.#position
    this.#position += 2 * length
    if (this.#position > this.#view.byteLength) {
      throw new Error('the digit reader file is cut short')
    }
    return Float32Array.from({ length }, (_unused, index) =>
      fromHalfPrecision(this.#view.getUint16(start + 2 * index, true)),
    )
  }

  atEnd(): boolean {
    return this.#position === this.#view.byteLength
  }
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
