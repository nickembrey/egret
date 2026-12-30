import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import type { Node } from 'prosemirror-model'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { addLineAbove, addQuestion, insert, move } from '../ui/designer/blocks'
import { formFromPaper } from '../ui/designer/form-from-paper'
import { keepWhole } from '../ui/designer/keep-whole'
import { keys } from '../ui/designer/keys'
import { paperFromForm, type Sources } from '../ui/designer/paper-from-form'
import { fitPasted } from '../ui/designer/pasting'
import { schema } from '../ui/designer/schema'
import { numbersInWords } from '../ui/designer/values'
import { sampleData } from './support'
import { previewPaper } from '../src/course/preview'
import { type Block, paperBlocks } from '../src/quiz/blocks'
import type { Inline } from '../src/quiz/inlines'
import type { QuizForm } from '../src/quiz/editor/form'
import { openAsForm } from '../src/quiz/editor/same-quiz'
import { filesFromForm } from '../src/quiz/editor/to-files'
import type { QuizFiles } from '../src/quiz/files'
import { parseQuiz } from '../src/quiz/parse'
import { drawValues, fillPlaceholders, materialize } from '../src/quiz/values'

const quiz = (above: string, values: QuizForm['values'] = []): QuizForm => ({
  title: 'T',
  end: [],
  values,
  questions: [
    {
      id: 'a',
      kind: 'numeric',
      above: above ? [{ kind: 'text', text: above }] : [],
      prompt: values.length ? 'With [[n]]?' : 'How many?',
      answer: '1',
      tolerance: '0',
      points: '1',
    },
  ],
})
const n: QuizForm['values'] = [
  { kind: 'number', name: 'n', label: 'N', min: '1', max: '3', step: '1' },
]
/** What a form prints, a run of words in one style as one, however its Markdown says it. */
function prints(form: QuizForm): unknown {
  const made = filesFromForm('t', form, null)
  const source = parseQuiz('t', made.lesson, made.values, made.meta)
  const paper = materialize(
    source,
    drawValues(source, () => 0),
  )
  const joined = (runs: Inline[]) =>
    runs.reduce<Inline[]>((out, run) => {
      const last = out.at(-1)
      const style = (one: Inline) => [!!one.bold, !!one.italic, !!one.code].join()
      if (last && style(last) === style(run)) last.text += run.text
      else out.push({ ...run })
      return out
    }, [])
  const plain = (block: Block): unknown =>
    'inlines' in block
      ? { ...block, inlines: joined(block.inlines) }
      : block.kind === 'list'
        ? { ...block, items: block.items.map(joined) }
        : block.kind === 'table'
          ? { ...block, rows: block.rows.map(row => row.map(joined)) }
          : block
  return [
    source.title,
    paperBlocks(paper).map(plain),
    paper.questions.map(one => fillPlaceholders(JSON.stringify(one), paper.values)),
  ]
}
/** A form opened on the paper and saved: as it is, and with every block written anew as if it had
 * been changed. */
const through = (form: QuizForm, anew = false): QuizForm => {
  const sources: Sources = new WeakMap()
  const doc = paperFromForm(form, sources)
  return formFromPaper(doc, anew ? new WeakMap() : sources)
}

test('a quiz opened on the paper and saved is the quiz it was, and prints the same when all of it is written anew', async () => {
  const at = join(await sampleData(), 'quizzes', 'sample-quiz')
  const files: QuizFiles = {
    lesson: await readFile(join(at, 'lesson.md'), 'utf8'),
    values: await readFile(join(at, 'written-quiz-values.json'), 'utf8'),
    meta: null,
  }
  const made = openAsForm('sample-quiz', files)
  const form = 'form' in made ? made.form : assert.fail(made.why)
  assert.deepEqual(through(form), form)
  assert.deepEqual(prints(through(form, true)), prints(form))
  for (const text of [
    'Plain *words* in **bold**, `code` and ***both***.',
    '# One\n\n### Three with `code`',
    'Two\nlines',
    '- a\n- *b*\n\n* c\n* d\n\n1. e\n2. f\n\n1) g',
    '7. seven\n8. eight',
    '| A | `b|c` |\n| --- | --- |\n| 1 |  |\n| **x** | y \\| z |',
    '***',
    '```cpp title="x"\nint a;\n```',
    '    indented',
    'std::cout at 10\\:30, a\\:b',
    'a\\*b\\*c, 2 * 3 * 4, snake_case_name, a_b',
    'www.example\\.com and me\\@example.com',
    '\\<iostream\\> &amp;copy; &lt;',
    '\\# no heading',
    '1\\. no list',
    '\\- none',
    'Costs \\$\\$5',
    'a\\[0] = b\\[1]',
  ]) {
    for (const values of [[], n]) {
      for (const anew of [false, true]) {
        assert.deepEqual(
          prints(through(quiz(text, values), anew)),
          prints(quiz(text, values)),
          text,
        )
      }
    }
  }
  // A name in brackets that is no value's is a C++ attribute, and stays one.
  assert.deepEqual(
    prints(through(quiz('[[nodiscard]] int f();'), true)),
    prints(quiz('[[nodiscard]] int f();')),
  )
  // The place of a value keeps its style, in words, code and a listing.
  const shown = quiz('Take [[n]], **[[n]] more** and `x[[n]]`.\n\n| [[n]] |\n| --- |\n| [[n]] |', n)
  shown.questions[0]!.above.push({ kind: 'code', text: 'int a[[[n]]];\n\tb();', lang: 'cpp' })
  assert.deepEqual(prints(through(shown, true)), prints(shown))
  let places = 0
  paperFromForm(shown, new WeakMap()).descendants(node => {
    if (node.type.name === 'value') places++
  })
  assert.equal(places, 7)
})

