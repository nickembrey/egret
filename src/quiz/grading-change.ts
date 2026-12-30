/** A change of how a quiz is graded, made after its papers were printed. */
import { compileLesson } from '../praxis/lesson.js'
import { type WrittenQuizValues, writtenQuizValuesSchema } from '../praxis/written-quiz-values.js'
import { readableError } from '../shared/errors'
import type { GradingChange, QuestionRule, QuizSource } from './quiz'

/** Which value of the quiz is a question's answer, and how its words read, by question. */
type Bindings = WrittenQuizValues['questions']

/** The quiz with a change of grading put on it; its text is not touched. The formulas given replace
 * those of the calculated values named, all together, so that formulas that lean on each other are
 * judged as they will stand. A question's rule is joined to those it has. What is no change of
 * grading is refused. Whether a rule fits its question is found when a paper is materialized. */
export function applyGradingChange(source: QuizSource, change: GradingChange): QuizSource {
  requireGradingChange(change)
  const formulas = new Map(Object.entries(change.formulas ?? {}))
  for (const [name, formula] of formulas) requireCalculated(source, name, formula)
  const { rules, bindings } = joinRules(source, change.questions ?? {})
  return { ...source, values: changedValues(source, formulas, bindings), rules }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const holdsOnly = (value: Record<string, unknown>, ...known: string[]) =>
  Object.keys(value).every(key => known.includes(key))

/** A change comes from the command line or from a file, and may hold anything. */
function requireGradingChange(change: unknown): void {
  if (
    !isRecord(change) ||
    !holdsOnly(change, 'questions', 'formulas') ||
    !isRecord(change.questions ?? {}) ||
    !isRecord(change.formulas ?? {})
  ) {
    throw new Error(
      'a change of grading gives rules for questions and formulas for calculated values, and nothing else',
    )
  }
}

function requireCalculated({ slug, values }: QuizSource, name: string, formula: unknown): void {
  const value = values?.variables.find(variable => variable.name === name)
  if (value?.kind !== 'calculated') throw new Error(`${slug} has no calculated value ${name}`)
  if (typeof formula !== 'string') throw new Error(`the formula of ${name} is text`)
}

function requireRule(id: string, rule: unknown): void {
  if (!isRecord(rule) || !holdsOnly(rule, 'answer', 'from', 'tolerance', 'points')) {
    throw new Error(`question ${id}: a rule gives an answer, a tolerance or points`)
  }
  if (rule.from === undefined) return
  if (rule.answer !== undefined) {
    throw new Error(
      `question ${id}: its answer is given itself or as the name of a value, not both`,
    )
  }
  if (typeof rule.from !== 'string') throw new Error(`question ${id}: a value is named in text`)
}

/** Joins each rule to those its question has. An answer given as the name of a value is bound in
 * the quiz's values, as Praxis binds one. An answer given itself is the answer on every paper, so
 * the question is no longer bound to a value. */
function joinRules(
  source: QuizSource,
  given: Record<string, QuestionRule>,
): { rules: Record<string, QuestionRule>; bindings: Bindings | undefined } {
  const questions = compileLesson(source.lesson).gradingSpec
  const rules = { ...source.rules }
  let bindings = source.values?.questions
  for (const [id, rule] of Object.entries(given)) {
    if (!questions.some(question => question.id === id)) {
      throw new Error(`${source.slug} has no question ${id}`)
    }
    requireRule(id, rule)
    const { from, ...rest } = rule
    if (from === undefined) {
      if (rest.answer !== undefined) bindings = unbound(bindings, id)
      rules[id] = { ...rules[id], ...rest }
      continue
    }
    if (!bindings) {
      throw new Error(
        `question ${id}: ${source.slug} draws no values, so no value can be its answer`,
      )
    }
    bindings = { ...bindings, [id]: { ...bindings[id], answerVariable: from } }
    const { answer: _replaced, ...kept } = rules[id] ?? {}
    rules[id] = { ...kept, ...rest }
  }
  return { rules, bindings }
}

function unbound(bindings: Bindings | undefined, id: string): Bindings | undefined {
  if (bindings?.[id]?.answerVariable === undefined) return bindings
  const { answerVariable: _unbound, ...other } = bindings[id]
  return { ...bindings, [id]: other }
}

/** The quiz's values with these formulas and bindings, as Praxis takes them. */
function changedValues(
  { values }: QuizSource,
  formulas: Map<string, string>,
  bindings: Bindings | undefined,
): WrittenQuizValues | null {
  if (!values || (!formulas.size && bindings === values.questions)) return values
  try {
    return writtenQuizValuesSchema.parse({
      ...values,
      questions: bindings,
      variables: values.variables.map(variable =>
        formulas.has(variable.name)
          ? { ...variable, formula: formulas.get(variable.name) }
          : variable,
      ),
    })
  } catch (error) {
    const [name] = formulas.keys()
    const wrong = formulas.size === 1 ? `the formula of ${name}` : 'the values as they would stand'
    throw new Error(`${wrong}: ${readableError(error).message}`)
  }
}
