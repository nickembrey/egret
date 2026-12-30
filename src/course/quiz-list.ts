/** The course's quizzes as its screens show them. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { existingPrintings, type Printing } from '../printing/record'
import { formOf } from '../quiz/editor/same-quiz'
import { listQuizSlugs, loadQuiz, quizFiles, stateOf } from '../quiz/files'
import { titleIn } from '../quiz/parse'
import { points } from '../quiz/quiz'
import { drawValues, materialize } from '../quiz/values'
import { messageOf } from '../shared/errors'
import { sumPoints } from '../shared/points'
import { there } from '../storage/data-folder'
import { PRINTING_FILES, printingPath, QUIZ_FILES, quizPath } from '../storage/paths'

/** What was made of each quiz: its papers, and when the last were made. A printing's record does
 * not change, so each is read once. */
const records = new Map<string, { quizzes: string[]; papers: number; at: string }>()

async function madeOf(data: string): Promise<Map<string, { papers: number; at: string }>> {
  const made = new Map<string, { papers: number; at: string }>()
  for (const code of await existingPrintings(data)) {
    const key = `${data}\n${code}`
    let record = records.get(key)
    if (!record) {
      // One that cannot be read is said among the papers, not here.
      const printing = await readFile(
        join(data, ...printingPath(code, PRINTING_FILES.record)),
        'utf8',
      )
        .then(
          text => JSON.parse(text) as Printing,
          () => null,
        )
        .catch(() => null)
      if (!Array.isArray(printing?.parts) || !Array.isArray(printing.papers)) continue
      record = {
        quizzes: printing.parts.map(part => part.quiz),
        papers: printing.papers.length,
        at: String(printing.createdAt),
      }
      records.set(key, record)
    }
    for (const quiz of record.quizzes) {
      const so = made.get(quiz)
      made.set(quiz, {
        papers: (so?.papers ?? 0) + record.papers,
        at: so && so.at > record.at ? so.at : record.at,
      })
    }
  }
  return made
}

interface Listed {
  slug: string
  title: string
  randomized?: boolean
  questions?: number
  points?: number
  words?: string
  made: { papers: number; at: string } | null
  error?: string
}

/** What was made out of each quiz's files, kept until they change: a list of many quizzes is asked
 * for often. */
const read = new Map<string, { state: string; listed: Omit<Listed, 'made'> }>()

/** Every quiz in the folder. One that cannot be read is listed with the reason; the others still
 * show. */
export async function quizList(data: string): Promise<Listed[]> {
  const made = await madeOf(data)
  return Promise.all(
    (await listQuizSlugs(data)).map(async slug => {
      const was = { made: made.get(slug) ?? null }
      const key = `${data}\n${slug}`
      const state = await quizFiles(data, slug).then(stateOf, () => '')
      const before = read.get(key)
      if (state && before?.state === state) return { ...before.listed, ...was }
      const listed = await listing(data, slug)
      if (state) read.set(key, { state, listed })
      return { ...listed, ...was }
    }),
  )
}

async function listing(data: string, slug: string): Promise<Omit<Listed, 'made'>> {
  try {
    const quiz = await loadQuiz(join(data, ...quizPath(slug)), slug)
    const { questions, body } = materialize(
      quiz,
      drawValues(quiz, () => 0),
    )
    return {
      slug,
      title: quiz.title,
      randomized: quiz.values !== null,
      questions: questions.length,
      points: sumPoints(questions.map(points)),
      words: body,
    }
  } catch (error) {
    const files = await quizFiles(data, slug).catch(() => null)
    const empty =
      files !== null &&
      (await there(data, ...quizPath(slug, QUIZ_FILES.lesson))) &&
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
export async function quizView(data: string, slug: string) {
  const files = await quizFiles(data, slug)
  const made = formOf(slug, files)
  const title = titleIn(files.meta) ?? slug
  return { slug, title, ...files, state: stateOf(files), ...made }
}
