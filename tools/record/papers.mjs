/** Papers from the page: printed, handed in, scanned well and badly, read, corrected and graded. */
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import { answer, printedPages, zipOf } from './handed-in.mjs'
import { blankPage, covered, crooked, poor } from './scans.mjs'

const png = canvas => canvas.toBuffer('image/png')
const jpeg = (canvas, quality = 80) => canvas.toBuffer('image/jpeg', quality)

export async function recordPapers(egret) {
  await writeFile(
    join(egret.data, 'roster.txt'),
    'Wren Abbott\nOkafor, Mina\nDev Marlowe\nSol Hartwell\nSol Hartwell-Reyes\n',
  )
  await egret.page(async page => {
    await page.open()
    const sample = await print(page, { quiz: 'sample-quiz', copies: 9 })
    const everything = await print(page, { quiz: 'everything', copies: 2, duplex: true })
    await badPrints(page)
    await scanSample(page, sample)
    await scanEverything(page, everything)
    await notPapers(page)
    await names(page, [sample, everything])
    await corrections(page, sample)
    await pictures(page, sample)
    for (const code of [sample, everything, 'ZZZZ']) {
      await page.get(`/api/printings/${code}`)
      await page.get(`/api/printings/${code}/grades.csv`)
      await page.get(`/files/printings/${code}/papers.pdf`)
    }
    await page.get('/api/printings')
  })
}

const print = async (page, request) => (await page.post('/api/print', request)).value.code

async function badPrints(page) {
  for (const request of [
    {},
    { quiz: 'plain' },
    { quiz: 'plain', copies: 0 },
    { quiz: 'plain', copies: 1.5 },
    { quiz: 'nowhere', copies: 1 },
    { quiz: 'broken', copies: 1 },
    { quiz: 'plain', copies: 1, more: 1 },
  ]) {
    await page.post('/api/print', request)
  }
}

const scan = (page, name, bytes) => page.post(`/api/scans?${new URLSearchParams({ name })}`, bytes)

/** What each student wrote and how the scanner took it, one paper each. A grainy page takes Egret
 * many seconds to read, so only one page of a paper is so. */
const STUDENTS = [
  { name: 'Wren Abbott', scanned: png },
  {
    name: 'Mina Okafor',
    instead: { division: '6', keyword: [0, 1] },
    scanned(canvas, page) {
      const turned = crooked(canvas, { degrees: 1.3, across: 12, down: -9 })
      return jpeg(page === 1 ? poor(turned, {}) : turned)
    },
  },
  {
    name: 'Dev Marlowe',
    instead: { 'loop-last': '', keyword: [] },
    scanned: canvas => png(crooked(canvas, { degrees: 180 })),
  },
  {
    name: 'Sol Hartwell',
    ink: '#b4b8c4',
    scanned: canvas => jpeg(poor(canvas, { grain: 6, seed: 4 })),
  },
  { name: 'Joel Castellan', size: 36, shift: 4, scanned: png },
  { name: 'Anya Petrov', scanned: canvas => png(crooked(canvas, { degrees: 90 })) },
  {
    name: '',
    instead: { division: '-3', 'loop-count': '1.5', 'loop-last': '3 7' },
    scanned: canvas => jpeg(crooked(canvas, { degrees: -2, size: 0.6 }), 60),
  },
  {
    name: 'Priya',
    size: 19,
    shift: -4,
    ink: '#000',
    font: 'Print',
    scanned(canvas, page) {
      const turned = crooked(canvas, { degrees: 0.5, size: 0.6 })
      return jpeg(page === 2 ? poor(turned, { paper: 200, grain: 30, seed: 8 }) : turned, 50)
    },
  },
]

async function scanSample(page, code) {
  const {
    value: { papers },
  } = await page.get(`/api/printings/${code}`)
  const sides = await printedPages(page.egret.data, code)
  for (const side of sides) {
    const student = STUDENTS[side.paper - 1]
    // The ninth paper is never handed in.
    if (!student) continue
    answer(side, papers[side.paper - 1].answers, student)
    await scan(
      page,
      `paper ${side.paper} page ${side.page}.png`,
      student.scanned(side.canvas, side.page),
    )
  }
  // A page scanned again takes the place of the first scan.
  const again = (await printedPages(page.egret.data, code))[1]
  answer(again, papers[0].answers, { instead: { keyword: [2] }, size: 24 })
  await scan(page, 'again.png', png(again.canvas))
}

