/** Puts a rule of grading on a question. A rule that does not fit the question is refused. */
import { sumPoints } from '../shared/points'
import type { PaperQuestion, QuestionRule } from './quiz'

/** The most points a question may be given. With that, and no more than six decimal places, a
 * paper's points add up exactly, and its total in the grades file is the sum of its answers' points
 * as the file shows them. */
const MOST_POINTS = 1_000_000

export function applyRule(question: PaperQuestion, rule: QuestionRule): PaperQuestion {
  let graded = question
  if (rule.answer !== undefined) graded = withAnswer(graded, rule.answer)
  if (rule.tolerance !== undefined) graded = withTolerance(graded, rule.tolerance)
  if (rule.points !== undefined) graded = withPoints(graded, rule.points)
  return graded
}

const misfit = (question: PaperQuestion, reason: string) =>
  new Error(`question ${question.id}: ${reason}`)

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

function withAnswer(question: PaperQuestion, answer: number | boolean): PaperQuestion {
  switch (question.kind) {
    case 'numeric':
      if (!isNumber(answer)) throw misfit(question, 'its answer is a number')
      return { ...question, answer }
    case 'true-false':
      if (typeof answer !== 'boolean') throw misfit(question, 'its answer is true or false')
      return { ...question, answer }
    case 'multiple-choice': {
      const choices = question.options.length
      if (!isNumber(answer) || !Number.isInteger(answer) || answer < 0 || answer >= choices) {
        throw misfit(
          question,
          `its answer is the place of one of its ${choices} choices, counted from 0`,
        )
      }
      return { ...question, answerIndex: answer }
    }
  }
}

function withTolerance(question: PaperQuestion, tolerance: number): PaperQuestion {
  if (question.kind !== 'numeric') throw misfit(question, 'only a numeric question has a tolerance')
  if (!isNumber(tolerance) || tolerance < 0) {
    throw misfit(question, 'a tolerance is a number, nought or more')
  }
  return { ...question, tolerance }
}

function withPoints(question: PaperQuestion, points: number): PaperQuestion {
  const hasSixPlaces = isNumber(points) && sumPoints([points]) === points
  if (!hasSixPlaces || points <= 0 || points > MOST_POINTS) {
    throw misfit(
      question,
      `points are a number above nought, at most ${MOST_POINTS}, with no more than six decimal places`,
    )
  }
  return { ...question, points }
}
