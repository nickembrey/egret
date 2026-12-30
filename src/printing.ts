import { randomInt } from 'node:crypto'
import { appendFile, readFile, readdir, rmdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { QuizValues } from './praxis/quiz-values.js'
import { examParts, paperBlocks, type Block, type Choice } from './blocks'
import { claim, place } from './folder'
import { checkFits, renderPapers, type PaperContent, type PaperLayout } from './pdf'
import {
  checkTitle,
  drawValues,
  materialize,
  parseQuiz,
  plainly,
  points,
  regraded,
  type GradingChange,
  type PaperQuestion,
  type QuestionRule,
  type QuizSource,
} from './quiz'

/** One quiz's share of a printing. Without `chosen` it is the whole quiz, and the printing has no
 * other part. With it, the printing is an exam, and the part is the quiz's opening text and its
 * chosen headings: each by its place among the quiz's headings, counted from 1 (`examParts` in
 * blocks.ts); in a quiz without headings, each question likewise. */
export interface PrintingPart {
  quiz: string
  chosen?: number[]
}
export interface PrintingPaper {
  number: number
  /** The values this paper drew, one set per part. */
  values: QuizValues[]
  layout: PaperLayout
}
/** The record of one print run. Each paper's code, values and answer boxes are
 * kept, so a scanned page leads back to exactly what that paper asked. The
 * format of saved files, and the code on a paper, carry the name Egret had
 * before, so that folders and papers made under it stay good. */
export interface Printing {
  format: 'praxis-lite-printing/v1'
  code: string
  title: string
  createdAt: string
  duplex: boolean
  parts: PrintingPart[]
  papers: PrintingPaper[]
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const PRINTING_CODE = /^[A-HJ-NP-Z2-9]{4}$/
export const paperLabel = (code: string, number: number) =>
  `${code}-${String(number).padStart(3, '0')}`
export const printingFolder = (data: string, code: string) => join(data, 'printings', code)

/** One thing that happened to a printing. */
export type HistoryEvent =
  | { event: 'printed'; papers: number }
  /** `readAt` is when the page was read, which for a file of many pages is before the line's own
   * time. */
  | {
      event: 'page-read'
      paper: number
      page: number
      scan: string
      readAt?: string
      readings: Record<string, unknown>
    }
  | { event: 'correction'; paper: number; key: string; text: string | null }
  | { event: 'name'; paper: number; name: string }
  | { event: 'name-read'; paper: number; scan: string; readAt?: string; text: string }
  /** A change of how the papers are graded: what it gives for the quiz, in full, and in `replaced`
   * what each of those was before it, so the rule a change replaces is kept in the line that
   * replaces it. The changes in force are these lines, in order. */
  | { event: 'grading-changed'; quiz: string; change: GradingChange; replaced: GradingChange }

/** Adds to a printing's history, one dated line each. The history is only ever
 * added to: a reading, a correction or a name that is later replaced stays in
 * it, so it can always be said what a grade was reached from. */
export function addHistory(
  data: string,
  code: string,
  events: HistoryEvent[],
  now = new Date(),
): Promise<void> {
  if (!events.length) return Promise.resolve()
  // Whoever adds to one printing's history waits their turn, so each addition is written whole
  // before the next begins and no line is cut in two by another.
  const key = `${data}\n${code}`
  const turn = (histories.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const path = await place(data, 'printings', code, 'history.jsonl')
      // Each line starts on a line of its own, also after one that was left unfinished.
      const unfinished = await readFile(path, 'utf8').then(
        text => text !== '' && !text.endsWith('\n'),
        (error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return false
          throw error
        },
      )
      // Written through to the disk, so what the history is told has happened is not lost with the
      // power.
      await appendFile(
        path,
        (unfinished ? '\n' : '') +
          events.map(event => JSON.stringify({ at: now.toISOString(), ...event }) + '\n').join(''),
        { flush: true },
      )
    })
  histories.set(key, turn)
  return turn
}
const histories = new Map<string, Promise<unknown>>()

/** One paper as printed: its content, each question with this paper's own answer, and each prompt
 * and each choice as this paper words it. */
export interface ComposedPaper {
  content: PaperContent
  questions: Map<string, PaperQuestion>
  prompts: Map<string, string>
  options: Map<string, string[]>
}

/** The headings a part chooses, in the quiz's order. A chosen heading comes whole, so one that
 * stands under another chosen heading is already on the paper, and naming it too is refused. */
export function chosenOf(part: PrintingPart, choices: Choice[]): Choice[] {
  const chosen = part.chosen ?? []
  if (!chosen.length) throw new Error(`${part.quiz}: choose at least one heading`)
  for (const place of chosen) {
    if (!Number.isInteger(place) || place < 1 || place > choices.length) {
      throw new Error(
        `${part.quiz} has no heading ${place}: it has ${choices.length} to choose from`,
      )
    }
    if (chosen.indexOf(place) !== chosen.lastIndexOf(place)) {
      throw new Error(`${part.quiz}: heading ${place} is chosen twice`)
    }
    for (let above = choices[place - 1]!.within; above !== null; above = choices[above]!.within) {
      if (chosen.includes(above + 1)) {
        throw new Error(
          `${part.quiz}: heading ${place} stands under heading ${above + 1}, which is chosen and comes whole`,
        )
      }
    }
  }
  return [...chosen].sort((one, other) => one - other).map(place => choices[place - 1]!)
}

/** Refuses parts that make no printing: a printing is one whole quiz, or an exam of chosen headings
 * from one or more quizzes, each named once. */
export function checkParts(parts: PrintingPart[]): void {
  if (!parts.length) throw new Error('choose a quiz to print')
  if (new Set(parts.map(part => part.quiz)).size !== parts.length) {
    throw new Error('an exam names each quiz once')
  }
  if (parts.length > 1 && parts.some(part => part.chosen === undefined)) {
    throw new Error('an exam of more than one quiz is made of chosen headings of each')
  }
}

/** Builds one paper with its own values: the whole quiz, or an exam's parts one after another, each
 * its quiz's opening text and then its chosen headings. An exam of more than one quiz keys each
 * question by quiz and question, since two quizzes may give questions the same id. */
export function composePaper(
  printing: Pick<Printing, 'code' | 'title' | 'parts'>,
  sources: QuizSource[],
  paper: Pick<PrintingPaper, 'number' | 'values'>,
): ComposedPaper {
  checkParts(printing.parts)
  if (sources.length !== printing.parts.length) {
    throw new Error('a printing has one quiz for each of its parts')
  }
  const questions = new Map<string, PaperQuestion>()
  const prompts = new Map<string, string>()
  const options = new Map<string, string[]>()
  const blocks = printing.parts.flatMap((part, index) => {
    const source = sources[index]!
    const quiz = materialize(source, paper.values[index]!)
    const keyed = (block: Block): PaperContent['blocks'][number] => {
      if (block.kind !== 'question') return block
      const key =
        printing.parts.length > 1 ? `${source.slug}/${block.question.id}` : block.question.id
      questions.set(key, block.question)
      prompts.set(key, block.prompt.map(run => run.text).join(''))
      options.set(
        key,
        block.options.map(option => option.map(run => run.text).join('')),
      )
      return { ...block, key }
    }
    if (part.chosen === undefined) return paperBlocks(quiz).map(keyed)
    const { opening, choices } = examParts(quiz)
    return [...opening, ...chosenOf(part, choices).flatMap(choice => choice.blocks)].map(keyed)
  })
  if (!questions.size) throw new Error('the chosen headings hold no question between them')
  return {
    questions,
    prompts,
    options,
    content: {
      label: paperLabel(printing.code, paper.number),
      code: `PL1:${printing.code}:${paper.number}`,
      title: printing.title,
      blocks,
    },
  }
}

async function optional(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Reads `<folder>/lesson.md`, with `written-quiz-values.json` and `meta.json` beside it when
 * present, and checks it as Praxis would. Whether its papers can be printed is known when they are
 * laid out. */
export async function loadQuiz(folder: string, slug: string): Promise<QuizSource> {
  const lesson = await optional(join(folder, 'lesson.md'))
  if (lesson === null) throw new Error(`${slug}: the quiz folder has no lesson.md`)
  try {
    return parseQuiz(
      slug,
      lesson,
      await optional(join(folder, 'written-quiz-values.json')),
      await optional(join(folder, 'meta.json')),
    )
  } catch (error) {
    throw new Error(`${slug}: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    })
  }
}

/** Every folder in `quizzes/`, links to folders included, each a quiz to load; one that is not a
 * quiz says why when it is loaded. */
export async function listQuizSlugs(data: string): Promise<string[]> {
  try {
    return (await readdir(join(data, 'quizzes'), { withFileTypes: true }))
      .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

/** Every folder in `printings/` named as a printing's code, links to folders included, as the
 * folder is read as it is found. */
export async function existingPrintings(data: string): Promise<string[]> {
  try {
    return (await readdir(join(data, 'printings'), { withFileTypes: true }))
      .filter(
        entry => (entry.isDirectory() || entry.isSymbolicLink()) && PRINTING_CODE.test(entry.name),
      )
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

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
    request.parts.map(part => loadQuiz(join(data, 'quizzes', part.quiz), part.quiz)),
  )
  // The title heads every page as given, the spaces around it aside.
  const title = request.title.trim()
  for (const source of sources) checkTitle(title, source.values)
  // The printing's folder is made before anything is drawn, and only if it is not there yet, so two
  // print runs at once never share a code.
  let code = ''
  do {
    code = Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('')
  } while (!(await claim(data, 'printings', code)))
  const folder = printingFolder(data, code)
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
      const kept = ['printings', code, 'sources', source.slug] as const
      await writeFile(await place(data, ...kept, 'lesson.md'), source.lesson)
      if (source.values) {
        await writeFile(
          await place(data, ...kept, 'written-quiz-values.json'),
          JSON.stringify(source.values, null, 2) + '\n',
        )
      }
      // The quiz's meta.json, which may give its title, is kept as written.
      if (source.meta !== null) {
        await writeFile(await place(data, ...kept, 'meta.json'), source.meta)
      }
    }
    await writeFile(await place(data, 'printings', code, 'papers.pdf'), pdf)
    await writeFile(
      await place(data, 'printings', code, 'printing.json'),
      JSON.stringify(printing, null, 2) + '\n',
    )
    await addHistory(data, code, [{ event: 'printed', papers: printing.papers.length }])
    return printing
  } catch (error) {
    // A folder that got nothing is taken away again, so no printing is listed that was never made.
    // One that holds anything stays.
    await rmdir(folder).catch(() => undefined)
    throw error
  }
}

/** The changes of grading a printing has had, in order, read from its history: each
 * `grading-changed` line holds one. The history is the only place they are kept, so the line that
 * records a change is the change, in one write. A line that is not whole, as a stop in the middle
 * of writing it leaves, records nothing and is passed over: a change is reported made only after
 * its whole line is on the disk. A whole `grading-changed` line that cannot be read as one stops
 * with its place in the file, since how the papers are graded is then not known. */
async function loadGrading(
  data: string,
  code: string,
): Promise<Array<{ quiz: string; change: GradingChange; line: number }>> {
  const changes: Array<{ quiz: string; change: GradingChange; line: number }> = []
  for (const [index, line] of (
    (await optional(join(printingFolder(data, code), 'history.jsonl'))) ?? ''
  )
    .split('\n')
    .entries()) {
    let entry: { event?: unknown; quiz?: unknown; change?: unknown } | null
    try {
      entry = JSON.parse(line) as typeof entry
    } catch {
      continue
    }
    if (typeof entry !== 'object' || entry === null || entry.event !== 'grading-changed') continue
    if (typeof entry.quiz !== 'string') {
      throw new Error(
        `${code}: line ${index + 1} of its history is a change of grading that names no quiz`,
      )
    }
    changes.push({ quiz: entry.quiz, change: entry.change as GradingChange, line: index + 1 })
  }
  return changes
}

/** A printing with the quizzes it is graded by: its own copy of each as printed, with every change
 * of grading since put on it. Grading reads these, so later edits to a quiz in `quizzes/` never
 * change a paper already printed. */
export async function loadPrinting(
  data: string,
  code: string,
): Promise<{ printing: Printing; sources: QuizSource[] }> {
  if (!PRINTING_CODE.test(code)) throw new Error(`${code} is not a printing code`)
  const folder = printingFolder(data, code)
  const printing = JSON.parse(await readFile(join(folder, 'printing.json'), 'utf8')) as Printing
  if (printing.format !== 'praxis-lite-printing/v1' || printing.code !== code) {
    throw new Error(`${code}: unreadable printing record`)
  }
  const changes = await loadGrading(data, code)
  // A change in the history that is not one, or is of a quiz the printing is not made of, stops
  // with its place: the papers are not graded past it.
  const fitted = (source: QuizSource, entry: { change: GradingChange; line: number }) => {
    // Put on the quiz and tried on it, so a rule that does not fit its question is found here, with
    // its line.
    try {
      const next = regraded(source, entry.change)
      gradingOf(next)
      return next
    } catch (error) {
      throw new Error(
        `${code}: the change of grading on line ${entry.line} of its history cannot be made: ${plainly(error).message}`,
      )
    }
  }
  const stray = changes.find(entry => !printing.parts.some(part => part.quiz === entry.quiz))
  if (stray) {
    throw new Error(
      `${code}: the change of grading on line ${stray.line} of its history is of ${stray.quiz}, which the printing is not made of`,
    )
  }
  const sources = await Promise.all(
    printing.parts.map(async part =>
      changes
        .filter(entry => entry.quiz === part.quiz)
        .reduce(fitted, await loadQuiz(join(folder, 'sources', part.quiz), part.quiz)),
    ),
  )
  return { printing, sources }
}

/** How one quiz of a printing is graded now, for the instructor to read and change: each question
 * with its answer, tolerance and points, and each calculated value with its formula. A question
 * whose answer is a value of the quiz has `from`, that value's name, and no answer of its own: it
 * differs from paper to paper. */
export interface Grading {
  questions: Array<{
    id: string
    kind: PaperQuestion['kind']
    prompt: string
    options: string[]
    answer: number | boolean | null
    from: string | null
    tolerance: number | null
    points: number
  }>
  formulas: Array<{ name: string; formula: string }>
}
export function gradingOf(source: QuizSource): Grading {
  return {
    questions: materialize(
      source,
      drawValues(source, () => 0),
    ).questions.map(question => {
      const from = source.values?.questions[question.id]?.answerVariable ?? null
      return {
        id: question.id,
        kind: question.kind,
        prompt: question.prompt,
        options: question.kind === 'multiple-choice' ? question.options : [],
        from,
        answer: from
          ? null
          : question.kind === 'multiple-choice'
            ? question.answerIndex
            : question.answer,
        tolerance: question.kind === 'numeric' ? question.tolerance : null,
        points: points(question),
      }
    }),
    formulas: (source.values?.variables ?? []).flatMap(variable =>
      variable.kind === 'calculated' ? [{ name: variable.name, formula: variable.formula }] : [],
    ),
  }
}

const regrades = new Map<string, Promise<unknown>>()

/** What each paper of a printing shows, a question as its key, wording and choices: for telling
 * whether a change alters it. */
const shown = (printing: Printing, sources: QuizSource[]) =>
  printing.papers.map(paper =>
    JSON.stringify(
      composePaper(printing, sources, paper).content.blocks.map(block =>
        block.kind === 'question' ? [block.key, block.prompt, block.options] : block,
      ),
    ),
  )

/** Changes how a printing's papers are graded: `change` gives, for the quiz `slug` of it, answers,
 * tolerances and points of questions and formulas of calculated values, and every paper is graded
 * by them the next time it is graded. A change can say nothing else, so which questions a paper
 * has, the kind of each and the values it drew are as they were printed.
 *
 * What a change gives that is already so is left out; false means nothing was left, and nothing was
 * done. The rest is tried on every paper, with its own values, before anything is written: each
 * formula must work out, each rule must fit its question, each paper's answer must still be one
 * that can be written in its cells, and each paper must show what it showed. A calculated value may
 * be shown on a paper, in its text or a question's wording; a formula that would make any paper
 * show another number is refused, since the paper is printed.
 *
 * Then one line goes into the printing's history with the change in it and what each thing it gives
 * was before, written through to the disk before this returns. That line is the change and the only
 * record of it (`loadGrading`), so the history and the grading cannot differ; the quiz as printed
 * stays in `sources/`, and every rule replaced stays in the history above the line that replaced
 * it. Within one running Egret, changes of one printing's grading run one after another. */
export function regradePrinting(
  data: string,
  code: string,
  slug: string,
  change: GradingChange,
  now = new Date(),
): Promise<boolean> {
  const key = `${data}\n${code}`
  const turn = (regrades.get(key) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const { printing, sources } = await loadPrinting(data, code)
      const index = printing.parts.findIndex(part => part.quiz === slug)
      if (index < 0) throw new Error(`printing ${code} is not made of the quiz ${slug}`)
      const current = sources[index]!
      const standing = gradingOf(current)
      // What names no question or calculated value of the quiz, or is no rule, is refused before
      // anything is left out.
      regraded(current, change)
      // Only what differs from how the printing is graded now is a change. A formula is compared as
      // Praxis keeps it, without the spaces around it.
      const formulas = Object.fromEntries(
        Object.entries(change.formulas ?? {})
          .map(([name, formula]) => [name, formula.trim()] as const)
          .filter(
            ([name, formula]) =>
              standing.formulas.find(value => value.name === name)?.formula !== formula,
          ),
      )
      const questions = Object.fromEntries(
        Object.entries(change.questions ?? {}).flatMap(([id, rule]) => {
          const so = standing.questions.find(question => question.id === id)!
          const differing = Object.fromEntries(
            Object.entries(rule).filter(
              ([what, value]) =>
                value !== undefined &&
                so[what as 'answer' | 'from' | 'tolerance' | 'points'] !== value,
            ),
          )
          return Object.keys(differing).length ? [[id, differing as QuestionRule]] : []
        }),
      )
      const differing: GradingChange = {
        ...(Object.keys(questions).length ? { questions } : {}),
        ...(Object.keys(formulas).length ? { formulas } : {}),
      }
      if (!differing.questions && !differing.formulas) return false
      try {
        const after = sources.map((source, position) =>
          position === index ? regraded(current, differing) : source,
        )
        // Tried on the quiz whole, and then on every paper with its own values.
        gradingOf(after[index]!)
        for (const paper of printing.papers) {
          for (const question of composePaper(printing, after, paper).questions.values()) {
            checkFits(question)
          }
        }
        const before = shown(printing, sources)
        const paper = shown(printing, after).findIndex((then, at) => then !== before[at])
        if (paper >= 0) {
          throw new Error(
            `paper ${paperLabel(code, printing.papers[paper]!.number)} would show another number than it was printed with: a calculated value that a paper shows keeps its formula`,
          )
        }
      } catch (error) {
        throw plainly(error)
      }
      // What each thing the change gives was until now: an answer as it was given, itself or by a
      // value's name.
      const was = (id: string, rule: QuestionRule): QuestionRule => {
        const so = standing.questions.find(question => question.id === id)!
        return {
          ...(rule.answer !== undefined || rule.from !== undefined
            ? so.from !== null
              ? { from: so.from }
              : { answer: so.answer! }
            : {}),
          ...(rule.tolerance !== undefined ? { tolerance: so.tolerance! } : {}),
          ...(rule.points !== undefined ? { points: so.points } : {}),
        }
      }
      const replaced: GradingChange = {
        ...(differing.questions
          ? {
              questions: Object.fromEntries(
                Object.entries(differing.questions).map(([id, rule]) => [id, was(id, rule)]),
              ),
            }
          : {}),
        ...(differing.formulas
          ? {
              formulas: Object.fromEntries(
                Object.keys(differing.formulas).map(name => [
                  name,
                  standing.formulas.find(value => value.name === name)!.formula,
                ]),
              ),
            }
          : {}),
      }
      await addHistory(
        data,
        code,
        [{ event: 'grading-changed', quiz: slug, change: differing, replaced }],
        now,
      )
      return true
    })
  regrades.set(key, turn)
  return turn
}
