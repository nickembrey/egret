import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { changeGrading } from '../../src/printing/change-grading'
import { composePaper } from '../../src/printing/compose'
import { loadPrinting } from '../../src/printing/record'
import type { GradingChange } from '../../src/quiz/quiz'
import { gradeOf, statuses } from '../support/grading'
import { historyOf, printingFolder } from '../support/printings'
import { answeredPapers, gradingChanges } from '../support/regrading'

/** The two answered papers. `change` changes how their quiz is graded, `status` says how an answer
 * of the first paper is graded now, and `points` gives that paper's points and those possible. */
async function papersToRegrade() {
  const { data, code } = await answeredPapers()
  const change = (rules: GradingChange) => changeGrading(data, code, 'sample-quiz', rules)
  const status = async (question: string) => (await statuses(data, code))[question]
  const points = async () => {
    const { earned, possible } = await gradeOf(data, code)
    return [earned, possible]
  }
  return { data, code, change, status, points }
}

test("a later edit of the quiz's own files changes no grade", async () => {
  const { data, points } = await papersToRegrade()
  assert.deepEqual(await points(), [7, 10])
  // The printing has its own copy of the quiz.
  const file = join(data, 'quizzes', 'sample-quiz', 'lesson.md')
  const text = await readFile(file, 'utf8')
  const edited = text.replace('answer="3" points="2"', 'answer="3" points="5"')
  assert.notEqual(edited, text)
  await writeFile(file, edited)
  assert.deepEqual(await points(), [7, 10])
})

test('a printed paper is graded by each change, on top of those before it', async () => {
  const { change, status, points } = await papersToRegrade()
  // By this formula the division's answer is 5, so the 4 that was read is wrong.
  const formulaAndPoints = {
    formulas: { quotient: 'ceil(dividend / 5)' },
    questions: { division: { points: 5 } },
  }
  assert.equal(await change(formulaAndPoints), true)
  assert.deepEqual(await points(), [5, 13])
  assert.equal(await status('division'), 'wrong')
  assert.equal(await status('loop-count'), 'correct')
  // 4 is within 1 of 5.
  assert.equal(await change({ questions: { division: { tolerance: 1 } } }), true)
  assert.deepEqual(await points(), [10, 13])
  // The right choice is now the first, and the last statement is false.
  const answers = { keyword: { answer: 0 }, 'while-zero': { answer: false, points: 2 } }
  assert.equal(await change({ questions: answers }), true)
  assert.deepEqual(await points(), [8, 14])
  assert.equal(await status('keyword'), 'wrong')
  assert.equal(await status('while-zero'), 'wrong')
})

test('what is so already is no change, and nothing is written', async () => {
  const { data, code, change } = await papersToRegrade()
  const rules = {
    formulas: { quotient: 'ceil(dividend / 5)' },
    questions: { division: { points: 5, tolerance: 1 }, keyword: { answer: 0 } },
  }
  assert.equal(await change(rules), true)
  const before = await historyOf(data, code)
  assert.equal(await change(rules), false)
  // Spaces around a formula do not count, and a rule that gives nothing is no change.
  const nothingNew = {
    formulas: { quotient: '  ceil(dividend / 5) ' },
    questions: { division: { points: undefined } },
  }
  assert.equal(await change(nothingNew), false)
  assert.deepEqual(await historyOf(data, code), before)
})

test('of a change that is partly so already, only what differs is recorded', async () => {
  const { data, code, change } = await papersToRegrade()
  const rules = { division: { points: 5, tolerance: 1 }, keyword: { answer: 0 } }
  await change({ questions: rules })
  const partlyNew = { ...rules, division: { points: 5, tolerance: 0 } }
  assert.equal(await change({ questions: partlyNew }), true)
  const last = (await gradingChanges(data, code)).at(-1)!
  assert.deepEqual(last.change, { questions: { division: { tolerance: 0 } } })
  assert.deepEqual(last.replaced, { questions: { division: { tolerance: 1 } } })
})

test('formulas that lean on each other are judged together, in whatever order given', async () => {
  const { data, code, change, status } = await papersToRegrade()
  // As printed, `last` is made from `count`. Here `count` is made from `last`, which no longer
  // needs it. A tolerance is a tolerance however small, and is recorded as one.
  const turnedRound = {
    questions: { 'loop-count': { tolerance: 0.000000001 } },
    formulas: { count: 'last / step + 1', last: 'floor((limit - 1) / step) * step' },
  }
  assert.equal(await change(turnedRound), true)
  assert.equal(await status('loop-count'), 'correct')
  const turnedBack = {
    questions: { 'loop-count': { tolerance: 0 } },
    formulas: { last: '(count - 1) * step', count: 'ceil(limit / step)' },
  }
  assert.equal(await change(turnedBack), true)
  const changes = (await gradingChanges(data, code)).map(line => line.change)
  assert.deepEqual(changes, [turnedRound, turnedBack])
})

test('points in thirds, to six places, add up in the grades as they are shown', async () => {
  const { data, code, change } = await papersToRegrade()
  const thirds = {
    'loop-count': { points: 0.333333 },
    'loop-last': { points: 0.333333 },
    division: { points: 0.333334 },
  }
  assert.equal(await change({ questions: thirds }), true)
  const { earned, possible, answers } = await gradeOf(data, code)
  assert.deepEqual([earned, possible], [2.666667, 3])
  assert.deepEqual(answers.map(answer => answer.earned).filter(Boolean), [0.333333, 0.333334, 1, 1])
})

test('the papers and the quiz stay as they were printed, whatever changes', async () => {
  const { data, code, change } = await papersToRegrade()
  const folder = printingFolder(data, code)
  const printed = await printedFiles(folder)
  await change({
    formulas: { quotient: 'ceil(dividend / 5)' },
    questions: { division: { points: 5 }, keyword: { answer: 0 } },
  })
  assert.deepEqual(await printedFiles(folder), printed)
  assert.deepEqual((await readdir(folder)).sort(), [
    'crops',
    'history.jsonl',
    'papers.pdf',
    'printing.json',
    'results.json',
    'sources',
  ])
  // The second paper asks what it asked, with its own values. Its answer is by the new formula.
  const { printing, sources } = await loadPrinting(data, code)
  const { prompts, questions } = composePaper(printing, sources, printing.papers[1]!)
  assert.equal(prompts.get('division'), 'What is the value of the C++ expression 17 / 5?')
  assert.equal((questions.get('division') as { answer: number }).answer, 4)
})

/** The text of each file that a printing is graded from: its record, and its copy of the quiz. */
async function printedFiles(folder: string): Promise<Record<string, string>> {
  const quiz = join('sources', 'sample-quiz')
  const copied = (await readdir(join(folder, quiz))).map(name => join(quiz, name))
  assert.ok(copied.length > 0)
  const files = ['printing.json', ...copied]
  const texts = files.map(async name => [name, await readFile(join(folder, name), 'utf8')])
  return Object.fromEntries(await Promise.all(texts)) as Record<string, string>
}
