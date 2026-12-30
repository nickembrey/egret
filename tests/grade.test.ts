import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import test from 'node:test'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import PDFDocument from 'pdfkit'
import { pagesOf, printingFolder, sampleData } from './support'
import { saveCorrections, canBeWritten } from '../src/grades/corrections'
import { couldBeRight } from '../src/grades/grade-answer'
import { gradePrinting } from '../src/grades/grade-paper'
import { gradesFile } from '../src/grades/grades-file'
import { changeResults, cropName, loadResults, NAME_CROP, recordOf } from '../src/grades/results'
import { composePaper } from '../src/printing/compose'
import { createPrinting } from '../src/printing/create'
import { loadPrinting } from '../src/printing/record'
import { MATCH, SURE } from '../src/scan/digits'
import { pngFrom } from '../src/scan/open-scan'
import { readScan } from '../src/scan/read-scan'

// Grading is tested on Egret's own printed papers, which are unmarked, and on readings written into
// the results by hand. No handwriting is drawn by program.

const printed = (data: string, code: string) =>
  readFile(join(printingFolder(data, code), 'papers.pdf'))
const chance = (digit: number, value: number) =>
  Array.from({ length: 10 }, (_unused, candidate) => (candidate === digit ? value : 0))
const statuses = async (data: string, code: string, paper = 0) =>
  Object.fromEntries(
    (await gradePrinting(data, code)).papers[paper]!.answers.map(answer => [
      answer.key,
      answer.status,
    ]),
  )

test('an unmarked printing is read, every answer is graded blank, and the grades file has a row for each paper', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  // Before anything is scanned no answer has a grade and no paper a row.
  assert.deepEqual(Object.values(await statuses(data, printing.code)), [
    'missing',
    'missing',
    'missing',
    'missing',
    'missing',
  ])
  assert.equal(
    gradesFile((await gradePrinting(data, printing.code)).papers),
    'paper,name,earned,possible,not yet graded,pages not scanned,q.loop-count,q.loop-last,q.division,q.keyword,q.while-zero\n',
  )

  const report = await readScan(data, await printed(data, printing.code), 'papers.pdf')
  assert.deepEqual(
    report,
    [1, 2, 3, 4].map(page => ({
      page,
      printing: printing.code,
      paper: `${printing.code}-00${page > 2 ? 2 : 1} page ${page % 2 ? 1 : 2}`,
    })),
  )
  const graded = (await gradePrinting(data, printing.code)).papers
  assert.deepEqual(
    graded.map(paper => [paper.scanned, paper.earned, paper.possible, paper.open]),
    [
      [true, 0, 10, 0],
      [true, 0, 10, 0],
    ],
  )
  assert.deepEqual(Object.values(await statuses(data, printing.code, 1)), [
    'blank',
    'blank',
    'blank',
    'blank',
    'blank',
  ])
  assert.equal(
    gradesFile(graded),
    `paper,name,earned,possible,not yet graded,pages not scanned,q.loop-count,q.loop-last,q.division,q.keyword,q.while-zero\n${printing.code}-001,,0,10,0,,0,0,0,0,0\n${printing.code}-002,,0,10,0,,0,0,0,0,0\n`,
  )
  // A picture of every box is kept for the instructor, the name box too, and the scan itself.
  assert.deepEqual(
    await Promise.all(
      (await readdir(join(data, 'scans'))).map(async name => [
        name.endsWith('-papers.pdf'),
        (await readFile(join(data, 'scans', name))).equals(await printed(data, printing.code)),
      ]),
    ),
    [[true, true]],
  )
  // A number's picture takes in the margin around its row that the reader looks at: two points on
  // every side, at three samples a point.
  const row = printing.papers[1]!.layout.boxes.filter(box => box.key === 'loop-count')
  const picture = await loadImage(
    join(printingFolder(data, printing.code), 'crops', '2', cropName('loop-count')),
  )
  assert.deepEqual(
    [picture.width, picture.height],
    [
      Math.round((row.at(-1)!.rect[0] + row.at(-1)!.rect[2] - row[0]!.rect[0] + 4) * 3),
      Math.round((row[0]!.rect[3] + 4) * 3),
    ],
  )
  for (const picture of [NAME_CROP, cropName('loop-count'), cropName('keyword')]) {
    assert.ok(
      (await stat(join(printingFolder(data, printing.code), 'crops', '2', picture))).size > 100,
    )
  }
  const history = (
    await readFile(join(printingFolder(data, printing.code), 'history.jsonl'), 'utf8')
  )
    .trim()
    .split('\n')
    .map(
      line =>
        JSON.parse(line) as {
          at: string
          event: string
          paper?: number
          page?: number
          scan?: string
          readAt?: string
          readings?: Record<string, { state: string }>
        },
    )
  // Each reading is in the history with the kept scan and the page of it that it came from, and the
  // paper's record says the same.
  const [keptScan] = await readdir(join(data, 'scans'))
  const record = (await loadResults(data, printing.code)).papers['2']!
  assert.deepEqual(
    [
      history[3]!.scan,
      history[4]!.scan,
      Object.fromEntries(
        Object.entries(history[3]!.readings!).map(([key, reading]) => [key, reading.state]),
      ),
    ],
    [
      `${keptScan}#3`,
      `${keptScan}#4`,
      { 'loop-count': 'blank', 'loop-last': 'blank', division: 'blank' },
    ],
  )
  assert.deepEqual(
    [record.pages['1']!.scan, record.pages['2']!.scan, record.pages['1']!.marksFound],
    [`${keptScan}#3`, `${keptScan}#4`, 4],
  )
  assert.ok(Math.abs(Date.parse(record.pages['1']!.readAt) - Date.now()) < 60000)
  // The history keeps when each page was read, which is not after the time its line was written,
  // and pages of one file differ.
  assert.deepEqual(
    [history[3]!.readAt, history[4]!.readAt],
    [record.pages['1']!.readAt, record.pages['2']!.readAt],
  )
  assert.ok(
    history.slice(1).every(entry => entry.readAt! <= entry.at) &&
      new Set(history.slice(1).map(entry => entry.readAt)).size === 4,
  )
  assert.deepEqual(
    history.map(entry => [entry.event, entry.paper, entry.page]),
    [
      ['printed', undefined, undefined],
      ['page-read', 1, 1],
      ['page-read', 1, 2],
      ['page-read', 2, 1],
      ['page-read', 2, 2],
    ],
  )
})

