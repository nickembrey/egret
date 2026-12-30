import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileNameFrom, unusedName, writeWhole } from '../../src/storage/data-folder'
import { emptyFolder } from '../support/data'

test('a file name made from text is one that any folder can hold', () => {
  for (const [text, name] of [
    ['../../etc/passwd', 'etc passwd'],
    ['Week 1: loops?', 'Week 1 loops'],
    ['.hidden', 'hidden'],
    ['a\u0000b.', 'a b'],
    // Nothing is left of this one, so it gets the name to use otherwise.
    [' ', 'file'],
    // A long name is cut, and keeps its ending.
    [`${'é'.repeat(200)}.pdf`, `${'é'.repeat(88)}.pdf`],
  ] as const) {
    assert.equal(fileNameFrom(text, 'file'), name)
  }
})

test('a name that is taken is given a number', async () => {
  const data = await emptyFolder()
  await writeWhole(data, 'one', 'course', 'Plan.txt')
  assert.equal(await unusedName(data, ['course'], 'Plan.txt'), 'Plan 2.txt')
  assert.equal(await unusedName(data, ['course'], 'Other.txt'), 'Other.txt')
})

test('writing a file touches no other, not even one named as a half-written file is', async () => {
  const data = await emptyFolder()
  await writeWhole(data, 'theirs', 'course', 'notes.txt.new')
  await writeWhole(data, 'two', 'course', 'notes.txt')
  const names = await readdir(join(data, 'course'))
  assert.deepEqual(names.sort(), ['notes.txt', 'notes.txt.new'])
  assert.equal(await readFile(join(data, 'course', 'notes.txt.new'), 'utf8'), 'theirs')
})
