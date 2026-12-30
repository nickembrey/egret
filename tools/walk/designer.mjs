/** The quiz designer by itself: tables, typing fast, pasting, moving, undoing, pages, and what must
 * not be lost. */
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { askNumber, CHOICES, newQuiz, renameValue, sheetOf, TITLE, tool } from './sheet.mjs'
import { walkTables } from './tables.mjs'
import { readData } from './visitor.mjs'

export async function walkDesigner(visitor, { data }) {
  const lesson = slug => readData(data, 'quizzes', slug, 'lesson.md')
  await walkTables(visitor, data)
  await typing(visitor, lesson)
  await pasting(visitor)
  await order(visitor, lesson)
  await changingWords(visitor, data)
  await pages(visitor)
  await notSaved(visitor, data)
}

/** Leaves the quiz and opens it again, so that it is read from its files. */
async function reopen(visitor) {
  const { page } = visitor
  const address = page.url()
  await page.goto(`${visitor.address}#s`)
  await visitor.heading('Scans and grades').waitFor()
  await page.goto(address)
  await sheetOf(visitor).waitFor()
  await page.waitForTimeout(400)
}

async function typing(visitor, lesson) {
  const sheet = sheetOf(visitor)
  await visitor.step('what is typed while papers are drawn is all kept', async () => {
    await newQuiz(visitor, 'Fast')
    const text = Array(2)
      .fill(
        'The quick brown fox jumps over the lazy dog and then it does so again, because one sentence is too short to meet a preview.',
      )
      .join(' ')
    await visitor.type(text, 12)
    await visitor.press('Enter')
    await visitor.type('- one', 60)
    await visitor.press('Enter')
    await visitor.type('two', 400)
    await visitor.press('Enter', 'Enter')
    await visitor.type('End.')
    await visitor.saved()
    const kept = await lesson('fast')
    visitor.check(
      'all of it is there',
      kept.includes(`${text}\n\n- one\n- two\n\nEnd.`),
      JSON.stringify(kept),
    )
  })
  await visitor.step('quotation marks', async () => {
    await newQuiz(visitor, 'Quotes')
    await askNumber(visitor, 'What does cout << "hi" print?', '2')
    await visitor.saved()
    const kept = await lesson('quotes')
    visitor.check(
      'they are curly where a straight one cannot be kept',
      kept.includes('\u201chi\u201d'),
      kept,
    )
    await reopen(visitor)
    const prompt = sheet.locator('[data-prompt]')
    const shown = await prompt.innerText()
    visitor.check(
      'the question is the same when opened again',
      shown === 'What does cout << \u201chi\u201d print?',
      shown,
    )
    await prompt.click()
    visitor.check('and its answer', (await visitor.field('Right answer').inputValue()) === '2')
  })
}

const FROM_THE_WEB = `<h2 style="color:red">A heading</h2><p>Some <b>bold</b>
words with <a href="https://example.com">a link</a> and an <img src="x.png"> image.</p>
<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>
<ul><li>x<ul><li>y</li></ul></li></ul><script>alert(1)</script>`

async function paste(visitor, html, plain) {
  await sheetOf(visitor).evaluate(
    (node, [rich, text]) => {
      const clipboardData = new DataTransfer()
      if (rich) clipboardData.setData('text/html', rich)
      clipboardData.setData('text/plain', text)
      node.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      )
    },
    [html, plain],
  )
  await visitor.page.waitForTimeout(100)
}

async function pasting(visitor) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await visitor.step('pasting from a web page leaves only what prints', async () => {
    await newQuiz(visitor, 'Pasted')
    await paste(visitor, FROM_THE_WEB, 'A heading')
    await visitor.saved()
    await page.waitForTimeout(500)
    await visitor.picture('pasted')
    const note = await page.locator('.paper-side .note').innerText()
    visitor.check('only a question is missing', note === 'The quiz has no questions', note)
  })
  await visitor.step('pasted lines are choices', async () => {
    await sheet.locator('p').last().click()
    await tool(visitor, CHOICES).click()
    await visitor.type('Pick')
    await visitor.press('Enter')
    await paste(visitor, '', 'one\ntwo\nthree')
    await visitor.saved()
    const choices = await sheet.locator('.option').count()
    visitor.check('each line is one', choices >= 3, String(choices))
    await visitor.picture('pasted choices')
  })
}