test('a reading is graded as read only when it is sure, a right answer at less, and a doubtful one waits', async () => {
  const data = await sampleData()
  const draws = [0, 2, 4]
  // limit 9, step 4, dividend 21: the right answers are 3, 8 and 4.
  const printing = await createPrinting(
    data,
    { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 1, duplex: false },
    () => draws.shift()!,
  )
  const { sources } = await loadPrinting(data, printing.code)
  const questions = composePaper(printing, sources, printing.papers[0]!).questions
  assert.deepEqual(
    ['loop-count', 'loop-last', 'division'].map(
      key => (questions.get(key) as { answer: number }).answer,
    ),
    [3, 8, 4],
  )
  await readScan(data, await printed(data, printing.code), 'papers.pdf')
  const set = (
    answers: Record<
      string,
      { state: 'read' | 'blank' | 'unclear'; text: string; confidence: number; seen?: number[][] }
    >,
  ) =>
    changeResults(data, printing.code, results => {
      for (const [key, reading] of Object.entries(answers)) {
        recordOf(results, 1).answers[key] = { reading }
      }
      return { events: [], value: undefined }
    })
  const none = chance(0, 0)

  await set({
    // Read as a sure 8, but one network gives the right answer, 3, two chances in a thousand:
    // someone must look.
    'loop-count': { state: 'read', text: '8', confidence: 0.999, seen: [chance(3, 0.002)] },
    // Read as a sure 3, and no network gives the right answer, 8, even one chance in ten thousand:
    // wrong, unseen.
    'loop-last': { state: 'read', text: '3', confidence: 0.999, seen: [chance(8, 0.00001)] },
    // Two digits where the right answer has one cannot be the right answer misread digit for digit.
    division: {
      state: 'read',
      text: '12',
      confidence: 0.999,
      seen: [chance(4, 0.5), chance(4, 0.5)],
    },
    keyword: { state: 'read', text: '1', confidence: 1 },
    'while-zero': { state: 'unclear', text: '0,1', confidence: 0.5 },
  })
  // (Two boxes read as clearly ticked are graded wrong without waiting, below; a doubtful mark
  // beside them waits.)
  assert.deepEqual(await statuses(data, printing.code), {
    'loop-count': 'check',
    'loop-last': 'wrong',
    division: 'wrong',
    keyword: 'correct',
    'while-zero': 'check',
  })
  const paper = (await gradePrinting(data, printing.code)).papers[0]!
  assert.deepEqual([paper.earned, paper.possible, paper.open], [1, 10, 2])
  // A paper with a reading still to check has no total in the grades file, only the answers already
  // graded.
  assert.equal(gradesFile([paper]).split('\n')[1], `${printing.code}-001,,,10,2,,,0,0,1,`)
  // What the instructor is shown beside a box is the question as this paper asked it.
  assert.equal(
    paper.answers.find(answer => answer.key === 'division')!.prompt,
    'What is the value of the C++ expression 21 / 5?',
  )
  // And the right answer shown is this paper's own.
  assert.deepEqual(
    paper.answers.map(answer => answer.expected),
    ['3', '8', '4', 'break', 'True'],
  )

  // A reading that is the right answer is graded right at a confidence short of SURE, down to MATCH
  // and no further. The same confidence in a reading that is not the right answer is not enough to
  // grade it wrong unseen.
  assert.ok(MATCH < SURE)
  const between = (MATCH + SURE) / 2
  await set({
    'loop-count': { state: 'read', text: '3', confidence: between, seen: [none] },
    'loop-last': { state: 'read', text: '8', confidence: MATCH - 0.01, seen: [none] },
    division: { state: 'read', text: '7', confidence: between, seen: [none] },
  })
  assert.deepEqual(Object.values(await statuses(data, printing.code)).slice(0, 3), [
    'correct',
    'check',
    'check',
  ])
  // More than one box clearly ticked is graded as wrong with nobody looking, on either kind of
  // question.
  await set({
    keyword: { state: 'read', text: '0,1', confidence: 1 },
    'while-zero': { state: 'read', text: '0,1', confidence: 1 },
  })
  assert.deepEqual(Object.values(await statuses(data, printing.code)).slice(3), ['wrong', 'wrong'])
})

