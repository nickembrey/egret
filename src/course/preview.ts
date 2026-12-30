/** One paper of a quiz, shown while the quiz is written. */
import { requireAnswerFits } from '../paper/answer-fits'
import type { PageStart } from '../paper/page-breaks'
import { renderPapers } from '../paper/render'
import { generateQuizValues, type QuizValues, quizVariablesSchema } from '../praxis/quiz-values.js'
import type { WrittenQuizValues } from '../praxis/written-quiz-values.js'
import { composePaper } from '../printing/compose'
import { TRUE_FALSE } from '../quiz/blocks-from-node'
import type { QuizForm } from '../quiz/editor/form'
import { problemInFormWords } from '../quiz/editor/problems'
import type { QuizFiles } from '../quiz/files'
import { parseQuiz } from '../quiz/parse'
import { pointsOf } from '../quiz/quiz'
import { drawValues, materialize } from '../quiz/values'
import { pngFrom, scanPages } from '../scan/open-scan'
import { readableError } from '../shared/errors'
import { sumPoints } from '../shared/points'

/** Draws that come out the same each time for the same seed, so a paper on show keeps its numbers
 * while it is edited. */
function repeatableDraws(seed: number): (exclusiveMaximum: number) => number {
  let state = seed >>> 0
  return most => {
    state = (state + 0x6d2b79f5) >>> 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296) * most)
  }
}

export interface Preview {
  problem?: string
  pages: { picture: string; points: number }[]
  points: number
  answers: { id: string; page: number; prompt: string; answer: string }[]
  /** What the values are on this paper, by name, and the right answer of each question that is
   * answered by one. These are there as soon as the values can be drawn, whatever else of the quiz
   * is still to be written. */
  values: Record<string, string>
  right: Record<string, string>
  /** How many blocks the paper has, and with which of them its second page and each after it begin.
   */
  blocks: number
  turns: PageStart[]
}

/** The values of the paper on show. While a formula is half written, those that are drawn are shown
 * without it. */
function valuesOnShow(files: QuizFiles, seed: number): Pick<Preview, 'values' | 'right'> {
  let written: WrittenQuizValues
  let all: QuizValues = {}
  try {
    written = JSON.parse(files.values ?? 'null') as WrittenQuizValues
  } catch {
    return { values: {}, right: {} }
  }
  const given = Array.isArray(written?.variables) ? written.variables : []
  for (const some of [given, given.filter(one => one.kind !== 'calculated')]) {
    try {
      all = generateQuizValues(quizVariablesSchema.parse(some), repeatableDraws(seed))
      break
    } catch {
      /* The quiz's check says what is wrong with them. */
    }
  }
  return {
    values: Object.fromEntries(Object.entries(all).map(([name, value]) => [name, String(value)])),
    right: Object.fromEntries(
      Object.entries(written?.questions ?? {}).flatMap(([id, { answerVariable }]) =>
        answerVariable !== undefined && Object.hasOwn(all, answerVariable)
          ? [[id, String(all[answerVariable])]]
          : [],
      ),
    ),
  }
}

/** One paper of a quiz as it would be printed: the same pages, with a code no paper has, so that no
 * scan of one is ever taken for a paper. Other draws are tried too, since a formula can work out on
 * one paper and not on the next. */
export async function previewPaper(
  slug: string,
  files: QuizFiles,
  seed: number,
  form: QuizForm | null,
): Promise<Preview> {
  const wrong = (error: unknown) => {
    const { message } = readableError(error)
    return form ? problemInFormWords(message, form) : message
  }
  const none = {
    pages: [],
    points: 0,
    answers: [],
    blocks: 0,
    turns: [],
    ...valuesOnShow(files, seed),
  }
  if (!files.lesson.trim()) return { problem: 'Add a question to see the paper.', ...none }
  try {
    const source = parseQuiz(slug, files.lesson, files.values, files.meta)
    const values = drawValues(source, repeatableDraws(seed))
    const paper = composePaper(
      { code: 'SAMPLE', title: source.title, parts: [{ quiz: slug }] },
      [source],
      { number: 1, values: [values] },
    )
    const { pdf, layouts, turns } = await renderPapers([paper.content])
    const pages: Preview['pages'] = []
    const pageOf = (id: string) =>
      layouts[0]!.boxes.find(box => box.kind !== 'name' && box.key === id)!.page
    const asked = [...paper.questions.values()]
    for await (const { gray } of scanPages(pdf)) {
      const number = pages.length + 1
      pages.push({
        picture: `data:image/png;base64,${pngFrom(gray).toString('base64')}`,
        points: sumPoints(asked.filter(one => pageOf(one.id) === number).map(pointsOf)),
      })
    }
    let problem: string | undefined
    if (source.values) {
      for (let other = 1; other <= 40 && !problem; other++) {
        try {
          for (const one of materialize(
            source,
            drawValues(source, repeatableDraws(seed + other * 7919)),
          ).questions) {
            requireAnswerFits(one)
          }
        } catch (error) {
          problem = `With some numbers this cannot be printed: ${wrong(error)}`
        }
      }
    }
    return {
      ...none,
      ...(problem ? { problem } : {}),
      blocks: paper.content.blocks.length,
      turns: turns[0]!,
      pages,
      points: sumPoints(asked.map(pointsOf)),
      answers: asked.map(one => ({
        id: one.id,
        page: pageOf(one.id),
        prompt: paper.prompts.get(one.id)!,
        answer:
          one.kind === 'numeric'
            ? String(one.answer)
            : one.kind === 'true-false'
              ? TRUE_FALSE[one.answer ? 0 : 1]!
              : paper.options.get(one.id)![one.answerIndex]!,
      })),
    }
  } catch (error) {
    return { problem: wrong(error), ...none }
  }
}
