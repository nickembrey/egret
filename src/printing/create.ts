/** Makes a printing. */
import { randomInt } from 'node:crypto'
import { rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderPapers } from '../paper/render'
import { loadQuiz } from '../quiz/files'
import { checkTitle } from '../quiz/parse'
import { drawValues } from '../quiz/values'
import { makeNewFolder, safePath } from '../storage/data-folder'
import {
  printedQuizPath,
  PRINTING_FILES,
  printingPath,
  QUIZ_FILES,
  quizPath,
} from '../storage/paths'
import { checkParts, composePaper } from './compose'
import { addHistory } from './history'
import type { Printing, PrintingPart } from './record'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** Draws each paper's values, lays the papers out and writes the printing's
 * folder: its record, the PDF to print, and a copy of each quiz as printed. */
export async function createPrinting(
  data: string,
  request: { title: string; parts: PrintingPart[]; copies: number; duplex: boolean },
  draw: (exclusiveMaximum: number) => number = randomInt,
): Promise<Printing> {
  if (!Number.isInteger(request.copies) || request.copies < 1 || request.copies > 500) {
    throw new Error('print between 1 and 500 papers')
  }
  checkParts(request.parts)
  const sources = await Promise.all(
    request.parts.map(part => loadQuiz(join(data, ...quizPath(part.quiz)), part.quiz)),
  )
  // The title heads every page as given, the spaces around it aside.
  const title = request.title.trim()
  for (const source of sources) checkTitle(title, source.values)
  // The printing's folder is made before anything is drawn, and only if it is not there yet, so two
  // print runs at once never share a code.
  let code = ''
  do {
    code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
  } while (!(await makeNewFolder(data, ...printingPath(code))))
  try {
    const draft = { code, title, parts: request.parts }
    const drawn = Array.from({ length: request.copies }, (_unused, index) => ({
      number: index + 1,
      values: sources.map(source => drawValues(source, draw)),
    }))
    const { pdf, layouts } = await renderPapers(
      drawn.map(paper => composePaper(draft, sources, paper).content),
      { duplex: request.duplex },
    )
    const printing: Printing = {
      format: 'praxis-lite-printing/v1',
      ...draft,
      createdAt: new Date().toISOString(),
      duplex: request.duplex,
      papers: drawn.map((paper, index) => ({ ...paper, layout: layouts[index]! })),
    }
    for (const source of sources) {
      const kept = (file: string) => safePath(data, ...printedQuizPath(code, source.slug, file))
      await writeFile(await kept(QUIZ_FILES.lesson), source.lesson)
      if (source.values) {
        await writeFile(
          await kept(QUIZ_FILES.values),
          JSON.stringify(source.values, null, 2) + '\n',
        )
      }
      // The quiz's meta.json, which may give its title, is kept as written.
      if (source.meta !== null) {
        await writeFile(await kept(QUIZ_FILES.meta), source.meta)
      }
    }
    await writeFile(await safePath(data, ...printingPath(code, PRINTING_FILES.papers)), pdf)
    await writeFile(
      await safePath(data, ...printingPath(code, PRINTING_FILES.record)),
      JSON.stringify(printing, null, 2) + '\n',
    )
    await addHistory(data, code, [{ event: 'printed', papers: printing.papers.length }])
    return printing
  } catch (error) {
    // A folder that got nothing is taken away again, so no printing is listed that was never made.
    // One that holds anything stays.
    await rmdir(join(data, ...printingPath(code))).catch(() => undefined)
    throw error
  }
}
