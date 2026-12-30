/** What a quiz is to Egret: its text, the values its papers draw, and its questions. */
import type { LessonQuestion } from '../praxis/lesson.js'
import type { WrittenQuizValues } from '../praxis/written-quiz-values.js'

/** A quiz as Praxis holds it: a written Activity's Markdown and, when the quiz
 * is randomized, the values definition of its quiz assignment. */
export interface QuizSource {
  slug: string
  title: string
  lesson: string
  values: WrittenQuizValues | null
  /** The quiz's meta.json as written, when it has one. */
  meta: string | null
  /** How questions of a printing are graded otherwise than the quiz says, by question id: see
   * `applyGradingChange`. */
  rules?: Record<string, QuestionRule>
}

/** The question kinds Egret takes: those it can read from paper and grade by itself. */
export const PAPER_KINDS = ['numeric', 'multiple-choice', 'true-false'] as const

export type PaperQuestion = Extract<LessonQuestion, { kind: (typeof PAPER_KINDS)[number] }>

export function pointsOf(question: PaperQuestion): number {
  return question.points ?? 1
}

/** What a change of grading may say of a question: its answer, a numeric question's tolerance, and
 * its points. The answer is given itself (a number; the place of the right choice, counted from 0
 * as a lesson writes it; or true or false), or as `from`, the name of a value of the quiz that is
 * its answer on each paper, as a quiz's values file binds one; giving either takes the place of the
 * other. */
export interface QuestionRule {
  answer?: number | boolean
  from?: string
  tolerance?: number
  points?: number
}

/** One change of how a printing's papers are graded: rules for questions of a quiz, by id, and
 * formulas for its calculated values, by name. It can say nothing else, so the questions, their
 * kinds, the values drawn and all that a paper shows are out of its reach. */
export interface GradingChange {
  questions?: Record<string, QuestionRule>
  formulas?: Record<string, string>
}
