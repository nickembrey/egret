import assert from 'node:assert/strict'
import test from 'node:test'
import { changeGrading } from '../../src/printing/change-grading'
import { composePaper } from '../../src/printing/compose'
import { createPrinting } from '../../src/printing/create'
import { loadPrinting } from '../../src/printing/record'
import type { QuestionRule } from '../../src/quiz/quiz'
import { addQuiz, sampleData } from '../support/data'

const OTHER = `\
## One

:::numeric{id="division" prompt="How many?" answer="1"}
:::

## Two

:::numeric{id="b" prompt="And here?" answer="2"}
:::
`

/** An exam with one heading of the sample and the first heading of another quiz, whose questions
 * have the same id, `division`. `change` changes the rules of one of the two quizzes. */
async function examToRegrade() {
  const data = await sampleData()
  await addQuiz(data, 'other', OTHER)
  const parts = [
    { quiz: 'sample-quiz', chosen: [3] },
    { quiz: 'other', chosen: [1] },
  ]
  const { code } = await createPrinting(data, { title: 'Exam', parts, copies: 1, duplex: false })
  const change = (quiz: string, questions: Record<string, QuestionRule>) =>
    changeGrading(data, code, quiz, { questions })
  return { data, code, change }
}

test("a change names its quiz, and another quiz's question of the same id is left alone", async () => {
  const { data, code, change } = await examToRegrade()
  // The exam did not take question b, so nobody has to write its long answer.
  const rules = { division: { answer: 7, points: 4 }, b: { answer: 123456789 } }
  assert.equal(await change('other', rules), true)
  assert.equal(await change('sample-quiz', { division: { points: 6 } }), true)
  const { printing, sources } = await loadPrinting(data, code)
  const { questions } = composePaper(printing, sources, printing.papers[0]!)
  assert.deepEqual([...questions.keys()], ['sample-quiz/division', 'other/division'])
  const other = questions.get('other/division') as { answer: number; points: number }
  assert.deepEqual([other.answer, other.points], [7, 4])
  assert.equal(questions.get('sample-quiz/division')!.points, 6)
})

test('a quiz that draws no values has none that could be an answer', async () => {
  const { change } = await examToRegrade()
  await assert.rejects(
    change('other', { division: { from: 'n' } }),
    /other draws no values, so no value can be its answer/,
  )
})

test('an answer too long for the cells is refused when a paper has the question', async () => {
  const { change } = await examToRegrade()
  await assert.rejects(
    change('other', { division: { answer: 123456789 } }),
    /does not fit the 6 cells/,
  )
})
