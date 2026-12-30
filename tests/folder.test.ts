import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { unusedName, fileNameFrom, writeWhole } from '../src/storage/data-folder'
import { moveToRemoved } from '../src/storage/removed'

test('a name made from text can stand in any folder, and never takes the place of one that is there', async () => {
  assert.deepEqual(
    [
      '../../etc/passwd',
      'Week 1: loops?',
      '.hidden',
      ' ',
      'a\u0000b.',
      `${'é'.repeat(200)}.pdf`,
    ].map(text => fileNameFrom(text, 'file')),
    ['etc passwd', 'Week 1 loops', 'hidden', 'file', 'a b', `${'é'.repeat(88)}.pdf`],
  )
  const data = await mkdtemp(join(tmpdir(), 'egret-folder-'))
  await writeWhole(data, 'one', 'course', 'Plan.txt')
  assert.equal(await unusedName(data, ['course'], 'Plan.txt'), 'Plan 2.txt')
  // Writing a file touches no other, one with the name a half-written file has included.
  await writeWhole(data, 'theirs', 'course', 'notes.txt.new')
  await writeWhole(data, 'two', 'course', 'notes.txt')
  assert.deepEqual(
    [
      (await readdir(join(data, 'course'))).sort(),
      await readFile(join(data, 'course', 'notes.txt.new'), 'utf8'),
    ],
    [['Plan.txt', 'notes.txt', 'notes.txt.new'], 'theirs'],
  )
  assert.equal(await unusedName(data, ['course'], 'Other.txt'), 'Other.txt')
})

test("things set aside keep what they hold, and none takes another's place or that of the outline kept beside them", async () => {
  const data = await mkdtemp(join(tmpdir(), 'egret-folder-'))
  const now = new Date(2026, 0, 2, 3, 4, 5)
  for (const [folder, name] of [
    ['a', 'x.txt'],
    ['b', 'x.txt'],
    ['a', 'course.json'],
  ] as const) {
    await writeWhole(data, `${folder}/${name}`, folder, name)
  }
  const folder = await moveToRemoved(
    data,
    'Week 1: old',
    [
      ['a', 'x.txt'],
      ['b', 'x.txt'],
      ['a', 'course.json'],
      ['a', 'gone.txt'],
    ],
    made => writeWhole(data, 'outline', 'Removed', made, 'course.json'),
    now,
  )
  assert.equal(folder, '2026-01-02 03.04.05 Week 1 old')
  const kept = async (name: string) => readFile(join(data, 'Removed', folder, name), 'utf8')
  assert.deepEqual(
    [
      await kept('x.txt'),
      await kept('2 x.txt'),
      await kept('course.json'),
      await kept('2 course.json'),
    ],
    ['a/x.txt', 'b/x.txt', 'outline', 'a/course.json'],
  )
  assert.deepEqual([await readdir(join(data, 'a')), await readdir(join(data, 'b'))], [[], []])
  // Nothing is moved out through a link, and what is written first is not written when a thing
  // cannot be moved.
  const outside = await mkdtemp(join(tmpdir(), 'egret-outside-'))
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
