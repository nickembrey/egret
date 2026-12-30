import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rename, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { sampleData } from './support'
import { createPrinting } from '../src/printing/create'
import { serve } from '../src/web/server'

async function started() {
  const data = await sampleData()
  const { server, link } = await serve(data, 0)
  const run = ((await (await fetch(`${link}api/run`)).json()) as { run: string }).run
  const call = async (path: string, method = 'GET', sent?: unknown): Promise<[number, any]> => {
    const response = await fetch(`${link}${path}`, {
      method,
      headers: { 'x-egret': run },
      ...(sent === undefined
        ? {}
        : { body: sent instanceof Uint8Array ? sent : JSON.stringify(sent) }),
    })
    const text = await response.text()
    try {
      return [response.status, JSON.parse(text)]
    } catch {
      return [response.status, text]
    }
  }
  const get = (path: string) => fetch(`${link}${path}`, { headers: { 'x-egret': run } })
  return { data, server, call, get }
}
const bytes = (text: string) => new Uint8Array(Buffer.from(text))
const section = (id: string, name: string) => ({ id, name })

test('a course is built, filled, changed and emptied, and what is removed is set aside with the outline as it was', async () => {
  const { data, server, call, get } = await started()
  try {
    let [, view] = await call('api/course')
    assert.deepEqual(
      [
        view.course.units,
        view.quizzes.map((quiz: { slug: string }) => quiz.slug),
        (await readdir(data)).includes('course.json'),
      ],
      [[], ['sample-quiz'], false],
    )
    const save = async (change: (course: any) => void, state = view.state) => {
      const course = structuredClone(view.course)
      change(course)
      const [status, answer] = await call('api/course', 'POST', { state, course })
      if (status === 200) view = answer
      return [status, answer.error]
    }
    const meeting = (id: string, title: string) => ({ id, title, about: '', items: [] })
    await save(course => {
      course.title = 'Made-up course'
      course.units.push({
        id: 'u1',
        title: 'First',
        classes: [meeting('c1', 'Loops: a/b'), meeting('c2', 'Second')],
      })
    })
    const stale = view.state

    // Files are kept under the class's name, never over one another, and only what can act as no
    // page is shown.
    for (const [name, content] of [
      ['Plan.txt', 'one'],
      ['Plan.txt', 'two'],
      ['course.json', 'mine'],
      ['../../page.html', '<script>1</script>'],
      ['picture.svg', '<svg/>'],
      ['.hidden', 'x'],
    ] as const) {
      const [status, answer] = await call(
        `api/course/files?class=c1&section=reading&name=${encodeURIComponent(name)}`,
        'POST',
        bytes(content),
      )
      assert.equal(status, 200, answer.error)
      view = answer
    }
    assert.deepEqual(
      (await readdir(join(data, 'course', 'Loops a b'))).sort(),
      ['Plan 2.txt', 'Plan.txt', 'course.json', 'hidden', 'page.html', 'picture.svg'].sort(),
    )
    const items = view.course.units[0].classes[0].items as {
      id: string
      name: string
      path: string[]
    }[]
    const types = await Promise.all(
      items.map(async one => (await get(`files/course/${one.id}`)).headers.get('content-type')),
    )
    assert.deepEqual(types, [
      'text/plain; charset=utf-8',
      'text/plain; charset=utf-8',
      'text/plain; charset=utf-8',
      'application/octet-stream',
      'application/octet-stream',
      'application/octet-stream',
    ])
    assert.equal(await (await get(`files/course/${items[1]!.id}`)).text(), 'two')

    // A folder keeps its files at their places, and gives no other file.
    const [, folder] = await call('api/course/folders', 'POST', {
      class: 'c1',
      section: 'labs',
      name: 'Lab 1',
    })
    assert.equal(
      (
        await call(
          `api/course/folders/${folder.id}?path=${encodeURIComponent('in/a.txt')}`,
          'POST',
          bytes('lab'),
        )
      )[0],
      200,
    )
    assert.equal(
      (
        await call(
          `api/course/folders/${folder.id}?path=${encodeURIComponent('../../../out.txt')}`,
          'POST',
          bytes('lab'),
        )
      )[0],
      200,
    )
    ;[, view] = await call('api/course')
    assert.deepEqual(
      view.contents[folder.id].files.map((file: { path: string }) => file.path),
      ['file/file/file/out.txt', 'in/a.txt'],
    )
    assert.equal(await (await get(`files/course/${folder.id}/in/a.txt`)).text(), 'lab')
    for (const path of [
      `files/course/${folder.id}/..%2F..%2F..%2Fcourse.json`,
      `files/course/${folder.id}`,
      `files/course/${items[0]!.id}/x`,
      'files/course/zzz',
    ]) {
      assert.equal((await get(path)).status, 404, path)
    }

    // Only a screen that shows the outline as it is can save it, and a screen can point it at no
    // file, page script or quiz that is not there.
    assert.equal(
      (
        await save(course => {
          course.title = 'Older'
        }, stale)
      )[0],
      409,
    )
    const wrong = async (thing: unknown, reason: RegExp) => {
      const [status, error] = await save(course => {
        course.units[0].classes[1].items.push(thing)
      })
      assert.equal(status, 400)
      assert.match(error, reason)
    }
    await wrong(
      {
        id: 'x1',
        section: 'labs',
        kind: 'file',
        name: 'x',
        path: ['Loops a b', 'Plan.txt'],
        size: 1,
      },
      /added by sending/,
    )
    await wrong(
      { id: 'x1', section: 'labs', kind: 'link', name: 'x', url: 'javascript:alert(1)' },
      /http/,
    )
    await wrong({ id: 'x1', section: 'labs', kind: 'quiz', quiz: 'nothing' }, /no quiz nothing/)
    await save(course => {
      course.units[0].classes[0].items[0].path = ['..', '..']
      course.units[0].classes[0].items[0].name = 'Renamed'
    })
    assert.deepEqual(
      view.course.units[0].classes[0].items[0].path,
      items[0]!.path,
      "where a file is kept is not the screen's to say",
    )

    // A section is one for the whole course; it goes only when nothing is in it.
    assert.match(
      (
        await save(course => {
          course.sections = course.sections.filter((one: { id: string }) => one.id !== 'labs')
        })
      )[1],
      /move what is in it first/,
    )
    assert.deepEqual(
      await save(course => {
        course.sections = [
          section('new', 'Plan'),
          ...course.sections.filter((one: { id: string }) => one.id !== 'handouts'),
        ]
      }),
      [200, undefined],
    )
    assert.match(
      (
        await save(course => {
          course.sections.push(section('other', 'plan'))
        })
      )[1],
      /same name/,
    )

    await save(course => {
      course.units[0].classes[1].items.push(
        { id: 'x2', section: 'quizzes', kind: 'quiz', quiz: 'sample-quiz' },
        {
          id: 'x3',
          section: 'reading',
          kind: 'link',
          name: 'Chapter',
          url: 'https://example.com/5',
        },
      )
    })
    assert.equal(view.course.units[0].classes[1].items.length, 2)
    // A class taken away: its files are in "Removed" with the outline that had them, and nothing
    // else has moved.
    assert.deepEqual(
      await save(course => {
        course.units[0].classes.shift()
      }),
      [200, undefined],
    )
    const [removed] = await readdir(join(data, 'Removed'))
    assert.match(removed!, /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d Loops a b$/)
    assert.deepEqual(
      (await readdir(join(data, 'Removed', removed!))).sort(),
      [
        '2 course.json',
        'Lab 1',
        'Plan 2.txt',
        'Plan.txt',
        'course.json',
        'hidden',
        'page.html',
        'picture.svg',
      ].sort(),
    )
    assert.equal(
      JSON.parse(await readFile(join(data, 'Removed', removed!, 'course.json'), 'utf8')).units[0]
        .classes.length,
      2,
    )
    assert.deepEqual(await readdir(join(data, 'course')), [])
  } finally {
    server.close()
  }
})