test('the instructor says what a scanned box holds, can take it back, and a page scanned again keeps it', async () => {
  const data = await sampleData()
  const draws = [0, 2, 4]
  const printing = await createPrinting(
    data,
    { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 1, duplex: false },
    () => draws.shift()!,
  )
  // Nothing can be said of a box on a page that has not been scanned.
  await assert.rejects(
    saveCorrections(data, printing.code, 1, { corrections: { division: '4' } }),
    /page 1 of paper .*-001 has not been scanned/,
  )
  await readScan(data, await printed(data, printing.code), 'papers.pdf')

  // Said and taken back with no scan between, the answer is graded by its reading again: the
  // reading is kept beside what is said.
  await changeResults(data, printing.code, results => {
    recordOf(results, 1).answers.division = {
      reading: { state: 'read', text: '4', confidence: 0.999, seen: [chance(4, 1)] },
    }
    return { events: [], value: undefined }
  })
  await saveCorrections(data, printing.code, 1, { corrections: { division: '7' } })
  assert.equal((await statuses(data, printing.code)).division, 'wrong')
  await saveCorrections(data, printing.code, 1, { corrections: { division: null } })
  assert.equal((await statuses(data, printing.code)).division, 'correct')
  await readScan(data, await printed(data, printing.code), 'second.pdf')
  // Spaces around what is said are dropped.
  await saveCorrections(data, printing.code, 1, {
    name: ' Ada Example ',
    corrections: { division: ' 4 ', keyword: '0', 'while-zero': '0' },
  })
  assert.deepEqual(await statuses(data, printing.code), {
    'loop-count': 'blank',
    'loop-last': 'blank',
    division: 'correct',
    keyword: 'wrong',
    'while-zero': 'correct',
  })
  const graded = (await gradePrinting(data, printing.code)).papers
  assert.equal(
    gradesFile(graded).split('\n')[1],
    `${printing.code}-001,Ada Example,3,10,0,,0,0,2,0,1`,
  )
  // The page is scanned again: it is read anew, and what the instructor said stands.
  await readScan(data, await printed(data, printing.code), 'again.pdf')
  assert.equal((await statuses(data, printing.code)).division, 'correct')
  // Taken back, the answer is graded by its reading again.
  await saveCorrections(data, printing.code, 1, { corrections: { division: null } })
  assert.equal((await statuses(data, printing.code)).division, 'blank')
  // What the instructor says is graded as said: a tick on False is wrong here, a number that is not
  // the answer is wrong even where the reader saw the right one in it, and "nothing is written" is
  // unanswered.
  await changeResults(data, printing.code, results => {
    recordOf(results, 1).answers['loop-count'] = {
      reading: { state: 'read', text: '8', confidence: 0.999, seen: [chance(3, 0.002)] },
    }
    recordOf(results, 1).answers['loop-last'] = {
      reading: { state: 'read', text: '8', confidence: 0.999, seen: [chance(8, 1)] },
    }
    return { events: [], value: undefined }
  })
  assert.deepEqual(
    [
      (await statuses(data, printing.code))['loop-count'],
      (await statuses(data, printing.code))['loop-last'],
    ],
    ['check', 'correct'],
  )
  await saveCorrections(data, printing.code, 1, {
    corrections: { 'loop-count': '8', 'loop-last': '  ', 'while-zero': '1' },
  })
  assert.deepEqual(await statuses(data, printing.code), {
    'loop-count': 'wrong',
    'loop-last': 'blank',
    division: 'blank',
    keyword: 'wrong',
    'while-zero': 'wrong',
  })
  // Scanned again, the page is read anew: the readings written in above give way to the unmarked
  // page's.
  await saveCorrections(data, printing.code, 1, {
    corrections: { 'loop-count': null, 'loop-last': null },
  })
  await readScan(data, await printed(data, printing.code), 'third.pdf')
  assert.deepEqual(
    [
      (await statuses(data, printing.code))['loop-count'],
      (await statuses(data, printing.code))['loop-last'],
    ],
    ['blank', 'blank'],
  )
  // The history keeps every reading and everything the instructor said.
  const history = (
    await readFile(join(printingFolder(data, printing.code), 'history.jsonl'), 'utf8')
  )
    .trim()
    .split('\n')
    .map(
      line => JSON.parse(line) as { at: string; event: string; key?: string; text?: string | null },
    )
  assert.deepEqual(
    history
      .filter(entry => entry.event === 'correction' && entry.key === 'division')
      .map(entry => entry.text),
    ['7', null, '4', null],
  )
  assert.equal(history.filter(entry => entry.event === 'page-read').length, 8)
  assert.deepEqual(
    history.filter(entry => entry.event === 'name').map(entry => (entry as { name?: string }).name),
    ['Ada Example'],
  )
  assert.ok(history.every(entry => !Number.isNaN(Date.parse(entry.at))))

  // What cannot be what is written is refused, and so are a question the paper does not have and an
  // over-long name.
  await assert.rejects(
    saveCorrections(data, printing.code, 1, { corrections: { division: 'fourteen' } }),
    /say what is written/,
  )
  // What the cells hold is graded as Praxis's grader reads it, which takes the number it begins
  // with: an empty cell between digits can be said as a space.
  for (const [said, status] of [
    ['+4', 'correct'],
    ['4e0', 'correct'],
    ['4.', 'correct'],
    ['04', 'correct'],
    ['4cm', 'correct'],
    ['4 1', 'correct'],
    ['1 4', 'wrong'],
    ['four', 'wrong'],
    ['-', 'wrong'],
  ] as const) {
    await saveCorrections(data, printing.code, 1, { corrections: { division: said } })
    assert.equal((await statuses(data, printing.code)).division, status, said)
  }
  await saveCorrections(data, printing.code, 1, { corrections: { division: null } })
  await assert.rejects(
    saveCorrections(data, printing.code, 1, { corrections: { keyword: '3' } }),
    /say what is written/,
  )
  await assert.rejects(
    saveCorrections(data, printing.code, 1, { corrections: { nothing: '1' } }),
    /has no question nothing/,
  )
  await assert.rejects(
    saveCorrections(data, printing.code, 1, { name: 'x'.repeat(201) }),
    /at most 200 characters/,
  )
  await assert.rejects(
    saveCorrections(data, printing.code, 2, { name: 'Nobody' }),
    /has no paper 2/,
  )
  assert.equal((await loadResults(data, printing.code)).papers['1']!.name, 'Ada Example')
})

