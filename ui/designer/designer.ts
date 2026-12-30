/** Where a quiz is written: on the paper itself, set as src/pdf.ts prints it. The page
 * (ui/index.html) saves what is written and asks for the printed paper; what a quiz may hold is in
 * schema.ts, and its way from and to the form the page saves is in convert.ts. */
import { toggleMark } from 'prosemirror-commands'
import { gapCursor } from 'prosemirror-gapcursor'
import { history, redo, undo } from 'prosemirror-history'
import type { Node } from 'prosemirror-model'
import { liftListItem, wrapInList } from 'prosemirror-schema-list'
import { EditorState, Plugin, Selection, type Command, type Transaction } from 'prosemirror-state'
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  isInTable,
  tableEditing,
} from 'prosemirror-tables'
import {
  Decoration,
  DecorationSet,
  EditorView,
  type NodeView,
  type ViewMutationRecord,
} from 'prosemirror-view'
import { CELLS, PLAIN_NUMBER, VALUE_NAME } from '../../src/quiz/notation'
import {
  addQuestion,
  addTable,
  asWords,
  fitted,
  insert,
  keys,
  lineAbove,
  move,
  pastedHtml,
  questionAt,
  removeQuestion,
  STYLES,
  styleAt,
  valuesOf,
  whole,
} from './commands'
import { formOfPaper, paperOf, printed, series, type Sources, type Value } from './convert'
import { isQuestion, schema } from './schema'
import type { Preview } from '../../src/course/preview'
import type { QuizForm } from '../../src/quiz/editor/form'

type Make = (
  tag: string,
  attributes?: Record<string, unknown>,
  ...children: unknown[]
) => HTMLElement
/** What the page tells the designer of the paper as printed: its values and right answers, and
 * where its pages begin. */
export type Sample = Pick<Preview, 'values' | 'right' | 'blocks' | 'turns'>
export interface Designer {
  tools: HTMLElement
  paper: HTMLElement
  panel: HTMLElement
  show(sample: Sample): void
  destroy(): void
}

const { nodes, marks } = schema
const FUNCTIONS = new Set(['floor', 'ceil', 'round', 'abs', 'min', 'max'])
const KINDS = { numeric: 'a number', choices: 'choices', true_false: 'true or false' }
/** A formula with a value's name put for another. What stands in quotation marks is words, not
 * names. */
const renamed = (formula: string, from: string, to: string) =>
  formula.replace(/"(?:[^"\\]|\\.)*"|[A-Za-z][A-Za-z0-9_]*/g, name => (name === from ? to : name))

/** Makes a designer of a quiz. `h` builds the page's elements, and `changed` hears of each change.
 */
