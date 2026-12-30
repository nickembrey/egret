/** Words with their bold, italic and code as Markdown has them, one style inside the other. */
import type { Node } from 'prosemirror-model'
import type { MarkdownNode } from '../../src/quiz/markdown'

type Style = 'strong' | 'em' | 'code'

/** What is written in a paragraph. Text side by side is one piece, so that what is to be escaped in
 * it is seen whole. */
export function paragraphOfMarkdown(node: Node): MarkdownNode[] {
  return withoutLooseSpaces(joinText(inBold(node.children)))
}

/** What is written in a heading or a cell, which Markdown writes on one line. */
export function lineOfMarkdown(node: Node): MarkdownNode[] {
  const pieces = joinText(inBold(node.children))
  putOnOneLine(pieces)
  return withoutLooseSpaces(pieces)
}

const inBold = (runs: readonly Node[]) => inStyle(runs, 'strong', inItalic)
const inItalic = (runs: readonly Node[]) => inStyle(runs, 'em', inCodeOrPlain)

const has = (run: Node, style: Style) => run.marks.some(mark => mark.type.name === style)

/** Puts the runs of one style in pieces of it, and gives what each holds to `inner`. */
function inStyle(
  runs: readonly Node[],
  style: 'strong' | 'em',
  inner: (runs: readonly Node[]) => MarkdownNode[],
): MarkdownNode[] {
  return groupsOf(runs, run => has(run, style)).flatMap(group => {
    if (!has(group[0]!, style)) return inner(group)
    const { before, words, after } = withoutSpacesAround(group)
    const type = style === 'em' ? 'emphasis' : 'strong'
    return [
      ...textPiece(before),
      ...(words.length ? [{ type, children: inner(words) }] : []),
      ...textPiece(after),
    ]
  })
}

const textPiece = (value: string): MarkdownNode[] => (value ? [{ type: 'text', value }] : [])

/** Cuts a row where what `is` says of its runs changes. */
function groupsOf(runs: readonly Node[], is: (run: Node) => boolean): Node[][] {
  const groups: Node[][] = []
  for (const run of runs) {
    const last = groups.at(-1)
    if (last && is(last[0]!) === is(run)) last.push(run)
    else groups.push([run])
  }
  return groups
}

/** Spaces at the ends of what is bold or italic stand outside it, since Markdown takes no such
 * thing. */
function withoutSpacesAround(runs: readonly Node[]): {
  before: string
  words: readonly Node[]
  after: string
} {
  let words: readonly Node[] = runs
  let before = ''
  let after = ''
  for (let space; (space = spaceIn(words[0], /^\s*/));) {
    before += space
    const [first, ...rest] = words
    words = space.length === first!.text!.length ? rest : [first!.cut(space.length), ...rest]
  }
  for (let space; (space = spaceIn(words.at(-1), /\s*$/));) {
    after = space + after
    const last = words.at(-1)!
    const rest = words.slice(0, -1)
    const kept = last.text!.length - space.length
    words = kept === 0 ? rest : [...rest, last.cut(0, kept)]
  }
  return { before, words, after }
}

const spaceIn = (run: Node | undefined, place: RegExp): string =>
  run?.isText ? place.exec(run.text!)![0] : ''

/** Code in a line has no second line in Markdown, so where it has one here it is code on each. */
function inCodeOrPlain(runs: readonly Node[]): MarkdownNode[] {
  const pieces: MarkdownNode[] = []
  for (const run of runs) {
    const value = run.isText ? run.text! : `[[${run.attrs.name}]]`
    if (!has(run, 'code')) {
      pieces.push({ type: run.isText ? 'text' : 'value', value })
      continue
    }
    for (const [index, line] of value.split('\n').entries()) {
      if (index) pieces.push({ type: 'text', value: '\n' })
      const last = pieces.at(-1)
      if (last?.type === 'inlineCode') last.value += line
      else if (line) pieces.push({ type: 'inlineCode', value: line })
    }
  }
  return pieces
}

function joinText(pieces: MarkdownNode[]): MarkdownNode[] {
  const joined: MarkdownNode[] = []
  for (const piece of pieces) {
    const last = joined.at(-1)
    if (piece.type === 'text' && last?.type === 'text') last.value += piece.value!
    else joined.push(piece)
  }
  return joined
}

function putOnOneLine(pieces: MarkdownNode[]): void {
  for (const piece of pieces) {
    if (piece.value) piece.value = piece.value.replace(/\s*\n\s*/g, ' ')
    putOnOneLine(piece.children ?? [])
  }
}

/** Leaves out the spaces at the ends, and those at the ends of a line inside: they print as nothing
 * worth keeping, and Markdown reads two as a break. */
function withoutLooseSpaces(pieces: MarkdownNode[]): MarkdownNode[] {
  const first = pieces[0]
  if (first?.type === 'text') first.value = first.value!.trimStart()
  const last = pieces.at(-1)
  if (last?.type === 'text') last.value = last.value!.trimEnd()
  for (const piece of pieces) {
    if (piece.type === 'text') piece.value = piece.value!.replace(/[ \t]*\n[ \t\n]*/g, '\n')
  }
  return pieces.filter(piece => piece.value !== '')
}
