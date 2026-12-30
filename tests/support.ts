import { cp, mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type ScanPage, scanPages } from '../src/scan/open-scan'

/** A fresh data folder holding the made-up sample quiz. */
export async function sampleData(): Promise<string> {
  const data = await mkdtemp(join(tmpdir(), 'egret-test-'))
  await cp(
    new URL('../tests/fixtures/sample-quiz', import.meta.url),
    join(data, 'quizzes', 'sample-quiz'),
    { recursive: true },
  )
  return data
}

/** The pages of a PDF or the one page of an image, as the scan reader sees them. */
export async function pagesOf(file: Uint8Array): Promise<ScanPage[]> {
  const pages: ScanPage[] = []
  for await (const page of scanPages(file)) pages.push(page)
  return pages
}

/** The folder that a printing is kept in. */
export const printingFolder = (data: string, code: string) => join(data, 'printings', code)
