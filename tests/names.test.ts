import assert from 'node:assert/strict'
import { readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { pagesOf, printingFolder, sampleData } from './support'
import { readFiles } from '../src/commands/read'
import { saveCorrections } from '../src/grades/corrections'
import { gradePrinting } from '../src/grades/grade-paper'
import { gradesFile } from '../src/grades/grades-file'
import { loadResults, NAME_CROP } from '../src/grades/results'
import { matchStudent } from '../src/names/match-name'
import { namesReport, readNames } from '../src/names/read-names'
import { modelAlphabet, nameReader, textFromScores } from '../src/names/reader'
import { loadRoster, rosterForScreen, saveRoster } from '../src/names/roster'
import { nameSuggestions } from '../src/names/suggestions'
import { cropToWriting } from '../src/names/writing'
import { createPrinting } from '../src/printing/create'
import { pngFrom } from '../src/scan/open-scan'
import type { Gray } from '../src/scan/pixels'
import { readScan } from '../src/scan/read-scan'

// Made-up names, some of them easy to take for one another.
const ROSTER = [
  'Ada Example',
  'Adam Example',
  'José Hernández',
  "Renée O'Connor",
  'Mary-Kate Smith-Jones',
  'Li Wei',
  'Wei Li',
  'Dana Sample',
  'Dane Sample',
  'Bo Xu',
]

test("a reading with exactly a student's words is that student, whatever the capitals, accents, punctuation or order", () => {
  const means = (text: string) => matchStudent(text, ROSTER)
  assert.equal(matchStudent('Ada Example', ROSTER), 'Ada Example')
  assert.equal(means('JOSE HERNANDEZ'), 'José Hernández')
  assert.equal(means('josé hernández'), 'José Hernández')
  assert.equal(means('Hernández, José'), 'José Hernández')
  assert.equal(means('Hernandez Jose'), 'José Hernández')
  assert.equal(means('Renee OConnor'), "Renée O'Connor")
  assert.equal(means('mary kate smith jones'), 'Mary-Kate Smith-Jones')
  assert.equal(means('Smith-Jones, Mary-Kate'), 'Mary-Kate Smith-Jones')
  // A roster kept family name first means the same names, and a suffix or a word of many may be put
  // anywhere.
  assert.equal(
    matchStudent('Jose Hernandez', ['Hernández, José', 'Example, Ada']),
    'Hernández, José',
  )
  assert.deepEqual(
    [
      matchStudent('James Smith Jr.', ['Smith, James Jr.']),
      matchStudent('Juan de la Cruz Jr.', ['de la Cruz, Juan Jr.', 'Juan de la Cruz Sr.']),
    ],
    ['Smith, James Jr.', 'de la Cruz, Juan Jr.'],
  )
  // Capitals of every alphabet, apostrophes of every kind, and a comma or letters in a wide form.
  assert.deepEqual(
    [
      matchStudent('ALİ YILDIRIM', ['Ali Yıldırım']),
      matchStudent('O’Connor Renee', ['Renée OʼConnor']),
      matchStudent('Ｌｉ　Ｗｅｉ', ['Li Wei']),
    ],
    ['Ali Yıldırım', 'Renée OʼConnor', 'Li Wei'],
  )
  // A capital ẞ is ß, and full stops part initials: A.L. is A. L., not Al.
  assert.deepEqual(
    [
      matchStudent('Anna Groß', ['ANNA GROẞ', 'Anna Grohs']),
      matchStudent('A.L. Green', ['A. L. Green', 'Al Green']),
      matchStudent('Al Green', ['A. L. Green', 'Al Green']),
      matchStudent('James Smith Jr', ['Smith, James Jr.']),
    ],
    ['ANNA GROẞ', 'A. L. Green', 'Al Green', 'Smith, James Jr.'],
  )
  // An accent typed for an apostrophe, and ß written out in capitals.
  assert.deepEqual(
    [
      matchStudent('O´Connor Renee', ROSTER),
      matchStudent('ANNA WEISS', ['Anna Weiß']),
      matchStudent('Anna Weiß', ['Weiss, Anna']),
    ],
    ["Renée O'Connor", 'Anna Weiß', 'Weiss, Anna'],
  )
})

test('any other reading is the student fewest letters away, with letters misread, words run together or words left out', () => {
  const closest = (reads: Record<string, string | null>, roster = ROSTER) => {
    for (const [read, student] of Object.entries(reads)) {
      assert.equal(matchStudent(read, roster), student, read)
    }
  }
  closest({
    'Ada Exampel': 'Ada Example',
    AdaExample: 'Ada Example',
    'Josè Hernandes': 'José Hernández',
    'MaryKate Smith-Jones': 'Mary-Kate Smith-Jones',
    Renée: "Renée O'Connor",
    'Mary-Kate': 'Mary-Kate Smith-Jones',
  })
  // Whichever of the words comes first, and whichever is left out, on the paper or in the reading.
  closest(
    { 'Diaz Anna': 'Ana Maria Diaz', 'Ana Dias': 'Ana Maria Diaz', 'Bo Rios Q': 'Rios, Bo' },
    ['Ana Maria Diaz', 'Rios, Bo', 'Cy Teller'],
  )
  // Two students as close as each other are nobody, and so is a reading more than two in five of
  // whose letters are off.
  closest({
    'Dan Sample': null,
    'Bo Rios': null,
    Example: null,
    Sample: null,
    'Quentin Zbrowski': null,
    'Bo Ng': null,
    '  ': null,
  })
  closest({ 'Ada Example': null }, [])
  // The student whose words were read is offered over one whose name merely holds them.
  closest({ 'Bao Tran': 'Bao Tran' }, ['Bao Tran Le', 'Bao Tran'])
  // A line that is no name, of very many words, takes no time to speak of.
  closest({ 'Ada Exampel': 'Ada Example' }, ['a '.repeat(90), 'Ada Example'])
})

test("every line of the roster is a student, and when a reading's words are those of two, the line as written or the order read decides, or nobody is offered", () => {
  // The very same line twice is one student.
  assert.equal(matchStudent('Bo Xu', [...ROSTER, 'Bo Xu']), 'Bo Xu')
  // Two lines with the same words that differ at all are two students: by form, by an accent, by a
  // space at the end.
  assert.equal(matchStudent('Jose Hernandez', [...ROSTER, 'HERNANDEZ, JOSE']), null)
  const alike = ['Ana Pena', 'Ana Peña']
  assert.deepEqual(
    [
      matchStudent('Ana Peña', alike),
      matchStudent('Ana Pena', alike),
      matchStudent('ana pena', alike),
    ],
    ['Ana Peña', 'Ana Pena', null],
  )
  assert.equal(matchStudent('ANA PEÑA', ['Ana Peña', 'Ana Peña ']), null)
  // ß and ss are the same words, so a reading in capitals could be either of two such students.
  assert.deepEqual(
    [
      matchStudent('ANNA WEISS', ['Anna Weiß', 'Anna Weiss']),
      matchStudent('Anna Weiß', ['Anna Weiß', 'Anna Weiss']),
    ],
    [null, 'Anna Weiß'],
  )
  // The same two words in the other order: the order read decides, a comma putting the family name
  // first, in any form of comma.
  assert.deepEqual(
    ['Li Wei', 'Wei Li', 'Wei, Li', 'Wei，Li', 'LI WEI'].map(read => matchStudent(read, ROSTER)),
    ['Li Wei', 'Wei Li', 'Li Wei', 'Li Wei', 'Li Wei'],
  )
})

test('the list of students is roster.txt, a student on each line, saved whole and only over the list its screen read', async () => {
  const data = await sampleData()
  assert.deepEqual((await rosterForScreen(data)).students, [])
  await saveRoster(data, (await rosterForScreen(data)).state, [
    'Abbott, Wren',
    '',
    '  Sol\tHartwell ',
    'Ana Peña',
  ])
  assert.equal(
    await readFile(join(data, 'roster.txt'), 'utf8'),
    'Abbott, Wren\nSol Hartwell\nAna Peña\n',
  )
  const { state } = await rosterForScreen(data)
  // A list written by hand meanwhile is not written over, and nor is one kept when what is sent is
  // no list of names.
  await writeFile(join(data, 'roster.txt'), 'Mina Okafor\r\n')
  await assert.rejects(saveRoster(data, state, ['Sol Hartwell']), /changed elsewhere/)
  for (const wrong of ['Sol Hartwell', [7], ['a'.repeat(201)], undefined]) {
    await assert.rejects(saveRoster(data, (await rosterForScreen(data)).state, wrong))
  }
  assert.deepEqual(await loadRoster(data), ['Mina Okafor'])
})

test("the model's character list and its output are read as the model publishes them", () => {
  const alphabet = modelAlphabet(
    [
      'PostProcess:',
      '  name: CTCLabelDecode',
      '  character_dict:',
      "  - '!'",
      "  - ''''",
      '  - a',
      '  - é',
      "  - '1'",
      '',
    ].join('\n'),
  )
  assert.deepEqual(alphabet, ['', '!', "'", 'a', 'é', '1', ' '])
  assert.throws(() => modelAlphabet('PostProcess:\n  name: CTCLabelDecode\n'), /no character list/)
  // Seven steps over seven outputs: é, é again (one letter), nothing, a, a space, a, a after
  // nothing (a second a).
  const steps = [4, 4, 0, 3, 6, 3, 0, 3]
  const scores = new Float32Array(steps.length * 7)
  steps.forEach((choice, step) => {
    scores[step * 7 + choice] = 0.9
  })
  assert.equal(textFromScores(scores, steps.length, 7, alphabet), 'éa aa')
  assert.throws(
    () => textFromScores(scores, steps.length, 7, alphabet.slice(1)),
    /does not fit its model/,
  )
})

/** A picture of the name box as readScan keeps it: 750 by 102, its printed outline at the edge, on
 * scan-grey paper. */
function nameBox(ink: Array<[left: number, top: number, width: number, height: number]>): Gray {
  const width = 750
  const height = 102
  const data = new Uint8Array(width * height).fill(244)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x < 3 || y < 3 || x >= width - 3 || y >= height - 3) data[y * width + x] = 10
    }
  }
  for (const [left, top, wide, tall] of ink) {
    for (let y = top; y < top + tall; y++) data.fill(30, y * width + left, y * width + left + wide)
  }
  return { width, height, data }
}