test('scans read at the same time, and a name saved meanwhile, are all kept', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const file = await printed(data, printing.code)
  const [first, second] = await Promise.all([
    readScan(data, file, 'same.pdf'),
    readScan(data, file, 'same.pdf'),
    saveCorrections(data, printing.code, 2, { name: 'Ada Lovelace' }),
  ])
  // Each scan is kept, though both came under one name.
  assert.equal((await readdir(join(data, 'scans'))).length, 2)
  assert.deepEqual(
    [...first, ...second].map(page => page.error),
    Array.from({ length: 8 }, () => undefined),
  )
  const papers = (await loadResults(data, printing.code)).papers
  assert.equal(papers['2']!.name, 'Ada Lovelace')
  assert.deepEqual(
    [Object.keys(papers['1']!.pages), Object.keys(papers['2']!.pages)],
    [
      ['1', '2'],
      ['1', '2'],
    ],
  )
})

test('a page that is no Egret paper, or of a printing not in the folder, is reported and changes nothing', async () => {
  const data = await sampleData()
  const other = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const elsewhere = await createPrinting(other, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const sheet = createCanvas(850, 1100)
  const pen = sheet.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, 850, 1100)
  // The empty back of a sheet is passed over without complaint, a speck of dust on it or not.
  assert.deepEqual(await readScan(data, sheet.toBuffer('image/png'), 'back.png'), [
    { page: 1, paper: 'blank page, passed over', blank: true },
  ])
  pen.fillStyle = '#000'
  pen.fillRect(300, 500, 2, 2)
  assert.deepEqual(await readScan(data, sheet.toBuffer('image/png'), 'dust.png'), [
    { page: 1, paper: 'blank page, passed over', blank: true },
  ])
  // A back with something written on it is not: a short faint pencil stroke, or one small dark
  // mark, is reported as a page not read.
  for (const [shade, width] of [
    ['#bebebe', 40],
    ['#000', 6],
  ] as const) {
    const back = createCanvas(850, 1100)
    const pencil = back.getContext('2d')
    pencil.fillStyle = '#fff'
    pencil.fillRect(0, 0, 850, 1100)
    pencil.fillStyle = shade
    pencil.fillRect(400, 600, width, 2)
    assert.match(
      (await readScan(data, back.toBuffer('image/png'), 'written.png'))[0]!.error!,
      /no page code found/,
    )
  }
  pen.fillStyle = '#000'
  for (let y = 100; y < 1000; y += 40) pen.fillRect(80, y, 600, 6)
  const stray = await readScan(data, sheet.toBuffer('image/png'), 'stray.png')
  assert.match(stray[0]!.error!, /no page code found/)
  // The page that was not read is kept as a picture beside the scan.
  assert.equal(
    (await readdir(join(data, 'scans'))).filter(name => name.endsWith('-stray.png.unread-1.png'))
      .length,
    1,
  )
  // Nothing kept is ever written over, though a later scan's unread page would have the name of an
  // earlier scan, at one moment on the clock.
  const moment = new Date(0)
  const kept = '1970-01-01T00-00-00-000Z-batch.png.unread-1.png'
  const first = sheet.toBuffer('image/png')
  await readScan(data, first, 'batch.png.unread-1.png', moment)
  await readScan(data, sheet.toBuffer('image/jpeg'), 'batch.png', moment)
  assert.ok((await readFile(join(data, 'scans', kept))).equals(first))
  assert.deepEqual(
    (await readdir(join(data, 'scans'))).filter(name => name.startsWith('1970')).sort(),
    [
      '1970-01-01T00-00-00-000Z-2-batch.png.unread-1.png',
      '1970-01-01T00-00-00-000Z-batch.png',
      kept,
      `${kept}.unread-1.png`,
    ].sort(),
  )
  // A file that is no scan at all is reported too.
  assert.match(
    (await readScan(data, Buffer.from('not a scan'), 'notes.txt'))[0]!.error!,
    /^notes\.txt is not a PDF, PNG or JPEG that can be opened here/,
  )
  const foreign = await readScan(data, await printed(other, elsewhere.code), 'foreign.pdf')
  assert.ok(
    foreign.every(
      page =>
        page.error ===
        `the page belongs to printing ${elsewhere.code}, which is not in this data folder`,
    ),
    JSON.stringify(foreign),
  )
  assert.deepEqual((await loadResults(data, printing.code)).papers, {})
})

test("a paper with one page scanned has no total, and its other page's answers no grade", async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const [front] = await pagesOf(await printed(data, printing.code))
  assert.deepEqual(await readScan(data, pngFrom(front!.gray), 'front.png'), [
    { page: 1, printing: printing.code, paper: `${printing.code}-001 page 1` },
  ])
  assert.deepEqual(await statuses(data, printing.code), {
    'loop-count': 'blank',
    'loop-last': 'blank',
    division: 'blank',
    keyword: 'missing',
    'while-zero': 'missing',
  })
  const paper = (await gradePrinting(data, printing.code)).papers[0]!
  // Its two answers on the page not scanned are not yet graded, and the row says which page is
  // missing.
  assert.deepEqual([paper.scanned, paper.open, paper.unscanned], [true, 2, [2]])
  assert.equal(gradesFile([paper]).split('\n')[1], `${printing.code}-001,,,10,2,2,0,0,0,,`)
  // A page of a paper the printing does not have is reported.
  const more = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const [, , third] = await pagesOf(await printed(data, more.code))
  const fewer = JSON.parse(
    await readFile(join(printingFolder(data, more.code), 'printing.json'), 'utf8'),
  ) as { papers: unknown[] }
  await writeFile(
    join(printingFolder(data, more.code), 'printing.json'),
    JSON.stringify({ ...fewer, papers: fewer.papers.slice(0, 1) }),
  )
  assert.deepEqual(
    (await readScan(data, pngFrom(third!.gray), 'third.png')).map(page => page.error),
    [`printing ${more.code} has no paper 2 page 1`],
  )
  // So is a page beyond the pages its paper has.
  const [, back] = await pagesOf(await printed(data, more.code))
  const one = fewer.papers[0] as { layout: { pages: number } }
  await writeFile(
    join(printingFolder(data, more.code), 'printing.json'),
    JSON.stringify({ ...fewer, papers: [{ ...one, layout: { ...one.layout, pages: 1 } }] }),
  )
  assert.deepEqual(
    (await readScan(data, pngFrom(back!.gray), 'back.png')).map(page => page.error),
    [`printing ${more.code} has no paper 1 page 2`],
  )
})

