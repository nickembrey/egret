import assert from 'node:assert/strict'
import test from 'node:test'
import { numbersInWords } from '../../ui/designer/values'

const inWords = (min: string, max: string, step: string) => numbersInWords({ min, max, step })

test('the numbers a paper can get are all named when they are few', () => {
  assert.equal(inWords('2', '4', '1'), 'Each paper gets one of 2, 3, 4.')
})

test('of many numbers the first three and the last are named', () => {
  assert.equal(inWords('9', '15', '1'), 'Each paper gets one of 9, 10, 11 … 15.')
  assert.equal(inWords('0.5', '2', '0.25'), 'Each paper gets one of 0.5, 0.75, 1 … 2.')
  assert.equal(inWords('-3', '3', '1'), 'Each paper gets one of -3, -2, -1 … 3.')
})

test('steps that do not end at the highest number say so', () => {
  assert.equal(inWords('1', '10', '4'), 'Each paper gets one of 1, 5, 9. These steps pass over 10.')
})

test('nothing is said while the numbers make no range', () => {
  assert.equal(inWords('5', '2', '1'), '')
  assert.equal(inWords('', '2', '1'), '')
  assert.equal(inWords('1', '2', '0'), '')
})
