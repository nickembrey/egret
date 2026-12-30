import type { Mark, Node } from 'prosemirror-model'
import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import remarkParse from 'remark-parse'
import remarkStringify from 'remark-stringify'
import { unified } from 'unified'
import { saysItsAddress } from '../../src/address'
import type { QuizForm } from '../../src/form'
import { isQuestion, QUESTIONS, schema } from './schema'

export type Value = QuizForm['values'][number]
type Question = QuizForm['questions'][number]
type Part = Question['above'][number]
/** A piece of Markdown, as its parser gives it. A `value` is Egret's own: the place of a value,
 * written as it is. */
interface Piece {
  type: string
  value?: string
  url?: string
  depth?: number
  ordered?: boolean | null
  start?: number | null
  spread?: boolean
  checked?: boolean | null
  lang?: string | null
  meta?: string | null
  align?: Array<string | null> | null
  children?: Piece[]
  position?: { start: { offset?: number }; end: { offset?: number } }
}

/** Reads and writes Markdown as src/blocks.ts reads it, so what is escaped here is just what would
 * be read otherwise there. */
const markdown = (bullet: '-' | '*') =>
  unified()
    .use(remarkParse)
    .use(remarkGfm, { tablePipeAlign: false })
    .use(remarkDirective)
    .use(remarkMath, { singleDollarTextMath: false })
    .use(remarkStringify, {
      bullet,
      bulletOther: bullet === '-' ? '*' : '-',
      bulletOrdered: bullet === '-' ? '.' : ')',
      listItemIndent: 'one',
      emphasis: '_',
      rule: '*',
      handlers: { value: (node: Piece) => node.value! } as never,
      // What the writer misses: a colon begins a directive before any letter or digit, as in 10:30,
      // where no other colon stands before it, and of dollar signs side by side any two can begin a
      // formula.
      unsafe: [
        { character: ':', after: '(?<!::)[^\\s!-/:-@\\[-`{-~]', inConstruct: 'phrasing' },
        { character: '$', after: '(?<=\\$\\$)|(?=\\$)', inConstruct: 'phrasing' },
      ] as never,
    })
    .freeze()
const dashes = markdown('-')
const stars = markdown('*')

const PLACE = /\[\[([A-Za-z][A-Za-z0-9_]{0,47})\]\]/g
/** Text with a place for each value it names. A name in brackets that is no value's stays text: C++
 * writes attributes that way. */
export function words(
  text: string,
  names: ReadonlySet<string>,
  marks: readonly Mark[] = [],
): Node[] {
  const out: Node[] = []
  let from = 0
  const plain = (to: number) => {
    if (to > from) out.push(schema.text(text.slice(from, to), marks))
  }
  for (const found of text.matchAll(PLACE)) {
    if (names.has(found[1]!)) {
      plain(found.index)
      out.push(schema.node('value', { name: found[1] }, undefined, marks))
      from = found.index + found[0].length
    }
  }
  plain(text.length)
  return out
}

/** The Markdown each block was read from. A block that is not changed is the same object for as
 * long as the paper is edited, and is written back just as it was. */
export type Sources = WeakMap<Node, string>
class Unprintable extends Error {}

function inline(pieces: Piece[], names: ReadonlySet<string>, marks: readonly Mark[] = []): Node[] {
  return pieces.flatMap(piece => {
    const styled = (name: 'strong' | 'em') =>
      inline(piece.children ?? [], names, schema.mark(name).addToSet(marks))
    if (piece.type === 'text') return words(piece.value ?? '', names, marks)
    if (piece.type === 'strong') return styled('strong')
    if (piece.type === 'emphasis') return styled('em')
    if (piece.type === 'link' && saysItsAddress(piece)) {
      return inline(piece.children ?? [], names, marks)
    }
    if (piece.type === 'inlineCode' && !marks.length) {
      return words(piece.value ?? '', names, [schema.mark('code')])
    }
    throw new Unprintable()
  })
}
/** A block of Markdown as a block of the paper. What src/blocks.ts refuses to print is refused here
 * too. */