test("the writing is cut out of the name box without the box's outline, and an empty box is known to be empty", () => {
  assert.equal(cropToWriting(nameBox([])), null)
  // A speck of dust is not writing.
  assert.equal(cropToWriting(nameBox([[400, 50, 2, 2]])), null)
  // Two strokes 20 pixels tall, 200 pixels from end to end: cut out with a tenth of their height
  // around them.
  const writing = cropToWriting(
    nameBox([
      [100, 40, 60, 20],
      [240, 40, 60, 20],
    ]),
  )!
  assert.deepEqual([writing.width, writing.height], [204, 24])
  assert.equal(writing.data[0], 255, 'paper is white')
  assert.ok(writing.data[12 * 204 + 30]! < 60, 'ink stays dark')
  assert.equal(writing.data[12 * 204 + 100], 255, 'between the strokes is paper')
  // A sliver of the outline showing along the top of a page that sits slightly off is not writing;
  // a stroke of the same size lower down is.
  assert.equal(cropToWriting(nameBox([[100, 9, 400, 2]])), null)
  assert.deepEqual(
    [
      cropToWriting(nameBox([[100, 50, 400, 2]]))!.width,
      cropToWriting(nameBox([[100, 50, 400, 2]]))!.height,
    ],
    [400, 2],
  )
})