test('a number read wrong may be a right answer misread within a tolerance or behind a leading zero', () => {
  const seen = (...digits: Array<[number, number]>) =>
    digits.map(([digit, value]) => chance(digit, value))
  // Read 14 where 12 give or take 1 is right, and a network sees a 3 in the second digit: 13 would
  // be right.
  assert.equal(
    couldBeRight(
      { state: 'read', text: '14', confidence: 0.995, seen: seen([1, 1], [3, 0.4]) },
      text => Math.abs(Number(text) - 12) <= 1,
    ),
    true,
  )
  // Read 08 where 3 is right, and a network sees a 3 in the second digit: 03 would be right.
  assert.equal(
    couldBeRight(
      { state: 'read', text: '08', confidence: 0.995, seen: seen([0, 1], [3, 0.4]) },
      text => Number(text) === 3,
    ),
    true,
  )
  assert.equal(
    couldBeRight(
      { state: 'read', text: '08', confidence: 0.995, seen: seen([0, 1], [5, 0.4]) },
      text => Number(text) === 3,
    ),
    false,
  )
  assert.equal(
    couldBeRight({ state: 'read', text: '14', confidence: 0.995 }, () => true),
    false,
  )
  // Six digits with five candidates each are 15,625 ways; every one is tried, and none is the
  // answer -1.
  const five = Array.from({ length: 10 }, (_unused, digit) => (digit < 5 ? 0.1 : 0))
  let tried = 0
  assert.equal(
    couldBeRight(
      {
        state: 'read',
        text: '000000',
        confidence: 0.995,
        seen: Array.from({ length: 6 }, () => five),
      },
      text => {
        tried++
        return Number(text) === -1
      },
    ),
    false,
  )
  assert.equal(tried, 15625)
})

test('the grades file quotes a name with a comma, a quote or a line break, and adds tenths of points exactly', async () => {
  const data = await sampleData()
  const lesson = [
    '# Tenths',
    '',
    ...[1, 2, 3].flatMap(n => [
      `:::true-false{id="t${n}" prompt="Statement ${n} holds." answer="true" points="0.${n}"}`,
      ':::',
      '',
    ]),
  ].join('\n')
  await mkdir(join(data, 'quizzes', 'tenths'), { recursive: true })
  await writeFile(join(data, 'quizzes', 'tenths', 'lesson.md'), lesson)
  const printing = await createPrinting(data, {
    title: 'Tenths',
    parts: [{ quiz: 'tenths' }],
    copies: 4,
    duplex: false,
  })
  await readScan(data, await printed(data, printing.code), 'papers.pdf')
  const names = ['Lovelace, Ada', 'Ada "the Countess"', 'Ada\rLovelace', 'Ada\nLovelace']
  for (const [index, name] of names.entries()) {
    await saveCorrections(data, printing.code, index + 1, {
      name,
      corrections: { t1: '0', t2: '0', t3: '0' },
    })
  }
  assert.equal(
    gradesFile((await gradePrinting(data, printing.code)).papers),
    [
      'paper,name,earned,possible,not yet graded,pages not scanned,q.t1,q.t2,q.t3',
      `${printing.code}-001,"Lovelace, Ada",0.6,0.6,0,,0.1,0.2,0.3`,
      `${printing.code}-002,"Ada ""the Countess""",0.6,0.6,0,,0.1,0.2,0.3`,
      `${printing.code}-003,"Ada\rLovelace",0.6,0.6,0,,0.1,0.2,0.3`,
      `${printing.code}-004,"Ada\nLovelace",0.6,0.6,0,,0.1,0.2,0.3`,
      '',
    ].join('\n'),
  )
})

