/** The values of a paper: drawing them, and putting them into the quiz. */
import { compileLesson } from '../praxis/lesson.js'
import { generateQuizValues, type QuizValues } from '../praxis/quiz-values.js'
import { materializeWrittenQuiz } from '../praxis/written-quiz-values.js'
import { applyRule } from './rules'
import { PLACEHOLDER } from './notation'
import { PAPER_KINDS, type PaperQuestion, type QuizSource } from './quiz'

/** The values one paper draws. Calculated values are left out: they are always
 * recomputed from the definition. */
export function drawValues(
  source: QuizSource,
  draw: (exclusiveMaximum: number) => number,
): QuizValues {
  if (!source.values) return {}
  const all = generateQuizValues(source.values.variables, draw)
  const drawn: QuizValues = {}
  for (const variable of source.values.variables) {
    if (variable.kind !== 'calculated') drawn[variable.name] = all[variable.name]!
  }
  return drawn
}

export interface MaterializedQuiz {
  /** Markdown without answers, as Praxis shows the quiz: a randomized quiz's introduction, when it
   * has one, and then the quiz's own text. `[[name]]` marks where a value is shown. */
  body: string
  /** Every question with this paper's own answer. */
  questions: PaperQuestion[]
  /** The values this paper shows: those the quiz's text names, as Praxis works them out. A value
   * that only an answer is calculated from is not among them. */
  values: QuizValues
  /** The quiz's title, which heads its pages. */
  title: string
}

export function materialize(source: QuizSource, drawn: QuizValues): MaterializedQuiz {
  const compiled = compileLesson(source.lesson)
  const quiz = source.values ? materializeWrittenQuiz(compiled, source.values, drawn) : compiled
  const questions = quiz.gradingSpec.map((question): PaperQuestion => {
    if (!(PAPER_KINDS as readonly string[]).includes(question.kind)) {
      throw new Error(
        `question ${question.id} is a ${question.kind} question; Egret takes only questions it can grade by itself: numeric, multiple-choice and true-false`,
      )
    }
    const rule = source.rules?.[question.id]
    return rule ? applyRule(question as PaperQuestion, rule) : (question as PaperQuestion)
  })
  if (!questions.length) throw new Error('the quiz has no questions')
  return {
    body: quiz.publicBody,
    questions,
    title: source.title,
    values: Object.fromEntries((quiz.quizValues ?? []).map(shown => [shown.name, shown.value])),
  }
}

/** The paper that draws the smallest of every value: one that stands for them all. */
export const materializeSmallest = (source: QuizSource): MaterializedQuiz =>
  materialize(
    source,
    drawValues(source, () => 0),
  )

/** Puts a paper's values into text, and notes in `shown` which it put. As in
 * Praxis, `[[name]]` stays as written when the quiz shows no value of that
 * name: C++ writes attributes that way. A randomized quiz that names a value
 * it does not define is refused by Praxis's own check before this. */
export function fillPlaceholders(text: string, values: QuizValues, shown?: Set<string>): string {
  return text.replace(PLACEHOLDER, (written, name: string) => {
    if (!Object.hasOwn(values, name)) return written
    shown?.add(name)
    return String(values[name])
  })
}
