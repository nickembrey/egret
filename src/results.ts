import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gradeSubmission } from './praxis/lesson.js'
import { TRUE_FALSE } from './blocks'
import { MATCH, SEEN, SURE } from './digits'
import { place } from './folder'
import { components, cut, type Gray } from './image'
import { BOTTOM, CELLS, LEFT, RIGHT, type Box } from './pdf'
import {
  addHistory,
  composePaper,
  loadPrinting,
  paperLabel,
  type ComposedPaper,
  type HistoryEvent,
  type Printing,
} from './printing'
import { points, type PaperQuestion, type QuizSource } from './quiz'
import { ROW_MARGIN, inkLevel, readRow, readTickBoxes, traceLevel, type Reading } from './read'
import { locatePage, pngOf, scannedPages } from './scan'

export interface AnswerRecord {
  /** What the reader made of the box. */
  reading?: Reading
  /** What the instructor says is written there, which stands over the reading. Empty means nothing
   * is written. */
  correction?: string
}
export interface PaperRecord {
  /** The paper's name. Only the instructor sets it. */
  name: string
  /** What the name reader (names.ts) made of the name box, and the scan it read it from. A
   * suggestion, never the name. */
  nameGuess?: { text: string; scan: string }
  pages: Record<string, { scan: string; readAt: string; marksFound: number }>
  answers: Record<string, AnswerRecord>
}
/** Everything learned about a printing's papers after printing: scans read, names, corrected
 * readings. */
export interface Results {
  format: 'praxis-lite-results/v1'
  papers: Record<string, PaperRecord>
}

const resultsPath = (data: string, code: string) => place(data, 'printings', code, 'results.json')
/** The file a question's picture is kept in. Each character other than a small letter, a digit, a
 * dot or a dash is written as its number between tildes, so two keys never share a file, on a disk
 * that does not tell capitals from small letters either. */
export const cropName = (key: string) =>
  `q-${[...key].map(character => (/[a-z0-9.-]/.test(character) ? character : `~${character.codePointAt(0)!.toString(16)}~`)).join('')}.png`
/** The file the name box's picture is kept in, as last scanned, for the instructor to look at. The
 * name reader does not read it: it reads the name box from the kept scan the paper's record names
 * (names.ts). */
export const NAME_CROP = 'name.png'

export async function loadResults(data: string, code: string): Promise<Results> {
  try {
    // Read as it is found, through a link too; only writing looks at where a file leads (`place`).
    const results = JSON.parse(
      await readFile(join(data, 'printings', code, 'results.json'), 'utf8'),
    ) as Results
    if (results.format !== 'praxis-lite-results/v1') {
      throw new Error(`${code}: unreadable results file`)
    }
    return results
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { format: 'praxis-lite-results/v1', papers: {} }
    }
    throw error
  }
}

/** Writes the papers' present state and records what changed in the printing's history. Everything
 * that can be refused comes first: where the state is written is looked at, and the new state is
 * written whole beside the old. Only then does the history say what changed, and the one step that
 * puts the new state in its place follows, so the history does not tell of a change that was
 * refused. */
export async function saveResults(
  data: string,
  code: string,
  results: Results,
  events: HistoryEvent[],
): Promise<void> {
  const path = await resultsPath(data, code)
  const fresh = await place(data, 'printings', code, 'results.json.new')
  await writeFile(fresh, JSON.stringify(results, null, 2) + '\n')
  await addHistory(data, code, events)
  await rename(fresh, path)
}

const turns = new Map<string, Promise<unknown>>()

/** Changes a printing's results in one step: reads them, applies the change
 * and saves, with its history. Changes to one printing run one after
 * another, so one never writes over what another saved meanwhile. */
export function changeResults<T>(
  data: string,
  code: string,
  change: (results: Results) => { events: HistoryEvent[]; value: T },
): Promise<T> {
  const path = `${data}\n${code}`
  const turn = (turns.get(path) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const results = await loadResults(data, code)
      const { events, value } = change(results)
      await saveResults(data, code, results, events)
      return value
    })
  turns.set(path, turn)
  return turn
}