/** A name printed in the name box, in the font Egret sets its papers in. */
function printed(name: string): Gray {
  GlobalFonts.registerFromPath(
    createRequire(import.meta.url).resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf'),
    'Printed',
  )
  const box = nameBox([])
  const canvas = createCanvas(box.width, box.height)
  const context = canvas.getContext('2d')
  context.fillStyle = 'white'
  context.fillRect(0, 0, box.width, box.height)
  context.fillStyle = 'black'
  context.font = '40px Printed'
  context.fillText(name, 60, 66)
  const drawn = context.getImageData(0, 0, box.width, box.height).data
  return { ...box, data: box.data.map((paper, at) => Math.min(paper, drawn[at * 4]!)) }
}

test('the model that comes with Egret reads the name in a name box, and nothing where nothing is written', async () => {
  const reader = await nameReader()
  assert.equal(await reader(printed('Ada Example')), 'Ada Example')
  assert.equal(await reader(printed("Renée O'Connor")), "Renée O'Connor")
  assert.equal(await reader(nameBox([])), '')
  // A line far too long and thin to be a name is nothing that can be read.
  assert.equal(await reader(nameBox([[20, 50, 700, 4]])), '')
  assert.equal(await nameReader(), reader, 'the model is loaded once and kept')
})

/** A name reader that does not load. */
const broken = () => Promise.reject(new Error('bad wasm'))

