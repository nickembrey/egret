/** The made-up quizzes of the recording. Together they use everything a quiz may hold, and much
 * that it may not. */
import { zipOf } from './handed-in.mjs'

const question = (kind, id, attributes, choices = []) =>
  `:::${kind}{id="${id}" ${attributes}}\n${choices.map(choice => `- ${choice}\n`).join('')}:::\n`
const number = (id, prompt = 'How many?', more = 'answer="1"') =>
  question('numeric', id, `prompt="${prompt}" ${more}`)
const drawn = (name, min, max, step = 1) => ({
  name,
  label: name.toUpperCase(),
  kind: 'number',
  min,
  max,
  step,
})
const worked = (name, formula) => ({ name, label: name.toUpperCase(), kind: 'calculated', formula })

/** Every kind of text that prints, long enough for several pages. */
const EVERYTHING = `# Everything

Some **bold words**, some *slanted ones*, some \`code < here\`, and https://example.org as written.

1. First, count.
2. Then add **one**.
3. Then stop.

- A point with \`code\`
- Another

| Name | Value |
| --- | --- |
| \`limit\` | 12 |
| **step** | 3 |

---

## Listings

\`\`\`cpp
for (int i = 0; i < 12; i = i + 3) {
    std::cout << i << " is on a line about as long as a listing on paper may have\\n";
}
\`\`\`

${number('count', 'How many lines does it print?', 'answer="4" points="2"')}
${number('half', 'What is half of 5?', 'answer="2.5" tolerance="0.1" points="1.5"')}
${number('below', 'What is 3 minus 7?', 'answer="-4"')}
## Choices

${question('multiple-choice', 'header', 'prompt="Which header does cout need?" answer="0" points="2"', ['iostream', 'string', 'vector', 'cmath'])}
${question('true-false', 'zero', 'prompt="A for loop may run no times at all." answer="false"')}
${Array.from({ length: 12 }, (_, at) => `### Part ${at + 1}\n\nRead this, and then answer.\n\n${number(`part-${at + 1}`, `What is ${at} plus ${at}?`, `answer="${at * 2}"`)}`).join('\n')}
The end.
`

/** Headings under headings, an introduction, and values that each paper draws for itself. */
const ARRAYS = `# Arrays

Every array here has [[size]] elements.

## A. Indexing

Indexes start at zero.

### A.1 First

${number('first', 'What is the first index?')}
### A.2 Last

${number('last', 'What is the last index of the [[size]] elements?')}
## B. Notes

No question stands here.

## C. Length of [[size]]

${number('count', 'How many elements of type [[type]]?')}`
const ARRAY_VALUES = {
  variables: [
    drawn('size', 3, 9),
    { name: 'type', label: 'Type', kind: 'choice', choices: ['int', 'double', 'char'] },
    worked('top', 'size - 1'),
  ],
  introduction: "Your paper's size is [[size]].",
  questions: { last: { answerVariable: 'top' }, count: { answerVariable: 'size' } },
}

const values = (variables, questions = {}) => ({ variables, introduction: '', questions })

/** Every quiz by its folder: the text, the values it draws, and what meta.json says. */
export const QUIZZES = {
  everything: [EVERYTHING, null, { title: 'Everything' }],
  arrays: [ARRAYS, ARRAY_VALUES, { title: 'Arrays' }],
  plain: [
    `Answer each.\n\nThe first.\n\n${number('one')}\nThe second.\n\n${number('two')}\nThe end.\n`,
  ],
  loose: [`${number('early')}\nMore.\n\n## Later\n\n${number('late')}`],
  symbols: [
    `# Symbols\n\n${question('multiple-choice', 'q', 'prompt="What does cout &lt;&lt; &quot;a&quot; print?" answer="1"', ['`a`', 'a', '\\*a\\*'])}`,
  ],
  fenced: [
    `Before.\n\n\`\`\`\`md\n\`\`\`\ninner\n\`\`\`\n\`\`\`\`\n\n${number('a', 'One & two?', 'answer="3" tolerance="0.5" points="2"')}\nAfter.\n`,
  ],
  // Each of these is refused, or can be changed only as text, for a reason of its own.
  empty: ['\n'],
  written: [':::manual{id="m" prompt="Explain." points="2" required="true"}\n:::\n'],
  short: [':::text{id="a" prompt="Say" answer="x"}\n:::\n'],
  broken: ['# Broken\n\n:::numeric{id="a" prompt="x" answer="1"\n:::\n'],
  twice: [`${number('a')}\n${number('a')}`],
  link: [`See [this](https://example.org/x).\n\n${number('a')}`],
  picture: [`![a cat](cat.png)\n\n${number('a')}`],
  formula: [`$$\nx^2\n$$\n\n${number('a')}`],
  'formula-asked': [number('a', 'What is \\\\(2 + 2\\\\)?')],
  diagram: [`\`\`\`mermaid\ngraph TD\n\`\`\`\n\n${number('a')}`],
  aligned: [`| a | b |\n| :-- | --: |\n| 1 | 2 |\n\n${number('a')}`],
  nested: [`- one\n  - two\n\n${number('a')}`],
  ticks: [`- [ ] one\n\n${number('a')}`],
  quoted: [`> said\n\n${number('a')}`],
  wide: [`\`\`\`\nstd::cout << "${'too wide '.repeat(12)}";\n\`\`\`\n\n${number('a')}`],
  html: [`<b>bold</b>\n\n${number('a')}`],
  foreign: [`\u6F22\u5B57\n\n${number('a')}`],
  huge: [number('a', 'How many?', 'answer="123456789"')],
  undefined: [`Use [[missing]] and [[n]].\n\n${number('a')}`, values([drawn('n', 1, 2)])],
  uneven: [
    number('a', 'Half of [[n]]?'),
    values([drawn('n', 1, 3), worked('h', 'n / 7')], { a: { answerVariable: 'h' } }),
  ],
  circular: [
    number('a'),
    values([worked('x', 'y + 1'), worked('y', 'x + 1')], { a: { answerVariable: 'x' } }),
  ],
  'not-json': [number('a'), 'not json'],
  'bad-title': [number('a'), null, 'not json'],
}

