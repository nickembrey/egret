import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { printingFolder, sampleData } from './support'
import { examPartsFrom } from '../src/commands/exam'
import { headingLines } from '../src/commands/headings'
import { gradePrinting } from '../src/grades/grade-paper'
import { gradesFile } from '../src/grades/grades-file'
import { renderPapers } from '../src/paper/render'
import { composePaper } from '../src/printing/compose'
import { createPrinting } from '../src/printing/create'
import { existingPrintings, loadPrinting, type PrintingPart } from '../src/printing/record'
import { examParts } from '../src/quiz/exam-choices'
import { loadQuiz } from '../src/quiz/files'
import { parseQuiz } from '../src/quiz/parse'
import { drawValues, materialize } from '../src/quiz/values'
import { readScan } from '../src/scan/read-scan'

const numeric = (id: string, prompt = 'How many?') =>
  `:::numeric{id="${id}" prompt="${prompt}" answer="1"}\n:::`
/** A second made-up quiz: randomized, so its introduction stands before its text, with a top-level
 * heading and headings under it that hold subheadings. */
const ARRAYS = `# Arrays

Every array here has [[size]] elements.

## A. Indexing

Indexes start at zero.

### A.1 First

${numeric('first', 'What is the first index?')}

### A.2 Last

${numeric('last', 'What is the last index of the [[size]] elements?')}

## B. Notes

No question stands here.

## C. Length of [[size]]

${numeric('first', 'How many elements?')}
`.replace('id="first" prompt="How many', 'id="count" prompt="How many')
const ARRAY_VALUES = JSON.stringify({
  variables: [
    { name: 'size', label: 'Size', kind: 'number', min: 3, max: 9, step: 1 },
    { name: 'top', label: 'Top', kind: 'calculated', formula: 'size - 1' },
  ],
  introduction: "Your paper's size is [[size]].",
  questions: { last: { answerVariable: 'top' } },
})
/** A third: no headings, so each question is chosen by itself. */
const PLAIN = `Answer each.\n\nThe first.\n\n${numeric('first')}\n\nThe second.\n\n${numeric('second')}\n\nThe end.\n`

async function examData(): Promise<string> {
  const data = await sampleData()
  // As Praxis keeps them, the sample quiz and arrays each have the title their text opens with.
  await writeFile(
    join(data, 'quizzes', 'sample-quiz', 'meta.json'),
    '{"title":"Sample: Counting Loops"}',
  )
  for (const [slug, lesson, values] of [
    ['arrays', ARRAYS, ARRAY_VALUES],
    ['plain', PLAIN, null],
  ] as const) {
    await mkdir(join(data, 'quizzes', slug), { recursive: true })
    await writeFile(join(data, 'quizzes', slug, 'lesson.md'), lesson)
    if (slug === 'arrays') {
      await writeFile(join(data, 'quizzes', slug, 'meta.json'), '{"title":"Arrays"}')
    }
    if (values) await writeFile(join(data, 'quizzes', slug, 'written-quiz-values.json'), values)
  }
  return data
}
/** What a paper prints, a line for each block: a question as its key in brackets. */
const lines = (blocks: ReturnType<typeof composePaper>['content']['blocks']) =>
  blocks.map(block =>
    block.kind === 'question'
      ? `[${block.key}] ${block.prompt[0]!.text}`
      : 'inlines' in block
        ? block.inlines.map(run => run.text).join('')
        : block.kind,
  )

