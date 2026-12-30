import assert from 'node:assert/strict'
import { link, mkdir, mkdtemp, readFile, readdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { printingFolder, sampleData } from './support'
import { requireAnswerFits } from '../src/paper/answer-fits'
import { PAGE } from '../src/paper/measurements'
import { countPdfPages } from '../src/paper/page-breaks'
import { renderPapers } from '../src/paper/render'
import { composePaper } from '../src/printing/compose'
import { createPrinting } from '../src/printing/create'
import { loadPrinting } from '../src/printing/record'
import { paperBlocks } from '../src/quiz/blocks'
import { listQuizSlugs, loadQuiz } from '../src/quiz/files'
import { parseQuiz } from '../src/quiz/parse'
import type { QuizSource } from '../src/quiz/quiz'
import { drawValues, materialize } from '../src/quiz/values'
import { makeNewFolder, safePath } from '../src/storage/data-folder'

const whole = [{ quiz: 'sample-quiz' }]

/** Lays out one paper of a quiz, which is how Egret learns whether its papers can be printed. */
const layOut = (source: QuizSource) =>
  renderPapers([
    composePaper({ code: 'AAAA', title: source.title, parts: [{ quiz: source.slug }] }, [source], {
      number: 1,
      values: [drawValues(source, () => 0)],
    }).content,
  ])

test("each paper gets its own values, and its answers follow the quiz's formulas", async () => {
  const data = await sampleData()
  const draws = [0, 2, 4, 6, 0, 12]
  const printing = await createPrinting(
    data,
    { title: 'Sample', parts: whole, copies: 2, duplex: false },
    () => draws.shift()!,
  )
  assert.deepEqual(
    printing.papers.map(paper => paper.values[0]),
    [
      { limit: 9, step: 4, dividend: 21 },
      { limit: 15, step: 2, dividend: 29 },
    ],
  )
  const { sources } = await loadPrinting(data, printing.code)
  const answers = printing.papers.map(paper => {
    const { questions, content } = composePaper(printing, sources, paper)
    const prompt = content.blocks.flatMap(block =>
      block.kind === 'question' && block.key === 'division' ? [block.prompt[0]!.text] : [],
    )
    return [
      (questions.get('loop-count') as { answer: number }).answer,
      (questions.get('loop-last') as { answer: number }).answer,
      (questions.get('division') as { answer: number }).answer,
      prompt[0],
    ]
  })
  // i takes 0, 4, 8 below 9: three passes, the last at 8; 21 / 5 is 4. Then 0, 2, ... 14 below 15:
  // eight passes; 29 / 5 is 5.
  assert.deepEqual(answers, [
    [3, 8, 4, 'What is the value of the C++ expression 21 / 5?'],
    [8, 14, 5, 'What is the value of the C++ expression 29 / 5?'],
  ])
})

test("the PDF has every paper's pages, and every answer box lies on its page", async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: whole,
    copies: 3,
    duplex: true,
  })
  const pdf = await readFile(join(printingFolder(data, printing.code), 'papers.pdf'))
  // Two pages a paper, so two-sided printing needs no blank backs here.
  assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length, 6)
  for (const paper of printing.papers) {
    assert.equal(paper.layout.pages, 2)
    assert.deepEqual(
      [...new Set(paper.layout.boxes.map(box => box.key))],
      ['name', 'loop-count', 'loop-last', 'division', 'keyword', 'while-zero'],
    )
    for (const {
      page,
      rect: [x, y, width, height],
    } of paper.layout.boxes) {
      assert.ok(
        page >= 1 &&
          page <= 2 &&
          x >= 45 &&
          y >= 45 &&
          x + width <= PAGE.width - 45 &&
          y + height <= PAGE.height - 45,
      )
    }
  }
})

test('a printing keeps the quiz as printed, so a later edit to the quiz does not change it', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: whole,
    copies: 1,
    duplex: false,
  })
  const lesson = join(data, 'quizzes', 'sample-quiz', 'lesson.md')
  await writeFile(
    lesson,
    (await readFile(lesson, 'utf8')).replace('answer="3" points="2"', 'answer="3" points="5"'),
  )
  const { sources } = await loadPrinting(data, printing.code)
  assert.equal(
    composePaper(printing, sources, printing.papers[0]!).questions.get('division')!.points,
    2,
  )
})

