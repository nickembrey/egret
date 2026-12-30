import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { saveCorrections } from '../grades/corrections'
import { gradePrinting } from '../grades/grade-paper'
import { gradesFile } from '../grades/grades-file'
import { cropName, loadResults, NAME_CROP } from '../grades/results'
import { namesReport, readNames } from '../names/read-names'
import type { NameReader } from '../names/reader'
import { createPrinting } from '../printing/create'
import { existingPrintings, loadPrinting, paperOf, PRINTING_CODE } from '../printing/record'
import { loadQuiz } from '../quiz/files'
import { SLUG } from '../quiz/parse'
import { readScan } from '../scan/read-scan'
import { scansIn } from '../scan/scans-in-zip'
import { messageOf, refuse } from '../shared/errors'
import { exists } from '../storage/data-folder'
import { picturePath, PRINTING_FILES, printingPath, quizPath } from '../storage/paths'
import { oneChangeAtATime } from './change'
import { courseRoute } from './course-routes'
import { type PageAnswer, type PageRequest, jsonBody, answerJson, LARGEST_UPLOAD } from './http'
import {
  printingInAddress,
  listPrintings,
  requireSameState,
  printingForScreen,
} from './printing-view'

/** Does what the page asks for at an address. */
export async function route(
  data: string,
  page: Buffer,
  run: string,
  load: (() => Promise<NameReader>) | undefined,
  request: PageRequest,
  url: URL,
): Promise<PageAnswer> {
  const path = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
  const method = request.method
  if (method === 'GET' && !path.length) return { type: 'text/html; charset=utf-8', body: page }
  if (
    path[0] === 'files' &&
    path[1] === 'printings' &&
    PRINTING_CODE.test(path[2] ?? '') &&
    path[3] === 'papers.pdf' &&
    path.length === 4 &&
    method === 'GET'
  ) {
    return {
      type: 'application/pdf',
      body: await readFile(join(data, ...printingPath(path[2]!, PRINTING_FILES.papers))),
    }
  }
  // A picture of a printing's paper: its name box, or one of its answers, under the name Egret
  // keeps it by.
  if (
    path[0] === 'files' &&
    path[1] === 'printings' &&
    path[3] === 'crops' &&
    /^[1-9]\d{0,2}$/.test(path[4] ?? '') &&
    path.length === 6 &&
    method === 'GET'
  ) {
    const code = await printingInAddress(data, path[2])
    if (code === null) return refuse('not found', 404)
    const paper = paperOf((await loadPrinting(data, code)).printing, Number(path[4]))
    const box = paper?.layout.boxes.find(
      one => (one.kind === 'name' ? NAME_CROP : cropName(one.key)) === path[5],
    )
    if (!box) return refuse('not found', 404)
    // A picture is of a scan. It is asked for with the scan it was said to be of, and given only
    // while that is still the scan its page was last read from, so that a picture is never shown
    // beside a reading of another scan.
    const scan = (await loadResults(data, code)).papers[path[4]!]?.pages[String(box.page)]?.scan
    if (scan === undefined) {
      refuse('there is no such picture yet: its page has not been scanned', 404)
    }
    if (url.searchParams.get('scan') !== scan) {
      refuse('this page has been scanned again since the picture was asked for', 409)
    }
    const picture = picturePath(code, Number(path[4]), path[5]!)
    return (await exists(data, ...picture))
      ? { type: 'image/png', body: await readFile(join(data, ...picture)) }
      : refuse('that picture is not in the folder', 404)
  }
  const ofCourse = await courseRoute(data, path, request, url)
  if (ofCourse) return ofCourse
  if (path[0] !== 'api') refuse('not found', 404)
  if (path[1] === 'run' && path.length === 2 && method === 'GET') return answerJson({ run })
  if (path[1] === 'printings' && path.length === 2 && method === 'GET') {
    return answerJson(await listPrintings(data))
  }
  // Papers of a quiz, as the print command makes them: headed with the quiz's own title.
  if (path[1] === 'print' && path.length === 2 && method === 'POST') {
    const { quiz, copies, duplex, ...more } = await jsonBody(request)
    if (Object.keys(more).length || typeof quiz !== 'string' || !SLUG.test(quiz)) {
      return refuse('name the quiz to print by its folder')
    }
    if (typeof copies !== 'number') refuse('say how many papers to make')
    if (!(await exists(data, ...quizPath(quiz)))) {
      refuse(`there is no quiz ${quiz} in the data folder`, 404)
    }
    const printing = await oneChangeAtATime(async () =>
      createPrinting(data, {
        title: (await loadQuiz(join(data, ...quizPath(quiz)), quiz)).title,
        parts: [{ quiz }],
        copies: copies as number,
        duplex: duplex === true,
      }),
    )
    return answerJson({ code: printing.code, papers: printing.papers.length })
  }
  // A scanned file is read as the read command reads one, names left unread.
  if (path[1] === 'scans' && path.length === 2 && method === 'POST') {
    const name = url.searchParams.get('name') ?? 'scan'
    if (name.length > 150) {
      refuse(
        "the scanned file's name is too long to keep; give it a name of at most 150 characters",
      )
    }
    const scan = await request.body(LARGEST_UPLOAD)
    return answerJson(await oneChangeAtATime(() => readScan(data, scan, name)))
  }
  // A zip file of scans: each is read as one sent by itself is, and one that cannot be read is said
  // in its place.
  if (path[1] === 'zips' && path.length === 2 && method === 'POST') {
    const { scans, others } = scansIn(await request.body(LARGEST_UPLOAD))
    return answerJson(
      await oneChangeAtATime(async () => {
        const files: {
          name: string
          pages?: Awaited<ReturnType<typeof readScan>>
          error?: string
        }[] = []
        for (const { name, bytes } of scans) {
          files.push(
            await readScan(data, bytes, basename(name).slice(-150)).then(
              pages => ({ name, pages }),
              error => ({ name, error: messageOf(error) }),
            ),
          )
        }
        return { files, others }
      }),
    )
  }
  // Reads the name boxes of the printings named that have no name yet, as the read command does. A
  // name read is a suggestion; when the reader does not load, the answer says why.
  if (path[1] === 'names' && path.length === 2 && method === 'POST') {
    const { printings: asked, state, ...more } = await jsonBody(request)
    const known = await existingPrintings(data)
    if (
      Object.keys(more).length ||
      !Array.isArray(asked) ||
      !asked.length ||
      !asked.every(code => typeof code === 'string' && known.includes(code))
    ) {
      refuse('name the printings whose names to read')
    }
    // A printing's screen asks for its own names with the state it read, and is answered with the
    // printing as it then is.
    if (state !== undefined && (asked as string[]).length !== 1) {
      refuse('a state is of one printing')
    }
    return answerJson(
      await oneChangeAtATime(async () => {
        if (state !== undefined) await requireSameState(data, (asked as string[])[0]!, state)
        const outcome = await readNames(data, asked as string[], load)
        return {
          ...outcome,
          lines: namesReport(outcome),
          ...(state === undefined
            ? {}
            : { view: await printingForScreen(data, (asked as string[])[0]!) }),
        }
      }),
    )
  }
  if (path[1] === 'printings' && path.length === 3 && method === 'GET') {
    const code = await printingInAddress(data, path[2])
    return code === null
      ? refuse('not found', 404)
      : answerJson(await printingForScreen(data, code))
  }
  // What the instructor says a box holds, or takes back, and a paper's name: as `updatePaper` takes
  // them, with the state of the printing that the screen saying it read.
  if (
    path[1] === 'printings' &&
    path[3] === 'papers' &&
    /^[1-9]\d{0,2}$/.test(path[4] ?? '') &&
    path.length === 5 &&
    method === 'POST'
  ) {
    const code = await printingInAddress(data, path[2])
    if (code === null) return refuse('not found', 404)
    const { name, corrections, state, ...more } = await jsonBody(request)
    if (Object.keys(more).length || (name === undefined && corrections === undefined)) {
      refuse("say a paper's name, or what its boxes hold")
    }
    if (!(name === undefined || (typeof name === 'string' && name.trim()))) {
      refuse('a name is text with something in it')
    }
    if (!(
      corrections === undefined ||
      (typeof corrections === 'object' && corrections !== null && !Array.isArray(corrections))
    )) {
      refuse('say what each box holds')
    }
    const says = Object.entries((corrections ?? {}) as Record<string, unknown>)
    if (says.some(([, value]) => !(value === null || typeof value === 'string'))) {
      refuse('say what is written, or take it back')
    }
    // Made only if the printing is still as the screen that sends this read it, and answered with
    // the printing as it then is.
    return answerJson(
      await oneChangeAtATime(async () => {
        await requireSameState(data, code, state)
        await saveCorrections(data, code, Number(path[4]), {
          ...(name === undefined ? {} : { name: name as string }),
          corrections: Object.fromEntries(says) as Record<string, string | null>,
        })
        return printingForScreen(data, code)
      }),
    )
  }
  if (
    path[1] === 'printings' &&
    PRINTING_CODE.test(path[2] ?? '') &&
    path[3] === 'grades.csv' &&
    path.length === 4 &&
    method === 'GET'
  ) {
    return {
      type: 'text/csv; charset=utf-8',
      body: gradesFile((await gradePrinting(data, path[2]!)).papers),
    }
  }
  return refuse('not found', 404)
}