test("an exam carries each quiz's opening text and its chosen headings whole, in the quiz's order, and keys each answer by quiz", async () => {
  const data = await examData()
  // The sample quiz's third and second headings; of arrays, heading A with both its subheadings; of
  // the quiz without headings, its second question.
  const parts = [
    { quiz: 'sample-quiz', chosen: [3, 2] },
    { quiz: 'arrays', chosen: [2] },
    { quiz: 'plain', chosen: [2] },
  ]
  const printing = await createPrinting(
    data,
    { title: 'Midterm', parts, copies: 2, duplex: false },
    most => Math.min(2, most - 1),
  )
  assert.deepEqual(printing.parts, parts)
  const { sources } = await loadPrinting(data, printing.code)
  const paper = composePaper(printing, sources, printing.papers[0]!)
  assert.equal(paper.content.title, 'Midterm')
  assert.deepEqual(lines(paper.content.blocks), [
    // The sample quiz: its title heading is set aside and its opening text is carried; then its
    // headings 2 and 3, each whole.
    'Each paper has its own numbers. Write one number in each answer box.',
    '2. Integer division (2 points)',
    '[sample-quiz/division] What is the value of the C++ expression 19 / 5?',
    '3. Loop keywords (2 points)',
    '[sample-quiz/keyword] Which keyword leaves a loop immediately?',
    '[sample-quiz/while-zero] A while loop can run its body zero times.',
    // Arrays: as Praxis shows it, the introduction comes first, so the heading Arrays does not open
    // the quiz and is a heading like any other. The introduction is the opening text, with the
    // paper's own value; heading A brings its text and both subheadings.
    "Your paper's size is 5.",
    'A. Indexing',
    'Indexes start at zero.',
    'A.1 First',
    '[arrays/first] What is the first index?',
    'A.2 Last',
    '[arrays/last] What is the last index of the 5 elements?',
    // The quiz without headings: all that stands before its first question opens it; then the
    // second question with the text since the first, and the text after it.
    'Answer each.',
    'The first.',
    'The second.',
    '[plain/second] How many?',
    'The end.',
  ])
  assert.deepEqual(
    [...paper.questions.keys()],
    [
      'sample-quiz/division',
      'sample-quiz/keyword',
      'sample-quiz/while-zero',
      'arrays/first',
      'arrays/last',
      'plain/second',
    ],
  )
  assert.equal((paper.questions.get('arrays/last') as { answer: number }).answer, 4)
  assert.deepEqual(
    [...new Set(printing.papers[1]!.layout.boxes.map(box => box.key))],
    ['name', ...paper.questions.keys()],
  )
  // A copy of every quiz drawn on is kept with the printing, and each paper has a set of values for
  // each.
  assert.deepEqual(
    sources.map(source => source.slug),
    ['sample-quiz', 'arrays', 'plain'],
  )
  assert.deepEqual(printing.papers[0]!.values, [
    { limit: 11, step: 4, dividend: 19 },
    { size: 5 },
    {},
  ])

  // The printed exam is read and graded as any printing: unmarked, every answer is blank, under its
  // quiz and question.
  await readScan(
    data,
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
    'papers.pdf',
  )
  const graded = (await gradePrinting(data, printing.code)).papers
  assert.equal(
    gradesFile(graded).split('\n')[0],
    'paper,name,earned,possible,not yet graded,pages not scanned,q.sample-quiz/division,q.sample-quiz/keyword,q.sample-quiz/while-zero,q.arrays/first,q.arrays/last,q.plain/second',
  )
  assert.deepEqual(
    graded.map(one => [one.scanned, one.earned, one.possible, one.open]),
    [
      [true, 0, 7, 0],
      [true, 0, 7, 0],
    ],
  )
})

test('an exam of one quiz keys its answers as the quiz does, and a heading alone comes without those beside it', async () => {
  const data = await examData()
  const printing = await createPrinting(
    data,
    { title: 'Last index', parts: [{ quiz: 'arrays', chosen: [4, 6] }], copies: 1, duplex: false },
    () => 0,
  )
  const { sources } = await loadPrinting(data, printing.code)
  const paper = composePaper(printing, sources, printing.papers[0]!)
  assert.deepEqual(lines(paper.content.blocks), [
    "Your paper's size is 3.",
    'A.2 Last',
    '[last] What is the last index of the 3 elements?',
    'C. Length of 3',
    '[count] How many elements?',
  ])
  // The whole quiz, printed as a quiz, still has its own title heading in its text.
  const whole = await createPrinting(
    data,
    { title: 'Arrays', parts: [{ quiz: 'arrays' }], copies: 1, duplex: false },
    () => 0,
  )
  assert.deepEqual(
    lines(composePaper(whole, sources, whole.papers[0]!).content.blocks).slice(0, 3),
    ["Your paper's size is 3.", 'Arrays', 'Every array here has 3 elements.'],
  )
})