test('when the name reader does not load a scan is read as before, the reason is said, and names are typed by hand', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const [first] = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  assert.deepEqual(
    (await readScan(data, pngFrom(first!.gray), 'page-1.png')).map(page => page.error),
    [undefined],
  )

  assert.deepEqual(await readNames(data, [printing.code], broken), {
    read: 0,
    empty: 0,
    waiting: 1,
    unscanned: [],
    unavailable: 'the name reader did not load: bad wasm',
    problems: [],
  })

  // The paper still waits for its name box to be read; it has no name and no guess, and its answers
  // were read all the same.
  assert.deepEqual(await nameSuggestions(data, printing.code), {
    names: {},
    waiting: 1,
    empty: 0,
    unscanned: 0,
  })
  const record = (await loadResults(data, printing.code)).papers['1']!
  assert.deepEqual([record.name, record.nameGuess], ['', undefined])
  assert.ok(Object.keys(record.answers).length > 0)
  assert.ok(
    (await readFile(join(printingFolder(data, printing.code), 'crops', '1', NAME_CROP))).length > 0,
    'the picture of the name box is kept for typing the name beside',
  )
  await saveCorrections(data, printing.code, 1, { name: 'Ada Example' })
  assert.equal((await gradePrinting(data, printing.code)).papers[0]!.name, 'Ada Example')
  // A named paper is not read, so the reader is not even asked for.
  assert.deepEqual(await readNames(data, [printing.code], broken), {
    read: 0,
    empty: 0,
    waiting: 0,
    unscanned: [],
    problems: [],
  })
  assert.deepEqual(await nameSuggestions(data, printing.code), {
    names: {},
    waiting: 0,
    empty: 0,
    unscanned: 0,
  })
})

