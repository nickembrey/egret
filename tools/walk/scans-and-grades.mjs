/** Papers handed in, read, and graded. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { answer, printedPages } from '../record/handed-in.mjs'

const NAMES = ['Wren Abbott', 'Sol Hartwell', 'Mina Okafor']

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

export async function readAndGrade(visitor, data, code) {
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
