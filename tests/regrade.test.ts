import assert from 'node:assert/strict'
import { appendFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { printingFolder, sampleData } from './support'
import { gradingChangeFrom } from '../src/commands/grading-change-from'
import { regrade } from '../src/commands/regrade'
import { gradePrinting } from '../src/grades/grade-paper'
import { changeResults, recordOf } from '../src/grades/results'
import { changeGrading } from '../src/printing/change-grading'
import { composePaper } from '../src/printing/compose'
import { createPrinting } from '../src/printing/create'
import { addHistory } from '../src/printing/history'
import { loadPrinting } from '../src/printing/record'
import { currentGrading } from '../src/quiz/current-grading'
import { readScan } from '../src/scan/read-scan'
import { makeNewFolder } from '../src/storage/data-folder'

// As in the grading tests, papers are Egret's own unmarked prints, and a reading is written into
// the results by hand.

const history = async (data: string, code: string) =>
  (await readFile(join(printingFolder(data, code), 'history.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as Record<string, unknown>)
const summary = async (data: string, code: string) =>
  (await gradePrinting(data, code)).papers.map(
    paper =>
      [
        paper.earned,
        paper.possible,
        Object.fromEntries(paper.answers.map(answer => [answer.key, answer.status])),
      ] as [number, number, Record<string, string>],
  )
const changes = async (data: string, code: string) =>
  (await history(data, code))
    .filter(line => line.event === 'grading-changed')
    .map(line => line.change)

/** Two scanned papers. The first has limit 9, step 4 and dividend 21, and on it 4 is read for the
 * division, 3 for the loop count, the second choice for the keyword and True for the last question.
 * The second has limit 9, step 2 and dividend 17. */
async function scanned() {
  const data = await sampleData()
  const draws = [0, 2, 4, 0, 0, 0]
  const printing = await createPrinting(
    data,
    { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 2, duplex: false },
    () => draws.shift()!,
  )
  await readScan(
    data,
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
    'papers.pdf',
  )
  await changeResults(data, printing.code, results => {
    const read = (text: string) => ({ reading: { state: 'read' as const, text, confidence: 1 } })
    Object.assign(recordOf(results, 1).answers, {
      division: read('4'),
      'loop-count': read('3'),
      keyword: read('1'),
      'while-zero': read('0'),
    })
    return { events: [], value: undefined }
  })
  return { data, code: printing.code, printing }
}

test("a printing's grading is changed by answers, tolerances, points and formulas, every paper is graded again, and each rule replaced is kept", async () => {
  const { data, code } = await scanned()
  const folder = printingFolder(data, code)
  const kept = async () =>
    Promise.all(
      (await readdir(join(folder, 'sources', 'sample-quiz')))
        .sort()
        .map(async name => [
          name,
          await readFile(join(folder, 'sources', 'sample-quiz', name), 'utf8'),
        ]),
    )
  const printed = await kept()
  const record = await readFile(join(folder, 'printing.json'), 'utf8')
  // As printed: 21 / 5 is 4, worth 2; the loop runs 3 times, worth 3; break, worth 1; true, worth
  // 1.
  assert.deepEqual((await summary(data, code))[0]!.slice(0, 2), [7, 10])
  // An edit to the quiz's own files changes nothing: the printing has its own copy.
  const lesson = join(data, 'quizzes', 'sample-quiz', 'lesson.md')
  await writeFile(
    lesson,
    (await readFile(lesson, 'utf8')).replace('answer="3" points="2"', 'answer="3" points="5"'),
  )
  assert.deepEqual((await summary(data, code))[0]!.slice(0, 2), [7, 10])

  // A formula and points: the division's answer is now 5 and it is worth 5, so the 4 that was read
  // is wrong and the paper is out of 13.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      formulas: { quotient: 'ceil(dividend / 5)' },
      questions: { division: { points: 5 } },
    }),
    true,
  )
  let [earned, possible, statuses] = (await summary(data, code))[0]!
  assert.deepEqual(
    [earned, possible, statuses.division, statuses['loop-count']],
    [5, 13, 'wrong', 'correct'],
  )
  // A tolerance: 4 is within 1 of 5.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', { questions: { division: { tolerance: 1 } } }),
    true,
  )
  assert.deepEqual((await summary(data, code))[0]!.slice(0, 2), [10, 13])
  // Answers: the right choice is now the first, and the last question's answer false.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      questions: { keyword: { answer: 0 }, 'while-zero': { answer: false, points: 2 } },
    }),
    true,
  )
  ;[earned, possible, statuses] = (await summary(data, code))[0]!
  assert.deepEqual(
    [earned, possible, statuses.keyword, statuses['while-zero']],
    [8, 14, 'wrong', 'wrong'],
  )
  // What is given that is already so is no change: nothing is written.
  const lines = (await history(data, code)).length
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      formulas: { quotient: 'ceil(dividend / 5)' },
      questions: { division: { points: 5, tolerance: 1 }, keyword: { answer: 0 } },
    }),
    false,
  )
  assert.equal((await history(data, code)).length, lines)
  // A formula with spaces around it is the formula, and a rule that gives nothing is no change.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      formulas: { quotient: '  ceil(dividend / 5) ' },
      questions: { division: { points: undefined } },
    }),
    false,
  )
  assert.equal((await history(data, code)).length, lines)
  // Of a change partly so already, only what differs is recorded.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      questions: { division: { points: 5, tolerance: 0 }, keyword: { answer: 0 } },
    }),
    true,
  )

  // A tolerance however small is a tolerance, and formulas that lean on each other are judged
  // together, in whatever order they are given: here count is made from last, and last no longer
  // from count.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      questions: { 'loop-count': { tolerance: 0.000000001 } },
      formulas: { count: 'last / step + 1', last: 'floor((limit - 1) / step) * step' },
    }),
    true,
  )
  assert.deepEqual(
    [(await summary(data, code))[0]![2]['loop-count'], (await changes(data, code)).length],
    ['correct', 5],
  )
  await changeGrading(data, code, 'sample-quiz', {
    questions: { 'loop-count': { tolerance: 0 } },
    formulas: { last: '(count - 1) * step', count: 'ceil(limit / step)' },
  })
  // The history has each change whole, with its time, in order: every rule that was replaced can be
  // read there.
  assert.deepEqual(await changes(data, code), [
    { questions: { division: { points: 5 } }, formulas: { quotient: 'ceil(dividend / 5)' } },
    { questions: { division: { tolerance: 1 } } },
    { questions: { keyword: { answer: 0 }, 'while-zero': { answer: false, points: 2 } } },
    { questions: { division: { tolerance: 0 } } },
    {
      questions: { 'loop-count': { tolerance: 0.000000001 } },
      formulas: { count: 'last / step + 1', last: 'floor((limit - 1) / step) * step' },
    },
    {
      questions: { 'loop-count': { tolerance: 0 } },
      formulas: { last: '(count - 1) * step', count: 'ceil(limit / step)' },
    },
  ])
  assert.ok(
    (await history(data, code))
      .filter(line => line.event === 'grading-changed')
      .every(line => typeof line.at === 'string' && line.quiz === 'sample-quiz'),
  )
  // Each line also holds what its change replaced, the quiz's own rule the first time: the formula
  // and points as printed, then a tolerance of nought, the second choice and true with one point,
  // and the tolerance of one.
  assert.deepEqual(
    (await history(data, code))
      .filter(line => line.event === 'grading-changed')
      .slice(0, 4)
      .map(line => line.replaced),
    [
      { questions: { division: { points: 2 } }, formulas: { quotient: 'floor(dividend / 5)' } },
      { questions: { division: { tolerance: 0 } } },
      { questions: { keyword: { answer: 1 }, 'while-zero': { answer: true, points: 1 } } },
      { questions: { division: { tolerance: 1 } } },
    ],
  )
  // The quiz as printed, the printing's record and each paper's values are as they were; nothing
  // else is in the printing's folder.
  assert.deepEqual(
    [await kept(), await readFile(join(folder, 'printing.json'), 'utf8')],
    [printed, record],
  )
  assert.deepEqual((await readdir(folder)).sort(), [
    'crops',
    'history.jsonl',
    'papers.pdf',
    'printing.json',
    'results.json',
    'sources',
  ])
  // What each paper asks is as it was printed, with its own values.
  const { printing, sources } = await loadPrinting(data, code)
  const paper = composePaper(printing, sources, printing.papers[1]!)
  assert.deepEqual(
    [paper.prompts.get('division'), (paper.questions.get('division') as { answer: number }).answer],
    ['What is the value of the C++ expression 17 / 5?', 4],
  )
})

