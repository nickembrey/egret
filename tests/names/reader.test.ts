import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { modelAlphabet, nameReader, textFromScores } from '../../src/names/reader'
import type { Gray } from '../../src/scan/pixels'
import { nameBox } from '../support/names'

const ALPHABET = ['', '!', "'", 'a', 'é', '1', ' ']

test("the model's characters are read from the description it is published with", () => {
  const description = [
    'PostProcess:',
    '  name: CTCLabelDecode',
    '  character_dict:',
    "  - '!'",
    "  - ''''",
    '  - a',
    '  - é',
    "  - '1'",
    '',
  ].join('\n')
  // Before those listed comes "no character here", and after them a space.
  assert.deepEqual(modelAlphabet(description), ALPHABET)
  assert.throws(() => modelAlphabet('PostProcess:\n  name: CTCLabelDecode\n'), /no character list/)
})

/** The model's output when it is sure of one character at each step, given by its place in the
 * alphabet. */
function scoresFor(steps: number[]): Float32Array {
  const scores = new Float32Array(steps.length * ALPHABET.length)
  steps.forEach((choice, step) => {
    scores[step * ALPHABET.length + choice] = 0.9
  })
  return scores
}

test("a character repeated in the model's output is one, unless a step without any is between", () => {
  // é, é again (the same letter), nothing, a, a space, a, nothing, and a (a second a).
  const steps = [4, 4, 0, 3, 6, 3, 0, 3]
  assert.equal(textFromScores(scoresFor(steps), steps.length, ALPHABET.length, ALPHABET), 'éa aa')
})

test('a character list that does not fit the model is refused', () => {
  assert.throws(
    () => textFromScores(scoresFor([4]), 1, ALPHABET.length, ALPHABET.slice(1)),
    /does not fit its model/,
  )
})

/** A name printed in the name box, in the font Egret sets its papers in. */
function printed(name: string): Gray {
  const font = createRequire(import.meta.url).resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf')
  GlobalFonts.registerFromPath(font, 'Printed')
  const box = nameBox()
  const pen = createCanvas(box.width, box.height).getContext('2d')
  pen.fillStyle = 'white'
  pen.fillRect(0, 0, box.width, box.height)
  pen.fillStyle = 'black'
  pen.font = '40px Printed'
  pen.fillText(name, 60, 66)
  const drawn = pen.getImageData(0, 0, box.width, box.height).data
  return { ...box, data: box.data.map((paper, at) => Math.min(paper, drawn[at * 4]!)) }
}

test('the model that comes with Egret reads the name in a name box', async () => {
  const reader = await nameReader()
  assert.equal(await reader(printed('Ada Example')), 'Ada Example')
  assert.equal(await reader(printed("Renée O'Connor")), "Renée O'Connor")
})

test('nothing is read where nothing is written, or only a line too long and thin', async () => {
  const reader = await nameReader()
  assert.equal(await reader(nameBox()), '')
  assert.equal(await reader(nameBox([20, 50, 700, 4])), '')
})

test('the model is loaded once and kept', async () => {
  assert.equal(await nameReader(), await nameReader())
})