test('questions called name, or differing only in capitals, are read, graded and pictured apart from the name box and each other', async () => {
  const data = await sampleData()
  const lesson = [
    '# Ids',
    '',
    ...['name', 'Q1', 'q1'].flatMap(id => [
      `:::true-false{id="${id}" prompt="Statement ${id} holds." answer="true" points="1"}`,
      ':::',
      '',
    ]),
    ':::true-false{id="paper" prompt="This statement is false." answer="false" points="1"}',
    ':::',
    '',
  ].join('\n')
  await mkdir(join(data, 'quizzes', 'ids'), { recursive: true })
  await writeFile(join(data, 'quizzes', 'ids', 'lesson.md'), lesson)
  const printing = await createPrinting(data, {
    title: 'Ids',
    parts: [{ quiz: 'ids' }],
    copies: 1,
    duplex: false,
  })
  await readScan(data, await printed(data, printing.code), 'papers.pdf')
  assert.deepEqual(await statuses(data, printing.code), {
    name: 'blank',
    Q1: 'blank',
    q1: 'blank',
    paper: 'blank',
  })
  // Both boxes ticked is said as it is, and is no answer, where False alone would be right.
  await saveCorrections(data, printing.code, 1, {
    name: 'Ada',
    corrections: { name: '0', Q1: '1', paper: '0,1' },
  })
  assert.deepEqual(await statuses(data, printing.code), {
    name: 'correct',
    Q1: 'wrong',
    q1: 'blank',
    paper: 'wrong',
  })
  await saveCorrections(data, printing.code, 1, { corrections: { paper: '1' } })
  assert.equal((await statuses(data, printing.code)).paper, 'correct')
  assert.deepEqual(
    (await gradePrinting(data, printing.code)).papers[0]!.answers.map(answer => answer.expected),
    ['True', 'True', 'True', 'False'],
  )
  // In the grades file a question's column cannot be taken for the paper's own.
  assert.equal(
    gradesFile((await gradePrinting(data, printing.code)).papers),
    `paper,name,earned,possible,not yet graded,pages not scanned,q.name,q.Q1,q.q1,q.paper\n${printing.code}-001,Ada,2,4,0,,1,0,0,1\n`,
  )
  const boxPicture = NAME_CROP
  assert.deepEqual(
    (await readdir(join(printingFolder(data, printing.code), 'crops', '1'))).sort(),
    [boxPicture, cropName('Q1'), cropName('q1'), cropName('name'), cropName('paper')].sort(),
  )
  assert.equal(
    new Set(
      [
        boxPicture,
        cropName('Q1'),
        cropName('q1'),
        cropName('name'),
        cropName('a/b'),
        cropName('a~2f~b'),
      ].map(name => name.toLowerCase()),
    ).size,
    6,
  )
})

test('what the instructor may say is written is whatever fits the paper: a number in the cells, or any printed box', async () => {
  const numeric = { kind: 'numeric' } as never
  const eleven = {
    kind: 'multiple-choice',
    options: Array.from({ length: 11 }, (_unused, index) => `Option ${index}`),
  } as never
  for (const text of [
    '',
    '5',
    '-5',
    '0.5',
    '.5',
    '-.5',
    '5.',
    '-5.',
    '+5',
    '1e3',
    '.12345',
    '123456',
    'four',
    '5x',
    '-',
    '1,2',
    '1 2',
    '1  2 3',
  ]) {
    assert.equal(canBeWritten(numeric, text), true, text)
  }
  for (const text of ['0.12345', '1234567', 'fourteen', '1 2 3 4']) {
    assert.equal(canBeWritten(numeric, text), false, text)
  }
  assert.deepEqual(
    ['0', '10', '11', '-1', 'a', '0,10', '2,5,7', '5,2', '3,3', '0,11', '1,'].map(text =>
      canBeWritten(eleven, text),
    ),
    [true, true, false, false, false, true, true, false, false, false, false],
  )
  assert.deepEqual(
    ['00', '01', '0,01'].map(text => canBeWritten(eleven, text)),
    [false, false, false],
  )
  assert.deepEqual(
    ['0', '1', '2', '0,1'].map(text => canBeWritten({ kind: 'true-false' } as never, text)),
    [true, true, false, true],
  )
})

test("a choice's picture shows its choices whole: a long one to the end of the line, and one that runs on to another line", async () => {
  const data = await sampleData()
  const long =
    'The loop stops as soon as its condition is found false, which is checked before each run of the body and never part way through it, whatever the body does.'
  const lesson = [
    '# Long choices',
    '',
    ':::multiple-choice{id="pick" prompt="Which is so?" answer="1" points="1"}',
    '- Never',
    `- ${long}`,
    ':::',
    '',
    ':::true-false{id="after" prompt="A later question." answer="true" points="1"}',
    ':::',
    '',
  ].join('\n')
  await mkdir(join(data, 'quizzes', 'long-choices'), { recursive: true })
  await writeFile(join(data, 'quizzes', 'long-choices', 'lesson.md'), lesson)
  const printing = await createPrinting(data, {
    title: 'Long choices',
    parts: [{ quiz: 'long-choices' }],
    copies: 1,
    duplex: false,
  })
  await readScan(data, await printed(data, printing.code), 'papers.pdf')
  const boxes = printing.papers[0]!.layout.boxes.filter(box => box.key === 'pick')
  const top = boxes[0]!.rect[1] - 4
  const end = boxes[1]!.rect[1] + boxes[1]!.rect[3]
  const picture = await loadImage(
    join(printingFolder(data, printing.code), 'crops', '1', cropName('pick')),
  )
  const sheet = createCanvas(picture.width, picture.height)
  const pen = sheet.getContext('2d')
  pen.drawImage(picture, 0, 0)
  // Whether anything is printed in a part of the picture, given in points of the page.
  const inked = (x0: number, y0: number, x1: number, y1: number) => {
    const pixels = pen.getImageData(
      Math.round((x0 - 50) * 2),
      Math.round((y0 - top) * 2),
      Math.round((x1 - x0) * 2),
      Math.round((y1 - y0) * 2),
    ).data
    return pixels.some((value, index) => index % 4 === 0 && value < 128)
  }
  // The long choice runs to the right of the page's text, and on to a line below its box; both are
  // in the picture.
  assert.equal(picture.width, (558 - 54 + 8) * 2)
  assert.ok(inked(480, boxes[1]!.rect[1], 558, end), "the end of the long choice's first line")
  assert.ok(inked(80, end + 1, 300, end + 12), "the long choice's second line")
})

