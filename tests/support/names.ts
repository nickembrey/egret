/** Name boxes to read, and stand-ins for the model that reads them. */
import { type namesReport, readNames } from '../../src/names/read-names'
import type { NameReader } from '../../src/names/reader'
import type { Gray } from '../../src/scan/pixels'
import { readScan } from '../../src/scan/read-scan'
import { sampleData } from './data'
import { print } from './printings'
import { pictureOfPage } from './scans'

type Stroke = [left: number, top: number, width: number, height: number]

/** A picture of the name box as the scan reader keeps it: 750 by 102, its printed outline at the
 * edge, on scan-grey paper, with these strokes of ink in it. */
export function nameBox(...strokes: Stroke[]): Gray {
  const width = 750
  const height = 102
  const data = new Uint8Array(width * height)
  const fill = (shade: number, [left, top, wide, tall]: Stroke) => {
    for (let y = top; y < top + tall; y++) {
      data.fill(shade, y * width + left, y * width + left + wide)
    }
  }
  fill(10, [0, 0, width, height])
  fill(244, [3, 3, width - 6, height - 6])
  for (const stroke of strokes) fill(30, stroke)
  return { width, height, data }
}

/** Papers of the sample, each with its first page scanned, which has its name box. */
export async function frontsScanned(copies: number) {
  const data = await sampleData()
  const printing = await print(data, { copies })
  const { code } = printing
  for (let paper = 1; paper <= copies; paper++) {
    // Each paper has two pages.
    const front = await pictureOfPage(data, code, 2 * paper - 1)
    await readScan(data, front, `paper-${paper}.png`)
  }
  return { data, printing, code }
}

/** A name reader that finds these texts in the name boxes it is given, one after another, and
 * fails where there is an error instead. */
export const reads =
  (...texts: Array<string | Error>): (() => Promise<NameReader>) =>
  () =>
    Promise.resolve(() => {
      const next = texts.shift()!
      return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
    })

/** A name reader that does not load. */
export const brokenReader = (): Promise<NameReader> => Promise.reject(new Error('bad wasm'))

/** For where no name is to be read: if the reader is loaded all the same, the outcome says so. */
export const unwantedReader = (): Promise<NameReader> =>
  Promise.reject(new Error('the reader was asked for'))

/** Three scanned papers, and what came of reading their names: one is read on the first, the
 * second's box holds nothing that can be read, and the reader fails at the third's. */
export async function threeNameBoxesRead() {
  const { data, code } = await frontsScanned(3)
  const damaged = new Error('the picture is damaged')
  const found = await readNames(data, [code], reads('EXAMPLE, ADA', '', damaged))
  return { data, code, found }
}

type NamesOutcome = Parameters<typeof namesReport>[0]

/** What came of reading names: nothing, but for what is given. */
export const outcome = (found: Partial<NamesOutcome> = {}): NamesOutcome => ({
  read: 0,
  empty: 0,
  waiting: 0,
  unscanned: [],
  problems: [],
  ...found,
})
