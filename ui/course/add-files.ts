/** Adds files that were dropped or chosen to a section of a class, or to the list of quizzes. */
import { QUIZ_FILES } from '../../src/storage/paths'
import { type Given, type GivenFile, leftOutInWords } from '../shared/files'
import { send, upload } from '../shared/server'
import { counted } from '../shared/wording'
import type { CourseScreen } from './course-screen'

/** A section of a class, by their ids. */
export interface InClass {
  class: string
  section: string
}

export type TakeFiles = (give: () => Given | Promise<Given>) => Promise<void>

/** Adds what is given to a section of a class, or to the list of quizzes when no class is named. */
export const fileTaker =
  (screen: CourseScreen, to: InClass | null): TakeFiles =>
  give =>
    screen.tell(async () => {
      const { files, leftOut } = await give()
      const said = leftOutInWords(leftOut)
      if (!files.length) throw new Error(said[0] ?? 'There is no file in that.')
      try {
        const { loose, folders } = byFolder(files)
        for (const file of loose) said.push(...(await addFile(to, file)))
        for (const folder of folders) said.push(...(await addFolder(to, folder)))
      } finally {
        await screen.drawAnew()
      }
      if (said.length) throw new Error(said.join('\n'))
    })

/** A folder that was given, with its files by their places in it. */
interface GivenFolder {
  name: string
  files: GivenFile[]
}

function byFolder(files: GivenFile[]): { loose: GivenFile[]; folders: GivenFolder[] } {
  const loose: GivenFile[] = []
  const folders = new Map<string, GivenFolder>()
  for (const given of files) {
    const [top = '', ...inside] = given.name.split('/')
    if (!inside.length) {
      loose.push(given)
      continue
    }
    const folder = folders.get(top) ?? { name: top, files: [] }
    folder.files.push({ name: inside.join('/'), file: given.file })
    folders.set(top, folder)
  }
  return { loose, folders: [...folders.values()] }
}

const passedOver = (count: number, where: string): string[] =>
  count ? [`${counted(count, 'other file', 'other files')} in ${where} passed over.`] : []

/** Adds one file, and gives what is to be said of it. */
async function addFile(to: InClass | null, { name, file }: GivenFile): Promise<string[]> {
  const named = `name=${encodeURIComponent(name)}`
  if (to) {
    await upload(`/api/course/files?class=${to.class}&section=${to.section}&${named}`, file)
    return []
  }
  if (!/\.zip$/i.test(name)) {
    return [
      `${name} is no quiz. A quiz is a folder with a lesson.md in it, or a zip file of one. Put other files in a class.`,
    ]
  }
  const { others } = await upload<{ others: number }>(`/api/quizzes/zip?${named}`, file)
  return passedOver(others, name)
}

/** Adds a folder, and gives what is to be said of it. One that is nothing but quizzes adds the
 * quizzes; another is kept whole in a class. */
async function addFolder(to: InClass | null, folder: GivenFolder): Promise<string[]> {
  const quizzes = quizFoldersIn(folder)
  const others = folder.files.length - quizzes.flatMap(({ files }) => files).length
  if (quizzes.length && (!others || !to)) {
    for (const quiz of quizzes) await addQuiz(to, quiz)
    return passedOver(others, folder.name)
  }
  if (!to) return [`${folder.name} has no quiz in it. A quiz is a folder with a lesson.md in it.`]
  const { id } = await send<{ id: string }>('/api/course/folders', { ...to, name: folder.name })
  for (const { name, file } of folder.files) {
    await upload(`/api/course/folders/${id}?path=${encodeURIComponent(name)}`, file)
  }
  return []
}

/** The quizzes in a folder: itself, or folders in it, each with the files a quiz is made of. */
function quizFoldersIn({ name, files }: GivenFolder): GivenFolder[] {
  const parted = files.map(({ name: path, file }) => {
    const end = path.lastIndexOf('/')
    return { folder: path.slice(0, Math.max(end, 0)), name: path.slice(end + 1), file }
  })
  const quizFiles = parted.filter(one => Object.values<string>(QUIZ_FILES).includes(one.name))
  return quizFiles
    .filter(one => one.name === QUIZ_FILES.lesson)
    .map(({ folder }) => ({
      name: folder.split('/').at(-1) || name,
      files: quizFiles.filter(one => one.folder === folder),
    }))
}

async function addQuiz(to: InClass | null, { name, files }: GivenFolder): Promise<void> {
  const text = async (file: string) =>
    (await files.find(one => one.name === file)?.file.text()) ?? null
  await send('/api/quizzes', {
    title: name,
    lesson: await text(QUIZ_FILES.lesson),
    values: await text(QUIZ_FILES.values),
    meta: await text(QUIZ_FILES.meta),
    ...to,
  })
}