test("a name that was read is a suggestion matched to the roster, never the paper's name until the instructor sets it", async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 3,
    duplex: false,
  })
  const pages = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  for (const paper of [0, 1, 2]) {
    await readScan(data, pngFrom(pages[paper * 2]!.gray), `paper-${paper + 1}.png`)
  }
  // A stand-in for the model: what matters here is what is done with what it reads.
  const reads =
    (...texts: Array<string | Error>) =>
    () =>
      Promise.resolve(() => {
        const next = texts.shift()!
        return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
      })

  // Paper 1's name is read, paper 2's box holds nothing readable, and paper 3's picture makes the
  // reader fail: each is said as that.
  const outcome = await readNames(
    data,
    [printing.code],
    reads('EXAMPLE, ADA', '', new Error('the picture is damaged')),
  )
  assert.deepEqual(outcome, {
    read: 1,
    empty: 1,
    waiting: 1,
    unscanned: [],
    problems: [`${printing.code}-003: the picture is damaged`],
  })
  // With no roster the text as read is all there is to offer; the empty box offers nothing and is
  // counted.
  assert.deepEqual(await nameSuggestions(data, printing.code), {
    names: { 1: { text: 'EXAMPLE, ADA', match: null } },
    waiting: 1,
    empty: 1,
    unscanned: 0,
  })
  // Each reading is in the history, with the scan it was read from and when it was read, which is
  // not after its line was written.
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
          scan?: string
          readAt?: string
          text?: string
        },
    )
  const named = history.filter(entry => entry.event === 'name-read')
  assert.ok(
    named.every(entry => !Number.isNaN(Date.parse(entry.readAt!)) && entry.readAt! <= entry.at) &&
      named[0]!.readAt! <= named[1]!.readAt!,
  )
  const scans = (await loadResults(data, printing.code)).papers
  assert.deepEqual(
    history
      .filter(entry => entry.event === 'name-read')
      .map(entry => [entry.paper, entry.scan, entry.text, Number.isNaN(Date.parse(entry.at))]),
    [
      [1, scans['1']!.pages['1']!.scan, 'EXAMPLE, ADA', false],
      [2, scans['2']!.pages['1']!.scan, '', false],
    ],
  )
  // A roster added afterwards counts at once, without reading the scans again, and is left as the
  // instructor wrote it.
  const roster = 'Ada Example\r\nAdam Example\r\n\r\n'
  await writeFile(join(data, 'roster.txt'), roster)
  const offered = await nameSuggestions(data, printing.code)
  assert.deepEqual(offered.names, { 1: { text: 'EXAMPLE, ADA', match: 'Ada Example' } })
  assert.equal(await readFile(join(data, 'roster.txt'), 'utf8'), roster)
  // Nothing has been confirmed, so no paper has a name, on the page or in the grades.
  const graded = (await gradePrinting(data, printing.code)).papers
  assert.deepEqual(
    graded.map(paper => paper.name),
    ['', '', ''],
  )
  assert.ok(gradesFile(graded).split('\n')[1]!.startsWith(`${printing.code}-001,,`))

  // The instructor names paper 1. The reader never touches a named paper again, and offers nothing
  // for it.
  await saveCorrections(data, printing.code, 1, { name: 'Adam Example' })
  // Paper 2's first page is scanned again, so its name box is read again, from the new scan; paper
  // 3 is tried again too.
  await readScan(data, pngFrom(pages[2]!.gray), 'paper-2-again.png')
  assert.deepEqual(await nameSuggestions(data, printing.code), {
    names: {},
    waiting: 2,
    empty: 0,
    unscanned: 0,
  })
  assert.deepEqual(await readNames(data, [printing.code], reads('Ada Example', 'Dana Sample')), {
    read: 2,
    empty: 0,
    waiting: 0,
    unscanned: [],
    problems: [],
  })
  const after = await loadResults(data, printing.code)
  assert.deepEqual(
    [after.papers['1']!.name, after.papers['2']!.name, after.papers['3']!.name],
    ['Adam Example', '', ''],
  )
  assert.deepEqual((await nameSuggestions(data, printing.code)).names['2'], {
    text: 'Ada Example',
    match: 'Ada Example',
  })
})

test("the name is read from the kept scan the record names: a page scanned again meanwhile is read again, and each reading is in the history as its own scan's", async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const [first] = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  await readScan(data, pngFrom(first!.gray), 'first.png')
  const firstScan = (await loadResults(data, printing.code)).papers['1']!.pages['1']!.scan
  // The reader is given the name box cut from the scan: here it answers with what it was shown.
  const sizes = () =>
    Promise.resolve((picture: Gray) => Promise.resolve(`${picture.width} by ${picture.height}`))
  const box = printing.papers[0]!.layout.boxes.find(candidate => candidate.kind === 'name')!.rect
  const shown = `${Math.round(box[2] * 3)} by ${Math.round(box[3] * 3)}`
  // While the reader is at work the page is scanned again.
  const slow = () =>
    Promise.resolve(async (picture: Gray) => {
      await readScan(data, pngFrom(first!.gray), 'second.png')
      return `${picture.width} by ${picture.height}`
    })
  assert.deepEqual(await readNames(data, [printing.code], slow), {
    read: 0,
    empty: 0,
    waiting: 1,
    unscanned: [],
    problems: [],
  })
  const record = (await loadResults(data, printing.code)).papers['1']!
  const secondScan = record.pages['1']!.scan
  assert.deepEqual([record.nameGuess, secondScan === firstScan], [undefined, false])
  const named = async () =>
    (await readFile(join(printingFolder(data, printing.code), 'history.jsonl'), 'utf8'))
      .trim()
      .split('\n')
      .map(line => JSON.parse(line) as { event: string; scan?: string; text?: string })
      .filter(entry => entry.event === 'name-read')
      .map(entry => [entry.scan, entry.text])
  assert.deepEqual(await named(), [[firstScan, shown]])
  // One picture of the name box is kept, as last scanned, for the instructor to look at; the reader
  // does not use it.
  const folder = join(printingFolder(data, printing.code), 'crops', '1')
  assert.deepEqual(
    (await readdir(folder)).filter(name => name.startsWith('name')),
    [NAME_CROP],
  )
  await writeFile(
    join(folder, NAME_CROP),
    pngFrom({ width: 30, height: 30, data: new Uint8Array(900).fill(255) }),
  )
  assert.deepEqual(await readNames(data, [printing.code], sizes), {
    read: 1,
    empty: 0,
    waiting: 0,
    unscanned: [],
    problems: [],
  })
  assert.deepEqual(await named(), [
    [firstScan, shown],
    [secondScan, shown],
  ])
})

