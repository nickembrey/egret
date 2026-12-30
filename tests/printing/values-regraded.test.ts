import assert from 'node:assert/strict'
import test from 'node:test'
import { changeGrading } from '../../src/printing/change-grading'
import { composePaper } from '../../src/printing/compose'
import { loadPrinting } from '../../src/printing/record'
import { currentGrading } from '../../src/quiz/current-grading'
import type { GradingChange, QuestionRule } from '../../src/quiz/quiz'
import { addQuiz, emptyFolder } from '../support/data'
import { print } from '../support/printings'
import { answeredPapers, gradingChanges } from '../support/regrading'

// What a change of grading may do with the values that each paper drew, and those worked out from
// them.

const answerTo = (questions: Map<string, unknown>, key: string) =>
  (questions.get(key) as { answer: number }).answer

/** The two answered papers. `change` changes the rule of the division, and `division` gives its
 * answer on each paper, the answer that all papers share, and the value that it is taken from. */
async function divisionToRegrade() {
  const { data, code } = await answeredPapers()
  const change = (rule: QuestionRule) =>
    changeGrading(data, code, 'sample-quiz', { questions: { division: rule } })
  const division = async () => {
    const { printing, sources } = await loadPrinting(data, code)
    const { answer, from } = currentGrading(sources[0]!).questions[2]!
    const onPapers = printing.papers.map(paper =>
      answerTo(composePaper(printing, sources, paper).questions, 'division'),
    )
    return [...onPapers, answer, from]
  }
  return { data, code, change, division }
}

test('an answer that differs from paper to paper can be fixed to one number for all', async () => {
  const { change, division } = await divisionToRegrade()
  // 21 / 5 is 4 on the first paper, and 17 / 5 is 3 on the second.
  assert.deepEqual(await division(), [4, 3, null, 'quotient'])
  assert.equal(await change({ answer: 2 }), true)
  assert.deepEqual(await division(), [2, 2, 2, null])
})

test('an answer can be tied to a value that each paper drew, and back to the one it had', async () => {
  const { change, division } = await divisionToRegrade()
  await change({ answer: 2 })
  assert.equal(await change({ from: 'dividend' }), true)
  assert.deepEqual(await division(), [21, 17, null, 'dividend'])
  assert.equal(await change({ from: 'dividend' }), false)
  assert.equal(await change({ from: 'quotient' }), true)
  assert.deepEqual(await division(), [4, 3, null, 'quotient'])
})

test("an answer that is replaced is kept as it was given, itself or by its value's name", async () => {
  const { data, code, change } = await divisionToRegrade()
  await change({ answer: 2 })
  await change({ from: 'dividend' })
  assert.deepEqual(
    (await gradingChanges(data, code)).map(line => [line.change, line.replaced]),
    [
      [
        { questions: { division: { answer: 2 } } },
        { questions: { division: { from: 'quotient' } } },
      ],
      [
        { questions: { division: { from: 'dividend' } } },
        { questions: { division: { answer: 2 } } },
      ],
    ],
  )
})

const SHOWN = `\
Twice your number is [[double]].

:::numeric{id="a" prompt="What is [[double]] plus one?" answer="1"}
:::

:::numeric{id="b" prompt="What is half of it?" answer="1"}
:::
`

const calculated = (name: string, label: string, formula: string) => ({
  name,
  label,
  kind: 'calculated',
  formula,
})

/** Two papers that show a calculated value, twice the number drawn: 2 on the first and 6 on the
 * second. `change` changes the formulas of the quiz. */
async function papersShowingValue() {
  const data = await emptyFolder()
  await addQuiz(data, 'shown', SHOWN, {
    variables: [
      { name: 'n', label: 'N', kind: 'number', min: 1, max: 5, step: 1 },
      calculated('double', 'Double', 'n * 2'),
      calculated('next', 'Next', 'double + 1'),
      calculated('half', 'Half', 'n'),
    ],
    introduction: '',
    questions: { a: { answerVariable: 'next' }, b: { answerVariable: 'half' } },
  })
  const { code } = await print(data, { quiz: 'shown', copies: 2, draws: [0, 2] })
  const change = (formulas: GradingChange['formulas']) =>
    changeGrading(data, code, 'shown', { formulas })
  return { data, code, change }
}

test('a formula by which a paper would show another number than it does is refused', async () => {
  const { code, change } = await papersShowingValue()
  await assert.rejects(
    change({ double: 'n * 100' }),
    new RegExp(`paper ${code}-001 would show another number than it was printed with`),
  )
  // This one gives the first paper its 2, and only the second another number.
  await assert.rejects(
    change({ double: 'n * 2 + (n - 1) * (n - 1) - (n - 1)' }),
    new RegExp(`paper ${code}-002 would show another number`),
  )
})

test('a formula by which every paper shows what it does is taken', async () => {
  const { data, code, change } = await papersShowingValue()
  assert.equal(await change({ double: 'n + n', next: 'double + 2', half: 'n + 0' }), true)
  const { printing, sources } = await loadPrinting(data, code)
  const { prompts, questions } = composePaper(printing, sources, printing.papers[1]!)
  assert.equal(prompts.get('a'), 'What is 6 plus one?')
  assert.equal(answerTo(questions, 'a'), 8)
})
