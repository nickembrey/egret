/** Makes a quiz of its three files, and refuses one that Praxis would refuse or that has a question
 * Egret cannot grade. */
import { type WrittenQuizValues, writtenQuizValuesSchema } from '../praxis/written-quiz-values.js'
import type { QuizSource } from './quiz'
import { materializeSmallest } from './values'

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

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
  // Working out one paper checks the quiz exactly as Praxis would. Whether it can be printed is
  // known only when a paper is laid out.
  materializeSmallest(source)
  return source
}

export const isSlug = (text: unknown): text is string => typeof text === 'string' && SLUG.test(text)
