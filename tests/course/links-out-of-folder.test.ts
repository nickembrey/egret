import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, rename, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { addressToAdd, bytes, itemsOfClass, openCourse } from '../support/course'
import { emptyFolder } from '../support/data'

/** A course whose class has a file, b.txt, and whose folder of files has then become a link to a
 * place with a folder and file of the same names. */
async function openLinkedCourse(t: TestContext) {
  const opened = await openCourse(t, 'One')
  await opened.addFile('b.txt', bytes('mine'), 'labs')
  const outside = await emptyFolder()
  await rename(join(opened.data, 'course'), join(opened.data, 'kept'))
  await symlink(outside, join(opened.data, 'course'))
  await mkdir(join(outside, 'One'))
  await writeFile(join(outside, 'One', 'b.txt'), 'theirs')
  const requireUntouched = async () => {
    assert.deepEqual(await readdir(outside), ['One'])
    assert.deepEqual(await readdir(join(outside, 'One')), ['b.txt'])
    assert.equal(await readFile(join(outside, 'One', 'b.txt'), 'utf8'), 'theirs')
  }
  return { ...opened, requireUntouched }
}

test('a file taken out of a class is not removed through a link', async t => {
  const { saveInVain, requireUntouched } = await openLinkedCourse(t)
  const { error } = await saveInVain(course => {
    itemsOfClass({ course }).length = 0
  })
  assert.match(error, /link/)
  await requireUntouched()
})

test('a file added to a class is not written through a link', async t => {
  const { egret, requireUntouched } = await openLinkedCourse(t)
  const { error } = await egret.refusal(addressToAdd('a.txt', 'labs'), bytes('x'))
  assert.match(error, /link/)
  await requireUntouched()
})
