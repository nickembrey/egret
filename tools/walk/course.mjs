/** A course from its first unit to its grades: classes, files, a quiz, its papers, and the scans of
 * them. */
import { existsSync } from 'node:fs'
import { readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { answer, printedPages } from '../record/handed-in.mjs'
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

const NAMES = ['Wren Abbott', 'Sol Hartwell', 'Mina Okafor']

export async function walkCourse(visitor, { data, uploads }) {
  await visitor.page.goto(visitor.address)
  const course = async () => JSON.parse(await readData(data, 'course.json'))
  await firstClasses(visitor)
  await sections(visitor, course)
  await things(visitor, uploads)
  await firstQuiz(visitor, data)
  const code = await papers(visitor, data)
  await quizAsText(visitor)
  await quizList(visitor, data, uploads)
  await movingAndRemoving(visitor, data, course)
  await aroundTheCourse(visitor, course, uploads)
  await students(visitor, data)
  await scansAndGrades(visitor, data, code)
  await versionScreen(visitor)
}

async function addClass(visitor, title) {
  await visitor.button('Add a class').click()
  await visitor.page.getByLabel('What is the class about?').fill(title)
  await visitor.button('Add').first().click()
  await visitor.heading(new RegExp(title)).waitFor()
}

async function firstClasses(visitor) {
  const { page } = visitor
  await visitor.step('the first unit', async () => {
    await page.getByText('Build your course').waitFor()
    await visitor.looks('empty')
    await page.getByLabel('Name of the first unit').fill('First programs')
    await visitor.button('Add the unit').click()
    await visitor.heading('Unit 1: First programs').waitFor()
  })
  await visitor.step('classes', async () => {
    await addClass(visitor, 'Printing')
    await addClass(visitor, 'Variables')
    await visitor.button('Add a unit').click()
    await page.getByLabel('What is the unit called?').fill('Loops')
    await visitor.button('Add').first().click()
    await visitor.link(/Unit 2/).click()
    await addClass(visitor, 'For loops')
  })
}

async function sections(visitor, course) {
  const { page } = visitor
  await visitor.step('the sections of a class', async () => {
    await visitor.button('Choose the sections').click()
    await visitor.button('Homework').click()
    await page.getByLabel('Name of the section Homework').waitFor()
    await page.getByLabel('Name of the section Handouts').fill('Worksheets')
    await page.getByLabel('Name of the section Handouts').press('Tab')
    await page.getByLabel('Name of the section Worksheets').waitFor()
    await visitor.looks('sections')
    await visitor.button('Done').click()
    const names = (await course()).sections.map(section => section.name).join()
    visitor.check(
      'the sections are kept',
      names === 'Slides,Reading,Worksheets,Labs,Quizzes,Homework',
      names,
    )
  })
}

async function things(visitor, uploads) {
  const { page } = visitor
  await visitor.step('a file is chosen', async () => {
    await visitor.button('Add to Slides').click()
    await visitor.choose(visitor.card('Slides').getByText('Choose files'), [
      join(uploads, 'For loops.pdf'),
    ])
    await visitor.thing('For loops').waitFor()
    visitor.check(
      'its pages are counted',
      /3 pages/.test(await visitor.thing('For loops').innerText()),
    )
  })
  await visitor.step('files are dropped', async () => {
    const script = '<script>document.title="x"</script>'
    const picture = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'
    await visitor.drop(visitor.card('Worksheets'), [
      ['Counting.txt', 'count'],
      ['evil.html', script],
      ['pic.svg', picture],
    ])
    await visitor.thing('evil').waitFor()
  })
  await visitor.step('a folder is chosen', async () => {
    await visitor.button('Add to Labs').click()
    await visitor.choose(
      visitor.card('Labs').getByText('Choose a folder'),
      join(uploads, 'Lab one'),
    )
    await visitor.thing('Lab one').waitFor()
    await page.getByText('Lab one', { exact: true }).click()
    await page.getByText('src/main.cpp').waitFor()
  })
  await visitor.step('a link is added, to a page of the web only', async () => {
    await visitor.button('Add to Reading').click()
    await page.getByLabel('The address of the link').fill('javascript:alert(1)')
    await visitor.button('Add the link').click()
    await page.getByText('A link starts with http').waitFor()
    await page.getByLabel('The address of the link').fill('en.cppreference.com/w/cpp/language/for')
    await page.getByLabel('What to call the link').fill('The for loop')
    await visitor.button('Add the link').click()
    await visitor.thing('The for loop').waitFor()
  })
  await visitor.step('a file that could run something is downloaded, not opened', async () => {
    for (const name of ['evil', 'pic']) await downloaded(visitor, name)
  })
}

async function downloaded(visitor, name) {
  const link = visitor.thing(name).locator('a').first()
  const address = new URL(await link.getAttribute('href'), visitor.address).href
  const headers = (await visitor.page.request.get(address)).headers()
  const safe =
    headers['content-type'] === 'application/octet-stream' &&
    headers['x-content-type-options'] === 'nosniff'
  visitor.check(`${name} is a download`, safe, JSON.stringify(headers))
  const [download] = await Promise.all([visitor.page.waitForEvent('download'), link.click()])
  const saved = download.suggestedFilename()
  visitor.check(`${name} is saved under its name`, /evil\.html|pic\.svg/.test(saved), saved)
}

/** Writes a quiz with one question of each kind, the first about a number that changes. */
async function firstQuiz(visitor, data) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await visitor.step('a quiz is written', async () => {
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
  })
  await visitor.step('it gets a question of each kind', async () => {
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
  })
  await visitor.step('it shows one paper after another', async () => {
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
  })
  await visitor.step('a mistake in an answer is said', async () => {
    await visitor.field('Right answer').fill('limt')
    await page
      .getByText('there is no changing number called limt', { exact: false })
      .first()
      .waitFor()
    await visitor.picture('mistake')
    await visitor.field('Right answer').fill('limit')
    await visitor.saved()
  })
}

