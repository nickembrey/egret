/** Made-up quizzes for an exam to draw on. */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { addQuiz, sampleData } from './data'
import { lesson, numeric } from './lessons'
import { quizOf } from './quizzes'

/** Headings with smaller headings under them, and one heading with no question. Each paper draws
 * its own size, so the quiz has an introduction, which stands before this text. */
const ARRAYS = lesson(
  'Arrays',
  'Every array here has [[size]] elements.',
  '## A. Indexing',
  'Indexes start at zero.',
  '### A.1 First',
  numeric('first', { prompt: 'What is the first index?' }),
  '### A.2 Last',
  numeric('last', { prompt: 'What is the last index of the [[size]] elements?' }),
  '## B. Notes',
  'No question stands here.',
  '## C. Length of [[size]]',
  numeric('count', { prompt: 'How many elements?' }),
)

const ARRAY_VALUES = {
  variables: [
    { name: 'size', label: 'Size', kind: 'number', min: 3, max: 9, step: 1 },
    { name: 'top', label: 'Top', kind: 'calculated', formula: 'size - 1' },
  ],
  introduction: "Your paper's size is [[size]].",
  questions: { last: { answerVariable: 'top' } },
}

/** No headings, so an exam chooses each question by itself. */
const PLAIN =
  [
    'Answer each.',
    'The first.',
    numeric('first'),
    'The second.',
    numeric('second'),
    'The end.',
  ].join('\n\n') + '\n'

/** A fresh data folder with three quizzes: the sample, `arrays` and `plain`. As Praxis keeps them,
 * the first two have the title that their text opens with. */
export async function examData(): Promise<string> {
  const data = await sampleData()
  await addQuiz(data, 'arrays', ARRAYS, ARRAY_VALUES)
  await addQuiz(data, 'plain', PLAIN)
  await giveTitle(data, 'sample-quiz', 'Sample: Counting Loops')
  await giveTitle(data, 'arrays', 'Arrays')
  return data
}

const giveTitle = (data: string, slug: string, title: string): Promise<void> =>
  writeFile(join(data, 'quizzes', slug, 'meta.json'), JSON.stringify({ title }))

/** A quiz whose first question stands before its first heading. */
export const questionBeforeHeadings = () =>
  quizOf(['# T', 'Opening.', numeric('a'), 'After.', '## Part', '### Deep', numeric('b')], {
    title: 'T',
  })

/** A quiz of which Egret can print only the first heading and what is under it: there is a link in
 * the second heading, and under the third a widget, which works only on a screen. */
export const partlyPrintable = () =>
  quizOf(
    [
      '## Arithmetic',
      numeric('a'),
      '## [Further](http://example.com) reading',
      numeric('b'),
      '## Simulation',
      '::widget{name="x"}',
      numeric('c'),
    ],
    { slug: 'mixed' },
  )
