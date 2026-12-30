import assert from 'node:assert/strict'
import { link, mkdir, readdir, readFile, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { composePaper } from '../../src/printing/compose'
import { loadPrinting, type Printing } from '../../src/printing/record'
import { makeNewFolder, safePath } from '../../src/storage/data-folder'
import { emptyFolder, sampleData } from '../support/data'
import { print, printingFolder } from '../support/printings'

/** Every paper of a printing, as it is composed from what the printing keeps. */
async function composedPapers(data: string, printing: Printing) {
  const { sources } = await loadPrinting(data, printing.code)
  return printing.papers.map(paper => composePaper(printing, sources, paper))
}

test('each paper draws its own values, and shows them', async () => {
  const data = await sampleData()
  const printing = await print(data, { copies: 2, draws: [0, 2, 4, 6, 0, 12] })
  assert.deepEqual(
    printing.papers.map(paper => paper.values[0]),
    [
      { limit: 9, step: 4, dividend: 21 },
      { limit: 15, step: 2, dividend: 29 },
    ],
  )
  assert.deepEqual(
    (await composedPapers(data, printing)).map(({ prompts }) => prompts.get('division')),
    [
      'What is the value of the C++ expression 21 / 5?',
      'What is the value of the C++ expression 29 / 5?',
    ],
  )
})

test("a paper's right answers follow the quiz's formulas from its own values", async () => {
  const data = await sampleData()
  const printing = await print(data, { copies: 2, draws: [0, 2, 4, 6, 0, 12] })
  const answers = (await composedPapers(data, printing)).map(({ questions }) =>
    ['loop-count', 'loop-last', 'division'].map(
      key => (questions.get(key) as { answer: number }).answer,
    ),
  )
  assert.deepEqual(answers, [
    // The loop's i takes 0, 4, 8 below 9: three passes, the last at 8. 21 / 5 is 4.
    [3, 8, 4],
    // It takes 0, 2, ... 14 below 15: eight passes, the last at 14. 29 / 5 is 5.
    [8, 14, 5],
  ])
})

test('a printing keeps the quiz as printed, so a later edit to the quiz does not change it', async () => {
  const data = await sampleData()
  const printing = await print(data)
  const file = join(data, 'quizzes', 'sample-quiz', 'lesson.md')
  const text = await readFile(file, 'utf8')
  await writeFile(file, text.replace('answer="3" points="2"', 'answer="3" points="5"'))
  const [paper] = await composedPapers(data, printing)
  assert.equal(paper!.questions.get('division')!.points, 2)
})

test("a printing keeps the quiz's meta.json as written, and the title it gives", async () => {
  const data = await sampleData()
  const meta = '{"title":"Quiz 3","slug":"sample-quiz","order":4}\n'
  await writeFile(join(data, 'quizzes', 'sample-quiz', 'meta.json'), meta)
  const { code } = await print(data)
  assert.deepEqual(
    (await loadPrinting(data, code)).sources.map(source => source.title),
    ['Quiz 3'],
  )
  const kept = join(printingFolder(data, code), 'sources', 'sample-quiz', 'meta.json')
  assert.equal(await readFile(kept, 'utf8'), meta)
})

test("a printing's folder is claimed by one print run only", async () => {
  const data = await sampleData()
  await mkdir(join(data, 'printings'), { recursive: true })
  assert.equal(await makeNewFolder(data, 'printings', 'AAAA'), true)
  assert.equal(await makeNewFolder(data, 'printings', 'AAAA'), false)
})

test('print runs at the same time never share a code', async () => {
  const data = await sampleData()
  const printings = await Promise.all(Array.from({ length: 6 }, () => print(data)))
  assert.equal(new Set(printings.map(printing => printing.code)).size, 6)
})

test('nothing is printed into a folder that is a link to a place outside the data folder', async () => {
  const data = await sampleData()
  const elsewhere = await emptyFolder()
  await symlink(elsewhere, join(data, 'printings'))
  await assert.rejects(print(data), /writes only inside its data folder/)
  assert.deepEqual(await readdir(elsewhere), [])
})

test("a printing's file that has a second name somewhere else is not written", async () => {
  const data = await sampleData()
  const { code } = await print(data)
  const history = join(printingFolder(data, code), 'history.jsonl')
  await link(history, join(await emptyFolder(), 'copy.jsonl'))
  await assert.rejects(safePath(data, 'printings', code, 'history.jsonl'), /is a link/)
})
