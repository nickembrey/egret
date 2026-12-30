/** The values of a quiz, which every paper draws anew: how the designer adds, changes, renames and
 * removes them. */
import type { Command, EditorState, Transaction } from 'prosemirror-state'
import type { FormValue } from '../../src/quiz/editor/form'
import { PLAIN_NUMBER } from '../../src/quiz/notation'
import { schema } from './schema'
import { valuesOf } from './selection'

const { nodes } = schema

/** The names that have a meaning of their own in a formula. */
export const FUNCTIONS: ReadonlySet<string> = new Set([
  'floor',
  'ceil',
  'round',
  'abs',
  'min',
  'max',
])

export const valueCalled = (state: EditorState, name: string): FormValue | undefined =>
  valuesOf(state).find(value => value.name === name)

const withValues = (tr: Transaction, values: FormValue[]) => tr.setDocAttribute('values', values)

export const addValue = (state: EditorState, value: FormValue): Transaction =>
  withValues(state.tr, [...valuesOf(state), value])

export const changeValue = (state: EditorState, name: string, change: object): Transaction =>
  withValues(
    state.tr,
    valuesOf(state).map(value => (value.name === name ? { ...value, ...change } : value)),
  )

/** Gives a value another name wherever it is named: on the paper, in answers and in formulas. */
export function renameValue(state: EditorState, from: string, to: string): Transaction {
  const { tr } = state
  state.doc.descendants((node, pos) => {
    if (node.type === nodes.value && node.attrs.name === from) tr.setNodeAttribute(pos, 'name', to)
    if (node.type === nodes.numeric) {
      tr.setNodeAttribute(pos, 'answer', renamedIn(node.attrs.answer as string, from, to))
    }
  })
  return withValues(
    tr,
    valuesOf(state).map(value => {
      const formula =
        value.kind === 'calculated' ? { formula: renamedIn(value.formula, from, to) } : {}
      if (value.name !== from) return { ...value, ...formula }
      return { ...value, name: to, label: value.label === from ? to : value.label, ...formula }
    }),
  )
}

/** A formula with one name put for another. What stands in quotation marks is words, not names. */
const renamedIn = (formula: string, from: string, to: string) =>
  formula.replace(/"(?:[^"\\]|\\.)*"|[A-Za-z][A-Za-z0-9_]*/g, name => (name === from ? to : name))

/** Takes a value away. Where it stood, the paper keeps the number it showed. */
export function removeValue(state: EditorState, name: string, shown: string): Transaction {
  const places: number[] = []
  state.doc.descendants((node, pos) => {
    if (node.type === nodes.value && node.attrs.name === name) places.push(pos)
  })
  const { tr } = state
  for (const pos of places.reverse()) {
    tr.replaceWith(pos, pos + 1, schema.text(shown, state.doc.nodeAt(pos)!.marks))
  }
  return withValues(
    tr,
    valuesOf(state).filter(value => value.name !== name),
  )
}

/** A name for a new value: n, a, b and so on, then n2, a2. */
export function unusedName(state: EditorState): string {
  const taken = new Set([...valuesOf(state).map(value => value.name), ...FUNCTIONS])
  for (let round = 1; ; round++) {
    for (const letter of 'nabcdkmpqrstuvwxy') {
      const name = round === 1 ? letter : `${letter}${round}`
      if (!taken.has(name)) return name
    }
  }
}

/** Puts a value where the cursor is. */
export const placeValue =
  (name: string): Command =>
  (state, dispatch) => {
    const { $from, $to } = state.selection
    const { parent } = $from
    if (!parent.inlineContent || !$from.sameParent($to) || parent.type === nodes.refused) {
      return false
    }
    dispatch?.(state.tr.replaceSelectionWith(nodes.value.create({ name }), true).scrollIntoView())
    return true
  }

/** Stands for what is selected that is not text. */
const NO_TEXT = '\0'

/** Makes what is selected change from paper to paper: a number near itself, or words with others to
 * be given. With nothing selected, a new number is put at the cursor. `placed` hears of its name.
 */
export const makeItVary =
  (placed: (name: string) => void): Command =>
  (state, dispatch) => {
    const { from, to, empty, $from, $to } = state.selection
    const selected = state.doc.textBetween(from, to, '\n', () => NO_TEXT)
    if (selected.includes(NO_TEXT) || !placeValue('n')(state)) return false
    if (!dispatch) return true
    const name = unusedName(state)
    const words = selected.trim()
    // Spaces selected with the words stay.
    const start = from + selected.indexOf(words)
    const marks = empty ? (state.storedMarks ?? $from.marks()) : ($from.marksAcross($to) ?? [])
    dispatch(
      addValue(state, valueFor(name, words)).replaceWith(
        start,
        start + words.length,
        nodes.value.create({ name }, null, marks),
      ),
    )
    placed(name)
    return true
  }

function valueFor(name: string, words: string): FormValue {
  if (!words) return anyNumber(name)
  if (PLAIN_NUMBER.test(words)) return numbersNear(name, words)
  return { kind: 'choice', name, label: name, choices: [words] }
}

export const anyNumber = (name: string): FormValue => ({
  kind: 'number',
  name,
  label: name,
  min: '2',
  max: '9',
  step: '1',
})

/** Seven numbers in a row, in steps of the last digit written, with this one in the middle. One
 * that is above zero but has no room for that begins them instead, so that none is below zero. */
function numbersNear(name: string, written: string): FormValue {
  const number = Number(written)
  const places = written.split('.')[1]?.length ?? 0
  const step = 10 ** -places
  const first = number - 3 * step > 0 || number <= 0 ? -3 : 0
  const at = (index: number) => (number + (first + index) * step).toFixed(places)
  return { kind: 'number', name, label: name, min: at(0), max: at(6), step: step.toFixed(places) }
}

/** The numbers a paper can get, in words: the first few and the last. */
export function numbersInWords(range: { min: string; max: string; step: string }): string {
  const numberIn = (typed: string) => (typed.trim() === '' ? NaN : Number(typed))
  const min = numberIn(range.min)
  const max = numberIn(range.max)
  const step = numberIn(range.step)
  if (![min, max, step].every(Number.isFinite) || step <= 0 || max < min) return ''
  const placesIn = (typed: string) => typed.trim().split('.')[1]?.length ?? 0
  const places = Math.max(placesIn(range.min), placesIn(range.step))
  const count = Math.floor((max - min) / step + 1e-9) + 1
  const at = (index: number) => String(Number((min + index * step).toFixed(places)))
  const last = at(count - 1)
  const numbers =
    count <= 6
      ? Array.from({ length: count }, (_, index) => at(index)).join(', ')
      : `${at(0)}, ${at(1)}, ${at(2)} … ${last}`
  const missed = Number(last) === max ? '' : ` These steps pass over ${range.max.trim()}.`
  return `Each paper gets one of ${numbers}.${missed}`
}