test("a choice is shown to the instructor as the paper worded it, with the paper's own values", async () => {
  const data = await sampleData()
  const draws = [0, 2]
  const lesson = [
    '# Choices',
    '',
    '| Name | Value |',
    '| --- | --- |',
    '| `LIMIT` | [[limit]] |',
    '',
    ':::multiple-choice{id="pick" prompt="Which is the limit?" answer="1" points="1"}',
    '- [[step]]',
    '- [[limit]]',
    '- none of these',
    ':::',
    '',
    ':::numeric{id="near" prompt="About how many?" answer="2.5" tolerance="0.5" points="1"}',
    ':::',
    '',
  ].join('\n')
  await mkdir(join(data, 'quizzes', 'choices'), { recursive: true })
  await writeFile(join(data, 'quizzes', 'choices', 'lesson.md'), lesson)
  await writeFile(
    join(data, 'quizzes', 'choices', 'written-quiz-values.json'),
    JSON.stringify({
      variables: [
        { name: 'limit', label: 'Loop limit', kind: 'number', min: 9, max: 15, step: 1 },
        { name: 'step', label: 'Loop step', kind: 'number', min: 2, max: 4, step: 1 },
      ],
      introduction: '',
      questions: {},
    }),
  )
  const printing = await createPrinting(
    data,
    { title: 'Choices', parts: [{ quiz: 'choices' }], copies: 1, duplex: false },
    () => draws.shift()!,
  )
  const answer = (await gradePrinting(data, printing.code)).papers[0]!.answers[0]!
  assert.deepEqual([answer.options, answer.expected], [['4', '9', 'none of these'], '9'])
  assert.equal(
    (await gradePrinting(data, printing.code)).papers[0]!.answers[1]!.expected,
    '2.5 (within 0.5)',
  )
})

test('a paper whose answers are all graded has its total, and its row says which page without questions is not scanned', async () => {
  const data = await sampleData()
  const lesson = [
    '# Long',
    '',
    ...Array.from({ length: 60 }, (_unused, index) => [
      `Paragraph ${index + 1} of the instructions, which run on long enough to fill the first page of the paper.`,
      '',
    ]).flat(),
    ':::true-false{id="last" prompt="This is on the second page." answer="true" points="1"}',
    ':::',
    '',
  ].join('\n')
  await mkdir(join(data, 'quizzes', 'long'), { recursive: true })
  await writeFile(join(data, 'quizzes', 'long', 'lesson.md'), lesson)
  const printing = await createPrinting(data, {
    title: 'Long',
    parts: [{ quiz: 'long' }],
    copies: 1,
    duplex: false,
  })
  const last = printing.papers[0]!.layout.pages
  assert.ok(last > 1)
  assert.deepEqual(
    printing.papers[0]!.layout.boxes.filter(box => box.kind !== 'name').map(box => box.page),
    [last, last],
  )
  await readScan(
    data,
    pngFrom((await pagesOf(await printed(data, printing.code))).at(-1)!.gray),
    'last.png',
  )
  await saveCorrections(data, printing.code, 1, { corrections: { last: '0' } })
  const paper = (await gradePrinting(data, printing.code)).papers[0]!
  assert.deepEqual(
    [paper.earned, paper.open, paper.unscanned],
    [1, 0, Array.from({ length: last - 1 }, (_unused, index) => index + 1)],
  )
  assert.equal(
    gradesFile([paper]).split('\n')[1],
    `${printing.code}-001,,1,1,0,${Array.from({ length: last - 1 }, (_unused, index) => index + 1).join(' ')},1`,
  )
  await readScan(data, await printed(data, printing.code), 'both.pdf')
  assert.equal(
    gradesFile((await gradePrinting(data, printing.code)).papers).split('\n')[1],
    `${printing.code}-001,,1,1,0,,1`,
  )
})

/** A PDF with one page's place in its page list pointed at another object, which is the same length
 * in the file. */
function repoint(pdf: Buffer, page: number, to: (kids: string[]) => string): Buffer {
  const text = pdf.toString('latin1')
  const found = /\/Kids \[([^\]]*)\]/.exec(text)!
  const kids = found[1]!.trim().split(/(?<=R)\s+/)
  const replaced = [...kids]
  replaced[page - 1] = to(kids).padStart(kids[page - 1]!.length, ' ')
  assert.equal(replaced[page - 1]!.length, kids[page - 1]!.length)
  return Buffer.from(
    text.replace(found[1]!, found[1]!.replace(kids[page - 1]!, replaced[page - 1]!)),
    'latin1',
  )
}

test('a page of a PDF that cannot be opened is reported with a warning for the pages after it; a sheet met twice in one file is said', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const pdf = await printed(data, printing.code)
  const broken = await readScan(
    data,
    repoint(pdf, 2, () => '99 0 R'),
    'broken.pdf',
  )
  // The damaged file shows only two of its four pages: the first is read and kept, and the second
  // says what may be missing.
  assert.deepEqual(
    broken.map(page => page.paper),
    [`${printing.code}-001 page 1`, undefined],
  )
  assert.match(
    broken[1]!.error!,
    /^the page could not be opened, and pages after it in broken\.pdf may not have been seen; scan them again: /,
  )
  assert.deepEqual(
    (await gradePrinting(data, printing.code)).papers.map(paper => paper.unscanned),
    [[2], [1, 2]],
  )
  const twice = await readScan(
    data,
    repoint(pdf, 3, kids => kids[0]!),
    'twice.pdf',
  )
  assert.deepEqual(
    twice.map(page => page.paper),
    [
      `${printing.code}-001 page 1`,
      `${printing.code}-001 page 2`,
      `${printing.code}-001 page 1, a second time in this file: this reading replaces the earlier one`,
      `${printing.code}-002 page 2`,
    ],
  )
  // Two pages of one file that are not read are each kept as a picture.
  const sheets = new PDFDocument({ size: 'LETTER', autoFirstPage: false })
  const parts: Buffer[] = []
  sheets.on('data', (part: Buffer) => parts.push(part))
  for (let page = 0; page < 2; page++) {
    sheets.addPage()
    for (let y = 100; y < 700; y += 40) sheets.rect(80, y, 400, 6).fill('#000')
  }
  await new Promise<void>(done => {
    sheets.on('end', () => done())
    sheets.end()
  })
  assert.deepEqual(
    (await readScan(data, Buffer.concat(parts), 'strays.pdf')).map(page =>
      /no page code found/.test(page.error ?? ''),
    ),
    [true, true],
  )
  assert.deepEqual(
    (await readdir(join(data, 'scans')))
      .filter(name => name.includes('-strays.pdf.unread-'))
      .map(name => name.slice(-12))
      .sort(),
    ['unread-1.png', 'unread-2.png'],
  )
  // A results file that is not Egret's is refused, not read as empty.
  await writeFile(
    join(printingFolder(data, printing.code), 'results.json'),
    JSON.stringify({ format: 'something-else', papers: {} }),
  )
  await assert.rejects(gradePrinting(data, printing.code), /unreadable results file/)
})