/** The three files a quiz's folder holds, by name. One that is not there is left out. */
export function filesOf([lesson, drawnValues = null, meta = null]) {
  const text = given => (typeof given === 'string' ? given : JSON.stringify(given, null, 2))
  return {
    'lesson.md': lesson,
    ...(drawnValues === null ? {} : { 'written-quiz-values.json': text(drawnValues) }),
    ...(meta === null ? {} : { 'meta.json': text(meta) }),
  }
}

const value = (name, min, max) => ({ kind: 'number', name, label: name, min, max, step: '1' })
const asked = (id, prompt, answer, more = {}) => ({
  id,
  kind: 'numeric',
  above: [],
  prompt,
  answer,
  tolerance: '0',
  points: '1',
  ...more,
})
const chosen = (id, prompt, options, answer) => ({
  id,
  kind: 'multiple-choice',
  above: [],
  prompt,
  options,
  answer,
  points: '1',
})

/** Forms as the quiz designer sends them, finished and unfinished, right and wrong. */
export const FORMS = {
  finished: {
    title: 'By form',
    values: [
      value('n', '2', '8'),
      { kind: 'calculated', name: 'twice', label: 'Twice', formula: 'n * 2' },
      { kind: 'choice', name: 'word', label: 'Word', choices: ['red', 'blue'] },
    ],
    questions: [
      asked('a', 'Next after [[n]]?', '[[n]] + 1', {
        above: [
          { kind: 'text', text: 'Read **this** first.' },
          { kind: 'code', text: 'int n = [[n]];', lang: 'cpp' },
        ],
      }),
      asked('b', 'Twice [[n]]?', 'twice', { points: '2.5', tolerance: '0.5' }),
      chosen(
        'c',
        'What does cout << "[[word]]" print?',
        ['`[[word]]`', '#include <iostream>', '*x*'],
        '1',
      ),
      { id: 'd', kind: 'true-false', above: [], prompt: 'It is so.', answer: 'true', points: '1' },
    ],
    end: [{ kind: 'text', text: 'Well done.' }],
  },
  plain: {
    title: 'Without values',
    values: [],
    questions: [asked('a', 'How many?', '4')],
    end: [],
  },
  unanswered: {
    title: 'T',
    values: [],
    questions: [asked('a', 'How many?', ''), chosen('b', 'Which?', ['x', 'y'], '')],
    end: [],
  },
  unasked: { title: 'T', values: [], questions: [asked('a', '', '4')], end: [] },
  quoted: { title: 'T', values: [], questions: [asked('a', 'Say "hi"', '4')], end: [] },
  misnamed: {
    title: 'T',
    values: [value('n', '1', '3')],
    questions: [asked('a', 'How many?', 'm')],
    end: [],
  },
  unformed: {
    title: 'T',
    values: [value('n', '1', '3')],
    questions: [asked('a', 'How many?', 'n +')],
    end: [],
  },
  uneven: {
    title: 'T',
    values: [value('n', '1', '3')],
    questions: [asked('a', 'Half of [[n]]?', 'n / 7')],
    end: [],
  },
  'half-typed': {
    title: 'T',
    values: [{ ...value('n', '', '1x'), step: '' }],
    questions: [asked('a', 'How many?', '1')],
    end: [],
  },
  backwards: {
    title: 'T',
    values: [value('n', '9', '1')],
    questions: [asked('a', 'How many?', 'n')],
    end: [],
  },
  unnamed: {
    title: 'T',
    values: [value('', '1', '9')],
    questions: [asked('a', 'How many?', '1')],
    end: [],
  },
  'same-names': {
    title: 'T',
    values: [value('n', '1', '9'), value('n', '1', '9')],
    questions: [asked('a', 'How many?', 'n')],
    end: [],
  },
  'no-choices': { title: 'T', values: [], questions: [chosen('a', 'Which?', [], '0')], end: [] },
  'bad-points': {
    title: 'T',
    values: [],
    questions: [asked('a', 'How many?', '1', { points: 'two' })],
    end: [],
  },
  unclosed: {
    title: 'T',
    values: [],
    questions: [asked('a', 'How many?', '1', { above: [{ kind: 'text', text: '```\nint x;' }] })],
    end: [],
  },
  unprintable: { title: 'T', values: [], questions: [asked('a', '\u6F22\u5B57?', '1')], end: [] },
  untitled: { title: '', values: [], questions: [asked('a', 'How many?', '1')], end: [] },
  nothing: { title: 'T', values: [], questions: [], end: [] },
}

/** A zip file of quizzes, given as [folder, quiz]. */
export const zipOfQuizzes = quizzes =>
  zipOf(
    Object.fromEntries(
      quizzes.flatMap(([folder, quiz]) =>
        Object.entries(filesOf(quiz)).map(([file, text]) => [
          `${folder}/${file}`,
          Buffer.from(text),
        ]),
      ),
    ),
  )
