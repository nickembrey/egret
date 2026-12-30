import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { writeWhole } from '../../src/storage/data-folder'
import { moveToRemoved } from '../../src/storage/removed'
import { emptyFolder } from '../support/data'

/** Files that each say where they were, two of them with one name and one named as the course's
 * outline is. */
const FILES = [
  ['a', 'x.txt'],
  ['b', 'x.txt'],
  ['a', 'course.json'],
] as const

/** A data folder whose files were set aside in January 2026, with the outline of the course as it
 * was. `folder` is the name of the folder they are in now. */
async function folderWithRemoved() {
  const data = await emptyFolder()
  for (const [folder, name] of FILES) await writeWhole(data, `${folder}/${name}`, folder, name)
  const moved = [...FILES.map(file => [...file]), ['a', 'gone.txt']]
  const keepOutline = (made: string) => writeWhole(data, 'outline', 'Removed', made, 'course.json')
  const now = new Date(2026, 0, 2, 3, 4, 5)
  const folder = await moveToRemoved(data, 'Week 1: old', moved, keepOutline, now)
  return { data, folder }
}

test('things set aside are in a folder named by the time and by what they were', async () => {
  const { folder } = await folderWithRemoved()
  assert.equal(folder, '2026-01-02 03.04.05 Week 1 old')
})

test("no thing set aside takes another's place, or that of the outline kept with them", async () => {
  const { data, folder } = await folderWithRemoved()
  const kept = (name: string) => readFile(join(data, 'Removed', folder, name), 'utf8')
  assert.equal(await kept('x.txt'), 'a/x.txt')
  assert.equal(await kept('2 x.txt'), 'b/x.txt')
  assert.equal(await kept('course.json'), 'outline')
  assert.equal(await kept('2 course.json'), 'a/course.json')
  assert.deepEqual(await readdir(join(data, 'a')), [])
  assert.deepEqual(await readdir(join(data, 'b')), [])
})

test('nothing is moved out through a link, and then the outline is not written either', async () => {
  const data = await emptyFolder()
  const outside = await emptyFolder()
  await mkdir(join(outside, 'in'))
  await writeFile(join(outside, 'in', 'theirs.txt'), 'theirs')
  await symlink(join(outside, 'in'), join(data, 'linked'))
  await assert.rejects(
    moveToRemoved(data, 'linked', [['linked', 'theirs.txt']], async () =>
      assert.fail('nothing is written'),
    ),
    /link/,
  )
  assert.deepEqual(await readdir(join(outside, 'in')), ['theirs.txt'])
})

test('the outline is written before anything is moved, so a failure there moves nothing', async () => {
  const data = await emptyFolder()
  await writeWhole(data, 'words', 'a', 'x.txt')
  const noRoom = () => Promise.reject(new Error('the disk is full'))
  await assert.rejects(moveToRemoved(data, 'a', [['a', 'x.txt']], noRoom), /disk is full/)
  assert.equal(await readFile(join(data, 'a', 'x.txt'), 'utf8'), 'words')
})
