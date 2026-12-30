/** Everything the page asks for a course, with what is refused. */
import { files } from './course-files.mjs'
import { quizFiles, quizzes } from './course-quizzes.mjs'

const meeting = (id, title, items = []) => ({ id, title, about: '', items })

export async function recordCourse(egret) {
  await egret.page(async page => {
    await strangers(page)
    await page.open()
    await outline(page)
    await files(page)
    await changes(page)
    await students(page)
    await quizzes(page)
    await quizFiles(page)
    await update(page)
  })
  // A page opened on an earlier run is refused, and what was saved is still there.
  await egret.page(async page => {
    await page.get('/api/course', { 'x-egret': 'earlier' })
    await page.open()
    await page.get('/api/course')
  })
}

/** Requests that are not from Egret's own page. */
async function strangers(page) {
  for (const path of [
    '/',
    '/page.js',
    '/packages/dejavu-fonts-ttf/ttf/DejaVuSans.ttf',
    '/packages/dejavu-fonts-ttf/ttf/None.ttf',
    '/api/run',
  ]) {
    await page.get(path, {})
  }
  await page.get('/api/course', {})
  await page.post('/api/course', {}, {})
  await page.get('/', { host: 'example.org' })
}

const UNITS = [
  {
    id: 'u1',
    title: 'First programs',
    classes: [meeting('c1', 'Printing'), meeting('c2', 'Loops / again: "so"')],
  },
  { id: 'u2', title: 'Later', classes: [] },
]

/** An outline whose one class holds one thing. */
const holding = item => ({
  units: [{ id: 'u1', title: 'x', classes: [meeting('c1', 'x', [item])] }],
})

const REFUSED_OUTLINES = [
  { title: '' },
  { title: 'two\nlines' },
  { units: [...UNITS, UNITS[0]] },
  { sections: [] },
  {
    sections: [
      { id: 'a', name: 'Slides' },
      { id: 'b', name: 'slides' },
    ],
  },
  holding({ id: 'i', section: 'reading', kind: 'link', name: 'x', url: 'javascript:alert(1)' }),
  holding({ id: 'i', section: 'reading', kind: 'file', name: 'x', path: ['..', 'x'], size: 1 }),
]

async function outline(page) {
  await page.get('/api/course')
  const save = async (change, fingerprint) => {
    const { value } = await page.get('/api/course')
    const course = { ...value.course, ...change }
    return page.post('/api/course', { fingerprint: fingerprint ?? value.fingerprint, course })
  }
  await save({ title: 'Programming', units: UNITS })
  await save({ units: UNITS }, 'stale')
  for (const refused of REFUSED_OUTLINES) await save(refused)
  await page.post('/api/course', { fingerprint: '', course: null })
  await page.post('/api/course', { more: 1 })
  await page.ask('POST', '/api/course', Buffer.from('not json'))
}

const LINK = {
  id: 'l1',
  section: 'reading',
  kind: 'link',
  name: 'The for loop',
  url: 'https://en.cppreference.com/w/cpp/language/for',
}

/** Renames, moves and removes things, as the outline's screens do. */
const CHANGES = [
  course => {
    course.units[0].classes[0].items.push(LINK, {
      id: 'q1',
      section: 'quizzes',
      kind: 'quiz',
      quiz: 'plain',
    })
  },
  course => {
    course.units[0].classes[0].items.push({
      id: 'q2',
      section: 'quizzes',
      kind: 'quiz',
      quiz: 'no-such',
    })
  },
  course => {
    course.units[0].classes[1].title = 'While loops'
  },
  course => {
    course.units[0].classes[1].items[0].name = 'Slides, renamed'
  },
  course => {
    course.units[1].classes.push(course.units[0].classes.pop())
  },
  course => {
    course.units[0].classes[0].items.push(course.units[1].classes[0].items.shift())
  },
  course => {
    course.units[1].classes[0].items.splice(0, 2)
  },
  course => {
    course.sections = course.sections.filter(section => section.id !== 'labs')
  },
  course => {
    course.folders.push(
      { id: 'f1', name: 'Loops', quizzes: ['plain', 'arrays'] },
      { id: 'f2', name: 'More', quizzes: ['plain'] },
    )
  },
  course => {
    course.folders.push({ id: 'f1', name: 'Loops', quizzes: ['plain', 'arrays'] })
  },
  course => {
    course.units.pop()
  },
]

/** Each change is made by sending the whole outline back. */
async function changes(page) {
  for (const change of CHANGES) {
    const { value } = await page.get('/api/course')
    change(value.course)
    await page.post('/api/course', { fingerprint: value.fingerprint, course: value.course })
  }
}

async function students(page) {
  const save = async (list, fingerprint) => {
    const { value } = await page.get('/api/students')
    return page.post('/api/students', {
      fingerprint: fingerprint ?? value.fingerprint,
      students: list,
    })
  }
  await save(['Wren Abbott', ' Okafor,\tMina ', '', 'Wren Abbott'])
  await save(['Dev Marlowe'], 'stale')
  for (const wrong of [undefined, 'Dev Marlowe', [5], ['x'.repeat(201)], Array(5001).fill('x')]) {
    await save(wrong)
  }
  await save([])
}

/** What the version screen asks for without going to GitHub. */
async function update(page) {
  await page.get('/api/update')
  await page.post('/api/update/copy', { copy: 'not a copy' })
  await page.post('/api/update/copy', {})
  await page.post('/api/update/switch', { to: 'none' })
  await page.post('/api/update/none')
  for (const path of [
    '/api',
    '/api/none',
    '/none',
    '/files',
    '/files/none',
    '/api/course/none',
    '/api/quizzes/plain/none',
  ]) {
    await page.get(path)
  }
}