test('nothing of a course is written or removed through a link out of the folder', async () => {
  const { data, server, call } = await started()
  try {
    const outside = await mkdtemp(join(tmpdir(), 'egret-outside-'))
    const [, view] = await call('api/course')
    view.course.units.push({
      id: 'u1',
      title: 'First',
      classes: [{ id: 'c1', title: 'One', about: '', items: [] }],
    })
    assert.equal(
      (await call('api/course', 'POST', { state: view.state, course: view.course }))[0],
      200,
    )
    // A class's folder that has become a link: what it leads to is not taken away with the class's
    // file.
    const [, held] = await call(
      'api/course/files?class=c1&section=labs&name=b.txt',
      'POST',
      bytes('mine'),
    )
    await rename(join(data, 'course'), join(data, 'kept'))
    await symlink(outside, join(data, 'course'))
    await mkdir(join(outside, 'One'))
    await writeFile(join(outside, 'One', 'b.txt'), 'theirs')
    held.course.units[0].classes[0].items = []
    assert.match(
      (await call('api/course', 'POST', { state: held.state, course: held.course }))[1].error ?? '',
      /link/,
    )
    assert.match(
      (await call('api/course/files?class=c1&section=labs&name=a.txt', 'POST', bytes('x')))[1]
        .error ?? '',
      /link/,
    )
    assert.deepEqual(
      [await readdir(outside), await readdir(join(outside, 'One'))],
      [['One'], ['b.txt']],
    )
  } finally {
    server.close()
  }
})