test('what Egret cannot print is kept as it was written, and a paper of anything typed prints just what was typed', () => {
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
    const doc = paperFromForm(quiz(text), new WeakMap())
    assert.deepEqual(
      [doc.firstChild!.type.name, doc.firstChild!.textContent],
      ['refused', text],
      text,
    )
    assert.deepEqual(formFromPaper(doc, new WeakMap()), quiz(text), text)
  }
  // Words of every kind, in every style and every place they can stand in: the paper prints them as
  // they were written.
  let state = 7
  const roll = (most: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return (state >>> 8) % most
  }
  const some = [
    'a',
    'b c',
    ' ',
    '*',
    '**',
    '_',
    '`',
    '``',
    '#',
    '# ',
    '-',
    '- ',
    '+ ',
    '1. ',
    '2) ',
    '>',
    '<b>',
    '&amp;',
    '&',
    ':',
    '::',
    ':x',
    '[',
    ']',
    '(u)',
    '![',
    '|',
    '\\',
    '~',
    '~~',
    '$$',
    '$',
    '"',
    "'",
    'http://a.b',
    'www.a.b',
    'x@y.z',
    '=',
    '---',
    '===',
    '{',
    '}',
    '0',
    '!',
    'é',
    '\n',
    '[^1]',
    '[ ] ',
    '```',
  ]
  const runs = (line: boolean): Node[] =>
    Array.from({ length: 1 + roll(5) }, () => {
      const text = Array.from({ length: 1 + roll(4) }, () => some[roll(some.length)]!)
        .join('')
        .replaceAll('\n', line ? '\n' : ' ')
      const style = [[], ['strong'], ['em'], ['strong', 'em'], ['code'], [], []][roll(7)]!
      // Markdown has no way to write a backslash before a bar as code in a table.
      return schema.text(
        style[0] === 'code' ? text.replaceAll('\\|', '|') : text,
        style.map(name => schema.mark(name)),
      )
    })
  const words = (line = false) => schema.node('paragraph', null, runs(line))
  const item = () => schema.node('list_item', null, words(true))
  const row = (width: number) =>
    schema.node(
      'table_row',
      null,
      Array.from({ length: width }, () => schema.node('table_cell', null, words())),
    )
  const kinds: Array<() => Node> = [
    () => words(true),
    () => schema.node('heading', { depth: 1 + roll(4) }, runs(false)),
    () => schema.node('bullet_list', null, [item(), item()]),
    () => schema.node('ordered_list', { start: roll(12) }, [item(), item()]),
    () => {
      const width = 1 + roll(3)
      return schema.node('table', null, [row(width), row(width)])
    },
    () => schema.node('rule'),
  ]
  /** What a block says on the paper, from the paper itself: its words with their styles, without
   * the spaces at the ends of lines. */
  type Said = [string, string]
  const tidy = (list: Said[]): string => {
    const letters = list.flatMap(([text, style]) =>
      [...text].map(letter => [letter, /\s/.test(letter) ? '' : style]),
    )
    const text = letters.map(([letter]) => letter).join('')
    const kept = letters.filter(
      (_, at) =>
        !(
          /[ \t\n]/.test(text[at]!) &&
          (/^\s*$/.test(text.slice(0, at)) ||
            /^\s*$/.test(text.slice(at + 1)) ||
            (text[at] !== '\n' && /^[ \t]*\n|^$/.test(text.slice(at + 1))) ||
            /\n[ \t\n]*$/.test(text.slice(0, at)))
        ),
    )
    return JSON.stringify(kept.map(([letter, style]) => `${letter}${style}`))
  }
  const ofPaper = (node: Node): string[] => {
    const out: string[] = []
    schema.node('doc', null, node).descendants(inner => {
      if (!inner.isTextblock) return true
      const list: Said[] = []
      inner.forEach(run => {
        list.push([
          run.text!,
          run.marks
            .map(mark => mark.type.name)
            .filter(name => !(node.type.name === 'heading' && name === 'strong'))
            .sort()
            .join(),
        ])
      })
      out.push(tidy(list))
      return false
    })
    return out
  }
  const styleOf = (run: Inline) =>
    [run.code && 'code', run.italic && 'em', run.bold && 'strong'].filter(Boolean).join()
  const ofBlock = (block: Block): string[] =>
    (block.kind === 'paragraph' || block.kind === 'heading'
      ? [block.inlines]
      : block.kind === 'list'
        ? block.items
        : block.kind === 'table'
          ? block.rows.flat()
          : block.kind === 'rule'
            ? []
            : assert.fail(JSON.stringify(block))
    ).map(line =>
      tidy(
        line.map((run): Said => [
          run.text,
          styleOf(run)
            .split(',')
            .filter(name => !(block.kind === 'heading' && name === 'strong'))
            .join(),
        ]),
      ),
    )
  for (let round = 0; round < 2000; round++) {
    const list = Array.from({ length: 1 + roll(3) }, () => kinds[roll(kinds.length)]!()).filter(
      node => node.type.name === 'rule' || node.type.name === 'table' || node.textContent.trim(),
    )
    if (!list.length) continue
    const question = paperFromForm(quiz(''), new WeakMap()).firstChild!
    const form = formFromPaper(
      schema.node('doc', { title: 'T', values: [] }, [...list, question]),
      new WeakMap(),
    )
    const made = filesFromForm('t', form, null)
    const source = parseQuiz('t', made.lesson, null, null)
    const blocks = paperBlocks(materialize(source, {})).slice(0, -1)
    const context = `${JSON.stringify(list.map(node => node.toJSON()))}\n${made.lesson}`
    assert.deepEqual(
      blocks.map(block => block.kind),
      list.map(
        node =>
          (
            ({
              paragraph: 'paragraph',
              heading: 'heading',
              rule: 'rule',
              table: 'table',
            }) as Record<string, string>
          )[node.type.name] ?? 'list',
      ),
      context,
    )
    blocks.forEach((block, index) => {
      // An item of a list with nothing in it is not printed.
      const empty = tidy([])
      assert.deepEqual(
        ofBlock(block),
        ofPaper(list[index]!).filter(line => block.kind === 'table' || line !== empty),
        context,
      )
    })
  }
})