export const paperRecord = (results: Results, number: number): PaperRecord =>
  (results.papers[String(number)] ??= { name: '', pages: {}, answers: {} })

/** The name box is cut from a scan at this many samples a point. */
export const NAME_SCALE = 3

/** One page of a scanned file: the paper it was read as and that paper's printing, or `blank` for
 * an empty page passed over, or why it was not read. */
export interface PageReport {
  page: number
  paper?: string
  printing?: string
  blank?: true
  error?: string
}

/** Whether a page has nothing on it: no mark, down to the faintest the reader sees, as much as
 * three points across. Specks smaller than that are dust; anything larger may be writing. */
function unmarked(page: Gray, level: number): boolean {
  const trace = traceLevel(level)
  const size = (3 * Math.min(page.width, page.height)) / 612
  return !components(page, value => value <= trace).some(
    blob => Math.max(blob.right - blob.left, blob.bottom - blob.top) + 1 >= size,
  )
}

/** Reads one scanned file: finds each page's paper, reads its answer boxes and
 * keeps a picture of every box for the instructor. A page that cannot be
 * placed is reported with the reason and changes nothing. */
export function readScan(
  data: string,
  file: Uint8Array,
  name: string,
  now = new Date(),
): Promise<PageReport[]> {
  // Scans given to one data folder are read one after another, so two of the same page never mix
  // one's pictures with the other's readings.
  const turn = (scanTurns.get(data) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => readOneScan(data, file, name, now))
  scanTurns.set(data, turn)
  return turn
}
const scanTurns = new Map<string, Promise<unknown>>()

/** Keeps a file in the folder's `scans` under a name nothing there has yet, never writing over what
 * is kept, and returns the name. */
