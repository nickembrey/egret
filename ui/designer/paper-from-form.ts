/** Makes the paper to edit from a quiz's form. */
import type { Mark, Node } from 'prosemirror-model'
import type { FormPart, FormQuestion, QuizForm } from '../../src/quiz/editor/form'
import { readMarkdown, saysItsAddress, type MarkdownNode } from '../../src/quiz/markdown'
import { PLACEHOLDER } from '../../src/quiz/notation'
import { schema } from './schema'

/** The Markdown each block was read from. A block that is not changed is the same object for as
 * long as the paper is edited, and is written back just as it was. */
export type Sources = WeakMap<Node, string>

type Names = ReadonlySet<string>

/** Thrown where a block holds what src/quiz/blocks.ts refuses to print. It is shown as it is
 * written. */
class Unprintable extends Error {}

export function paperFromForm(form: QuizForm, sources: Sources): Node {
  const names = new Set(form.values.map(value => value.name))
  const blocks = [
    ...form.questions.flatMap(question => [
      ...question.above.flatMap(part => blocksOf(part, names, sources)),
      questionBlock(question, names),
    ]),
    ...form.end.flatMap(part => blocksOf(part, names, sources)),
  ]
  return schema.node(
    'doc',
    { title: form.title, values: form.values },
    blocks.length ? blocks : schema.node('paragraph'),
  )
}

function questionBlock(question: FormQuestion, names: Names): Node {
  const { id, points, kept = null, answer } = question
  const attrs = { id, points, kept }
  const prompt = schema.node('prompt', null, textWithValues(question.prompt, names))
  if (question.kind === 'numeric') {
    const { tolerance = '0' } = question
    return schema.node('numeric', { ...attrs, answer, tolerance }, prompt)
  }
  if (question.kind === 'true-false') {
    return schema.node('true_false', { ...attrs, answer: answer.trim() }, prompt)
  }
  const choices = question.options?.length ? question.options : ['', '']
  const options = choices.map((choice, index) =>
    schema.node(
      'option',
      { right: answer.trim() === String(index) },
      textWithValues(choice, names),
    ),
  )
  return schema.node('choices', attrs, [prompt, ...options])
}

/** The blocks of the text or code that stands above a question or after the last. */
function blocksOf(part: FormPart, names: Names, sources: Sources): Node[] {
  if (part.kind === 'code') {
    return [schema.node('code_block', { lang: part.lang ?? '' }, textWithValues(part.text, names))]
  }
  return readMarkdown(part.text).map(piece => {
    const source = part.text.slice(piece.position!.start.offset, piece.position!.end.offset)
    const block = blockOrRefused(piece, source, names)
    sources.set(block, source)
    return block
  })
}

function blockOrRefused(piece: MarkdownNode, source: string, names: Names): Node {
  try {
    return blockOf(piece, names)
  } catch (error) {
    if (!(error instanceof Unprintable)) throw error
    return schema.node('refused', null, source ? schema.text(source) : undefined)
  }
}

function blockOf(piece: MarkdownNode, names: Names): Node {
  switch (piece.type) {
    case 'paragraph':
      return paragraph(piece, names)
    case 'heading':
      return schema.node('heading', { depth: piece.depth }, wordsOf(piece, names))
    case 'thematicBreak':
      return schema.node('rule')
    case 'code':
      return listing(piece, names)
    case 'list':
      return list(piece, names)
    case 'table':
      return table(piece, names)
    default:
      throw new Unprintable()
  }
}

const paragraph = (piece: MarkdownNode, names: Names) =>
  schema.node('paragraph', null, wordsOf(piece, names))

function listing({ lang, meta, value = '' }: MarkdownNode, names: Names): Node {
  if (lang === 'mermaid') throw new Unprintable()
  const attrs = { lang: lang ?? '', meta: meta ?? null }
  return schema.node('code_block', attrs, textWithValues(value, names))
}

/** A list whose items are a paragraph each, with no boxes to tick. */
function list({ ordered, start, children = [] }: MarkdownNode, names: Names): Node {
  const items = children.map(({ checked, children: inner = [] }) => {
    const [only] = inner
    if (typeof checked === 'boolean' || inner.length !== 1 || only!.type !== 'paragraph') {
      throw new Unprintable()
    }
    return schema.node('list_item', null, paragraph(only!, names))
  })
  return ordered
    ? schema.node('ordered_list', { start: start ?? 1 }, items)
    : schema.node('bullet_list', null, items)
}

/** A table with as many cells in every row, and none of its columns set to a side. */
function table({ align, children: rows = [] }: MarkdownNode, names: Names): Node {
  const width = rows[0]?.children?.length
  if (align?.some(Boolean) || rows.some(row => row.children?.length !== width)) {
    throw new Unprintable()
  }
  return schema.node(
    'table',
    null,
    rows.map(({ children: cells = [] }, index) => {
      const kind = index === 0 ? 'table_header' : 'table_cell'
      const made = cells.map(cell => schema.node(kind, null, paragraph(cell, names)))
      return schema.node('table_row', null, made)
    }),
  )
}

/** The words in a piece of Markdown, in the style they stand in. */
function wordsOf(
  { children = [] }: MarkdownNode,
  names: Names,
  marks: readonly Mark[] = [],
): Node[] {
  return children.flatMap(piece => {
    const { type, value = '' } = piece
    if (type === 'text') return textWithValues(value, names, marks)
    if (type === 'strong') return wordsOf(piece, names, schema.mark('strong').addToSet(marks))
    if (type === 'emphasis') return wordsOf(piece, names, schema.mark('em').addToSet(marks))
    if (type === 'link' && saysItsAddress(piece)) return wordsOf(piece, names, marks)
    if (type === 'inlineCode' && !marks.length) {
      return textWithValues(value, names, [schema.mark('code')])
    }
    throw new Unprintable()
  })
}

/** Text with a place for each value it names. A name in brackets that is no value's stays text: C++
 * writes attributes that way. */
export function textWithValues(text: string, names: Names, marks: readonly Mark[] = []): Node[] {
  const nodes: Node[] = []
  let from = 0
  const addText = (to: number) => {
    if (to > from) nodes.push(schema.text(text.slice(from, to), marks))
  }
  for (const found of text.matchAll(PLACEHOLDER)) {
    const name = found[1]!
    if (!names.has(name)) continue
    addText(found.index)
    nodes.push(schema.node('value', { name }, undefined, marks))
    from = found.index + found[0].length
  }
  addText(text.length)
  return nodes
}
