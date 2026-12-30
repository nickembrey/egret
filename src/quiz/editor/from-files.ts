/** Reads a quiz's files into the form it is edited as. */
import type { WrittenQuizValues } from '../../praxis/written-quiz-values.js'
import type { QuizFiles } from '../files'
import { readMarkdownLeavingFormulas } from '../markdown'
import { PAPER_KINDS } from '../quiz'
import type { FormPart, FormQuestion, QuizForm } from './form'
import { namesInFormula } from '../notation'

/** Reads a quiz's files into a form. What a form has no place for throws, and the quiz is edited as
 * text. */
export function formFromFiles(slug: string, files: QuizFiles): QuizForm {
  const lesson = files.lesson.replace(/\r\n?/g, '\n')
  const lines = lesson.split('\n')
  const values = files.values === null ? null : (JSON.parse(files.values) as WrittenQuizValues)
  const meta = files.meta === null ? {} : (JSON.parse(files.meta) as { title?: unknown })
  const variables = values?.variables ?? []
  const bound = values?.questions ?? {}
  const nodes = readMarkdownLeavingFormulas(lesson)
  const questions: FormQuestion[] = []
  let above: FormPart[] = []
  let started: number | null = null
  let ended = 0
  const flush = () => {
    if (started === null) return
    const words = lines.slice(started - 1, ended).join('\n')
    // A question whose first line is not written right is no question to Markdown, only words with
    // colons before them.
    if (/^[ \t]*:{2,}/m.test(words)) {
      throw new Error('a question in it is not written as Egret reads one')
    }
    above.push({ kind: 'text', text: words })
    started = null
  }
  // An introduction is printed before the quiz's own text, so it reads as the first of it.
  if (values?.introduction?.trim()) above.push({ kind: 'text', text: values.introduction.trim() })
  // A value that is one question's answer and nothing else is shown as that question's formula; the
  // others are listed.
  const said = [
    lesson,
    values?.introduction ?? '',
    ...Object.values(bound).flatMap(one => [one.prompt ?? '', ...(one.options ?? [])]),
  ].join('\n')
  const own = (name: string) =>
    variables.find(one => one.name === name)?.kind === 'calculated' &&
    !said.includes(`[[${name}]]`) &&
    Object.values(bound).filter(one => one.answerVariable === name).length === 1 &&
    !variables.some(one => one.kind === 'calculated' && namesInFormula(one.formula).includes(name))
  const hidden = new Set<string>()
  for (const node of nodes) {
    const { start, end } = node.position!
    if (
      node.type === 'code' &&
      /^```/.test(lines[start.line - 1]!) &&
      node.lang !== 'mermaid' &&
      !node.meta
    ) {
      flush()
      above.push({
        kind: 'code',
        text: node.value ?? '',
        ...(node.lang ? { lang: node.lang } : {}),
      })
    } else if (node.type === 'containerDirective' || node.type === 'leafDirective') {
      flush()
      const {
        id = '',
        prompt = '',
        answer = '',
        tolerance,
        points = '1',
        ...more
      } = node.attributes ?? {}
      const kind = PAPER_KINDS.find(one => one === node.name)
      if (!kind) throw new Error(`it has a ${node.name} question, which Egret cannot print`)
      if (Object.keys(more).length) {
        throw new Error('a question has a setting that can be changed only there')
      }
      const options =
        kind === 'multiple-choice'
          ? (node.children ?? [])
              .flatMap(list => list.children ?? [])
              .map(one =>
                lines
                  .slice(one.position!.start.line - 1, one.position!.end.line)
                  .join('\n')
                  .replace(/^\s*[-*]\s+/, '')
                  .trimEnd(),
              )
          : undefined
      const edit = bound[id ?? ''] ?? {}
      const variable = variables.find(one => one.name === edit.answerVariable)
      if (edit.answerVariable !== undefined && (kind !== 'numeric' || !variable)) {
        throw new Error('a question names an answer that can be changed only there')
      }
      const inside = variable?.kind === 'calculated' && own(variable.name) ? variable : null
      if (inside) hidden.add(inside.name)
      questions.push({
        id: id ?? '',
        kind,
        above,
        prompt: edit.prompt ?? prompt ?? '',
        ...(options ? { options: edit.options ?? options } : {}),
        answer: inside ? inside.formula : variable ? variable.name : (answer ?? ''),
        ...(kind === 'numeric' ? { tolerance: tolerance ?? '0' } : {}),
        points: points ?? '',
        kept: {
          prompt: prompt ?? '',
          ...(options ? { options } : {}),
          ...(edit.prompt !== undefined ? { override: edit.prompt } : {}),
          ...(edit.options ? { overrides: edit.options } : {}),
          answer: answer ?? '',
          ...(inside ? { value: inside.name, label: inside.label } : {}),
        },
      })
      above = []
    } else {
      started ??= start.line
      ended = end.line
    }
  }
  flush()
  return {
    title: typeof meta.title === 'string' ? meta.title.trim() : slug,
    questions,
    end: above,
    values: variables
      .filter(one => !hidden.has(one.name))
      .map(one =>
        one.kind === 'number'
          ? {
              kind: one.kind,
              name: one.name,
              label: one.label,
              min: String(one.min ?? ''),
              max: String(one.max ?? ''),
              step: String(one.step === undefined ? 1 : (one.step ?? '')),
            }
          : one.kind === 'choice'
            ? { kind: one.kind, name: one.name, label: one.label, choices: one.choices }
            : { kind: one.kind, name: one.name, label: one.label, formula: one.formula },
      ),
  }
}

/** Whether a question's words, or a choice's, can stand in a quiz's text as they are. In a quiz
 * whose papers draw values any others stand beside its values instead, as Praxis has them. */
export const standsAsPrompt = (words: string) =>
  !/["}\n]/.test(words) &&
  !/&(?:#\d+|#x[\da-f]+|\w+);/i.test(words) &&
  !/\\[!-/:-@[-`{-~]/.test(words)

export const standsAsChoice = (words: string) =>
  !/[\n\\`*_~<]|https?:|www\.|\S@\S|!?\[[^\]]*\](?!\])\(|&\w+;|^\s*(?:[-+>#|]|\d+[.)]|\[[ xX]\])/.test(
    words,
  )