function block(piece: Piece, names: ReadonlySet<string>): Node {
  const children = piece.children ?? []
  const said = (inner: Piece) => schema.node('paragraph', null, inline(inner.children ?? [], names))
  switch (piece.type) {
    case 'paragraph':
      return said(piece)
    case 'heading':
      return schema.node('heading', { depth: piece.depth }, inline(children, names))
    case 'thematicBreak':
      return schema.node('rule')
    case 'code':
      if (piece.lang === 'mermaid') break
      return schema.node(
        'code_block',
        { lang: piece.lang ?? '', meta: piece.meta ?? null },
        words(piece.value ?? '', names),
      )
    case 'list':
      if (
        children.some(
          item =>
            typeof item.checked === 'boolean' ||
            item.children?.length !== 1 ||
            item.children[0]!.type !== 'paragraph',
        )
      ) {
        break
      }
      return schema.node(
        piece.ordered ? 'ordered_list' : 'bullet_list',
        piece.ordered ? { start: piece.start ?? 1 } : null,
        children.map(item => schema.node('list_item', null, said(item.children![0]!))),
      )
    case 'table':
      if (
        piece.align?.some(Boolean) ||
        children.some(row => row.children?.length !== children[0]!.children?.length)
      ) {
        break
      }
      return schema.node(
        'table',
        null,
        children.map((row, index) =>
          schema.node(
            'table_row',
            null,
            (row.children ?? []).map(cell =>
              schema.node(index ? 'table_cell' : 'table_header', null, said(cell)),
            ),
          ),
        ),
      )
  }
  throw new Unprintable()
}

/** A quiz's form as a paper to edit. */
export function paperOf(form: QuizForm, sources: Sources): Node {
  const names = new Set(form.values.map(value => value.name))
  const blocks: Node[] = []
  const parts = (list: Part[]) => {
    for (const part of list) {
      if (part.kind === 'code') {
        blocks.push(schema.node('code_block', { lang: part.lang ?? '' }, words(part.text, names)))
        continue
      }
      for (const piece of (dashes.parse(part.text) as Piece).children ?? []) {
        const source = part.text.slice(piece.position!.start.offset, piece.position!.end.offset)
        let made: Node
        try {
          made = block(piece, names)
        } catch (error) {
          if (!(error instanceof Unprintable)) throw error
          made = schema.node('refused', null, source ? schema.text(source) : undefined)
        }
        sources.set(made, source)
        blocks.push(made)
      }
    }
  }
  for (const one of form.questions) {
    parts(one.above)
    const prompt = schema.node('prompt', null, words(one.prompt, names))
    const attrs = { id: one.id, points: one.points, kept: one.kept ?? null }
    if (one.kind === 'multiple-choice') {
      blocks.push(
        schema.node('choices', attrs, [
          prompt,
          ...(one.options?.length ? one.options : ['', '']).map((option, index) =>
            schema.node(
              'option',
              { right: one.answer.trim() === String(index) },
              words(option, names),
            ),
          ),
        ]),
      )
    } else if (one.kind === 'numeric') {
      blocks.push(
        schema.node(
          'numeric',
          { ...attrs, answer: one.answer, tolerance: one.tolerance ?? '0' },
          prompt,
        ),
      )
    } else {
      blocks.push(schema.node('true_false', { ...attrs, answer: one.answer.trim() }, prompt))
    }
  }
  parts(form.end)
  return schema.node(
    'doc',
    { title: form.title, values: form.values },
    blocks.length ? blocks : schema.node('paragraph'),
  )
}

/** Words as they stand in a question or a listing: a value is named in brackets. */
export const saying = (node: Node): string =>
  node.textBetween(0, node.content.size, '\n', leaf => `[[${leaf.attrs.name}]]`)

/** Words with their bold and italic as Markdown has them, one inside the other. Spaces at the ends
 * of what is bold or italic stand outside it, since Markdown takes no such thing. */
