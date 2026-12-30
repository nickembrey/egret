import { createHash } from 'node:crypto'
import { readFile, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { unzipSync } from 'fflate'
import { messageOf, refuse } from './shared/errors'
import { sumPoints } from './shared/points'
import { PRINTING_FILES, printingPath, QUIZ_FILES, quizPath } from './storage/paths'
import { forgetQuiz } from './course'
import { claim, place, put, readIfThere, setAside, there } from './folder'
import { formOf, type QuizFiles } from './form'
import { drawValues, materialize, points, titleIn } from './quiz'
import { isNoFile } from './zip'
import { existingPrintings, listQuizSlugs, loadQuiz, type Printing } from './printing'

/** The quizzes of a folder, each in `quizzes/` by itself: listing them, writing them and taking
 * them away. What is done to a quiz here changes no papers made of it, which are graded by the copy
 * kept with them. */
export async function quizFiles(data: string, slug: string): Promise<QuizFiles> {
  const read = (file: string) => readIfThere(join(data, ...quizPath(slug, file)))
  const [lesson, values, meta] = await Promise.all([
    read(QUIZ_FILES.lesson),
    read(QUIZ_FILES.values),
    read(QUIZ_FILES.meta),
  ])
  if (lesson === null && !(await there(data, ...quizPath(slug)))) {
    return refuse(`there is no quiz ${slug} in the data folder`, 404)
  }
  return { lesson: lesson ?? '', values, meta }
}
export const stateOf = (files: QuizFiles) =>
  createHash('sha256')
    .update(JSON.stringify([files.lesson, files.values, files.meta]))
    .digest('hex')

async function writeQuiz(
  data: string,
  slug: string,
  files: QuizFiles,
  before?: QuizFiles,
): Promise<void> {
  for (const key of ['lesson', 'values', 'meta'] as const) {
    const content = files[key]
    if (content === before?.[key]) continue
    if (content !== null) await put(data, content, ...quizPath(slug, QUIZ_FILES[key]))
    else if (before) await unlink(await place(data, ...quizPath(slug, QUIZ_FILES[key])))
  }
}

/** Saves a quiz as edited, if it is still in the state the editor read. It need not be finished:
 * whether papers can be made of it is said when it is listed, shown or printed. */
export async function saveQuiz(
  data: string,
  slug: string,
  state: unknown,
  files: QuizFiles,
): Promise<void> {
  const before = await quizFiles(data, slug)
  if (state !== stateOf(before)) {
    refuse('this quiz has changed since the editor was opened; nothing was saved', 409)
  }
  await writeQuiz(data, slug, files, before)
}

/** A folder's name for a quiz of this title: the title in small letters, digits and dashes. */
const slugFor = (title: string) =>
  title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '') || 'quiz'
/** Adds a quiz in a folder of its own, never over one that is there, and says the folder's name. */
export async function addQuizFiles(
  data: string,
  wanted: string,
  files: QuizFiles,
): Promise<string> {
  const stem = slugFor(wanted)
  let slug = stem
  for (let count = 2; !(await claim(data, ...quizPath(slug))); count++) slug = `${stem}-${count}`
  await writeQuiz(data, slug, files)
  return slug
}
const titled = (title: string, meta: string | null = null) => {
  let was: unknown = {}
  try {
    was = JSON.parse(meta ?? '{}')
  } catch {
    /* A copy's title stands in place of what cannot be read. */
  }
  return `${JSON.stringify({ ...(typeof was === 'object' && was ? was : {}), title }, null, 2)}\n`
}
export const newQuiz = (data: string, title: string) =>
  addQuizFiles(data, title, { lesson: '', values: null, meta: titled(title) })
export async function copyQuiz(data: string, slug: string): Promise<string> {
  const files = await quizFiles(data, slug)
  const listed = (await quizList(data)).find(one => one.slug === slug)!
  const title = `${listed.title} (copy)`
  return addQuizFiles(data, title, { ...files, meta: titled(title, files.meta) })
}
export async function removeQuiz(data: string, slug: string): Promise<void> {
  await quizFiles(data, slug)
  await setAside(data, slug, [quizPath(slug)], () => forgetQuiz(data, slug))
}

/** The most that the quizzes of one zip file may take unpacked. */
const UNPACKED = 20_000_000
/** The quizzes in a zip file: each folder of it that has a lesson.md, with the two files that can
 * stand beside it; and how many other files the zip file has. When it cannot be opened, or holds
 * too much, `wrong` says so and no quiz is given. */
export function quizzesIn(
  zip: Uint8Array,
  name: string,
): { quizzes: { name: string; files: QuizFiles }[]; others: number; wrong?: string } {
  const known = new Set<string>(Object.values(QUIZ_FILES))
  const all: string[] = []
  let size = 0
  let found: Record<string, Uint8Array>
  try {
    found = unzipSync(zip, {
      filter: file => {
        if (isNoFile(file.name)) return false
        all.push(file.name)
        if (!known.has(basename(file.name))) return false
        size += file.originalSize
        return size <= UNPACKED
      },
    })
  } catch {
    return {
      quizzes: [],
      others: 0,
      wrong: 'that zip file cannot be opened: it may be damaged, or locked with a password',
    }
  }
  if (size > UNPACKED) {
    return {
      quizzes: [],
      others: all.length,
      wrong: `the quizzes in that zip file take more than ${UNPACKED / 1e6} MB`,
    }
  }
  const text = (path: string) =>
    Object.hasOwn(found, path) ? new TextDecoder().decode(found[path]) : null
  const lessons = Object.keys(found)
    .filter(path => basename(path) === QUIZ_FILES.lesson)
    .sort()
  const folders = new Set(lessons.map(path => dirname(path)))
  return {
    others: all.filter(path => !folders.has(dirname(path)) || !known.has(basename(path))).length,
    quizzes: lessons.map(path => {
      const folder = dirname(path)
      const at = (file: string) => (folder === '.' ? file : `${folder}/${file}`)
      return {
        name: folder === '.' ? name.replace(/\.zip$/i, '') : basename(folder),
        files: {
          lesson: text(path)!,
          values: text(at(QUIZ_FILES.values)),
          meta: text(at(QUIZ_FILES.meta)),
        },
      }
    }),
  }
}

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

export interface Listed {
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