test('a quiz is added, written with the form, copied and removed, and papers already made stay as they were', async () => {
  const { data, server, call } = await started()
  try {
    const { code } = await createPrinting(data, {
      title: 'Sample',
      parts: [{ quiz: 'sample-quiz' }],
      copies: 2,
      duplex: false,
    })
    const source = join(data, 'printings', code, 'sources', 'sample-quiz', 'lesson.md')
    const printed = await readFile(source, 'utf8')
    let [, quiz] = await call('api/quizzes/sample-quiz')
    assert.deepEqual(
      [
        quiz.why,
        quiz.form.questions.map((one: { answer: string }) => one.answer),
        quiz.form.values.map((one: { name: string }) => one.name),
      ],
      [
        undefined,
        ['count', '(count - 1) * step', 'floor(dividend / 5)', '1', 'true'],
        ['limit', 'step', 'count', 'dividend'],
      ],
    )
    quiz.form.questions[0].points = '4'
    quiz.form.title = 'Loops again'
    const [status, saved] = await call('api/quizzes/sample-quiz', 'POST', {
      state: quiz.state,
      form: quiz.form,
    })
    assert.deepEqual(
      [status, saved.title, saved.form.questions[0].points],
      [200, 'Loops again', '4'],
      saved.error,
    )
    assert.equal(
      (await call('api/quizzes/sample-quiz', 'POST', { state: quiz.state, form: quiz.form }))[0],
      409,
    )
    assert.equal(await readFile(source, 'utf8'), printed)

    // A new quiz is kept while it is unfinished, and says so; finished, papers can be made of it.
    const [, { slug }] = await call('api/quizzes', 'POST', { title: 'Été à deux' })
    assert.equal(slug, 'ete-a-deux')
    ;[, quiz] = await call(`api/quizzes/${slug}`)
    quiz.form.questions.push({
      id: 'q1',
      kind: 'numeric',
      above: [],
      prompt: 'What is 2 + 3?',
      answer: '',
      tolerance: '0',
      points: '1',
    })
    ;[, quiz] = await call(`api/quizzes/${slug}`, 'POST', { state: quiz.state, form: quiz.form })
    assert.equal(
      (await call(`api/quizzes/${slug}/preview`, 'POST', { form: quiz.form, seed: 1 }))[1].problem,
      'Question 1 has no right answer yet.',
    )
    quiz.form.questions[0].answer = '5'
    await call(`api/quizzes/${slug}`, 'POST', { state: quiz.state, form: quiz.form })
    assert.equal((await call('api/print', 'POST', { quiz: slug, copies: 1 }))[0], 200)

    const [, copy] = await call('api/quizzes', 'POST', { copy: 'sample-quiz' })
    assert.equal(copy.slug, 'loops-again-copy')
    assert.equal((await call('api/quizzes/sample-quiz/remove', 'POST', {}))[0], 200)
    assert.deepEqual((await readdir(join(data, 'quizzes'))).sort(), [
      'ete-a-deux',
      'loops-again-copy',
    ])
    const [, view] = await call('api/course')
    assert.deepEqual(
      view.quizzes.map((one: { title: string; made: { papers: number } | null }) => [
        one.title,
        one.made?.papers ?? 0,
      ]),
      [
        ['Été à deux', 1],
        ['Loops again (copy)', 0],
      ],
    )
    assert.equal((await call(`api/printings/${code}`))[0], 200)

    // A zip file of nothing but quizzes adds them to the class; one with anything else in it is a
    // file like any other.
    view.course.units.push({
      id: 'u1',
      title: 'First',
      classes: [{ id: 'c1', title: 'One', about: '', items: [] }],
    })
    await call('api/course', 'POST', { state: view.state, course: view.course })
    const zip = zipSync({
      'My quiz/lesson.md': bytes(printed),
      'My quiz/written-quiz-values.json': new Uint8Array(
        await readFile(
          join(data, 'printings', code, 'sources', 'sample-quiz', 'written-quiz-values.json'),
        ),
      ),
    })
    await call('api/course/files?class=c1&section=quizzes&name=two.zip', 'POST', zip)
    const [, filled] = await call(
      'api/course/files?class=c1&section=labs&name=plain.zip',
      'POST',
      zipSync({ 'a/lesson.md': bytes(printed), 'a/notes.txt': bytes('x') }),
    )
    assert.deepEqual(
      filled.course.units[0].classes[0].items.map(
        (one: { kind: string; quiz?: string; name?: string }) => [one.kind, one.quiz ?? one.name],
      ),
      [
        ['quiz', 'my-quiz'],
        ['file', 'plain'],
      ],
    )
    for (const path of ['api/quizzes/..%2Fprintings', 'api/quizzes/.%2E', 'api/quizzes/nothing']) {
      assert.equal((await call(path))[0], 404, path)
    }
  } finally {
    server.close()
  }
})
