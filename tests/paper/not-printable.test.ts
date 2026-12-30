import assert from 'node:assert/strict'
import test from 'node:test'
import type { PaperLayout } from '../../src/paper/measurements'
import { renderPapers } from '../../src/paper/render'
import { composePaper } from '../../src/printing/compose'
import type { QuizSource } from '../../src/quiz/quiz'
import { drawValues } from '../../src/quiz/values'
import { partlyPrintable } from '../support/exams'
import { numeric } from '../support/lessons'
import { quizOf } from '../support/quizzes'

/** Lays out one paper of a quiz, or of an exam of its chosen headings, which is how Egret learns
 * whether it can be printed. */
async function layOut(quiz: QuizSource, chosen?: number[]): Promise<PaperLayout> {
  const part = chosen ? { quiz: quiz.slug, chosen } : { quiz: quiz.slug }
  const { content } = composePaper({ code: 'AAAA', title: quiz.title, parts: [part] }, [quiz], {
    number: 1,
    values: [drawValues(quiz, () => 0)],
  })
  return (await renderPapers([content])).layouts[0]!
}

/** Checks that a quiz with this in its text, and one question after it, is refused for this
 * reason. */
const refused = (text: string, reason: RegExp): Promise<void> =>
  assert.rejects(layOut(quizOf([text, numeric('n')])), reason)

test('words in a form that a paper does not have are refused', async () => {
  await refused('~~gone~~', /struck-through text/)
  await refused('*`styled`*', /code in bold or italic/)
  await refused('See [the notes](media/reference.pdf).', /a link/)
  await refused('one\\\ntwo', /a line break/)
})

test('a quotation, a list of tick boxes and a diagram are refused', async () => {
  await refused('> quoted', /blockquote/)
  await refused('- [x] done', /list of tick boxes/)
  await refused('```mermaid\ngraph TD; A-->B\n```', /Mermaid diagram/)
})

test('an entry of a list that is more than one paragraph of words is refused', async () => {
  await refused('- one\n\n  two', /more than one paragraph/)
  await refused('1. step\n\n   ```\n   x\n   ```', /holding a code listing/)
})

test('a table with aligned columns, or a row wider than its header, is refused', async () => {
  await refused('| a | b |\n| :-: | --- |\n| 1 | 2 |', /aligned columns/)
  await refused('| a | b |\n| --- | --- |\n| 1 | 2 | 3 |', /not all as wide as its header/)
})

test('a formula is refused, in the text, in a question and in a choice', async () => {
  await refused('The slope is $$2a$$.', /a formula/)
  await refused('$$\n2a\n$$', /a formula/)
  await refused(numeric('m', { prompt: 'Find $$x^{2}$$.' }), /question m has a formula/)
  await refused(
    ':::multiple-choice{id="c" prompt="Which?" answer="0"}\n- $$2a$$\n- none\n:::',
    /question c has a formula/,
  )
})

test('a value with a dollar sign neither hides a formula nor makes one', async () => {
  const values = {
    variables: [{ name: 'price', label: 'p', kind: 'choice', choices: ['$10', '$20'] }],
    introduction: 'Use [[price]].',
    questions: {},
  }
  const asking = (prompt: string) => layOut(quizOf([numeric('m', { prompt })], { values }))
  await assert.rejects(asking('Find $$\\frac{[[price]]}{2}$$.'), /question m has a formula/)
  await asking('Is $[[price]] or $[[price]] more?')
})

test('a letter that the typeface does not have is refused', async () => {
  await refused('\u6F22', /cannot print: "\u6F22" \(U\+6F22\)/)
  // The upright typeface has this one, and the slanted one does not.
  await refused('*\u1681*', /cannot print: "\u1681"/)
})

// Its words would be printed in the wrong order.
test('text written from right to left is refused', async () => {
  await refused('\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd', /written right to left/)
})

// Printed, the title would be cut short, and the line would run on into the next.
test('a title or a line of a listing that is too long to print whole is refused', async () => {
  const title = 'A long title '.repeat(8)
  await assert.rejects(
    layOut(quizOf(['# Quiz', numeric('n')], { title })),
    /too long to print in full/,
  )
  const line = `// ${'x = x + 1; '.repeat(12)}`
  await refused(`\`\`\`cpp\n${line}\n\`\`\``, /too long to print on one line/)
})

test('the definition of a link that nothing uses shows nothing, and stops nothing', async () => {
  await layOut(quizOf(['Plain text.', '[notes]: notes.pdf', numeric('n')]))
})

test('text that cannot be printed stops only the exams that take it', async () => {
  const quiz = partlyPrintable()
  const { boxes } = await layOut(quiz, [1])
  assert.deepEqual(
    boxes.map(box => box.key),
    ['name', 'a', 'a', 'a', 'a', 'a', 'a'],
  )
  await assert.rejects(layOut(quiz, [2]), /has a link, which Egret cannot print/)
  await assert.rejects(layOut(quiz, [3]), /uses :::?widget, which cannot be printed/)
  await assert.rejects(layOut(quiz), /has a link/)
})

test('a question with a formula stops only the exams that take it', async () => {
  const formula = numeric('m', { prompt: 'Find $$x$$.' })
  const quiz = quizOf(['## A', numeric('n'), '## B', formula])
  await layOut(quiz, [1])
  await assert.rejects(layOut(quiz, [2]), /question m has a formula/)
})
