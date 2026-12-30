import assert from 'node:assert/strict'
import test from 'node:test'
import { SURE } from '../../src/grades/sureness'
import { readDigit } from '../../src/scan/digits'

test('the digit reader opens its networks, and is sure of nothing when nothing is written', () => {
  // A picture of 28 by 28 samples, all of them paper.
  const reading = readDigit(new Float32Array(784))
  assert.ok(reading.confidence < SURE)
  assert.equal(reading.seen.length, 10)
})