async function scanEverything(page, code) {
  const {
    value: { papers },
  } = await page.get(`/api/printings/${code}`)
  const sides = await printedPages(page.egret.data, code)
  for (const side of sides) {
    if (side.boxes.length) answer(side, papers[side.paper - 1].answers, { name: 'Dev Marlowe' })
  }
  const [first, second, third] = sides
  await scan(page, 'no corner.png', png(covered(first.canvas, 0, 0, 60, 60)))
  await scan(
    page,
    'no corners.png',
    png(covered(covered(second.canvas, 0, 0, 60, 60), 552, 732, 60, 60)),
  )
  await scan(page, 'no code.png', png(covered(third.canvas, 480, 0, 132, 140)))
  await scan(
    page,
    'whole paper.pdf',
    await asPdf(sides.filter(side => side.paper === 1).map(side => side.canvas)),
  )
  await scan(page, 'as printed.pdf', await printed(page, code))
  const files = {
    'a/one.jpg': jpeg(second.canvas),
    'a/two.txt': Buffer.from('no scan'),
    '__MACOSX/a/._one.jpg': Buffer.from('x'),
    'three.png': Buffer.from('damaged'),
  }
  await page.post('/api/zips', zipOf(files))
  await page.post('/api/zips', Buffer.from('no zip'))
}

async function printed(page, code) {
  const canvases = (await printedPages(page.egret.data, code)).slice(-2).map(side => side.canvas)
  return asPdf(canvases)
}

/** Pages as a scanner saves them: a PDF with a picture on each page. */
async function asPdf(canvases) {
  const pdf = new PDFDocument({ autoFirstPage: false, info: { CreationDate: new Date(0) } })
  const parts = []
  pdf.on('data', part => parts.push(part))
  const ended = new Promise(done => pdf.on('end', done))
  for (const canvas of canvases) {
    pdf
      .addPage({ size: 'LETTER', margin: 0 })
      .image(jpeg(canvas), 0, 0, { width: 612, height: 792 })
  }
  pdf.end()
  await ended
  return Buffer.concat(parts)
}

/** Files that are no paper, and a paper whose printing is not in the data folder. */
async function notPapers(page) {
  const { data } = page.egret
  const gone = await print(page, { quiz: 'plain', copies: 1 })
  const [side] = await printedPages(data, gone)
  await rename(join(data, 'printings', gone), join(data, '..', `gone-${gone}`))
  await scan(page, 'of another folder.png', png(side.canvas))
  await scan(page, 'blank.png', png(blankPage()))
  await scan(page, 'dusty.jpg', jpeg(poor(blankPage(850, 1100), {})))
  const letter = blankPage()
  Object.assign(letter.getContext('2d'), { fillStyle: '#000', font: '40px Print' }).fillText(
    'Dear all,',
    200,
    300,
  )
  await scan(page, 'letter.png', png(letter))
  await scan(page, 'text.png', Buffer.from('not a picture'))
  await scan(page, 'nothing.png', Buffer.alloc(0))
  await scan(page, 'x'.repeat(151), Buffer.from('x'))
}

async function names(page, codes) {
  await page.post('/api/names', { printings: codes })
  await page.post('/api/names', { printings: codes })
  const {
    value: { fingerprint },
  } = await page.get(`/api/printings/${codes[0]}`)
  await page.post('/api/names', { printings: [codes[0]], fingerprint })
  for (const asked of [
    { printings: [codes[0]], fingerprint: 'stale' },
    { printings: codes, fingerprint },
    { printings: [] },
    { printings: ['ZZZZ'] },
    {},
  ]) {
    await page.post('/api/names', asked)
  }
}

async function corrections(page, code) {
  const say = async (paper, said) => {
    const {
      value: { fingerprint },
    } = await page.get(`/api/printings/${code}`)
    await page.post(`/api/printings/${code}/papers/${paper}`, { fingerprint, ...said })
  }
  await say(1, { name: ' Wren  Abbott ' })
  await say(2, { corrections: { division: '4', keyword: '1', 'while-zero': '0' } })
  await say(2, { corrections: { division: null } })
  await say(3, { name: 'Dev Marlowe', corrections: { 'loop-last': '9.50', keyword: '' } })
  for (const wrong of [
    { division: 'x' },
    { keyword: '7' },
    { keyword: '0,1' },
    { 'while-zero': '3' },
    { none: '1' },
    { division: 5 },
    { division: '1'.repeat(20) },
  ]) {
    await say(4, { corrections: wrong })
  }
  for (const wrong of [{}, { name: '' }, { name: 5 }, { corrections: [] }, { more: 1 }]) {
    await say(4, wrong)
  }
  await say(9, { name: 'Not handed in', corrections: { division: '3' } })
  await say(99, { name: 'No such paper' })
  await page.post(`/api/printings/${code}/papers/1`, { fingerprint: 'stale', name: 'x' })
  await page.post(`/api/printings/${code}/papers/1`, { name: 'x' })
  await page.post('/api/printings/ZZZZ/papers/1', { name: 'x' })
}

async function pictures(page, code) {
  const {
    value: { papers, namePicture },
  } = await page.get(`/api/printings/${code}`)
  const picture = (paper, name, scanned) =>
    page.get(
      `/files/printings/${code}/crops/${paper}/${name}?${new URLSearchParams({ scan: scanned })}`,
    )
  for (const paper of papers) {
    await picture(paper.number, namePicture, paper.nameScan ?? '')
    for (const one of paper.answers) await picture(paper.number, one.picture, one.scan ?? '')
  }
  await picture(1, namePicture, 'another scan')
  await picture(1, 'none.png', '')
  await picture(99, namePicture, '')
}