test('a quiz that cannot be printed faithfully is refused with the reason', async () => {
  const quiz = (body: string) => parseQuiz('q', `${body}\n`, null, null)
  // A written question needs an instructor's grade, so the quiz is not one Egret takes.
  assert.throws(
    () => quiz(':::manual{id="m" prompt="Explain." points="2" required="true"}\n:::'),
    /m is a manual question; Egret takes only questions it can grade by itself/,
  )
  // In a randomized quiz a value that is shown must be defined; Praxis's own check says so.
  assert.throws(
    () =>
      parseQuiz(
        'q',
        '# Quiz\n\nUse [[missing]] and [[n]].\n\n:::numeric{id="q" prompt="How many?" answer="1"}\n:::\n',
        '{"variables":[{"name":"n","label":"n","kind":"number","min":1,"max":2,"step":1}],"introduction":"","questions":{}}',
        null,
      ),
    /Unknown displayed variable: missing/,
  )
  await assert.rejects(
    layOut(quiz('\u6F22\n\n:::numeric{id="n" prompt="How many?" answer="1"}\n:::')),
    /cannot print: "\u6F22" \(U\+6F22\)/,
  )
})

test('two-sided printing gives an odd paper a blank back, and the page count says so', async () => {
  const data = await sampleData()
  await mkdir(join(data, 'quizzes', 'short'), { recursive: true })
  await writeFile(
    join(data, 'quizzes', 'short', 'lesson.md'),
    '# Short\n\n:::numeric{id="n" prompt="How many?" answer="1"}\n:::\n',
  )
  const printing = await createPrinting(data, {
    title: 'Short',
    parts: [{ quiz: 'short' }],
    copies: 3,
    duplex: true,
  })
  const pdf = await readFile(join(printingFolder(data, printing.code), 'papers.pdf'))
  assert.deepEqual(
    printing.papers.map(paper => [
      paper.layout.pages,
      countPdfPages(paper.layout, printing.duplex),
    ]),
    [
      [1, 2],
      [1, 2],
      [1, 2],
    ],
  )
  assert.equal(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length, 6)
})

test('a number fits its cells when something Praxis grades as right can be written in them', () => {
  const question = (answer: string, tolerance = '0') =>
    materialize(
      parseQuiz(
        'q',
        `# Quiz\n\n:::numeric{id="n" prompt="How much?" answer="${answer}" tolerance="${tolerance}"}\n:::\n`,
        null,
        null,
      ),
      {},
    ).questions[0]!
  // 3.14 is within the tolerance and fits; nothing within a millionth of 3.141593 does.
  requireAnswerFits(question('3.141593', '0.01'))
  assert.throws(
    () => requireAnswerFits(question('3.141593', '0.000001')),
    /does not fit the 6 cells/,
  )
  // .12345 is the same number as 0.12345 and fits.
  requireAnswerFits(question('0.12345'))
  // 999999 is within one of a million. A cell takes no letter, so 1e6 is not a way to write it.
  requireAnswerFits(question('1000000', '1'))
  assert.throws(() => requireAnswerFits(question('1000000')), /does not fit the 6 cells/)
  assert.throws(() => requireAnswerFits(question('1234567')), /does not fit the 6 cells/)
})