test('what an exam can choose is every heading, a subheading under its heading, or each question of a quiz without headings', async () => {
  const data = await examData()
  const of = async (slug: string) => {
    const source = await loadQuiz(join(data, 'quizzes', slug), slug)
    return examParts(
      materialize(
        source,
        drawValues(source, () => 0),
      ),
    )
  }
  assert.deepEqual(
    (await of('arrays')).choices.map(choice => [
      choice.title,
      choice.depth,
      choice.questions,
      choice.within,
    ]),
    [
      ['Arrays', 1, 3, null],
      ['A. Indexing', 2, 2, 0],
      ['A.1 First', 3, 1, 1],
      ['A.2 Last', 3, 1, 1],
      ['B. Notes', 2, 0, 0],
      ['C. Length of 3', 2, 1, 0],
    ],
  )
  assert.deepEqual(
    (await of('plain')).choices.map(choice => [choice.title, choice.questions]),
    [
      ['How many?', 1],
      ['How many?', 1],
    ],
  )
  // The command lists them by number; a value each paper draws for itself stays as written.
  assert.deepEqual(headingLines(await loadQuiz(join(data, 'quizzes', 'arrays'), 'arrays')), [
    '1\tArrays\t3 questions',
    '2\t  A. Indexing\t2 questions',
    '3\t    A.1 First\t1 question',
    '4\t    A.2 Last\t1 question',
    '5\t  B. Notes\t0 questions',
    '6\t  C. Length of [[size]]\t1 question',
    "An exam that takes any of these also carries the quiz's opening text.",
  ])
  assert.deepEqual(
    headingLines(await loadQuiz(join(data, 'quizzes', 'sample-quiz'), 'sample-quiz')).slice(0, 2),
    [
      '1\t1. A counting loop (6 points)\t2 questions',
      '2\t2. Integer division (2 points)\t1 question',
    ],
  )
  assert.deepEqual(examPartsFrom(['arrays:1,3', 'plain:2']), [
    { quiz: 'arrays', chosen: [1, 3] },
    { quiz: 'plain', chosen: [2] },
  ])
  for (const wrong of ['arrays', 'arrays:', 'arrays:1,', 'arrays:a', ':1', 'arrays:1:2']) {
    assert.throws(() => examPartsFrom([wrong]), /name a quiz and its chosen headings/)
  }

  // The title is set aside as Praxis does it: only the top-level heading the quiz's own text opens
  // with, and only when it reads as the quiz's title, which is meta.json's or else the folder's
  // name. Any other heading is the quiz's own and can be chosen.
  const titles = (lesson: string, title: string | null = null) =>
    examParts(
      materialize(
        parseQuiz('q', lesson, null, title === null ? null : JSON.stringify({ title })),
        {},
      ),
    ).choices.map(choice => choice.title)
  assert.deepEqual(titles(`#  *Mid*   term\n\n## A\n\n${numeric('a')}\n`, 'Mid term'), ['A'])
  assert.deepEqual(
    titles(`# Answer in radians\n\n${numeric('a')}\n\n${numeric('b')}\n`, 'Midterm'),
    ['Answer in radians'],
  )
  assert.deepEqual(
    titles(`# Midterm\n\nRound every answer.\n\n# Arithmetic\n\n${numeric('a')}\n`, 'Midterm'),
    ['Arithmetic'],
  )
  assert.deepEqual(titles(`# Loops\n\n${numeric('a')}\n\n# Arrays\n\n${numeric('b')}\n`), [
    'Loops',
    'Arrays',
  ])
  assert.deepEqual(titles(`Opening.\n\n# Midterm\n\n${numeric('a')}\n`, 'Midterm'), ['Midterm'])
  assert.deepEqual(
    titles(`## Midterm\n\n${numeric('a')}\n\n## Next\n\n${numeric('b')}\n`, 'Midterm'),
    ['Midterm', 'Next'],
  )
  // In a quiz with headings, a question before the first of them is under none.
  const early = parseQuiz(
    'q',
    `# T\n\nOpening.\n\n${numeric('a')}\n\nAfter.\n\n## Part\n\n### Deep\n\n${numeric('b')}\n`,
    null,
    '{"title":"T"}',
  )
  const parts = examParts(materialize(early, {}))
  assert.deepEqual(
    [
      parts.opening.length,
      parts.loose,
      parts.choices.map(choice => [choice.title, choice.questions]),
    ],
    [
      1,
      1,
      [
        ['Part', 1],
        ['Deep', 1],
      ],
    ],
  )
  // Text that Egret cannot print stops only an exam that takes it. A heading with a link in it is a
  // heading still, and a Praxis widget under a heading not chosen is on no paper of the exam.
  const mixed = parseQuiz(
    'mixed',
    `## Arithmetic\n\n${numeric('a')}\n\n## [Further](http://example.com) reading\n\n${numeric('b')}\n\n## Simulation\n\n::widget{name="x"}\n\n${numeric('c')}\n`,
    null,
    null,
  )
  assert.deepEqual(headingLines(mixed), [
    '1\tArithmetic\t1 question',
    '2\tFurther reading\t1 question',
    '3\tSimulation\t1 question',
  ])
  const exam = (chosen: number[]) =>
    composePaper({ code: 'AAAA', title: 'Exam', parts: [{ quiz: 'mixed', chosen }] }, [mixed], {
      number: 1,
      values: [{}],
    }).content
  assert.deepEqual(
    (await renderPapers([exam([1])])).layouts[0]!.boxes.map(box => box.key),
    ['name', 'a', 'a', 'a', 'a', 'a', 'a'],
  )
  await assert.rejects(renderPapers([exam([2])]), /has a link, which Egret cannot print/)
  await assert.rejects(renderPapers([exam([3])]), /uses :::?widget, which cannot be printed/)
  await assert.rejects(
    renderPapers([
      composePaper({ code: 'AAAA', title: 'Mixed', parts: [{ quiz: 'mixed' }] }, [mixed], {
        number: 1,
        values: [{}],
      }).content,
    ]),
    /has a link/,
  )
  // A randomized quiz is taken as Praxis shows it, its introduction first. A heading in the
  // introduction is a heading like any other, and ends where the next heading as large begins; the
  // heading that reads as the title is set aside only when the whole text opens with it.
  const drawing = (introduction: string) =>
    JSON.stringify({
      variables: [{ name: 'n', label: 'N', kind: 'number', min: 1, max: 2, step: 1 }],
      introduction,
      questions: {},
    })
  const shown = (lesson: string, introduction: string) => {
    const parts = examParts(
      materialize(parseQuiz('q', lesson, drawing(introduction), '{"title":"Quiz"}'), { n: 2 }),
    )
    return [
      parts.opening.map(block =>
        'inlines' in block ? block.inlines.map(run => run.text).join('') : block.kind,
      ),
      parts.choices.map(choice => [choice.title, choice.questions, choice.within]),
    ]
  }
  assert.deepEqual(
    shown(
      `# Quiz\n\nUnder it.\n\n### Arithmetic\n\n${numeric('b')}\n\n### More\n\n${numeric('a')}\n`,
      'Use [[n]].\n\n## Instructions\n\nWrite clearly.',
    ),
    [
      ['Use 2.'],
      [
        ['Instructions', 0, null],
        ['Quiz', 2, null],
        ['Arithmetic', 1, 1],
        ['More', 1, 1],
      ],
    ],
  )
  assert.deepEqual(
    shown(
      `Under it.\n\n## Arithmetic\n\n${numeric('b')}\n`,
      '# Quiz\n\nUse [[n]].\n\n## Reference table\n\nA table.',
    ),
    [
      ['Use 2.'],
      [
        ['Reference table', 0, null],
        ['Arithmetic', 1, null],
      ],
    ],
  )
  // The list says so, and sets a heading in by what it stands under, not by its size.
  assert.deepEqual(headingLines(early), [
    '1\tPart\t1 question',
    '2\t  Deep\t1 question',
    "An exam that takes any of these also carries the quiz's opening text.",
    "1 question stands before the quiz's first heading, under none: no exam takes it.",
  ])
  assert.deepEqual(
    headingLines(
      parseQuiz('q', `### X\n\n${numeric('a')}\n\n## Y\n\n${numeric('b')}\n`, null, null),
    ),
    ['1\tX\t1 question', '2\tY\t1 question'],
  )
  // Each choice has one line, also when its heading is written over two.
  assert.deepEqual(
    headingLines(parseQuiz('q', `Two\nlines\n---\n\n${numeric('a')}\n`, null, null)),
    ['1\tTwo lines\t1 question'],
  )
})

