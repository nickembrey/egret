/** One paper of a quiz, shown while the quiz is written. */
import { requireAnswerFits } from '../paper/answer-fits'
import type { PaperLayout } from '../paper/measurements'
import type { PageStart } from '../paper/page-breaks'
import { renderPapers } from '../paper/render'
import { generateQuizValues, type QuizValues, quizVariablesSchema } from '../praxis/quiz-values.js'
import type { WrittenQuizValues } from '../praxis/written-quiz-values.js'
import { type ComposedPaper, composePaper } from '../printing/compose'
import { TRUE_FALSE } from '../quiz/blocks-from-node'
import type { QuizForm } from '../quiz/editor/form'
import { problemInFormWords } from '../quiz/editor/problems'
import type { QuizFiles } from '../quiz/files'
import { parseQuiz } from '../quiz/parse'
import { type PaperQuestion, pointsOf, type QuizSource } from '../quiz/quiz'
import { drawValues, materialize } from '../quiz/values'
import { pngFrom, scanPages } from '../scan/open-scan'
import { readableError } from '../shared/errors'
import { sumPoints } from '../shared/points'
import { repeatableDraws } from './repeatable-draws'

export interface Preview extends ValuesOnShow {
  problem?: string
  pages: { picture: string; points: number }[]
  points: number
  answers: { id: string; page: number; prompt: string; answer: string }[]
  /** How many blocks the paper has, and with which of them its second page and each after it begin.
   */
  blocks: number
  turns: PageStart[]
}

/** What the values are on the paper on show, by name, and the right answer of each question that is
 * answered by one. These are there as soon as the values can be drawn, whatever else of the quiz is
 * still to be written. */
interface ValuesOnShow {
  values: Record<string, string>
  right: Record<string, string>
}

/** One paper of a quiz as it would be printed: the same pages, with a code no paper has, so that no
 * scan of one is ever taken for a paper. */
export async function previewPaper(
  slug: string,
  files: QuizFiles,
  seed: number,
  form: QuizForm | null,
): Promise<Preview> {
  const problemIn = (error: unknown) => {
    const { message } = readableError(error)
    return form ? problemInFormWords(message, form) : message
  }
  const blank = {
    pages: [],
    points: 0,
    answers: [],
    blocks: 0,
    turns: [],
    ...valuesOnShow(files, seed),
  }
  if (!files.lesson.trim()) return { problem: 'Add a question to see the paper.', ...blank }
  try {
    const source = parseQuiz(slug, files.lesson, files.values, files.meta)
    const shown = await showPaper(source, seed)
    const refused = refusalOfOtherDraws(source, seed)
    return {
      ...blank,
      ...(refused
        ? { problem: `With some numbers this cannot be printed: ${problemIn(refused)}` }
        : {}),
      ...shown,
    }
  } catch (error) {
    return { problem: problemIn(error), ...blank }
  }
}

function valuesOnShow(files: QuizFiles, seed: number): ValuesOnShow {
  let written: WrittenQuizValues | null
  try {
    written = JSON.parse(files.values ?? 'null') as WrittenQuizValues | null
  } catch {
    return { values: {}, right: {} }
  }
  const drawn = drawWhatCanBe(written?.variables, seed)
  const values = Object.fromEntries(
    Object.entries(drawn).map(([name, value]) => [name, String(value)]),
  )
  const right = Object.entries(written?.questions ?? {}).flatMap(([id, { answerVariable }]) =>
    answerVariable !== undefined && Object.hasOwn(values, answerVariable)
      ? [[id, values[answerVariable]!] as const]
      : [],
  )
  return { values, right: Object.fromEntries(right) }
}

/** While a formula is half written, the values that are drawn are shown without it. */
function drawWhatCanBe(written: unknown, seed: number): QuizValues {
  const variables = Array.isArray(written) ? (written as WrittenQuizValues['variables']) : []
  for (const some of [variables, variables.filter(one => one.kind !== 'calculated')]) {
    try {
      return generateQuizValues(quizVariablesSchema.parse(some), repeatableDraws(seed))
    } catch {
      /* The quiz's check says what is wrong with them. */
    }
  }
  return {}
}

async function showPaper(
  source: QuizSource,
  seed: number,
): Promise<Pick<Preview, 'blocks' | 'turns' | 'pages' | 'points' | 'answers'>> {
  const paper = composePaper(
    { code: 'SAMPLE', title: source.title, parts: [{ quiz: source.slug }] },
    [source],
    { number: 1, values: [drawValues(source, repeatableDraws(seed))] },
  )
  const { pdf, layouts, turns } = await renderPapers([paper.content])
  const answers = answersOn(paper, layouts[0]!)
  const pointsOn = (page: number) =>
    sumPoints(
      answers
        .filter(answer => answer.page === page)
        .map(answer => pointsOf(paper.questions.get(answer.id)!)),
    )
  const pages: Preview['pages'] = []
  for await (const { gray } of scanPages(pdf)) {
    const picture = `data:image/png;base64,${pngFrom(gray).toString('base64')}`
    pages.push({ picture, points: pointsOn(pages.length + 1) })
  }
  return {
    blocks: paper.content.blocks.length,
    turns: turns[0]!,
    pages,
    points: sumPoints([...paper.questions.values()].map(pointsOf)),
    answers,
  }
}

const answersOn = (paper: ComposedPaper, layout: PaperLayout): Preview['answers'] =>
  [...paper.questions].map(([id, question]) => ({
    id,
    page: layout.boxes.find(box => box.kind !== 'name' && box.key === id)!.page,
    prompt: paper.prompts.get(id)!,
    answer: rightAnswer(question, paper.options.get(id)!),
  }))

function rightAnswer(question: PaperQuestion, options: string[]): string {
  switch (question.kind) {
    case 'numeric':
      return String(question.answer)
    case 'true-false':
      return TRUE_FALSE[question.answer ? 0 : 1]!
    case 'multiple-choice':
      return options[question.answerIndex]!
  }
}

/** Why a paper of this quiz with other numbers could not be printed, if one could not: a formula
 * can work out on one paper and not on the next. */
function refusalOfOtherDraws(source: QuizSource, seed: number): unknown {
  if (!source.values) return null
  for (let other = 1; other <= 40; other++) {
    try {
      const values = drawValues(source, repeatableDraws(seed + other * 7919))
      materialize(source, values).questions.forEach(requireAnswerFits)
    } catch (error) {
      return error
    }
  }
  return null
}
