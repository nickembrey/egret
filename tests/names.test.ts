import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Gray } from '../src/image'
import { readFiles } from '../src/commands'
import { characters, forgetNameReader, nameReader, namesReport, nameSuggestions, readNames, spell, writingOf, NAME_MODEL } from '../src/names'
import { createPrinting, printingFolder } from '../src/printing'
import { NAME_CROP, gradePrinting, gradesCsv, loadResults, readScan, updatePaper } from '../src/results'
import { matchRoster } from '../src/roster'
import { pngOf } from '../src/scan'
import { pagesOf, sampleData } from './support'

// Made-up names, some of them easy to take for one another.
const ROSTER = ['Ada Example', 'Adam Example', 'José Hernández', "Renée O'Connor", 'Mary-Kate Smith-Jones', 'Li Wei', 'Wei Li', 'Dana Sample', 'Dane Sample', 'Bo Xu']

test('a reading with exactly a student\'s words is that student, whatever the capitals, accents, punctuation or order', () => {
  const means = (text: string) => matchRoster(text, ROSTER).match
  assert.deepEqual(matchRoster('Ada Example', ROSTER), { match: 'Ada Example', score: 1 })
  assert.equal(means('JOSE HERNANDEZ'), 'José Hernández')
  assert.equal(means('josé hernández'), 'José Hernández')
  assert.equal(means('Hernández, José'), 'José Hernández')
  assert.equal(means('Hernandez Jose'), 'José Hernández')
  assert.equal(means('Renee OConnor'), "Renée O'Connor")
  assert.equal(means('mary kate smith jones'), 'Mary-Kate Smith-Jones')
  assert.equal(means('Smith-Jones, Mary-Kate'), 'Mary-Kate Smith-Jones')
  // A roster kept family name first means the same names, and a suffix or a word of many may be put anywhere.
  assert.equal(matchRoster('Jose Hernandez', ['Hernández, José', 'Example, Ada']).match, 'Hernández, José')
  assert.deepEqual([matchRoster('James Smith Jr.', ['Smith, James Jr.']).match, matchRoster('Juan de la Cruz Jr.', ['de la Cruz, Juan Jr.', 'Juan de la Cruz Sr.']).match], ['Smith, James Jr.', 'de la Cruz, Juan Jr.'])
  // Capitals of every alphabet, apostrophes of every kind, and a comma or letters in a wide form.
  assert.deepEqual([matchRoster('ALİ YILDIRIM', ['Ali Yıldırım']).match, matchRoster('O’Connor Renee', ['Renée OʼConnor']).match, matchRoster('Ｌｉ　Ｗｅｉ', ['Li Wei']).match],
    ['Ali Yıldırım', 'Renée OʼConnor', 'Li Wei'])
  // A capital ẞ is ß, and full stops part initials: A.L. is A. L., not Al.
  assert.deepEqual([matchRoster('Anna Groß', ['ANNA GROẞ', 'Anna Grohs']).match, matchRoster('A.L. Green', ['A. L. Green', 'Al Green']).match, matchRoster('Al Green', ['A. L. Green', 'Al Green']).match, matchRoster('James Smith Jr', ['Smith, James Jr.']).match],
    ['ANNA GROẞ', 'A. L. Green', 'Al Green', 'Smith, James Jr.'])
  // An accent typed for an apostrophe, and ß written out in capitals.
  assert.deepEqual([matchRoster('O´Connor Renee', ROSTER).match, matchRoster('ANNA WEISS', ['Anna Weiß']).match, matchRoster('Anna Weiß', ['Weiss, Anna']).match], ["Renée O'Connor", 'Anna Weiß', 'Weiss, Anna'])
})

