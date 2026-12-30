import {
  addFile,
  addFolder,
  addFileToFolder,
  addQuiz,
  describeFiles,
  readCourseFile,
} from '../course/files'
import { loadCourse, saveCourse } from '../course/outline'
import { previewPaper } from '../course/preview'
import { listQuizzes, quizForEditor } from '../course/quiz-list'
import { addQuizToStore, copyQuiz, newQuiz, removeQuiz, saveQuiz } from '../course/quiz-store'
import { quizzesIn } from '../course/quizzes-in-zip'
import { loadRoster, rosterForScreen, saveRoster } from '../names/roster'
import { quizForm } from '../quiz/editor/form'
import { requireSameQuestions } from '../quiz/editor/same-quiz'
import { filesFromForm } from '../quiz/editor/to-files'
import { type QuizFiles, readQuizFiles } from '../quiz/files'
import { isSlug } from '../quiz/parse'
import { readableError, refuse } from '../shared/errors'
import { QUIZ_FILES } from '../storage/paths'
import { oneChangeAtATime } from './change'
import { type PageAnswer, type PageRequest, jsonBody, answerJson, LARGEST_UPLOAD } from './http'

/** The whole course as its screens show it, with the state that stands for its outline. */
async function courseView(data: string) {
  const { course, state } = await loadCourse(data)
  return {
    data,
    course,
    state,
    contents: await describeFiles(data, course),
    quizzes: await listQuizzes(data),
    students: (await loadRoster(data)).length,
  }
}

const text = (value: unknown, what: string, most: number): string =>
  typeof value === 'string' && value.length <= most
    ? value
    : refuse(`${what} is text of at most ${most} characters`)

const optional = (value: unknown, what: string): string | null =>
  value === null || value === undefined ? null : text(value, what, 1_000_000)

const only = (sent: Record<string, unknown>, ...known: string[]) => {
  if (Object.keys(sent).some(key => !known.includes(key))) {
    refuse('that request says more than Egret takes')
  }
}

/** A quiz's files as the editor sends them: its form, or its text. */
async function sentFiles(
  data: string,
  slug: string,
  sent: Record<string, unknown>,
): Promise<{ files: QuizFiles; form: ReturnType<typeof quizForm.parse> | null }> {
  if (sent.form === undefined) {
    return {
      files: {
        lesson: text(sent.lesson, 'the quiz', 1_000_000).replace(/\r\n?/g, '\n'),
        values: optional(sent.values, 'the values'),
        meta: optional(sent.meta, QUIZ_FILES.meta),
      },
      form: null,
    }
  }
  try {
    const form = quizForm.parse(sent.form)
    const files = filesFromForm(slug, form, await readQuizFiles(data, slug))
    requireSameQuestions(slug, form, files)
    return { files, form }
  } catch (error) {
    throw readableError(error)
  }
}

/** What the course's, the students' and the quizzes' screens ask for; null for what is none of
 * theirs. */
