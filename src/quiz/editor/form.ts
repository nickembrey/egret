import { z } from 'zod'
import { PAPER_KINDS } from '../quiz'

/** A quiz as the page's designer edits it: each question with the text and code printed above it,
 * what is printed after the last question, and the values its papers draw. An answer is a number,
 * the name of a value, or a formula. */
const text = z.string().max(20_000)

const part = z
  .object({ kind: z.enum(['text', 'code']), text, lang: z.string().max(40).optional() })
  .strict()

/** What a question was in the quiz's files when the form was read, for what the form does not show
 * of it. */
const kept = z
  .object({
    prompt: text,
    options: z.array(text).optional(),
    override: text.optional(),
    overrides: z.array(text).optional(),
    answer: text.optional(),
    value: z.string().optional(),
    label: z.string().optional(),
  })
  .strict()

const question = z
  .object({
    id: z.string().regex(/^[\w.-]{1,64}$/),
    kind: z.enum(PAPER_KINDS),
    above: z.array(part).max(100),
    prompt: text,
    options: z.array(text).max(100).optional(),
    answer: z.string().max(1_000),
    tolerance: z.string().max(40).optional(),
    points: z.string().max(40),
    kept: kept.optional(),
  })
  .strict()

const value = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('number'),
      name: z.string().max(60),
      label: z.string().max(100),
      min: z.string().max(40),
      max: z.string().max(40),
      step: z.string().max(40),
    })
    .strict(),
  z
    .object({
      kind: z.literal('choice'),
      name: z.string().max(60),
      label: z.string().max(100),
      choices: z.array(z.string().max(500)).max(200),
    })
    .strict(),
  z
    .object({
      kind: z.literal('calculated'),
      name: z.string().max(60),
      label: z.string().max(100),
      formula: z.string().max(1_000),
    })
    .strict(),
])

export const quizForm = z
  .object({
    title: z.string().max(200),
    questions: z.array(question).max(200),
    end: z.array(part).max(100),
    values: z.array(value).max(40),
  })
  .strict()

export type QuizForm = z.infer<typeof quizForm>

export type Question = QuizForm['questions'][number]

export type Part = z.infer<typeof part>