test('changes made at the same time are all kept, and scans given together are read one after another', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const pdf = await printed(data, printing.code)
  const [front] = await pagesOf(pdf)
  // The whole file is given first and one page of it at the same moment: the file's four pages are
  // read before the page.
  await Promise.all([
    readScan(data, pdf, 'all.pdf'),
    readScan(data, pngFrom(front!.gray), 'one.png'),
  ])
  const scans = (await readFile(join(printingFolder(data, printing.code), 'history.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as { event: string; scan?: string })
    .filter(entry => entry.event === 'page-read')
    .map(entry => entry.scan!.replace(/^.*Z-/, ''))
  assert.deepEqual(scans, ['all.pdf#1', 'all.pdf#2', 'all.pdf#3', 'all.pdf#4', 'one.png#1'])
  // Twelve changes at once, each to its own answer or name: none writes over another.
  const keys = ['loop-count', 'loop-last', 'division', 'keyword', 'while-zero']
  await Promise.all(
    [1, 2].flatMap(paper => [
      saveCorrections(data, printing.code, paper, { name: `Student ${paper}` }),
      ...keys.map(key =>
        saveCorrections(data, printing.code, paper, { corrections: { [key]: '1' } }),
      ),
    ]),
  )
  const papers = (await loadResults(data, printing.code)).papers
  assert.deepEqual(
    [1, 2].map(paper => [
      papers[String(paper)]!.name,
      keys.map(key => papers[String(paper)]!.answers[key]!.correction),
    ]),
    [
      ['Student 1', ['1', '1', '1', '1', '1']],
      ['Student 2', ['1', '1', '1', '1', '1']],
    ],
  )
})

test('the read and grades commands say which paper each page is, count what was not read, and print the grades', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const data = await sampleData()
  execFileSync(process.execPath, ['build.mjs'], { cwd: root, stdio: 'ignore' })
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [join(root, 'dist', 'egret.mjs'), ...args, '--data', data], {
      encoding: 'utf8',
    })
  const code = /Printing ([A-Z2-9]{4}):/.exec(
    run('print', 'sample-quiz', '--copies', '1').stdout,
  )![1]!
  const sheet = join(data, 'back.png')
  const notes = join(data, 'notes.txt')
  const blank = createCanvas(850, 1100)
  const pen = blank.getContext('2d')
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, 850, 1100)
  await writeFile(sheet, blank.toBuffer('image/png'))
  await writeFile(notes, 'not a scan')
  const read = run('read', '--no-names', join(printingFolder(data, code), 'papers.pdf'), sheet)
  assert.deepEqual(
    [read.status, read.stdout, read.stderr],
    [
      0,
      `papers.pdf page 1: ${code}-001 page 1\npapers.pdf page 2: ${code}-001 page 2\nback.png page 1: blank page, passed over\n1 blank page passed over\n`,
      '',
    ],
  )
  const bad = run('read', '--no-names', notes)
  assert.equal(bad.status, 1)
  assert.match(
    bad.stdout,
    /^notes\.txt page 1: NOT READ: notes\.txt is not a PDF, PNG or JPEG that can be opened here/,
  )
  assert.equal(bad.stderr, 'egret: 1 page or file was not read\n')
  assert.equal(
    run('grades', code).stdout,
    `paper,name,earned,possible,not yet graded,pages not scanned,q.loop-count,q.loop-last,q.division,q.keyword,q.while-zero\n${code}-001,,0,10,0,,0,0,0,0,0\n`,
  )
  // A file that is not there is said, and the files after it are still read.
  const gone = run('read', '--no-names', join(data, 'gone.pdf'), sheet)
  assert.equal(gone.status, 1)
  assert.match(
    gone.stdout,
    /^gone\.pdf: NOT READ: ENOENT[^\n]*\nback\.png page 1: blank page, passed over\n1 blank page passed over\n$/,
  )
  // A paper with no page scanned has no row, and the command says how many there are.
  const pair = /Printing ([A-Z2-9]{4}):/.exec(
    run('print', 'sample-quiz', '--copies', '2').stdout,
  )![1]!
  const firstPage = join(data, 'first.png')
  await writeFile(
    firstPage,
    pngFrom(
      (await pagesOf(await readFile(join(printingFolder(data, pair), 'papers.pdf'))))[0]!.gray,
    ),
  )
  run('read', '--no-names', firstPage)
  const part = run('grades', pair)
  assert.deepEqual(
    [part.status, part.stdout.split('\n').length, part.stderr],
    [0, 3, 'egret: 1 of 2 papers has not been scanned and has no row\n'],
  )
  const none = run('grades', 'ZZZZ')
  assert.deepEqual([none.status, none.stderr], [1, `egret: there is no printing ZZZZ in ${data}\n`])
})
