/** Makes a printing. */
import { randomInt } from 'node:crypto'
import { rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderPapers } from '../paper/render'
import { loadQuiz } from '../quiz/files'
import { checkTitle } from '../quiz/parse'
import type { QuizSource } from '../quiz/quiz'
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

interface PrintRequest {
  title: string
  parts: PrintingPart[]
  copies: number
  duplex: boolean
}

type Draw = (exclusiveMaximum: number) => number

/** Draws each paper's values, lays the papers out and writes the printing's folder: its record, the
 * PDF to print, and a copy of each quiz as printed. */
export async function createPrinting(
  data: string,
  request: PrintRequest,
  draw: Draw = randomInt,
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
  const code = await makeFolderWithNewCode(data)
  try {
    const { printing, pdf } = await makePapers(code, { ...request, title }, sources, draw)
    await writePrinting(data, printing, sources, pdf)
    await addHistory(data, code, [{ event: 'printed', papers: printing.papers.length }])
    return printing
  } catch (error) {
    // A folder that got nothing is taken away again, so no printing is listed that was never made.
    // One that holds anything stays.
    await rmdir(join(data, ...printingPath(code))).catch(() => undefined)
    throw error
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

const randomCode = () =>
  Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')

/** The printing's folder is made before anything is drawn, and only if it is not there yet, so two
 * print runs at once never share a code. */
async function makeFolderWithNewCode(data: string): Promise<string> {
  let code = randomCode()
  while (!(await makeNewFolder(data, ...printingPath(code)))) code = randomCode()
  return code
}

async function makePapers(
  code: string,
  { title, parts, copies, duplex }: PrintRequest,
  sources: QuizSource[],
  draw: Draw,
): Promise<{ printing: Printing; pdf: Buffer }> {
  const draft = { code, title, parts }
  const drawn = Array.from({ length: copies }, (_unused, index) => ({
    number: index + 1,
    values: sources.map(source => drawValues(source, draw)),
  }))
  const contents = drawn.map(paper => composePaper(draft, sources, paper).content)
  const { pdf, layouts } = await renderPapers(contents, { duplex })
  const printing: Printing = {
    format: 'praxis-lite-printing/v1',
    ...draft,
    createdAt: new Date().toISOString(),
    duplex,
    papers: drawn.map((paper, index) => ({ ...paper, layout: layouts[index]! })),
  }
  return { printing, pdf }
}

const asJson = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

/** The record goes last: a folder without one is no printing. */
async function writePrinting(
  data: string,
  printing: Printing,
  sources: QuizSource[],
  pdf: Buffer,
): Promise<void> {
  const { code } = printing
  const write = async (path: string[], content: string | Buffer) =>
    writeFile(await safePath(data, ...path), content)
  for (const { slug, lesson, values, meta } of sources) {
    await write(printedQuizPath(code, slug, QUIZ_FILES.lesson), lesson)
    if (values) await write(printedQuizPath(code, slug, QUIZ_FILES.values), asJson(values))
    // The quiz's meta.json, which may give its title, is kept as written.
    if (meta !== null) await write(printedQuizPath(code, slug, QUIZ_FILES.meta), meta)
  }
  await write(printingPath(code, PRINTING_FILES.papers), pdf)
  await write(printingPath(code, PRINTING_FILES.record), asJson(printing))
}
