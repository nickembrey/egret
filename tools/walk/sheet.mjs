/** The paper a quiz is written on, in Egret's quiz designer, and the tools above it. */
export const NUMBER = 'Add a question answered with a number'
export const CHOICES = 'Add a question with choices'
export const TRUE_OR_FALSE = 'Add a true or false question'
export const VARY =
  'Makes the selected number or words different on every paper, or puts a new number at the cursor'
export const TITLE = 'Title, printed at the head of every page'

export const sheetOf = visitor => visitor.page.locator('.quiz-paper .ProseMirror')

export const tool = (visitor, name) => visitor.button(name, visitor.page.locator('.tools'))

/** Adds a question answered with a number at the cursor. */
export async function askNumber(visitor, prompt, answer) {
  await tool(visitor, NUMBER).click()
  await visitor.type(prompt)
  await visitor.field('Right answer').fill(answer)
}

/** Gives the value called `from` another name. */
export async function renameValue(visitor, from, to) {
  await visitor.field(`Name of ${from}`).fill(to)
  await visitor.field(`Name of ${from}`).press('Tab')
}

/** Makes a new quiz, and puts the cursor on its paper. */
export async function newQuiz(visitor, title) {
  const { page } = visitor
  await page.goto(`${visitor.address}#q`)
  await page.getByLabel('Title of a new quiz').fill(title)
  await visitor.button('Write a new quiz').click()
  const sheet = sheetOf(visitor)
  await sheet.waitFor()
  await page.waitForTimeout(200)
  await sheet.click()
}
