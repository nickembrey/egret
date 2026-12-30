/** What the screens that keep and write quizzes ask for. */
import { addQuiz } from '../../course/files'
import { previewPaper } from '../../course/preview'
import { quizForEditor } from '../../course/quiz-list'
import { addQuizToStore, copyQuiz, newQuiz, removeQuiz, saveQuiz } from '../../course/quiz-store'
import { quizzesIn } from '../../course/quizzes-in-zip'
import { type QuizForm, quizForm } from '../../quiz/editor/form'
import { requireSameQuestions } from '../../quiz/editor/same-quiz'
import { filesFromForm } from '../../quiz/editor/to-files'
import { type QuizFiles, readQuizFiles } from '../../quiz/files'
import { isSlug } from '../../quiz/parse'
import { readableError, refuse } from '../../shared/errors'
import { QUIZ_FILES } from '../../storage/paths'
import { type Asked, inQuery, sentOnly, textOfAtMost } from '../asked'
import { answerChange } from '../change'
import { answerJson, LARGEST_UPLOAD } from '../http'

type Sent = Record<string, unknown>

/** Adds a quiz: a new one, a copy, or one sent as its files; to a class too when one is named. */
export async function add(asked: Asked) {
  const { data } = asked
  const sent = await sentOnly(
    asked,
    'title',
    'copy',
    'lesson',
    'values',
    'meta',
    'class',
    'section',
  )
  return answerChange(async () => {
    const slug = await addQuizSent(data, sent)
    if (sent.class !== undefined) {
      const to = textOfAtMost(24, sent.class, 'the class')
      await addQuiz(data, to, textOfAtMost(24, sent.section, 'the section'), slug)
    }
    return { slug }
  })
}

async function addQuizSent(data: string, sent: Sent): Promise<string> {
  if (sent.copy !== undefined) {
    if (!isSlug(sent.copy)) return refuse('name the quiz to copy by its folder')
    return copyQuiz(data, sent.copy)
  }
  const title = textOfAtMost(200, sent.title, 'the title')
  if (sent.lesson !== undefined) return addQuizToStore(data, title, textFiles(sent))
  return newQuiz(data, title.replace(/\s+/g, ' ').trim() || 'New quiz')
}

export async function addFromZip(asked: Asked) {
  const { data, request } = asked
  const name = inQuery(asked, 'name')
  const { quizzes, others, wrong } = quizzesIn(await request.body(LARGEST_UPLOAD), name)
  if (wrong) refuse(wrong)
  if (!quizzes.length) {
    refuse('there is no quiz in that zip file: a quiz is a folder with a lesson.md in it')
  }
  return answerChange(async () => {
    const slugs: string[] = []
    for (const quiz of quizzes) slugs.push(await addQuizToStore(data, quiz.name, quiz.files))
    return { slugs, others }
  })
}

export const show = async ({ data, parts }: Asked) =>
  answerJson(await quizForEditor(data, parts.quiz!))

export async function save(asked: Asked) {
  const { data, parts } = asked
  const quiz = parts.quiz!
  const sent = await sentOnly(asked, 'fingerprint', 'form', 'lesson', 'values', 'meta')
  return answerChange(async () => {
    await saveQuiz(data, quiz, sent.fingerprint, (await sentFiles(data, quiz, sent)).files)
    return quizForEditor(data, quiz)
  })
}

export async function preview(asked: Asked) {
  const { data, parts } = asked
  const quiz = parts.quiz!
  const sent = await sentOnly(asked, 'form', 'lesson', 'values', 'meta', 'seed')
  const { files, form } = await sentFiles(data, quiz, sent)
  const seed = typeof sent.seed === 'number' ? sent.seed : 0
  return answerJson(await previewPaper(quiz, files, seed, form))
}

export async function remove(asked: Asked) {
  await sentOnly(asked)
  return answerChange(async () => {
    await removeQuiz(asked.data, asked.parts.quiz!)
    return {}
  })
}

/** A quiz's files as the editor sends them: as its form, or as its text. */
async function sentFiles(
  data: string,
  quiz: string,
  sent: Sent,
): Promise<{ files: QuizFiles; form: QuizForm | null }> {
  if (sent.form === undefined) return { files: textFiles(sent), form: null }
  try {
    const form = quizForm.parse(sent.form)
    const files = filesFromForm(quiz, form, await readQuizFiles(data, quiz))
    requireSameQuestions(quiz, form, files)
    return { files, form }
  } catch (error) {
    throw readableError(error)
  }
}

function textFiles(sent: Sent): QuizFiles {
  const optional = (value: unknown, what: string) =>
    value === null || value === undefined ? null : textOfAtMost(1_000_000, value, what)
  return {
    lesson: textOfAtMost(1_000_000, sent.lesson, 'the quiz').replace(/\r\n?/g, '\n'),
    values: optional(sent.values, 'the values'),
    meta: optional(sent.meta, QUIZ_FILES.meta),
  }
}