test('an exam that names what a quiz lacks, a heading twice or under a chosen one, or no question, is refused and leaves no folder', async () => {
  const data = await examData()
  const refused = (parts: PrintingPart[], reason: RegExp, title = 'Exam') =>
    assert.rejects(createPrinting(data, { title, parts, copies: 1, duplex: false }), reason)
  await refused(
    [{ quiz: 'arrays', chosen: [7] }],
    /arrays has no heading 7: it has 6 to choose from/,
  )
  await refused([{ quiz: 'arrays', chosen: [0] }], /no heading 0/)
  await refused([{ quiz: 'arrays', chosen: [1.5] }], /no heading 1.5/)
  await refused([{ quiz: 'arrays', chosen: [] }], /choose at least one heading/)
  await refused([{ quiz: 'arrays', chosen: [5, 5] }], /heading 5 is chosen twice/)
  await refused(
    [{ quiz: 'arrays', chosen: [1, 3] }],
    /heading 3 stands under heading 1, which is chosen and comes whole/,
  )
  await refused([{ quiz: 'arrays', chosen: [5] }], /hold no question between them/)
  await refused(
    [
      { quiz: 'arrays', chosen: [1] },
      { quiz: 'arrays', chosen: [5] },
    ],
    /names each quiz once/,
  )
  await refused([{ quiz: 'arrays' }, { quiz: 'plain', chosen: [1] }], /chosen headings of each/)
  await refused([], /choose a quiz/)
  // A page header shows its title as written, so an exam's title names no value one of its quizzes
  // draws, and is not empty.
  await refused(
    [
      { quiz: 'plain', chosen: [1] },
      { quiz: 'arrays', chosen: [5] },
    ],
    /shows the value size/,
    'Arrays of [[size]]',
  )
  await refused([{ quiz: 'plain', chosen: [1] }], /give the papers a title/, ' ')
  await refused(
    [{ quiz: 'plain', chosen: [1] }],
    /too long to print/,
    'A title far too long to stand at the head of a page '.repeat(4),
  )
  assert.deepEqual(await existingPrintings(data), [])
})
