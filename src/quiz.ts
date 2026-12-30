import { compileLesson, type LessonQuestion } from './praxis/lesson.js'
import { generateQuizValues, type QuizValues } from './praxis/quiz-values.js'
import { PLACEHOLDER } from './quiz/notation'
import { sumPoints } from './shared/points'
import {
  materializeWrittenQuiz,
  writtenQuizValuesSchema,
  type WrittenQuizValues,
} from './praxis/written-quiz-values.js'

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
   * `regraded`. */
  rules?: Record<string, QuestionRule>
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

/** The most points a question may be given. With that, and no more than six decimal places, a
 * paper's points add up exactly, and its total in the grades file is the sum of its answers' points
 * as the file shows them. */
const MOST_POINTS = 1_000_000
const sixPlaces = (value: number) => sumPoints([value]) === value

/** What Praxis's own checks say is wrong with a quiz's values, a line each, in place of the list
 * they throw. */
export function plainly(error: unknown): Error {
  const issues = (error as { issues?: Array<{ path?: Array<string | number>; message: string }> })
    .issues
  return Array.isArray(issues)
    ? new Error(issues.map(issue => issue.message).join('; '))
    : error instanceof Error
      ? error
      : new Error(String(error))
}

/** A question graded by a rule. A rule that does not fit the question's kind is refused. */
function ruled(question: PaperQuestion, rule: QuestionRule): PaperQuestion {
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
export function regraded(source: QuizSource, change: GradingChange): QuizSource {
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
        `${formulas.length === 1 ? `the formula of ${formulas[0]![0]}` : 'the values as they would stand'}: ${plainly(error).message}`,
      )
    }
  }
  return { ...source, values, rules }
}

/** The question kinds Egret takes: those it can read from paper and grade by itself. */
export const PAPER_KINDS = ['numeric', 'multiple-choice', 'true-false'] as const
export type PaperQuestion = Extract<LessonQuestion, { kind: (typeof PAPER_KINDS)[number] }>

/** The title that a quiz's meta.json gives, or null when it gives none that can be read. The name
 * of the quiz's folder stands in its place. */
export function titleIn(meta: string | null): string | null {
  try {
    const { title } = JSON.parse(meta ?? '{}') as { title?: unknown }
    return typeof title === 'string' && title.trim() ? title.trim() : null
  } catch {
    return null
  }
}

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/** A page header shows its title as written, on one line, so a title of more lines, or one that
 * names a value a quiz of the paper draws, is refused. */
export function checkTitle(title: string, values: WrittenQuizValues | null): void {
  if (!title.trim()) throw new Error('give the papers a title')
  if (/[\r\n]/.test(title)) {
    throw new Error('the title runs over more than one line; a page header has one')
  }
  const named = values?.variables.find(variable => title.includes(`[[${variable.name}]]`))
  if (named) {
    throw new Error(
      `the title "${title}" shows the value ${named.name}; a page header shows its title as written`,
    )
  }
}

export function parseQuiz(
  slug: string,
  written: string,
  valuesJson: string | null,
  metaJson: string | null,
): QuizSource {
  // Windows line endings read as any others.
  const lesson = written.replace(/\r\n?/g, '\n')
  if (!SLUG.test(slug)) {
    throw new Error(`${slug}: a quiz folder is named in lowercase letters, digits and dashes`)
  }
  const values = valuesJson === null ? null : writtenQuizValuesSchema.parse(JSON.parse(valuesJson))
  const meta = metaJson === null ? {} : (JSON.parse(metaJson) as { title?: unknown })
  if (meta.title !== undefined && !(typeof meta.title === 'string' && meta.title.trim())) {
    throw new Error('meta.json gives a title that is not text')
  }
  // The title heads every page as written: the one meta.json gives, or else the quiz folder's name.
  // The quiz's own headings stay in its text.
  const title = typeof meta.title === 'string' ? meta.title.trim() : slug
  checkTitle(title, values)
  const source = { slug, title, lesson, values, meta: metaJson }
  // Compiling and materializing one draw checks the quiz exactly as Praxis would;
  // `loadQuiz` goes on to lay a paper out.
  materialize(
    source,
    drawValues(source, () => 0),
  )
  return source
}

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
    return rule ? ruled(question as PaperQuestion, rule) : (question as PaperQuestion)
  })
  if (!questions.length) throw new Error('the quiz has no questions')
  return {
    body: quiz.publicBody,
    questions,
    title: source.title,
    values: Object.fromEntries((quiz.quizValues ?? []).map(shown => [shown.name, shown.value])),
  }
}

/** Puts a paper's values into text, and notes in `shown` which it put. As in
 * Praxis, `[[name]]` stays as written when the quiz shows no value of that
 * name: C++ writes attributes that way. A randomized quiz that names a value
 * it does not define is refused by Praxis's own check before this. */
export function fill(text: string, values: QuizValues, shown?: Set<string>): string {
  return text.replace(PLACEHOLDER, (written, name: string) => {
    if (!Object.hasOwn(values, name)) return written
    shown?.add(name)
    return String(values[name])
  })
}

export function points(question: PaperQuestion): number {
  return question.points ?? 1
}
