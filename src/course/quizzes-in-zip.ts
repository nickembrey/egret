/** Finds the quizzes in a zip file. */
import { basename, dirname } from 'node:path'
import { unzipSync } from 'fflate'
import type { QuizFiles } from '../quiz/files'
import { isNotAFile } from '../shared/zip'
import { QUIZ_FILES } from '../storage/paths'

/** The most that the quizzes of one zip file may take unpacked. */
const MOST_UNPACKED_BYTES = 20_000_000

interface FoundQuizzes {
  quizzes: { name: string; files: QuizFiles }[]
  /** How many other files the zip file has. */
  others: number
  /** Why no quiz is given, when the zip file cannot be opened or holds too much. */
  wrong?: string
}

const NAMES = new Set<string>(Object.values(QUIZ_FILES))

/** The quizzes in a zip file: each folder of it that has a lesson.md, with the two files that can
 * stand beside it. */
export function quizzesIn(zip: Uint8Array, name: string): FoundQuizzes {
  const { all, unpacked, size } = unpackQuizFiles(zip)
  if (!unpacked) {
    const wrong = 'that zip file cannot be opened: it may be damaged, or locked with a password'
    return { quizzes: [], others: 0, wrong }
  }
  if (size > MOST_UNPACKED_BYTES) {
    const wrong = `the quizzes in that zip file take more than ${MOST_UNPACKED_BYTES / 1e6} MB`
    return { quizzes: [], others: all.length, wrong }
  }
  const lessons = Object.keys(unpacked)
    .filter(path => basename(path) === QUIZ_FILES.lesson)
    .sort()
  const folders = lessons.map(path => dirname(path))
  const isOfQuiz = (path: string) => folders.includes(dirname(path)) && NAMES.has(basename(path))
  return {
    others: all.filter(path => !isOfQuiz(path)).length,
    quizzes: folders.map(folder => ({
      name: folder === '.' ? name.replace(/\.zip$/i, '') : basename(folder),
      files: quizFilesIn(unpacked, folder),
    })),
  }
}

/** The names of all the files in a zip file, and those that a quiz is made of unpacked: null when
 * it cannot be opened. */
function unpackQuizFiles(zip: Uint8Array) {
  const all: string[] = []
  let size = 0
  let unpacked: Record<string, Uint8Array> | null = null
  try {
    unpacked = unzipSync(zip, {
      filter: file => {
        if (isNotAFile(file.name)) return false
        all.push(file.name)
        if (!NAMES.has(basename(file.name))) return false
        size += file.originalSize
        return size <= MOST_UNPACKED_BYTES
      },
    })
  } catch {
    /* Null says so. */
  }
  return { all, unpacked, size }
}

function quizFilesIn(unpacked: Record<string, Uint8Array>, folder: string): QuizFiles {
  const text = (file: string) => {
    const path = folder === '.' ? file : `${folder}/${file}`
    return Object.hasOwn(unpacked, path) ? new TextDecoder().decode(unpacked[path]) : null
  }
  return {
    lesson: text(QUIZ_FILES.lesson)!,
    values: text(QUIZ_FILES.values),
    meta: text(QUIZ_FILES.meta),
  }
}
