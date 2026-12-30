/** A change of how a quiz is graded, made after its papers were printed. */
import { compileLesson } from '../praxis/lesson.js'
import { writtenQuizValuesSchema } from '../praxis/written-quiz-values.js'
import { readableError } from '../shared/errors'
import { sumPoints } from '../shared/points'
import type { GradingChange, PaperQuestion, QuestionRule, QuizSource } from './quiz'

/** The most points a question may be given. With that, and no more than six decimal places, a
 * paper's points add up exactly, and its total in the grades file is the sum of its answers' points
 * as the file shows them. */
const MOST_POINTS = 1_000_000

const sixPlaces = (value: number) => sumPoints([value]) === value

/** A question graded by a rule. A rule that does not fit the question's kind is refused. */
export function applyRule(question: PaperQuestion, rule: QuestionRule): PaperQuestion {
  let next = question
  const refuse = (reason: string): never => {
    throw new Error(`question ${question.id}: ${reason}`)
  }
  const number = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value)
  if (rule.answer !== undefined) {
    if (next.kind === 'numeric') {
      next = {
        ...next,
        answer: number(rule.answer) ? rule.answer : refuse('its answer is a number'),
      }
    } else if (next.kind === 'multiple-choice') {
      next = {
        ...next,
        answerIndex:
          typeof rule.answer === 'number' &&
          Number.isInteger(rule.answer) &&
          rule.answer >= 0 &&
          rule.answer < next.options.length
            ? rule.answer
            : refuse(
                `its answer is the place of one of its ${next.options.length} choices, counted from 0`,
              ),
      }
    } else {
      next = {
        ...next,
        answer:
          typeof rule.answer === 'boolean' ? rule.answer : refuse('its answer is true or false'),
      }
    }
  }
  if (rule.tolerance !== undefined) {
    if (next.kind !== 'numeric') return refuse('only a numeric question has a tolerance')
    next = {
      ...next,
      tolerance:
        number(rule.tolerance) && rule.tolerance >= 0
          ? rule.tolerance
          : refuse('a tolerance is a number, nought or more'),
    }
  }
  if (rule.points !== undefined) {
    next = {
      ...next,
      points:
        number(rule.points) &&
        rule.points > 0 &&
        rule.points <= MOST_POINTS &&
        sixPlaces(rule.points)
          ? rule.points
          : refuse(
              `points are a number above nought, at most ${MOST_POINTS}, with no more than six decimal places`,
            ),
    }
  }
  return next
}

/** The quiz with a change of grading put on it. The formulas given replace those of the calculated
 * values named, all together, so that formulas that lean on each other are judged as they will
 * stand. A question's rule is joined to those it has; an answer given as the name of a value is
 * bound in the quiz's values, as Praxis binds one, and an answer given itself unbinds it. The
 * quiz's text is not touched. What is no change is refused: more than rules and formulas, a formula
 * for what is no calculated value of the quiz or formulas Praxis does not take, a rule for what is
 * no question of it or with more in it than an answer, a tolerance and points. Whether a rule fits
 * its question is found when a paper is materialized. */
export function applyGradingChange(source: QuizSource, change: GradingChange): QuizSource {
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  if (
    !record(change) ||
    Object.keys(change).some(key => key !== 'questions' && key !== 'formulas') ||
    !record(change.questions ?? {}) ||
    !record(change.formulas ?? {})
  ) {
    throw new Error(
      'a change of grading gives rules for questions and formulas for calculated values, and nothing else',
    )
  }
  const formulas = Object.entries(change.formulas ?? {})
  const given = Object.entries(change.questions ?? {})
  let values = source.values
  for (const [name, formula] of formulas) {
    if (
      !values?.variables.some(variable => variable.name === name && variable.kind === 'calculated')
    ) {
      throw new Error(`${source.slug} has no calculated value ${name}`)
    }
    if (typeof formula !== 'string') throw new Error(`the formula of ${name} is text`)
  }
  const known = new Set(compileLesson(source.lesson).gradingSpec.map(question => question.id))
  const rules = { ...source.rules }
  let bound = values?.questions
  for (const [id, rule] of given) {
    if (!known.has(id)) throw new Error(`${source.slug} has no question ${id}`)
    if (
      !record(rule) ||
      Object.keys(rule).some(key => !['answer', 'from', 'tolerance', 'points'].includes(key))
    ) {
      throw new Error(`question ${id}: a rule gives an answer, a tolerance or points`)
    }
    const { from, ...rest } = rule as QuestionRule
    const { answer: _replaced, ...kept } = rules[id] ?? {}
    if (from !== undefined && rest.answer !== undefined) {
      throw new Error(
        `question ${id}: its answer is given itself or as the name of a value, not both`,
      )
    }
    if (from !== undefined) {
      if (typeof from !== 'string' || !bound) {
        throw new Error(
          `question ${id}: ${typeof from === 'string' ? `${source.slug} draws no values, so no value can be its answer` : 'a value is named in text'}`,
        )
      }
      bound = { ...bound, [id]: { ...bound[id], answerVariable: from } }
      rules[id] = { ...kept, ...rest }
    } else {
      // An answer given itself is the answer on every paper: the question is no longer bound to a
      // value.
      if (rest.answer !== undefined && bound?.[id]?.answerVariable !== undefined) {
        const { answerVariable: _unbound, ...other } = bound[id]!
        bound = { ...bound, [id]: other }
      }
      rules[id] = { ...rules[id], ...rest }
    }
  }
  if (values && (formulas.length || bound !== values.questions)) {
    const replaced = new Map(formulas)
    try {
      values = writtenQuizValuesSchema.parse({
        ...values,
        questions: bound,
        variables: values.variables.map(variable =>
          replaced.has(variable.name)
            ? { ...variable, formula: replaced.get(variable.name) }
            : variable,
        ),
      })
    } catch (error) {
      throw new Error(
        `${formulas.length === 1 ? `the formula of ${formulas[0]![0]}` : 'the values as they would stand'}: ${readableError(error).message}`,
      )
    }
  }
  return { ...source, values, rules }
}