async function order(visitor, lesson) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await visitor.step('questions are moved, removed and brought back', async () => {
    await newQuiz(visitor, 'Order')
    for (const prompt of ['First?', 'Second?']) {
      await askNumber(visitor, prompt, '1')
      await sheet.locator('p').last().click()
    }
    await sheet.getByText('Second?').click()
    await tool(visitor, 'Move this up').click()
    await visitor.saved()
    const moved = await lesson('order')
    visitor.check('the second is first', moved.indexOf('Second?') < moved.indexOf('First?'))
    await page.getByText('Question 1: a number').waitFor()
    await visitor.button('Write something above it').click()
    await visitor.type('Above the second.')
    await visitor.saved()
    const written = await lesson('order')
    visitor.check(
      'the text is above it',
      written.indexOf('Above the second.') < written.indexOf('Second?'),
    )
    await sheet.getByText('First?').click()
    await visitor.button('Remove this question').click()
    await visitor.saved()
    visitor.check('one is removed', !(await lesson('order')).includes('First?'))
    await visitor.press('Control+z')
    await visitor.saved()
    visitor.check('and brought back', (await lesson('order')).includes('First?'))
    await visitor.picture('order')
  })
}

async function changingWords(visitor, data) {
  const { page } = visitor
  await visitor.step('words that change, some of them signs', async () => {
    await newQuiz(visitor, 'Bars')
    await visitor.button('one of some words').click()
    await renameValue(visitor, 'n', 'op')
    const words = page.getByLabel('op: its words, one on each line')
    await words.fill('&&\n||')
    await words.press('End')
    await visitor.press('Enter')
    await page.waitForTimeout(1200)
    await visitor.type('!')
    const typed = await words.inputValue()
    visitor.check(
      'a new line stays while it is typed',
      typed === '&&\n||\n!',
      JSON.stringify(typed),
    )
    await sheetOf(visitor).click()
    await askNumber(visitor, 'How long is "[[op]]" here', '2')
    await visitor.saved()
    await visitor.picture('words')
    const values = JSON.parse(await readData(data, 'quizzes', 'bars', 'written-quiz-values.json'))
    visitor.check('all are kept', values.variables[0].choices.join() === '&&,||,!')
    const { prompt } = values.questions.q1
    visitor.check(
      'straight marks stay beside a changing word',
      prompt === 'How long is "[[op]]" here',
      prompt,
    )
  })
}

async function pages(visitor) {
  const { page } = visitor
  const sheet = sheetOf(visitor)
  await visitor.step('where each page begins is marked', async () => {
    await newQuiz(visitor, 'Long')
    for (let question = 0; question < 3; question++) {
      await tool(visitor, CHOICES).click()
      await visitor.type(`Question ${question}?`)
      for (let choice = 0; choice < 9; choice++) {
        await visitor.press('Enter')
        await visitor.type(`choice ${choice}`)
      }
      await sheet.locator('p').last().click()
    }
    for (let line = 0; line < 6; line++) {
      await visitor.type(`Line ${line} below.`)
      await visitor.press('Enter')
    }
    for (let question = 0; question < 3; question++) {
      await sheet.locator('.question').nth(question).getByRole('radio').first().click()
    }
    await visitor.saved()
    await page.waitForTimeout(800)
    const turns = await sheet.locator('.turn').allInnerTexts()
    visitor.check('page 2 is', turns[0] === 'Page 2 begins here', JSON.stringify(turns))
    await visitor.withHeight(2200, async () => {
      await visitor.picture('pages')
      await visitor.button('As printed').click()
      await visitor.picture('pages printed')
      await visitor.button('Write').click()
    })
  })
}

async function notSaved(visitor, data) {
  const { page } = visitor
  await visitor.step('no papers are made of what is not saved', async () => {
    await page.goto(`${visitor.address}#q`)
    await visitor.link('Bars').first().click()
    await sheetOf(visitor).waitFor()
    const tab = await visitor.secondTab()
    await tab.getByLabel(TITLE).waitFor()
    await page.getByLabel(TITLE).fill('Bars one')
    await visitor.saved()
    await tab.getByLabel(TITLE).fill('Bars two')
    await tab.getByText('was changed elsewhere since it was opened').waitFor()
    await tab.getByRole('button', { name: 'Make papers' }).click()
    await tab.getByText('What is shown here is not saved').waitFor()
    await tab.waitForTimeout(500)
    const printings = join(data, 'printings')
    visitor.check('none are', !existsSync(printings) || (await readdir(printings)).length === 0)
    await tab.getByRole('link', { name: 'Scans and grades' }).click()
    await tab.getByRole('heading', { name: 'Scans and grades' }).waitFor()
    await tab.close()
  })
  await visitor.step('closing the page with something not saved asks first', async () => {
    const tab = await visitor.secondTab()
    let asked = 0
    tab.on('dialog', dialog => {
      asked++
      void dialog.accept()
    })
    await tab.locator('.quiz-paper .ProseMirror p').last().click()
    await tab.keyboard.type('x')
    await tab.close({ runBeforeUnload: true })
    for (let wait = 0; wait < 20 && !asked; wait++) await page.waitForTimeout(100)
    visitor.check('it asks once', asked === 1, String(asked))
  })
}