/** Every file of a folder with its size and when it was last written. */
async function stamps(folder) {
  const files = (await readdir(folder, { recursive: true })).sort()
  const facts = await Promise.all(files.map(file => stat(join(folder, file))))
  return files.map((file, at) => `${file} ${facts[at].size} ${facts[at].mtimeMs}`).join('\n')
}

/** Makes three papers of the quiz, and gives their printing's code. */
async function papers(visitor, data) {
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

async function quizAsText(visitor) {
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

async function quizList(visitor, data, uploads) {
  const { page } = visitor
  await visitor.step('quizzes are added from a folder and a zip file', async () => {
    await visitor.link('Course').click()
    await visitor.link(/All quizzes \(/).click()
    await visitor.choose(page.getByText('Add a quiz folder'), join(uploads, 'counting-loops'))
    await visitor.thing('Counting Loops').waitFor()
    await visitor.choose(page.getByText('Add a zip file'), join(uploads, 'week3.zip'))
    await visitor.thing('Week three').waitFor()
  })
  await visitor.step('an added quiz opens on the paper', async () => {
    await visitor.link('Counting Loops').first().click()
    await page.waitForTimeout(1500)
    await visitor.picture('added quiz')
    await visitor.link(/←/).click()
    await visitor.heading('All quizzes').waitFor()
  })
  await visitor.step('quizzes are put in folders', async () => {
    await visitor.button('New folder').click()
    await page.getByLabel('What is the folder called?').fill('Loops')
    await visitor.button('Make the folder').click()
    await visitor.card('Loops').waitFor()
    await openMenu(visitor, 'Week three')
    await page
      .locator('label', { hasText: /^Folder/ })
      .locator('select')
      .selectOption({ label: 'Loops' })
    await visitor.card('Loops').getByText('Week three').waitFor()
    await visitor.press('Escape')
    await visitor.thing('Counting Loops').dragTo(visitor.card('Loops'))
    await visitor.card('Loops').getByText('Counting Loops').waitFor()
    await visitor.looks('quizzes')
  })
  await visitor.step('a quiz is copied, and the copy removed', async () => {
    if (!(await visitor.button('Make a copy').count())) await openMenu(visitor, 'Week three')
    await visitor.button('Make a copy').first().click()
    const copies = page.locator('.thing').filter({ hasText: /Week three.*(copy|2)/i })
    await copies.first().waitFor()
    await visitor.button('Move, rename or remove', copies.last()).click()
    await visitor.button('Remove').click()
    await visitor.button('Remove the quiz').click()
    await page.waitForTimeout(600)
    visitor.check('it is moved to Removed', existsSync(join(data, 'Removed')))
    await visitor.picture('quiz removed')
  })
}

const openMenu = (visitor, thing) =>
  visitor.button('Move, rename or remove', visitor.thing(thing)).click()

async function movingAndRemoving(visitor, data, course) {
  const { page } = visitor
  await visitor.step('things are moved by dragging', async () => {
    await visitor
      .link(/For loops/)
      .first()
      .click()
    await visitor.thing('Counting').first().waitFor()
    await visitor.withHeight(1700, async () => {
      await visitor.thing('Counting').dragTo(visitor.card('Homework'))
      await visitor.card('Homework').getByText('Counting').waitFor()
      await visitor
        .thing('evil')
        .dragTo(page.locator('aside a.class').filter({ hasText: 'Variables' }))
      await page.waitForTimeout(500)
      const { items } = (await course()).units[0].classes[1]
      visitor.check(
        'one is in the other class',
        items.some(item => item.name === 'evil'),
      )
    })
    await visitor.looks('class')
  })
  await visitor.step('a section that holds something stays', async () => {
    await visitor.button('Choose the sections').click()
    const slides = page
      .locator('.thing')
      .filter({ has: page.getByLabel('Name of the section Slides') })
    visitor.check('it cannot be removed', await visitor.button('Remove', slides).isDisabled())
    await visitor.button('Done').click()
  })
  await visitor.step('a file is removed', async () => {
    await openMenu(visitor, 'pic')
    await visitor.picture('remove a file')
    await visitor.button('Remove').click()
    await visitor.button('Remove').last().click()
    await page.waitForTimeout(600)
    const removed = await readdir(join(data, 'Removed'), { recursive: true })
    visitor.check(
      'it is in Removed',
      removed.some(path => path.endsWith('pic.svg')),
      removed.join(),
    )
    visitor.check(
      'it is gone from the class',
      !existsSync(join(data, 'course', 'For loops', 'pic.svg')),
    )
  })
}

async function aroundTheCourse(visitor, course, uploads) {
  const { page } = visitor
  await visitor.step('anything is found', async () => {
    const find = page.getByLabel('Find anything in the course')
    await find.fill('main.cpp')
    await page.locator('.hit').first().waitFor()
    await find.fill('loop')
    await page.waitForTimeout(200)
    await visitor.picture('found')
    visitor.check('more than one thing is found', (await page.locator('.hit').count()) > 1)
    await find.fill('')
  })
  await visitor.step('a change made in another tab is not lost', async () => {
    const tab = await visitor.secondTab()
    await visitor.button('Rename', tab).first().waitFor()
    await visitor.button('Rename').first().click()
    await visitor.field('The course').fill('Programming in C++')
    await visitor.button('Save').click()
    await visitor.heading('Programming in C++').waitFor()
    await visitor.button('Rename', tab).first().click()
    await tab.getByLabel('The course', { exact: true }).fill('Another')
    await tab.getByRole('button', { name: 'Save' }).click()
    await tab.getByText('was changed elsewhere').waitFor()
    visitor.check('the first change stands', (await course()).title === 'Programming in C++')
    await tab.close()
  })
  await visitor.step('the first screen leads to the quizzes', async () => {
    const tab = await visitor.secondTab(visitor.address)
    await tab.getByRole('heading', { name: /^Class 1/ }).waitFor()
    await tab.getByRole('link', { name: /All quizzes \(/ }).click()
    await tab.getByRole('heading', { name: 'All quizzes' }).waitFor({ timeout: 4000 })
    await tab.close()
  })
  await visitor.step('a name typed outlives a move, and a class is removed', async () => {
    await page.goto(`${visitor.address}#q`)
    await visitor.link(/Unit 1/).click()
    await addClass(visitor, 'Extra')
    await visitor.button('Edit this class').click()
    await page.getByLabel('Name of the class').fill('Extra renamed')
    await visitor.button('Move up').first().click()
    await visitor.heading(/Extra renamed/).waitFor()
    await visitor.button('Remove this class').click()
    await visitor.button('Remove the class').click()
    await visitor.heading(/^Unit 1/).waitFor()
    await visitor.link('Course').click()
    await visitor.heading(/^Class 1/).waitFor({ timeout: 4000 })
  })
  await visitor.step('hidden files that are left out are said', async () => {
    await visitor.button('Add to Labs').click()
    await visitor.choose(visitor.card('Labs').getByText('Choose a folder'), join(uploads, 'Dotted'))
    await page.getByText('Dotted/.vscode/settings.json').waitFor()
    visitor.check("the Mac's own files are not", !(await page.getByText('.DS_Store').count()))
    await visitor.thing('Dotted').waitFor()
  })
}

async function students(visitor, data) {
  const { page } = visitor
  await visitor.step('the list of students', async () => {
    await visitor.link(/^Students \(/).click()
    await visitor.heading('Nobody yet').waitFor()
    await page
      .getByLabel('Students, one on each line')
      .fill('Wren Abbott\nHartwell, Sol\n\nMina Okafor')
    await visitor.button('Save the list').click()
    await visitor.heading('3 students').waitFor()
    await visitor.looks('students')
    const list = await readData(data, 'roster.txt')
    visitor.check('it is on disk', list === 'Wren Abbott\nHartwell, Sol\nMina Okafor\n', list)
  })
}

/** Fills in the three papers with right answers, but 77 for the second's first number, and zips the
 * scans. */
async function handIn(visitor, data, code) {
  const { run } = await (await visitor.page.request.get(`${visitor.address}api/run`)).json()
  const view = await (
    await visitor.page.request.get(`${visitor.address}api/printings/${code}`, {
      headers: { 'x-egret': run },
    })
  ).json()
  const files = {}
  for (const [at, side] of (await printedPages(data, code)).entries()) {
    const { answers } = view.papers[side.paper - 1]
    const instead = side.paper === 2 ? { [answers[0].key]: '77' } : {}
    answer(side, answers, { name: NAMES[side.paper - 1], instead })
    files[`scan-${at + 1}.png`] = side.canvas.toBuffer('image/png')
  }
  return Buffer.from(zipSync(files, { level: 0 }))
}

async function scansAndGrades(visitor, data, code) {
  const { page } = visitor
  await visitor.step('scans are read and graded', async () => {
    const scans = join(data, '..', 'scans.zip')
    await writeFile(scans, await handIn(visitor, data, code))
    await visitor.link('Scans and grades').click()
    const files = page.locator('input[type=file]').first()
    await files.waitFor({ state: 'attached' })
    await visitor.picture('before the scans')
    await files.setInputFiles(scans)
    await page.waitForTimeout(9000)
    await visitor.looks('scans')
    await page.goto(`${visitor.address}#p/${code}`)
    await page.getByText('scanned').first().waitFor()
    await page.waitForTimeout(800)
    await visitor.looks('printing')
    const link = await visitor.link(/Download the grades/).getAttribute('href')
    const grades = await (await page.request.get(new URL(link, visitor.address).href)).text()
    visitor.check(
      'each paper has a row of grades',
      grades.trim().split('\n').length === 1 + NAMES.length,
      grades,
    )
  })
}

async function versionScreen(visitor) {
  await visitor.step('the version screen', async () => {
    await visitor.link('Version and updates').click()
    await visitor.heading('Version and updates').waitFor()
    await visitor.looks('version')
    await visitor.link('← Course').click()
    await visitor.heading(/^Class/).waitFor()
  })
}
