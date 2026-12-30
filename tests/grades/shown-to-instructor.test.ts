import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { cropName } from '../../src/grades/results'
import { composePaper } from '../../src/printing/compose'
import { loadPrinting } from '../../src/printing/record'
import { addQuiz, sampleData } from '../support/data'
import { gradeOf } from '../support/grading'
import { lesson, trueFalse } from '../support/lessons'
import { print, printingFolder } from '../support/printings'
import { readPrinted } from '../support/scans'

test("a question and its right answer are shown with the paper's own numbers", async () => {
  const data = await sampleData()
  // Limit 9, step 4 and dividend 21.
  const printing = await print(data, { draws: [0, 2, 4] })
  const { sources } = await loadPrinting(data, printing.code)
  const { questions } = composePaper(printing, sources, printing.papers[0]!)
  assert.deepEqual(
    ['loop-count', 'loop-last', 'division'].map(
      key => (questions.get(key) as { answer: number }).answer,
    ),
    [3, 8, 4],
  )
  await readPrinted(data, printing.code)
  const { answers } = await gradeOf(data, printing.code)
  assert.deepEqual(
    answers.map(answer => answer.expected),
    ['3', '8', '4', 'break', 'True'],
  )
  const division = answers.find(answer => answer.key === 'division')!
  assert.equal(division.prompt, 'What is the value of the C++ expression 21 / 5?')
})

const CHOICES = lesson(
  'Choices',
  '| Name | Value |\n| --- | --- |\n| `LIMIT` | [[limit]] |',
  `:::multiple-choice{id="pick" prompt="Which is the limit?" answer="1" points="1"}
- [[step]]
- [[limit]]
- none of these
:::`,
  ':::numeric{id="near" prompt="About how many?" answer="2.5" tolerance="0.5" points="1"}\n:::',
)

test("a choice is shown as the paper worded it, with the paper's own values", async () => {
  const data = await sampleData()
  await addQuiz(data, 'choices', CHOICES, {
    variables: [
      { name: 'limit', label: 'Loop limit', kind: 'number', min: 9, max: 15, step: 1 },
      { name: 'step', label: 'Loop step', kind: 'number', min: 2, max: 4, step: 1 },
    ],
    introduction: '',
    questions: {},
  })
  const { code } = await print(data, { quiz: 'choices', draws: [0, 2] })
  const [pick, near] = (await gradeOf(data, code)).answers
  assert.deepEqual([pick!.options, pick!.expected], [['4', '9', 'none of these'], '9'])
  assert.equal(near!.expected, '2.5 (within 0.5)')
})

const LONG_CHOICE =
  'The loop stops as soon as its condition is found false, which is checked before each run of the body and never part way through it, whatever the body does.'

test("a choice's picture shows the choices whole, one that runs on to another line too", async () => {
  const data = await sampleData()
  const pick = `:::multiple-choice{id="pick" prompt="Which is so?" answer="1" points="1"}
- Never
- ${LONG_CHOICE}
:::`
  const after = trueFalse('after', { prompt: 'A later question.' })
  await addQuiz(data, 'long-choices', lesson('Long choices', pick, after))
  const { code, papers } = await print(data, { quiz: 'long-choices' })
  await readPrinted(data, code)
  const [first, second] = papers[0]!.layout.boxes.filter(box => box.key === 'pick')
  const [, top, , height] = second!.rect
  const { width, isInked } = await openPicture(
    join(printingFolder(data, code), 'crops', '1', cropName('pick')),
    first!.rect[1] - 4,
  )
  // The long choice runs to the right of the page's text, and on to a line below its box.
  assert.equal(width, (558 - 54 + 8) * 2)
  assert.ok(isInked(480, top, 558, top + height), "the end of the long choice's first line")
  assert.ok(isInked(80, top + height + 1, 300, top + height + 12), "the long choice's second line")
})

/** A picture of choices that begins at `top` on its page, and whether anything is printed in a part
 * of it, given in points of the page. */
async function openPicture(file: string, top: number) {
  const picture = await loadImage(file)
  const pen = createCanvas(picture.width, picture.height).getContext('2d')
  pen.drawImage(picture, 0, 0)
  const isInked = (left: number, upper: number, right: number, lower: number) => {
    const pixels = pen.getImageData(
      Math.round((left - 50) * 2),
      Math.round((upper - top) * 2),
      Math.round((right - left) * 2),
      Math.round((lower - upper) * 2),
    ).data
    return pixels.some((value, index) => index % 4 === 0 && value < 128)
  }
  return { width: picture.width, isInked }
}
