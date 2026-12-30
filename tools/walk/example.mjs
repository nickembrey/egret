/** The public example: Egret in the browser alone, with a made-up course in it. */
export async function walkExample(visitor) {
  const { page } = visitor
  await page.goto(visitor.address)
  await visitor.step('a class of the made-up course', async () => {
    await visitor
      .link(/For loops/)
      .first()
      .click()
    await page.getByText('even-numbers').waitFor()
    await visitor.picture('class')
  })
  await visitor.step('its quiz can be changed', async () => {
    await visitor.link('Edit').first().click()
    await page.locator('.quiz-paper .value').first().waitFor()
    await page.waitForTimeout(2500)
    await visitor.picture('designer')
    await page.locator('.quiz-paper [data-prompt]').first().click()
    await visitor.press('End')
    await visitor.type(' Changed here.')
    await visitor.saved()
    await page.waitForTimeout(1500)
    await visitor.picture('changed')
  })
  await visitor.step('scans and grades', async () => {
    await visitor.link('Scans and grades').click()
    await page.waitForTimeout(1500)
    await visitor.picture('scans')
  })
  await visitor.step('a file is added', async () => {
    await visitor.link('Course').click()
    await visitor.link(/While loops/).click()
    await visitor.button('Add to Slides').click()
    await visitor.choose(page.getByText('Choose files'), {
      name: 'mine.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello'),
    })
    await page.getByText('mine', { exact: true }).waitFor()
    await visitor.picture('added')
  })
}
