/** Everything the page asks for a course and its quizzes, with what is refused. */
import PDFDocument from 'pdfkit'
import { filesOf, FORMS, QUIZZES } from './quizzes.mjs'
import { zipOf } from './handed-in.mjs'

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
    '/designer.js',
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

async function outline(page) {
  await page.get('/api/course')
  const save = async (change, state) => {
    const {
      value: { course, state: now },
    } = await page.get('/api/course')
    return page.post('/api/course', { state: state ?? now, course: { ...course, ...change } })
  }
  const units = [
    {
      id: 'u1',
      title: 'First programs',
      classes: [meeting('c1', 'Printing'), meeting('c2', 'Loops / again: "so"')],
    },
    { id: 'u2', title: 'Later', classes: [] },
  ]
  await save({ title: 'Programming', units })
  await save({ units }, 'stale')
  await save({ title: '' })
  await save({ title: 'two\nlines' })
  await save({ units: [...units, units[0]] })
  await save({ sections: [] })
  await save({
    sections: [
      { id: 'a', name: 'Slides' },
      { id: 'b', name: 'slides' },
    ],
  })
  await save({
    units: [
      {
        id: 'u1',
        title: 'x',
        classes: [
          meeting('c1', 'x', [
            { id: 'i', section: 'reading', kind: 'link', name: 'x', url: 'javascript:alert(1)' },
          ]),
        ],
      },
    ],
  })
  await save({
    units: [
      {
        id: 'u1',
        title: 'x',
        classes: [
          meeting('c1', 'x', [
            { id: 'i', section: 'reading', kind: 'file', name: 'x', path: ['..', 'x'], size: 1 },
          ]),
        ],
      },
    ],
  })
  await page.post('/api/course', { state: '', course: null })
  await page.post('/api/course', { more: 1 })
  await page.ask('POST', '/api/course', Buffer.from('not json'))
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

const zipped = quizzes =>
  zipOf(
    Object.fromEntries(
      quizzes.flatMap(([folder, quiz]) =>
        Object.entries(filesOf(quiz)).map(([file, text]) => [
          `${folder}/${file}`,
          Buffer.from(text),
        ]),
      ),
    ),
  )

async function files(page) {
  const send = (query, content) =>
    page.post(
      `/api/course/files?${new URLSearchParams({ class: 'c2', section: 'slides', ...query })}`,
      content,
    )
  const text = Buffer.from('some text')
  await send({ name: 'For loops.pdf' }, await slides())
  for (const name of [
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
  ]) {
    await send({ name }, text)
  }
  await send(
    { name: 'week.zip' },
    Buffer.from(
      zipped([
        ['week-3', QUIZZES.plain],
        ['week-4', QUIZZES.arrays],
      ]),
    ),
  )
  await send({ name: 'mixed.zip' }, zipOf({ 'q/lesson.md': text, 'other.txt': text }))
  await send({ name: 'x.txt', class: 'none' }, text)
  await send({ name: 'x.txt', section: 'none' }, text)
  await page.post('/api/course/files?class=c2', text)
  const { value: folder } = await page.post('/api/course/folders', {
    class: 'c1',
    section: 'labs',
    name: 'Lab one',
  })
  const into = path =>
    page.post(`/api/course/folders/${folder.id}?${new URLSearchParams({ path })}`, text)
  for (const path of [
    'src/main.cpp',
    'src/main.cpp',
    'README.md',
    '../out.txt',
    'a//b',
    '/etc/x',
    '.git/config',
    '',
  ]) {
    await into(path)
  }
  await page.post('/api/course/folders', { class: 'none', section: 'labs', name: 'x' })
  await page.post('/api/course/folders/none?path=x', text)
  const {
    value: { course },
  } = await page.get('/api/course')
  const items = course.units.flatMap(unit => unit.classes).flatMap(one => one.items)
  for (const { id } of items) await page.get(`/files/course/${id}`)
  for (const path of ['src/main.cpp', 'src/none.cpp', 'src', '..%2f..%2fcourse.json', '']) {
    await page.get(`/files/course/${folder.id}/${path}`)
  }
  await page.get('/files/course/none')
}

/** Renames, moves and removes things, as the outline's screens do: by sending the whole outline
 * back. */
async function changes(page) {
  const change = async work => {
    const {
      value: { course, state },
    } = await page.get('/api/course')
    work(course)
    await page.post('/api/course', { state, course })
  }
  const link = {
    id: 'l1',
    section: 'reading',
    kind: 'link',
    name: 'The for loop',
    url: 'https://en.cppreference.com/w/cpp/language/for',
  }
  await change(course => {
    course.units[0].classes[0].items.push(link, {
      id: 'q1',
      section: 'quizzes',
      kind: 'quiz',
      quiz: 'plain',
    })
  })
  await change(course => {
    course.units[0].classes[0].items.push({
      id: 'q2',
      section: 'quizzes',
      kind: 'quiz',
      quiz: 'no-such',
    })
  })
  await change(course => {
    course.units[0].classes[1].title = 'While loops'
  })
  await change(course => {
    course.units[0].classes[1].items[0].name = 'Slides, renamed'
  })
  await change(course => {
    course.units[1].classes.push(course.units[0].classes.pop())
  })
  await change(course => {
    course.units[0].classes[0].items.push(course.units[1].classes[0].items.shift())
  })
  await change(course => {
    course.units[1].classes[0].items.splice(0, 2)
  })
  await change(course => {
    course.sections = course.sections.filter(section => section.id !== 'labs')
  })
  await change(course => {
    course.folders.push(
      { id: 'f1', name: 'Loops', quizzes: ['plain', 'arrays'] },
      { id: 'f2', name: 'More', quizzes: ['plain'] },
    )
  })
  await change(course => {
    course.folders.push({ id: 'f1', name: 'Loops', quizzes: ['plain', 'arrays'] })
  })
  await change(course => {
    course.units.pop()
  })
}

async function students(page) {
  const save = async (list, state) => {
    const { value } = await page.get('/api/students')
    return page.post('/api/students', { state: state ?? value.state, students: list })
  }
  await save(['Wren Abbott', ' Okafor,\tMina ', '', 'Wren Abbott'])
  await save(['Dev Marlowe'], 'stale')
  for (const wrong of [undefined, 'Dev Marlowe', [5], ['x'.repeat(201)], Array(5001).fill('x')]) {
    await save(wrong)
  }
  await save([])
}

async function quizzes(page) {
  for (const quiz of [
    ...Object.keys(QUIZZES),
    'sample-quiz',
    'nowhere',
    '..%2fquizzes',
    '.hidden',
  ]) {
    await page.get(`/api/quizzes/${quiz}`)
  }
  // A quiz that has a form is sent back as it was read, which must change none of its files.
  for (const quiz of ['sample-quiz', 'everything', 'arrays', 'plain', 'fenced', 'symbols']) {
    const {
      value: { form, state, lesson, values, meta },
    } = await page.get(`/api/quizzes/${quiz}`)
    for (const seed of [1, 2]) {
      await page.post(`/api/quizzes/${quiz}/preview`, { lesson, values, meta, seed })
    }
    if (form) await page.post(`/api/quizzes/${quiz}`, { state, form })
  }
  for (const quiz of ['link', 'uneven', 'circular', 'not-json', 'foreign', 'huge', 'empty']) {
    const { lesson, 'written-quiz-values.json': values = null } = {
      lesson: QUIZZES[quiz][0],
      ...filesOf(QUIZZES[quiz]),
    }
    await page.post(`/api/quizzes/${quiz}/preview`, { lesson, values, meta: null, seed: 1 })
  }
}

async function quizFiles(page) {
  const {
    value: { slug },
  } = await page.post('/api/quizzes', { title: '  By   form ', class: 'c1', section: 'quizzes' })
  for (const form of Object.values(FORMS)) {
    await page.post(`/api/quizzes/${slug}/preview`, { form, seed: 3 })
    const {
      value: { state },
    } = await page.get(`/api/quizzes/${slug}`)
    await page.post(`/api/quizzes/${slug}`, { state, form })
  }
  await page.post(`/api/quizzes/${slug}`, { state: 'stale', form: FORMS.plain })
  await page.post(`/api/quizzes/${slug}`, { state: '', form: { title: 'x' } })
  await page.post(`/api/quizzes/${slug}/preview`, { form: FORMS.plain, more: 1 })
  await page.post('/api/quizzes', { copy: 'arrays' })
  await page.post('/api/quizzes', { copy: 'arrays' })
  await page.post('/api/quizzes', { copy: 'nowhere' })
  await page.post('/api/quizzes', {
    title: '\u00c9t\u00e9 & more',
    lesson: QUIZZES.plain[0],
    values: null,
    meta: null,
  })
  await page.post('/api/quizzes', { title: 5 })
  await page.post(
    '/api/quizzes/zip?name=both.zip',
    Buffer.from(
      zipped([
        ['one', QUIZZES.plain],
        ['deep/two', QUIZZES.arrays],
      ]),
    ),
  )
  await page.post('/api/quizzes/zip?name=none.zip', zipOf({ 'other.txt': Buffer.from('x') }))
  await page.post('/api/quizzes/zip?name=bad.zip', Buffer.from('not a zip'))
  await page.post('/api/quizzes/plain/remove')
  await page.post('/api/quizzes/plain/remove')
  await page.get('/api/course')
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
