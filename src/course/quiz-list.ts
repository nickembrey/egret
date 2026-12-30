/** The course's quizzes as its screens show them. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { existingPrintings, type Printing } from '../printing/record'
import { openAsForm } from '../quiz/editor/same-quiz'
import { listQuizSlugs, loadQuiz, quizFingerprint, readQuizFiles } from '../quiz/files'
import { titleIn } from '../quiz/parse'
import { pointsOf } from '../quiz/quiz'
import { materializeSmallest } from '../quiz/values'
import { messageOf } from '../shared/errors'
import { sumPoints } from '../shared/points'
import { exists } from '../storage/data-folder'
import { PRINTING_FILES, printingPath, QUIZ_FILES, quizPath } from '../storage/paths'

/** How many papers were made, and when the last were. */
interface Made {
  papers: number
  at: string
}

/** What each printing made, and of which quizzes. A printing's record does not change, so each is
 * read once. */
const printingsRead = new Map<string, Made & { quizzes: string[] }>()

async function papersMadeOf(data: string): Promise<Map<string, Made>> {
  const made = new Map<string, Made>()
  for (const code of await existingPrintings(data)) {
    const printing = await whatPrintingMade(data, code)
    for (const quiz of printing?.quizzes ?? []) {
      const { papers, at } = printing!
      const before = made.get(quiz) ?? { papers: 0, at }
      made.set(quiz, { papers: before.papers + papers, at: before.at > at ? before.at : at })
    }
  }
  return made
}

/** One that cannot be read is said among the papers, not here. */
async function whatPrintingMade(data: string, code: string) {
  const key = `${data}\n${code}`
  const known = printingsRead.get(key)
  if (known) return known
  let printing: Partial<Printing> | null
  try {
    const path = join(data, ...printingPath(code, PRINTING_FILES.record))
    printing = JSON.parse(await readFile(path, 'utf8')) as Partial<Printing> | null
  } catch {
    return null
  }
  if (!Array.isArray(printing?.parts) || !Array.isArray(printing.papers)) return null
  const made = {
    quizzes: printing.parts.map(part => part.quiz),
    papers: printing.papers.length,
    at: String(printing.createdAt),
  }
  printingsRead.set(key, made)
  return made
}

export interface ListedQuiz {
  slug: string
  title: string
  randomized?: boolean
  questions?: number
  points?: number
  words?: string
  made: Made | null
  error?: string
}

/** What was made out of each quiz's files, kept until they change: a list of many quizzes is asked
 * for often. */
const quizzesRead = new Map<string, { fingerprint: string; listed: Omit<ListedQuiz, 'made'> }>()

/** Every quiz in the folder. One that cannot be read is listed with the reason; the others still
 * show. */
export async function listQuizzes(data: string): Promise<ListedQuiz[]> {
  const made = await papersMadeOf(data)
  return Promise.all(
    (await listQuizSlugs(data)).map(async slug => {
      const was = { made: made.get(slug) ?? null }
      const key = `${data}\n${slug}`
      const fingerprint = await readQuizFiles(data, slug).then(quizFingerprint, () => '')
      const before = quizzesRead.get(key)
      if (fingerprint && before?.fingerprint === fingerprint) return { ...before.listed, ...was }
      const listed = await describeQuiz(data, slug)
      if (fingerprint) quizzesRead.set(key, { fingerprint, listed })
      return { ...listed, ...was }
    }),
  )
}

async function describeQuiz(data: string, slug: string): Promise<Omit<ListedQuiz, 'made'>> {
  try {
    const quiz = await loadQuiz(join(data, ...quizPath(slug)), slug)
    const { questions, body } = materializeSmallest(quiz)
    return {
      slug,
      title: quiz.title,
      randomized: quiz.values !== null,
      questions: questions.length,
      points: sumPoints(questions.map(pointsOf)),
      words: body,
    }
  } catch (error) {
    const files = await readQuizFiles(data, slug).catch(() => null)
    const empty =
      files !== null &&
      (await exists(data, ...quizPath(slug, QUIZ_FILES.lesson))) &&
      !files.lesson.trim()
    return {
      slug,
      title: titleIn(files?.meta ?? null) ?? slug,
      error: empty ? 'It has no questions yet.' : messageOf(error),
    }
  }
}

/** A quiz as the editor opens it: its files as text, and its form when it has one, or why it has
 * none. */
export async function quizForEditor(data: string, slug: string) {
  const files = await readQuizFiles(data, slug)
  const made = openAsForm(slug, files)
  const title = titleIn(files.meta) ?? slug
  return { slug, title, ...files, fingerprint: quizFingerprint(files), ...made }
}

export type QuizForEditor = Awaited<ReturnType<typeof quizForEditor>>
