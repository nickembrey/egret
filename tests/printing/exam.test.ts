import assert from 'node:assert/strict'
import test from 'node:test'
import { gradePrinting } from '../../src/grades/grade-paper'
import { gradesFile } from '../../src/grades/grades-file'
import type { PaperContent } from '../../src/paper/content'
import { composePaper } from '../../src/printing/compose'
import { createPrinting } from '../../src/printing/create'
import { loadPrinting, type PrintingPart } from '../../src/printing/record'
import { examData } from '../support/exams'
import { readPrinted } from '../support/scans'

/** The third and second headings of the sample; of the arrays quiz, heading A, which has two
 * smaller ones under it; of the quiz without headings, its second question. */
const MIDTERM: PrintingPart[] = [
  { quiz: 'sample-quiz', chosen: [3, 2] },
  { quiz: 'arrays', chosen: [2] },
  { quiz: 'plain', chosen: [2] },
]

/** Two papers of an exam that draws on three quizzes, and the first of them as it is printed. */
async function midterm() {
  const data = await examData()
  const printing = await createPrinting(
    data,
    { title: 'Midterm', parts: MIDTERM, copies: 2, duplex: false },
    most => Math.min(2, most - 1),
  )
  const { sources } = await loadPrinting(data, printing.code)
  return { data, printing, sources, paper: composePaper(printing, sources, printing.papers[0]!) }
}

const QUESTIONS = [
  'sample-quiz/division',
  'sample-quiz/keyword',
  'sample-quiz/while-zero',
  'arrays/first',
  'arrays/last',
  'plain/second',
]

/** What a paper prints, a line for each block. A question has its key in brackets before it. */
const linesOf = ({ blocks }: PaperContent): string[] =>
  blocks.map(block => {
    if (block.kind === 'question') return `[${block.key}] ${block.prompt[0]!.text}`
    return 'inlines' in block ? block.inlines.map(run => run.text).join('') : block.kind
  })

test("an exam has each quiz's opening text and its chosen headings whole, in the quiz's order", async () => {
  const { printing, paper } = await midterm()
  assert.deepEqual(printing.parts, MIDTERM)
  assert.equal(paper.content.title, 'Midterm')
  assert.deepEqual(linesOf(paper.content), [
    // The sample's title heading is set aside, and its opening text is printed.
    'Each paper has its own numbers. Write one number in each answer box.',
    '2. Integer division (2 points)',
    '[sample-quiz/division] What is the value of the C++ expression 19 / 5?',
    '3. Loop keywords (2 points)',
    '[sample-quiz/keyword] Which keyword leaves a loop immediately?',
    '[sample-quiz/while-zero] A while loop can run its body zero times.',
    // Praxis shows a quiz's introduction before its text, so here the introduction is the opening
    // text, and the heading Arrays is a heading like any other, not chosen.
    "Your paper's size is 5.",
    'A. Indexing',
    'Indexes start at zero.',
    'A.1 First',
    '[arrays/first] What is the first index?',
    'A.2 Last',
    '[arrays/last] What is the last index of the 5 elements?',
    // Without headings, all that stands before the first question opens the quiz. A question comes
    // with the text since the one before it, and the last with the text after it too.
    'Answer each.',
    'The first.',
    'The second.',
    '[plain/second] How many?',
    'The end.',
  ])
})

test('an exam of several quizzes names each answer by its quiz and its question', async () => {
  const { printing, paper } = await midterm()
  assert.deepEqual([...paper.questions.keys()], QUESTIONS)
  const boxes = printing.papers[1]!.layout.boxes.map(box => box.key)
  assert.deepEqual([...new Set(boxes)], ['name', ...QUESTIONS])
})

test('each paper of an exam draws the values of every quiz', async () => {
  const { printing, paper } = await midterm()
  assert.deepEqual(printing.papers[0]!.values, [
    { limit: 11, step: 4, dividend: 19 },
    { size: 5 },
    {},
  ])
  const last = paper.questions.get('arrays/last') as { answer: number }
  assert.equal(last.answer, 4)
})

test('a copy of every quiz that an exam draws on is kept with it', async () => {
  const { sources } = await midterm()
  assert.deepEqual(
    sources.map(source => source.slug),
    ['sample-quiz', 'arrays', 'plain'],
  )
})

test('an exam is read and graded as any printing', async () => {
  const { data, printing } = await midterm()
  await readPrinted(data, printing.code)
  const { papers } = await gradePrinting(data, printing.code)
  assert.equal(
    gradesFile(papers).split('\n')[0],
    'paper,name,earned,possible,not yet graded,pages not scanned,q.sample-quiz/division,q.sample-quiz/keyword,q.sample-quiz/while-zero,q.arrays/first,q.arrays/last,q.plain/second',
  )
  // Nothing is written on the papers, so every answer is blank and none waits to be graded.
  assert.deepEqual(
    papers.map(paper => [paper.scanned, paper.earned, paper.possible, paper.open]),
    [
      [true, 0, 7, 0],
      [true, 0, 7, 0],
    ],
  )
})

/** The lines of one paper that is made of the arrays quiz alone, with the smallest size, 3. */
async function linesOfArrays(part: PrintingPart, title: string): Promise<string[]> {
  const data = await examData()
  const request = { title, parts: [part], copies: 1, duplex: false }
  const printing = await createPrinting(data, request, () => 0)
  const { sources } = await loadPrinting(data, printing.code)
  return linesOf(composePaper(printing, sources, printing.papers[0]!).content)
}

test('an exam of one quiz names its answers as the quiz does, and a heading comes without those beside it', async () => {
  assert.deepEqual(await linesOfArrays({ quiz: 'arrays', chosen: [4, 6] }, 'Last index'), [
    "Your paper's size is 3.",
    'A.2 Last',
    '[last] What is the last index of the 3 elements?',
    'C. Length of 3',
    '[count] How many elements?',
  ])
})

test('a whole quiz still has its title heading in its text', async () => {
  const lines = await linesOfArrays({ quiz: 'arrays' }, 'Arrays')
  assert.deepEqual(lines.slice(0, 3), [
    "Your paper's size is 3.",
    'Arrays',
    'Every array here has 3 elements.',
  ])
})
