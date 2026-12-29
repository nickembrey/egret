import { z } from 'zod'
import { assertFormulasLeaveQuestions, isGraded, publicQuestionsFrom, rewritePublicLessonQuestions, type CompiledLesson, type LessonQuestion } from './lesson.js'
import { publicQuizValues, quizValueReferences, quizVariablesSchema, resolveQuizValues, type QuizValues } from './quiz-values.js'

const variableName = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,47}$/)
export const writtenQuizValuesSchema = z.object({
  variables: quizVariablesSchema,
  introduction: z.string().max(20_000),
  questions: z.record(z.string().min(1).max(64), z.object({
    prompt: z.string().max(10_000).optional(),
    options: z.array(z.string().min(1).max(2_000)).min(2).max(100).optional(),
    answerVariable: variableName.optional(),
  }).strict()).refine(value => Object.keys(value).length <= 200).default({}),
}).strict()
export type WrittenQuizValues = z.infer<typeof writtenQuizValuesSchema>

/** Assignment-occurrence configuration is private course content. A repeated
 * lesson can use different values in another quiz without changing its source. */
export const assignmentQuizValuesSchema = z.record(z.string().regex(/^[1-9]\d*$/), writtenQuizValuesSchema)
  .refine(value => Object.keys(value).length <= 100)

export function materializeWrittenQuiz(original: CompiledLesson, raw: unknown, values: QuizValues): CompiledLesson {
  const config = writtenQuizValuesSchema.parse(raw)
  const resolved = resolveQuizValues(config.variables, values)
  const questions = new Map(original.gradingSpec.map(question => [question.id, question]))
  for (const id of Object.keys(config.questions)) if (!questions.has(id)) throw new Error(`Unknown randomized question: ${id}`)
  const gradingSpec = original.gradingSpec.map((source): LessonQuestion => {
    const edit = config.questions[source.id]
    let question = { ...source }
    if (edit?.prompt !== undefined) question.prompt = edit.prompt
    if (edit?.options !== undefined) {
      if (question.kind !== 'multiple-choice' || edit.options.length !== question.options.length) {
        throw new Error(`Question ${question.id}: retain the existing multiple-choice option count`)
      }
      question = { ...question, options: edit.options }
    }
    if (edit?.answerVariable !== undefined) {
      if (!Object.hasOwn(resolved, edit.answerVariable)) throw new Error(`Unknown answer variable: ${edit.answerVariable}`)
      const answer = resolved[edit.answerVariable]!
      if (question.kind === 'numeric' && typeof answer === 'number') question = { ...question, answer }
      else if (question.kind === 'text') question = { ...question, answer: String(answer) }
      else throw new Error(`Question ${question.id}: the calculated answer has the wrong type or range`)
    }
    return question
  })
  const publicQuestions = publicQuestionsFrom(gradingSpec)
  const publicBody = (config.introduction ? `${config.introduction}\n\n` : '')
    + rewritePublicLessonQuestions(original.publicBody, publicQuestions)
  // Reject question/widget directives in the introduction. Questions retain
  // their original IDs, types, weights and answer controls.
  if (/^\s*:{2,}[a-z-]+/m.test(config.introduction)) throw new Error('Quiz introduction supports Markdown, not question or widget directives')
  assertFormulasLeaveQuestions(publicBody)
  const displayed = [publicBody, ...publicQuestions.flatMap(question => [question.prompt,
    ...(question.kind === 'multiple-choice' ? question.options : [])])].join('\n')
  const quizValues = publicQuizValues(config.variables, resolved, displayed)
  if (!quizValueReferences(displayed).length) throw new Error('Insert at least one variable using [[name]] in the introduction or a question')
  return { ...original, gradingSpec, publicQuestions, publicBody, quizValues }
}

/**
 * The numbers of the questions of which a quiz has a part of its own, and gets another rest from another text of the
 * activity. The quiz keeps its own words, choices or right answer and takes the rest from the text, so the two may not
 * fit each other any more, and it could count a wrong answer as right. Everything of the rest counts, whatever kind of
 * question it is: which part matters to the quiz only its author can tell.
 */
export function questionsAnsweredOtherwise(raw: unknown, before: CompiledLesson, after: CompiledLesson): number[] {
  const config = writtenQuizValuesSchema.safeParse(raw)
  // Values that nobody can read, and questions that are gone, are refused where the values are held against the text.
  if (!config.success) return []
  return after.gradingSpec.flatMap((question, at) => {
    const own = config.data.questions[question.id], was = before.gradingSpec.find(({ id }) => id === question.id)
    const kept = own ? [own.prompt !== undefined && 'prompt', own.options !== undefined && 'options', own.answerVariable !== undefined && 'answer'].filter(Boolean) : []
    if (!was || kept.length === 0) return []
    const rest = (lesson: CompiledLesson, one: LessonQuestion) => JSON.stringify([
      // Only of an interactive question does it depend on the grader whether it is graded.
      one.kind === 'interactive' ? isGraded(one, lesson.graderVersion) : null,
      Object.entries(one).filter(([part, value]) => value !== undefined && !kept.includes(part as 'prompt')).sort(([a], [b]) => (a < b ? -1 : 1))])
    return rest(before, was) === rest(after, question) ? [] : [at + 1]
  })
}
