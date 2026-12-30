/** The course's quizzes: writing them, copying them and taking them away. What is done to a quiz
 * here changes no papers made of it, which are graded by the copy kept with them. */
import { unlink } from 'node:fs/promises'
import { type QuizFiles, readQuizFiles, quizFingerprint } from '../quiz/files'
import { refuse } from '../shared/errors'
import { makeNewFolder, safePath, writeWhole } from '../storage/data-folder'
import { QUIZ_FILES, quizPath } from '../storage/paths'
import { moveToRemoved } from '../storage/removed'
import { removeQuizFromCourse } from './outline'
import { listQuizzes } from './quiz-list'

async function writeQuiz(
  data: string,
  slug: string,
  files: QuizFiles,
  before?: QuizFiles,
): Promise<void> {
  for (const key of ['lesson', 'values', 'meta'] as const) {
    const content = files[key]
    if (content === before?.[key]) continue
    if (content !== null) await writeWhole(data, content, ...quizPath(slug, QUIZ_FILES[key]))
    else if (before) await unlink(await safePath(data, ...quizPath(slug, QUIZ_FILES[key])))
  }
}

/** Saves a quiz as edited, if its files are still as the editor read them. It need not be finished:
 * whether papers can be made of it is said when it is listed, shown or printed. */
export async function saveQuiz(
  data: string,
  slug: string,
  fingerprint: unknown,
  files: QuizFiles,
): Promise<void> {
  const before = await readQuizFiles(data, slug)
  if (fingerprint !== quizFingerprint(before)) {
    refuse('this quiz has changed since the editor was opened; nothing was saved', 409)
  }
  await writeQuiz(data, slug, files, before)
}

/** A folder's name for a quiz of this title: the title in small letters, digits and dashes. */
const slugFrom = (title: string) =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '') || 'quiz'

/** Adds a quiz in a folder of its own, never over one that is there, and says the folder's name. */
export async function addQuizToStore(
  data: string,
  wanted: string,
  files: QuizFiles,
): Promise<string> {
  const stem = slugFrom(wanted)
  let slug = stem
  for (let count = 2; !(await makeNewFolder(data, ...quizPath(slug))); count++) {
    slug = `${stem}-${count}`
  }
  await writeQuiz(data, slug, files)
  return slug
}

const metaWithTitle = (title: string, meta: string | null = null) => {
  let was: unknown = {}
  try {
    was = JSON.parse(meta ?? '{}')
  } catch {
    /* A copy's title stands in place of what cannot be read. */
  }
  return `${JSON.stringify({ ...(typeof was === 'object' && was ? was : {}), title }, null, 2)}\n`
}

export const newQuiz = (data: string, title: string) =>
  addQuizToStore(data, title, { lesson: '', values: null, meta: metaWithTitle(title) })

export async function copyQuiz(data: string, slug: string): Promise<string> {
  const files = await readQuizFiles(data, slug)
  const listed = (await listQuizzes(data)).find(one => one.slug === slug)!
  const title = `${listed.title} (copy)`
  return addQuizToStore(data, title, { ...files, meta: metaWithTitle(title, files.meta) })
}

export async function removeQuiz(data: string, slug: string): Promise<void> {
  await readQuizFiles(data, slug)
  await moveToRemoved(data, slug, [quizPath(slug)], () => removeQuizFromCourse(data, slug))
}
