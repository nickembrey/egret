import assert from 'node:assert/strict'
import test from 'node:test'
import { createPrinting } from '../../src/printing/create'
import { existingPrintings, type PrintingPart } from '../../src/printing/record'
import { examData } from '../support/exams'

/** A folder of quizzes, and `refused`: checks that an exam of these parts is not made, for this
 * reason, and that nothing of it is left in the folder. */
async function folderOfQuizzes() {
  const data = await examData()
  const refused = async (parts: PrintingPart[], reason: RegExp, title = 'Exam') => {
    const request = { title, parts, copies: 1, duplex: false }
    await assert.rejects(createPrinting(data, request), reason)
    assert.deepEqual(await existingPrintings(data), [])
  }
  return { refused }
}

test('a heading that the quiz does not have is refused', async () => {
  const { refused } = await folderOfQuizzes()
  await refused(
    [{ quiz: 'arrays', chosen: [7] }],
    /arrays has no heading 7: it has 6 to choose from/,
  )
  await refused([{ quiz: 'arrays', chosen: [0] }], /no heading 0/)
  await refused([{ quiz: 'arrays', chosen: [1.5] }], /no heading 1.5/)
})

test('an exam takes at least one heading of a quiz, and each once', async () => {
  const { refused } = await folderOfQuizzes()
  await refused([{ quiz: 'arrays', chosen: [] }], /choose at least one heading/)
  await refused([{ quiz: 'arrays', chosen: [5, 5] }], /heading 5 is chosen twice/)
  // Heading 1 comes with everything under it, so naming heading 3 too would print it twice.
  await refused(
    [{ quiz: 'arrays', chosen: [1, 3] }],
    /heading 3 stands under heading 1, which is chosen and comes whole/,
  )
})

test('chosen headings that hold no question are refused', async () => {
  const { refused } = await folderOfQuizzes()
  await refused([{ quiz: 'arrays', chosen: [5] }], /hold no question between them/)
})

test('an exam names at least one quiz, each once and with its chosen headings', async () => {
  const { refused } = await folderOfQuizzes()
  await refused([], /choose a quiz/)
  const twice = [
    { quiz: 'arrays', chosen: [1] },
    { quiz: 'arrays', chosen: [5] },
  ]
  await refused(twice, /names each quiz once/)
  await refused([{ quiz: 'arrays' }, { quiz: 'plain', chosen: [1] }], /chosen headings of each/)
})

test("an exam's title is refused when it is empty, too long for a page, or shows a value", async () => {
  const { refused } = await folderOfQuizzes()
  const plain = { quiz: 'plain', chosen: [1] }
  await refused([plain], /give the papers a title/, ' ')
  const long = 'A title far too long to stand at the head of a page '.repeat(4)
  await refused([plain], /too long to print/, long)
  // A page is headed by the title as written, so a value that a quiz draws cannot stand in it.
  const arrays = { quiz: 'arrays', chosen: [5] }
  await refused([plain, arrays], /shows the value size/, 'Arrays of [[size]]')
})