test('writing on the paper keeps it whole: every question has its own id and one right choice, and there is always a line to go on', async () => {
  const doc = paperFromForm({ title: 'T', questions: [], end: [], values: n }, new WeakMap())
  let state = EditorState.create({ doc, plugins: [...keys, keepWhole] })
  const run = (command: Command) => {
    const held = command(state, tr => {
      state = state.apply(tr)
    })
    assert.ok(held)
    return state
  }
  const press = (key: string) => {
    for (const plugin of state.plugins) {
      if (
        plugin.props.handleKeyDown?.call(
          plugin,
          {
            state,
            dispatch: (tr: never) => {
              state = state.apply(tr)
            },
          } as never,
          {
            key,
            keyCode: { Enter: 13, Backspace: 8 }[key],
            altKey: false,
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
          } as never,
        )
      ) {
        return true
      }
    }
    return false
  }
  const type = (text: string) => {
    state = state.apply(state.tr.insertText(text))
  }
  const shape = () =>
    state.doc.content.content.map(
      node =>
        `${node.type.name}${node.attrs.id ? `:${node.attrs.id}` : ''}${node.textContent ? `(${node.content.content.map(inner => inner.textContent).join('|')})` : ''}`,
    )
  type('Read this.')
  run(addQuestion('choices'))
  type('Which one?')
  press('Enter')
  type('this')
  press('Enter')
  type('that')
  press('Enter')
  type('it')
  press('Enter')
  press('Enter')
  type('After.')
  // The two choices it began with are filled, a third was added, and Enter on an empty last one
  // leaves the question.
  assert.deepEqual(shape(), [
    'paragraph(Read this.)',
    'choices:q1(Which one?|this|that|it)',
    'paragraph(After.)',
    'paragraph',
  ])
  run(addQuestion('numeric'))
  type('How many?')
  run(addLineAbove)
  type('Before it.')
  assert.deepEqual(shape().slice(2), [
    'paragraph(After.)',
    'paragraph(Before it.)',
    'numeric:q2(How many?)',
    'paragraph',
  ])
  run(move(-1))
  assert.deepEqual(shape().slice(2, 4), ['paragraph(Before it.)', 'paragraph(After.)'])
  assert.equal(state.selection.$from.parent.textContent, 'Before it.')
  // A question copied beside itself is another question.
  const first = state.doc.child(1)
  run(insert(() => first))
  assert.deepEqual(
    [...new Set(shape().flatMap(said => said.match(/:(q\d+)/)?.[1] ?? []))].length,
    3,
  )
  assert.equal(formFromPaper(state.doc, new WeakMap()).questions.length, 3)
  // The start of a question's words runs into nothing above it, and one with nothing in it goes.
  run(addQuestion('true_false'))
  const before = shape().length
  press('Backspace')
  assert.deepEqual(
    [shape().length, shape().some(said => said.startsWith('true_false'))],
    [before, false],
  )
  // Lines pasted into a choice are choices, and into a question's words one line; a value named in
  // them takes its place.
  const choices = state.doc.resolve(
    state.doc.child(0).nodeSize + 1 + state.doc.child(1).child(0).nodeSize + 1,
  )
  const pasted = schema.nodes.doc.create(
    null,
    ['one', 'two [[n]]', '[[m]]'].map(text =>
      schema.nodes.paragraph.create(null, schema.text(text)),
    ),
  )
  const into = (at: number) =>
    fitPasted(
      pasted.slice(1, pasted.content.size - 1),
      state.apply(state.tr.setSelection(TextSelection.create(state.doc, at))),
    ).content.toJSON() as Array<{ type: string; content?: Array<{ type: string; text?: string }> }>
  assert.deepEqual(
    into(choices.pos).map(one => [one.type, one.content!.map(inner => inner.text ?? inner.type)]),
    [
      ['option', ['one']],
      ['option', ['two ', 'value']],
      ['option', ['[[m]]']],
    ],
  )
  assert.deepEqual(
    (into(state.doc.child(0).nodeSize + 2) as Array<{ type: string; text?: string }>).map(
      inner => inner.text ?? inner.type,
    ),
    ['one two ', 'value', ' [[m]]'],
  )
})

