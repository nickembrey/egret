/** The example's course: a few classes, one of them with files, a link and the quiz. */
import PDFDocument from 'pdfkit'
import { addFile, addQuiz } from '../src/course/files'
import { loadCourse, newId } from '../src/course/outline'
import { saveCourse } from '../src/course/save-course'
import type { CourseClass } from '../src/course/schema'

const SLIDES = [
  { title: 'For loops', text: 'Say how often before you start.' },
  { title: 'Three parts', text: 'Where it starts, when it goes on, what changes.' },
  { title: 'Your turn', text: 'How often does the body run when it counts from 3 to 12?' },
]
const HANDOUT =
  'Counting by hand\n\n1. Write down the first value.\n2. Write down the last value the test lets through.\n3. Count the values from one to the other.\n'
const LAB =
  '#include <iostream>\n\nint main() {\n    // Print the even numbers from 2 to 20, one on each line.\n}\n'

export async function makeCourse(data: string): Promise<void> {
  const { course, fingerprint } = await loadCourse(data)
  const loops = meeting('For loops', 'Counting with a loop, and how often its body runs.')
  loops.items.push({
    id: newId(),
    section: 'reading',
    kind: 'link',
    name: 'The for loop, at cppreference',
    url: 'https://en.cppreference.com/w/cpp/language/for',
  })
  const units = [
    unit('First programs', [
      meeting('Printing and variables'),
      meeting('Making choices', 'If and else.'),
    ]),
    unit('Loops', [meeting('While loops'), loops, meeting('Loops in loops')]),
  ]
  await saveCourse(data, fingerprint, { ...course, title: 'Programming in C++', units })
  await addFile(data, loops.id, 'slides', 'For loops.pdf', await slides())
  await addFile(data, loops.id, 'handouts', 'Counting by hand.txt', Buffer.from(HANDOUT))
  await addFile(data, loops.id, 'labs', 'even-numbers.cpp', Buffer.from(LAB))
  await addQuiz(data, loops.id, 'quizzes', 'sample-quiz')
}

const unit = (title: string, classes: CourseClass[]) => ({ id: newId(), title, classes })

const meeting = (title: string, about = ''): CourseClass => ({
  id: newId(),
  title,
  about,
  items: [],
})

/** Slides of a few words each, as a PDF file. */
async function slides(): Promise<Buffer> {
  const pdf = new PDFDocument({ size: [960, 540], margin: 80 })
  const parts: Buffer[] = []
  pdf.on('data', part => parts.push(part))
  const done = new Promise(resolve => pdf.on('end', resolve))
  for (const [index, { title, text }] of SLIDES.entries()) {
    if (index) pdf.addPage()
    pdf.fontSize(54).text(title, 80, 170).fontSize(26).text(text, 80, 260)
  }
  pdf.end()
  await done
  return Buffer.concat(parts)
}