test('a paper scanned without the page that has its name box is said, with the page that is wanted', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const pages = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  // Paper 1's second page only, and nothing of paper 2.
  await readScan(data, pngFrom(pages[1]!.gray), 'back.png')
  const wanted = [`${printing.code}-001: page 1, which has its name box, has not been scanned`]
  assert.deepEqual(
    await readNames(data, [printing.code], () =>
      Promise.reject(new Error('the reader was asked for')),
    ),
    { read: 0, empty: 0, waiting: 0, unscanned: wanted, problems: [] },
  )
  assert.deepEqual(await nameSuggestions(data, printing.code), {
    names: {},
    waiting: 0,
    empty: 0,
    unscanned: 1,
  })
  const said = await readFiles(
    data,
    [join(data, 'scans', (await readdir(join(data, 'scans')))[0]!)],
    { names: true, load: () => Promise.reject(new Error('the reader was asked for')) },
  )
  // A name asked for and not to be read fails the command.
  assert.deepEqual(
    [said.lines.at(-1), said.problems],
    [`names: ${wanted[0]}`, ['1 name was not read; --no-names reads scans without them']],
  )
  // Once it is named by hand, or its first page is scanned, it is no longer said.
  await saveCorrections(data, printing.code, 1, { name: 'Ada Example' })
  assert.deepEqual(
    (
      await readNames(data, [printing.code], () =>
        Promise.reject(new Error('the reader was asked for')),
      )
    ).unscanned,
    [],
  )
})

test('a kept scan that is gone, or is not the page its record says, is said with the paper, and no name is read from anything else', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 2,
    duplex: false,
  })
  const pages = await pagesOf(
    await readFile(join(printingFolder(data, printing.code), 'papers.pdf')),
  )
  await readScan(data, pngFrom(pages[0]!.gray), 'one.png')
  await readScan(data, pngFrom(pages[2]!.gray), 'two.png')
  const scans = (await readdir(join(data, 'scans'))).sort()
  const reads = () => Promise.resolve(() => Promise.resolve('Ada Example'))
  // Paper 1's kept scan is put in place of paper 2's, and paper 1's is removed.
  await writeFile(
    join(
      data,
      'scans',
      scans.find(name => name.endsWith('-two.png'))!,
    ),
    await readFile(
      join(
        data,
        'scans',
        scans.find(name => name.endsWith('-one.png'))!,
      ),
    ),
  )
  await rename(
    join(
      data,
      'scans',
      scans.find(name => name.endsWith('-one.png'))!,
    ),
    join(data, 'gone.png'),
  )
  const outcome = await readNames(data, [printing.code], reads)
  assert.deepEqual(
    [outcome.read, outcome.empty, outcome.waiting, outcome.problems.length],
    [0, 0, 2, 2],
  )
  assert.match(
    outcome.problems[0]!,
    new RegExp(`^${printing.code}-001: the kept scan .*-one\\.png could not be opened: ENOENT`),
  )
  assert.match(
    outcome.problems[1]!,
    new RegExp(
      `^${printing.code}-002: page 1 of the kept scan .*-two\\.png could not be read again: it is not the page the record says$`,
    ),
  )
  assert.deepEqual((await nameSuggestions(data, printing.code)).names, {})
})

