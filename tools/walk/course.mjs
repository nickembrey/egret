/** A course from its first unit to its grades: classes, files, a quiz, its papers, and the scans of
 * them. */
import { join } from 'node:path'
import { addThings, moveAndRemove } from './class-files.mjs'
import { editAsText, makePapers, writeFirstQuiz } from './first-quiz.mjs'
import { walkQuizList } from './quiz-list.mjs'
import { readAndGrade } from './scans-and-grades.mjs'
import { readData } from './visitor.mjs'

export async function walkCourse(visitor, { data, uploads }) {
  await visitor.page.goto(visitor.address)
  const course = async () => JSON.parse(await readData(data, 'course.json'))
  await firstClasses(visitor)
  await sections(visitor, course)
  await addThings(visitor, uploads)
  await writeFirstQuiz(visitor, data)
  const code = await makePapers(visitor, data)
  await editAsText(visitor)
  await walkQuizList(visitor, data, uploads)
  await moveAndRemove(visitor, data, course)
  await aroundTheCourse(visitor, course, uploads)
  await students(visitor, data)
  await readAndGrade(visitor, data, code)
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

async function aroundTheCourse(visitor, course, uploads) {
  await visitor.step('anything is found', () => findAnything(visitor))
  await visitor.step('a change made in another tab is not lost', () =>
    changeInTwoTabs(visitor, course),
  )
  await visitor.step('the first screen leads to the quizzes', () => goToQuizzes(visitor))
  await visitor.step('a name typed outlives a move, and a class is removed', () =>
    renameAndRemoveClass(visitor),
  )
  await visitor.step('hidden files that are left out are said', () =>
    leaveOutHidden(visitor, uploads),
  )
}

async function findAnything(visitor) {
  const { page } = visitor
  const find = page.getByLabel('Find anything in the course')
  await find.fill('main.cpp')
  await page.locator('.hit').first().waitFor()
  await find.fill('loop')
  await page.waitForTimeout(200)
  await visitor.picture('found')
  visitor.check('more than one thing is found', (await page.locator('.hit').count()) > 1)
  await find.fill('')
}

async function changeInTwoTabs(visitor, course) {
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
}

async function goToQuizzes(visitor) {
  const tab = await visitor.secondTab(visitor.address)
  await tab.getByRole('heading', { name: /^Class 1/ }).waitFor()
  await tab.getByRole('link', { name: /All quizzes \(/ }).click()
  await tab.getByRole('heading', { name: 'All quizzes' }).waitFor({ timeout: 4000 })
  await tab.close()
}

async function renameAndRemoveClass(visitor) {
  const { page } = visitor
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
}

async function leaveOutHidden(visitor, uploads) {
  const { page } = visitor
  await visitor.button('Add to Labs').click()
  await visitor.choose(visitor.card('Labs').getByText('Choose a folder'), join(uploads, 'Dotted'))
  await page.getByText('Dotted/.vscode/settings.json').waitFor()
  visitor.check("the Mac's own files are not", !(await page.getByText('.DS_Store').count()))
  await visitor.thing('Dotted').waitFor()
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

async function versionScreen(visitor) {
  await visitor.step('the version screen', async () => {
    await visitor.link('Version and updates').click()
    await visitor.heading('Version and updates').waitFor()
    await visitor.looks('version')
    await visitor.link('← Course').click()
    await visitor.heading(/^Class/).waitFor()
  })
}
