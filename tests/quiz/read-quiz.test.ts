import assert from 'node:assert/strict'
import { mkdir, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { listQuizSlugs } from '../../src/quiz/files'
import { sampleData } from '../support/data'
import { numeric } from '../support/lessons'
import { quizIn, quizOf } from '../support/quizzes'

test('every folder among the quizzes is listed, links to folders included', async () => {
  const data = await sampleData()
  await mkdir(join(data, 'quizzes', 'Quiz 1'))
  await symlink(join(data, 'quizzes', 'sample-quiz'), join(data, 'quizzes', 'linked-quiz'))
  assert.deepEqual(await listQuizSlugs(data), ['Quiz 1', 'linked-quiz', 'sample-quiz'])
  assert.equal((await quizIn(data, 'linked-quiz')).slug, 'linked-quiz')
})

test('a folder that is not a quiz says why when it is read', async () => {
  const data = await sampleData()
  await mkdir(join(data, 'quizzes', 'Quiz 1'))
  await assert.rejects(quizIn(data, 'Quiz 1'), /Quiz 1: the quiz folder has no lesson.md/)
})

/** The values of a quiz whose papers each draw `variant`. */
const VARIANTS = {
  variables: [{ name: 'variant', label: 'v', kind: 'number', min: 1, max: 2, step: 1 }],
  introduction: 'Use [[variant]].',
  questions: {},
}

const titleOf = (title: string | undefined, values?: object): string =>
  quizOf(['# Quiz', numeric('n')], { slug: 'quiz-4', title, values }).title

test("a quiz's title is the one its meta.json gives, as written, or else its folder's name", () => {
  assert.equal(titleOf('Compare  "a b"'), 'Compare  "a b"')
  assert.equal(titleOf(undefined), 'quiz-4')
  // Brackets that name no value of the quiz are only text.
  const brackets = 'Using [[nodiscard]] and [[1, 2], [3, 4]]'
  assert.equal(titleOf(brackets), brackets)
})

// The title heads every page as written, on one line.
test('a title that shows a value, or has more than one line, is refused', () => {
  assert.throws(() => titleOf('Form [[variant]]', VARIANTS), /shows the value variant/)
  assert.throws(() => titleOf('Quiz 4\nForm B'), /more than one line/)
})

test('a quiz with a question that only a person can grade is refused', () => {
  assert.throws(
    () => quizOf([':::manual{id="m" prompt="Explain." points="2" required="true"}\n:::']),
    /m is a manual question; Egret takes only questions it can grade by itself/,
  )
})

// Praxis's own check says this one.
test('a randomized quiz that shows a value it does not define is refused', () => {
  const values = {
    variables: [{ name: 'n', label: 'n', kind: 'number', min: 1, max: 2, step: 1 }],
    introduction: '',
    questions: {},
  }
  assert.throws(
    () => quizOf(['# Quiz', 'Use [[missing]] and [[n]].', numeric('q')], { values }),
    /Unknown displayed variable: missing/,
  )
})