test("the preview tells the paper's numbers and answers while a question is still to be written, and where its pages begin", async () => {
  const half = quiz('Take [[n]].', [
    ...n,
    { kind: 'calculated', name: 'd', label: 'D', formula: 'n * 2' },
  ])
  half.questions[0] = { ...half.questions[0]!, prompt: '', answer: 'd + 1' }
  const early = await previewPaper('t', filesFromForm('t', half, null), 3, half)
  assert.equal(early.problem, 'Question 1 has no words yet.')
  assert.deepEqual(
    [Number(early.values.d), Number(early.right.a)],
    [Number(early.values.n) * 2, Number(early.values.n) * 2 + 1],
  )
  // A formula half written leaves the numbers that are drawn.
  half.values[1] = { kind: 'calculated', name: 'd', label: 'D', formula: 'n *' }
  assert.equal(
    (await previewPaper('t', filesFromForm('t', half, null), 3, half)).values.n,
    early.values.n,
  )
  const long = quiz(
    Array.from({ length: 30 }, (_, index) => `### Part ${index}\n\nWords.\n\n- a\n- b`).join(
      '\n\n',
    ),
  )
  const told = await previewPaper('t', filesFromForm('t', long, null), 1, long)
  assert.deepEqual(
    [told.problem, told.blocks, told.turns.length],
    [undefined, 91, told.pages.length - 1],
  )
  assert.ok(
    told.turns.length > 1 && told.turns.every(({ block, within }) => block % 3 === 0 && !within),
  )
  const code = quiz('')
  const listing = {
    kind: 'code' as const,
    text: Array.from({ length: 90 }, (_, index) => `line ${index};`).join('\n'),
  }
  code.questions[0]!.above = [listing]
  assert.deepEqual((await previewPaper('t', filesFromForm('t', code, null), 1, code)).turns, [
    { block: 0, within: true },
  ])
})

test('what a changing number can be is said in numbers', () => {
  assert.deepEqual(
    [
      ['9', '15', '1'],
      ['2', '4', '1'],
      ['0.5', '2', '0.25'],
      ['1', '10', '4'],
      ['-3', '3', '1'],
      ['5', '2', '1'],
      ['', '2', '1'],
      ['1', '2', '0'],
    ].map(([min, max, step]) => numbersInWords({ min: min!, max: max!, step: step! })),
    [
      'Each paper gets one of 9, 10, 11 … 15.',
      'Each paper gets one of 2, 3, 4.',
      'Each paper gets one of 0.5, 0.75, 1 … 2.',
      'Each paper gets one of 1, 5, 9. These steps pass over 10.',
      'Each paper gets one of -3, -2, -1 … 3.',
      '',
      '',
      '',
    ],
  )
})
