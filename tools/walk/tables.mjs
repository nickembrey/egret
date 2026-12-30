/** Tables on the paper: made, gone through, asked about and put away. */
import { newQuiz, renameValue, sheetOf, tool, VARY } from './sheet.mjs'
import { readData } from './visitor.mjs'

const tableOf = data => readData(data, 'quizzes', 'reading-a-table', 'lesson.md')

export async function walkTables(visitor, data) {
  await visitor.step('a table with a number that changes', () => makeTable(visitor))
  await visitor.step('Tab goes through a table, and makes a row at its end', () =>
    tabThrough(visitor, data),
  )
  await visitor.step('a row is removed, and brought back', () => removeRow(visitor, data))
  await visitor.step('an answer worked out from the table', () => askAboutTable(visitor))
  await visitor.step("the table's tools do not move the paper", () => showTools(visitor))
}

async function makeTable(visitor) {
  const { page } = visitor
  await newQuiz(visitor, 'Reading a table')
  await visitor.type('A program has these constants.')
  await visitor.press('Enter')
  await tool(visitor, 'Add a table').click()
  for (const cell of ['Name', 'Value on your paper']) {
    await visitor.type(cell)
    await visitor.press('Tab')
  }
  await visitor.press('Control+e')
  await visitor.type('LIMIT')
  await visitor.press('Tab')
  await visitor.type('12')
  await visitor.press('Shift+ArrowLeft', 'Shift+ArrowLeft')
  await tool(visitor, VARY).click()
  await renameValue(visitor, 'n', 'limit')
  await page.getByLabel('limit: smallest').fill('9')
  await page.getByLabel('limit: largest').fill('15')
  await page.getByText('Each paper gets one of 9, 10, 11 … 15.').waitFor()
}

async function tabThrough(visitor, data) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await sheet.locator('td').nth(2).click()
  await visitor.press('Control+e')
  await visitor.type('STEP')
  await visitor.press('Tab')
  await visitor.type('3')
  await visitor.press('Tab')
  await visitor.type('last row, made by Tab')
  await visitor.press('Tab')
  await visitor.type('[[limit]]')
  await visitor.saved()
  await page.waitForTimeout(600)
  await visitor.picture('table')
  const rows = [
    /\| Name\s*\| Value on your paper\s*\|/,
    /\| `LIMIT`\s*\| \[\[limit\]\]\s*\|/,
    /\| last row, made by Tab\s*\| \[\[limit\]\]\s*\|/,
  ]
  const text = await tableOf(data)
  visitor.check(
    'the file has the table',
    rows.every(row => row.test(text)),
    text,
  )
}

async function removeRow(visitor, data) {
  await tool(visitor, 'Remove this row').click()
  await visitor.saved()
  visitor.check('it goes', !(await tableOf(data)).includes('last row'))
  await visitor.press('Control+z')
  await visitor.saved()
  visitor.check('it comes back', (await tableOf(data)).includes('last row'))
}

async function askAboutTable(visitor) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await sheet.locator('p').last().click()
  await tool(visitor, 'Add a question answered with a number').click()
  await visitor.type('What is LIMIT plus STEP?')
  await visitor.button('limit').click()
  await visitor.field('Right answer').press('End')
  await visitor.type(' + 3')
  await page.getByText('on this paper.').waitFor()
  await visitor.saved()
  await page.waitForTimeout(500)
  await visitor.looks('table asked about')
  await visitor.button('As printed').click()
  await visitor.picture('table printed')
  await visitor.button('Write').click()
}

async function showTools(visitor) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await sheet.locator('p').first().click()
  await page.evaluate(() => scrollTo(0, 0))
  const top = () =>
    sheet.locator('table').evaluate(element => Math.round(element.getBoundingClientRect().top))
  const before = await top()
  await sheet.locator('td').nth(1).click()
  await page.waitForTimeout(100)
  visitor.check('it stays', (await top()) === before, `${before}, then ${await top()}`)
  await visitor.picture('table tools')
}