test('nothing is allowed for a misread letter, words run together or part of a name: such a reading offers nobody', () => {
  for (const read of ['Ada Exampel', 'AdaExample', 'Josè Hernandes', 'MaryKate Smith-Jones', 'SmithJane', 'Renée', 'Li', 'Example', 'Mary-Kate', 'Quentin Zbrowski', '  ']) {
    assert.deepEqual(matchRoster(read, [...ROSTER, 'Jane Smith']), { match: null, score: 0 }, read)
  }
  // Not a name without its initial, on either side, nor one with a word more.
  assert.deepEqual([matchRoster('Smith', ['J. Smith']).match, matchRoster('J. Smith', ['Smith']).match, matchRoster('Ada B Example', ['Ada Example']).match], [null, null, null])
  // Nor a different name made of the same letters by parting them elsewhere.
  assert.equal(matchRoster('Bell Anna', ['Ann Abell', 'Anna Ball']).match, null)
  // Nor a name in another script whose letters differ by a mark: the voicing mark of kana makes another letter.
  assert.deepEqual([matchRoster('ヤマクチ カスヒテ', ['ヤマグチ カズヒデ']).match, matchRoster('ヤマグチ カズヒデ', ['ヤマグチ カズヒデ', 'ヤマクチ カスヒテ']).match, matchRoster('ﾔﾏｸﾞﾁ ｶｽﾞﾋﾃﾞ', ['ヤマグチ カズヒデ']).match],
    [null, 'ヤマグチ カズヒデ', 'ヤマグチ カズヒデ'])
  assert.deepEqual(matchRoster('Ada Example', []), { match: null, score: 0 })
})

test('every line of the roster is a student, and when a reading\'s words are those of two, the line as written or the order read decides, or nobody is offered', () => {
  // The very same line twice is one student.
  assert.equal(matchRoster('Bo Xu', [...ROSTER, 'Bo Xu']).match, 'Bo Xu')
  // Two lines with the same words that differ at all are two students: by form, by an accent, by a space at the end.
  assert.equal(matchRoster('Jose Hernandez', [...ROSTER, 'HERNANDEZ, JOSE']).match, null)
  const alike = ['Ana Pena', 'Ana Peña']
  assert.deepEqual([matchRoster('Ana Peña', alike).match, matchRoster('Ana Pena', alike).match, matchRoster('ana pena', alike).match], ['Ana Peña', 'Ana Pena', null])
  assert.equal(matchRoster('ANA PEÑA', ['Ana Peña', 'Ana Peña ']).match, null)
  // ß and ss are the same words, so a reading in capitals could be either of two such students.
  assert.deepEqual([matchRoster('ANNA WEISS', ['Anna Weiß', 'Anna Weiss']).match, matchRoster('Anna Weiß', ['Anna Weiß', 'Anna Weiss']).match], [null, 'Anna Weiß'])
  // The same two words in the other order: the order read decides, a comma putting the family name first, in any form of comma.
  assert.deepEqual(['Li Wei', 'Wei Li', 'Wei, Li', 'Wei，Li', 'LI WEI'].map(read => matchRoster(read, ROSTER).match), ['Li Wei', 'Wei Li', 'Li Wei', 'Li Wei', 'Li Wei'])
})

test('the model\'s character list and its output are read as the model publishes them', () => {
  const alphabet = characters(['PostProcess:', '  name: CTCLabelDecode', '  character_dict:', "  - '!'", "  - ''''", '  - a', '  - é', "  - '1'", ''].join('\n'))
  assert.deepEqual(alphabet, ['', '!', "'", 'a', 'é', '1', ' '])
  assert.throws(() => characters('PostProcess:\n  name: CTCLabelDecode\n'), /no character list/)
  // Seven steps over seven outputs: é, é again (one letter), nothing, a, a space, a, a after nothing (a second a).
  const steps = [4, 4, 0, 3, 6, 3, 0, 3], scores = new Float32Array(steps.length * 7)
  steps.forEach((choice, step) => { scores[step * 7 + choice] = 0.9 })
  assert.equal(spell(scores, steps.length, 7, alphabet), 'éa aa')
  assert.throws(() => spell(scores, steps.length, 7, alphabet.slice(1)), /does not fit its model/)
})