export async function courseRoute(
  data: string,
  path: string[],
  request: PageRequest,
  url: URL,
): Promise<PageAnswer | null> {
  const { method } = request
  const [first, about, which, what] = path
  const post = method === 'POST'
  if (first === 'files' && about === 'course' && which && method === 'GET') {
    return readCourseFile(data, which, path.slice(3))
  }
  if (first !== 'api') return null
  const asked = (key: string) => url.searchParams.get(key) ?? refuse(`say the ${key}`)
  if (about === 'course') {
    if (path.length === 2 && method === 'GET') return answerJson(await courseView(data))
    if (path.length === 2 && post) {
      const sent = await jsonBody(request)
      only(sent, 'state', 'course')
      return answerJson(
        await oneChangeAtATime(async () => {
          await saveCourse(data, sent.state, sent.course)
          return courseView(data)
        }),
      )
    }
    // A file for a class. A zip file of quizzes and nothing else adds the quizzes; any other file
    // is kept as it is.
    if (which === 'files' && path.length === 3 && post) {
      const to = asked('class')
      const section = asked('section')
      const name = asked('name')
      const content = await request.body(LARGEST_UPLOAD)
      return answerJson(
        await oneChangeAtATime(async () => {
          const { quizzes: found, others } = /\.zip$/i.test(name)
            ? quizzesIn(content, name)
            : { quizzes: [], others: 0 }
          if (found.length && !others) {
            for (const one of found) {
              await addQuiz(data, to, section, await addQuizToStore(data, one.name, one.files))
            }
          } else {
            await addFile(data, to, section, name, content)
          }
          return courseView(data)
        }),
      )
    }
    if (which === 'folders' && path.length === 3 && post) {
      const sent = await jsonBody(request)
      only(sent, 'class', 'section', 'name')
      return answerJson(
        await oneChangeAtATime(() =>
          addFolder(
            data,
            text(sent.class, 'the class', 24),
            text(sent.section, 'the section', 24),
            text(sent.name, 'the name', 1_000),
          ),
        ),
      )
    }
    if (which === 'folders' && what && path.length === 4 && post) {
      const place = asked('path')
      const content = await request.body(LARGEST_UPLOAD)
      return answerJson(
        await oneChangeAtATime(async () => {
          await addFileToFolder(data, what, place, content)
          return {}
        }),
      )
    }
    return null
  }
  if (about === 'students' && path.length === 2) {
    if (method === 'GET') return answerJson(await rosterForScreen(data))
    if (!post) return null
    const sent = await jsonBody(request)
    only(sent, 'state', 'students')
    return answerJson(
      await oneChangeAtATime(async () => {
        await saveRoster(data, sent.state, sent.students)
        return rosterForScreen(data)
      }),
    )
  }
  if (about === 'quizzes') {
    // Adds a quiz: a new one, a copy, or one sent as its files; to a class too when one is named.
    if (path.length === 2 && post) {
      const sent = await jsonBody(request)
      only(sent, 'title', 'copy', 'lesson', 'values', 'meta', 'class', 'section')
      return answerJson(
        await oneChangeAtATime(async () => {
          const slug =
            sent.copy !== undefined
              ? await copyQuiz(
                  data,
                  isSlug(sent.copy) ? sent.copy : refuse('name the quiz to copy by its folder'),
                )
              : sent.lesson !== undefined
                ? await addQuizToStore(
                    data,
                    text(sent.title, 'the title', 200),
                    (await sentFiles(data, '', sent)).files,
                  )
                : await newQuiz(
                    data,
                    text(sent.title, 'the title', 200).replace(/\s+/g, ' ').trim() || 'New quiz',
                  )
          if (sent.class !== undefined) {
            await addQuiz(
              data,
              text(sent.class, 'the class', 24),
              text(sent.section, 'the section', 24),
              slug,
            )
          }
          return { slug }
        }),
      )
    }
    if (which === 'zip' && path.length === 3 && post) {
      const name = asked('name')
      const content = await request.body(LARGEST_UPLOAD)
      const { quizzes: found, others, wrong } = quizzesIn(content, name)
      if (wrong) refuse(wrong)
      if (!found.length) {
        refuse('there is no quiz in that zip file: a quiz is a folder with a lesson.md in it')
      }
      return answerJson(
        await oneChangeAtATime(async () => {
          const slugs: string[] = []
          for (const one of found) slugs.push(await addQuizToStore(data, one.name, one.files))
          return { slugs, others }
        }),
      )
    }
    if (!which || path.length < 3) return null
    if (which.includes('/') || which.includes('\\') || which.startsWith('.')) {
      return refuse('not found', 404)
    }
    if (path.length === 3 && method === 'GET') return answerJson(await quizForEditor(data, which))
    if (path.length === 3 && post) {
      const sent = await jsonBody(request)
      only(sent, 'state', 'form', 'lesson', 'values', 'meta')
      return answerJson(
        await oneChangeAtATime(async () => {
          await saveQuiz(data, which, sent.state, (await sentFiles(data, which, sent)).files)
          return quizForEditor(data, which)
        }),
      )
    }
    if (what === 'preview' && path.length === 4 && post) {
      const sent = await jsonBody(request)
      only(sent, 'form', 'lesson', 'values', 'meta', 'seed')
      const { files, form } = await sentFiles(data, which, sent)
      return answerJson(
        await previewPaper(which, files, typeof sent.seed === 'number' ? sent.seed : 0, form),
      )
    }
    if (what === 'remove' && path.length === 4 && post) {
      only(await jsonBody(request))
      return answerJson(
        await oneChangeAtATime(async () => {
          await removeQuiz(data, which)
          return {}
        }),
      )
    }
  }
  return null
}