function pieces(runs: Node[], marks = ['strong', 'em']): Piece[] {
  const [mark, ...rest] = marks
  const has = (run: Node, name: string) => run.marks.some(one => one.type.name === name)
  const out: Piece[] = []
  if (!mark) {
    for (const run of runs) {
      // Code in a line has no second line in Markdown, so where it has one here it is code on each.
      const said = run.isText ? run.text! : `[[${run.attrs.name}]]`
      if (has(run, 'code')) {
        for (const [index, line] of said.split('\n').entries()) {
          if (index) out.push({ type: 'text', value: '\n' })
          const last = out.at(-1)
          if (last?.type === 'inlineCode') last.value += line
          else if (line) out.push({ type: 'inlineCode', value: line })
        }
      } else {
        out.push({ type: run.isText ? 'text' : 'value', value: said })
      }
    }
    return out
  }
  for (let from = 0, to = 0; from < runs.length; from = to) {
    const marked = has(runs[from]!, mark)
    while (to < runs.length && has(runs[to]!, mark) === marked) to++
    let group = runs.slice(from, to)
    if (!marked) {
      out.push(...pieces(group, rest))
      continue
    }
    const edge = (run: Node | undefined, found: RegExp) =>
      run?.isText ? found.exec(run.text!)![0] : ''
    let before = ''
    let after = ''
    for (let space; (space = edge(group[0], /^\s*/));) {
      before += space
      group =
        space.length === group[0]!.text!.length
          ? group.slice(1)
          : [group[0]!.cut(space.length), ...group.slice(1)]
    }
    for (let space; (space = edge(group.at(-1), /\s*$/));) {
      after = space + after
      const last = group.at(-1)!
      group = [
        ...group.slice(0, -1),
        ...(space.length === last.text!.length
          ? []
          : [last.cut(0, last.text!.length - space.length)]),
      ]
    }
    if (before) out.push({ type: 'text', value: before })
    if (group.length) {
      out.push({ type: mark === 'em' ? 'emphasis' : 'strong', children: pieces(group, rest) })
    }
    if (after) out.push({ type: 'text', value: after })
  }
  return out
}
/** Text side by side as one piece, so that what is to be escaped in it is seen whole, without the
 * spaces at its ends. */
function phrasing(node: Node, oneLine = false): Piece[] {
  const runs: Node[] = []
  node.forEach(run => {
    runs.push(run)
  })
  const out: Piece[] = []
  for (const piece of pieces(runs)) {
    const last = out.at(-1)
    if (piece.type === 'text' && last?.type === 'text') last.value += piece.value!
    else out.push(piece)
  }
  if (oneLine) {
    const flat = (list: Piece[]) => {
      for (const piece of list) {
        if (piece.value) piece.value = piece.value.replace(/\s*\n\s*/g, ' ')
        flat(piece.children ?? [])
      }
    }
    flat(out)
  }
  if (out[0]?.type === 'text') out[0].value = out[0].value!.trimStart()
  const last = out.at(-1)
  if (last?.type === 'text') last.value = last.value!.trimEnd()
  // Spaces at the ends of a line inside a paragraph print as nothing worth keeping, and Markdown
  // reads two as a break.
  for (const piece of out) {
    if (piece.type === 'text') piece.value = piece.value!.replace(/[ \t]*\n[ \t\n]*/g, '\n')
  }
  return out.filter(piece => piece.value !== '')
}

/** Whether a block is on the paper: one with nothing in it is only a place to write. */
export const printed = (node: Node): boolean =>
  ['rule', 'table'].includes(node.type.name) ||
  isQuestion(node.type.name) ||
  saying(node).trim() !== ''

/** A block as Markdown. `other` writes a list so that it does not run into the list just above it.
 */