/** A picture of the name box as readScan keeps it: 750 by 102, its printed outline at the edge, on scan-grey paper. */
function nameBox(ink: Array<[left: number, top: number, width: number, height: number]>): Gray {
  const width = 750, height = 102, data = new Uint8Array(width * height).fill(244)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (x < 3 || y < 3 || x >= width - 3 || y >= height - 3) data[y * width + x] = 10
  for (const [left, top, wide, tall] of ink) for (let y = top; y < top + tall; y++) data.fill(30, y * width + left, y * width + left + wide)
  return { width, height, data }
}

test('the writing is cut out of the name box without the box\'s outline, and an empty box is known to be empty', () => {
  assert.equal(writingOf(nameBox([])), null)
  // A speck of dust is not writing.
  assert.equal(writingOf(nameBox([[400, 50, 2, 2]])), null)
  // Two strokes 20 pixels tall, 200 pixels from end to end: cut out with a tenth of their height around them.
  const writing = writingOf(nameBox([[100, 40, 60, 20], [240, 40, 60, 20]]))!
  assert.deepEqual([writing.width, writing.height], [204, 24])
  assert.equal(writing.data[0], 255, 'paper is white')
  assert.ok(writing.data[12 * 204 + 30]! < 60, 'ink stays dark')
  assert.equal(writing.data[12 * 204 + 100], 255, 'between the strokes is paper')
  // A sliver of the outline showing along the top of a page that sits slightly off is not writing; a stroke of the same size lower down is.
  assert.equal(writingOf(nameBox([[100, 9, 400, 2]])), null)
  assert.deepEqual([writingOf(nameBox([[100, 50, 400, 2]]))!.width, writingOf(nameBox([[100, 50, 400, 2]]))!.height], [400, 2])
})

const missingPackage = () => Promise.reject(Object.assign(new Error("Cannot find package 'onnxruntime-web' imported from Egret"), { code: 'ERR_MODULE_NOT_FOUND' }))
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
/** A small stand-in for the published model: two files with their true sizes and sums. */
const DESCRIPTION = Buffer.from(['PostProcess:', '  character_dict:', '  - A', '  - d', '  - a', ''].join('\n')), WEIGHTS = Buffer.from('stand-in weights')
const SMALL = { repository: 'made-up/model', revision: 'abc123', megabytes: 1,
  files: [{ name: 'inference.onnx', bytes: WEIGHTS.length, sha256: sha(WEIGHTS) }, { name: 'inference.yml', bytes: DESCRIPTION.length, sha256: sha(DESCRIPTION) }] }
const serve = (asked: string[]) => (url: string) => {
  asked.push(url)
  const bytes = url.endsWith('.yml') ? DESCRIPTION : WEIGHTS
  return Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer) })
}
/** A stand-in for the runtime that writes "Ada" whatever it is shown, and notes what it was shown. */
const runtime = (shown: Array<{ dims: number[]; darkest: number }>) => () => Promise.resolve({
  env: { wasm: {} },
  Tensor: class { constructor(public type: string, public data: Float32Array, public dims: number[]) {} },
  InferenceSession: { create: (model: Uint8Array) => {
    assert.ok(Buffer.from(model).equals(WEIGHTS))
    return Promise.resolve({ inputNames: ['x'], run: (feeds: Record<string, unknown>) => {
      const tensor = feeds.x as { data: Float32Array; dims: number[] }
      shown.push({ dims: tensor.dims, darkest: Math.min(...tensor.data) })
      // Steps A, d, a over the five outputs: none, A, d, a, space.
      const scores = new Float32Array(3 * 5); [1, 2, 3].forEach((choice, step) => { scores[step * 5 + choice] = 1 })
      return Promise.resolve({ out: { data: scores, dims: [1, 3, 5] } })
    } })
  } },
} as never)

