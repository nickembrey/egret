/** The list of all quizzes: quizzes brought in, put in folders, copied and removed. */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { openMenu } from './visitor.mjs'

export async function walkQuizList(visitor, data, uploads) {
  await visitor.step('quizzes are added from a folder and a zip file', () =>
    bringIn(visitor, uploads),
  )
  await visitor.step('an added quiz opens on the paper', () => openAdded(visitor))
  await visitor.step('quizzes are put in folders', () => putInFolders(visitor))
  await visitor.step('a quiz is copied, and the copy removed', () => copyAndRemove(visitor, data))
}

async function bringIn(visitor, uploads) {
  const { page } = visitor
  await visitor.link('Course').click()
  await visitor.link(/All quizzes \(/).click()
  await visitor.choose(page.getByText('Add a quiz folder'), join(uploads, 'counting-loops'))
  await visitor.thing('Counting Loops').waitFor()
  await visitor.choose(page.getByText('Add a zip file'), join(uploads, 'week3.zip'))
  await visitor.thing('Week three').waitFor()
}

async function openAdded(visitor) {
  const { page } = visitor
  await visitor.link('Counting Loops').first().click()
  await page.waitForTimeout(1500)
  await visitor.picture('added quiz')
  await visitor.link(/←/).click()
  await visitor.heading('All quizzes').waitFor()
}

async function putInFolders(visitor) {
  const { page } = visitor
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
}

async function copyAndRemove(visitor, data) {
  const { page } = visitor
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
}
