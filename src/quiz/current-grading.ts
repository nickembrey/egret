import { type PaperQuestion, pointsOf, type QuizSource } from './quiz'
import { drawValues, materialize } from './values'

/** How one quiz of a printing is graded now, for the instructor to read and change: each question
 * with its answer, tolerance and points, and each calculated value with its formula. A question
 * whose answer is a value of the quiz has `from`, that value's name, and no answer of its own: it
 * differs from paper to paper. */
interface Grading {
  questions: GradedQuestion[]
  formulas: Array<{ name: string; formula: string }>
}

export interface GradedQuestion {
  id: string
  kind: PaperQuestion['kind']
  prompt: string
  options: string[]
  answer: number | boolean | null
  from: string | null
  tolerance: number | null
  points: number
}

export function currentGrading(source: QuizSource): Grading {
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
        points: pointsOf(question),
      }
    }),
    formulas: (source.values?.variables ?? []).flatMap(variable =>
      variable.kind === 'calculated' ? [{ name: variable.name, formula: variable.formula }] : [],
    ),
  }
}