test('the model is fetched once, checked and kept, a file that is not it is never written over, and the picture reaches the model as it asks', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'egret-model-')), asked: string[] = [], shown: Array<{ dims: number[]; darkest: number }> = []
  forgetNameReader()
  const reader = await nameReader({ folder, model: SMALL, fetch: serve(asked), runtime: runtime(shown) })
  // Both of the model's files are asked for, at its fixed revision, and nothing else.
  assert.deepEqual(asked, ['https://huggingface.co/made-up/model/resolve/abc123/inference.onnx', 'https://huggingface.co/made-up/model/resolve/abc123/inference.yml'])
  assert.deepEqual((await readdir(folder)).sort(), ['inference.onnx', 'inference.yml'])
  // Writing is shown to the model 48 high and at least 320 wide in three planes, dark as -1; an empty box is not shown to it at all.
  assert.equal(await reader(nameBox([[100, 40, 60, 20], [240, 40, 60, 20]])), 'Ada')
  assert.deepEqual(shown.map(tensor => tensor.dims), [[1, 3, 48, 408]])
  assert.ok(shown[0]!.darkest < -0.7)
  assert.equal(await reader(nameBox([])), '')
  // A line far too long and thin to be a name is nothing that can be read, and costs the model no time.
  assert.equal(await reader(nameBox([[20, 50, 700, 4]])), '')
  assert.equal(shown.length, 1)
  // The saved copy is used the next time without asking the network.
  forgetNameReader()
  await nameReader({ folder, model: SMALL, fetch: () => Promise.reject(new Error('the network was asked')), runtime: runtime(shown) })
  // A file of the model's name that is not the published file is someone's own: it is left as it is, nothing is
  // fetched over it, and the reason is said.
  await writeFile(join(folder, 'inference.onnx'), 'my own weights')
  forgetNameReader()
  asked.length = 0
  await assert.rejects(nameReader({ folder, model: SMALL, fetch: serve(asked), runtime: runtime(shown) }), /inference\.onnx is there and is not the name reader's published inference\.onnx; move it away, or set EGRET_MODELS/)
  assert.deepEqual([asked, await readFile(join(folder, 'inference.onnx'), 'utf8'), (await readdir(folder)).sort()], [[], 'my own weights', ['inference.onnx', 'inference.yml']])
  forgetNameReader()
})

