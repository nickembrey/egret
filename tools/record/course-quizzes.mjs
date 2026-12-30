/** Everything the page asks for quizzes: read, tried, written, copied, brought in and removed. */
import { zipOf } from './handed-in.mjs'
import { filesOf, FORMS, QUIZZES, zipOfQuizzes } from './quizzes.mjs'

export async function quizzes(page) {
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
      value: { form, fingerprint, lesson, values, meta },
    } = await page.get(`/api/quizzes/${quiz}`)
    for (const seed of [1, 2]) {
      await page.post(`/api/quizzes/${quiz}/preview`, { lesson, values, meta, seed })
    }
    if (form) await page.post(`/api/quizzes/${quiz}`, { fingerprint, form })
  }
  for (const quiz of ['link', 'uneven', 'circular', 'not-json', 'foreign', 'huge', 'empty']) {
    const { lesson, 'written-quiz-values.json': values = null } = {
      lesson: QUIZZES[quiz][0],
      ...filesOf(QUIZZES[quiz]),
    }
    await page.post(`/api/quizzes/${quiz}/preview`, { lesson, values, meta: null, seed: 1 })
  }
}

export async function quizFiles(page) {
  const {
    value: { slug },
  } = await page.post('/api/quizzes', { title: '  By   form ', class: 'c1', section: 'quizzes' })
  for (const form of Object.values(FORMS)) {
    await page.post(`/api/quizzes/${slug}/preview`, { form, seed: 3 })
    const {
      value: { fingerprint },
    } = await page.get(`/api/quizzes/${slug}`)
    await page.post(`/api/quizzes/${slug}`, { fingerprint, form })
  }
  await page.post(`/api/quizzes/${slug}`, { fingerprint: 'stale', form: FORMS.plain })
  await page.post(`/api/quizzes/${slug}`, { fingerprint: '', form: { title: 'x' } })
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
      zipOfQuizzes([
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
