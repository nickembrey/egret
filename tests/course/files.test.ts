import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { Course, Item } from '../../src/course/schema'
import { bytes, itemsOfClass, openCourse } from '../support/course'

const FILES = [
  ['Plan.txt', 'one'],
  ['Plan.txt', 'two'],
  ['course.json', 'mine'],
  ['../../page.html', '<script>1</script>'],
  ['picture.svg', '<svg/>'],
  ['.hidden', 'x'],
] as const

const KEPT = ['Plan 2.txt', 'Plan.txt', 'course.json', 'hidden', 'page.html', 'picture.svg']

/** A course whose first class has the files above, added in that order. */
async function openCourseWithFiles(t: TestContext) {
  const opened = await openCourse(t, 'Loops: a/b', 'Second')
  for (const [name, content] of FILES) await opened.addFile(name, bytes(content))
  const fileOf = (item: Item, inside = '') =>
    fetch(opened.egret.link(`files/course/${item.id}${inside}`))
  return { ...opened, items: itemsOfClass(await opened.shown()), fileOf }
}

test('files are kept in a folder named as their class, and never over one another', async t => {
  const { data, items, fileOf } = await openCourseWithFiles(t)
  assert.deepEqual((await readdir(join(data, 'course', 'Loops a b'))).sort(), [...KEPT].sort())
  assert.equal(await (await fileOf(items[0]!)).text(), 'one')
  assert.equal(await (await fileOf(items[1]!)).text(), 'two')
})

test('the browser is told to show only files that cannot act as a page of Egret', async t => {
  const { items, fileOf } = await openCourseWithFiles(t)
  const types = await Promise.all(
    items.map(async item => (await fileOf(item)).headers.get('content-type')),
  )
  const text = 'text/plain; charset=utf-8'
  const download = 'application/octet-stream'
  // The web page, the SVG picture and the file with no ending are saved, not shown.
  assert.deepEqual(types, [text, text, text, download, download, download])
})

/** Adds a folder with two files to the first class, one of them sent as if it lay outside. */
async function addLab({ egret }: Awaited<ReturnType<typeof openCourseWithFiles>>): Promise<Item> {
  const sent = { class: 'c1', section: 'labs', name: 'Lab 1' }
  const folder = await egret.post<Item>('api/course/folders', sent)
  for (const path of ['in/a.txt', '../../../out.txt']) {
    const place = `api/course/folders/${folder.id}?path=${encodeURIComponent(path)}`
    await egret.post(place, bytes('lab'))
  }
  return folder
}

test('a folder keeps its files at their places, and none outside it', async t => {
  const opened = await openCourseWithFiles(t)
  const folder = await addLab(opened)
  const { contents } = await opened.shown()
  assert.deepEqual(
    contents[folder.id]!.files!.map(file => file.path),
    ['file/file/file/out.txt', 'in/a.txt'],
  )
  assert.equal(await (await opened.fileOf(folder, '/in/a.txt')).text(), 'lab')
})

test("no file is given but those of the course's classes", async t => {
  const opened = await openCourseWithFiles(t)
  const { items, egret } = opened
  const folder = await addLab(opened)
  for (const path of [
    `files/course/${folder.id}/..%2F..%2F..%2Fcourse.json`,
    `files/course/${folder.id}`,
    `files/course/${items[0]!.id}/x`,
    'files/course/zzz',
  ]) {
    assert.equal((await egret.refusal(path)).status, 404, path)
  }
})

test('the files of a class taken away are set aside, with the outline as it was', async t => {
  const opened = await openCourseWithFiles(t)
  const { data, save } = opened
  await addLab(opened)
  await save(course => {
    course.units[0]!.classes.shift()
  })
  const [removed, ...others] = await readdir(join(data, 'Removed'))
  assert.match(removed!, /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d Loops a b$/)
  assert.deepEqual(others, [])
  // The outline takes the name course.json, so the class's own file of that name gets another.
  assert.deepEqual(
    (await readdir(join(data, 'Removed', removed!))).sort(),
    [...KEPT, '2 course.json', 'Lab 1'].sort(),
  )
  const outline = await readFile(join(data, 'Removed', removed!, 'course.json'), 'utf8')
  assert.equal((JSON.parse(outline) as Course).units[0]!.classes.length, 2)
  assert.deepEqual(await readdir(join(data, 'course')), [])
})
