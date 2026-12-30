import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import type { Preview } from '../../src/course/preview'
import type { QuizForEditor } from '../../src/course/quiz-list'
import type { FormQuestion, QuizForm } from '../../src/quiz/editor/form'
import type { CourseForScreen } from '../../src/web/answers/course'
import { bytes, itemsOfClass, openCourse } from '../support/course'
import { print, printingFolder } from '../support/printings'
import { openEgret, type OpenEgret } from '../support/server'

/** A quiz as the screen that writes it has it open: its form and its fingerprint.
 */
async function openQuiz({ get }: OpenEgret, slug: string) {
  const quiz = await get<QuizForEditor>(`api/quizzes/${slug}`)
  assert.ok('form' in quiz, 'the quiz has no form')
  const { form, fingerprint } = quiz
  return { form, fingerprint }
}

/** Changes a quiz with its form, and saves it. */
async function writeQuiz(egret: OpenEgret, slug: string, change: (form: QuizForm) => void) {
  const { form, fingerprint } = await openQuiz(egret, slug)
  change(form)
  return egret.post<QuizForEditor & { form: QuizForm }>(`api/quizzes/${slug}`, {
    form,
    fingerprint,
  })
}

test('a quiz is opened as a form, with its questions and what changes from paper to paper', async t => {
  const { form } = await openQuiz(await openEgret(t), 'sample-quiz')
  assert.deepEqual(
    form.questions.map(question => question.answer),
    ['count', '(count - 1) * step', 'floor(dividend / 5)', '1', 'true'],
  )
  assert.deepEqual(
    form.values.map(value => value.name),
    ['limit', 'step', 'count', 'dividend'],
  )
})

test('a quiz is written with its form, and papers already made stay as they were', async t => {
  const egret = await openEgret(t)
  const { code } = await print(egret.data, { copies: 2 })
  const source = join(printingFolder(egret.data, code), 'sources', 'sample-quiz', 'lesson.md')
  const printed = await readFile(source, 'utf8')
  const older = await openQuiz(egret, 'sample-quiz')
  const saved = await writeQuiz(egret, 'sample-quiz', form => {
    form.questions[0]!.points = '4'
    form.title = 'Loops again'
  })
  assert.equal(saved.title, 'Loops again')
  assert.equal(saved.form.questions[0]!.points, '4')
  assert.equal(await readFile(source, 'utf8'), printed)
  // A screen that read the quiz before that can no longer save it.
  assert.equal((await egret.refusal('api/quizzes/sample-quiz', older)).status, 409)
})

const UNFINISHED: FormQuestion = {
  id: 'q1',
  kind: 'numeric',
  above: [],
  prompt: 'What is 2 + 3?',
  answer: '',
  tolerance: '0',
  points: '1',
}

test('a new quiz is kept while it is unfinished, and papers can be made once it is finished', async t => {
  const egret = await openEgret(t)
  const { slug } = await egret.post<{ slug: string }>('api/quizzes', { title: 'Été à deux' })
  assert.equal(slug, 'ete-a-deux')
  const { form } = await writeQuiz(egret, slug, unfinished => {
    unfinished.questions.push(UNFINISHED)
  })
  const preview = await egret.post<Preview>(`api/quizzes/${slug}/preview`, { form, seed: 1 })
  assert.equal(preview.problem, 'Question 1 has no right answer yet.')
  await writeQuiz(egret, slug, unfinished => {
    unfinished.questions[0]!.answer = '5'
  })
  await egret.post('api/print', { quiz: slug, copies: 1 })
  const { quizzes } = await egret.get<CourseForScreen>('api/course')
  const listed = quizzes.find(quiz => quiz.slug === slug)!
  assert.deepEqual([listed.title, listed.made?.papers], ['Été à deux', 1])
})

test('a quiz is copied under a title of its own, with no papers made of the copy', async t => {
  const egret = await openEgret(t)
  await print(egret.data)
  await writeQuiz(egret, 'sample-quiz', form => {
    form.title = 'Loops again'
  })
  const { slug } = await egret.post<{ slug: string }>('api/quizzes', { copy: 'sample-quiz' })
  assert.equal(slug, 'loops-again-copy')
  const { quizzes } = await egret.get<CourseForScreen>('api/course')
  assert.deepEqual(
    quizzes.map(quiz => [quiz.title, quiz.made?.papers ?? 0]),
    [
      ['Loops again (copy)', 0],
      ['Loops again', 1],
    ],
  )
})

test('a quiz is removed, and the papers made of it are still there', async t => {
  const egret = await openEgret(t)
  const { code } = await print(egret.data)
  await egret.post('api/quizzes', { copy: 'sample-quiz' })
  await egret.post('api/quizzes/sample-quiz/remove', {})
  assert.deepEqual(await readdir(join(egret.data, 'quizzes')), ['sample-quiz-copy'])
  await egret.get(`api/printings/${code}`)
})

test('a zip file of nothing but quizzes adds them to a class, and any other is kept as a file', async t => {
  const { data, addFile } = await openCourse(t, 'One')
  const sample = join(data, 'quizzes', 'sample-quiz')
  const lesson = bytes(await readFile(join(sample, 'lesson.md'), 'utf8'))
  const values = bytes(await readFile(join(sample, 'written-quiz-values.json'), 'utf8'))
  const quizzes = { 'My quiz/lesson.md': lesson, 'My quiz/written-quiz-values.json': values }
  await addFile('two.zip', zipSync(quizzes), 'quizzes')
  const mixed = { 'a/lesson.md': lesson, 'a/notes.txt': bytes('x') }
  const [first, second, ...others] = itemsOfClass(
    await addFile('plain.zip', zipSync(mixed), 'labs'),
  )
  assert.deepEqual([first!.kind, 'quiz' in first! && first.quiz], ['quiz', 'my-quiz'])
  assert.deepEqual([second!.kind, 'name' in second! && second.name], ['file', 'plain'])
  assert.deepEqual(others, [])
})

test('an address that leads out of the quizzes, or to none of them, is not found', async t => {
  const { refusal } = await openEgret(t)
  for (const path of ['api/quizzes/..%2Fprintings', 'api/quizzes/.%2E', 'api/quizzes/nothing']) {
    assert.equal((await refusal(path)).status, 404, path)
  }
})