test('a paper prints the whole quiz in order, in the forms Egret prints, and refuses any other with the reason', async () => {
  const quiz = (body: string) => parseQuiz('q', `${body}\n`, null, null)
  const numeric = (id: string) => `:::numeric{id="${id}" prompt="How many?" answer="1"}\n:::`
  // A question before the first heading is on the paper, in its place.
  const order = paperBlocks(
    materialize(quiz(`${numeric('warm-up')}\n\n## Part A\n\n${numeric('a')}`), {}),
  )
  assert.deepEqual(
    order.map(block => (block.kind === 'question' ? block.question.id : block.kind)),
    ['warm-up', 'heading', 'a'],
  )
  // Windows line endings read as any others.
  const blocks = paperBlocks(
    materialize(
      quiz(
        `4. fourth\r\n5. fifth\r\n\r\n---\r\n\r\nSay **this** and \`x\`.\r\n\r\n${numeric('n')}`,
      ),
      {},
    ),
  )
  assert.deepEqual(blocks.slice(0, 3), [
    { kind: 'list', ordered: true, start: 4, items: [[{ text: 'fourth' }], [{ text: 'fifth' }]] },
    { kind: 'rule' },
    {
      kind: 'paragraph',
      inlines: [
        { text: 'Say ' },
        { bold: true, text: 'this' },
        { text: ' and ' },
        { code: true, text: 'x' },
        { text: '.' },
      ],
    },
  ])
  for (const [body, reason] of [
    ['~~gone~~', /struck-through text/],
    ['> quoted', /blockquote/],
    ['- [x] done', /list of tick boxes/],
    ['```mermaid\ngraph TD; A-->B\n```', /Mermaid diagram/],
    ['See [the notes](media/reference.pdf).', /a link/],
    ['one\\\ntwo', /a line break/],
    ['*`styled`*', /code in bold or italic/],
    ['- one\n\n  two', /more than one paragraph/],
    ['1. step\n\n   ```\n   x\n   ```', /holding a code listing/],
    ['| a | b |\n| :-: | --- |\n| 1 | 2 |', /aligned columns/],
    ['The slope is $$2a$$.', /a formula/],
    ['$$\n2a\n$$', /a formula/],
    [':::numeric{id="m" prompt="Find $$x^{2}$$." answer="1"}\n:::', /question m has a formula/],
    [
      ':::multiple-choice{id="c" prompt="Which?" answer="0"}\n- $$2a$$\n- none\n:::',
      /question c has a formula/,
    ],
    ['| a | b |\n| --- | --- |\n| 1 | 2 | 3 |', /not all as wide as its header/],
  ] as const) {
    await assert.rejects(layOut(quiz(`${body}\n\n${numeric('n')}`)), reason)
  }
  // A question with a formula stops only a paper it would be on.
  const mixed = quiz(
    `## A\n\n${numeric('n')}\n\n## B\n\n:::numeric{id="m" prompt="Find $$x$$." answer="1"}\n:::`,
  )
  const exam = (chosen: number[]) =>
    renderPapers([
      composePaper({ code: 'AAAA', title: 'Exam', parts: [{ quiz: 'q', chosen }] }, [mixed], {
        number: 1,
        values: [{}],
      }).content,
    ])
  await exam([1])
  await assert.rejects(exam([2]), /question m has a formula/)
  // A value with a dollar sign in it hides no formula, and values with dollar signs make none.
  const priced = (prompt: string) =>
    parseQuiz(
      'q',
      `:::numeric{id="m" prompt="${prompt}" answer="1"}\n:::\n`,
      JSON.stringify({
        variables: [{ name: 'price', label: 'p', kind: 'choice', choices: ['$10', '$20'] }],
        introduction: 'Use [[price]].',
        questions: {},
      }),
      null,
    )
  await assert.rejects(layOut(priced('Find $$\\frac{[[price]]}{2}$$.')), /question m has a formula/)
  await layOut(priced('Is $[[price]] or $[[price]] more?'))
  // A letter that is in the upright face and not in the slanted one, slanted.
  await assert.rejects(layOut(quiz(`*\u1681*\n\n${numeric('n')}`)), /cannot print: "\u1681"/)
  // Text written right to left would print its words in the wrong order.
  await assert.rejects(
    layOut(quiz(`\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd\n\n${numeric('n')}`)),
    /written right to left/,
  )
  // A link definition shows nothing and stops nothing.
  await layOut(quiz(`Plain text.\n\n[notes]: notes.pdf\n\n${numeric('n')}`))
  // What would not print whole is refused: a title cut short, or a line of a listing run on into
  // the next.
  await assert.rejects(
    layOut(
      parseQuiz(
        'q',
        `# Quiz\n\n${numeric('n')}\n`,
        null,
        JSON.stringify({ title: 'A long title '.repeat(8) }),
      ),
    ),
    /too long to print in full/,
  )
  await assert.rejects(
    layOut(quiz(`\`\`\`cpp\n// ${'x = x + 1; '.repeat(12)}\n\`\`\`\n\n${numeric('n')}`)),
    /too long to print on one line/,
  )
})