test('a change that does not fit the quiz or a paper is refused, and nothing is written', async () => {
  const { data, code } = await scanned()
  const before = await history(data, code)
  const refused = (
    change: Parameters<typeof changeGrading>[3],
    reason: RegExp,
    slug = 'sample-quiz',
  ) => assert.rejects(changeGrading(data, code, slug, change), reason)
  // What is no question or calculated value of the quiz. A drawn value has no formula: it stays as
  // each paper drew it.
  await refused({ questions: { nothing: { points: 2 } } }, /sample-quiz has no question nothing/)
  await refused({ formulas: { nothing: '1' } }, /no calculated value nothing/)
  await refused({ formulas: { dividend: '20' } }, /no calculated value dividend/)
  // An answer is given itself or as the name of a value, and the value is one the quiz has, of a
  // kind that can be the answer.
  await refused(
    { questions: { division: { answer: 4, from: 'quotient' } } },
    /given itself or as the name of a value, not both/,
  )
  await refused({ questions: { division: { from: 'nothing' } } }, /nothing/)
  await refused({ questions: { 'while-zero': { from: 'quotient' } } }, /^Error: [^\[{]+$/)
  await refused({ questions: { division: { from: 7 as never } } }, /a value is named in text/)
  // A rule that does not fit the kind of its question, or says something a rule cannot.
  await refused(
    { questions: { keyword: { answer: 3 } } },
    /the place of one of its 3 choices, counted from 0/,
  )
  await refused({ questions: { keyword: { answer: 1.5 } } }, /the place of one of its 3 choices/)
  await refused({ questions: { keyword: { answer: true } } }, /the place of one of its 3 choices/)
  await refused({ questions: { 'while-zero': { answer: 1 } } }, /its answer is true or false/)
  await refused(
    { questions: { keyword: { tolerance: 1 } } },
    /only a numeric question has a tolerance/,
  )
  await refused({ questions: { division: { tolerance: -1 } } }, /nought or more/)
  await refused({ questions: { division: { points: 0 } } }, /above nought/)
  await refused({ questions: { division: { points: Number.NaN } } }, /above nought/)
  await refused(
    { questions: { division: { prompt: 'Another question?' } as never } },
    /a rule gives an answer, a tolerance or points/,
  )
  await refused({ questions: { division: null as never } }, /a rule gives an answer/)
  // A formula that does not work out, on the quiz or on a paper.
  await refused(
    { formulas: { quotient: 'dividend +' } },
    /^Error: the formula of quotient: [^\[{]+$/,
  )
  await refused(
    { formulas: { quotient: 'nothing * 2' } },
    /^Error: the formula of quotient: [^\[{]+$/,
  )
  await refused({ formulas: { quotient: '' } }, /^Error: the formula of quotient: [^\[{]+$/)
  await refused({ formulas: { count: 'step - 2', last: '100 / count' } }, /^Error: [^\[{]+$/)
  // Points and a tolerance are numbers a lesson could write.
  await refused({ questions: { division: { points: 1e308 } } }, /at most 1000000/)
  await refused(
    { questions: { division: { points: 0.33333333 } } },
    /no more than six decimal places/,
  )
  await refused(
    { questions: { division: { tolerance: Number.POSITIVE_INFINITY } } },
    /nought or more/,
  )
  // What is more than rules and formulas is no change.
  await refused({ lesson: 'Another quiz.' } as never, /and nothing else/)
  await refused([] as never, /and nothing else/)
  await refused({ questions: [] } as never, /and nothing else/)
  // Every paper is tried, not the first alone: this answer fits the first paper's cells (4) and not
  // the second's (1200004).
  await refused(
    { formulas: { quotient: '(21 - dividend) * 300000 + 4' } },
    /does not fit the 6 cells/,
  )
  await refused(
    { questions: { division: { points: 2 } } },
    /is not made of the quiz other/,
    'other',
  )
  assert.deepEqual(await history(data, code), before)
  assert.deepEqual((await summary(data, code))[0]!.slice(0, 2), [7, 10])
})

test('changes of grading made at the same time are each kept in turn, and the history is the grading', async () => {
  const { data, code } = await scanned()
  const folder = printingFolder(data, code)
  const points = (worth: number) =>
    changeGrading(data, code, 'sample-quiz', { questions: { division: { points: worth } } })
  assert.deepEqual(await Promise.all([points(4), points(6), points(8)]), [true, true, true])
  assert.deepEqual(
    [(await summary(data, code))[0]![1], await changes(data, code)],
    [16, [4, 6, 8].map(worth => ({ questions: { division: { points: worth } } }))],
  )
  // Points in thirds, to six places, add up in the grades as they are shown.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      questions: {
        'loop-count': { points: 0.333333 },
        'loop-last': { points: 0.333333 },
        division: { points: 0.333334 },
      },
    }),
    true,
  )
  const thirds = (await gradePrinting(data, code)).papers[0]!
  assert.deepEqual(
    [
      thirds.earned,
      thirds.possible,
      thirds.answers.filter(answer => answer.earned).map(answer => answer.earned),
    ],
    [2.666667, 3, [0.333333, 0.333334, 1, 1]],
  )
  await changeGrading(data, code, 'sample-quiz', {
    questions: { 'loop-count': { points: 3 }, 'loop-last': { points: 3 }, division: { points: 8 } },
  })
  // Additions to the history made at the same time, long ones among them, are each written whole:
  // no line is cut in two, and the change is in force.
  const long = 'x'.repeat(700_000)
  await Promise.all([
    addHistory(data, code, [
      { event: 'name', paper: 1, name: long },
      { event: 'name', paper: 2, name: long },
    ]),
    points(9),
    addHistory(data, code, [{ event: 'name', paper: 1, name: long }]),
    points(7),
  ])
  assert.deepEqual(
    [
      (await history(data, code))
        .slice(-5)
        .map(line => line.event)
        .sort(),
      (await summary(data, code))[0]![1],
    ],
    [['grading-changed', 'grading-changed', 'name', 'name', 'name'], 15],
  )
  await points(8)
  // The line is the change: one written by hand is in force, as any other.
  await appendFile(
    join(folder, 'history.jsonl'),
    '{"at":"2026-01-01T00:00:00.000Z","event":"grading-changed","quiz":"sample-quiz","change":{"questions":{"division":{"points":3}}}}\n',
  )
  assert.equal((await summary(data, code))[0]![1], 11)
  // A line that was not written whole, as a stop in the middle of writing leaves, records nothing;
  // the next line starts on a line of its own.
  await appendFile(
    join(folder, 'history.jsonl'),
    '{"at":"2026-01-01T00:00:00.000Z","event":"grading-changed","quiz":"sample-quiz","change":{"questions":{"division":{"poi',
  )
  assert.equal((await summary(data, code))[0]![1], 11)
  assert.equal(await points(5), true)
  assert.deepEqual(
    [
      (await summary(data, code))[0]![1],
      (await readFile(join(folder, 'history.jsonl'), 'utf8'))
        .split('\n')
        .slice(-3)
        .map(line => line.slice(0, 2)),
    ],
    [13, ['{"', '{"', '']],
  )
  // A whole line that is no change of this printing's grading stops grading with its place, since
  // how the papers are graded is then not known.
  const whole = await readFile(join(folder, 'history.jsonl'), 'utf8')
  const place = whole.split('\n').length
  for (const [line, reason] of [
    [
      '"quiz":"sample-quiz"',
      /line \d+ of its history cannot be made: a change of grading gives rules/,
    ],
    ['"quiz":"sample-quiz","change":[]', /cannot be made: a change of grading gives rules/],
    [
      '"quiz":"sample-quiz","change":{"lesson":"x"}',
      /cannot be made: a change of grading gives rules/,
    ],
    [
      '"quiz":"sample-quiz","change":{"questions":{"gone":{"points":3}}}',
      /cannot be made: sample-quiz has no question gone/,
    ],
    [
      '"quiz":"sample-quiz","change":{"questions":{"division":{"points":"3"}}}',
      /cannot be made: question division: points are a number/,
    ],
    ['"quiz":"other","change":{}', /is of other, which the printing is not made of/],
    ['"change":{}', /names no quiz/],
  ] as const) {
    await writeFile(
      join(folder, 'history.jsonl'),
      `${whole}{"at":"2026-01-01T00:00:00.000Z","event":"grading-changed",${line}}\n`,
    )
    await assert.rejects(gradePrinting(data, code), reason)
    await assert.rejects(gradePrinting(data, code), new RegExp(`line ${place} of its history`))
  }
})

test('a calculated value that a paper shows keeps its formula, and a file where a folder belongs is an error', async () => {
  const data = await sampleData()
  await mkdir(join(data, 'quizzes', 'shown'), { recursive: true })
  await writeFile(
    join(data, 'quizzes', 'shown', 'lesson.md'),
    'Twice your number is [[double]].\n\n:::numeric{id="a" prompt="What is [[double]] plus one?" answer="1"}\n:::\n\n:::numeric{id="b" prompt="What is half of it?" answer="1"}\n:::\n',
  )
  await writeFile(
    join(data, 'quizzes', 'shown', 'written-quiz-values.json'),
    JSON.stringify({
      variables: [
        { name: 'n', label: 'N', kind: 'number', min: 1, max: 5, step: 1 },
        { name: 'double', label: 'Double', kind: 'calculated', formula: 'n * 2' },
        { name: 'next', label: 'Next', kind: 'calculated', formula: 'double + 1' },
        { name: 'half', label: 'Half', kind: 'calculated', formula: 'n' },
      ],
      introduction: '',
      questions: { a: { answerVariable: 'next' }, b: { answerVariable: 'half' } },
    }),
  )
  const draws = [0, 2]
  const printing = await createPrinting(
    data,
    { title: 'Shown', parts: [{ quiz: 'shown' }], copies: 2, duplex: false },
    () => draws.shift()!,
  )
  // The papers print 2 and 6. A formula that makes any paper show another number is refused, by the
  // paper; one that shows the same on every paper is taken.
  await assert.rejects(
    changeGrading(data, printing.code, 'shown', { formulas: { double: 'n * 100' } }),
    new RegExp(`paper ${printing.code}-001 would show another number than it was printed with`),
  )
  await assert.rejects(
    changeGrading(data, printing.code, 'shown', {
      formulas: { double: 'n * 2 + (n - 1) * (n - 1) - (n - 1)' },
    }),
    new RegExp(`paper ${printing.code}-002 would show another number`),
  )
  assert.equal(
    await changeGrading(data, printing.code, 'shown', {
      formulas: { double: 'n + n', next: 'double + 2', half: 'n + 0' },
    }),
    true,
  )
  const { sources } = await loadPrinting(data, printing.code)
  const second = composePaper(printing, sources, printing.papers[1]!)
  assert.deepEqual(
    [second.prompts.get('a'), (second.questions.get('a') as { answer: number }).answer],
    ['What is 6 plus one?', 8],
  )

  // Only the folder itself being there already means a name is taken.
  assert.deepEqual(
    [await makeNewFolder(data, 'fresh', 'one'), await makeNewFolder(data, 'fresh', 'one')],
    [true, false],
  )
  await writeFile(join(data, 'in-the-way'), 'a file')
  await assert.rejects(makeNewFolder(data, 'in-the-way', 'one'), /EEXIST|ENOTDIR/)
})

test("a question's answer is fixed to a number or tied to a value of the quiz, a drawn one too, and can be tied back", async () => {
  const { data, code } = await scanned()
  const division = async () => {
    const { printing, sources } = await loadPrinting(data, code)
    return [
      ...printing.papers.map(
        paper =>
          (composePaper(printing, sources, paper).questions.get('division') as { answer: number })
            .answer,
      ),
      currentGrading(sources[0]!).questions[2]!.answer,
      currentGrading(sources[0]!).questions[2]!.from,
    ]
  }
  // As printed the division's answer is the calculated value quotient: 21 / 5 is 4 on the first
  // paper and 17 / 5 is 3 on the second.
  assert.deepEqual(await division(), [4, 3, null, 'quotient'])
  // Fixed to a number, it is that on every paper.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', { questions: { division: { answer: 2 } } }),
    true,
  )
  assert.deepEqual(await division(), [2, 2, 2, null])
  // Tied to a value each paper drew, which stays as drawn.
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      questions: { division: { from: 'dividend' } },
    }),
    true,
  )
  assert.deepEqual(await division(), [21, 17, null, 'dividend'])
  assert.equal(
    await changeGrading(data, code, 'sample-quiz', {
      questions: { division: { from: 'dividend' } },
    }),
    false,
  )
  // What was replaced is kept as it was given: the value's name, then the number, then the drawn
  // value's name.
  assert.deepEqual(
    (await history(data, code))
      .filter(line => line.event === 'grading-changed')
      .map(line => [line.change, line.replaced]),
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
  // And tied back to the value it had.
  assert.deepEqual(await regrade(data, code, 'sample-quiz', ['from:division=quotient']), [
    `Printing ${code}: the grading of sample-quiz is changed, and every paper is graded by it from now on. What it replaces stays in the printing's history.`,
  ])
  assert.deepEqual(
    [await division(), (await regrade(data, code, 'sample-quiz', []))[2]],
    [
      [4, 3, null, 'quotient'],
      'question division\tnumeric\tanswer: the value quotient\ttolerance: 0\tpoints: 2',
    ],
  )
  assert.deepEqual((await gradePrinting(data, code)).papers[0]!.answers[2]!.status, 'correct')
})

test('one quiz of an exam is regraded by itself, questions the exam did not take included', async () => {
  const data = await sampleData()
  await mkdir(join(data, 'quizzes', 'other'), { recursive: true })
  await writeFile(
    join(data, 'quizzes', 'other', 'lesson.md'),
    '## One\n\n:::numeric{id="division" prompt="How many?" answer="1"}\n:::\n\n## Two\n\n:::numeric{id="b" prompt="And here?" answer="2"}\n:::\n',
  )
  const printing = await createPrinting(data, {
    title: 'Exam',
    parts: [
      { quiz: 'sample-quiz', chosen: [3] },
      { quiz: 'other', chosen: [1] },
    ],
    copies: 1,
    duplex: false,
  })
  // Two quizzes may give questions the same id; a change names the quiz, and the other quiz's
  // question is as it was.
  assert.equal(
    await changeGrading(data, printing.code, 'other', {
      questions: { division: { answer: 7, points: 4 }, b: { answer: 123456789 } },
    }),
    true,
  )
  assert.equal(
    await changeGrading(data, printing.code, 'sample-quiz', {
      questions: { division: { points: 6 } },
    }),
    true,
  )
  // A quiz that draws no values has none to tie an answer to.
  await assert.rejects(
    changeGrading(data, printing.code, 'other', { questions: { division: { from: 'n' } } }),
    /other draws no values, so no value can be its answer/,
  )
  const { sources } = await loadPrinting(data, printing.code)
  const questions = composePaper(printing, sources, printing.papers[0]!).questions
  assert.deepEqual(
    [
      (questions.get('other/division') as { answer: number }).answer,
      questions.get('other/division')!.points,
      questions.get('sample-quiz/division')!.points,
      [...questions.keys()],
    ],
    [7, 4, 6, ['sample-quiz/division', 'other/division']],
  )
  // An answer too long for the cells is refused on a paper that has the question.
  await assert.rejects(
    changeGrading(data, printing.code, 'other', {
      questions: { division: { answer: 123456789 } },
    }),
    /does not fit the 6 cells/,
  )
})

test('the regrade command says how a quiz of a printing is graded, changes it as named, and refuses what is no change', async () => {
  const { data, code } = await scanned()
  assert.deepEqual(await regrade(data, code, 'sample-quiz', []), [
    'question loop-count\tnumeric\tanswer: the value count\ttolerance: 0\tpoints: 3',
    'question loop-last\tnumeric\tanswer: the value last\ttolerance: 0\tpoints: 3',
    'question division\tnumeric\tanswer: the value quotient\ttolerance: 0\tpoints: 2',
    'question keyword\tmultiple-choice\tanswer: 1 (break; places count from 0)\tpoints: 1',
    'question while-zero\ttrue-false\tanswer: true\tpoints: 1',
    'value count\tformula: ceil(limit / step)',
    'value last\tformula: (count - 1) * step',
    'value quotient\tformula: floor(dividend / 5)',
  ])
  assert.deepEqual(
    gradingChangeFrom([
      'answer:keyword=2',
      'points:keyword=1.5',
      'answer:while-zero=false',
      'tolerance:division=0.000000001',
      'from:loop-last=last',
      'formula:quotient=ceil(dividend / 5) + (1 = 1)',
    ]),
    {
      questions: {
        keyword: { answer: 2, points: 1.5 },
        'while-zero': { answer: false },
        division: { tolerance: 1e-9 },
        'loop-last': { from: 'last' },
      },
      formulas: { quotient: 'ceil(dividend / 5) + (1 = 1)' },
    },
  )
  for (const wrong of [
    'keyword=2',
    'answer:keyword',
    'score:keyword=2',
    'points:keyword=many',
    'points:keyword=',
    'tolerance:division=true',
    'answer:keyword=second',
    'answer:keyword=0x10',
    'points:keyword=1e3',
    'answer:keyword= 2',
    'answer:while-zero=TRUE',
    'points:keyword=Infinity',
  ]) {
    assert.throws(() => gradingChangeFrom([wrong]), /say a change as|in plain digits/, wrong)
  }
  assert.throws(
    () => gradingChangeFrom(['points:keyword=2', 'points:keyword=3']),
    /the points of keyword is given twice/,
  )
  // A name is only a name: one that is no question is refused as that.
  await assert.rejects(
    regrade(data, code, 'sample-quiz', ['points:__proto__=9']),
    /sample-quiz has no question __proto__/,
  )
  assert.match(
    (await regrade(data, code, 'sample-quiz', ['answer:keyword=2', 'points:keyword=3']))[0]!,
    /the grading of sample-quiz is changed/,
  )
  assert.match(
    (await regrade(data, code, 'sample-quiz', ['answer:keyword=2']))[0]!,
    /graded that way already; nothing was changed/,
  )
  assert.equal(
    (await regrade(data, code, 'sample-quiz', []))[3],
    'question keyword\tmultiple-choice\tanswer: 2 (return 0; places count from 0)\tpoints: 3',
  )
  assert.deepEqual(currentGrading((await loadPrinting(data, code)).sources[0]!).questions[3], {
    id: 'keyword',
    kind: 'multiple-choice',
    prompt: 'Which keyword leaves a loop immediately?',
    options: ['continue', 'break', 'return 0'],
    answer: 2,
    from: null,
    tolerance: null,
    points: 3,
  })
  await assert.rejects(
    regrade(data, 'ZZZZ', 'sample-quiz', ['points:keyword=2']),
    /there is no printing ZZZZ/,
  )
  await assert.rejects(regrade(data, 'ZZZZ', 'sample-quiz', []), /there is no printing ZZZZ/)
  await assert.rejects(regrade(data, code, 'other', []), /is not made of the quiz other/)
})
