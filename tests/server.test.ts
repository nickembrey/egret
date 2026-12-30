import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { zipSync } from 'fflate'
import { readFiles } from '../src/commands'
import { printingFolder } from '../src/printing'
import { changeResults, paperRecord } from '../src/results'
import { hostsOn, serve } from '../src/server'
import { pngOf } from '../src/scan'
import { pagesOf, sampleData } from './support'

// The page's server is tested over this computer's own loopback address, which is the only one it
// listens on. Papers are Egret's own unmarked prints. The page itself is looked at in a browser,
// not here.

/** A server on a fresh data folder, and `call`: a request as the page's own scripts make it,
 * answered as [status, value]. */
async function started(load?: Parameters<typeof serve>[2]) {
  const data = await sampleData()
  const { server, link: address } = await serve(data, 0, load)
  // The page names the run of Egret it was opened on, which the first answer gives it.
  const run = ((await (await fetch(`${address}api/run`)).json()) as { run: string }).run
  const call = async (path: string, method = 'GET', sent?: unknown): Promise<[number, any]> => {
    const response = await fetch(`${address}${path}`, {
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
  return { data, server, link: address, call, run }
}

test("the page answers this computer only as itself: another site's request, or one under another name, is refused", async () => {
  const { data, server, link: address, call, run } = await started()
  try {
    await mkdir(join(data, 'printings', 'BRKN'), { recursive: true })
    await writeFile(join(data, 'printings', 'BRKN', 'printing.json'), '{"format":"something else"}')
    await mkdir(join(data, 'quizzes', 'empty'))
    const page = await fetch(address)
    assert.deepEqual(
      [
        page.status,
        page.headers.get('content-type'),
        /<title>Egret<\/title>/.test(await page.text()),
      ],
      [200, 'text/html; charset=utf-8', true],
    )
    assert.equal((server.address() as { address: string }).address, '127.0.0.1')
    // The lists show every quiz, and a quiz or printing that cannot be read with the reason.
    await mkdir(join(data, 'printings', 'MADE'))
    const [status, state] = await call('api/course')
    const [, printings] = await call('api/printings')
    assert.deepEqual([status, state.data], [200, data])
    assert.deepEqual(
      state.quizzes.map((quiz: { slug: string; title: string; error?: string }) => [
        quiz.slug,
        quiz.title,
        quiz.error,
      ]),
      [
        ['empty', 'empty', 'empty: the quiz folder has no lesson.md'],
        ['sample-quiz', 'sample-quiz', undefined],
      ],
    )
    // A printing's folder with no record in it is one being made, or never made, and is not listed.
    assert.deepEqual(
      printings.map((printing: { code: string; error?: string }) => [
        printing.code,
        /unreadable printing record/.test(printing.error ?? ''),
      ]),
      [['BRKN', true]],
    )
    // A request that another site's page makes through the browser cannot carry the page's own
    // header: nothing but a read is done without it.
    assert.equal(
      (
        await fetch(`${address}api/print`, {
          method: 'POST',
          body: JSON.stringify({ quiz: 'sample-quiz', copies: 1 }),
        })
      ).status,
      403,
    )
    assert.equal(
      (await fetch(`${address}api/scans?name=x.pdf`, { method: 'POST', body: 'x' })).status,
      403,
    )
    assert.deepEqual(
      [await readdir(join(data, 'printings')), await readdir(data)],
      [
        ['BRKN', 'MADE'],
        ['printings', 'quizzes'],
      ],
    )
    // A page opened on an earlier run of Egret, perhaps on another folder, names that run: its
    // requests are refused, reads too, so it neither acts on nor shows a folder other than the one
    // it was opened on. A second server stands for the later run.
    const later = await serve(await sampleData(), 0)
    try {
      for (const [path, method, body] of [
        ['api/print', 'POST', JSON.stringify({ quiz: 'sample-quiz', copies: 1 })],
        ['api/scans?name=x.pdf', 'POST', 'x'],
        ['api/course', 'GET', undefined],
      ] as const) {
        const answer = await fetch(`${later.link}${path}`, {
          method,
          headers: { 'x-egret': run },
          body,
        })
        assert.deepEqual(
          [
            answer.status,
            /started again since this page was opened/.test(
              ((await answer.json()) as { error: string }).error,
            ),
          ],
          [409, true],
          path,
        )
      }
      // So are the links such a page shows, which name its run in their address, and a link that
      // names none.
      for (const path of [
        `files/printings/ABCD/papers.pdf?run=${run}`,
        `api/printings/ABCD/grades.csv?run=${run}`,
        'api/printings/ABCD/grades.csv',
        'api/course',
      ]) {
        assert.equal((await fetch(`${later.link}${path}`)).status, 409, path)
      }
      // Which run is answering is told to whoever asks, and the page itself is given.
      assert.notEqual(
        ((await (await fetch(`${later.link}api/run`)).json()) as { run: string }).run,
        run,
      )
      assert.equal((await fetch(later.link)).status, 200)
    } finally {
      later.server.close()
    }
    // A request that reaches this address under another name, as a site that points its own name
    // here would, is refused, reads and writes alike.
    const port = (server.address() as { port: number }).port
    const named = (host: string, method = 'GET') =>
      new Promise<number>((resolve, reject) =>
        request(`${address}api/course`, { method, headers: { host, 'x-egret': run } }, response => {
          response.resume()
          resolve(response.statusCode!)
        })
          .on('error', reject)
          .end(),
      )
    for (const host of [
      'example.com',
      `example.com:${port}`,
      `localhost.example.com:${port}`,
      `127.0.0.1.example.com:${port}`,
      'localhost',
      '127.0.0.1',
    ]) {
      assert.equal(await named(host), 403, host)
    }
    assert.equal(await named('example.com', 'POST'), 403)
    assert.deepEqual(
      [await named(`localhost:${port}`), await named(`127.0.0.1:${port}`)],
      [200, 200],
    )
    // The page asks for its designer and the paper's fonts as any page asks for its parts, with no
    // header: they tell nothing of the course.
    const parts = await Promise.all(
      [
        'designer.js',
        'packages/dejavu-fonts-ttf/ttf/DejaVuSans.ttf',
        'packages/dejavu-fonts-ttf/ttf/DejaVuSerif.ttf',
        'packages/dejavu-fonts-ttf/ttf/..%2f..%2fpackage.json',
        'packages/dejavu-fonts-ttf/package.json',
      ].map(path => fetch(`${address}${path}`)),
    )
    assert.deepEqual(
      parts.map(part => [part.status, part.headers.get('content-type')]).slice(0, 2),
      [
        [200, 'text/javascript; charset=utf-8'],
        [200, 'font/ttf'],
      ],
    )
    assert.ok(
      parts.slice(2).every(part => part.status >= 400),
      parts.map(part => part.status).join(),
    )
    assert.match(await parts[0]!.text(), /export\s*\{[^}]*designer/)
    // Every answer, a refusal too, tells the browser not to keep it, not to guess its type, and not
    // to give it to another site's page or frame.
    assert.equal(address, `http://${hostsOn(port)[0]}/`)
    for (const answer of [
      page,
      await fetch(`${address}api/run`),
      await fetch(`${address}api/course?run=${run}`),
      await fetch(`${address}api/printings`),
      await fetch(`${address}nothing`),
      await fetch(`${address}api/print`, { method: 'POST' }),
    ]) {
      assert.deepEqual(
        [
          'cache-control',
          'x-content-type-options',
          'x-frame-options',
          'content-security-policy',
          'cross-origin-resource-policy',
        ].map(name => answer.headers.get(name)),
        ['no-store', 'nosniff', 'DENY', "frame-ancestors 'none'", 'same-origin'],
      )
    }
    // Nothing is served but what the routes name: any other path is not found.
    for (const path of [
      'nothing',
      'api/nothing',
      'files/printings/BRKN/printing.json',
      'files/printings/..%2FBRKN/papers.pdf',
      'files/printings/%2e%2e/papers.pdf',
      'files/printings/BRKN/papers.pdf/x',
      'files/printings/BRKN/crops/0/name.png',
      'files/printings/BRKN/crops/1/name.png/x',
      'api/printings/BRKN/papers',
      'api/quizzes/none',
      'api/printings/..%2FBRKN/grades.csv',
      'api/state',
    ]) {
      assert.equal((await call(path))[0], 404, path)
    }
  } finally {
    server.close()
  }
})

test('papers of a quiz are made, scanned and their grades exported through the page', async () => {
  const { data, server, link: address, call, run } = await started()
  try {
    // A quiz's papers are headed with the quiz's own title, as the print command heads them.
    const [made, printing] = await call('api/print', 'POST', {
      quiz: 'sample-quiz',
      copies: 2,
      duplex: false,
    })
    assert.deepEqual([made, printing.papers], [200, 2])
    const code: string = printing.code
    const papers = await fetch(`${address}files/printings/${code}/papers.pdf?run=${run}`)
    const pdf = new Uint8Array(await papers.arrayBuffer())
    assert.deepEqual(
      [
        papers.headers.get('content-type'),
        papers.headers.get('x-frame-options'),
        papers.headers.get('cross-origin-resource-policy'),
        Buffer.from(pdf).equals(await readFile(join(printingFolder(data, code), 'papers.pdf'))),
      ],
      ['application/pdf', 'DENY', 'same-origin', true],
    )
    const [, scanned] = await call('api/scans?name=class.pdf', 'POST', pdf)
    assert.deepEqual(
      scanned.map((page: { page: number; printing: string }) => [page.page, page.printing]),
      [
        [1, code],
        [2, code],
        [3, code],
        [4, code],
      ],
    )
    // The scanned file is kept whole, under a name made from the one it was given: what is no plain
    // letter, digit, dot or dash of it is an underscore there.
    const [, again] = await call(
      `api/scans?name=${encodeURIComponent('Quiz 1 – García.pdf')}`,
      'POST',
      pdf,
    )
    assert.equal(again.length, 4)
    const kept = (await readdir(join(data, 'scans'))).sort((one, other) =>
      one.replace(/^[^-]*-/, '').localeCompare(other.replace(/^[^-]*-/, '')),
    )
    assert.deepEqual(
      [
        kept.length,
        kept.map(name => /-(class\.pdf|Quiz_1___Garc_a\.pdf)$/.exec(name)?.[1]),
        await Promise.all(
          kept.map(async name =>
            Buffer.from(pdf).equals(await readFile(join(data, 'scans', name))),
          ),
        ),
      ],
      [2, ['class.pdf', 'Quiz_1___Garc_a.pdf'], [true, true]],
    )
    // A zip file's scans are read in the order of their names, whatever folder they are in; its
    // other files are counted and what a Mac adds is not.
    const broken = new Uint8Array(Buffer.from('no scan'))
    const zip = zipSync({
      'class/10.pdf': pdf,
      'class/2.pdf': pdf,
      'class/3.png': broken,
      'class/notes.txt': broken,
      '__MACOSX/class/._2.pdf': broken,
      'class/.DS_Store': broken,
    })
    const [, unpacked] = await call('api/zips', 'POST', zip)
    assert.deepEqual(
      [
        unpacked.others,
        unpacked.files.map((file: { name: string; pages?: { paper?: string }[] }) => [
          file.name,
          file.pages?.filter(page => page.paper).length ?? 0,
        ]),
      ],
      [
        1,
        [
          ['class/2.pdf', 4],
          ['class/3.png', 0],
          ['class/10.pdf', 4],
        ],
      ],
    )
    assert.equal((await readdir(join(data, 'scans'))).length, kept.length + 3)
    assert.match(
      (await call('api/zips', 'POST', broken))[1].error,
      /the zip file could not be opened/,
    )
    await writeFile(join(data, 'class.zip'), zip)
    const read = await readFiles(data, [join(data, 'class.zip')], { names: false })
    assert.deepEqual(
      [
        read.out.filter(line => /pdf page \d: \w{4}-/.test(line)).length,
        read.out.some(
          line => line === 'class.zip: 3 scanned files, and 1 of another kind passed over',
        ),
        read.problems.length,
      ],
      [8, true, 1],
      read.out.join('\n'),
    )
    assert.match(
      (await call(`api/scans?name=${'x'.repeat(151)}.pdf`, 'POST', pdf))[1].error,
      /name is too long to keep/,
    )
    // A scan read through the page is read as the read command reads it with names left unread: no
    // name is read or fetched for.
    assert.equal(
      JSON.parse(await readFile(join(printingFolder(data, code), 'results.json'), 'utf8')).papers[
        '1'
      ].nameGuess,
      undefined,
    )
    const [, listed] = await call('api/printings')
    assert.deepEqual(
      listed.map((one: Record<string, unknown>) => [
        one.code,
        one.title,
        one.papers,
        one.scanned,
        one.partly,
        one.open,
      ]),
      [[code, 'sample-quiz', 2, 2, 0, 0]],
    )
    const grades = await fetch(`${address}api/printings/${code}/grades.csv?run=${run}`)
    const rows = (await grades.text()).split('\n')
    assert.deepEqual(
      [
        grades.headers.get('content-type'),
        grades.headers.get('x-content-type-options'),
        grades.headers.get('cache-control'),
        rows[1],
      ],
      ['text/csv; charset=utf-8', 'nosniff', 'no-store', `${code}-001,,0,10,0,,0,0,0,0,0`],
    )
    assert.equal((await call('api/printings/ZZZZ/grades.csv'))[0], 404)

    // What is no such request is refused with no printing left.
    for (const [wrong, reason] of [
      [{ quiz: '../x', copies: 1 }, /name the quiz to print by its folder/],
      [{ copies: 1 }, /name the quiz/],
      [{ quiz: 'sample-quiz', copies: 0 }, /between 1 and 500/],
      [{ quiz: 'sample-quiz', copies: true }, /how many papers/],
      [{ quiz: 'sample-quiz', copies: 1, title: 'Another title' }, /name the quiz/],
      [{ quiz: 'sample-quiz', copies: 1, parts: [] }, /name the quiz/],
    ] as const) {
      const [status, said] = await call('api/print', 'POST', wrong)
      assert.deepEqual([status, reason.test(said.error)], [400, true], said.error)
    }
    assert.deepEqual(await readdir(join(data, 'printings')), [code])
    assert.deepEqual(await call('api/print', 'POST', { quiz: 'no-such-quiz', copies: 1 }), [
      404,
      { error: 'there is no quiz no-such-quiz in the data folder' },
    ])
    // More than a request to make papers can be is refused unread.
    assert.equal(
      (await call('api/print', 'POST', { quiz: 'x'.repeat(6_000_000), copies: 1 }))[0],
      413,
    )
    // A paper with one of its two pages scanned counts as scanned, and the list says that it still
    // lacks a page.
    const [, half] = await call('api/print', 'POST', { quiz: 'sample-quiz', copies: 1 })
    const [front] = await pagesOf(
      new Uint8Array(await readFile(join(printingFolder(data, half.code), 'papers.pdf'))),
    )
    await call('api/scans?name=front.png', 'POST', new Uint8Array(pngOf(front!.gray)))
    const row = (await call('api/printings'))[1].find(
      (one: { code: string }) => one.code === half.code,
    )
    assert.deepEqual([row.papers, row.scanned, row.partly], [1, 1, 1])
  } finally {
    server.close()
  }
})

test("a printing's papers are shown with their pictures, corrected and named through the page, and names are read when asked", async () => {
  const {
    data,
    server,
    link: address,
    call,
    run,
  } = await started(async () => async () => 'Ada  Lovelace')
  try {
    await writeFile(join(data, 'roster.txt'), 'Lovelace, Ada\nGrace Hopper\n')
    const [, { code }] = await call('api/print', 'POST', {
      quiz: 'sample-quiz',
      copies: 2,
      duplex: false,
    })
    await call(
      'api/scans?name=class.pdf',
      'POST',
      new Uint8Array(await readFile(join(printingFolder(data, code), 'papers.pdf'))),
    )
    const shown = async () => (await call(`api/printings/${code}`))[1]
    // What is said of a paper is sent with the state of its printing as last read, as a screen
    // sends it.
    const say = async (printing: string, paper: number, change: object) =>
      call(`api/printings/${printing}/papers/${paper}`, 'POST', {
        ...change,
        state: (await call(`api/printings/${printing}`))[1].state,
      })
    const scanOf = (text: string) => encodeURIComponent(text)
    let view = await shown()
    assert.deepEqual(
      [
        view.printing,
        view.papers.length,
        view.roster,
        view.names,
        view.namePicture,
        view.papers[0].nameRead,
      ],
      [
        { code, title: 'sample-quiz' },
        2,
        ['Lovelace, Ada', 'Grace Hopper'],
        { names: {}, waiting: 2, empty: 0, unscanned: 0 },
        'name.png',
        null,
      ],
    )
    // Every scanned answer comes with the picture that stands beside its right answer, and the name
    // box has one. Only a paper's own pictures are served: its name box and its answers, by the
    // names Egret keeps them under.
    const division = view.papers[0].answers.find(
      (answer: { key: string }) => answer.key === 'division',
    )
    assert.deepEqual(
      [
        division.status,
        division.picture,
        typeof division.expected,
        division.expectedBox,
        division.said,
        division.readRight,
      ],
      ['blank', 'q-division.png', 'string', null, null, null],
    )
    // A question with boxes says which box is right, by its place: the second choice, and True.
    assert.deepEqual(
      view.papers[0].answers
        .slice(3)
        .map((answer: { key: string; expected: string; expectedBox: number }) => [
          answer.key,
          answer.expected,
          answer.expectedBox,
        ]),
      [
        ['keyword', 'break', 1],
        ['while-zero', 'True', 0],
      ],
    )
    // Each paper's answers are given their own pictures' names, and each such picture is served for
    // its own paper.
    assert.deepEqual(
      view.papers.map((paper: { answers: Array<{ picture: string }> }) =>
        paper.answers.map(answer => answer.picture),
      ),
      [1, 2].map(() => [
        'q-loop-count.png',
        'q-loop-last.png',
        'q-division.png',
        'q-keyword.png',
        'q-while-zero.png',
      ]),
    )
    assert.equal(
      (
        await fetch(
          `${address}files/printings/${code}/crops/2/q-keyword.png?run=${run}&scan=${scanOf(view.papers[1].answers[3].scan)}`,
        )
      ).status,
      200,
    )
    // Whether what was read is right by the quiz's rules is said of the reading, whatever the
    // instructor says afterwards: here the right number read without confidence, a wrong number,
    // and the right box and a wrong one.
    await changeResults(data, code, results => {
      const read = (text: string) => ({
        reading: { state: 'read' as const, text, confidence: 0.5 },
      })
      Object.assign(paperRecord(results, 2).answers, {
        division: read(String(view.papers[1].answers[2].expected)),
        'loop-count': read('999'),
        keyword: read('1'),
        'while-zero': read('1'),
      })
      return { events: [], value: undefined }
    })
    await say(code, 2, {
      corrections: { 'loop-count': view.papers[1].answers[0].expected, division: '999' },
    })
    assert.deepEqual(
      (await shown()).papers[1].answers.map(
        (answer: { key: string; readRight: boolean | null; status: string }) => [
          answer.key,
          answer.readRight,
          answer.status,
        ],
      ),
      [
        ['loop-count', false, 'correct'],
        ['loop-last', null, 'blank'],
        ['division', true, 'wrong'],
        ['keyword', true, 'check'],
        ['while-zero', false, 'check'],
      ],
    )
    for (const [picture, scan] of [
      [division.picture, division.scan],
      [view.namePicture, view.papers[0].nameScan],
    ]) {
      const image = await fetch(
        `${address}files/printings/${code}/crops/1/${picture}?run=${run}&scan=${scanOf(scan)}`,
      )
      assert.deepEqual(
        [
          image.status,
          image.headers.get('content-type'),
          image.headers.get('cross-origin-resource-policy'),
          Buffer.from(await image.arrayBuffer())
            .subarray(1, 4)
            .toString(),
        ],
        [200, 'image/png', 'same-origin', 'PNG'],
      )
    }
    await writeFile(
      join(printingFolder(data, code), 'crops', '1', 'other.png'),
      'not a picture of this paper',
    )
    for (const path of [
      `files/printings/${code}/crops/1/other.png`,
      `files/printings/${code}/crops/3/name.png`,
      `files/printings/${code}/crops/1/q-nothing.png`,
      `files/printings/${code}/crops/1/${division.picture}/x`,
    ]) {
      assert.equal((await call(path))[0], 404, path)
    }
    assert.equal(
      (await fetch(`${address}files/printings/${code}/crops/1/${division.picture}`)).status,
      409,
    )

    // The answer says what state the printing is in, the same for as long as nothing of it changes,
    // so that a screen read earlier can tell that it no longer shows the printing as it is.
    const before = (await shown()).state
    assert.deepEqual(
      [typeof before, before.length, (await shown()).state === before],
      ['string', 64, true],
    )
    // The state is the printing's: a name added to the list changes the list given, and not the
    // state.
    const [, list] = await call('api/students')
    assert.deepEqual(
      [list.students, (await call('api/course'))[1].students],
      [['Lovelace, Ada', 'Grace Hopper'], 2],
    )
    const [saved, longer] = await call('api/students', 'POST', {
      state: list.state,
      students: [...list.students, 'Alan Turing'],
    })
    const listed = await shown()
    assert.deepEqual(
      [saved, listed.roster, listed.state === before],
      [200, ['Lovelace, Ada', 'Grace Hopper', 'Alan Turing'], true],
    )
    // A screen that read the list before that change changes nothing.
    assert.deepEqual(
      [
        (await call('api/students', 'POST', { state: list.state, students: [] }))[0],
        (await call('api/students', 'POST', { state: longer.state }))[0],
        (await shown()).roster.length,
      ],
      [409, 400, 3],
    )
    await call('api/students', 'POST', { state: longer.state, students: list.students })
    // A picture is of a scan: it is given only when asked for by the scan its page was last read
    // from, so one asked for by a screen read before the page was scanned again is refused, not
    // given as if it were the earlier scan's.
    const earlier = division.scan
    assert.deepEqual(
      [
        typeof earlier,
        (await fetch(`${address}files/printings/${code}/crops/1/${division.picture}?run=${run}`))
          .status,
      ],
      ['string', 409],
    )
    // A paper scanned again is another state: its pictures are of another scan, whatever is read of
    // it.
    await call(
      'api/scans?name=again.pdf',
      'POST',
      new Uint8Array(await readFile(join(printingFolder(data, code), 'papers.pdf'))),
    )
    const rescanned = await shown()
    assert.notEqual(rescanned.state, before)
    const later = rescanned.papers[0].answers[2].scan
    assert.deepEqual(
      [
        later === earlier,
        (
          await fetch(
            `${address}files/printings/${code}/crops/1/${division.picture}?run=${run}&scan=${scanOf(earlier)}`,
          )
        ).status,
        (
          await fetch(
            `${address}files/printings/${code}/crops/1/${division.picture}?run=${run}&scan=${scanOf(later)}`,
          )
        ).status,
      ],
      [false, 409, 200],
    )
    // The instructor says what a box holds, and takes it back; the grade follows by the quiz's
    // rules, and what was said comes back with the answer.
    assert.equal(
      (await say(code, 1, { corrections: { division: division.expected, keyword: '0,1' } }))[0],
      200,
    )
    view = await shown()
    assert.deepEqual(
      view.papers[0].answers
        .filter((answer: { corrected: boolean }) => answer.corrected)
        .map((answer: { key: string; status: string; said: string }) => [
          answer.key,
          answer.status,
          answer.said,
        ]),
      [
        ['division', 'correct', division.expected],
        ['keyword', 'wrong', '0,1'],
      ],
    )
    assert.notEqual(view.state, rescanned.state)
    assert.equal((await say(code, 1, { corrections: { keyword: null } }))[0], 200)
    assert.equal(
      (await shown()).papers[0].answers.find((answer: { key: string }) => answer.key === 'keyword')
        .corrected,
      false,
    )
    for (const wrong of [
      { corrections: { division: 7 } },
      { corrections: [] },
      { name: 5 },
      { name: '' },
      { name: '  ' },
      {},
      { corrections: { nothing: '1' } },
      { corrections: { keyword: '5' } },
      { points: 3 },
    ]) {
      assert.equal((await say(code, 1, wrong))[0], 400, JSON.stringify(wrong))
    }
    // What is said of a paper and cannot be kept is not told in the history as done. Here the
    // results file is made a link, which reading follows and writing refuses: the correction is
    // refused, the grade is as it was, and the history has no line of it.
    const folder = printingFolder(data, code)
    const lines = async () =>
      (await readFile(join(folder, 'history.jsonl'), 'utf8')).split('\n').length
    const linesBefore = await lines()
    await rename(join(folder, 'results.json'), join(folder, 'results-kept.json'))
    await symlink(join(folder, 'results-kept.json'), join(folder, 'results.json'))
    const [refusedStatus, refusedSaid] = await say(code, 1, {
      corrections: { keyword: '2' },
      name: 'Not Kept',
    })
    assert.deepEqual(
      [
        refusedStatus,
        /is a link/.test(refusedSaid.error),
        await lines(),
        (await shown()).papers[0].answers[3].corrected,
        (await shown()).papers[0].name,
      ],
      [400, true, linesBefore, false, ''],
    )
    await rm(join(folder, 'results.json'))
    await rename(join(folder, 'results-kept.json'), join(folder, 'results.json'))
    // What is said from a screen that no longer shows the printing as it is is refused, and nothing
    // changes: the state sent is checked and the change made in one step. Here two screens read the
    // same state; the first to speak is taken, the second refused.
    const both = (await shown()).state
    const speak = (text: string) =>
      call(`api/printings/${code}/papers/1`, 'POST', {
        corrections: { keyword: text },
        state: both,
      })
    const outcomes = await Promise.all([speak('0'), speak('2')])
    const taken = outcomes.findIndex(([status]) => status === 200)
    assert.deepEqual(
      [
        outcomes.map(([status]) => status).sort(),
        /has changed since this screen was read/.test(outcomes[1 - taken]![1].error),
        outcomes[taken]![1].papers[0].answers[3].said,
      ],
      [[200, 409], true, taken ? '2' : '0'],
    )
    assert.deepEqual(
      [
        (await shown()).papers[0].answers[3].said,
        (
          await call(`api/printings/${code}/papers/1`, 'POST', { corrections: { keyword: null } })
        )[0],
      ],
      [taken ? '2' : '0', 400],
    )
    await say(code, 1, { corrections: { keyword: null } })
    // A printing that is not there is said to be that, by each route.
    for (const [path, method, sent] of [
      ['api/printings/ZZZZ', 'GET', undefined],
      ['files/printings/ZZZZ/crops/1/name.png', 'GET', undefined],
      ['api/printings/ZZZZ/papers/1', 'POST', { name: 'A', state: 'x' }],
    ] as const) {
      assert.deepEqual(
        await call(path, method, sent),
        [404, { error: 'there is no printing ZZZZ in the data folder' }],
        path,
      )
    }
    assert.equal((await say(code, 9, { name: 'Nobody' }))[0], 400)
    // A paper's name may be set before any page of it is scanned, and is given with the paper.
    const [, { code: fresh }] = await call('api/print', 'POST', {
      quiz: 'sample-quiz',
      copies: 1,
      duplex: false,
    })
    assert.equal((await say(fresh, 1, { name: 'Set Early' }))[0], 200)
    // A paper with no page scanned has no scan for its name box or its answers, and no picture.
    const unscanned = (await call(`api/printings/${fresh}`))[1].papers[0]
    assert.deepEqual(
      [
        unscanned.name,
        unscanned.scanned,
        unscanned.nameScan,
        unscanned.answers.map((answer: { scan: string | null; status: string }) => [
          answer.scan,
          answer.status,
        ]),
      ],
      ['Set Early', false, null, [1, 2, 3, 4, 5].map(() => [null, 'missing'])],
    )
    assert.equal((await call(`files/printings/${fresh}/crops/1/name.png`))[0], 404)
    // Scanned twice with nothing on it, the paper reads the same both times; the state and the
    // scans its pictures are of are others all the same.
    const twice = []
    for (const name of ['first.pdf', 'second.pdf']) {
      await call(
        `api/scans?name=${name}`,
        'POST',
        new Uint8Array(await readFile(join(printingFolder(data, fresh), 'papers.pdf'))),
      )
      twice.push((await call(`api/printings/${fresh}`))[1])
    }
    const but = (view: unknown) =>
      JSON.stringify(view, (key, value: unknown) =>
        key === 'state' || key === 'scan' || key === 'nameScan' ? 0 : value,
      )
    assert.deepEqual(
      [
        twice[0].state === twice[1].state,
        twice[0].papers[0].nameScan === twice[1].papers[0].nameScan,
        but(twice[0]) === but(twice[1]),
      ],
      [false, false, true],
    )

    // Names are read only when asked, for the printings named. What was read is shown, with a name
    // from the list only as a suggestion, and the paper has no name until one is set. A second
    // printing, scanned too, is not among those asked for.
    const [, { code: other }] = await call('api/print', 'POST', {
      quiz: 'sample-quiz',
      copies: 1,
      duplex: false,
    })
    await call(
      'api/scans?name=other.pdf',
      'POST',
      new Uint8Array(await readFile(join(printingFolder(data, other), 'papers.pdf'))),
    )
    for (const wrong of [
      { printings: ['ZZZZ'] },
      { printings: code },
      { printings: [] },
      { printings: [code], more: 1 },
      {},
    ]) {
      assert.equal((await call('api/names', 'POST', wrong))[0], 400, JSON.stringify(wrong))
    }
    // A screen asks for its printing's names with the state it read, and is answered with the
    // printing as it then is; a state that is no longer so is refused.
    assert.equal((await call('api/names', 'POST', { printings: [code], state: 'another' }))[0], 409)
    const [, names] = await call('api/names', 'POST', {
      printings: [code],
      state: (await shown()).state,
    })
    assert.deepEqual(
      [names.view.state, names.view.papers[0].nameRead],
      [(await shown()).state, 'Ada  Lovelace'],
    )
    assert.deepEqual(
      [names.read, names.lines, (await call(`api/printings/${other}`))[1].names.waiting],
      [2, ['names: 2 read, as suggestions; a paper has a name once you set it'], 1],
    )
    view = await shown()
    assert.deepEqual(
      [view.names.names['1'], view.names.waiting, view.papers[0].name, view.papers[0].nameRead],
      [{ text: 'Ada  Lovelace', match: 'Lovelace, Ada' }, 0, '', 'Ada  Lovelace'],
    )
    assert.equal((await say(code, 1, { name: 'Lovelace, Ada' }))[0], 200)
    view = await shown()
    // What was read of a paper's name box stays to be seen once the paper has a name; the
    // suggestion is for a paper that has none.
    assert.deepEqual(
      [view.papers[0].name, view.papers[0].nameRead, Object.keys(view.names.names)],
      ['Lovelace, Ada', 'Ada  Lovelace', ['2']],
    )
    const grades = await fetch(`${address}api/printings/${code}/grades.csv?run=${run}`)
    assert.equal(
      (await grades.text()).split('\n')[1],
      `${code}-001,"Lovelace, Ada",2,10,0,,0,0,2,0,0`,
    )
  } finally {
    server.close()
  }
})

test('the page reads the folder as it finds it, as the commands do: a quiz folder that is a link is listed and printed', async () => {
  const { data, server, call, run } = await started()
  try {
    const elsewhere = await mkdtemp(join(tmpdir(), 'egret-elsewhere-'))
    await mkdir(join(elsewhere, 'shared-quiz'))
    await writeFile(
      join(elsewhere, 'shared-quiz', 'lesson.md'),
      ':::numeric{id="n" prompt="How many?" answer="1"}\n:::\n',
    )
    await symlink(join(elsewhere, 'shared-quiz'), join(data, 'quizzes', 'linked'))
    const [, state] = await call('api/course')
    assert.deepEqual(
      state.quizzes.map((quiz: { slug: string; error?: string }) => [quiz.slug, quiz.error]),
      [
        ['linked', undefined],
        ['sample-quiz', undefined],
      ],
    )
    const [status, made] = await call('api/print', 'POST', { quiz: 'linked', copies: 1 })
    assert.deepEqual([status, made.papers, await readdir(elsewhere)], [200, 1, ['shared-quiz']])
    // What Egret records still goes only into its own folder: the printing's copy of the quiz is a
    // file there, not the link.
    assert.equal(
      await readFile(
        join(printingFolder(data, made.code), 'sources', 'linked', 'lesson.md'),
        'utf8',
      ),
      ':::numeric{id="n" prompt="How many?" answer="1"}\n:::\n',
    )
    // A printing kept elsewhere and linked into the folder under its code, its results file a link
    // too, is listed and its papers and grades are given.
    await call(
      'api/scans?name=one.pdf',
      'POST',
      new Uint8Array(await readFile(join(printingFolder(data, made.code), 'papers.pdf'))),
    )
    await rename(printingFolder(data, made.code), join(elsewhere, 'archived'))
    await rename(join(elsewhere, 'archived', 'results.json'), join(elsewhere, 'results-kept.json'))
    await symlink(join(elsewhere, 'results-kept.json'), join(elsewhere, 'archived', 'results.json'))
    await symlink(join(elsewhere, 'archived'), printingFolder(data, made.code))
    const [, listed] = await call('api/printings')
    assert.deepEqual(
      listed.map((one: Record<string, unknown>) => [one.code, one.error, one.papers, one.scanned]),
      [[made.code, undefined, 1, 1]],
    )
    const grades = await call(`api/printings/${made.code}/grades.csv?run=${run}`)
    const papers = await call(`files/printings/${made.code}/papers.pdf?run=${run}`)
    assert.deepEqual(
      [grades[0], String(grades[1]).split('\n')[1], papers[0]],
      [200, `${made.code}-001,,0,1,0,,0`, 200],
    )
    // Reading goes where the link leads; writing does not. A scan of that printing's paper is not
    // recorded through the link, and nothing is made in the place it leads to: no folder for the
    // paper's pictures, no file.
    const before = (await readdir(join(elsewhere, 'archived'))).sort()
    const [, again] = await call(
      'api/scans?name=two.pdf',
      'POST',
      new Uint8Array(await readFile(join(elsewhere, 'archived', 'papers.pdf'))),
    )
    assert.match(JSON.stringify(again), /is a link to a place outside the data folder/)
    assert.deepEqual(
      [
        (await readdir(join(elsewhere, 'archived'))).sort(),
        await readdir(join(elsewhere, 'archived', 'crops')),
      ],
      [before, ['1']],
    )
  } finally {
    server.close()
  }
})

test('the page is reached by the address a browser would send: with its port, or on port 80 without one', () => {
  assert.deepEqual(
    [hostsOn(4725), hostsOn(80)],
    [
      ['127.0.0.1:4725', 'localhost:4725'],
      ['127.0.0.1', 'localhost'],
    ],
  )
})
