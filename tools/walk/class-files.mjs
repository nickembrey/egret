/** The files, folders and links of a class: added, moved and removed. */
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { openMenu } from './visitor.mjs'

export async function addThings(visitor, uploads) {
  await visitor.step('a file is chosen', () => chooseFile(visitor, uploads))
  await visitor.step('files are dropped', () => dropFiles(visitor))
  await visitor.step('a folder is chosen', () => chooseFolder(visitor, uploads))
  await visitor.step('a link is added, to a page of the web only', () => addLink(visitor))
  await visitor.step('a file that could run something is downloaded, not opened', () =>
    downloadUnsafe(visitor),
  )
}

async function chooseFile(visitor, uploads) {
  await visitor.button('Add to Slides').click()
  await visitor.choose(visitor.card('Slides').getByText('Choose files'), [
    join(uploads, 'For loops.pdf'),
  ])
  await visitor.thing('For loops').waitFor()
  visitor.check(
    'its pages are counted',
    /3 pages/.test(await visitor.thing('For loops').innerText()),
  )
}

async function dropFiles(visitor) {
  const script = '<script>document.title="x"</script>'
  const picture = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'
  await visitor.drop(visitor.card('Worksheets'), [
    ['Counting.txt', 'count'],
    ['evil.html', script],
    ['pic.svg', picture],
  ])
  await visitor.thing('evil').waitFor()
}

async function chooseFolder(visitor, uploads) {
  const { page } = visitor
  await visitor.button('Add to Labs').click()
  await visitor.choose(visitor.card('Labs').getByText('Choose a folder'), join(uploads, 'Lab one'))
  await visitor.thing('Lab one').waitFor()
  await page.getByText('Lab one', { exact: true }).click()
  await page.getByText('src/main.cpp').waitFor()
}

async function addLink(visitor) {
  const { page } = visitor
  await visitor.button('Add to Reading').click()
  await page.getByLabel('The address of the link').fill('javascript:alert(1)')
  await visitor.button('Add the link').click()
  await page.getByText('A link starts with http').waitFor()
  await page.getByLabel('The address of the link').fill('en.cppreference.com/w/cpp/language/for')
  await page.getByLabel('What to call the link').fill('The for loop')
  await visitor.button('Add the link').click()
  await visitor.thing('The for loop').waitFor()
}

async function downloadUnsafe(visitor) {
  for (const name of ['evil', 'pic']) await downloaded(visitor, name)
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

export async function moveAndRemove(visitor, data, course) {
  await visitor.step('things are moved by dragging', () => dragThings(visitor, course))
  await visitor.step('a section that holds something stays', () => keepSection(visitor))
  await visitor.step('a file is removed', () => removeFile(visitor, data))
}

async function dragThings(visitor, course) {
  const { page } = visitor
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
}

async function keepSection(visitor) {
  const { page } = visitor
  await visitor.button('Choose the sections').click()
  const slides = page
    .locator('.thing')
    .filter({ has: page.getByLabel('Name of the section Slides') })
  visitor.check('it cannot be removed', await visitor.button('Remove', slides).isDisabled())
  await visitor.button('Done').click()
}

async function removeFile(visitor, data) {
  const { page } = visitor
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
}
