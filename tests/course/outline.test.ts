import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import test from 'node:test'
import type { Course, Item } from '../../src/course/schema'
import type { CourseForScreen } from '../../src/web/answers/course'
import { bytes, itemsOfClass, openCourse } from '../support/course'
import { openEgret } from '../support/server'

test('a folder that has no course shows an empty one, and nothing is written for it', async t => {
  const { data, get } = await openEgret(t)
  const { course, quizzes } = await get<CourseForScreen>('api/course')
  assert.deepEqual(course.units, [])
  assert.deepEqual(
    quizzes.map(quiz => quiz.slug),
    ['sample-quiz'],
  )
  assert.ok(!(await readdir(data)).includes('course.json'))
})

test('a quiz of the folder and a link to the web are put in a class', async t => {
  const { save, shown } = await openCourse(t, 'Loops')
  const quiz: Item = { id: 'x2', section: 'quizzes', kind: 'quiz', quiz: 'sample-quiz' }
  const url = 'https://example.com/5'
  const link: Item = { id: 'x3', section: 'reading', kind: 'link', name: 'Chapter', url }
  await save(course => itemsOfClass({ course }).push(quiz, link))
  assert.deepEqual(itemsOfClass(await shown()), [quiz, link])
})

test('only a screen that shows the outline as it is can save it', async t => {
  const { egret, addFile, changed, shown } = await openCourse(t, 'Loops')
  const older = await changed(course => {
    course.title = 'Older'
  })
  await addFile('Plan.txt', bytes('one'))
  assert.equal((await egret.refusal('api/course', older)).status, 409)
  assert.equal((await shown()).course.title, 'Made-up course')
})

test('a screen cannot add a file by naming it, a link that runs a script or a quiz that is not there', async t => {
  const { addFile, saveInVain } = await openCourse(t, 'Loops', 'Second')
  await addFile('Plan.txt', bytes('one'))
  const common = { id: 'x1', section: 'labs' }
  const path = ['Loops', 'Plan.txt']
  for (const [item, reason] of [
    [{ ...common, kind: 'file', name: 'x', path, size: 1 }, /added by sending/],
    [{ ...common, kind: 'link', name: 'x', url: 'javascript:alert(1)' }, /http/],
    [{ ...common, kind: 'quiz', quiz: 'nothing' }, /no quiz nothing/],
  ] as const) {
    const { status, error } = await saveInVain(course => {
      itemsOfClass({ course }, 1).push(item as unknown as Item)
    })
    assert.equal(status, 400)
    assert.match(error, reason)
  }
})

test("a screen can name a file, but where the file is kept is not the screen's to say", async t => {
  const { addFile, save, saveInVain, shown } = await openCourse(t, 'Loops')
  const [added] = itemsOfClass(await addFile('Plan.txt', bytes('one')))
  const renamedAt = (path: string[]) => (course: Course) => {
    Object.assign(itemsOfClass({ course })[0]!, { name: 'Renamed', path })
  }
  // A path out of the folder is refused, and any other is left as it was.
  assert.equal((await saveInVain(renamedAt(['..', '..']))).status, 400)
  assert.deepEqual(itemsOfClass(await shown()), [added])
  const saved = await save(renamedAt(['Loops', 'Other.txt']))
  assert.deepEqual(itemsOfClass(saved), [{ ...added, name: 'Renamed' }])
})

// The sections are the same for every class of the course.

const withoutSection = (id: string) => (course: Course) => {
  course.sections = course.sections.filter(section => section.id !== id)
}

test('a section can be removed only when nothing is in it', async t => {
  const { addFile, save, saveInVain } = await openCourse(t, 'Loops')
  await addFile('Lab.txt', bytes('lab'), 'labs')
  assert.match((await saveInVain(withoutSection('labs'))).error, /move what is in it first/)
  const { course } = await save(withoutSection('handouts'))
  assert.ok(!course.sections.some(section => section.id === 'handouts'))
})

test('a section can be added before the others, and no two may have the same name', async t => {
  const { save, saveInVain } = await openCourse(t, 'Loops')
  const { course } = await save(outline => outline.sections.unshift({ id: 'new', name: 'Plan' }))
  assert.deepEqual(course.sections[0], { id: 'new', name: 'Plan' })
  const { error } = await saveInVain(outline =>
    outline.sections.push({ id: 'other', name: 'plan' }),
  )
  assert.match(error, /same name/)
})
