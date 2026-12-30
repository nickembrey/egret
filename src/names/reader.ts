/** Reads the name written in a picture of a name box. */
import { readFile } from 'node:fs/promises'
import { createCanvas } from '@napi-rs/canvas'
import type { Gray } from '../scan/pixels'
import { cropToWriting } from './writing'

// The name reader is PaddleOCR's PP-OCRv6 medium text-line recognizer, as
// PaddlePaddle publishes it for ONNX, unchanged (Apache-2.0):
// https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_rec_onnx at revision
// 50c7eacafc52fa7bcf4194e8cd08e46f8558504b. models/name-reader holds its two
// files:
// - inference.onnx, the model (76,554,979 bytes, SHA-256
//   9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba);
// - inference.yml, its own description (150,580 bytes, SHA-256
//   991b700facf5b50a7de193468207d5f4255b538dde0d312ae3b7c7a9b6873129): how a
//   picture is prepared and which character each output stands for.
// It reads one line of print or handwriting in one pass, and runs on
// onnxruntime-web (MIT), ONNX Runtime compiled to WebAssembly. It uses no
// network, and no picture leaves this computer.
const MODEL = new URL('../models/name-reader/', import.meta.url)

/** The characters the model can write, in its own order, from the list in its
 * description: one YAML scalar a line, plain or in single quotes. */
export function modelAlphabet(description: string): string[] {
  const lines = description.split('\n')
  const start = lines.findIndex(line => line.trim() === 'character_dict:')
  const listed: string[] = []
  for (let at = start + 1; start >= 0 && lines[at]?.startsWith('  - '); at++) {
    const scalar = lines[at]!.slice(4)
    if (scalar.startsWith('"')) {
      throw new Error("the name reader's character list is written in a way Egret does not read")
    }
    listed.push(scalar.startsWith("'") ? scalar.slice(1, -1).replaceAll("''", "'") : scalar)
  }
  if (!listed.length) throw new Error("the name reader's description has no character list")
  // Output 0 means "no character here"; the list follows; a space comes last.
  return ['', ...listed, ' ']
}

/** The text in the model's output: at each step the likeliest character,
 * repeats and "no character" dropped (CTC's greedy decoding). */
export function textFromScores(
  scores: ArrayLike<number>,
  steps: number,
  classes: number,
  alphabet: readonly string[],
): string {
  if (classes !== alphabet.length) {
    throw new Error(
      `the name reader's character list (${alphabet.length}) does not fit its model (${classes})`,
    )
  }
  let text = ''
  let last = 0
  for (let step = 0; step < steps; step++) {
    let best = 0
    for (let choice = 1; choice < classes; choice++) {
      if (scores[step * classes + choice]! > scores[step * classes + best]!) best = choice
    }
    if (best !== last && best !== 0) text += alphabet[best]
    last = best
  }
  return text.replace(/\s+/g, ' ').trim()
}

/** The model takes a picture this many pixels high, and at least this wide. */
const HEIGHT = 48
const LEAST_WIDTH = 320

/** A name box is about nine times as wide as it is high; writing more than forty times as wide as
 * high is a line, not a name, and the model's time grows with the width. */
const WIDEST_PICTURE = HEIGHT * 40

/** The picture as the model takes it, its width in proportion: each value from -1 (black) to 1
 * (white), in three equal planes. */
function modelInput(writing: Gray): { values: Float32Array; width: number } {
  const drawn = Math.max(1, Math.ceil((writing.width * HEIGHT) / writing.height))
  const width = Math.max(LEAST_WIDTH, drawn)
  const small = drawnAt(writing, drawn, HEIGHT)
  const values = new Float32Array(3 * HEIGHT * width)
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < drawn; x++) {
      const value = small[(y * drawn + x) * 4]! / 127.5 - 1
      for (let plane = 0; plane < 3; plane++) values[(plane * HEIGHT + y) * width + x] = value
    }
  }
  return { values, width }
}

/** The picture at another size, as red, green, blue and opacity for each pixel. */
function drawnAt(picture: Gray, width: number, height: number): Uint8ClampedArray {
  const from = createCanvas(picture.width, picture.height)
  const source = from.getContext('2d')
  const pixels = source.createImageData(picture.width, picture.height)
  picture.data.forEach((value, at) => {
    pixels.data.set([value, value, value, 255], at * 4)
  })
  source.putImageData(pixels, 0, 0)
  const target = createCanvas(width, height).getContext('2d')
  target.imageSmoothingEnabled = true
  target.imageSmoothingQuality = 'high'
  target.drawImage(from, 0, 0, width, height)
  return target.getImageData(0, 0, width, height).data
}

/** Reads the name written in a picture of the name box; empty when nothing is written. */
export type NameReader = (picture: Gray) => Promise<string>

let loadedReader: Promise<NameReader> | undefined

/** The name reader, loaded the first time a name is read and kept. One that did not load is tried
 * again next time. */
export function nameReader(): Promise<NameReader> {
  loadedReader ??= loadReader().catch(error => {
    loadedReader = undefined
    throw error
  })
  return loadedReader
}

async function loadReader(): Promise<NameReader> {
  // Loaded only now, since most of what Egret does reads no name.
  const ort = await import('onnxruntime-web')
  const model = await readFile(new URL('inference.onnx', MODEL))
  const alphabet = modelAlphabet(await readFile(new URL('inference.yml', MODEL), 'utf8'))
  // The package supports one thread in Node.
  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(model)
  return async picture => {
    const writing = cropToWriting(picture)
    // Nothing written, or a line far too long and thin to be a name, is nothing that can be read.
    if (!writing || (writing.width * HEIGHT) / writing.height > WIDEST_PICTURE) return ''
    const { values, width } = modelInput(writing)
    const input = new ort.Tensor('float32', values, [1, 3, HEIGHT, width])
    const outputs = await session.run({ [session.inputNames[0]!]: input })
    const { data, dims } = Object.values(outputs)[0]!
    return textFromScores(data as Float32Array, dims[1]!, dims[2]!, alphabet)
  }
}
