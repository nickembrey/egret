/** Makes a quiz's form from the paper that was edited. */
import type { Node } from 'prosemirror-model'
import type { FormPart, FormQuestion, FormValue, QuizForm } from '../../src/quiz/editor/form'
import { listMarkOf, markdownOf } from './markdown-from-paper'
import type { Sources } from './paper-from-form'
import { isQuestion, QUESTIONS } from './schema'
import { wordsIn } from './words'

export function formFromPaper(doc: Node, sources: Sources): QuizForm {
  const questions: FormQuestion[] = []
  let text = new PartsWriter(sources)
  doc.forEach(node => {
    if (!isPrinted(node)) return
    if (isQuestion(node.type.name)) {
      questions.push(questionFrom(node, text.parts))
      text = new PartsWriter(sources)
    } else {
      text.add(node)
    }
  })
  return {
    title: doc.attrs.title as string,
    questions,
    end: text.parts,
    values: doc.attrs.values as FormValue[],
  }
}

/** Whether a block is on the paper: one with nothing in it is only a place to write. */
export const isPrinted = (node: Node): boolean =>
  ['rule', 'table'].includes(node.type.name) ||
  isQuestion(node.type.name) ||
  wordsIn(node).trim() !== ''

interface QuestionAttributes {
  id: string
  points: string
  kept: FormQuestion['kept'] | null
  answer: string
  tolerance: string
}

function questionFrom(node: Node, above: FormPart[]): FormQuestion {
  const { id, points, kept, answer, tolerance } = node.attrs as QuestionAttributes
  const kind = QUESTIONS[node.type.name as keyof typeof QUESTIONS]
  const asked = { id, kind, above, prompt: wordsIn(node.firstChild!) }
  const rest = { points, ...(kept ? { kept } : {}) }
  if (kind === 'numeric') return { ...asked, answer, tolerance, ...rest }
  if (kind === 'true-false') return { ...asked, answer, ...rest }
  const options = node.children.slice(1)
  const right = options.findIndex(option => option.attrs.right)
  return {
    ...asked,
    options: options.map(wordsIn),
    answer: right < 0 ? '' : String(right),
    ...rest,
  }
}

/** Gathers the blocks between two questions as text and code. */
class PartsWriter {
  readonly parts: FormPart[] = []
  readonly #sources: Sources
  #before: Node | null = null
  /** What the items of the last list are marked with. */
  #listMark = ''

  constructor(sources: Sources) {
    this.#sources = sources
  }

  add(node: Node): void {
    const { lang, meta } = node.attrs as { lang?: string; meta?: string | null }
    if (node.type.name === 'code_block' && !meta && lang !== 'mermaid') {
      this.parts.push({ kind: 'code', text: wordsIn(node), ...(lang ? { lang } : {}) })
    } else {
      this.#addText(this.#markdownOf(node))
    }
    this.#before = node
  }

  #addText(text: string): void {
    const last = this.parts.at(-1)
    if (last?.kind === 'text') last.text += `\n\n${text}`
    else this.parts.push({ kind: 'text', text })
  }

  /** Two lists of a kind, one after the other, are told apart by their marks. */
  #markdownOf(node: Node): string {
    const text = this.#sources.get(node) ?? markdownOf(node)
    if (!node.type.name.endsWith('_list')) return text
    const runsOn = this.#before?.type === node.type && listMarkOf(text) === this.#listMark
    const usesFirstMark = this.#listMark === '-' || this.#listMark === '.'
    const list = runsOn ? markdownOf(node, { secondListMark: usesFirstMark }) : text
    this.#listMark = listMarkOf(list)
    return list
  }
}
