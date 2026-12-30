import assert from 'node:assert/strict'
import test from 'node:test'
import { previewPaper } from '../../src/course/preview'
import type { FormValue, QuizForm } from '../../src/quiz/editor/form'
import { filesFromForm } from '../../src/quiz/editor/to-files'
import { formOf, oneToThree } from '../support/forms'

/** The paper shown beside a form while it is edited. `seed` decides which numbers it draws. */
const previewOf = (form: QuizForm, seed = 1) =>
  previewPaper('t', filesFromForm('t', form, null), seed, form)

/** A quiz that draws n and works out d from it, and whose question has no words yet. */
function halfWritten(formula: string): QuizForm {
  const worked: FormValue = { kind: 'calculated', name: 'd', label: 'D', formula }
  return formOf({ above: [{ kind: 'text', text: 'Take [[n]].' }], prompt: '', answer: 'd + 1' }, [
    ...oneToThree,
    worked,
  ])
}

test('the numbers and the right answers are there while a question is still to be written', async () => {
  const { problem, values, right } = await previewOf(halfWritten('n * 2'), 3)
  assert.equal(problem, 'Question 1 has no words yet.')
  assert.equal(Number(values.d), Number(values.n) * 2)
  assert.equal(Number(right.a), Number(values.n) * 2 + 1)
})

test('a formula half written leaves the numbers that are drawn', async () => {
  const whole = await previewOf(halfWritten('n * 2'), 3)
  const half = await previewOf(halfWritten('n *'), 3)
  assert.equal(half.values.n, whole.values.n)
})

test('the preview tells how many blocks a paper has, and with which each page begins', async () => {
  const parts = Array.from(
    { length: 30 },
    (_unused, index) => `### Part ${index}\n\nWords.\n\n- a\n- b`,
  )
  const form = formOf({ above: [{ kind: 'text', text: parts.join('\n\n') }] })
  const { problem, blocks, turns, pages } = await previewOf(form)
  assert.equal(problem, undefined)
  assert.equal(blocks, 91)
  assert.equal(turns.length, pages.length - 1)
  assert.ok(turns.length > 1)
  // Each part is three blocks, and no page begins in the middle of one.
  assert.ok(turns.every(({ block, within }) => block % 3 === 0 && !within))
})

test('a page that goes on with a long listing is told to begin within it', async () => {
  const lines = Array.from({ length: 90 }, (_unused, index) => `line ${index};`)
  const { turns } = await previewOf(formOf({ above: [{ kind: 'code', text: lines.join('\n') }] }))
  assert.deepEqual(turns, [{ block: 0, within: true }])
})

test('a quotation mark that a quiz without values has no place for is refused in plain words', async () => {
  const { problem } = await previewOf(formOf({ prompt: 'Say "hi"', answer: '4' }))
  assert.match(problem!, /^Question 1: .*quotation mark/)
})

test('a formula whose answer does not fit in its cells is said before any paper is made', async () => {
  const form = formOf({ prompt: 'Half of [[n]]?', answer: 'n / 7' }, oneToThree)
  const { problem } = await previewOf(form)
  assert.match(problem!, /question 1: the answer .* does not fit/i)
})

test('a formula that fails only on some papers is said beside a paper that it works on', async () => {
  // No cells hold a third, so papers whose n is 3 cannot be made.
  const form = formOf({ prompt: 'What is 4 / [[n]]?', answer: '4 / n' }, oneToThree)
  const previews = await Promise.all([1, 2, 3, 4, 5, 6].map(seed => previewOf(form, seed)))
  const printable = previews.filter(({ values }) => values.n !== '3')
  assert.ok(printable.length > 0)
  for (const { pages, problem } of printable) {
    assert.equal(pages.length, 1)
    assert.match(problem!, /^With some numbers this cannot be printed: .*does not fit/)
  }
})

test('a finished quiz is shown as pictures of its pages, with its points and answers', async () => {
  const form = formOf({ prompt: 'Next after [[n]]?', answer: '[[n]] + 1' }, oneToThree)
  // A quiz that is edited as text is previewed without a form.
  const preview = await previewPaper('t', filesFromForm('t', form, null), 5, null)
  assert.equal(preview.problem, undefined)
  assert.equal(preview.points, 1)
  assert.equal(preview.answers.length, 1)
  assert.equal(preview.pages.length, 1)
  assert.ok(preview.pages[0]!.picture.startsWith('data:image/png;base64,'))
})
