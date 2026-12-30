/** The files of a quiz in the data folder. */
import { createHash } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isNotThere, messageOf, refuse } from '../shared/errors'
import { readIfThere, exists } from '../storage/data-folder'
import { QUIZ_FILES, quizPath } from '../storage/paths'
import { parseQuiz } from './parse'
import type { QuizSource } from './quiz'

/** A quiz's own files, as they are in its folder. */
export interface QuizFiles {
  lesson: string
  values: string | null
  meta: string | null
}

/** Reads `<folder>/lesson.md`, with `written-quiz-values.json` and `meta.json` beside it when
 * present, and checks it as Praxis would. Whether its papers can be printed is known when they are
 * laid out. */
export async function loadQuiz(folder: string, slug: string): Promise<QuizSource> {
  const lesson = await readIfThere(join(folder, QUIZ_FILES.lesson))
  if (lesson === null) throw new Error(`${slug}: the quiz folder has no lesson.md`)
  try {
    return parseQuiz(
      slug,
      lesson,
      await readIfThere(join(folder, QUIZ_FILES.values)),
      await readIfThere(join(folder, QUIZ_FILES.meta)),
    )
  } catch (error) {
    throw new Error(`${slug}: ${messageOf(error)}`, {
      cause: error,
    })
  }
}

/** Every folder in `quizzes/`, links to folders included, each a quiz to load; one that is not a
 * quiz says why when it is loaded. */
export async function listQuizSlugs(data: string): Promise<string[]> {
  try {
    return (await readdir(join(data, 'quizzes'), { withFileTypes: true }))
      .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    if (isNotThere(error)) return []
    throw error
  }
}

/** The quizzes of a folder, each in `quizzes/` by itself: listing them, writing them and taking
 * them away. What is done to a quiz here changes no papers made of it, which are graded by the copy
 * kept with them. */
export async function readQuizFiles(data: string, slug: string): Promise<QuizFiles> {
  const read = (file: string) => readIfThere(join(data, ...quizPath(slug, file)))
  const [lesson, values, meta] = await Promise.all([
    read(QUIZ_FILES.lesson),
    read(QUIZ_FILES.values),
    read(QUIZ_FILES.meta),
  ])
  if (lesson === null && !(await exists(data, ...quizPath(slug)))) {
    return refuse(`there is no quiz ${slug} in the data folder`, 404)
  }
  return { lesson: lesson ?? '', values, meta }
}

export const fingerprintOf = (files: QuizFiles) =>
  createHash('sha256')
    .update(JSON.stringify([files.lesson, files.values, files.meta]))
    .digest('hex')
