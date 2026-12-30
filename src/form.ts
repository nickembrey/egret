import remarkDirective from 'remark-directive'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import { z } from 'zod'
import { compileLesson } from './praxis/lesson.js'
import type { WrittenQuizValues } from './praxis/written-quiz-values.js'
import { paperBlocks } from './blocks'
import { drawValues, materialize, parseQuiz, PAPER_KINDS, plainly, type QuizSource } from './quiz'

/** A quiz's own files, as they are in its folder. */
export interface QuizFiles {
  lesson: string
  values: string | null
  meta: string | null
}

/** A quiz as the page's designer edits it: each question with the text and code printed above it,
 * what is printed after the last question, and the values its papers draw. An answer is a number,
 * the name of a value, or a formula. */
const text = z.string().max(20_000)
const part = z
  .object({ kind: z.enum(['text', 'code']), text, lang: z.string().max(40).optional() })
  .strict()
/** What a question was in the quiz's files when the form was read, for what the form does not show
 * of it. */
const kept = z
  .object({
    prompt: text,
    options: z.array(text).optional(),
    override: text.optional(),
    overrides: z.array(text).optional(),
    answer: text.optional(),
    value: z.string().optional(),
    label: z.string().optional(),
  })
  .strict()
const question = z
  .object({
    id: z.string().regex(/^[\w.-]{1,64}$/),
    kind: z.enum(PAPER_KINDS),
    above: z.array(part).max(100),
    prompt: text,
    options: z.array(text).max(100).optional(),
    answer: z.string().max(1_000),
    tolerance: z.string().max(40).optional(),
    points: z.string().max(40),
    kept: kept.optional(),
  })
  .strict()
const value = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('number'),
      name: z.string().max(60),
      label: z.string().max(100),
      min: z.string().max(40),
      max: z.string().max(40),
      step: z.string().max(40),
    })
    .strict(),
  z
    .object({
      kind: z.literal('choice'),
      name: z.string().max(60),
      label: z.string().max(100),
      choices: z.array(z.string().max(500)).max(200),
    })
    .strict(),
  z
    .object({
      kind: z.literal('calculated'),
      name: z.string().max(60),
      label: z.string().max(100),
      formula: z.string().max(1_000),
    })
    .strict(),
])
export const quizForm = z
  .object({
    title: z.string().max(200),
    questions: z.array(question).max(200),
    end: z.array(part).max(100),
    values: z.array(value).max(40),
  })
  .strict()
export type QuizForm = z.infer<typeof quizForm>
type Question = QuizForm['questions'][number]
type Part = z.infer<typeof part>

interface Node {
  type: string
  name?: string
  lang?: string | null
  meta?: string | null
  value?: string
  attributes?: Record<string, string | null | undefined> | null
  children?: Node[]
  position?: { start: { line: number }; end: { line: number } }
}
const PLAIN = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,47}$/
const namesIn = (formula: string): string[] =>
  formula.replace(/"(?:[^"\\]|\\.)*"/g, ' ').match(/[A-Za-z][A-Za-z0-9_]*/g) ?? []

/** Reads a quiz's files into a form. What a form has no place for throws, and the quiz is edited as
 * text. */
