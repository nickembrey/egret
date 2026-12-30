/** The boxes a quiz is edited in as text. */
import { LEFT_ALONE } from '../shared/controls'
import { h } from '../shared/element'
import type { QuizText } from './draft'

/** `changed` hears of each change to the text, once it is made. */
export function textFields(
  { slug, title }: { slug: string; title: string },
  text: QuizText,
  changed: () => void,
): HTMLElement {
  const titleBox = h('input', {
    type: 'text',
    value: title,
    ...LEFT_ALONE,
    oninput: () => {
      text.meta = metaTitled(text.meta, titleBox.value.trim() || slug)
      changed()
    },
  })
  const area = (label: string, name: 'lesson' | 'values', rows: number) => {
    const box = h('textarea', {
      ...LEFT_ALONE,
      class: 'code',
      rows,
      oninput: () => {
        text[name] = box.value
        changed()
      },
    })
    box.value = text[name]
    return h('label', {}, label, box)
  }
  return h(
    'div',
    { class: 'fields' },
    h('label', {}, 'Title, printed at the head of every page', titleBox),
    area('The quiz (lesson.md)', 'lesson', 24),
    area(
      'The numbers its papers draw (written-quiz-values.json); empty when every paper is the same',
      'values',
      12,
    ),
  )
}

/** The file that holds a quiz's title, with another title and all else in it kept. */
function metaTitled(meta: string | null, title: string): string {
  return `${JSON.stringify({ ...contentOf(meta), title }, null, 2)}\n`
}

function contentOf(meta: string | null): object {
  try {
    return JSON.parse(meta ?? '{}') as object
  } catch {
    return {}
  }
}