test('without the name reader a scan is read as before, the reason is said, and names are typed by hand', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 1, duplex: false })
  const [first] = await pagesOf(await readFile(join(printingFolder(data, printing.code), 'papers.pdf')))
  assert.deepEqual((await readScan(data, pngOf(first!.gray), 'page-1.png')).map(page => page.error), [undefined])
  forgetNameReader()

  // The optional runtime package is not installed.
  const absent = await readNames(data, [printing.code], () => nameReader({ runtime: missingPackage }))
  assert.deepEqual([absent.read, absent.empty, absent.waiting], [0, 0, 1])
  assert.match(absent.unavailable!, /name reader is not available.*onnxruntime-web, is not installed.*npm install/)
  // The package is there and does not load: that is said as it is, not as a package to install.
  const broken = await readNames(data, [printing.code], () => nameReader({ runtime: () => Promise.reject(new Error('bad wasm')) }))
  assert.match(broken.unavailable!, /its runtime \(onnxruntime-web\) did not load: bad wasm/)

  // The package is there but the model cannot be fetched: nothing is kept, and the next try starts afresh.
  const folder = await mkdtemp(join(tmpdir(), 'egret-model-')), asked: string[] = []
  const offline = (url: string) => { asked.push(url); return Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: new Error('getaddrinfo ENOTFOUND huggingface.co') })) }
  const unreachable = await readNames(data, [printing.code], () => nameReader({ folder, fetch: offline, runtime: () => Promise.resolve({} as never) }))
  assert.match(unreachable.unavailable!, /model \(77 MB, fetched once from huggingface\.co.*could not be fetched: fetch failed \(getaddrinfo ENOTFOUND huggingface\.co\)/)
  // The only thing asked of the network is the published model file, at its fixed revision.
  assert.deepEqual(asked, [`https://huggingface.co/${NAME_MODEL.repository}/resolve/${NAME_MODEL.revision}/inference.onnx`])
  const wrong = await readNames(data, [printing.code], () => nameReader({ folder, runtime: () => Promise.resolve({} as never),
    fetch: () => Promise.resolve({ ok: true, status: 200, arrayBuffer: () => Promise.resolve(new ArrayBuffer(12)) }) }))
  assert.match(wrong.unavailable!, /not the file that was published; nothing was kept/)
  assert.deepEqual(await readdir(folder), [])

  // The paper still waits for its name box to be read; it has no name and no guess, and its answers were read all the same.
  assert.deepEqual(await nameSuggestions(data, printing.code), { names: {}, waiting: 1, empty: 0, unscanned: 0 })
  const record = (await loadResults(data, printing.code)).papers['1']!
  assert.deepEqual([record.name, record.nameGuess], ['', undefined])
  assert.ok(Object.keys(record.answers).length > 0)
  assert.ok((await readFile(join(printingFolder(data, printing.code), 'crops', '1', NAME_CROP))).length > 0, 'the picture of the name box is kept for typing the name beside')
  await updatePaper(data, printing.code, 1, { name: 'Ada Example' })
  assert.equal((await gradePrinting(data, printing.code)).papers[0]!.name, 'Ada Example')
  // A named paper is not read, so the reader is not even asked for.
  assert.deepEqual(await readNames(data, [printing.code], () => nameReader({ runtime: missingPackage })), { read: 0, empty: 0, waiting: 0, unscanned: [], problems: [] })
  assert.deepEqual(await nameSuggestions(data, printing.code), { names: {}, waiting: 0, empty: 0, unscanned: 0 })
})

