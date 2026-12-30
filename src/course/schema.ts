/** What an outline of a course may say. */
import { z } from 'zod'

const lineOfAtMost = (most: number) =>
  z
    .string()
    .trim()
    .max(most)
    .refine(text => !/[\r\n]/.test(text), 'a name is one line')

const nameSchema = lineOfAtMost(200).refine(text => text !== '', 'give it a name')

const idSchema = z.string().regex(/^[a-z0-9]{1,24}$/)

const everyItem = { id: idSchema, section: idSchema }

/** Where a thing is kept, as its folder and name inside `course/`. */
const pathSchema = z
  .array(
    z
      .string()
      .min(1)
      .refine(part => part !== '.' && part !== '..' && !/[/\\]/.test(part)),
  )
  .length(2)

/** Links are to pages of the web only: any other kind of address could run something in Egret's
 * page. */
const isWebAddress = (text: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol)
  } catch {
    return false
  }
}

const itemSchema = z.discriminatedUnion('kind', [
  z
    .object({
      ...everyItem,
      kind: z.literal('file'),
      name: nameSchema,
      path: pathSchema,
      size: z.number().int().min(0),
      pages: z.number().int().min(1).optional(),
    })
    .strict(),
  z
    .object({ ...everyItem, kind: z.literal('folder'), name: nameSchema, path: pathSchema })
    .strict(),
  z
    .object({
      ...everyItem,
      kind: z.literal('link'),
      name: nameSchema,
      url: z
        .string()
        .trim()
        .max(4_000)
        .refine(isWebAddress, 'a link starts with http:// or https://'),
    })
    .strict(),
  z.object({ ...everyItem, kind: z.literal('quiz'), quiz: z.string().min(1).max(255) }).strict(),
])

const classSchema = z
  .object({
    id: idSchema,
    title: nameSchema,
    about: lineOfAtMost(1_000),
    folder: z.string().optional(),
    items: z.array(itemSchema).max(500),
  })
  .strict()

export const courseSchema = z
  .object({
    format: z.literal('egret-course/v1'),
    title: nameSchema,
    sections: z
      .array(z.object({ id: idSchema, name: nameSchema }).strict())
      .min(1, 'a class has at least one section')
      .max(40),
    units: z
      .array(
        z
          .object({ id: idSchema, title: nameSchema, classes: z.array(classSchema).max(400) })
          .strict(),
      )
      .max(200),
    /** The folders of the quiz list. A quiz in none of them stands in the list by itself. */
    folders: z
      .array(
        z
          .object({ id: idSchema, name: nameSchema, quizzes: z.array(z.string().min(1).max(255)) })
          .strict(),
      )
      .max(400),
  })
  .strict()
  .superRefine((course, context) => {
    const problem = (message: string) => context.addIssue({ code: 'custom', message })
    const classes = course.units.flatMap(unit => unit.classes)
    const items = classes.flatMap(one => one.items)
    const named = [...course.sections, ...course.units, ...classes, ...items, ...course.folders]
    const ids = named.map(one => one.id)
    if (new Set(ids).size !== ids.length) problem('two things in the outline have the same id')
    const names = course.sections.map(section => section.name.toLowerCase())
    if (new Set(names).size !== names.length) problem('two sections have the same name')
    if (items.some(one => !course.sections.some(section => section.id === one.section))) {
      problem('a section that holds something cannot be removed; move what is in it first')
    }
    const filed = course.folders.flatMap(folder => folder.quizzes)
    if (new Set(filed).size !== filed.length) problem('a quiz is in one folder at most')
  })

export type Course = z.infer<typeof courseSchema>

export type CourseClass = z.infer<typeof classSchema>

export type Item = z.infer<typeof itemSchema>
