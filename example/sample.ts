/** Makes the example's data folder: a small course, and a printing of the sample quiz with papers
 * filled in by a handwriting font, read as scans are. The people and their answers are made up. */
import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import PDFDocument from 'pdfkit'
import { addFile, addQuiz } from '../src/course/files'
import { loadCourse, newId } from '../src/course/outline'
import { saveCourse } from '../src/course/save-course'
import { saveCorrections } from '../src/grades/corrections'
import { gradePrinting } from '../src/grades/grade-paper'
import { type Box, PAGE } from '../src/paper/measurements'
import { createPrinting } from '../src/printing/create'
import { scanPages } from '../src/scan/open-scan'
import { readScan } from '../src/scan/read-scan'

export { FONT_FILES } from '../src/paper/fonts'

/** What each person got wrong or left out; every other answer is the right one. A list is of the
 * boxes ticked. `crowded` is an answer written against the edges of its boxes, which the reader
 * leaves for the instructor to check. */
const PEOPLE: Array<{
  name: string
  typed: boolean
  crowded?: string
  wrote: Record<string, string | number[]>
}> = [
  { name: 'Wren Abbott', typed: true, wrote: {} },
  {
    name: 'Tomas Lindqvist',
    typed: true,
    crowded: 'loop-count',
    wrote: { 'loop-last': '15', keyword: [0] },
  },
  {
    name: 'Priya Raman',
    typed: true,
    crowded: 'loop-last',
    wrote: { division: '', 'while-zero': [0, 1] },
  },
  { name: 'Joel Castellan', typed: false, wrote: { 'loop-count': '7', keyword: [] } },
  { name: 'Mina Okafor', typed: true, wrote: { division: '6' } },
  { name: 'Sol Hartwell', typed: true, crowded: 'division', wrote: {} },
  { name: 'Anya Petrov', typed: false, wrote: { 'while-zero': [1] } },
  { name: 'Dev Marlowe', typed: true, wrote: { 'loop-last': '', 'loop-count': '3' } },
]

const TITLE = 'Counting Loops'

const SLIDES = [
  ['For loops', 'Say how often before you start.'],
  ['Three parts', 'Where it starts, when it goes on, what changes.'],
  ['Your turn', 'How often does the body run when it counts from 3 to 12?'],
]
const HANDOUT =
  'Counting by hand\n\n1. Write down the first value.\n2. Write down the last value the test lets through.\n3. Count the values from one to the other.\n'
const LAB =
  '#include <iostream>\n\nint main() {\n    // Print the even numbers from 2 to 20, one on each line.\n}\n'

/** Slides of a few words each, as a PDF file. */
async function slides(): Promise<Buffer> {
  const pdf = new PDFDocument({ size: [960, 540], margin: 80 })
  const parts: Buffer[] = []
  pdf.on('data', part => parts.push(part))
  const done = new Promise(resolve => pdf.on('end', resolve))
  SLIDES.forEach(([title, text], index) => {
    if (index) pdf.addPage()
    pdf.fontSize(54).text(title!, 80, 170).fontSize(26).text(text!, 80, 260)
  })
  pdf.end()
  await done
  return Buffer.concat(parts)
}

/** A made-up course of a few classes, with the quiz in one of them. */
async function course(data: string): Promise<void> {
  const { course, state } = await loadCourse(data)
  const meeting = (title: string, about: string) => ({ id: newId(), title, about, items: [] })
  const loops = meeting('For loops', 'Counting with a loop, and how often its body runs.')
  loops.items.push({
    id: newId(),
    section: 'reading',
    kind: 'link',
    name: 'The for loop, at cppreference',
    url: 'https://en.cppreference.com/w/cpp/language/for',
  } as never)
  await saveCourse(data, state, {
    ...course,
    title: 'Programming in C++',
    units: [
      {
        id: newId(),
        title: 'First programs',
        classes: [meeting('Printing and variables', ''), meeting('Making choices', 'If and else.')],
      },
      {
        id: newId(),
        title: 'Loops',
        classes: [meeting('While loops', ''), loops, meeting('Loops in loops', '')],
      },
    ],
  })
  await addFile(data, loops.id, 'slides', 'For loops.pdf', await slides())
  await addFile(data, loops.id, 'handouts', 'Counting by hand.txt', Buffer.from(HANDOUT))
  await addFile(data, loops.id, 'labs', 'even-numbers.cpp', Buffer.from(LAB))
  await addQuiz(data, loops.id, 'quizzes', 'sample-quiz')
}