test('a name that was read is a suggestion matched to the roster, never the paper\'s name until the instructor sets it', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 3, duplex: false })
  const pages = await pagesOf(await readFile(join(printingFolder(data, printing.code), 'papers.pdf')))
  for (const paper of [0, 1, 2]) await readScan(data, pngOf(pages[paper * 2]!.gray), `paper-${paper + 1}.png`)
  // A stand-in for the model: what matters here is what is done with what it reads.
  const reads = (...texts: Array<string | Error>) => () => Promise.resolve(() => { const next = texts.shift()!; return next instanceof Error ? Promise.reject(next) : Promise.resolve(next) })

  // Paper 1's name is read, paper 2's box holds nothing readable, and paper 3's picture makes the reader fail: each is said as that.
  const outcome = await readNames(data, [printing.code], reads('EXAMPLE, ADA', '', new Error('the picture is damaged')))
  assert.deepEqual(outcome, { read: 1, empty: 1, waiting: 1, unscanned: [], problems: [`${printing.code}-003: the picture is damaged`] })
  // With no roster the text as read is all there is to offer; the empty box offers nothing and is counted.
  assert.deepEqual(await nameSuggestions(data, printing.code), { names: { 1: { text: 'EXAMPLE, ADA', match: null, score: 0 } }, waiting: 1, empty: 1, unscanned: 0 })
  // Each reading is in the history, with the scan it was read from and when it was read, which is not after its line was written.
  const history = (await readFile(join(printingFolder(data, printing.code), 'history.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line) as { at: string; event: string; paper?: number; scan?: string; readAt?: string; text?: string })
  const named = history.filter(entry => entry.event === 'name-read')
  assert.ok(named.every(entry => !Number.isNaN(Date.parse(entry.readAt!)) && entry.readAt! <= entry.at) && named[0]!.readAt! <= named[1]!.readAt!)
  const scans = (await loadResults(data, printing.code)).papers
  assert.deepEqual(history.filter(entry => entry.event === 'name-read').map(entry => [entry.paper, entry.scan, entry.text, Number.isNaN(Date.parse(entry.at))]),
    [[1, scans['1']!.pages['1']!.scan, 'EXAMPLE, ADA', false], [2, scans['2']!.pages['1']!.scan, '', false]])
  // A roster added afterwards counts at once, without reading the scans again, and is left as the instructor wrote it.
  const roster = 'Ada Example\r\nAdam Example\r\n\r\n'
  await writeFile(join(data, 'roster.txt'), roster)
  const offered = await nameSuggestions(data, printing.code)
  assert.deepEqual(offered.names, { 1: { text: 'EXAMPLE, ADA', match: 'Ada Example', score: 1 } })
  assert.equal(await readFile(join(data, 'roster.txt'), 'utf8'), roster)
  // Nothing has been confirmed, so no paper has a name, on the page or in the grades.
  const graded = (await gradePrinting(data, printing.code)).papers
  assert.deepEqual(graded.map(paper => paper.name), ['', '', ''])
  assert.ok(gradesCsv(graded).split('\n')[1]!.startsWith(`${printing.code}-001,,`))

  // The instructor names paper 1. The reader never touches a named paper again, and offers nothing for it.
  await updatePaper(data, printing.code, 1, { name: 'Adam Example' })
  // Paper 2's first page is scanned again, so its name box is read again, from the new scan; paper 3 is tried again too.
  await readScan(data, pngOf(pages[2]!.gray), 'paper-2-again.png')
  assert.deepEqual(await nameSuggestions(data, printing.code), { names: {}, waiting: 2, empty: 0, unscanned: 0 })
  assert.deepEqual(await readNames(data, [printing.code], reads('Ada Example', 'Dana Sample')), { read: 2, empty: 0, waiting: 0, unscanned: [], problems: [] })
  const after = await loadResults(data, printing.code)
  assert.deepEqual([after.papers['1']!.name, after.papers['2']!.name, after.papers['3']!.name], ['Adam Example', '', ''])
  assert.deepEqual((await nameSuggestions(data, printing.code)).names['2'], { text: 'Ada Example', match: 'Ada Example', score: 1 })
})

test('the name is read from the kept scan the record names: a page scanned again meanwhile is read again, and each reading is in the history as its own scan\'s', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 1, duplex: false })
  const [first] = await pagesOf(await readFile(join(printingFolder(data, printing.code), 'papers.pdf')))
  await readScan(data, pngOf(first!.gray), 'first.png')
  const firstScan = (await loadResults(data, printing.code)).papers['1']!.pages['1']!.scan
  // The reader is given the name box cut from the scan: here it answers with what it was shown.
  const sizes = () => Promise.resolve((picture: Gray) => Promise.resolve(`${picture.width} by ${picture.height}`))
  const box = printing.papers[0]!.layout.boxes.find(candidate => candidate.kind === 'name')!.rect, shown = `${Math.round(box[2] * 3)} by ${Math.round(box[3] * 3)}`
  // While the reader is at work the page is scanned again.
  const slow = () => Promise.resolve(async (picture: Gray) => { await readScan(data, pngOf(first!.gray), 'second.png'); return `${picture.width} by ${picture.height}` })
  assert.deepEqual(await readNames(data, [printing.code], slow), { read: 0, empty: 0, waiting: 1, unscanned: [], problems: [] })
  const record = (await loadResults(data, printing.code)).papers['1']!, secondScan = record.pages['1']!.scan
  assert.deepEqual([record.nameGuess, secondScan === firstScan], [undefined, false])
  const named = async () => (await readFile(join(printingFolder(data, printing.code), 'history.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line) as { event: string; scan?: string; text?: string })
    .filter(entry => entry.event === 'name-read').map(entry => [entry.scan, entry.text])
  assert.deepEqual(await named(), [[firstScan, shown]])
  // One picture of the name box is kept, as last scanned, for the instructor to look at; the reader does not use it.
  const folder = join(printingFolder(data, printing.code), 'crops', '1')
  assert.deepEqual((await readdir(folder)).filter(name => name.startsWith('name')), [NAME_CROP])
  await writeFile(join(folder, NAME_CROP), pngOf({ width: 30, height: 30, data: new Uint8Array(900).fill(255) }))
  assert.deepEqual(await readNames(data, [printing.code], sizes), { read: 1, empty: 0, waiting: 0, unscanned: [], problems: [] })
  assert.deepEqual(await named(), [[firstScan, shown], [secondScan, shown]])
})

test('a paper scanned without the page that has its name box is said, with the page that is wanted', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 2, duplex: false })
  const pages = await pagesOf(await readFile(join(printingFolder(data, printing.code), 'papers.pdf')))
  // Paper 1's second page only, and nothing of paper 2.
  await readScan(data, pngOf(pages[1]!.gray), 'back.png')
  const wanted = [`${printing.code}-001: page 1, which has its name box, has not been scanned`]
  assert.deepEqual(await readNames(data, [printing.code], () => Promise.reject(new Error('the reader was asked for'))), { read: 0, empty: 0, waiting: 0, unscanned: wanted, problems: [] })
  assert.deepEqual(await nameSuggestions(data, printing.code), { names: {}, waiting: 0, empty: 0, unscanned: 1 })
  const said = await readFiles(data, [join(data, 'scans', (await readdir(join(data, 'scans')))[0]!)], { names: true, load: () => Promise.reject(new Error('the reader was asked for')) })
  // A name asked for and not to be read fails the command.
  assert.deepEqual([said.out.at(-1), said.problems], [`names: ${wanted[0]}`, ['1 name was not read; --no-names reads scans without them']])
  // Once it is named by hand, or its first page is scanned, it is no longer said.
  await updatePaper(data, printing.code, 1, { name: 'Ada Example' })
  assert.deepEqual((await readNames(data, [printing.code], () => Promise.reject(new Error('the reader was asked for')))).unscanned, [])
})

