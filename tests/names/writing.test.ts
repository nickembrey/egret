import assert from 'node:assert/strict'
import test from 'node:test'
import { cropToWriting } from '../../src/names/writing'
import { nameBox } from '../support/names'

test('an empty name box holds no writing, a speck of dust in it or not', () => {
  assert.equal(cropToWriting(nameBox()), null)
  assert.equal(cropToWriting(nameBox([400, 50, 2, 2])), null)
})

test("the writing is cut out close, on white and without the box's outline", () => {
  // Two strokes 20 pixels tall, 200 pixels from end to end.
  const writing = cropToWriting(nameBox([100, 40, 60, 20], [240, 40, 60, 20]))!
  // A tenth of their height is left around them.
  assert.deepEqual([writing.width, writing.height], [204, 24])
  assert.equal(writing.data[0], 255, 'paper is white')
  assert.ok(writing.data[12 * 204 + 30]! < 60, 'ink stays dark')
  assert.equal(writing.data[12 * 204 + 100], 255, 'between the strokes is paper')
})

test('a sliver of the outline is not writing, and a stroke of its size lower down is', () => {
  // The outline shows along the top of a page that sits slightly off.
  assert.equal(cropToWriting(nameBox([100, 9, 400, 2])), null)
  const { width, height } = cropToWriting(nameBox([100, 50, 400, 2]))!
  assert.deepEqual([width, height], [400, 2])
})
