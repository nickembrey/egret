/** Writes the form of a quiz as the quiz's files. */
import type { WrittenQuizValues } from '../../praxis/written-quiz-values.js'
import type { QuizFiles } from '../files'
import { PLAIN_NUMBER, VALUE_NAME } from '../notation'
import type { FormPart, QuizForm } from './form'
import { standsAsChoice, standsAsPrompt } from './from-files'

/** Writes a form as a quiz's files. What a form leaves out or gets wrong is written as it is, and
 * is said when the quiz is checked: a quiz half written is kept like any other. */
export function filesFromForm(slug: string, form: QuizForm, before: QuizFiles | null): QuizFiles {
  const drawn =
    form.values.length > 0 ||
    form.questions.some(
      one =>
        one.kind === 'numeric' && !PLAIN_NUMBER.test(one.answer.trim()) && one.answer.trim() !== '',
    )
  const variables: WrittenQuizValues['variables'] = form.values.map(one => {
    const label = one.label.trim() || one.name || 'Value'
    return one.kind === 'number'
      ? {
          kind: one.kind,
          name: one.name.trim(),
          label,
          min: number(one.min),
          max: number(one.max),
          step: number(one.step),
        }
      : one.kind === 'choice'
        ? {
            kind: one.kind,
            name: one.name.trim(),
            label,
            choices: one.choices.filter(choice => choice !== ''),
          }
        : { kind: one.kind, name: one.name.trim(), label, formula: unbraced(one.formula) }
  })
  const questions: WrittenQuizValues['questions'] = {}
  const taken = new Set(variables.map(one => one.name))
  const body: string[] = []
  const parts = (list: FormPart[]) => {
    for (const one of list) {
      if (one.text.trim()) {
        body.push(one.kind === 'text' ? one.text.replace(/^\s*\n|\s+$/g, '') : fenced(one))
      }
    }
  }
  for (const one of form.questions) {
    parts(one.above)
    const edit: WrittenQuizValues['questions'][string] = {}
    const was = one.kept
    let prompt = one.prompt.trim()
    let options = one.options
    // Words not changed since the form was read stay where they were in the files.
    if (drawn && was?.override !== undefined && one.prompt === was.override) {
      edit.prompt = was.override
      prompt = was.prompt
    } else if (drawn && !standsAsPrompt(prompt)) {
      edit.prompt = prompt
      prompt = plainWords(prompt, 'Question')
    }
    if (options) {
      if (
        drawn &&
        was?.overrides &&
        JSON.stringify(options) === JSON.stringify(was.overrides) &&
        was.options
      ) {
        edit.options = was.overrides
        options = was.options
      } else if (drawn && options.some(option => !standsAsChoice(option))) {
        edit.options = options
        options = options.map((option, index) => plainWords(option, `Choice ${index + 1}`))
      }
    }
    let answer = one.answer.trim()
    if (one.kind === 'numeric' && answer !== '' && !PLAIN_NUMBER.test(answer)) {
      const formula = unbraced(answer)
      if (!taken.has(formula)) {
        // A formula of this question alone is a value of the quiz that no other place names.
        let name = was?.value ?? ''
        const stem = (
          VALUE_NAME.test(one.id.replace(/[^A-Za-z0-9]+/g, ''))
            ? one.id.replace(/[^A-Za-z0-9]+/g, '')
            : 'question'
        ).slice(0, 36)
        for (let count = 1; !name || taken.has(name); count++) {
          name = `${stem}Answer${count === 1 ? '' : count}`
        }
        taken.add(name)
        variables.push({ kind: 'calculated', name, label: was?.label ?? 'Answer', formula })
        edit.answerVariable = name
      } else {
        edit.answerVariable = formula
      }
      answer = was?.answer && PLAIN_NUMBER.test(was.answer) ? was.answer : '0'
    }
    if (Object.keys(edit).length) questions[one.id] = edit
    const tolerance = one.tolerance?.trim()
    const points = one.points.trim()
    const attributes = [
      ['id', one.id],
      ['prompt', prompt],
      ['answer', answer],
      ...(tolerance && Number(tolerance) !== 0 ? [['tolerance', tolerance]] : []),
      ['points', points],
    ]
    body.push(
      [
        `:::${one.kind}{${attributes.map(([key, said]) => `${key}="${escaped(said!)}"`).join(' ')}}`,
        ...(options ?? []).map(option => `- ${option.trim()}`),
        ':::',
      ].join('\n'),
    )
  }
  parts(form.end)
  const meta = before?.meta ? (JSON.parse(before.meta) as Record<string, unknown>) : {}
  const title = form.title.trim() || slug
  return {
    lesson: body.length ? `${body.join('\n\n')}\n` : '',
    values: drawn
      ? `${JSON.stringify({ variables, introduction: '', questions }, null, 2)}\n`
      : null,
    meta:
      title === slug && meta.title === undefined
        ? (before?.meta ?? null)
        : meta.title === title
          ? before!.meta
          : `${JSON.stringify({ ...meta, title }, null, 2)}\n`,
  }
}

/** A number as typed, or what was typed when it is none, which the quiz's check then refuses. */
const number = (typed: string): number =>
  (typed.trim() !== '' && Number.isFinite(Number(typed)) ? Number(typed) : typed) as number

/** Words as they can stand between quotation marks. Praxis takes no quiz with a character written
 * this way, so such a quiz makes no papers and says why, but what was typed is kept and is read
 * back as it was. */
const escaped = (words: string) =>
  words
    .replace(/&(?=#?\w+;)/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;')

const unbraced = (formula: string) =>
  formula.trim().replace(/\[\[([A-Za-z][A-Za-z0-9_]*)\]\]/g, '$1')

const plainWords = (words: string, otherwise: string) =>
  words
    .replace(/[^\p{L}\p{N} ,.?()=+/-]+/gu, ' ')
    .replace(/^[\s\d.)+-]+/, '')
    .replace(/\s+/g, ' ')
    .trim() || otherwise

function fenced({ text, lang }: FormPart): string {
  const longest = Math.max(2, ...(text.match(/^\s*`{3,}/gm) ?? []).map(run => run.trim().length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${lang ?? ''}\n${text.replace(/\n+$/, '')}\n${fence}`
}