test('a kept scan that is gone, or is not the page its record says, is said with the paper, and no name is read from anything else', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 2, duplex: false })
  const pages = await pagesOf(await readFile(join(printingFolder(data, printing.code), 'papers.pdf')))
  await readScan(data, pngOf(pages[0]!.gray), 'one.png')
  await readScan(data, pngOf(pages[2]!.gray), 'two.png')
  const scans = (await readdir(join(data, 'scans'))).sort(), reads = () => Promise.resolve(() => Promise.resolve('Ada Example'))
  // Paper 1's kept scan is put in place of paper 2's, and paper 1's is removed.
  await writeFile(join(data, 'scans', scans.find(name => name.endsWith('-two.png'))!), await readFile(join(data, 'scans', scans.find(name => name.endsWith('-one.png'))!)))
  await rename(join(data, 'scans', scans.find(name => name.endsWith('-one.png'))!), join(data, 'gone.png'))
  const outcome = await readNames(data, [printing.code], reads)
  assert.deepEqual([outcome.read, outcome.empty, outcome.waiting, outcome.problems.length], [0, 0, 2, 2])
  assert.match(outcome.problems[0]!, new RegExp(`^${printing.code}-001: the kept scan .*-one\\.png could not be opened: ENOENT`))
  assert.match(outcome.problems[1]!, new RegExp(`^${printing.code}-002: page 1 of the kept scan .*-two\\.png could not be read again: it is not the page the record says$`))
  assert.deepEqual((await nameSuggestions(data, printing.code)).names, {})
})

