/** The course's first quiz: written on the paper, printed, and edited as text. */
import { existsSync } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  askNumber,
  CHOICES,
  renameValue,
  sheetOf,
  TITLE,
  tool,
  TRUE_OR_FALSE,
  VARY,
} from './sheet.mjs'
import { readData } from './visitor.mjs'

/** Writes a quiz with one question of each kind, the first about a number that changes. */
export async function writeFirstQuiz(visitor, data) {
  await visitor.step('a quiz is written', () => writeLoop(visitor))
  await visitor.step('it gets a question of each kind', () => askOfEachKind(visitor, data))
  await visitor.step('it shows one paper after another', () => showPapers(visitor))
  await visitor.step('a mistake in an answer is said', () => mistakeInAnswer(visitor))
}

/** Writes a program whose loop ends at a number that changes. */
async function writeLoop(visitor) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await visitor.button('Add to Quizzes').click()
  await page.getByLabel('Title of a new quiz').fill('Loop warm-up')
  await visitor.button('Write a new quiz').click()
  await sheet.waitFor()
  await visitor.picture('designer empty')
  await sheet.click()
  await visitor.type('What does this program print? Trace it first.')
  await visitor.press('Enter')
  await visitor.type('```')
  await visitor.type('for (int i = 0; i < 5')
  await visitor.press('Shift+ArrowLeft')
  await tool(visitor, VARY).click()
  const smallest = page.getByLabel('n: smallest')
  const range = [
    await smallest.inputValue(),
    await page.getByLabel('n: largest').inputValue(),
  ].join()
  visitor.check('the number changes from paper to paper', range === '2,8', range)
  visitor.check(
    'the box of its smallest has the cursor',
    await smallest.evaluate(box => box === document.activeElement),
  )
  await renameValue(visitor, 'n', 'limit')
  await page.getByLabel('limit: smallest').waitFor()
  await sheet.locator('pre').click()
  await visitor.press('End')
  await visitor.type('; i++)')
  await visitor.press('Enter')
  await visitor.type('    cout << i;')
}

async function askOfEachKind(visitor, data) {
  const { page } = visitor
  await askNumber(visitor, 'How many numbers does this print?', 'limit')
  await visitor.saved()
  await tool(visitor, CHOICES).click()
  await visitor.type('Which header does cout need?')
  await visitor.press('Enter')
  await visitor.type('<iostream>')
  await visitor.press('Enter')
  await visitor.type('"string"')
  await page.getByText('has no right answer yet').first().waitFor()
  await page.getByRole('radio', { name: 'This choice is right' }).first().click()
  await visitor.saved()
  await tool(visitor, TRUE_OR_FALSE).click()
  await visitor.type('A for loop may run no times at all.')
  await page.getByRole('radio', { name: 'True is right' }).click()
  await visitor.saved()
  await page.waitForTimeout(700)
  const lesson = await readData(data, 'quizzes', 'loop-warm-up', 'lesson.md')
  visitor.check(
    'the quiz is on disk',
    /\[\[limit\]\]; i\+\+\)\n {4}cout << i;/.test(lesson) &&
      lesson.match(/^:::[a-z]/gm).length === 3,
    lesson,
  )
  await visitor.looks('designer')
}

async function showPapers(visitor) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await sheet.getByText('How many numbers').click()
  await visitor.picture('a number question')
  const drawn = () => sheet.locator('.value').first().innerText()
  const before = await drawn()
  // Two papers can draw the same number, so a few are tried.
  for (let paper = 0; paper < 6 && (await drawn()) === before; paper++) {
    await Promise.all([
      page.waitForResponse(/preview/),
      visitor.button('Try other numbers').click(),
    ])
    await page.waitForTimeout(100)
  }
  visitor.check('another paper has another number', (await drawn()) !== before, before)
  const answered = (await sheet.locator('.cells').first().innerText()).replace(/\s/g, '')
  visitor.check("the box holds this paper's right answer", answered === (await drawn()), answered)
  await visitor.button('As printed').click()
  await page.getByAltText('Page 1 of a paper of this quiz as it is printed').waitFor()
  await visitor.picture('as printed')
  await visitor.button('Write').click()
}

async function mistakeInAnswer(visitor) {
  const { page } = visitor
  await visitor.field('Right answer').fill('limt')
  await page
    .getByText('there is no changing number called limt', { exact: false })
    .first()
    .waitFor()
  await visitor.picture('mistake')
  await visitor.field('Right answer').fill('limit')
  await visitor.saved()
}

/** Every file of a folder with its size and when it was last written. */
async function stamps(folder) {
  const files = (await readdir(folder, { recursive: true })).sort()
  const facts = await Promise.all(files.map(file => stat(join(folder, file))))
  return files.map((file, at) => `${file} ${facts[at].size} ${facts[at].mtimeMs}`).join('\n')
}

/** Makes three papers of the quiz, and gives their printing's code. */
export async function makePapers(visitor, data) {
  const { page } = visitor
  const printings = join(data, 'printings')
  let code
  await visitor.step('papers are made', async () => {
    const side = page.locator('.paper-side')
    await side.locator('input[type=number]').first().fill('3')
    await visitor.button('Make papers', side).click()
    for (let wait = 0; wait < 80 && !code; wait++) {
      await page.waitForTimeout(250)
      const codes = existsSync(printings) ? await readdir(printings) : []
      code = codes.find(one => existsSync(join(printings, one, 'papers.pdf')))
    }
    await page.waitForTimeout(500)
    await visitor.picture('papers made')
    visitor.check('there are papers', Boolean(code))
  })
  await visitor.step('a later change to the quiz leaves its papers alone', async () => {
    const before = await stamps(printings)
    await page.getByLabel(TITLE).fill('Loop warm-up, second')
    await visitor.saved()
    visitor.check('the printing is as it was', (await stamps(printings)) === before)
  })
  return code
}

export async function editAsText(visitor) {
  const { page } = visitor
  await visitor.step('a quiz is edited as text, and put back', async () => {
    await visitor.button('Edit as text').click()
    const text = page.getByLabel('The quiz (lesson.md)')
    await text.waitFor()
    const lesson = await text.inputValue()
    visitor.check('the text is shown', lesson.includes('How many numbers'))
    await text.fill(`${lesson}\n:::short-response{id="why" prompt="Why?"}\n:::\n`)
    await visitor.saved()
    await visitor.picture('as text')
    await visitor.button('Edit on the paper').click()
    await page.getByText('This quiz can be edited only as text').waitFor()
    await visitor.picture('only as text')
    await visitor.button('Put it back as it was when I opened it').click()
    await visitor.button('Drop them').click()
    await sheetOf(visitor).waitFor()
    await page.waitForTimeout(500)
    const questions = await page.locator('.question').count()
    visitor.check('it is the quiz as it was opened', questions === 0, `${questions} questions`)
  })
}
