import { basename, dirname } from 'node:path'
import { unzipSync } from 'fflate'
import type { QuizFiles } from '../quiz/files'
import { isNotAFile } from '../shared/zip'
import { QUIZ_FILES } from '../storage/paths'

/** The most that the quizzes of one zip file may take unpacked. */
const MOST_UNPACKED_BYTES = 20_000_000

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
        if (isNotAFile(file.name)) return false
        all.push(file.name)
        if (!known.has(basename(file.name))) return false
        size += file.originalSize
        return size <= MOST_UNPACKED_BYTES
      },
    })
  } catch {
    return {
      quizzes: [],
      others: 0,
      wrong: 'that zip file cannot be opened: it may be damaged, or locked with a password',
    }
  }
  if (size > MOST_UNPACKED_BYTES) {
    return {
      quizzes: [],
      others: all.length,
      wrong: `the quizzes in that zip file take more than ${MOST_UNPACKED_BYTES / 1e6} MB`,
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
