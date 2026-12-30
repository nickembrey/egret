/** How a printed quiz is graded now, with every change made to its grading since. */
import { type PaperQuestion, pointsOf, type QuizSource } from './quiz'
import { materializeSmallest } from './values'

/** How one quiz of a printing is graded now, for the instructor to read and change: each question
 * with its answer, tolerance and points, and each calculated value with its formula. A question
 * whose answer is a value of the quiz has `from`, that value's name, and no answer of its own: it
 * differs from paper to paper. */
export interface Grading {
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
  const variables = source.values?.variables ?? []
  return {
    questions: materializeSmallest(source).questions.map(question => {
      const from = source.values?.questions[question.id]?.answerVariable ?? null
      return {
        id: question.id,
        kind: question.kind,
        prompt: question.prompt,
        options: question.kind === 'multiple-choice' ? question.options : [],
        from,
        answer: from ? null : ownAnswer(question),
        tolerance: question.kind === 'numeric' ? question.tolerance : null,
        points: pointsOf(question),
      }
    }),
    formulas: variables.flatMap(variable =>
      variable.kind === 'calculated' ? [{ name: variable.name, formula: variable.formula }] : [],
    ),
  }
}

const ownAnswer = (question: PaperQuestion): number | boolean =>
  question.kind === 'multiple-choice' ? question.answerIndex : question.answer
