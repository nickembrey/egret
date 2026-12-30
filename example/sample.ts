/** Makes the example's data folder: a small course, and a printing of the sample quiz with papers
 * that were filled in and scanned. The people and their answers are made up. */
import { GlobalFonts } from '@napi-rs/canvas'
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { QUIZ_FILES, quizPath } from '../src/storage/paths'
import { makeCourse } from './sample-course'
import { HANDWRITING, makeScannedPapers } from './sample-papers'

export { FONT_FILES } from '../src/paper/fonts'

const TITLE = 'Counting Loops'

/** The folder's files, in base64 by their paths. `quiz` is the sample quiz's folder, and `font` the
 * file of the font that stands for handwriting. */
export async function sample(quiz: string, font: string): Promise<Record<string, string>> {
  GlobalFonts.registerFromPath(font, HANDWRITING)
  const data = await mkdtemp(join(tmpdir(), 'egret-example-'))
  try {
    const folder = join(data, ...quizPath('sample-quiz'))
    await cp(quiz, folder, { recursive: true })
    await writeFile(join(folder, QUIZ_FILES.meta), JSON.stringify({ title: TITLE }))
    await makeCourse(data)
    await makeScannedPapers(data, TITLE)
    return await filesIn(data)
  } finally {
    await rm(data, { recursive: true })
  }
}

async function filesIn(data: string): Promise<Record<string, string>> {
  const files = (await readdir(data, { recursive: true, withFileTypes: true }))
    .filter(file => file.isFile())
    .map(file => join(file.parentPath, file.name))
  const inBase64 = files.map(async file => [
    file.slice(data.length + 1),
    (await readFile(file)).toString('base64'),
  ])
  return Object.fromEntries(await Promise.all(inBase64))
}