export function designer(h: Make, form: QuizForm, changed: (form: QuizForm) => void): Designer {
  const sources: Sources = new WeakMap()
  const start = paperOf(form, sources)
  const drawn = new Set<{ refresh(): void }>()
  let sample: Sample = { values: {}, right: {}, blocks: 0, turns: [] }

  // ---- The paper's own parts: values, and the boxes that are written in by hand.
  const find = (id: string): { node: Node; pos: number } | null => {
    let found: { node: Node; pos: number } | null = null
    view.state.doc.forEach((node, pos) => {
      if (isQuestion(node.type.name) && node.attrs.id === id) found = { node, pos }
    })
    return found
  }
  const tick = (right: boolean, label: string, press: () => void) =>
    h(
      'button',
      {
        type: 'button',
        class: 'tick',
        role: 'radio',
        'aria-checked': String(right),
        'aria-label': label,
        title: 'Press the box of the right answer',
        onmousedown: (event: Event) => event.preventDefault(),
        onclick: press,
      },
      right ? '✓' : '',
    )
  /** A part of the paper that shows more than its words: `foot` stands under them and is not typed
   * in. */
  class Part implements NodeView {
    dom: HTMLElement
    contentDOM: HTMLElement | null = null
    constructor(
      protected node: Node,
      protected getPos: () => number | undefined,
    ) {
      this.dom = h('div')
      drawn.add(this)
    }
    refresh() {
      /* Each part says how. */
    }
    update(node: Node) {
      if (node.type !== this.node.type) return false
      this.node = node
      this.refresh()
      return true
    }
    ignoreMutation(change: ViewMutationRecord) {
      return change.type !== 'selection' && !(this.contentDOM?.contains(change.target) ?? false)
    }
    stopEvent(event: Event) {
      return event.target instanceof Element && event.target.closest('button') !== null
    }
    destroy() {
      drawn.delete(this)
    }
  }
  class ValueView extends Part {
    constructor(node: Node, getPos: () => number | undefined) {
      super(node, getPos)
      this.dom = h('span', { class: 'value' })
      this.refresh()
    }
    override refresh() {
      const name = this.node.attrs.name as string
      const known = valuesNow().some(value => value.name === name)
      this.dom.textContent = sample.values[name] ?? name
      this.dom.title = known
        ? `${name}: changes on every paper`
        : `There is no changing number called ${name}`
      this.dom.classList.toggle('lost', !known)
    }
    override ignoreMutation() {
      return true
    }
  }
  class QuestionView extends Part {
    foot = h('div', { class: 'foot', contenteditable: 'false' })
    shown = ''
    constructor(node: Node, getPos: () => number | undefined) {
      super(node, getPos)
      this.dom = h('div', { class: 'question' }, (this.contentDOM = h('div')), this.foot)
      this.refresh()
    }
    override refresh() {
      const { id, answer = '', points } = this.node.attrs as Record<string, string>
      const kind = this.node.type.name
      const worth = Number(points) || 0
      this.dom.style.setProperty(
        '--worth',
        JSON.stringify(`  (${worth} ${worth === 1 ? 'point' : 'points'})`),
      )
      const said = answer.trim()
      const right = PLAIN_NUMBER.test(said) ? said : (sample.right[id!] ?? '')
      const now = JSON.stringify([kind, id, said, right])
      if (now === this.shown) return
      this.shown = now
      if (kind === 'numeric') {
        this.foot.replaceChildren(
          h('span', { class: 'answer-word' }, 'Answer'),
          h(
            'button',
            {
              type: 'button',
              class: 'cells',
              'aria-label': right
                ? `The right answer on this paper is ${right}`
                : 'Set the right answer',
              title: 'The right answer, which is not printed. Press to change it.',
              onclick: () => ask(id!),
            },
            Array.from({ length: CELLS }, (_, index) =>
              h('span', {}, right.length <= CELLS ? (right[index] ?? '') : ''),
            ),
          ),
          h('span', { class: 'cells-word' }, 'one character to a box'),
        )
      } else if (kind === 'true_false') {
        this.foot.replaceChildren(
          ...['True', 'False'].map(word =>
            h(
              'div',
              { class: 'option' },
              tick(said === word.toLowerCase(), `${word} is right`, () =>
                set(id!, 'answer', word.toLowerCase()),
              ),
              h('div', {}, word),
            ),
          ),
        )
      }
    }
  }
  class OptionView extends Part {
    constructor(node: Node, getPos: () => number | undefined) {
      super(node, getPos)
      this.dom = h('div', { class: 'option' }, h('span'), (this.contentDOM = h('div')))
      this.refresh()
    }
    override refresh() {
      const box = h(
        'span',
        { contenteditable: 'false' },
        tick(this.node.attrs.right as boolean, 'This choice is right', () => {
          const pos = this.getPos()
          if (pos === undefined) return
          const $pos = view.state.doc.resolve(pos)
          const tr = view.state.tr
          $pos.parent.forEach((option, offset) => {
            if (option.type === nodes.option) {
              tr.setNodeAttribute($pos.start() + offset, 'right', $pos.start() + offset === pos)
            }
          })
          view.dispatch(tr)
        }),
      )
      if (this.dom.firstElementChild!.innerHTML !== box.innerHTML) {
        this.dom.firstElementChild!.replaceWith(box)
      }
    }
  }
  class RefusedView extends Part {
    constructor(node: Node, getPos: () => number | undefined) {
      super(node, getPos)
      this.dom = h(
        'div',
        { class: 'refused' },
        h(
          'div',
          { contenteditable: 'false' },
          'Egret cannot print this as it is written. ',
          h(
            'button',
            {
              type: 'button',
              onclick: () => {
                const pos = this.getPos()
                if (pos !== undefined) asWords(pos)(view.state, view.dispatch)
              },
            },
            'Print it as plain words',
          ),
        ),
        (this.contentDOM = h('pre')),
      )
    }
  }

  // ---- The question in hand, and where the pages begin.
  const paging: Plugin<DecorationSet> = new Plugin<DecorationSet>({
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, set, _before, state) =>
        tr.getMeta(paging) ? turnsOn(state.doc) : set.map(tr.mapping, tr.doc),
    },
    props: {
      decorations(state) {
        const found = questionAt(state)
        const set = paging.getState(state)!
        return found
          ? set.add(state.doc, [
              Decoration.node(found.pos, found.pos + found.node.nodeSize, { class: 'on' }),
            ])
          : set
      },
    },
  })
  function turnsOn(doc: Node): DecorationSet {
    const places: number[] = []
    doc.forEach((node, pos) => {
      if (printed(node)) places.push(pos)
    })
    // While the paper on show is not the one the pages were counted of, nothing is said of them.
    return places.length !== sample.blocks
      ? DecorationSet.empty
      : DecorationSet.create(
          doc,
          sample.turns.map(({ block, within }, index) =>
            Decoration.widget(
              places[block]!,
              () =>
                h(
                  'div',
                  { class: 'turn', contenteditable: 'false' },
                  `Page ${index + 2} begins ${within ? 'partway through this' : 'here'}`,
                ),
              { side: -1, key: `${index}-${within}` },
            ),
          ),
        )
  }

  const mount = h('div')
  const title = h('input', {
    type: 'text',
    class: 'title',
    'aria-label': 'Title, printed at the head of every page',
    placeholder: 'Title',
    maxlength: 200,
    autocomplete: 'off',
    oninput: () => quietly(title, view.state.tr.setDocAttribute('title', title.value)),
    onkeydown: (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        view.focus()
      }
    },
  }) as HTMLInputElement
  const paper = h(
    'div',
    { class: 'quiz-paper' },
    h(
      'div',
      { class: 'furniture' },
      h('i'),
      h('i'),
      title,
      h('span', { class: 'name-word' }, 'Name'),
      h('span', { class: 'name-box' }),
      h('span', { class: 'date-word' }, 'Date taken'),
      h('span', { class: 'code-box', title: 'Each paper has its own code here' }),
    ),
    mount,
  )
  const end =
    start.lastChild!.type === nodes.paragraph && !start.lastChild!.childCount
      ? start
      : start.copy(start.content.addToEnd(nodes.paragraph.create()))
  const valuesNow = (): Value[] => (view ? valuesOf(view.state) : form.values)
  let view = undefined as unknown as EditorView
  view = new EditorView(mount, {
    state: EditorState.create({
      doc: end,
      selection: Selection.atEnd(end),
      plugins: [...keys, gapCursor(), tableEditing(), history(), whole, paging],
    }),
    attributes: {
      'aria-label': 'The quiz, as it is printed',
      role: 'textbox',
      'aria-multiline': 'true',
    },
    nodeViews: Object.fromEntries(
      [
        ['value', ValueView],
        ['option', OptionView],
        ['refused', RefusedView],
        ...Object.keys(KINDS).map(kind => [kind, QuestionView] as const),
      ].map(([name, View]) => [
        name as string,
        (node: Node, _view: EditorView, getPos: () => number | undefined) =>
          new (View as typeof QuestionView)(node, getPos),
      ]),
    ),
    // The tools stay in sight over the paper, so what is written is kept clear of them.
    scrollThreshold: { top: 140, right: 0, bottom: 20, left: 0 },
    scrollMargin: { top: 150, right: 5, bottom: 40, left: 5 },
    transformPastedHTML: pastedHtml,
    transformPasted: (slice, on) => fitted(slice, on.state),
    dispatchTransaction(tr) {
      const before = view.state.doc
      view.updateState(view.state.apply(tr))
      if (view.state.doc !== before) changed(formOfPaper(view.state.doc, sources))
      draw()
    },
  })

  // ---- Changes made beside the paper.
  let typing: HTMLElement | null = null
  /** Changes the quiz from a box beside it, which keeps what is typed in it as it is typed. */
  function quietly(box: HTMLElement, tr: Transaction | null) {
    typing = box
    if (tr) view.dispatch(tr)
    typing = null
  }
  const setting = (id: string, name: string, value: string) => {
    const found = find(id)
    return found ? view.state.tr.setNodeAttribute(found.pos, name, value) : null
  }
  const set = (id: string, name: string, value: string) => {
    const tr = setting(id, name, value)
    if (tr) view.dispatch(tr)
  }
  const valueNow = (name: string) => valuesNow().find(value => value.name === name)
  const valued = (name: string, change: object) =>
    view.state.tr.setDocAttribute(
      'values',
      valuesNow().map(value => (value.name === name ? { ...value, ...change } : value)),
    )
  function rename(from: string, to: string) {
    const tr = view.state.tr
    view.state.doc.descendants((node, pos) => {
      if (node.type === nodes.value && node.attrs.name === from) {
        tr.setNodeAttribute(pos, 'name', to)
      }
      if (node.type === nodes.numeric) {
        tr.setNodeAttribute(pos, 'answer', renamed(node.attrs.answer as string, from, to))
      }
    })
    view.dispatch(
      tr.setDocAttribute(
        'values',
        valuesNow().map(value => ({
          ...value,
          ...(value.name === from
            ? { name: to, label: value.label === from ? to : value.label }
            : {}),
          ...(value.kind === 'calculated' ? { formula: renamed(value.formula, from, to) } : {}),
        })),
      ),
    )
  }
  /** Takes a value away: where it stood, the paper keeps the number it showed. */
  function forget(name: string) {
    const tr = view.state.tr
    const places: number[] = []
    view.state.doc.descendants((node, pos) => {
      if (node.type === nodes.value && node.attrs.name === name) places.push(pos)
    })
    for (const pos of places.reverse()) {
      tr.replaceWith(
        pos,
        pos + 1,
        schema.text(sample.values[name] || name, view.state.doc.nodeAt(pos)!.marks),
      )
    }
    view.dispatch(
      tr.setDocAttribute(
        'values',
        valuesNow().filter(value => value.name !== name),
      ),
    )
  }
  function nameless(): string {
    const taken = new Set([...valuesNow().map(value => value.name), ...FUNCTIONS])
    for (let round = 0; ; round++) {
      for (const letter of 'nabcdkmpqrstuvwxy') {
        const name = round ? `${letter}${round + 1}` : letter
        if (!taken.has(name)) return name
      }
    }
  }
  const place =
    (name: string): Command =>
    (state, dispatch) => {
      const { $from, $to } = state.selection
      if (
        !$from.parent.inlineContent ||
        !$from.sameParent($to) ||
        $from.parent.type === nodes.refused
      ) {
        return false
      }
      dispatch?.(state.tr.replaceSelectionWith(nodes.value.create({ name }), true).scrollIntoView())
      return true
    }
  /** Makes what is selected change from paper to paper: a number near itself, or words with others
   * to be given. With nothing selected, a new number is put at the cursor. */
  const vary: Command = (state, dispatch, on) => {
    const { from, to, empty, $from, $to } = state.selection
    const said = state.doc.textBetween(from, to, '\n', () => '\0')
    const picked = said.trim()
    if (said.includes('\0') || !place('n')(state)) return false
    if (!dispatch || !on) return true
    const name = nameless()
    const number = Number(picked)
    const step = PLAIN_NUMBER.test(picked) ? 10 ** -(picked.split('.')[1]?.length ?? 0) : 1
    const places = picked.split('.')[1]?.length ?? 0
    const near = (by: number) => (number + by * step).toFixed(places)
    const low = number - 3 * step > 0 || number <= 0 ? -3 : 0
    const value: Value =
      empty || !picked
        ? { kind: 'number', name, label: name, min: '2', max: '9', step: '1' }
        : PLAIN_NUMBER.test(picked)
          ? {
              kind: 'number',
              name,
              label: name,
              min: near(low),
              max: near(low + 6),
              step: step.toFixed(places),
            }
          : { kind: 'choice', name, label: name, choices: [picked] }
    // Spaces selected with it stay.
    const tr = state.tr
    const begin = from + said.indexOf(picked)
    const marked = (empty ? (state.storedMarks ?? $from.marks()) : $from.marksAcross($to)) ?? []
    tr.setDocAttribute('values', [...valuesNow(), value]).replaceWith(
      begin,
      begin + picked.length,
      nodes.value.create({ name }, null, marked),
    )
    dispatch(tr)
    panel.querySelector<HTMLElement>(`[data-value="${name}"] .range`)?.focus()
    return true
  }
  /** Goes to where a question's right answer is typed. */
  function ask(id: string) {
    const found = find(id)
    if (found && questionAt(view.state)?.node.attrs.id !== id) {
      view.dispatch(
        view.state.tr.setSelection(Selection.near(view.state.doc.resolve(found.pos + 1))),
      )
    }
    panel.querySelector<HTMLInputElement>('.right-is')?.select()
  }

  // ---- The tools above the paper. Pressing one leaves the cursor where it is.
  const fresh: Array<() => void> = []
  const tool = (
    label: unknown,
    name: string,
    command: Command,
    on?: (state: EditorState) => boolean,
  ) => {
    const button = h(
      'button',
      {
        type: 'button',
        title: name,
        'aria-label': name,
        onmousedown: (event: Event) => event.preventDefault(),
        onclick: () => {
          view.focus()
          command(view.state, view.dispatch, view)
        },
      },
      label,
    ) as HTMLButtonElement
    fresh.push(() => {
      button.disabled = !command(view.state)
      if (on) button.setAttribute('aria-pressed', String(on(view.state)))
    })
    return button
  }
  const marking = (mark: 'strong' | 'em' | 'code') => (state: EditorState) => {
    const { from, to, empty, $from } = state.selection
    return empty
      ? marks[mark].isInSet(state.storedMarks ?? $from.marks()) !== undefined
      : state.doc.rangeHasMark(from, to, marks[mark])
  }
  const within = (state: EditorState, name: string) =>
    state.selection.$from.depth > 1 && state.selection.$from.node(1).type.name === name
  const listing =
    (name: 'bullet_list' | 'ordered_list'): Command =>
    (state, dispatch, on) =>
      within(state, name)
        ? liftListItem(nodes.list_item)(state, dispatch, on)
        : wrapInList(nodes[name])(state, dispatch)
  const style = h(
    'select',
    {
      'aria-label': 'What this line is',
      onchange: () => {
        STYLES[style.value as keyof typeof STYLES](view.state, view.dispatch)
        view.focus()
      },
    },
    Object.keys(STYLES).map(name => h('option', {}, name)),
  ) as HTMLSelectElement
  fresh.push(() => {
    style.value = styleAt(view.state)
    style.disabled = view.state.selection.$from.depth !== 1
  })
  const cells = h(
    'div',
    { class: 'row cells-row' },
    h('span', { class: 'quiet' }, 'This table:'),
    tool('Add a row', 'Add a row below', addRowAfter),
    tool('Add a column', 'Add a column to the right', addColumnAfter),
    tool('Remove row', 'Remove this row', deleteRow),
    tool('Remove column', 'Remove this column', deleteColumn),
    tool('Remove table', 'Remove the whole table', deleteTable),
  )
  fresh.push(() => {
    cells.hidden = !isInTable(view.state)
  })
  const tools = h(
    'div',
    { class: 'tools', role: 'toolbar', 'aria-label': 'Writing the quiz' },
    h(
      'div',
      { class: 'row' },
      h(
        'span',
        { class: 'set' },
        style,
        tool(h('b', {}, 'B'), 'Bold', toggleMark(marks.strong), marking('strong')),
        tool(h('i', {}, 'I'), 'Italic', toggleMark(marks.em), marking('em')),
        tool(h('code', {}, 'x;'), 'Code in a line', toggleMark(marks.code), marking('code')),
      ),
      h(
        'span',
        { class: 'set' },
        tool('• List', 'List with dots', listing('bullet_list'), state =>
          within(state, 'bullet_list'),
        ),
        tool('1. List', 'List with numbers', listing('ordered_list'), state =>
          within(state, 'ordered_list'),
        ),
        tool('Table', 'Add a table', addTable),
        tool(
          'Line',
          'Add a line across the paper',
          insert(() => nodes.rule.create()),
        ),
      ),
      h(
        'span',
        { class: 'set' },
        tool('↑', 'Move this up', move(-1)),
        tool('↓', 'Move this down', move(1)),
        tool('↶', 'Undo', undo),
        tool('↷', 'Redo', redo),
      ),
    ),
    h(
      'div',
      { class: 'row' },
      h(
        'span',
        { class: 'set' },
        h('span', { class: 'quiet' }, 'Add a question:'),
        tool('Number', 'Add a question answered with a number', addQuestion('numeric')),
        tool('Choices', 'Add a question with choices', addQuestion('choices')),
        tool('True or false', 'Add a true or false question', addQuestion('true_false')),
      ),
      h(
        'span',
        { class: 'set' },
        tool(
          'Make it change on every paper',
          'Makes the selected number or words different on every paper, or puts a new number at the cursor',
          vary,
        ),
      ),
    ),
    cells,
  )

  // ---- Beside the paper: the question in hand, and what changes from paper to paper.
  const panel = h('div', { class: 'settings' })
  let shape = ''
  let kept: Array<() => void> = []
  /** A box that shows a part of the quiz and changes it. What is typed stays as typed while it says
   * the same (`bare`). */
  const boxed = (
    box: HTMLInputElement | HTMLTextAreaElement,
    read: () => string | undefined,
    write: (typed: string) => Transaction | null,
    bare = (typed: string) => typed,
  ) => {
    box.value = read() ?? ''
    box.addEventListener('input', () => quietly(box, write(box.value)))
    kept.push(() => {
      const now = read()
      if (typing !== box && now !== undefined && bare(box.value) !== now) box.value = now
    })
    return box
  }
  const TYPED = { type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }
  const box = (
    label: string,
    attributes: object,
    read: () => string | undefined,
    write: (typed: string) => Transaction | null,
  ) =>
    boxed(
      h('input', { ...TYPED, 'aria-label': label, ...attributes }) as HTMLInputElement,
      read,
      write,
    )
  const told = (say: () => string, attributes = {}) => {
    const line = h('p', { class: 'quiet', ...attributes })
    const tell = () => {
      line.textContent = say()
      line.hidden = !line.textContent
    }
    tell()
    kept.push(tell)
    return line
  }
  const button = (label: string, press: () => void, more = {}) =>
    h('button', { type: 'button', class: 'plain', onclick: press, ...more }, label)

  function questionPanel(): HTMLElement {
    const found = questionAt(view.state)
    if (!found) {
      return h(
        'div',
        { class: 'numbers' },
        h(
          'p',
          { class: 'quiet' },
          'Press a question on the paper to set its right answer and points.',
        ),
      )
    }
    const { id } = found.node.attrs as { id: string }
    const kind = found.node.type.name as keyof typeof KINDS
    const now = (name: string) => () => find(id)?.node.attrs[name] as string | undefined
    const to = (name: string) => (typed: string) => setting(id, name, typed)
    const answer =
      kind === 'numeric'
        ? box(
            'Right answer',
            { class: 'right-is', placeholder: 'a number' },
            now('answer'),
            to('answer'),
          )
        : null
    const into = (name: string) => () => {
      answer!.setRangeText(name, answer!.selectionStart ?? 0, answer!.selectionEnd ?? 0, 'end')
      answer!.dispatchEvent(new Event('input'))
      answer!.focus()
    }
    const heading = h('strong')
    const count = () => {
      let number = 0
      let at = 0
      view.state.doc.forEach(node => {
        if (isQuestion(node.type.name)) {
          number++
          if (node.attrs.id === id) at = number
        }
      })
      heading.textContent = `Question ${at}: ${KINDS[kind]}`
    }
    count()
    kept.push(count)
    return h(
      'div',
      { class: 'numbers' },
      heading,
      answer
        ? [
            h('label', {}, 'Right answer', answer),
            valuesNow().length
              ? h(
                  'p',
                  { class: 'quiet' },
                  'A number, or worked out from ',
                  valuesNow().map((value, index) => [
                    index ? ', ' : '',
                    button(value.name, into(value.name), {
                      title: `Put ${value.name} in the answer`,
                      onmousedown: (event: Event) => event.preventDefault(),
                    }),
                  ]),
                  `, as ${valuesNow()[0]!.name} * 2.`,
                )
              : null,
            told(() => {
              const said = (now('answer')() ?? '').trim()
              const right = sample.right[id]
              return !PLAIN_NUMBER.test(said) && right !== undefined
                ? `${right} on this paper.`
                : ''
            }),
            h(
              'label',
              {},
              'May be off by',
              box(
                'May be off by',
                { class: 'small', inputmode: 'decimal' },
                now('tolerance'),
                to('tolerance'),
              ),
            ),
          ]
        : told(() => {
            const node = find(id)?.node
            let right = false
            node?.forEach(option => {
              right ||= option.attrs.right === true
            })
            return right || node?.attrs.answer
              ? 'The right answer is ticked on the paper. The tick is not printed.'
              : 'Press the box of the right answer on the paper.'
          }),
      h(
        'label',
        {},
        'Points',
        box('Points', { class: 'small', inputmode: 'decimal' }, now('points'), to('points')),
      ),
      h(
        'div',
        { class: 'row' },
        button('Write something above it', () => {
          lineAbove(view.state, view.dispatch)
          view.focus()
        }),
        button('Remove this question', () => {
          removeQuestion(view.state, view.dispatch)
          view.focus()
        }),
      ),
    )
  }
  function valuePanel({ name, kind }: Value): HTMLElement {
    const now = (key: string) => () => (valueNow(name) as Record<string, string> | undefined)?.[key]
    const to = (key: string) => (typed: string) => valued(name, { [key]: typed })
    const said = h('span', { class: 'error' })
    const called = h('input', {
      ...TYPED,
      class: 'called',
      value: name,
      'aria-label': `Name of ${name}`,
      title: 'Its name, for working out answers',
      maxlength: 48,
      onchange: () => {
        const typed = called.value.trim()
        said.textContent =
          typed === name
            ? ''
            : !VALUE_NAME.test(typed)
              ? 'A name is letters, digits and _, and starts with a letter.'
              : FUNCTIONS.has(typed)
                ? `${typed} has a meaning of its own in a formula.`
                : valueNow(typed)
                  ? 'There is one of that name.'
                  : ''
        if (said.textContent || typed === name) {
          called.value = said.textContent ? called.value : name
          return
        }
        rename(name, typed)
      },
    }) as HTMLInputElement
    const lines = (typed: string) => typed.split('\n').filter(one => one.trim())
    const words = () => {
      const value = valueNow(name)
      return value?.kind === 'choice' ? value.choices : []
    }
    const range =
      kind === 'number'
        ? [
            h(
              'div',
              { class: 'row' },
              'from',
              box(
                `${name}: smallest`,
                { class: 'small range', inputmode: 'decimal' },
                now('min'),
                to('min'),
              ),
              'to',
              box(
                `${name}: largest`,
                { class: 'small', inputmode: 'decimal' },
                now('max'),
                to('max'),
              ),
              'in steps of',
              box(
                `${name}: step`,
                { class: 'small', inputmode: 'decimal' },
                now('step'),
                to('step'),
              ),
            ),
            told(() => {
              const value = valueNow(name)
              return value?.kind === 'number' ? series(value.min, value.max, value.step) : ''
            }),
          ]
        : kind === 'calculated'
          ? [
              h(
                'div',
                { class: 'row' },
                '=',
                box(
                  `${name}: how it is worked out`,
                  { class: 'range wide' },
                  now('formula'),
                  to('formula'),
                ),
              ),
              told(() =>
                sample.values[name] === undefined
                  ? 'Worked out from the others with + - * / and floor, ceil, round, abs, min and max.'
                  : `${sample.values[name]} on this paper.`,
              ),
            ]
          : words().some(one => one.includes('\n'))
            ? h(
                'p',
                { class: 'quiet' },
                `One of ${words().length} pieces of more than one line, changed with “Edit as text”.`,
              )
            : [
                boxed(
                  h('textarea', {
                    class: 'range',
                    rows: Math.min(8, Math.max(2, words().length + 1)),
                    'aria-label': `${name}: its words, one on each line`,
                    spellcheck: 'false',
                  }) as HTMLTextAreaElement,
                  () => words().join('\n'),
                  typed => valued(name, { choices: lines(typed) }),
                  typed => lines(typed).join('\n'),
                ),
                h('p', { class: 'quiet' }, 'Each paper gets one of these lines.'),
              ]
    const put = tool('Put on paper', `Puts ${name} where the cursor is`, place(name))
    put.className = 'plain'
    return h(
      'div',
      { class: 'number', 'data-value': name },
      h(
        'div',
        { class: 'row' },
        called,
        put,
        button('Remove', () => forget(name), { 'aria-label': `Remove ${name}` }),
      ),
      range,
      said,
    )
  }
  const add = (value: (name: string) => Value) => () => {
    const name = nameless()
    view.dispatch(view.state.tr.setDocAttribute('values', [...valuesNow(), value(name)]))
    panel.querySelector<HTMLElement>(`[data-value="${name}"] .range`)?.focus()
  }

  const steady = fresh.length
  /** Brings what stands around the paper up to it. The panel is built again only when it holds
   * other things than before. */
  function draw() {
    for (const part of drawn) part.refresh()
    const found = questionAt(view.state)
    const now = JSON.stringify([
      found?.node.attrs.id,
      found?.node.type.name,
      valuesNow().map(({ name, kind }) => [name, kind]),
    ])
    if (now !== shape) {
      shape = now
      kept = [
        () => {
          const said = view.state.doc.attrs.title as string
          if (typing !== title && title.value !== said) title.value = said
        },
      ]
      fresh.length = steady
      panel.replaceChildren(
        questionPanel(),
        h(
          'div',
          { class: 'numbers' },
          h('strong', {}, 'Different on every paper'),
          valuesNow().length
            ? null
            : h(
                'p',
                { class: 'quiet' },
                'Nothing yet: all papers are the same. Select a number on the paper and press “Make it change on every paper”.',
              ),
          ...valuesNow().map(valuePanel),
          h(
            'div',
            { class: 'row' },
            h('span', { class: 'quiet' }, 'Add'),
            button(
              'a number',
              add(name => ({ kind: 'number', name, label: name, min: '2', max: '9', step: '1' })),
            ),
            button(
              'one worked out from others',
              add(name => ({ kind: 'calculated', name, label: name, formula: '1' })),
            ),
            button(
              'one of some words',
              add(name => ({ kind: 'choice', name, label: name, choices: ['one', 'two'] })),
            ),
          ),
        ),
      )
    }
    for (const refresh of [...fresh, ...kept]) refresh()
  }
  draw()
  return {
    tools,
    paper,
    panel,
    destroy: () => view.destroy(),
    show(shown) {
      sample = shown
      view.dispatch(view.state.tr.setMeta(paging, true).setMeta('addToHistory', false))
    },
  }
}