test('the page header shows the title as written, and values are shown as Praxis shows them', () => {
  const numeric = (id: string) => `:::numeric{id="${id}" prompt="How many?" answer="1"}\n:::`
  const drawing =
    '{"variables":[{"name":"variant","label":"v","kind":"number","min":1,"max":2,"step":1},{"name":"twice","label":"t","kind":"calculated","formula":"variant * 2"}],"introduction":"Use [[variant]].","questions":{"n":{"answerVariable":"twice"}}}'
  const text = (source: QuizSource, values = {}) =>
    paperBlocks(materialize(source, values)).flatMap(block =>
      'inlines' in block ? [block.inlines.map(run => run.text).join('')] : [],
    )
  // The header's title is meta.json's, or else the folder's name, as written; the quiz's own
  // headings stay in its text, values filled in.
  const form = parseQuiz('quiz-4', `# Form [[variant]]\n\n${numeric('n')}\n`, drawing, null)
  assert.equal(form.title, 'quiz-4')
  assert.deepEqual(text(form, { variant: 2 }), ['Use 2.', 'Form 2'])
  assert.equal(
    parseQuiz('q', `# Quiz\n\n${numeric('n')}\n`, null, '{"title":"Compare  \\"a b\\""}').title,
    'Compare  "a b"',
  )
  // A header shows no value and has one line.
  assert.throws(
    () => parseQuiz('q', `# Quiz\n\n${numeric('n')}\n`, drawing, '{"title":"Form [[variant]]"}'),
    /shows the value variant/,
  )
  // Brackets that name no value of the quiz are only text.
  assert.equal(
    parseQuiz(
      'q',
      `# Quiz\n\n${numeric('n')}\n`,
      null,
      '{"title":"Using [[nodiscard]] and [[1, 2], [3, 4]]"}',
    ).title,
    'Using [[nodiscard]] and [[1, 2], [3, 4]]',
  )
  assert.throws(
    () => parseQuiz('q', `# Quiz\n\n${numeric('n')}\n`, null, '{"title":"Quiz 4\\nForm B"}'),
    /more than one line/,
  )
  // What is no value of the quiz stays as written, and a value only an answer is calculated from is
  // never shown.
  assert.deepEqual(
    text(parseQuiz('q', `Mark it [[nodiscard]].\n\n${numeric('n')}\n`, null, null)),
    ['Mark it [[nodiscard]].'],
  )
  assert.deepEqual(
    text(parseQuiz('q', `Write \\[\\[twice\\]\\] here.\n\n${numeric('n')}\n`, drawing, null), {
      variant: 2,
    }),
    ['Use 2.', 'Write [[twice]] here.'],
  )
})

test("a printing keeps a quiz's meta.json as written, and nothing is written through a link out of the data folder", async () => {
  const data = await sampleData()
  const meta = '{"title":"Quiz 3","slug":"sample-quiz","order":4}\n'
  await writeFile(join(data, 'quizzes', 'sample-quiz', 'meta.json'), meta)
  const printing = await createPrinting(data, {
    title: 'Quiz 3',
    parts: whole,
    copies: 1,
    duplex: false,
  })
  assert.deepEqual(
    (await loadPrinting(data, printing.code)).sources.map(source => source.title),
    ['Quiz 3'],
  )
  // The copy keeps the quiz's meta.json as written.
  assert.equal(
    await readFile(
      join(printingFolder(data, printing.code), 'sources', 'sample-quiz', 'meta.json'),
      'utf8',
    ),
    meta,
  )
  // A printings folder that is a link to somewhere else is refused, and nothing lands there.
  const linked = await sampleData()
  const elsewhere = await mkdtemp(join(tmpdir(), 'egret-elsewhere-'))
  await symlink(elsewhere, join(linked, 'printings'))
  await assert.rejects(
    createPrinting(linked, { title: 'Sample', parts: whole, copies: 1, duplex: false }),
    /writes only inside its data folder/,
  )
  assert.deepEqual(await readdir(elsewhere), [])
  // Nor a file that has a second name somewhere else.
  const history = join(printingFolder(data, printing.code), 'history.jsonl')
  await link(history, join(elsewhere, 'copy.jsonl'))
  await assert.rejects(safePath(data, 'printings', printing.code, 'history.jsonl'), /is a link/)
})

test('every quiz folder is listed, links included, and one that is not a quiz says why', async () => {
  const data = await sampleData()
  await mkdir(join(data, 'quizzes', 'Quiz 1'))
  await symlink(join(data, 'quizzes', 'sample-quiz'), join(data, 'quizzes', 'linked-quiz'))
  const slugs = await listQuizSlugs(data)
  assert.deepEqual(slugs, ['Quiz 1', 'linked-quiz', 'sample-quiz'])
  await assert.rejects(
    loadQuiz(join(data, 'quizzes', 'Quiz 1'), 'Quiz 1'),
    /Quiz 1: the quiz folder has no lesson.md/,
  )
  assert.equal(
    (await loadQuiz(join(data, 'quizzes', 'linked-quiz'), 'linked-quiz')).slug,
    'linked-quiz',
  )
})

test("a printing's folder is claimed once, so print runs at the same time never share a code", async () => {
  const data = await sampleData()
  await mkdir(join(data, 'printings'), { recursive: true })
  assert.deepEqual(
    [
      await makeNewFolder(data, 'printings', 'AAAA'),
      await makeNewFolder(data, 'printings', 'AAAA'),
    ],
    [true, false],
  )
  const printings = await Promise.all(
    Array.from({ length: 6 }, () =>
      createPrinting(data, { title: 'Sample', parts: whole, copies: 1, duplex: false }),
    ),
  )
  assert.equal(new Set(printings.map(printing => printing.code)).size, 6)
})
