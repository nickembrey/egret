/** What the screens of the printings ask for. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { saveCorrections } from '../../grades/corrections'
import { gradePrinting } from '../../grades/grade-paper'
import { gradesFile } from '../../grades/grades-file'
import { loadResults } from '../../grades/results'
import { createPrinting } from '../../printing/create'
import { loadPrinting, paperOf } from '../../printing/record'
import { loadQuiz } from '../../quiz/files'
import { SLUG } from '../../quiz/parse'
import { refuse } from '../../shared/errors'
import { exists } from '../../storage/data-folder'
import {
  cropName,
  NAME_CROP,
  picturePath,
  PRINTING_FILES,
  printingPath,
  quizPath,
} from '../../storage/paths'
import { type Asked, sentObject } from '../asked'
import { answerChange } from '../change'
import { answerJson } from '../http'
import {
  listPrintings,
  printingForScreen,
  requirePrinting,
  requireUnchanged,
} from '../printing-for-screen'

export const list = async ({ data }: Asked) => answerJson(await listPrintings(data))

/** Makes papers of a quiz, as the print command does: headed with the quiz's own title. */
export async function print(asked: Asked) {
  const { data } = asked
  const { quiz, copies, duplex, ...more } = await sentObject(asked)
  if (Object.keys(more).length || typeof quiz !== 'string' || !SLUG.test(quiz)) {
    return refuse('name the quiz to print by its folder')
  }
  if (typeof copies !== 'number') return refuse('say how many papers to make')
  if (!(await exists(data, ...quizPath(quiz)))) {
    refuse(`there is no quiz ${quiz} in the data folder`, 404)
  }
  return answerChange(async () => {
    const { title } = await loadQuiz(join(data, ...quizPath(quiz)), quiz)
    const parts = [{ quiz }]
    const printing = await createPrinting(data, { title, parts, copies, duplex: duplex === true })
    return { code: printing.code, papers: printing.papers.length }
  })
}

export const papersFile = async ({ data, parts }: Asked) => ({
  type: 'application/pdf',
  body: await readFile(join(data, ...printingPath(parts.code!, PRINTING_FILES.papers))),
})

export async function show({ data, parts }: Asked) {
  await requirePrinting(data, parts.code!)
  return answerJson(await printingForScreen(data, parts.code!))
}

/** Takes what the instructor says a paper's boxes hold, or takes back, and its name. The change is
 * made only if the printing is still as the screen that sends it read it, and is answered with the
 * printing as it then is. */
export async function correctPaper(asked: Asked) {
  const { data, parts } = asked
  const code = parts.code!
  await requirePrinting(data, code)
  const { name, corrections, fingerprint, ...more } = await sentObject(asked)
  if (Object.keys(more).length || (name === undefined && corrections === undefined)) {
    refuse("say a paper's name, or what its boxes hold")
  }
  const said = {
    ...(name === undefined ? {} : { name: nameSent(name) }),
    corrections: correctionsSent(corrections),
  }
  return answerChange(async () => {
    await requireUnchanged(data, code, fingerprint)
    await saveCorrections(data, code, Number(parts.number), said)
    return printingForScreen(data, code)
  })
}

const nameSent = (name: unknown): string =>
  typeof name === 'string' && name.trim() ? name : refuse('a name is text with something in it')

/** What each box holds, by its key; null takes back what was said of it. */
function correctionsSent(sent: unknown): Record<string, string | null> {
  if (sent === undefined) return {}
  if (typeof sent !== 'object' || sent === null || Array.isArray(sent)) {
    return refuse('say what each box holds')
  }
  if (Object.values(sent).some(value => value !== null && typeof value !== 'string')) {
    refuse('say what is written, or take it back')
  }
  return sent as Record<string, string | null>
}

/** A picture of a paper's name box or of one of its answers, under the name Egret keeps it by. It
 * is asked for with the scan it was said to be of, and given only while that is still the scan its
 * page was last read from, so that a picture is never shown beside a reading of another scan. */
export async function picture({ data, url, parts }: Asked) {
  const code = parts.code!
  const number = parts.number!
  await requirePrinting(data, code)
  const { printing } = await loadPrinting(data, code)
  const box = paperOf(printing, Number(number))?.layout.boxes.find(
    one => (one.kind === 'name' ? NAME_CROP : cropName(one.key)) === parts.picture,
  )
  if (!box) return refuse('not found', 404)

  const scan = (await loadResults(data, code)).papers[number]?.pages[String(box.page)]?.scan
  if (scan === undefined) refuse('there is no such picture yet: its page has not been scanned', 404)
  if (url.searchParams.get('scan') !== scan) {
    refuse('this page has been scanned again since the picture was asked for', 409)
  }
  const path = picturePath(code, Number(number), parts.picture!)
  if (!(await exists(data, ...path))) refuse('that picture is not in the folder', 404)
  return { type: 'image/png', body: await readFile(join(data, ...path)) }
}

export const grades = async ({ data, parts }: Asked) => ({
  type: 'text/csv; charset=utf-8',
  body: gradesFile((await gradePrinting(data, parts.code!)).papers),
})