async function keep(data: string, stamp: string, name: string, bytes: Uint8Array): Promise<string> {
  for (let again = 1; ; again++) {
    const kept = again === 1 ? `${stamp}-${name}` : `${stamp}-${again}-${name}`
    try {
      await writeFile(await place(data, 'scans', kept), bytes, { flag: 'wx' })
      return kept
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

async function readOneScan(
  data: string,
  file: Uint8Array,
  name: string,
  now: Date,
): Promise<PageReport[]> {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const safe = name.replace(/[^A-Za-z0-9._-]/g, '_')
  const kept = await keep(data, stamp, safe, file)
  // What each page read is applied to its printing's results in one step at the end, so nothing
  // saved meanwhile is lost.
  const printings = new Map<
    string,
    { printing: Printing; changes: ((results: Results) => HistoryEvent)[] }
  >()
  const report: PageReport[] = []
  let number = 0
  const pages = scannedPages(file)
  const seen = new Set<string>()
  for (;;) {
    // A file that cannot be opened at all is reported as its first page.
    const next = await pages.next().catch((error: unknown) => {
      report.push({
        page: number + 1,
        error: `${name} is not a PDF, PNG or JPEG that can be opened here: ${error instanceof Error ? error.message : String(error)}`,
      })
      return null
    })
    if (!next || next.done) break
    number++
    // A page of it that cannot be opened is reported. The pages the file still shows after it are
    // read, but a PDF damaged there can hide its later pages altogether, so the report says they
    // may not have been seen.
    if ('unopened' in next.value) {
      report.push({
        page: number,
        error: `the page could not be opened, and pages after it in ${name} may not have been seen; scan them again: ${next.value.unopened}`,
      })
      continue
    }
    const scan = next.value.page
    const level = inkLevel(scan.gray)
    try {
      const located = locatePage(scan)
      if (!printings.has(located.printing)) {
        const { printing } = await loadPrinting(data, located.printing).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') {
              throw new Error(
                `the page belongs to printing ${located.printing}, which is not in this data folder`,
              )
            }
            throw error
          },
        )
        printings.set(located.printing, { printing, changes: [] })
      }
      const { printing, changes } = printings.get(located.printing)!
      const paper = printing.papers.find(candidate => candidate.number === located.paper)
      if (!paper || located.page > paper.layout.pages) {
        throw new Error(
          `printing ${located.printing} has no paper ${located.paper} page ${located.page}`,
        )
      }
      const boxes = new Map<string, Box[]>()
      const readings: Record<string, Reading> = {}
      // The name box is kept apart from the questions, whatever a question is called.
      for (const box of paper.layout.boxes) {
        if (box.page === located.page && box.kind !== 'name') {
          boxes.set(box.key, [...(boxes.get(box.key) ?? []), box])
        }
      }
      const nameBox = paper.layout.boxes.find(
        box => box.page === located.page && box.kind === 'name',
      )
      if (nameBox) {
        await writeFile(
          await place(data, 'printings', printing.code, 'crops', String(paper.number), NAME_CROP),
          pngOf(cut(scan.gray, located.project, nameBox.rect, NAME_SCALE)),
        )
      }
      for (const [key, group] of boxes) {
        const first = group[0]!
        let picture: Gray
        let reading: Reading
        if (first.kind === 'choice') {
          reading = readTickBoxes(
            scan.gray,
            located.project,
            group.map(box => box.rect),
            level,
          )
          // The picture takes in the choices printed beside the boxes, across the page's text and
          // down to the next answer box on the page (or the end of its text), so a long choice or
          // one that runs on to another line is in it whole.
          const top = first.rect[1] - 4
          const end = group.at(-1)!.rect[1] + group.at(-1)!.rect[3]
          const below = paper.layout.boxes
            .filter(box => box.page === located.page && box.kind !== 'name' && box.rect[1] > end)
            .map(box => box.rect[1])
          const bottom = below.length ? Math.max(end + 4, Math.min(...below) - 2) : BOTTOM + 4
          picture = cut(
            scan.gray,
            located.project,
            [LEFT - 4, top, RIGHT - LEFT + 8, bottom - top],
            2,
          )
        } else {
          const last = group.at(-1)!.rect
          // The picture takes in the margin around the row that the reader looks at too (read.ts),
          // so a mark that makes the number wait is in it.
          picture = cut(
            scan.gray,
            located.project,
            [
              first.rect[0] - ROW_MARGIN,
              first.rect[1] - ROW_MARGIN,
              last[0] + last[2] - first.rect[0] + 2 * ROW_MARGIN,
              first.rect[3] + 2 * ROW_MARGIN,
            ],
            3,
          )
          reading = readRow(
            scan.gray,
            located.project,
            group.map(box => box.rect),
            level,
          )
        }
        await writeFile(
          await place(
            data,
            'printings',
            printing.code,
            'crops',
            String(paper.number),
            cropName(key),
          ),
          pngOf(picture),
        )
        readings[key] = reading
      }
      const page = {
        scan: `${kept}#${number}`,
        readAt: new Date().toISOString(),
        marksFound: located.marksFound,
      }
      const keys = [...boxes.keys()]
      // A page scanned again is graded by its new readings; the history keeps the earlier ones.
      changes.push(results => {
        const record = paperRecord(results, paper.number)
        for (const key of keys) {
          record.answers[key] = { ...record.answers[key], reading: readings[key]! }
        }
        record.pages[String(located.page)] = page
        return {
          event: 'page-read',
          paper: paper.number,
          page: located.page,
          scan: page.scan,
          readAt: page.readAt,
          readings,
        }
      })
      // The same page twice in one file is two sheets with one code: both are said, and the later
      // reading stands.
      const sheet = `${paperLabel(printing.code, paper.number)} page ${located.page}`
      report.push({
        page: number,
        printing: printing.code,
        paper: seen.has(sheet)
          ? `${sheet}, a second time in this file: this reading replaces the earlier one`
          : sheet,
      })
      seen.add(sheet)
    } catch (error) {
      // The empty back of a sheet is not a page that failed: a page with no code on it and no mark
      // of any size.
      if (
        error instanceof Error &&
        /^no page code found/.test(error.message) &&
        unmarked(scan.gray, level)
      ) {
        report.push({ page: number, paper: 'blank page, passed over', blank: true })
        continue
      }
      await keep(data, stamp, `${safe}.unread-${number}.png`, pngOf(scan.gray))
      report.push({ page: number, error: error instanceof Error ? error.message : String(error) })
    }
  }
  for (const [code, { changes }] of printings) {
    await changeResults(data, code, results => ({
      events: changes.map(change => change(results)),
      value: undefined,
    }))
  }
  return report
}

