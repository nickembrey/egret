import assert from 'node:assert/strict'
import test from 'node:test'
import type { Node } from 'prosemirror-model'
import { type Block, paperBlocks } from '../../src/quiz/blocks'
import { filesFromForm } from '../../src/quiz/editor/to-files'
import type { Inline } from '../../src/quiz/inlines'
import { parseQuiz } from '../../src/quiz/parse'
import { materialize } from '../../src/quiz/values'
import { formFromPaper } from '../../ui/designer/form-from-paper'
import { paperFromForm } from '../../ui/designer/paper-from-form'
import { schema } from '../../ui/designer/schema'
import { formOf } from '../support/forms'

/** What the words are put together from. Most of these mean something in Markdown, alone or beside
 * another. */
const PIECES = [
  ['a', 'b c', ' ', '*', '**', '_', '`', '``'],
  ['#', '# ', '-', '- ', '+ ', '1. ', '2) ', '>'],
  ['<b>', '&amp;', '&', ':', '::', ':x'],
  ['[', ']', '(u)', '![', '|', '\\', '~', '~~', '$$', '$', '"', "'"],
  ['http://a.b', 'www.a.b', 'x@y.z'],
  ['=', '---', '===', '{', '}', '0', '!', 'é', '\n', '[^1]', '[ ] ', '```'],
].flat()

/** Plain words come up more often than those of each other style. */
const STYLES = [[], ['strong'], ['em'], ['strong', 'em'], ['code'], [], []]

/** Whole numbers from 0 up to a limit. They seem random and are the same in every run, so a paper
 * that fails can be made again. */
function repeatableNumbers(): (limit: number) => number {
  let state = 7
  return limit => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return (state >>> 8) % limit
  }
}

/** Gives a function that makes the next paper's blocks: one to three, of any kind that holds words
 * in a style, or a rule. */
function blocksOfAnyWords(): () => Node[] {
  const below = repeatableNumbers()
  const anyOf = <Item>(list: Item[]): Item => list[below(list.length)]!
  const several = <Item>(count: number, make: () => Item): Item[] =>
    Array.from({ length: count }, () => make())

  const run = (lineBreak: string) => {
    const text = several(1 + below(4), () => anyOf(PIECES)).join('')
    const style = anyOf(STYLES)
    const words = text.replaceAll('\n', lineBreak)
    // Markdown has no way to write a backslash before a bar as code in a table.
    const writable = style.includes('code') ? words.replaceAll('\\|', '|') : words
    return schema.text(
      writable,
      style.map(name => schema.mark(name)),
    )
  }
  const lines = () => several(1 + below(5), () => run('\n'))
  const oneLine = () => several(1 + below(5), () => run(' '))
  const item = () => schema.node('list_item', null, schema.node('paragraph', null, lines()))
  const cell = () => schema.node('table_cell', null, schema.node('paragraph', null, oneLine()))
  const row = (width: number) => schema.node('table_row', null, several(width, cell))
  const kinds = [
    () => schema.node('paragraph', null, lines()),
    () => schema.node('heading', { depth: 1 + below(4) }, oneLine()),
    () => schema.node('bullet_list', null, [item(), item()]),
    () => schema.node('ordered_list', { start: below(12) }, [item(), item()]),
    () => {
      const width = 1 + below(3)
      return schema.node('table', null, [row(width), row(width)])
    },
    () => schema.node('rule'),
  ]
  return () => several(1 + below(3), () => anyOf(kinds)())
}

/** A block of spaces alone is only a place to write, and is not printed. */
const isPrinted = (block: Node) =>
  ['rule', 'table'].includes(block.type.name) || block.textContent.trim() !== ''

/** What is printed of blocks typed on the paper, and the quiz's text that they are saved as. */
function print(typed: Node[]): { printed: Block[]; lesson: string } {
  // A quiz has a question, so one is put last, and is left out of what is given back.
  const question = paperFromForm(formOf(), new WeakMap()).firstChild!
  const paper = schema.node('doc', { title: 'T', values: [] }, [...typed, question])
  const { lesson } = filesFromForm('t', formFromPaper(paper, new WeakMap()), null)
  const quiz = materialize(parseQuiz('t', lesson, null, null), {})
  return { printed: paperBlocks(quiz).slice(0, -1), lesson }
}

const kindOf = ({ type }: Node) => (type.name.endsWith('_list') ? 'list' : type.name)

/** Words in one style. */
interface Run {
  text: string
  style: string
}

/** The lines of words in a block as it was typed. */
function typedLines(block: Node): Run[][] {
  const lines: Run[][] = []
  schema.node('doc', null, block).descendants(({ isTextblock, children }) => {
    if (isTextblock) lines.push(children.map(typedRun))
    return !isTextblock
  })
  return lines
}

const typedRun = ({ text, marks }: Node): Run => {
  const names = marks.map(mark => mark.type.name)
  return { text: text!, style: names.sort().join() }
}

/** The lines of words in a block as it is printed. */
function printedLines(block: Block): Run[][] {
  switch (block.kind) {
    case 'paragraph':
    case 'heading':
      return [block.inlines.map(printedRun)]
    case 'list':
      return block.items.map(item => item.map(printedRun))
    case 'table':
      return block.rows.flat().map(cell => cell.map(printedRun))
    case 'rule':
      return []
    default:
      return assert.fail(JSON.stringify(block))
  }
}

const printedRun = ({ text, code, italic, bold }: Inline): Run => ({
  text,
  style: [code && 'code', italic && 'em', bold && 'strong'].filter(Boolean).join(),
})

/** Spaces at either end of a line, and lines with nothing on them. */
const UNSEEN = /^\s+|\s+$|(?<=\n)\s+|[ \t]+(?=\n)/g

/** What is seen of some words: each letter with its style. Spaces show no style. */
function lettersIn(runs: Run[]): string[] {
  const letters = runs.flatMap(({ text, style }) =>
    [...text].map(letter => (/\s/.test(letter) ? letter : `${letter}${style}`)),
  )
  const text = runs.map(run => run.text).join('')
  const seen = text.replace(UNSEEN, spaces => '\0'.repeat(spaces.length))
  return letters.filter((_letter, index) => seen[index] !== '\0')
}

test('anything typed on the paper, in any style and any place, prints just as it was typed', () => {
  const nextBlocks = blocksOfAnyWords()
  for (let round = 0; round < 2000; round++) {
    const typed = nextBlocks().filter(isPrinted)
    const { printed, lesson } = print(typed)
    const paper = `${JSON.stringify(typed)}\n${lesson}`
    assert.deepEqual(
      printed.map(block => block.kind),
      typed.map(kindOf),
      paper,
    )
    for (const [index, block] of typed.entries()) {
      const lines = typedLines(block).map(lettersIn)
      // An item of a list with nothing in it is not printed. An empty cell is.
      const expected = lines.filter(line => line.length || kindOf(block) === 'table')
      assert.deepEqual(printedLines(printed[index]!).map(lettersIn), expected, paper)
    }
  }
})