function read(slug: string, files: QuizFiles): QuizForm {
  const lesson = files.lesson.replace(/\r\n?/g, '\n')
  const lines = lesson.split('\n')
  const values = files.values === null ? null : (JSON.parse(files.values) as WrittenQuizValues)
  const meta = files.meta === null ? {} : (JSON.parse(files.meta) as { title?: unknown })
  const variables = values?.variables ?? []
  const bound = values?.questions ?? {}
  const nodes =
    (unified().use(remarkParse).use(remarkGfm).use(remarkDirective).parse(lesson) as Node)
      .children ?? []
  const questions: Question[] = []
  let above: Part[] = []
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
    !variables.some(one => one.kind === 'calculated' && namesIn(one.formula).includes(name))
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
const standsAsPrompt = (words: string) =>
  !/["}\n]/.test(words) &&
  !/&(?:#\d+|#x[\da-f]+|\w+);/i.test(words) &&
  !/\\[!-/:-@[-`{-~]/.test(words)
const standsAsChoice = (words: string) =>
  !/[\n\\`*_~<]|https?:|www\.|\S@\S|!?\[[^\]]*\](?!\])\(|&\w+;|^\s*(?:[-+>#|]|\d+[.)]|\[[ xX]\])/.test(
    words,
  )

/** Writes a form as a quiz's files. What a form leaves out or gets wrong is written as it is, and
 * is said when the quiz is checked: a quiz half written is kept like any other. */
export function write(slug: string, form: QuizForm, before: QuizFiles | null): QuizFiles {
  const drawn =
    form.values.length > 0 ||
    form.questions.some(
      one => one.kind === 'numeric' && !PLAIN.test(one.answer.trim()) && one.answer.trim() !== '',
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
  const parts = (list: Part[]) => {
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
    if (one.kind === 'numeric' && answer !== '' && !PLAIN.test(answer)) {
      const formula = unbraced(answer)
      if (!taken.has(formula)) {
        // A formula of this question alone is a value of the quiz that no other place names.
        let name = was?.value ?? ''
        const stem = (
          NAME.test(one.id.replace(/[^A-Za-z0-9]+/g, ''))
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
      answer = was?.answer && PLAIN.test(was.answer) ? was.answer : '0'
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
function fenced({ text, lang }: Part): string {
  const longest = Math.max(2, ...(text.match(/^\s*`{3,}/gm) ?? []).map(run => run.trim().length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}${lang ?? ''}\n${text.replace(/\n+$/, '')}\n${fence}`
}

/** Refuses a form that, written as a quiz's files, would be read back with other questions than it
 * has: text above a question that opens a listing and does not close it, for one, takes in the
 * question after it. */
export function checkKept(slug: string, form: QuizForm, files: QuizFiles): void {
  const asked = (one: QuizForm) =>
    JSON.stringify(
      one.questions.map(({ id, kind, prompt, options }) => [
        id,
        kind,
        prompt.trim(),
        options?.map(option => option.trim()),
      ]),
    )
  let back: string
  try {
    back = asked(read(slug, files))
  } catch (error) {
    throw new Error(`as it stands this quiz could not be opened again: ${plainly(error).message}`)
  }
  if (back !== asked(form)) {
    throw new Error(
      'as it stands a question would be lost: some text, or a choice, takes in what comes after it. Look for ``` that is not closed.',
    )
  }
}

/** What two versions of a quiz must share to be the same quiz: what a paper prints and how it is
 * graded, for the smallest values it draws and for others, and the values themselves. */
function essence(source: QuizSource): string {
  const papers = [0, 0.37, 0.81].map(share => {
    const quiz = materialize(
      source,
      drawValues(source, most => Math.floor(most * share)),
    )
    return [
      quiz.questions.map(one => ({ ...one, points: one.points ?? 1 })),
      quiz.values,
      paperBlocks({
        ...quiz,
        questions: quiz.questions.map(one => ({ ...one, points: one.points ?? 1 })),
      }),
    ]
  })
  return JSON.stringify([
    source.title,
    papers,
    [...(source.values?.variables ?? [])].sort((one, other) => one.name.localeCompare(other.name)),
  ])
}

/** The form of a quiz, or why it has none. A quiz has one only when writing it back from the form
 * gives the same quiz. */
export function formOf(slug: string, files: QuizFiles): { form: QuizForm } | { why: string } {
  try {
    const form = quizForm.parse(read(slug, files))
    const back = write(slug, form, files)
    if (back.lesson === files.lesson && back.values === files.values && back.meta === files.meta) {
      return { form }
    }
    const same =
      essence(parseQuiz(slug, files.lesson, files.values, files.meta)) ===
      essence(parseQuiz(slug, back.lesson, back.values, back.meta))
    return same ? { form } : { why: 'editing it on the paper would change how it prints' }
  } catch (error) {
    return { why: plainly(error).message }
  }
}

/** What is wrong with a quiz, in the words of its form: a question is named by its place, not by
 * its id. */
export function inWords(problem: string, form: QuizForm): string {
  for (const [index, one] of form.questions.entries()) {
    const at = `Question ${index + 1}`
    const alone = (words: string, options?: string[]) => {
      try {
        compileLesson(
          `:::${one.kind}{id="q" prompt="${words}" answer="${one.kind === 'true-false' ? 'true' : '0'}"}\n${(options ?? []).map(option => `- ${option}\n`).join('')}:::\n`,
        )
        return true
      } catch {
        return false
      }
    }
    if (!one.prompt.trim()) return `${at} has no words yet.`
    if (!one.answer.trim()) return `${at} has no right answer yet.`
    if (
      one.options &&
      one.options.filter(option => option.trim()).length < Math.max(2, one.options.length)
    ) {
      return one.options.length < 2
        ? `${at} needs at least two choices.`
        : `${at} has an empty choice.`
    }
    if (!(Number(one.points) > 0)) return `${at} needs points above nought.`
    if (form.values.length) continue
    if (!standsAsPrompt(one.prompt.trim())) {
      return `${at}: a question's own words cannot have a straight quotation mark ("), a closing brace (}) or a second line. Write program code above the question instead.`
    }
    if (one.options && !alone('q', one.options)) {
      return `${at}: a choice cannot have any of \\ \` * _ < in it. Write program code above the question instead.`
    }
  }
  for (const one of form.values) {
    if (
      one.kind === 'number' &&
      [one.min, one.max, one.step].some(
        typed => typed.trim() === '' || !Number.isFinite(Number(typed)),
      )
    ) {
      return `${one.name}: say from which number, to which and in what steps.`
    }
  }
  let said = problem
  for (const [index, one] of [...form.questions.entries()].sort(
    ([, a], [, b]) => b.id.length - a.id.length,
  )) {
    said = said.replace(
      new RegExp(
        `(?:[Qq]uestion|(?:numeric|multiple-choice|true-false) lesson directive) ${one.id.replace(/[.-]/g, '\\$&')}(?![\\w-])`,
        'g',
      ),
      `question ${index + 1}`,
    )
  }
  if (/Insert at least one variable/.test(said)) {
    return 'No changing number is on the paper yet. Put one there, or remove it from the list.'
  }
  said = said
    .replace(
      /Unknown (?:answer |displayed )?variable: (\S+)/,
      'there is no changing number called $1',
    )
    .replace(/Circular calculation involving/, 'a value is worked out from itself:')
  return said.charAt(0).toUpperCase() + said.slice(1)
}