/** correct, wrong and blank are grades. check is a reading the reader was not
 * sure of, which has no grade until the instructor says what is written.
 * missing has not been scanned. */
export type Status = 'correct' | 'wrong' | 'blank' | 'check' | 'missing'
/** `expectedBox` is the place, from 0, of the printed box that is the right answer of a question
 * with boxes: the grader goes by the box, and two boxes may carry the same words. `said` is what
 * the instructor said the box holds, when `corrected`. `readRight` says whether what the reader
 * read, taken as written, is graded right by the quiz's rules: null when nothing was read or the
 * reading is unclear. */
export interface AnswerGrade {
  key: string
  kind: PaperQuestion['kind']
  prompt: string
  options: string[]
  expected: string
  expectedBox: number | null
  points: number
  reading: Reading | null
  corrected: boolean
  said: string | null
  readRight: boolean | null
  status: Status
  earned: number | null
}
/** `unscanned` lists the paper's pages not yet scanned; `open` counts its answers not yet graded,
 * waiting to be checked or on a page not scanned. */
export interface PaperGrade {
  number: number
  label: string
  name: string
  scanned: boolean
  unscanned: number[]
  answers: AnswerGrade[]
  earned: number
  possible: number
  open: number
}

/** A number is graded as read when the reader was sure of every digit, which
 * is a confidence of at least SURE (digits.ts says how that was set), or when
 * it reads as the paper's right answer with a confidence of at least MATCH;
 * otherwise the reading waits for the instructor's eye. */
export { MATCH, SURE }

/** Whether a number read as a wrong answer may still be a right one misread:
 * putting, at each digit, the digit read or any other digit some network
 * sees there gives a number Praxis grades right (so a tolerance and a
 * leading zero count as they do in grading). Such a reading goes to the
 * instructor, so that a right answer is not graded wrong with nobody
 * looking. */
export function mayBeRight(reading: Reading, isRight: (text: string) => boolean): boolean {
  if (!reading.seen || !/^\d+$/.test(reading.text) || reading.seen.length !== reading.text.length) {
    return false
  }
  // At each digit, the digit read and every other digit some network sees there.
  const choices = [...reading.text].map((digit, place) => [
    ...new Set([
      digit,
      ...reading.seen![place]!.flatMap((chance, other) => (chance >= SEEN ? [String(other)] : [])),
    ]),
  ])
  // Every way is tried: six cells of ten digits are a million, which Praxis's grader answers in a
  // fraction of a second.
  const tryFrom = (place: number, text: string): boolean =>
    place === choices.length
      ? isRight(text)
      : choices[place]!.some(digit => tryFrom(place + 1, text + digit))
  return tryFrom(0, '')
}

/** What a corrected reading may say: nothing, what a number's cells hold, or which boxes are
 * ticked. */
export function validCorrection(question: PaperQuestion, text: string): boolean {
  if (text === '') return true
  // Whatever the cells can hold, one character to a cell, an empty cell between written ones as a
  // space.
  if (question.kind === 'numeric') return text.length <= CELLS
  // One printed box, or several when more than one is ticked: their places from 0, in order, with
  // commas.
  const boxes = text.split(',')
  const count = question.kind === 'multiple-choice' ? question.options.length : TRUE_FALSE.length
  return boxes.every(
    (box, place) =>
      /^(0|[1-9]\d*)$/.test(box) &&
      Number(box) < count &&
      (place === 0 || Number(box) > Number(boxes[place - 1])),
  )
}

