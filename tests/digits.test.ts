import assert from 'node:assert/strict'
import test from 'node:test'
import { readDigit } from '../src/scan/digits'

test('the digit reader loads its weights and is sure of nothing when nothing is written', () => {
  const reading = readDigit(new Float32Array(784))
  assert.equal(reading.sure, false)
  assert.equal(reading.seen.length, 10)
})
