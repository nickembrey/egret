/** Writes the form of a quiz as the quiz's files. What a form leaves out or gets wrong is written
 * as it is, and is said when the quiz is checked: a quiz half written is kept like any other. */
import type { WrittenQuizValues } from '../../praxis/written-quiz-values.js'
import type { QuizFiles } from '../files'
import { PLAIN_NUMBER, VALUE_NAME } from '../notation'
import type { FormPart, FormQuestion, FormValue, QuizForm } from './form'
import { standsAsChoice, standsAsPrompt, toPlainWords } from './plain-words'

export function filesFromForm(slug: string, form: QuizForm, before: QuizFiles | null): QuizFiles {
  const drawn = form.values.length > 0 || form.questions.some(isAnsweredByFormula)
  const variables = form.values.map(variableFrom)
  const questions: WrittenQuizValues['questions'] = {}
  const lesson: string[] = []
  for (const question of form.questions) {
    const { directive, binding } = writeQuestion(question, drawn, variables)
    lesson.push(...question.above.flatMap(writePart), directive)
    if (Object.keys(binding).length) questions[question.id] = binding
  }
  lesson.push(...form.end.flatMap(writePart))
  const values = { variables, introduction: '', questions }
  return {
    lesson: lesson.length ? `${lesson.join('\n\n')}\n` : '',
    values: drawn ? `${JSON.stringify(values, null, 2)}\n` : null,
    meta: metaWithTitle(before?.meta ?? null, form.title.trim(), slug),
  }
}

type Variable = WrittenQuizValues['variables'][number]
type Binding = WrittenQuizValues['questions'][string]

function isAnsweredByFormula({ kind, answer }: FormQuestion): boolean {
  const said = answer.trim()
  return kind === 'numeric' && said !== '' && !PLAIN_NUMBER.test(said)
}

function variableFrom(value: FormValue): Variable {
  const name = value.name.trim()
  const label = value.label.trim() || value.name || 'Value'
  switch (value.kind) {
    case 'number': {
      const [min, max, step] = [value.min, value.max, value.step].map(numberTyped)
      return { kind: 'number', name, label, min: min!, max: max!, step: step! }
    }
    case 'choice':
      return { kind: 'choice', name, label, choices: value.choices.filter(one => one !== '') }
    case 'calculated':
      return { kind: 'calculated', name, label, formula: withoutBrackets(value.formula) }
  }
}

/** A number as typed, or what was typed when it is none, which the quiz's check then refuses. */
const numberTyped = (typed: string): number =>
  (typed.trim() !== '' && Number.isFinite(Number(typed)) ? Number(typed) : typed) as number

const withoutBrackets = (formula: string): string =>
  formula.trim().replace(/\[\[([A-Za-z][A-Za-z0-9_]*)\]\]/g, '$1')

/** A question as it stands in the quiz's text, and what the values file says of it. A formula that
 * only this question has is added to `variables`. */
function writeQuestion(
  question: FormQuestion,
  drawn: boolean,
  variables: Variable[],
): { directive: string; binding: Binding } {
  const prompt = drawn ? writePrompt(question) : { text: question.prompt.trim() }
  const options = drawn ? writeOptions(question) : { texts: question.options ?? [] }
  const answer: { text: string; value?: string } = isAnsweredByFormula(question)
    ? writeFormula(question, variables)
    : { text: question.answer.trim() }
  const tolerance = question.tolerance?.trim()
  const attributes = Object.entries({
    id: question.id,
    prompt: prompt.text,
    answer: answer.text,
    ...(tolerance && Number(tolerance) !== 0 ? { tolerance } : {}),
    points: question.points.trim(),
  }).map(([name, said]) => `${name}="${escapeQuoted(said)}"`)
  return {
    directive: [
      `:::${question.kind}{${attributes.join(' ')}}`,
      ...options.texts.map(option => `- ${option.trim()}`),
      ':::',
    ].join('\n'),
    binding: {
      ...(prompt.beside === undefined ? {} : { prompt: prompt.beside }),
      ...(options.beside ? { options: options.beside } : {}),
      ...(answer.value === undefined ? {} : { answerVariable: answer.value }),
    },
  }
}

/** A question's words: `text` for the quiz's text, and `beside` for the values file when they
 * cannot stand in the text. Words not changed since the form was read stay where they were in the
 * files. */
function writePrompt({ prompt, kept }: FormQuestion): { text: string; beside?: string } {
  if (kept?.override !== undefined && prompt === kept.override) {
    return { text: kept.prompt, beside: kept.override }
  }
  const text = prompt.trim()
  return standsAsPrompt(text) ? { text } : { text: toPlainWords(text, 'Question'), beside: text }
}

/** A question's choices, in the same way. */
function writeOptions({ options = [], kept }: FormQuestion): {
  texts: string[]
  beside?: string[]
} {
  const { options: texts, overrides } = kept ?? {}
  if (texts && overrides && JSON.stringify(options) === JSON.stringify(overrides)) {
    return { texts, beside: overrides }
  }
  if (options.every(standsAsChoice)) return { texts: options }
  return {
    texts: options.map((option, index) => toPlainWords(option, `Choice ${index + 1}`)),
    beside: options,
  }
}

/** An answer worked out from values: the name of the value it is, and the number that stands in the
 * quiz's text in its place. A formula of this question alone becomes a value of the quiz that no
 * other place names. */
function writeFormula(
  { id, answer, kept }: FormQuestion,
  variables: Variable[],
): { text: string; value: string } {
  const formula = withoutBrackets(answer)
  const text = kept?.answer && PLAIN_NUMBER.test(kept.answer) ? kept.answer : '0'
  const taken = new Set(variables.map(variable => variable.name))
  if (taken.has(formula)) return { text, value: formula }
  const name = kept?.value && !taken.has(kept.value) ? kept.value : nameForAnswer(id, taken)
  variables.push({ kind: 'calculated', name, label: kept?.label ?? 'Answer', formula })
  return { text, value: name }
}

function nameForAnswer(id: string, taken: Set<string>): string {
  const letters = id.replace(/[^A-Za-z0-9]+/g, '')
  const stem = `${(VALUE_NAME.test(letters) ? letters : 'question').slice(0, 36)}Answer`
  let name = stem
  for (let count = 2; taken.has(name); count++) name = `${stem}${count}`
  return name
}

/** Words as they can stand between quotation marks. Praxis takes no quiz with a character written
 * this way, so such a quiz makes no papers and says why, but what was typed is kept and is read
 * back as it was. */
const escapeQuoted = (words: string): string =>
  words
    .replace(/&(?=#?\w+;)/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;')

function writePart(part: FormPart): string[] {
  if (!part.text.trim()) return []
  return [part.kind === 'text' ? part.text.replace(/^\s*\n|\s+$/g, '') : fenced(part)]
}

/** Code between lines of more ` than any line of it starts with. */
function fenced({ text, lang }: FormPart): string {
  const longest = Math.max(2, ...(text.match(/^\s*`{3,}/gm) ?? []).map(run => run.trim().length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${lang ?? ''}\n${text.replace(/\n+$/, '')}\n${fence}`
}

/** The quiz's meta.json with a title. It stays as it is when it says that title already, or when
 * the title is only the quiz's own folder. */
function metaWithTitle(before: string | null, typed: string, slug: string): string | null {
  const meta = before ? (JSON.parse(before) as Record<string, unknown>) : {}
  const title = typed || slug
  if (meta.title === title || (meta.title === undefined && title === slug)) return before
  return `${JSON.stringify({ ...meta, title }, null, 2)}\n`
}