/** A sum of points, which may be tenths, without the stray digits adding fractions leaves. */
const total = (points: number[]) =>
  Math.round(points.reduce((sum, point) => sum + point, 0) * 1e6) / 1e6

export function gradePaper(
  printing: Printing,
  composed: ComposedPaper,
  number: number,
  record: PaperRecord | undefined,
): PaperGrade {
  const answers = [...composed.questions].map(([key, question]): AnswerGrade => {
    const stored = record?.answers[key]
    const reading = stored?.reading ?? null
    const worth = points(question)
    const corrected = stored?.correction !== undefined
    // The choices as this paper words them.
    const choices =
      question.kind === 'multiple-choice'
        ? (composed.options.get(key) ?? question.options)
        : question.kind === 'true-false'
          ? TRUE_FALSE
          : []
    // Praxis's own grader decides whether what is written is right. What a number's cells hold goes
    // to Praxis's grader as it is, which reads the number it begins with. More than one box ticked,
    // which Praxis cannot have, is graded as wrong.
    const isRight = (text: string) =>
      (question.kind === 'numeric' || !text.includes(',')) &&
      gradeSubmission([question], {
        [question.id]: question.kind === 'true-false' ? (text === '0' ? 'true' : 'false') : text,
      }).perQuestion[question.id] === true
    const base = {
      key,
      kind: question.kind,
      prompt: composed.prompts.get(key) ?? question.prompt,
      points: worth,
      reading,
      corrected,
      said: stored?.correction ?? null,
      readRight: reading?.state === 'read' ? isRight(reading.text) : null,
      options: choices,
      expectedBox:
        question.kind === 'multiple-choice'
          ? question.answerIndex
          : question.kind === 'true-false'
            ? question.answer
              ? 0
              : 1
            : null,
      expected:
        question.kind === 'numeric'
          ? String(question.answer) + (question.tolerance ? ` (within ${question.tolerance})` : '')
          : question.kind === 'multiple-choice'
            ? (choices[question.answerIndex] ?? '')
            : question.answer
              ? 'True'
              : 'False',
    }
    const page = printing.papers
      .find(paper => paper.number === number)!
      .layout.boxes.find(box => box.key === key && box.kind !== 'name')!.page
    if (!record?.pages[String(page)]) return { ...base, status: 'missing', earned: null }
    const read = reading && reading.state !== 'unclear' ? reading : null
    // A number read as the right answer needs less confidence than any other reading (MATCH in
    // digits.ts).
    const matches =
      read !== null &&
      question.kind === 'numeric' &&
      read.state === 'read' &&
      read.confidence >= MATCH &&
      isRight(read.text)
    const written = corrected
      ? stored!.correction!
      : read && (read.confidence >= SURE || matches)
        ? read.text
        : null
    if (written === null) return { ...base, status: 'check', earned: null }
    if (written === '') return { ...base, status: 'blank', earned: 0 }
    const right = isRight(written)
    if (
      !right &&
      !corrected &&
      question.kind === 'numeric' &&
      reading &&
      mayBeRight(reading, isRight)
    ) {
      return { ...base, status: 'check', earned: null }
    }
    return { ...base, status: right ? 'correct' : 'wrong', earned: right ? worth : 0 }
  })
  const pages = printing.papers.find(paper => paper.number === number)!.layout.pages
  return {
    number,
    label: paperLabel(printing.code, number),
    name: record?.name ?? '',
    scanned: Object.keys(record?.pages ?? {}).length > 0,
    answers,
    unscanned: Array.from({ length: pages }, (_unused, index) => index + 1).filter(
      page => !record?.pages[String(page)],
    ),
    earned: total(answers.map(answer => answer.earned ?? 0)),
    possible: total(answers.map(answer => answer.points)),
    open: answers.filter(answer => answer.earned === null).length,
  }
}