function written(node: Node, other: boolean): string {
  const paragraph = (inner: Node) => ({ type: 'paragraph', children: phrasing(inner) })
  const items: Piece[] = []
  const rows: Piece[] = []
  let piece: Piece
  switch (node.type.name) {
    case 'refused':
      return node.textContent.trimEnd()
    case 'heading':
      piece = { type: 'heading', depth: node.attrs.depth as number, children: phrasing(node, true) }
      break
    case 'rule':
      piece = { type: 'thematicBreak' }
      break
    case 'code_block':
      piece = {
        type: 'code',
        lang: (node.attrs.lang as string) || null,
        meta: node.attrs.meta as string | null,
        value: saying(node),
      }
      break
    case 'bullet_list':
    case 'ordered_list':
      node.forEach(item => {
        if (saying(item).trim()) {
          items.push({ type: 'listItem', spread: false, children: [paragraph(item.firstChild!)] })
        }
      })
      piece = {
        type: 'list',
        ordered: node.type.name === 'ordered_list',
        start: (node.attrs.start as number | undefined) ?? null,
        spread: false,
        children: items,
      }
      break
    case 'table':
      node.forEach(row => {
        const cells: Piece[] = []
        row.forEach(cell => {
          cells.push({ type: 'tableCell', children: phrasing(cell.firstChild!, true) })
        })
        rows.push({ type: 'tableRow', children: cells })
      })
      piece = { type: 'table', align: [], children: rows }
      break
    default:
      piece = paragraph(node)
  }
  return (other ? stars : dashes)
    .stringify({ type: 'root', children: [piece] } as never)
    .replace(/\n+$/, '')
}

/** A paper that was edited, as the quiz's form. */
export function formOfPaper(doc: Node, sources: Sources): QuizForm {
  const questions: Question[] = []
  let above: Part[] = []
  let before: Node | null = null
  let listed = ''
  doc.forEach(node => {
    const name = node.type.name
    if (!printed(node)) return
    if (isQuestion(name)) {
      const options: Node[] = []
      node.forEach(inner => {
        if (inner.type.name === 'option') options.push(inner)
      })
      const { id, points, kept, answer, tolerance } = node.attrs as {
        id: string
        points: string
        kept: Question['kept'] | null
        answer: string
        tolerance: string
      }
      questions.push({
        id,
        kind: QUESTIONS[name],
        above,
        prompt: saying(node.firstChild!),
        ...(name === 'choices' ? { options: options.map(saying) } : {}),
        answer:
          name === 'choices'
            ? String(options.findIndex(option => option.attrs.right)).replace('-1', '')
            : answer,
        ...(name === 'numeric' ? { tolerance } : {}),
        points,
        ...(kept ? { kept } : {}),
      })
      above = []
    } else if (name === 'code_block' && !node.attrs.meta && node.attrs.lang !== 'mermaid') {
      above.push({
        kind: 'code',
        text: saying(node),
        ...(node.attrs.lang ? { lang: node.attrs.lang as string } : {}),
      })
    } else {
      // Two lists of a kind, one after the other, are told apart by their marks.
      const follows = name.endsWith('_list') && before?.type === node.type
      const last = above.at(-1)
      let text = sources.get(node) ?? written(node, false)
      if (follows && mark(text) === listed) text = written(node, listed === '-' || listed === '.')
      if (name.endsWith('_list')) listed = mark(text)
      if (last?.kind === 'text') last.text += `\n\n${text}`
      else above.push({ kind: 'text', text })
    }
    before = node
  })
  return {
    title: doc.attrs.title as string,
    questions,
    end: above,
    values: doc.attrs.values as Value[],
  }
}
/** What a list's items are marked with. */
const mark = (list: string) => /^\s*(?:([-*+])|\d+([.)]))/.exec(list)?.slice(1).find(Boolean) ?? ''

/** The numbers a paper can get, in words: the first few and the last. */
export function series(min: string, max: string, step: string): string {
  const [from, to, by] = [min, max, step].map(typed =>
    typed.trim() === '' ? NaN : Number(typed),
  ) as [number, number, number]
  if (![from, to, by].every(Number.isFinite) || by <= 0 || to < from) return ''
  const places = Math.max(...[min, step].map(typed => typed.trim().split('.')[1]?.length ?? 0))
  const count = Math.floor((to - from) / by + 1e-9) + 1
  const at = (index: number) => String(Number((from + index * by).toFixed(places)))
  const said =
    count <= 6
      ? Array.from({ length: count }, (_, index) => at(index)).join(', ')
      : `${at(0)}, ${at(1)}, ${at(2)} … ${at(count - 1)}`
  return `Each paper gets one of ${said}.${Number(at(count - 1)) === to ? '' : ` These steps pass over ${max.trim()}.`}`
}