test('the read command reads the names of the printings it has just scanned, says what it could not, and keeps its other lines', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  const other = await createPrinting(data, {
    title: 'Sample',
    parts: [{ quiz: 'sample-quiz' }],
    copies: 1,
    duplex: false,
  })
  await readScan(
    data,
    await readFile(join(printingFolder(data, other.code), 'papers.pdf')),
    'other.pdf',
  )
  // Another printing in the folder is damaged; it is not one this command reads, and does not stop
  // it.
  await writeFile(join(printingFolder(data, other.code), 'printing.json'), '{')
  const file = join(printingFolder(data, printing.code), 'papers.pdf')
  const lines = [
    `papers.pdf page 1: ${printing.code}-001 page 1`,
    `papers.pdf page 2: ${printing.code}-001 page 2`,
  ]
  const asked: number[] = []
  const said = await readFiles(data, [file], {
    names: true,
    load: () => {
      asked.push(1)
      return Promise.resolve(() => Promise.resolve('Ada Example'))
    },
  })
  assert.deepEqual(said, {
    lines: [...lines, 'names: 1 read, as suggestions; a paper has a name once you set it'],
    problems: [],
  })
  assert.equal((await loadResults(data, printing.code)).papers['1']!.nameGuess!.text, 'Ada Example')
  // Asked to leave the names, it does not load the reader at all.
  await saveCorrections(data, printing.code, 1, { name: '' })
  const without = await readFiles(data, [file], {
    names: false,
    load: () => Promise.reject(new Error('the reader was asked for')),
  })
  assert.deepEqual(without, { lines, problems: [] })
  // When the reader does not load the scans are still recorded and said, with the reason for the
  // names.
  const none = await readFiles(data, [file, join(data, 'gone.pdf')], { names: true, load: broken })
  assert.deepEqual(none.lines.slice(0, 2), lines)
  assert.equal(none.lines[3], 'names: NOT READ (1): the name reader did not load: bad wasm')
  assert.deepEqual(none.problems, [
    '1 name was not read; --no-names reads scans without them',
    '1 page or file was not read',
  ])
  // Names not read fail the command by themselves: the reader not loading, or one paper's name box
  // not read.
  const nameless = await readFiles(data, [file], { names: true, load: broken })
  assert.deepEqual(
    [nameless.lines.length, nameless.problems],
    [3, ['1 name was not read; --no-names reads scans without them']],
  )
  const unreadable = await readFiles(data, [file], {
    names: true,
    load: () => Promise.resolve(() => Promise.reject(new Error('the picture is damaged'))),
  })
  assert.deepEqual(
    [unreadable.lines[2], unreadable.problems],
    [
      `names: NOT READ: ${printing.code}-001: the picture is damaged`,
      ['1 name was not read; --no-names reads scans without them'],
    ],
  )
  // When reading the names fails outright, the scans' lines are still said, with the failure.
  const failed = await readFiles(data, [file], {
    names: true,
    load: async () => {
      await writeFile(
        join(printingFolder(data, printing.code), 'results.json'),
        JSON.stringify({ format: 'something-else' }),
      )
      return () => Promise.resolve('Ada Example')
    },
  })
  assert.deepEqual(failed.lines, lines)
  assert.match(failed.problems.join('\n'), /^the names were not read: .*unreadable results file$/)
  assert.equal(asked.length, 1)
})

test('the read command says how many names were read, which boxes were empty, which were not read and why, and nothing when none waited', () => {
  assert.deepEqual(namesReport({ read: 0, empty: 0, waiting: 0, unscanned: [], problems: [] }), [])
  assert.deepEqual(
    namesReport({
      read: 0,
      empty: 0,
      waiting: 0,
      unscanned: ['ABCD-002: page 1, which has its name box, has not been scanned'],
      problems: [],
    }),
    ['names: ABCD-002: page 1, which has its name box, has not been scanned'],
  )
  assert.deepEqual(
    namesReport({
      read: 2,
      empty: 1,
      waiting: 1,
      unscanned: [],
      problems: ['ABCD-003: the picture could not be opened'],
    }),
    [
      'names: 2 read, as suggestions; a paper has a name once you set it',
      'names: 1 name box holds nothing that could be read',
      'names: NOT READ: ABCD-003: the picture could not be opened',
    ],
  )
  assert.deepEqual(
    namesReport({
      read: 0,
      empty: 2,
      waiting: 3,
      unscanned: [],
      unavailable: 'the name reader did not load: bad wasm',
      problems: [],
    }),
    [
      'names: 2 name boxes hold nothing that could be read',
      'names: NOT READ (3): the name reader did not load: bad wasm',
    ],
  )
})