test('the read command reads the names of the printings it has just scanned, says what it could not, and keeps its other lines', async () => {
  const data = await sampleData()
  const printing = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 1, duplex: false })
  const other = await createPrinting(data, { title: 'Sample', parts: [{ quiz: 'sample-quiz' }], copies: 1, duplex: false })
  await readScan(data, await readFile(join(printingFolder(data, other.code), 'papers.pdf')), 'other.pdf')
  // Another printing in the folder is damaged; it is not one this command reads, and does not stop it.
  await writeFile(join(printingFolder(data, other.code), 'printing.json'), '{')
  const file = join(printingFolder(data, printing.code), 'papers.pdf'), lines = [`papers.pdf page 1: ${printing.code}-001 page 1`, `papers.pdf page 2: ${printing.code}-001 page 2`]
  const asked: number[] = []
  const said = await readFiles(data, [file], { names: true, load: () => { asked.push(1); return Promise.resolve(() => Promise.resolve('Ada Example')) } })
  assert.deepEqual(said, { out: [...lines, 'names: 1 read, as suggestions; a paper has a name once you set it'], problems: [] })
  assert.equal((await loadResults(data, printing.code)).papers['1']!.nameGuess!.text, 'Ada Example')
  // Asked to leave the names, it does not load the reader at all.
  await updatePaper(data, printing.code, 1, { name: '' })
  const without = await readFiles(data, [file], { names: false, load: () => Promise.reject(new Error('the reader was asked for')) })
  assert.deepEqual(without, { out: lines, problems: [] })
  // When the reader cannot be had the scans are still recorded and said, with the reason for the names.
  const none = await readFiles(data, [file, join(data, 'gone.pdf')], { names: true, load: missingPackage as never })
  assert.deepEqual(none.out.slice(0, 2), lines)
  assert.match(none.out[3]!, /^names: NOT READ \(1\): the name reader is not available: /)
  assert.deepEqual(none.problems, ['1 name was not read; --no-names reads scans without them', '1 page or file was not read'])
  // Names not read fail the command by themselves: the reader missing, or one paper's name box not read.
  const nameless = await readFiles(data, [file], { names: true, load: missingPackage as never })
  assert.deepEqual([nameless.out.length, nameless.problems], [3, ['1 name was not read; --no-names reads scans without them']])
  const unreadable = await readFiles(data, [file], { names: true, load: () => Promise.resolve(() => Promise.reject(new Error('the picture is damaged'))) })
  assert.deepEqual([unreadable.out[2], unreadable.problems], [`names: NOT READ: ${printing.code}-001: the picture is damaged`, ['1 name was not read; --no-names reads scans without them']])
  // When reading the names fails outright, the scans' lines are still said, with the failure.
  const failed = await readFiles(data, [file], { names: true, load: async () => {
    await writeFile(join(printingFolder(data, printing.code), 'results.json'), JSON.stringify({ format: 'something-else' }))
    return () => Promise.resolve('Ada Example')
  } })
  assert.deepEqual(failed.out, lines)
  assert.match(failed.problems.join('\n'), /^the names were not read: .*unreadable results file$/)
  assert.equal(asked.length, 1)
})

test('the read command says how many names were read, which boxes were empty, which were not read and why, and nothing when none waited', () => {
  assert.deepEqual(namesReport({ read: 0, empty: 0, waiting: 0, unscanned: [], problems: [] }), [])
  assert.deepEqual(namesReport({ read: 0, empty: 0, waiting: 0, unscanned: ['ABCD-002: page 1, which has its name box, has not been scanned'], problems: [] }),
    ['names: ABCD-002: page 1, which has its name box, has not been scanned'])
  assert.deepEqual(namesReport({ read: 2, empty: 1, waiting: 1, unscanned: [], problems: ['ABCD-003: the picture could not be opened'] }),
    ['names: 2 read, as suggestions; a paper has a name once you set it', 'names: 1 name box holds nothing that could be read', 'names: NOT READ: ABCD-003: the picture could not be opened'])
  assert.deepEqual(namesReport({ read: 0, empty: 2, waiting: 3, unscanned: [], unavailable: 'the name reader is not available: its runtime is not installed', problems: [] }),
    ['names: 2 name boxes hold nothing that could be read', 'names: NOT READ (3): the name reader is not available: its runtime is not installed'])
})
