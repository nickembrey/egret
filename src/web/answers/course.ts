/** What the course's and the students' screens ask for. */
import {
  addFile,
  addFileToFolder,
  addFolder,
  addQuiz,
  describeFiles,
  readCourseFile,
} from '../../course/files'
import { loadCourse } from '../../course/outline'
import { saveCourse } from '../../course/save-course'
import { listQuizzes } from '../../course/quiz-list'
import { addQuizToStore } from '../../course/quiz-store'
import { quizzesIn } from '../../course/quizzes-in-zip'
import { loadRoster, rosterForScreen, saveRoster } from '../../names/roster'
import { type Asked, inQuery, sentOnly, textOfAtMost } from '../asked'
import { answerChange } from '../change'
import { answerJson, LARGEST_UPLOAD } from '../http'

/** The whole course as its screens show it, with the fingerprint of its outline. */
async function courseForScreen(data: string) {
  const { course, fingerprint } = await loadCourse(data)
  return {
    data,
    course,
    fingerprint,
    contents: await describeFiles(data, course),
    quizzes: await listQuizzes(data),
    students: (await loadRoster(data)).length,
  }
}

export type CourseForScreen = Awaited<ReturnType<typeof courseForScreen>>

export const showCourse = async ({ data }: Asked) => answerJson(await courseForScreen(data))

export async function saveOutline(asked: Asked) {
  const { data } = asked
  const { fingerprint, course } = await sentOnly(asked, 'fingerprint', 'course')
  return answerChange(async () => {
    await saveCourse(data, fingerprint, course)
    return courseForScreen(data)
  })
}

/** Adds a file to a class. A zip file of quizzes and nothing else adds the quizzes; any other file
 * is kept as it is. */
export async function addToClass(asked: Asked) {
  const { data, request } = asked
  const to = inQuery(asked, 'class')
  const section = inQuery(asked, 'section')
  const name = inQuery(asked, 'name')
  const content = await request.body(LARGEST_UPLOAD)
  return answerChange(async () => {
    const inZip = /\.zip$/i.test(name) ? quizzesIn(content, name) : null
    if (inZip?.quizzes.length && !inZip.others) {
      for (const quiz of inZip.quizzes) {
        await addQuiz(data, to, section, await addQuizToStore(data, quiz.name, quiz.files))
      }
    } else {
      await addFile(data, to, section, name, content)
    }
    return courseForScreen(data)
  })
}

/** Adds an empty folder to a class, and answers with what stands for it. */
export async function addFolderToClass(asked: Asked) {
  const sent = await sentOnly(asked, 'class', 'section', 'name')
  return answerChange(() =>
    addFolder(
      asked.data,
      textOfAtMost(24, sent.class, 'the class'),
      textOfAtMost(24, sent.section, 'the section'),
      textOfAtMost(1_000, sent.name, 'the name'),
    ),
  )
}

export async function addToFolder(asked: Asked) {
  const { data, request, parts } = asked
  const path = inQuery(asked, 'path')
  const content = await request.body(LARGEST_UPLOAD)
  return answerChange(async () => {
    await addFileToFolder(data, parts.folder!, path, content)
    return {}
  })
}

export const showFile = ({ data, parts, rest }: Asked) => readCourseFile(data, parts.id!, rest)

export const showStudents = async ({ data }: Asked) => answerJson(await rosterForScreen(data))

export async function saveStudents(asked: Asked) {
  const { data } = asked
  const { fingerprint, students } = await sentOnly(asked, 'fingerprint', 'students')
  return answerChange(async () => {
    await saveRoster(data, fingerprint, students)
    return rosterForScreen(data)
  })
}
