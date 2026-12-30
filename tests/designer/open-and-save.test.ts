import assert from 'node:assert/strict'
import test from 'node:test'
import { type Block, paperBlocks } from '../../src/quiz/blocks'
import type { FormValue, QuizForm } from '../../src/quiz/editor/form'
import { filesFromForm } from '../../src/quiz/editor/to-files'
import { readQuizFiles } from '../../src/quiz/files'
import type { Inline } from '../../src/quiz/inlines'
import { parseQuiz } from '../../src/quiz/parse'
import { drawValues, fillPlaceholders, materialize } from '../../src/quiz/values'
import { formFromPaper } from '../../ui/designer/form-from-paper'
import { paperFromForm, type Sources } from '../../ui/designer/paper-from-form'
import { sampleData } from '../support/data'
import { formOf, oneToThree, openedForm } from '../support/forms'

const sampleForm = async () =>
  openedForm('sample-quiz', await readQuizFiles(await sampleData(), 'sample-quiz'))

/** A quiz with this text above its question. */
const withText = (text: string, values: FormValue[] = []): QuizForm =>
  formOf(
    { above: [{ kind: 'text', text }], prompt: values.length ? 'With [[n]]?' : 'How many?' },
    values,
  )

/** A form opened on the paper and saved. A block nobody changed is saved as the Markdown it was
 * read from. With `anew` every block is written from the paper, as one that was changed is. */
function saved(form: QuizForm, { anew = false } = {}): QuizForm {
  const sources: Sources = new WeakMap()
  const paper = paperFromForm(form, sources)
  return formFromPaper(paper, anew ? new WeakMap() : sources)
}

/** What a paper of a form shows. Markdown can write words of one style in one piece or in several,
 * which look the same, so such pieces are joined. */
function printed(form: QuizForm) {
  const { lesson, values, meta } = filesFromForm('t', form, null)
  const source = parseQuiz('t', lesson, values, meta)
  const smallest = drawValues(source, () => 0)
  const paper = materialize(source, smallest)
  return {
    title: source.title,
    blocks: paperBlocks(paper).map(withPiecesJoined),
    questions: paper.questions.map(question =>
      fillPlaceholders(JSON.stringify(question), paper.values),
    ),
  }
}

function withPiecesJoined(block: Block): Block {
  switch (block.kind) {
    case 'paragraph':
    case 'heading':
      return { ...block, inlines: joined(block.inlines) }
    case 'list':
      return { ...block, items: block.items.map(joined) }
    case 'table':
      return { ...block, rows: block.rows.map(row => row.map(joined)) }
    default:
      return block
  }
}

function joined(pieces: Inline[]): Inline[] {
  const runs: Inline[] = []
  for (const piece of pieces) {
    const last = runs.at(-1)
    if (last && styleOf(last) === styleOf(piece)) last.text += piece.text
    else runs.push({ ...piece })
  }
  return runs
}

const styleOf = ({ bold, italic, code }: Inline) => [!!bold, !!italic, !!code].join()

/** Checks that each text prints the same after it was opened and saved, left alone or written anew,
 * both in a quiz whose papers are all alike and in one whose papers draw a number. */
function assertPrintsTheSame(...texts: string[]): void {
  for (const text of texts) {
    for (const form of [withText(text), withText(text, oneToThree)]) {
      assert.deepEqual(printed(saved(form)), printed(form), text)
      assert.deepEqual(printed(saved(form, { anew: true })), printed(form), text)
    }
  }
}

test('a quiz opened on the paper and saved is the quiz it was', async () => {
  const form = await sampleForm()
  assert.deepEqual(saved(form), form)
})

test('a quiz prints the same when all of it is written anew', async () => {
  const form = await sampleForm()
  assert.deepEqual(printed(saved(form, { anew: true })), printed(form))
})

test('paragraphs, headings and rules print the same, with the styles of their words', () => {
  assertPrintsTheSame(
    'Plain *words* in **bold**, `code` and ***both***.',
    '# One\n\n### Three with `code`',
    'Two\nlines',
    '***',
  )
})

test('lists stay apart and keep the number they begin with', () => {
  assertPrintsTheSame('- a\n- *b*\n\n* c\n* d\n\n1. e\n2. f\n\n1) g', '7. seven\n8. eight')
})

test('a table keeps its cells, an empty one and one with a bar in it included', () => {
  assertPrintsTheSame('| A | `b|c` |\n| --- | --- |\n| 1 |  |\n| **x** | y \\| z |')
})

test('a listing prints the same, fenced or indented', () => {
  assertPrintsTheSame('```cpp title="x"\nint a;\n```', '    indented')
})

test('signs that could be taken for Markdown stay the signs they are', () => {
  assertPrintsTheSame(
    'std::cout at 10\\:30, a\\:b',
    'a\\*b\\*c, 2 * 3 * 4, snake_case_name, a_b',
    'www.example\\.com and me\\@example.com',
    '\\<iostream\\> &amp;copy; &lt;',
    '\\# no heading',
    '1\\. no list',
    '\\- none',
    'Costs \\$\\$5',
    'a\\[0] = b\\[1]',
  )
})

test('a name in double brackets that is no value of the quiz stays as it is', () => {
  // C++ writes its attributes this way.
  const form = withText('[[nodiscard]] int f();')
  assert.deepEqual(printed(saved(form, { anew: true })), printed(form))
})

test('the place of a value keeps its style, in words, in code, in a table and in a listing', () => {
  const text = 'Take [[n]], **[[n]] more** and `x[[n]]`.\n\n| [[n]] |\n| --- |\n| [[n]] |'
  const form = withText(text, oneToThree)
  form.questions[0]!.above.push({ kind: 'code', text: 'int a[[[n]]];\n\tb();', lang: 'cpp' })
  assert.deepEqual(printed(saved(form, { anew: true })), printed(form))
  let places = 0
  paperFromForm(form, new WeakMap()).descendants(node => {
    if (node.type.name === 'value') places++
  })
  // Six in the text and the listing, and one in the question.
  assert.equal(places, 7)
})

test('what Egret cannot print is shown on the paper as it is written, and saved so', () => {
  for (const text of [
    '[a link](https://example.com)',
    '![x](y.png)',
    '> quoted',
    '- a\n  - b',
    '- [ ] box',
    '| a |\n| :-: |\n| b |',
    '<b>x</b>',
    'a  \nb',
    '$$\nx\n$$',
    '```mermaid\ngraph\n```',
    '~~gone~~',
    '[https://a.b](https://c.d)',
  ]) {
    const form = withText(text)
    const shown = paperFromForm(form, new WeakMap()).firstChild!
    assert.equal(shown.type.name, 'refused', text)
    assert.equal(shown.textContent, text)
    assert.deepEqual(saved(form, { anew: true }), form, text)
  }
})