/** Sets a paper's name, or says what its boxes hold (null takes a correction
 * back). What it replaces stays in the printing's history. */
export async function updatePaper(
  data: string,
  code: string,
  number: number,
  change: { name?: string; corrections?: Record<string, string | null> },
): Promise<void> {
  const { printing, sources } = await loadPrinting(data, code)
  const paper = printing.papers.find(candidate => candidate.number === number)
  if (!paper) throw new Error(`printing ${code} has no paper ${number}`)
  const questions = composePaper(printing, sources, paper).questions
  const name = change.name?.trim()
  if (name !== undefined && name.length > 200) throw new Error('a name is at most 200 characters')
  for (const [key, value] of Object.entries(change.corrections ?? {})) {
    const question = questions.get(key)
    const text = value?.trim() ?? null
    if (!question) throw new Error(`paper ${paperLabel(code, number)} has no question ${key}`)
    if (text !== null && !validCorrection(question, text)) {
      throw new Error(
        `${key}: say what is written: what the cells hold, one character each, or the places of the boxes ticked`,
      )
    }
  }
  await changeResults(data, code, results => {
    const record = paperRecord(results, number)
    const events: HistoryEvent[] = []
    if (name !== undefined) {
      record.name = name
      events.push({ event: 'name', paper: number, name: record.name })
    }
    for (const [key, value] of Object.entries(change.corrections ?? {})) {
      const text = value?.trim() ?? null
      const page = paper.layout.boxes.find(box => box.key === key && box.kind !== 'name')!.page
      // Only a scanned answer can be said to hold something.
      if (!record.pages[String(page)]) {
        throw new Error(
          `${key}: page ${page} of paper ${paperLabel(code, number)} has not been scanned`,
        )
      }
      if (text === null) delete record.answers[key]?.correction
      else record.answers[key] = { ...record.answers[key], correction: text }
      events.push({ event: 'correction', paper: number, key, text })
    }
    return { events, value: undefined }
  })
}

export async function gradePrinting(
  data: string,
  code: string,
): Promise<{ printing: Printing; sources: QuizSource[]; papers: PaperGrade[] }> {
  const { printing, sources } = await loadPrinting(data, code)
  const results = await loadResults(data, code)
  return {
    printing,
    sources,
    papers: printing.papers.map(paper =>
      gradePaper(
        printing,
        composePaper(printing, sources, paper),
        paper.number,
        results.papers[String(paper.number)],
      ),
    ),
  }
}

const cell = (value: string | number) =>
  /[",\r\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value)

/** One row per scanned paper: its code, the name the instructor set, the total,
 * and each answer's points. An answer on an unscanned page, or one whose
 * reading waits to be checked, has no points yet, and such a paper has no
 * total: a part total in a gradebook would pass for the grade.
 * The row says how many answers are not yet graded and which of
 * the paper's pages are not scanned, a page without questions too. */
export function gradesCsv(papers: PaperGrade[]): string {
  const keys = papers[0]?.answers.map(answer => answer.key) ?? []
  // A question's column is headed by its id after `q.`, so that no question's column can be taken
  // for one of the first five.
  const rows = [
    [
      'paper',
      'name',
      'earned',
      'possible',
      'not yet graded',
      'pages not scanned',
      ...keys.map(key => `q.${key}`),
    ],
  ]
  for (const paper of papers.filter(candidate => candidate.scanned)) {
    rows.push([
      paper.label,
      paper.name,
      paper.open ? '' : String(paper.earned),
      String(paper.possible),
      String(paper.open),
      paper.unscanned.join(' '),
      ...paper.answers.map(answer => (answer.earned === null ? '' : String(answer.earned))),
    ])
  }
  return rows.map(row => row.map(cell).join(',')).join('\n') + '\n'
}
