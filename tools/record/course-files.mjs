/** Files and folders put in a class, and read again. */
import PDFDocument from 'pdfkit'
import { zipOf } from './handed-in.mjs'
import { QUIZZES, zipOfQuizzes } from './quizzes.mjs'

const TEXT = Buffer.from('some text')

/** Names as files come with them: twice the same, some that no folder can hold, and one of a PDF
 * file that is none. */
const NAMES = [
  'notes.txt',
  'notes.txt',
  'evil.html',
  'a:b*?.txt',
  '..',
  '.hidden',
  `${'long'.repeat(80)}.txt`,
  'damaged.pdf',
  'CON',
  'caf\u00e9.md',
]

const PATHS_IN_FOLDER = [
  'src/main.cpp',
  'src/main.cpp',
  'README.md',
  '../out.txt',
  'a//b',
  '/etc/x',
  '.git/config',
  '',
]

export async function files(page) {
  await addFiles(page)
  const folder = await addFolder(page)
  await readFiles(page, folder)
}

async function addFiles(page) {
  const send = (query, content) =>
    page.post(
      `/api/course/files?${new URLSearchParams({ class: 'c2', section: 'slides', ...query })}`,
      content,
    )
  await send({ name: 'For loops.pdf' }, await slides())
  for (const name of NAMES) await send({ name }, TEXT)
  await send(
    { name: 'week.zip' },
    Buffer.from(
      zipOfQuizzes([
        ['week-3', QUIZZES.plain],
        ['week-4', QUIZZES.arrays],
      ]),
    ),
  )
  await send({ name: 'mixed.zip' }, zipOf({ 'q/lesson.md': TEXT, 'other.txt': TEXT }))
  await send({ name: 'x.txt', class: 'none' }, TEXT)
  await send({ name: 'x.txt', section: 'none' }, TEXT)
  await page.post('/api/course/files?class=c2', TEXT)
}

/** Puts a folder in a class, and gives its id. */
async function addFolder(page) {
  const { value: folder } = await page.post('/api/course/folders', {
    class: 'c1',
    section: 'labs',
    name: 'Lab one',
  })
  for (const path of PATHS_IN_FOLDER) {
    await page.post(`/api/course/folders/${folder.id}?${new URLSearchParams({ path })}`, TEXT)
  }
  await page.post('/api/course/folders', { class: 'none', section: 'labs', name: 'x' })
  await page.post('/api/course/folders/none?path=x', TEXT)
  return folder.id
}

async function readFiles(page, folder) {
  const {
    value: { course },
  } = await page.get('/api/course')
  const items = course.units.flatMap(unit => unit.classes).flatMap(one => one.items)
  for (const { id } of items) await page.get(`/files/course/${id}`)
  for (const path of ['src/main.cpp', 'src/none.cpp', 'src', '..%2f..%2fcourse.json', '']) {
    await page.get(`/files/course/${folder}/${path}`)
  }
  await page.get('/files/course/none')
}

async function slides() {
  const pdf = new PDFDocument({ info: { CreationDate: new Date(0) } })
  const parts = []
  pdf.on('data', part => parts.push(part))
  const ended = new Promise(done => pdf.on('end', done))
  pdf.text('one').addPage().text('two').end()
  await ended
  return Buffer.concat(parts)
}