export async function sample(quiz: string, font: string): Promise<Record<string, string>> {
  GlobalFonts.registerFromPath(font, 'Hand')
  const data = await mkdtemp(join(tmpdir(), 'egret-example-'))
  try {
    await cp(quiz, join(data, 'quizzes', 'sample-quiz'), { recursive: true })
    await writeFile(
      join(data, 'quizzes', 'sample-quiz', 'meta.json'),
      JSON.stringify({ title: TITLE }),
    )
    await course(data)
    const { code } = await createPrinting(data, {
      title: TITLE,
      parts: [{ quiz: 'sample-quiz' }],
      copies: PEOPLE.length,
      duplex: false,
    })
    const { printing, papers } = await gradePrinting(data, code)
    const sheets = printing.papers.flatMap((paper, index) =>
      Array.from({ length: paper.layout.pages }, (_, page) => ({
        index,
        page: page + 1,
        boxes: paper.layout.boxes.filter(box => box.page === page + 1),
      })),
    )
    let at = 0
    for await (const { rgba, gray } of scanPages(
      await readFile(join(data, 'printings', code, 'papers.pdf')),
    )) {
      const { index, page, boxes } = sheets[at++]!
      const person = PEOPLE[index]!
      const scale = gray.width / PAGE.width
      const canvas = createCanvas(gray.width, gray.height)
      const pen = canvas.getContext('2d')
      const picture = pen.createImageData(gray.width, gray.height)
      picture.data.set(rgba)
      pen.putImageData(picture, 0, 0)
      pen.scale(scale, scale)
      pen.fillStyle = pen.strokeStyle = '#23304f'
      pen.lineWidth = 1.6
      pen.textAlign = 'center'
      pen.textBaseline = 'middle'
      const write = (
        text: string,
        { rect: [x, y, width, height] }: Box,
        size: number,
        across = 0,
      ) => {
        pen.font = `${size}px Hand`
        pen.fillText(text, x + width / 2 + across, y + height / 2)
      }
      for (const box of boxes) {
        const answer = papers[index]!.answers.find(({ key }) => key === box.key)
        if (box.kind === 'name') {
          write(person.name, box, 26)
        } else if (!answer) {
          throw new Error(`the sample has a box for ${box.key} and no such answer`)
        } else if (box.kind === 'numeric') {
          const crowded = person.crowded === box.key
          write(
            String(person.wrote[box.key] ?? answer.expected)[box.option!] ?? '',
            box,
            crowded ? 34 : 26,
            crowded ? 3 : -2,
          )
        } else if (
          ((person.wrote[box.key] as number[] | undefined) ?? [answer.expectedBox]).includes(
            box.option!,
          )
        ) {
          const [x, y, width, height] = box.rect
          pen.beginPath()
          pen.moveTo(x + 2, y + 2)
          pen.lineTo(x + width - 2, y + height - 1)
          pen.moveTo(x + width - 1, y + 2)
          pen.lineTo(x + 2, y + height - 2)
          pen.stroke()
        }
      }
      for (const read of await readScan(
        data,
        canvas.toBuffer('image/png'),
        `sample-${index + 1}-page-${page}.png`,
      )) {
        if (read.error) throw new Error(read.error)
      }
    }
    for (const [index, person] of PEOPLE.entries()) {
      if (person.typed) await saveCorrections(data, code, index + 1, { name: person.name })
    }
    const files = (await readdir(data, { recursive: true, withFileTypes: true }))
      .filter(file => file.isFile())
      .map(file => join(file.parentPath, file.name))
    return Object.fromEntries(
      await Promise.all(
        files.map(async file => [
          file.slice(data.length + 1),
          (await readFile(file)).toString('base64'),
        ]),
      ),
    )
  } finally {
    await rm(data, { recursive: true })
  }
}
