/** The parts a paper is made of while it is edited. */
import { Schema, type NodeSpec } from 'prosemirror-model'
import { tableNodes } from 'prosemirror-tables'

/** What stands on a paper while it is edited: exactly the blocks Egret prints (src/quiz/blocks.ts),
 * and nothing it would refuse. The quiz's title and the values its papers draw are attributes of
 * the whole, so one undo covers all of it. */
const WORDS = '(text | value)*'
const question = { group: 'block', isolating: true, defining: true, marks: '' }
/** A question as in a quiz's form. `kept` is what the form keeps for the quiz's files and nobody
 * edits. */
const asked = { id: { default: '' }, points: { default: '1' }, kept: { default: null } }
const pasted = (kind: string) => (dom: { getAttribute(name: string): string | null }) => ({
  id: dom.getAttribute('data-id') ?? '',
  points: dom.getAttribute('data-points') ?? '1',
  ...(kind === 'choices' ? {} : { answer: dom.getAttribute('data-answer') ?? '' }),
  ...(kind === 'numeric' ? { tolerance: dom.getAttribute('data-tolerance') ?? '0' } : {}),
})
const ask = (kind: string, content: string, attrs: NodeSpec['attrs'] = {}): NodeSpec => ({
  ...question,
  content,
  attrs: { ...asked, ...attrs },
  parseDOM: [{ tag: `div[data-question="${kind}"]`, getAttrs: pasted(kind) }],
  toDOM: ({ attrs: { id, points, answer, tolerance } }) => [
    'div',
    {
      'data-question': kind,
      'data-id': id,
      'data-points': points,
      'data-answer': answer,
      'data-tolerance': tolerance,
    },
    0,
  ],
})

const { table, table_row, table_cell, table_header } = tableNodes({
  tableGroup: 'block',
  cellContent: 'paragraph',
  cellAttributes: {},
})
// A printed cell is one cell: one that spanned several where it was copied does not here.
const cell = (spec: NodeSpec, tag: string): NodeSpec => ({ ...spec, parseDOM: [{ tag }] })

export const schema = new Schema({
  nodes: {
    doc: { content: 'block+', attrs: { title: { default: '' }, values: { default: [] } } },
    paragraph: {
      group: 'block',
      content: WORDS,
      whitespace: 'pre',
      parseDOM: [{ tag: 'p' }],
      toDOM: () => ['p', 0],
    },
    heading: {
      group: 'block',
      content: WORDS,
      defining: true,
      attrs: { depth: { default: 2 } },
      parseDOM: [1, 2, 3, 4, 5, 6].map(depth => ({ tag: `h${depth}`, attrs: { depth } })),
      toDOM: node => [`h${node.attrs.depth}`, 0],
    },
    bullet_list: {
      group: 'block',
      content: 'list_item+',
      parseDOM: [{ tag: 'ul' }],
      toDOM: () => ['ul', 0],
    },
    ordered_list: {
      group: 'block',
      content: 'list_item+',
      attrs: { start: { default: 1 } },
      parseDOM: [
        { tag: 'ol', getAttrs: dom => ({ start: Number(dom.getAttribute('start')) || 1 }) },
      ],
      toDOM: node => ['ol', { start: node.attrs.start }, 0],
    },
    list_item: {
      content: 'paragraph',
      defining: true,
      parseDOM: [{ tag: 'li' }],
      toDOM: () => ['li', 0],
    },
    code_block: {
      group: 'block',
      content: WORDS,
      marks: '',
      code: true,
      defining: true,
      attrs: { lang: { default: 'cpp' }, meta: { default: null } },
      parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
      toDOM: () => ['pre', 0],
    },
    rule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
    table,
    table_row,
    table_cell: cell(table_cell, 'td'),
    table_header: cell(table_header, 'th'),
    /** Text of the quiz that Egret cannot print, as it was written. */
    refused: {
      group: 'block',
      content: 'text*',
      marks: '',
      code: true,
      defining: true,
      parseDOM: [{ tag: 'pre[data-refused]', preserveWhitespace: 'full', priority: 60 }],
      toDOM: () => ['pre', { 'data-refused': '' }, 0],
    },
    numeric: ask('numeric', 'prompt', { answer: { default: '' }, tolerance: { default: '0' } }),
    choices: ask('choices', 'prompt option+'),
    true_false: ask('true_false', 'prompt', { answer: { default: '' } }),
    prompt: {
      content: WORDS,
      marks: '',
      defining: true,
      parseDOM: [{ tag: 'div[data-prompt]' }],
      toDOM: () => ['div', { 'data-prompt': '' }, 0],
    },
    option: {
      content: WORDS,
      marks: '',
      defining: true,
      attrs: { right: { default: false } },
      parseDOM: [
        {
          tag: 'div[data-option]',
          getAttrs: dom => ({ right: dom.getAttribute('data-option') === 'right' }),
        },
      ],
      toDOM: node => ['div', { 'data-option': node.attrs.right ? 'right' : '' }, 0],
    },
    /** The place of a value: each paper prints its own there. */
    value: {
      group: 'inline',
      inline: true,
      atom: true,
      attrs: { name: {} },
      leafText: node => `[[${node.attrs.name}]]`,
      parseDOM: [
        { tag: 'span[data-value]', getAttrs: dom => ({ name: dom.getAttribute('data-value') }) },
      ],
      toDOM: node => ['span', { 'data-value': node.attrs.name }, `[[${node.attrs.name}]]`],
    },
    text: { group: 'inline' },
  },
  marks: {
    strong: {
      parseDOM: [
        { tag: 'strong' },
        { tag: 'b', getAttrs: dom => dom.style.fontWeight !== 'normal' && null },
        { style: 'font-weight', getAttrs: value => /^(bold(er)?|[6-9]\d{2})$/.test(value) && null },
      ],
      toDOM: () => ['strong', 0],
    },
    em: {
      parseDOM: [{ tag: 'i' }, { tag: 'em' }, { style: 'font-style=italic' }],
      toDOM: () => ['em', 0],
    },
    // Egret prints no code in bold or italic.
    code: { excludes: '_', code: true, parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  },
})
export const QUESTIONS = {
  numeric: 'numeric',
  choices: 'multiple-choice',
  true_false: 'true-false',
} as const
export const isQuestion = (name: string): name is keyof typeof QUESTIONS => name in QUESTIONS
